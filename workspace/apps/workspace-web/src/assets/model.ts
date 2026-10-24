// Quản lý tài sản phòng (màn #/assets của QLDA, chỉ Admin) — cùng quy tắc với app.js:
// getFilteredOverviewAssets, renderAssetRoom (KPI), renderAssetRoomOverview, renderAssetOverviewCharts,
// loadAssetRoomData (tham số lọc kho), handleAssetOutboundSubmit, getTransferReceivers, exportCompanyAssetsExcel.
import { sheet, vnDate } from "../export";
import { ASSET_STATUS, isDueSoon, isOverdue, type CompanyAsset, type ExternalEquipment } from "../field/equipment";
import type { Shipment } from "../field/receive";

export type RoomAsset = CompanyAsset & {
  currentProjectId?: string | null;
  currentHolderType?: string;
  note?: string;
  purchaseDate?: string | null;
  isActive?: boolean;
};
export type RoomExternal = ExternalEquipment & { projectName?: string };
export type RoomShipment = Shipment & {
  projectName?: string;
  fromHolderRef?: string;
  toHolderRef?: string;
  assignedReceiverRole?: string;
};
export type Page<T> = { rows: T[]; total: number; page: number; pageSize: number; summary?: Record<string, number>; facets?: Facets };
export type Facets = { deviceTypes?: string[]; statuses?: string[]; projects?: { id: string; name: string }[]; locations?: string[] };

export const INVENTORY_PAGE_SIZE = 25;
export const SHIPMENT_PAGE_SIZE = 20;
const CLOSED_EXTERNAL = ["RETURNED", "CANCELLED", "CONVERTED"];

export function isAttention(asset: RoomAsset, now = new Date()) {
  return ["BROKEN", "REPAIR", "IN_TRANSIT"].includes(asset.status) || isOverdue(asset.warrantyUntil, now) || isDueSoon(asset.warrantyUntil, 30, now);
}

export function holderLabel(asset: RoomAsset) {
  if (asset.currentProjectName) return asset.currentProjectName;
  if (asset.currentHolderType === "WAREHOUSE") return "Kho tài sản phòng";
  return asset.location || asset.currentHolderType || "Chưa rõ vị trí";
}

// ── Tổng quan ──────────────────────────────────────────────────────────────
export type OverviewFilters = { deviceType: string; status: string; condition: string; projectId: string };
export const EMPTY_OVERVIEW: OverviewFilters = { deviceType: "", status: "", condition: "", projectId: "" };

export function filterOverview(assets: RoomAsset[], f: OverviewFilters, now = new Date()) {
  return assets.filter((a) => {
    if (f.deviceType && a.deviceType !== f.deviceType) return false;
    if (f.status === "__attention" && !isAttention(a, now)) return false;
    if (f.status && f.status !== "__attention" && a.status !== f.status) return false;
    if (f.projectId && a.currentProjectId !== f.projectId) return false;
    if (f.condition === "warehouse" && (a.currentProjectId || a.status === "IN_TRANSIT")) return false;
    if (f.condition === "allocated" && (!a.currentProjectId || a.status === "IN_TRANSIT")) return false;
    if (f.condition === "transit" && a.status !== "IN_TRANSIT") return false;
    if (f.condition === "attention" && !isAttention(a, now)) return false;
    return true;
  });
}

const activeExternal = (external: RoomExternal[]) => external.filter((i) => !CLOSED_EXTERNAL.includes(i.status));

// 8 thẻ KPI đầu màn. Số thuê/mượn và "Cần xử lý theo bảng" lấy từ tóm tắt của server khi có.
export function roomKpis(
  assets: RoomAsset[],
  external: RoomExternal[],
  externalSummary: { active?: number; activeCost?: number } = {},
  inventorySummary: { attention?: number } = {},
  now = new Date(),
) {
  const open = activeExternal(external);
  const num = (v: unknown) => (Number.isFinite(Number(v)) && v !== undefined && v !== null ? Number(v) : null);
  return {
    total: assets.length,
    warehouse: assets.filter((a) => a.status === "AVAILABLE" && !a.currentProjectId).length,
    allocated: assets.filter((a) => a.currentProjectId).length,
    transit: assets.filter((a) => a.status === "IN_TRANSIT").length,
    issue: assets.filter((a) => ["BROKEN", "REPAIR"].includes(a.status)).length,
    attention: num(inventorySummary.attention) ?? assets.filter((a) => isAttention(a, now)).length,
    externalQuantity: num(externalSummary.active) ?? open.reduce((s, i) => s + Number(i.quantity || 1), 0),
    externalCost: num(externalSummary.activeCost) ?? open.reduce((s, i) => s + Number(i.accruedCost || 0), 0),
  };
}

type ProjectRef = { id: string; name: string; projectCode?: string };

// Khối "Tổng quan phân bổ": thanh phân bổ, top 5 dự án đang giữ, cảnh báo nhanh.
export function overviewSummary(
  assets: RoomAsset[],
  external: RoomExternal[],
  projects: ProjectRef[],
  shipmentSummary: { pendingShipments?: number; pendingItems?: number } = {},
  shipments: RoomShipment[] = [],
  externalSummary: { active?: number } = {},
  now = new Date(),
) {
  const total = assets.length || 1;
  const warehouse = assets.filter((a) => !a.currentProjectId && a.status === "AVAILABLE").length;
  const allocated = assets.filter((a) => a.currentProjectId).length;
  const transit = assets.filter((a) => a.status === "IN_TRANSIT").length;
  const issue = assets.filter((a) => ["BROKEN", "REPAIR"].includes(a.status)).length;
  const expired = assets.filter((a) => isOverdue(a.warrantyUntil, now)).length;
  const expiring = assets.filter((a) => isDueSoon(a.warrantyUntil, 30, now)).length;
  const pendingShipments = Number.isFinite(Number(shipmentSummary.pendingShipments))
    ? Number(shipmentSummary.pendingShipments)
    : shipments.filter((s) => ["DISPATCHED", "RECEIVED_PARTIAL"].includes(s.status)).length;
  const pendingItems = Number(shipmentSummary.pendingItems || 0);
  const externalQuantity = Number.isFinite(Number(externalSummary.active))
    ? Number(externalSummary.active)
    : activeExternal(external).reduce((s, i) => s + Number(i.quantity || 1), 0);
  const byId = new Map(projects.map((p) => [p.id, p]));
  const byProject = new Map<string, { name: string; code: string; total: number; issues: number }>();
  for (const a of assets) {
    if (!a.currentProjectId) continue;
    const p = byId.get(a.currentProjectId);
    const entry = byProject.get(a.currentProjectId) || { name: p?.name || a.currentProjectName || "Dự án chưa rõ", code: p?.projectCode || "", total: 0, issues: 0 };
    entry.total += 1;
    if (["BROKEN", "REPAIR"].includes(a.status)) entry.issues += 1;
    byProject.set(a.currentProjectId, entry);
  }
  const pct = (v: number) => Math.max(4, Math.round((v / total) * 100));
  return {
    allocated,
    total: assets.length,
    segments: [
      { key: "warehouse", label: "Trong kho", value: warehouse, pct: pct(warehouse) },
      { key: "allocated", label: "Đã phân bổ", value: allocated, pct: pct(allocated) },
      { key: "transit", label: "Vận chuyển", value: transit, pct: pct(transit) },
      { key: "issue", label: "Lỗi/Bảo trì", value: issue, pct: pct(issue) },
    ],
    topProjects: [...byProject.values()].sort((a, b) => b.total - a.total).slice(0, 5),
    alerts: [
      pendingShipments
        ? `${pendingShipments} phiếu đang chờ dự án nhận${pendingItems ? `, còn ${pendingItems} thiết bị chưa nhận` : ""}`
        : "Không có phiếu chờ nhận",
      issue ? `${issue} thiết bị hư hỏng/bảo trì cần xử lý` : "Không có thiết bị lỗi/bảo trì",
      expired ? `${expired} thiết bị đã hết bảo hành` : "Không có thiết bị hết bảo hành",
      expiring ? `${expiring} thiết bị sắp hết bảo hành trong 30 ngày` : "Không có thiết bị sắp hết bảo hành",
      externalQuantity ? `${externalQuantity} thiết bị thuê/mượn đang theo dõi` : "Chưa có thiết bị thuê/mượn đang mở",
    ],
  };
}

export const STATUS_COLORS: Record<string, string> = {
  AVAILABLE: "#16a34a",
  IN_USE: "#2563eb",
  IN_TRANSIT: "#d97706",
  REPAIR: "#f97316",
  BROKEN: "#dc2626",
  RETIRED: "#64748b",
};

// Dữ liệu 4 biểu đồ của Tổng quan (QLDA vẽ bằng Chart.js; Workspace vẽ thanh CSS cùng số liệu).
export function overviewCharts(assets: RoomAsset[], external: RoomExternal[], projects: ProjectRef[]) {
  const status = Object.keys(STATUS_COLORS).map((key) => ({ key, label: ASSET_STATUS[key] || key, value: assets.filter((a) => a.status === key).length }));
  const types = new Map<string, number>();
  for (const a of assets) types.set(a.deviceType || "Chưa phân loại", (types.get(a.deviceType || "Chưa phân loại") || 0) + 1);
  const byId = new Map(projects.map((p) => [p.id, p]));
  const byProject = new Map<string, { total: number; issue: number }>();
  for (const a of assets) {
    if (!a.currentProjectId) continue;
    const p = byId.get(a.currentProjectId);
    const label = p?.projectCode || p?.name || a.currentProjectName || "Dự án chưa rõ";
    const e = byProject.get(label) || { total: 0, issue: 0 };
    e.total += 1;
    if (["BROKEN", "REPAIR"].includes(a.status)) e.issue += 1;
    byProject.set(label, e);
  }
  const extByProject = new Map<string, { cost: number; quantity: number }>();
  for (const i of activeExternal(external)) {
    const label = i.projectName || "Dự án chưa rõ";
    const e = extByProject.get(label) || { cost: 0, quantity: 0 };
    e.cost += Number(i.accruedCost || 0);
    e.quantity += Number(i.quantity || 1);
    extByProject.set(label, e);
  }
  return {
    status,
    typeCount: types.size,
    types: [...types.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, value]) => ({ label, value })),
    projectCount: byProject.size,
    projects: [...byProject.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 8).map(([label, v]) => ({ label, ...v })),
    externalTotal: [...extByProject.values()].reduce((s, e) => s + e.cost, 0),
    external: [...extByProject.entries()].sort((a, b) => b[1].cost - a[1].cost).slice(0, 8).map(([label, v]) => ({ label, ...v })),
  };
}

// ── Kho tài sản: lọc theo cột, phân trang ở server ─────────────────────────
export type InventoryFilters = { code: string; deviceType: string; status: string; project: string; warranty: string };
export const EMPTY_INVENTORY: InventoryFilters = { code: "", deviceType: "", status: "", project: "", warranty: "" };

export function inventoryQuery(f: InventoryFilters, page: number, pageSize = INVENTORY_PAGE_SIZE) {
  const q = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (f.code) q.set("q", f.code);
  if (f.status === "__attention") q.set("attention", "true");
  else if (f.status) q.set("status", f.status);
  if (f.deviceType) q.set("deviceType", f.deviceType);
  if (f.project === "__warehouse") q.set("holderType", "WAREHOUSE");
  if (f.project.startsWith("project:")) q.set("projectId", f.project.slice(8));
  if (f.project.startsWith("location:")) q.set("location", f.project.slice(9));
  if (f.warranty) q.set("warranty", f.warranty);
  return q;
}

const fold = (s: unknown) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();

// Lọc trên trình duyệt cho file Excel (QLDA: getFilteredInventoryAssets — xuất mọi trang, không chỉ trang đang xem).
export function filterInventory(assets: RoomAsset[], f: InventoryFilters, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return assets.filter((a) => {
    const warranty = a.warrantyUntil ? new Date(`${a.warrantyUntil.slice(0, 10)}T00:00:00`).getTime() : null;
    const days = warranty === null ? null : Math.ceil((warranty - today) / 86_400_000);
    if (f.code && !fold(`${a.deviceQr || ""} ${a.assetCode || ""}`).includes(fold(f.code))) return false;
    if (f.deviceType && (a.deviceType || "__unclassified") !== f.deviceType) return false;
    if (f.status === "__attention" && !isAttention(a, now)) return false;
    if (f.status && f.status !== "__attention" && a.status !== f.status) return false;
    if (f.project === "__warehouse" && a.currentHolderType !== "WAREHOUSE") return false;
    if (f.project.startsWith("project:") && a.currentProjectId !== f.project.slice(8)) return false;
    if (f.project.startsWith("location:") && (a.location || "") !== f.project.slice(9)) return false;
    if (f.warranty === "valid" && (warranty === null || warranty < today)) return false;
    if (f.warranty === "expiring" && (days === null || days < 0 || days > 30)) return false;
    if (f.warranty === "expired" && (warranty === null || warranty >= today)) return false;
    if (f.warranty === "missing" && warranty !== null) return false;
    return true;
  });
}

export function inventoryExportSheet(assets: RoomAsset[]) {
  return sheet(
    "Tài sản có QR",
    ["STT", "Device QR", "Mã tài sản", "Tên thiết bị", "Loại thiết bị", "Serial", "Trạng thái", "Dự án/Vị trí", "Vị trí chi tiết", "Bảo hành đến"],
    assets.map((a, i) => [
      i + 1,
      a.deviceQr || "",
      a.assetCode || "",
      a.name || "",
      a.deviceType || "Chưa phân loại",
      a.serial || "",
      ASSET_STATUS[a.status] || a.status || "",
      holderLabel(a),
      a.location || "",
      a.warrantyUntil ? vnDate(a.warrantyUntil) : "",
    ]),
  );
}

// ── Form tài sản ───────────────────────────────────────────────────────────
export function suggestQr(assetCode: string, deviceType: string, now = Date.now()) {
  const type = deviceType.trim().replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase() || "TB";
  const suffix = assetCode.trim().replace(/[^a-zA-Z0-9]/g, "").slice(-8).toUpperCase() || String(now).slice(-6);
  return `QR-${type}-${suffix}`;
}

export type AssetForm = {
  deviceQr: string;
  assetCode: string;
  name: string;
  deviceType: string;
  serial: string;
  status: string;
  currentProjectId: string;
  location: string;
  warrantyUntil: string;
  note: string;
};
export function assetPayload(form: AssetForm) {
  return {
    deviceQr: form.deviceQr.trim(),
    assetCode: form.assetCode.trim(),
    name: form.name.trim(),
    deviceType: form.deviceType.trim(),
    serial: form.serial.trim(),
    status: form.status,
    currentHolderType: form.currentProjectId ? "PROJECT" : "WAREHOUSE",
    currentProjectId: form.currentProjectId,
    location: form.location.trim(),
    warrantyUntil: form.warrantyUntil,
    note: form.note.trim(),
    isActive: true,
  };
}
// Đổi trạng thái hoặc nơi giữ khi sửa: QLDA bắt nhập lý do (gửi kèm `reason`).
export function isSensitiveChange(current: RoomAsset, payload: ReturnType<typeof assetPayload>) {
  return (
    current.status !== payload.status ||
    String(current.currentProjectId || "") !== String(payload.currentProjectId || "") ||
    String(current.currentHolderType || "") !== String(payload.currentHolderType || "")
  );
}

// ── Xuất ngoài (sửa chữa / bảo hành / cho mượn) ────────────────────────────
export const OUTBOUND_TYPES: Record<string, string> = {
  REPAIR: "Gửi sửa chữa",
  WARRANTY: "Gửi bảo hành",
  LEND: "Cho mượn thiết bị",
  RENT: "Cho thuê/mượn đơn vị khác",
};
export const outboundStatus = (type: string) => (["REPAIR", "WARRANTY"].includes(type) ? "REPAIR" : "IN_USE");
export const outboundEligible = (assets: RoomAsset[]) => assets.filter((a) => !["IN_TRANSIT", "RETIRED"].includes(a.status));
const tidy = (s: string) => s.trim().replace(/\s+/g, " ");
// Số chuyến lưu theo trình duyệt, cùng khóa localStorage với QLDA để hai bên đánh số nối tiếp.
export const tripKey = (type: string, partner: string) => `tkda-outbound-trip-seq:${type}:${fold(partner || "unknown")}`;
export const tripName = (type: string, partner: string, seq: number) => `${OUTBOUND_TYPES[type] || "Xuất ngoài"} - ${tidy(partner)} - Chuyến ${String(seq).padStart(2, "0")}`;

export function outboundUpdates(
  assets: RoomAsset[],
  o: { type: string; partner: string; contact: string; returnDate: string; note: string; seq: number; operator: string; today: string },
) {
  const name = tripName(o.type, o.partner, o.seq);
  const ref = `XUAT-NGOAI-${o.today.replaceAll("-", "")}-${String(o.seq).padStart(2, "0")}`;
  const note = [
    `[${ref}] ${name}`,
    `Đơn vị nhận: ${o.partner.trim()}`,
    o.contact.trim() ? `Liên hệ: ${o.contact.trim()}` : "",
    o.returnDate ? `Dự kiến nhận lại: ${vnDate(o.returnDate)}` : "",
    o.note.trim() ? `Ghi chú: ${o.note.trim()}` : "",
    `Người duyệt/xuất: ${o.operator || "Admin"}`,
  ]
    .filter(Boolean)
    .join(" | ");
  return assets.map((a) => ({
    id: a.id,
    body: {
      deviceQr: a.deviceQr,
      assetCode: a.assetCode,
      name: a.name,
      deviceType: a.deviceType || "",
      serial: a.serial || "",
      status: outboundStatus(o.type),
      currentHolderType: "OUTSIDE",
      currentProjectId: "",
      location: o.partner.trim(),
      purchaseDate: a.purchaseDate || "",
      warrantyUntil: a.warrantyUntil || "",
      note: [a.note, note].filter(Boolean).join("\n"),
      reason: note,
      isActive: a.isActive !== false,
    },
  }));
}

// ── Điều chuyển ────────────────────────────────────────────────────────────
export function transferEligible(assets: RoomAsset[], source: string, fromProjectId: string) {
  if (source === "PROJECT") return assets.filter((a) => a.currentProjectId === fromProjectId && a.status === "IN_USE");
  return assets.filter((a) => a.status === "AVAILABLE" && !a.currentProjectId);
}

export function matchQr(assets: RoomAsset[], raw: string) {
  const qr = fold(raw);
  return qr ? assets.find((a) => fold(a.deviceQr) === qr) : undefined;
}

// Tra cứu bằng QR trên điện thoại: khớp Device QR, mã tài sản hoặc serial (QLDA: openMobileAssetLookup).
export function lookupAsset(assets: RoomAsset[], raw: string) {
  const q = fold(raw);
  if (!q) return undefined;
  return assets.find((a) => [a.deviceQr, a.assetCode, a.serial].map(fold).some((v) => v && (v === q || v.includes(q) || q.includes(v))));
}

// Ô tìm thiết bị để tích chọn: ≥2 ký tự, mã khớp đầu xếp trước, tối đa 30 kết quả.
export function searchTransferAssets(assets: RoomAsset[], query: string, limit = 30) {
  const q = fold(query);
  if (q.length < 2) return { matches: [] as RoomAsset[], total: 0 };
  const text = (a: RoomAsset) => fold([a.deviceQr, a.assetCode, a.name, a.serial, a.deviceType].filter(Boolean).join(" "));
  const code = (a: RoomAsset) => fold(`${a.deviceQr || ""} ${a.assetCode || ""} ${a.serial || ""}`);
  const all = assets
    .filter((a) => text(a).includes(q))
    .sort((l, r) => (code(l).startsWith(q) ? 0 : 1) - (code(r).startsWith(q) ? 0 : 1) || String(l.name || l.assetCode || "").localeCompare(String(r.name || r.assetCode || ""), "vi"));
  return { matches: all.slice(0, limit), total: all.length };
}

export type Receiver = { role: "PM" | "Leader"; name: string; label: string };
type ReceiverProject = { manager?: string; leader?: string; leaderLocked?: boolean };
type ReceiverStaff = { fullName: string; employeeCode?: string; role?: string; status?: string };

// Người nhận phiếu ở dự án nhận: PM, Leader (chưa khóa) và nhân sự đang tham gia có vai trò PM/Leader.
export function transferReceivers(project: ReceiverProject | undefined, staff: ReceiverStaff[] = []): Receiver[] {
  if (!project) return [];
  const out: Receiver[] = [];
  const seen = new Set<string>();
  const key = (s: string) => fold(s.replace(/\([^)]*\)/g, ""));
  const add = (r: Receiver) => {
    const name = r.name.trim();
    if (!name || key(name) === key("Chưa phân công")) return;
    const k = `${r.role}:${key(name)}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push(r);
  };
  if (project.manager) add({ role: "PM", name: project.manager, label: `PM dự án - ${project.manager}` });
  if (project.leader && !project.leaderLocked && project.leader !== project.manager)
    add({ role: "Leader", name: project.leader, label: `Leader dự án - ${project.leader}` });
  for (const s of staff) {
    if (s.status !== "active" || !/leader|pm|manager|quản lý/i.test(s.role || "")) continue;
    const role = /pm|manager|quản lý/i.test(s.role || "") ? "PM" : "Leader";
    const name = `${s.fullName}${s.employeeCode ? ` (${s.employeeCode})` : ""}`;
    add({ role, name, label: `${role} dự án - ${name}` });
  }
  return out;
}

export function transferError(t: { projectId: string; assetIds: string[]; receiver: string; source: string; fromProjectId: string }) {
  if (!t.projectId) return "Vui lòng chọn dự án nhận.";
  if (!t.assetIds.length) return "Vui lòng quét QR hoặc tìm và tích chọn ít nhất một thiết bị.";
  if (!t.receiver) return "Vui lòng chọn PM hoặc Leader dự án nhận để phụ trách nhận phiếu.";
  if (t.source === "PROJECT" && (!t.fromProjectId || t.fromProjectId === t.projectId)) return "Khi chuyển từ dự án khác, cần chọn dự án gửi khác dự án nhận.";
  return "";
}

export const shipmentSource = (s: RoomShipment) => s.fromProjectName || (s.fromHolderType === "WAREHOUSE" ? "Kho tài sản phòng" : s.fromHolderRef || "-");
export const shipmentTarget = (s: RoomShipment) => s.toProjectName || s.projectName || s.toHolderRef || "-";
export const canCancelShipment = (s: RoomShipment) => ["DRAFT", "DISPATCHED"].includes(s.status);
