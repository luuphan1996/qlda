// Thiết bị dự án — cùng nhãn, cảnh báo và bảng tổng hợp với tab Thiết bị của QLDA
// (app.js: assetStatusLabels, getEquipmentWarning, buildProjectEquipmentRows, exportProjectEquipmentExcel).
import { sheet, vnDate } from "../export";
import type { Shipment } from "./receive";

export type CompanyAsset = {
  id: string;
  deviceQr: string;
  assetCode: string;
  name: string;
  deviceType?: string;
  serial?: string;
  status: string;
  location?: string;
  currentProjectName?: string;
  warrantyUntil?: string | null;
};
export type ExternalEquipment = {
  id: string;
  projectId?: string;
  temporaryCode: string;
  name: string;
  batchName?: string;
  equipmentType?: string;
  sourceType: string;
  providerName?: string;
  quantity: number;
  brokenQuantity?: number;
  effectiveQuantity?: number;
  conditionOnReceive?: string;
  status: string;
  startDate?: string;
  billingStartDate?: string;
  billingEffectiveStartDate?: string;
  billingEndDate?: string;
  expectedReturnDate?: string | null;
  actualReturnDate?: string | null;
  dailyCost: number;
  billableDays?: number;
  accruedCost?: number;
  documentUrl?: string;
  imageUrl?: string;
  note?: string;
};

export const ASSET_STATUS: Record<string, string> = {
  AVAILABLE: "Sẵn sàng",
  IN_TRANSIT: "Đang vận chuyển",
  IN_USE: "Đang sử dụng",
  REPAIR: "Bảo trì",
  BROKEN: "Hư hỏng",
  RETIRED: "Ngừng sử dụng",
};
export const EXTERNAL_STATUS: Record<string, string> = {
  PROPOSED: "Đang đề xuất",
  IN_USE: "Đang sử dụng",
  RETURN_SOON: "Sắp đến hạn trả",
  RETURNED: "Đã trả",
  DAMAGED: "Hư hỏng",
  LOST: "Mất",
  CANCELLED: "Hủy",
  CONVERTED: "Đã chuyển tài sản",
};
export const EXTERNAL_SOURCE: Record<string, string> = {
  THUE_NGOAI: "Thuê ngoài",
  MUON_DON_VI_KHAC: "Mượn đơn vị khác",
  CHU_DAU_TU_CAP: "Chủ đầu tư cấp",
  NHA_THAU_PHU_CAP: "Nhà thầu phụ cấp",
  DOI_DU_AN_TU_CAP: "Đội dự án tự cấp",
  KHAC: "Khác",
};
export const EXTERNAL_CONDITION: Record<string, string> = {
  NEW: "Mới",
  GOOD: "Tốt",
  USED_GOOD: "Đã qua sử dụng - còn tốt",
  NEEDS_CHECK: "Cần kiểm tra",
  DAMAGED: "Có hư hỏng",
};
export const HISTORY_REF: Record<string, string> = {
  SHIPMENT: "Phiếu chuyển",
  SHIPMENT_RECONCILE: "Đối soát phiếu",
  MAINTENANCE: "Bảo trì",
  EXTERNAL: "Thuê/mượn",
  MANUAL: "Cập nhật tay",
};

const midnight = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
const day = (value: string) => {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
};
export const isOverdue = (value?: string | null, now = new Date()) => Boolean(value && day(value) < midnight(now));
export function isDueSoon(value: string | null | undefined, days: number, now = new Date()) {
  if (!value) return false;
  const diff = (day(value) - midnight(now)) / 86_400_000;
  return diff >= 0 && diff <= days;
}

export function assetWarning(asset: CompanyAsset, now = new Date()) {
  if (["BROKEN", "REPAIR"].includes(asset.status)) return "Cần xử lý bảo trì";
  if (asset.status === "IN_TRANSIT") return "Chờ xác nhận nhận";
  if (isOverdue(asset.warrantyUntil, now)) return "Đã hết bảo hành";
  if (isDueSoon(asset.warrantyUntil, 30, now)) return "Sắp hết bảo hành";
  return "Ổn định";
}

export function externalWarning(item: ExternalEquipment, now = new Date()) {
  if (!item.documentUrl) return "Thiếu hồ sơ";
  if (!item.actualReturnDate && isOverdue(item.expectedReturnDate, now)) return "Quá hạn trả";
  if (!item.actualReturnDate && isDueSoon(item.expectedReturnDate, 7, now)) return "Sắp đến hạn trả";
  if (["DAMAGED", "LOST"].includes(item.status)) return "Rủi ro chi phí";
  return "Ổn định";
}

export const pendingItems = (shipment: Shipment) => (shipment.items || []).filter((item) => !(item as { receivedFlag?: boolean }).receivedFlag);
const money = (n: number) => `${Math.round(Number(n || 0)).toLocaleString("vi-VN")} đ`;

export function equipmentKpis(company: CompanyAsset[], external: ExternalEquipment[], shipments: Shipment[], now = new Date()) {
  const pending = shipments.reduce((sum, s) => sum + pendingItems(s).length, 0);
  const externalCount = external.reduce((sum, i) => sum + Number(i.quantity || 1), 0);
  const attention =
    company.filter((a) => ["BROKEN", "REPAIR", "IN_TRANSIT"].includes(a.status)).length + external.filter((i) => externalWarning(i, now) !== "Ổn định").length;
  return {
    total: company.length + pending + externalCount,
    company: company.length,
    inTransit: pending,
    external: externalCount,
    attention: attention + pending,
    missingDocs: external.filter((i) => !i.documentUrl && !i.imageUrl).length,
    cost: external.reduce((sum, i) => sum + Number(i.accruedCost || 0), 0),
  };
}

export type EquipmentRow = {
  source: string;
  code: string;
  subCode: string;
  name: string;
  meta: string;
  quantity: number;
  statusLabel: string;
  location: string;
  provider: string;
  term: string;
  cost: string;
  warning: string;
};

// Bảng "Tất cả thiết bị" và file Excel: tài sản công ty → đang chuyển/chờ nhận → thuê/mượn.
export function equipmentRows(company: CompanyAsset[], external: ExternalEquipment[], shipments: Shipment[], now = new Date()): EquipmentRow[] {
  return [
    ...company.map((a) => ({
      source: "Tài sản công ty",
      code: a.deviceQr || a.assetCode || "-",
      subCode: a.assetCode || a.serial || "",
      name: a.name || "-",
      meta: `${a.deviceType || "Chưa phân loại"}${a.serial ? ` · Serial ${a.serial}` : ""}`,
      quantity: 1,
      statusLabel: ASSET_STATUS[a.status] || a.status || "-",
      location: a.location || a.currentProjectName || "Dự án đang giữ",
      provider: "",
      term: a.warrantyUntil ? `BH đến ${vnDate(a.warrantyUntil)}` : "Không có hạn",
      cost: "-",
      warning: assetWarning(a, now),
    })),
    ...shipments.flatMap((s) =>
      pendingItems(s).map((item) => {
        const it = item as { deviceQr?: string; assetCode?: string; assetName?: string; name?: string };
        const sh = s as Shipment & { fromProjectName?: string; fromHolderType?: string; toProjectName?: string; projectName?: string; assignedReceiverName?: string; note?: string; dispatchedAt?: string };
        return {
          source: "Đang vận chuyển/chờ nhận",
          code: it.deviceQr || it.assetCode || "-",
          subCode: s.shipmentCode || "",
          name: it.assetName || it.name || "-",
          meta: `${sh.fromProjectName || sh.fromHolderType || "Nguồn chuyển"} → ${sh.toProjectName || sh.projectName || "Dự án"}`,
          quantity: 1,
          statusLabel: "Chờ dự án nhận",
          location: sh.assignedReceiverName || "Chưa chỉ định người nhận",
          provider: sh.note || "",
          term: sh.dispatchedAt ? `Chuyển ${vnDate(sh.dispatchedAt)}` : "Đang vận chuyển",
          cost: "-",
          warning: "Cần xác nhận nhận thiết bị",
        };
      }),
    ),
    ...external.map((i) => ({
      source: EXTERNAL_SOURCE[i.sourceType] || "Thuê/Mượn",
      code: i.temporaryCode || "-",
      subCode: i.batchName || "",
      name: i.name || "-",
      meta: `${i.equipmentType || "Chưa phân loại"}${i.batchName ? ` · ${i.batchName}` : ""}`,
      quantity: Number(i.quantity || 1),
      statusLabel: EXTERNAL_STATUS[i.status] || i.status || "-",
      location: i.providerName || "Chưa có đơn vị",
      provider: i.documentUrl || i.imageUrl ? "Đã có hồ sơ" : "Thiếu hồ sơ",
      term: `${vnDate(i.startDate)} - ${i.expectedReturnDate ? vnDate(i.expectedReturnDate) : "Chưa chốt"}`,
      cost: money(i.accruedCost || 0),
      warning: externalWarning(i, now),
    })),
  ];
}

export function equipmentExportSheet(rows: EquipmentRow[]) {
  return sheet(
    "Thiết bị dự án",
    ["STT", "Nguồn", "Mã/QR", "Mã phụ", "Tên thiết bị", "Phân loại", "Số lượng", "Trạng thái", "Đơn vị/Vị trí", "Hồ sơ", "Thời hạn", "Chi phí"],
    rows.map((r, i) => [i + 1, r.source, r.code, r.subCode, r.name, r.meta, r.quantity, r.statusLabel, r.location, r.provider, r.term, r.cost]),
  );
}

// Lô thuê/mượn: kiểm tra giống form QLDA trước khi gửi.
export type BatchItem = { name: string; quantity: number; brokenQuantity: number; dailyCost: number };
export function batchError(batchName: string, items: BatchItem[]) {
  if (!batchName.trim()) return "Vui lòng nhập tên lô thiết bị.";
  if (!items.length || items.some((i) => !i.name.trim() || !Number.isInteger(i.quantity) || i.quantity < 1 || !Number.isFinite(i.dailyCost) || i.dailyCost < 0))
    return "Vui lòng nhập đầy đủ tên thiết bị, số lượng và chi phí theo ngày hợp lệ.";
  if (items.some((i) => !Number.isInteger(i.brokenQuantity) || i.brokenQuantity < 0 || i.brokenQuantity > i.quantity))
    return "Số máy hỏng/không sử dụng không được lớn hơn số lượng thuê.";
  return "";
}

export const SHIPMENT_STATUS: Record<string, string> = {
  DRAFT: "Bản nháp",
  DISPATCHED: "Đã chuyển - chờ nhận",
  RECEIVED_PARTIAL: "Đã nhận một phần",
  RECEIVED_FULL: "Đã nhận đầy đủ",
  CANCELLED: "Đã hủy",
};

const escapeHtml = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// Biên bản bàn giao thiết bị (giống printShipment của QLDA).
export function shipmentSlipHtml(shipment: Shipment & { fromHolderRef?: string; toHolderRef?: string; projectName?: string }) {
  const source = shipment.fromProjectName || (shipment.fromHolderType === "WAREHOUSE" ? "Kho tài sản phòng" : shipment.fromHolderRef || "-");
  const target = shipment.toProjectName || shipment.projectName || shipment.toHolderRef || "-";
  const rows = (shipment.items || [])
    .map((item, i) => {
      const it = item as typeof item & { outCondition?: string; exceptionNote?: string };
      return `<tr><td>${i + 1}</td><td>${escapeHtml(it.deviceQr)}</td><td>${escapeHtml(it.assetCode)}</td><td>${escapeHtml(it.assetName)}</td><td>${escapeHtml(it.outCondition)}</td><td>${escapeHtml(it.inCondition)}</td><td>${escapeHtml(it.exceptionType)} ${escapeHtml(it.exceptionNote)}</td></tr>`;
    })
    .join("");
  return `<html><head><meta charset="utf-8"><title>Biên bản bàn giao ${escapeHtml(shipment.shipmentCode)}</title><style>
body { font-family: Arial, sans-serif; color: #0f172a; padding: 28px; }
h1 { font-size: 22px; margin: 0 0 8px; text-transform: uppercase; }
.meta { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 24px; margin: 18px 0; }
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: left; vertical-align: top; }
th { background: #f1f5f9; }
.sign { display: grid; grid-template-columns: 1fr 1fr; gap: 80px; margin-top: 42px; text-align: center; font-weight: 700; }
</style></head><body>
<h1>Biên bản bàn giao thiết bị</h1>
<div>Mã phiếu: <strong>${escapeHtml(shipment.shipmentCode)}</strong></div>
<div class="meta"><div>Nguồn chuyển: <strong>${escapeHtml(source)}</strong></div><div>Dự án nhận: <strong>${escapeHtml(target)}</strong></div>
<div>Trạng thái: <strong>${escapeHtml(SHIPMENT_STATUS[shipment.status] || "Chưa xác định")}</strong></div><div>Ngày tạo: <strong>${escapeHtml(vnDate(shipment.createdAt))}</strong></div></div>
<table><thead><tr><th>STT</th><th>QR</th><th>Mã TS</th><th>Thiết bị</th><th>Tình trạng xuất</th><th>Tình trạng nhận</th><th>Ghi chú</th></tr></thead><tbody>${rows}</tbody></table>
<div class="sign"><div>Bên giao</div><div>Bên nhận</div></div>
<script>window.print()</script></body></html>`;
}
