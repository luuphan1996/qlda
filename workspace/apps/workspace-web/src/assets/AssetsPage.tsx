import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { askText } from "../ui/dialogs";
import { api, type Bootstrap, type Project, type StaffMember } from "../api";
import "../cost/cost.css";
import { exportWorkbook, vnDate } from "../export";
import { ASSET_STATUS, EXTERNAL_CONDITION, EXTERNAL_SOURCE, EXTERNAL_STATUS, SHIPMENT_STATUS, assetWarning, externalWarning, shipmentSlipHtml } from "../field/equipment";
import { ExternalForm, HistoryDialog } from "../field/EquipmentHub";
import { QrScanner } from "../field/QrScanner";
import "../field/field.css";
import type { Route } from "../route";
import { navigate } from "../route";
import {
  EMPTY_INVENTORY,
  EMPTY_OVERVIEW,
  INVENTORY_PAGE_SIZE,
  OUTBOUND_TYPES,
  SHIPMENT_PAGE_SIZE,
  STATUS_COLORS,
  assetPayload,
  canCancelShipment,
  filterInventory,
  filterOverview,
  holderLabel,
  inventoryExportSheet,
  inventoryQuery,
  isSensitiveChange,
  lookupAsset,
  matchQr,
  outboundEligible,
  outboundUpdates,
  overviewCharts,
  overviewSummary,
  roomKpis,
  searchTransferAssets,
  shipmentSource,
  shipmentTarget,
  suggestQr,
  transferEligible,
  transferError,
  transferReceivers,
  tripKey,
  tripName,
  type AssetForm,
  type Facets,
  type InventoryFilters,
  type OverviewFilters,
  type Page,
  type RoomAsset,
  type RoomExternal,
  type RoomShipment,
} from "./model";
import { loadQrLib, printQrLabels, qrDataUrl } from "./qr";
import "./assets.css";

type Tab = "overview" | "inventory" | "shipments" | "external";
const TABS: [Tab, string][] = [
  ["overview", "Tổng quan"],
  ["inventory", "Kho tài sản công ty"],
  ["shipments", "Phiếu chuyển"],
  ["external", "Thuê/mượn toàn phòng"],
];
const money = (n: number) => `${Math.round(Number(n || 0)).toLocaleString("vi-VN")} đ`;
const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const ask = (question: string, fallback: string) => askText(question, { defaultValue: fallback });
const rowsOf = <T,>(v: T[] | { rows?: T[] } | undefined) => (Array.isArray(v) ? v : v?.rows || []);

// Bộ lọc nhớ theo trình duyệt (QLDA cũng lưu localStorage), đọc/ghi đều bọc try.
function stored<T extends object>(key: string, fallback: T): T {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) || "{}") };
  } catch {
    return fallback;
  }
}
function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* trình duyệt chặn lưu: bỏ qua */
  }
}

type Dialog = { kind: "asset"; asset: RoomAsset | null } | { kind: "outbound" } | { kind: "transfer" } | { kind: "external" } | { kind: "history"; asset: RoomAsset };

// Quản lý tài sản phòng — thay màn #/assets của QLDA (chỉ Admin; server kiểm isAssetAdmin).
export function AssetsPage({ boot, route }: { boot: Bootstrap; route: Route }) {
  const actor = boot.actor;
  const tab = (TABS.find(([k]) => k === route.params.get("tab"))?.[0] || "overview") as Tab;
  const setTab = (next: Tab) => navigate("assets", { tab: next === "overview" ? undefined : next });
  const [projects, setProjects] = useState<Project[]>([]);
  const [assets, setAssets] = useState<RoomAsset[]>();
  const [external, setExternal] = useState<RoomExternal[]>([]);
  const [externalSummary, setExternalSummary] = useState<{ active?: number; activeCost?: number }>({});
  const [shipmentSummary, setShipmentSummary] = useState<Record<string, number>>({});
  const [version, setVersion] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [lookup, setLookup] = useState(false);
  const [inventoryFilters, setInventoryFilters] = useState<InventoryFilters>(() => stored("tkda.assetInventoryFilters", EMPTY_INVENTORY));

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    let live = true;
    setError("");
    Promise.all([api.projectList(), api.roomAssets(), api.roomExternal(new URLSearchParams()), api.roomExternalSummary(), api.roomShipments(new URLSearchParams({ page: "1", pageSize: "1" }))])
      .then(([p, a, ext, sum, ship]) => {
        if (!live) return;
        setProjects(p);
        setAssets(a);
        setExternal(rowsOf(ext));
        setExternalSummary(sum.summary || {});
        setShipmentSummary(Array.isArray(ship) ? {} : ship.summary || {});
      })
      .catch((e) => {
        if (!live) return;
        setError(errText(e, "Không tải được dữ liệu tài sản"));
        setAssets((prev) => prev || []);
      });
    return () => {
      live = false;
    };
  }, [version]);

  async function act(fn: () => Promise<unknown>, message: string) {
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(message);
      reload();
      return true;
    } catch (e) {
      setError(errText(e, "Thao tác thất bại"));
      return false;
    }
  }

  // Quét QR tra cứu: khớp Device QR / mã / serial → mở Kho với bộ lọc mã.
  const onLookup = useCallback(
    (raw: string) => {
      const asset = lookupAsset(assets || [], raw);
      if (!asset) return setError(`Không tìm thấy thiết bị: ${raw}`);
      setLookup(false);
      setError("");
      const next = { ...EMPTY_INVENTORY, code: asset.deviceQr || asset.assetCode || raw };
      setInventoryFilters(next);
      store("tkda.assetInventoryFilters", next);
      setNotice(`Đã mở ${asset.name || asset.assetCode || asset.deviceQr}`);
      navigate("assets", { tab: "inventory" });
    },
    [assets],
  );

  if (!assets) return <p className="wc-muted">Đang tải…</p>;
  const userId = actor.employeeCode || actor.username || "";

  return (
    <section className="fd-page eq-page as-page">
      <header className="as-head">
        <div>
          <small>Trung tâm điều phối tài sản</small>
          <p>Tài sản công ty có QR và thiết bị thuê/mượn của mọi dự án trên một màn.</p>
        </div>
        <span className="as-head-actions">
          <button type="button" className="cr-btn ghost" onClick={() => setLookup((v) => !v)}>
            ⌖ Quét QR tra cứu
          </button>
          <button type="button" className="cr-btn ghost" onClick={() => setDialog({ kind: "outbound" })}>
            Xuất ngoài
          </button>
          <button type="button" className="cr-btn ghost" onClick={() => setDialog({ kind: "transfer" })}>
            Điều chuyển
          </button>
          <button type="button" className="cr-btn" onClick={() => setDialog({ kind: "asset", asset: null })}>
            ＋ Thêm tài sản
          </button>
        </span>
      </header>
      {lookup && <QrScanner onScan={onLookup} onClose={() => setLookup(false)} />}
      <div className="fd-viewtabs as-tabs" role="tablist" aria-label="Quản lý tài sản phòng">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "is-on" : ""} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {error && <output className="cr-error">{error}</output>}
      {notice && <output key={notice} className="pj-staff-notice">{notice}</output>}

      {tab === "overview" && <Overview assets={assets} external={external} projects={projects} externalSummary={externalSummary} shipmentSummary={shipmentSummary} />}
      {tab === "inventory" && (
        <Inventory
          all={assets}
          version={version}
          filters={inventoryFilters}
          onFilters={(f) => {
            setInventoryFilters(f);
            store("tkda.assetInventoryFilters", f);
          }}
          onEdit={(asset) => setDialog({ kind: "asset", asset })}
          onHistory={(asset) => setDialog({ kind: "history", asset })}
          onPrint={(asset) => void printQrLabels(asset).catch((e) => setError(errText(e, "Không in được QR")))}
          onResolve={async (asset) => {
            const reason = await ask("Xác nhận tài sản đã được xử lý bảo trì? Nhập ghi chú:", "Thiết bị đã kiểm tra, hoạt động ổn định và có thể đưa lại vào sử dụng");
            if (reason) void act(() => api.resolveAssetMaintenance(asset.id, reason), "Đã đóng phiếu bảo trì và cập nhật trạng thái tài sản.");
          }}
          onDamage={async (asset) => {
            const reason = await ask(`Báo hỏng ${asset.name}? Mô tả tình trạng:`, "Thiết bị hỏng hoặc cần bảo trì, dừng sử dụng để xử lý");
            if (reason) void act(() => api.reportAssetDamage(asset.id, reason, userId), `Đã báo hỏng ${asset.name}.`);
          }}
          onError={setError}
        />
      )}
      {tab === "shipments" && (
        <Shipments
          version={version}
          onCancel={async (s) => {
            const reason = await ask(`Hủy phiếu chuyển ${s.shipmentCode}? Nhập lý do:`, "Hủy theo điều phối Admin");
            if (reason) void act(() => api.cancelShipment(s.id, reason), `Đã hủy phiếu ${s.shipmentCode}.`);
          }}
          onError={setError}
        />
      )}
      {tab === "external" && <ExternalRoom version={version} onAdd={() => setDialog({ kind: "external" })} onError={setError} />}

      {dialog?.kind === "asset" && (
        <AssetDialog
          asset={dialog.asset}
          projects={projects}
          onClose={() => setDialog(null)}
          onSaved={(message) => {
            setDialog(null);
            setNotice(message);
            reload();
          }}
        />
      )}
      {dialog?.kind === "history" && <HistoryDialog asset={dialog.asset} onClose={() => setDialog(null)} />}
      {dialog?.kind === "outbound" && (
        <OutboundDialog
          assets={assets}
          operator={actor.name || actor.username || "Admin"}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setDialog(null);
            setNotice(message);
            reload();
          }}
        />
      )}
      {dialog?.kind === "transfer" && (
        <TransferDialog
          assets={assets}
          projects={projects}
          userId={userId}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setDialog(null);
            setNotice(message);
            reload();
          }}
        />
      )}
      {dialog?.kind === "external" && (
        <ExternalForm
          projects={projects}
          item={null}
          actorName={actor.name}
          onClose={() => setDialog(null)}
          onSaved={(message) => {
            setDialog(null);
            setNotice(message);
            reload();
          }}
        />
      )}
    </section>
  );
}

// ── Tổng quan ──────────────────────────────────────────────────────────────
function Overview({
  assets,
  external,
  projects,
  externalSummary,
  shipmentSummary,
}: {
  assets: RoomAsset[];
  external: RoomExternal[];
  projects: Project[];
  externalSummary: { active?: number; activeCost?: number };
  shipmentSummary: Record<string, number>;
}) {
  const [filters, setFilters] = useState<OverviewFilters>(() => stored("tkda.assetOverviewFilters", EMPTY_OVERVIEW));
  const update = (patch: Partial<OverviewFilters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    store("tkda.assetOverviewFilters", next);
  };
  const shown = filterOverview(assets, filters);
  const k = roomKpis(shown, external, externalSummary);
  const s = overviewSummary(shown, external, projects, shipmentSummary, [], externalSummary);
  const c = overviewCharts(shown, external, projects);
  const types = [...new Set(assets.map((a) => a.deviceType).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, "vi"));
  const statuses = [...new Set(assets.map((a) => a.status).filter(Boolean))];
  const held = new Set(assets.map((a) => a.currentProjectId).filter(Boolean));
  const statusMax = Math.max(1, ...c.status.map((x) => x.value));
  const typeMax = Math.max(1, ...c.types.map((x) => x.value));
  const projectMax = Math.max(1, ...c.projects.map((x) => x.total));
  const extMax = Math.max(1, ...c.external.map((x) => x.cost));
  const filtered = Object.values(filters).some(Boolean);

  return (
    <>
      <section className="as-filters" aria-label="Lọc nhanh tổng quan tài sản">
        <label className="cr-field">
          <span>Loại máy</span>
          <select value={filters.deviceType} onChange={(e) => update({ deviceType: e.target.value })}>
            <option value="">Tất cả loại máy</option>
            {types.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label className="cr-field">
          <span>Trạng thái</span>
          <select value={filters.status} onChange={(e) => update({ status: e.target.value })}>
            <option value="">Tất cả trạng thái</option>
            <option value="__attention">Cần xử lý</option>
            {statuses.map((st) => (
              <option key={st} value={st}>
                {ASSET_STATUS[st] || st}
              </option>
            ))}
          </select>
        </label>
        <label className="cr-field">
          <span>Tình trạng phân bổ</span>
          <select value={filters.condition} onChange={(e) => update({ condition: e.target.value })}>
            <option value="">Tất cả tình trạng</option>
            <option value="warehouse">Trong kho</option>
            <option value="allocated">Đang ở dự án</option>
            <option value="transit">Đang vận chuyển</option>
            <option value="attention">Cần xử lý</option>
          </select>
        </label>
        <label className="cr-field">
          <span>Dự án</span>
          <select value={filters.projectId} onChange={(e) => update({ projectId: e.target.value })}>
            <option value="">Tất cả dự án</option>
            {projects
              .filter((p) => held.has(p.id))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.projectCode ? `${p.projectCode} - ` : ""}
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        {filtered && (
          <button type="button" className="cr-btn small ghost" onClick={() => update(EMPTY_OVERVIEW)}>
            Xóa bộ lọc
          </button>
        )}
      </section>
      <div className="eq-kpis">
        {(
          [
            ["Tài sản phù hợp", k.total],
            ["Sẵn sàng trong kho", k.warehouse],
            ["Đang phân bổ", k.allocated],
            ["Đang vận chuyển", k.transit],
            ["Hư hỏng/Bảo trì", k.issue],
            ["Cần xử lý theo bảng", k.attention],
            ["Thuê/Mượn toàn phòng", k.externalQuantity],
            ["Chi phí thuê toàn phòng", money(k.externalCost)],
          ] as [string, number | string][]
        ).map(([label, value]) => (
          <article key={label} className={["Hư hỏng/Bảo trì", "Cần xử lý theo bảng"].includes(label) && Number(value) > 0 ? "is-warn" : ""}>
            <span>{label}</span>
            <b>{value}</b>
          </article>
        ))}
      </div>
      <div className="as-overview">
        <article className="as-card">
          <small>Tổng quan phân bổ</small>
          <h3>
            {s.allocated}/{s.total} thiết bị đang ở dự án
          </h3>
          <div className="as-util">
            {s.segments.map((seg) => (
              <div key={seg.key}>
                <span>{seg.label}</span>
                <b>{seg.value}</b>
                <i className={`as-util-${seg.key}`} style={{ width: `${seg.pct}%` }} />
              </div>
            ))}
          </div>
        </article>
        <article className="as-card">
          <h4>Top dự án đang giữ thiết bị</h4>
          {s.topProjects.length === 0 && <p className="cr-muted">Chưa có dự án đang giữ thiết bị.</p>}
          <ul className="as-rank">
            {s.topProjects.map((p) => (
              <li key={`${p.code}-${p.name}`}>
                <b>
                  {p.code ? `${p.code} - ` : ""}
                  {p.name}
                </b>
                <small>
                  {p.total} thiết bị{p.issues ? `, ${p.issues} cần xử lý` : ""}
                </small>
              </li>
            ))}
          </ul>
        </article>
        <article className="as-card">
          <h4>Cảnh báo nhanh</h4>
          <ul className="as-alerts">
            {s.alerts.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </article>
      </div>
      <div className="as-charts">
        <Bars title="Theo trạng thái" total={`${shown.length} thiết bị`} rows={c.status.map((x) => ({ label: x.label, value: x.value, width: x.value / statusMax, color: STATUS_COLORS[x.key], text: String(x.value) }))} />
        <Bars title="Theo loại máy" total={`${c.typeCount} loại`} rows={c.types.map((x) => ({ label: x.label, value: x.value, width: x.value / typeMax, text: String(x.value) }))} empty="Chưa có dữ liệu" />
        <Bars
          title="Theo dự án đang giữ"
          total={`${c.projectCount} dự án`}
          rows={c.projects.map((x) => ({ label: x.label, value: x.total, width: x.total / projectMax, text: x.issue ? `${x.total} · ${x.issue} cần xử lý` : String(x.total), warn: x.issue > 0 }))}
          empty="Chưa phân bổ"
        />
        <Bars
          title="Chi phí thuê/mượn theo dự án"
          total={money(c.externalTotal)}
          rows={c.external.map((x) => ({ label: x.label, value: x.cost, width: x.cost / extMax, text: money(x.cost), color: "var(--as-violet)" }))}
          empty="Chưa có chi phí"
        />
      </div>
    </>
  );
}

type BarRow = { label: string; value: number; width: number; text: string; color?: string; warn?: boolean };
function Bars({ title, total, rows, empty = "Chưa có dữ liệu" }: { title: string; total: string; rows: BarRow[]; empty?: string }) {
  return (
    <article className="as-card as-bars">
      <header>
        <h4>{title}</h4>
        <small>{total}</small>
      </header>
      {rows.length === 0 && <p className="cr-muted">{empty}</p>}
      <ul>
        {rows.map((r) => (
          <li key={r.label} title={`${r.label}: ${r.text}`}>
            <span>{r.label}</span>
            <i>
              <b style={{ width: `${Math.max(r.value ? 3 : 0, Math.round(r.width * 100))}%`, background: r.color }} className={r.warn ? "warn" : ""} />
            </i>
            <em>{r.text}</em>
          </li>
        ))}
      </ul>
    </article>
  );
}

// ── Kho tài sản công ty ────────────────────────────────────────────────────
function Inventory({
  all,
  version,
  filters,
  onFilters,
  onEdit,
  onHistory,
  onPrint,
  onResolve,
  onDamage,
  onError,
}: {
  all: RoomAsset[];
  version: number;
  filters: InventoryFilters;
  onFilters: (f: InventoryFilters) => void;
  onEdit: (a: RoomAsset) => void;
  onHistory: (a: RoomAsset) => void;
  onPrint: (a: RoomAsset) => void;
  onResolve: (a: RoomAsset) => void;
  onDamage: (a: RoomAsset) => void;
  onError: (message: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<RoomAsset>>();
  const [code, setCode] = useState(filters.code);
  useEffect(() => setCode(filters.code), [filters.code]);
  useEffect(() => {
    let live = true;
    api
      .roomAssetPage(inventoryQuery(filters, page))
      .then((d) => live && setData(d))
      .catch((e) => live && onError(errText(e, "Không tải được kho tài sản")));
    return () => {
      live = false;
    };
  }, [filters, page, version, onError]);
  // Gõ mã: chờ 300ms rồi mới lọc ở server.
  useEffect(() => {
    if (code === filters.code) return;
    const t = window.setTimeout(() => {
      setPage(1);
      onFilters({ ...filters, code });
    }, 300);
    return () => window.clearTimeout(t);
  }, [code, filters, onFilters]);
  const set = (patch: Partial<InventoryFilters>) => {
    setPage(1);
    onFilters({ ...filters, ...patch });
  };
  const facets: Facets = data?.facets || {};
  const types = (facets.deviceTypes?.length ? facets.deviceTypes : all.map((a) => a.deviceType || "__unclassified")).filter((t) => t && t !== "__unclassified");
  const hasUnclassified = (facets.deviceTypes || []).includes("__unclassified") || all.some((a) => !a.deviceType);
  const statuses = facets.statuses?.length ? facets.statuses : [...new Set(all.map((a) => a.status))];
  const projectMap = new Map<string, string>();
  for (const p of facets.projects?.length ? facets.projects : all.filter((a) => a.currentProjectId).map((a) => ({ id: a.currentProjectId!, name: a.currentProjectName || "Dự án chưa rõ" })))
    projectMap.set(p.id, p.name);
  const locations = [...new Set(facets.locations?.length ? facets.locations : all.map((a) => a.location).filter(Boolean))] as string[];
  const total = data?.total || 0;
  const pageSize = data?.pageSize || INVENTORY_PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(page, pages);
  const filtered = Object.values(filters).some(Boolean);
  const rows = data?.rows || [];

  return (
    <section className="eq-group">
      <div className="as-filters">
        <label className="cr-field">
          <span>QR/Mã</span>
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Tìm QR, mã tài sản…" />
        </label>
        <label className="cr-field">
          <span>Loại máy</span>
          <select value={filters.deviceType} onChange={(e) => set({ deviceType: e.target.value })}>
            <option value="">Tất cả loại máy</option>
            {[...new Set(types)]
              .sort((a, b) => a.localeCompare(b, "vi"))
              .map((t) => (
                <option key={t}>{t}</option>
              ))}
            {hasUnclassified && <option value="__unclassified">Chưa phân loại</option>}
          </select>
        </label>
        <label className="cr-field">
          <span>Trạng thái</span>
          <select value={filters.status} onChange={(e) => set({ status: e.target.value })}>
            <option value="">Tất cả trạng thái</option>
            <option value="__attention">Cần xử lý</option>
            {statuses.map((st) => (
              <option key={st} value={st}>
                {ASSET_STATUS[st] || st}
              </option>
            ))}
          </select>
        </label>
        <label className="cr-field">
          <span>Dự án/Vị trí</span>
          <select value={filters.project} onChange={(e) => set({ project: e.target.value })}>
            <option value="">Tất cả dự án/vị trí</option>
            <option value="__warehouse">Kho tài sản phòng</option>
            {projectMap.size > 0 && (
              <optgroup label="Theo dự án">
                {[...projectMap]
                  .sort((a, b) => a[1].localeCompare(b[1], "vi"))
                  .map(([id, name]) => (
                    <option key={id} value={`project:${id}`}>
                      {name}
                    </option>
                  ))}
              </optgroup>
            )}
            {locations.length > 0 && (
              <optgroup label="Theo vị trí">
                {locations
                  .sort((a, b) => a.localeCompare(b, "vi"))
                  .map((l) => (
                    <option key={l} value={`location:${l}`}>
                      {l}
                    </option>
                  ))}
              </optgroup>
            )}
          </select>
        </label>
        <label className="cr-field">
          <span>Bảo hành</span>
          <select value={filters.warranty} onChange={(e) => set({ warranty: e.target.value })}>
            <option value="">Tất cả bảo hành</option>
            <option value="valid">Còn hạn</option>
            <option value="expiring">Sắp hết hạn</option>
            <option value="expired">Đã hết hạn</option>
            <option value="missing">Chưa có thông tin</option>
          </select>
        </label>
        {filtered && (
          <button type="button" className="cr-btn small ghost" onClick={() => set(EMPTY_INVENTORY)}>
            Xóa lọc
          </button>
        )}
      </div>
      <div className="eq-bar">
        <small className="cr-muted">
          {data
            ? total
              ? `Đang xem ${(current - 1) * pageSize + 1}–${Math.min(current * pageSize, total)} / ${total} tài sản${filtered ? " theo bộ lọc" : ""}. Cần xử lý: ${data.summary?.attention ?? 0}.`
              : filtered
                ? "Không có tài sản theo bộ lọc hiện tại."
                : "Chưa có tài sản công ty."
            : "Đang tải…"}
        </small>
        <button
          type="button"
          className="cr-btn ghost"
          onClick={() => {
            const list = filterInventory(all, filters);
            exportWorkbook(null, `danh-sach-tai-san-qr-${new Date().toISOString().slice(0, 10)}`, [inventoryExportSheet(list)]).catch((e) => onError(errText(e, "Không xuất được Excel")));
          }}
        >
          ⤓ Xuất Excel
        </button>
      </div>
      <ul className="eq-list">
        {data && rows.length === 0 && <li className="fd-empty">{filtered ? "Không có tài sản phù hợp. Hãy đổi hoặc xóa bớt bộ lọc." : "Chưa có tài sản công ty. Thêm tài sản có QR để bắt đầu phân bổ cho dự án."}</li>}
        {rows.map((a) => {
          const warn = assetWarning(a);
          return (
            <li key={a.id}>
              <span className="eq-main">
                <b>{a.name}</b>
                <small>
                  {a.deviceQr} · {a.assetCode} · {a.deviceType || "Chưa phân loại"} · {a.serial || "Không serial"}
                </small>
                <small>
                  {holderLabel(a)}
                  {a.location && a.location !== holderLabel(a) ? ` · ${a.location}` : ""} · BH {a.warrantyUntil ? vnDate(a.warrantyUntil) : "chưa có"}
                </small>
              </span>
              <span className="eq-side">
                <small className={`as-status as-st-${a.status}`}>{ASSET_STATUS[a.status] || a.status}</small>
                <i className={warn === "Ổn định" ? "ok" : "warn"}>{warn}</i>
                <span className="eq-row-actions">
                  <button type="button" onClick={() => onEdit(a)}>
                    Sửa
                  </button>
                  <button type="button" onClick={() => onHistory(a)}>
                    Lịch sử
                  </button>
                  <button type="button" onClick={() => onPrint(a)}>
                    In QR
                  </button>
                  {["BROKEN", "REPAIR"].includes(a.status) ? (
                    <button type="button" onClick={() => onResolve(a)}>
                      Đã xử lý bảo trì
                    </button>
                  ) : (
                    <button type="button" className="danger" onClick={() => onDamage(a)}>
                      Báo hỏng
                    </button>
                  )}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      <Pager page={current} pages={pages} onPage={setPage} />
    </section>
  );
}

function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <nav className="as-pager" aria-label="Phân trang">
      <button type="button" className="cr-btn small ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        ‹ Trước
      </button>
      <span>
        Trang {page}/{pages}
      </span>
      <button type="button" className="cr-btn small ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Sau ›
      </button>
    </nav>
  );
}

// ── Phiếu chuyển ───────────────────────────────────────────────────────────
function Shipments({ version, onCancel, onError }: { version: number; onCancel: (s: RoomShipment) => void; onError: (m: string) => void }) {
  const [filters, setFilters] = useState(() => stored("tkda.assetRoomFilters", { shipmentSearch: "", shipmentStatus: "" }));
  const [search, setSearch] = useState(filters.shipmentSearch);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: RoomShipment[]; total: number; pageSize: number }>();
  const [open, setOpen] = useState<string>();
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (search === filters.shipmentSearch) return;
      setPage(1);
      setFilters((f) => ({ ...f, shipmentSearch: search }));
    }, 300);
    return () => window.clearTimeout(t);
  }, [search, filters.shipmentSearch]);
  useEffect(() => {
    store("tkda.assetRoomFilters", { ...stored("tkda.assetRoomFilters", {}), ...filters });
    const q = new URLSearchParams({ page: String(page), pageSize: String(SHIPMENT_PAGE_SIZE) });
    if (filters.shipmentStatus) q.set("status", filters.shipmentStatus);
    if (filters.shipmentSearch) q.set("q", filters.shipmentSearch);
    let live = true;
    api
      .roomShipments(q)
      .then((d) => {
        if (!live) return;
        const rows = rowsOf(d);
        setData(Array.isArray(d) ? { rows, total: rows.length, pageSize: rows.length || SHIPMENT_PAGE_SIZE } : { rows, total: Number(d.total || rows.length), pageSize: Number(d.pageSize || SHIPMENT_PAGE_SIZE) });
      })
      .catch((e) => live && onError(errText(e, "Không tải được phiếu chuyển")));
    return () => {
      live = false;
    };
  }, [filters, page, version, onError]);
  const pages = Math.max(1, Math.ceil((data?.total || 0) / (data?.pageSize || SHIPMENT_PAGE_SIZE)));

  return (
    <section className="eq-group">
      <div className="as-filters">
        <label className="cr-field">
          <span>Tìm phiếu</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Mã phiếu, dự án, thiết bị…" />
        </label>
        <label className="cr-field">
          <span>Trạng thái</span>
          <select
            value={filters.shipmentStatus}
            onChange={(e) => {
              setPage(1);
              setFilters({ ...filters, shipmentStatus: e.target.value });
            }}
          >
            <option value="">Tất cả trạng thái</option>
            {Object.entries(SHIPMENT_STATUS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ul className="eq-list">
        {!data && <li className="fd-empty">Đang tải…</li>}
        {data && data.rows.length === 0 && <li className="fd-empty">Chưa có phiếu chuyển phù hợp.</li>}
        {data?.rows.map((s) => {
          const items = s.items || [];
          const receiver = s.assignedReceiverName ? `${s.assignedReceiverRole || "Người nhận"} - ${s.assignedReceiverName}` : "Chưa chỉ định";
          return (
            <li key={s.id} className="as-shipment">
              <span className="eq-main">
                <b>
                  {s.shipmentCode} · {vnDate(s.createdAt)}
                </b>
                <small>
                  {shipmentSource(s)} → {shipmentTarget(s)}
                </small>
                <small>Người nhận: {receiver}</small>
                <button type="button" className="as-link" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? undefined : s.id)}>
                  {items.length} thiết bị{items.length ? ` · ${items.map((i) => i.deviceQr).slice(0, 3).join(", ")}${items.length > 3 ? "…" : ""}` : ""}
                </button>
                {open === s.id && (
                  <ul className="as-items">
                    {items.map((i) => (
                      <li key={i.id}>
                        <b>{i.assetName || i.assetCode || "Thiết bị"}</b> <small>{i.deviceQr || i.assetCode}</small>
                        {i.receivedFlag ? <em> · đã nhận</em> : null}
                      </li>
                    ))}
                  </ul>
                )}
              </span>
              <span className="eq-side">
                <i className={s.status === "CANCELLED" ? "" : s.status.includes("RECEIVED") ? "ok" : "warn"}>{SHIPMENT_STATUS[s.status] || s.status}</i>
                <span className="eq-row-actions">
                  <button
                    type="button"
                    onClick={() => {
                      const win = window.open("", "_blank", "width=980,height=720");
                      if (!win) return onError("Trình duyệt chặn cửa sổ in. Hãy cho phép popup.");
                      win.document.write(shipmentSlipHtml(s));
                      win.document.close();
                    }}
                  >
                    In biên bản
                  </button>
                  {canCancelShipment(s) && (
                    <button type="button" className="danger" onClick={() => onCancel(s)}>
                      Hủy phiếu
                    </button>
                  )}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      <Pager page={Math.min(page, pages)} pages={pages} onPage={setPage} />
    </section>
  );
}

// ── Thuê/mượn toàn phòng ───────────────────────────────────────────────────
function ExternalRoom({ version, onAdd, onError }: { version: number; onAdd: () => void; onError: (m: string) => void }) {
  const [filters, setFilters] = useState(() => stored("tkda.assetRoomFilters", { externalSearch: "", externalStatus: "" }));
  const [search, setSearch] = useState(filters.externalSearch);
  const [rows, setRows] = useState<RoomExternal[]>();
  const [image, setImage] = useState<string>();
  useEffect(() => {
    const t = window.setTimeout(() => search !== filters.externalSearch && setFilters((f) => ({ ...f, externalSearch: search })), 300);
    return () => window.clearTimeout(t);
  }, [search, filters.externalSearch]);
  useEffect(() => {
    store("tkda.assetRoomFilters", { ...stored("tkda.assetRoomFilters", {}), ...filters });
    const q = new URLSearchParams();
    if (filters.externalSearch) q.set("q", filters.externalSearch);
    if (filters.externalStatus) q.set("status", filters.externalStatus);
    let live = true;
    api
      .roomExternal(q)
      .then((d) => live && setRows(rowsOf(d)))
      .catch((e) => live && onError(errText(e, "Không tải được thiết bị thuê/mượn")));
    return () => {
      live = false;
    };
  }, [filters, version, onError]);

  return (
    <section className="eq-group">
      <div className="as-filters">
        <label className="cr-field">
          <span>Tìm thiết bị</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Mã tạm, tên, lô, đơn vị…" />
        </label>
        <label className="cr-field">
          <span>Trạng thái</span>
          <select value={filters.externalStatus} onChange={(e) => setFilters({ ...filters, externalStatus: e.target.value })}>
            <option value="">Tất cả</option>
            {Object.entries(EXTERNAL_STATUS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="cr-btn" onClick={onAdd}>
          ＋ Lô thiết bị thuê/mượn
        </button>
      </div>
      <ul className="eq-list">
        {!rows && <li className="fd-empty">Đang tải…</li>}
        {rows && rows.length === 0 && <li className="fd-empty">Chưa có thiết bị thuê/mượn phù hợp.</li>}
        {rows?.map((i) => {
          const warn = externalWarning(i);
          const qty = i.effectiveQuantity ?? i.quantity ?? 1;
          return (
            <li key={i.id}>
              <span className="eq-main">
                <b>
                  {i.temporaryCode} · {i.name}
                </b>
                <small>
                  {i.projectName || "Chưa rõ dự án"} · {i.batchName || "Chưa đặt tên lô"} · {i.brokenQuantity ? `${i.effectiveQuantity}/${i.quantity || 1} hoạt động` : `${i.quantity || 1} thiết bị`}
                </small>
                <small>
                  {EXTERNAL_SOURCE[i.sourceType] || i.sourceType} · {i.providerName || "Chưa có đơn vị"} · Tình trạng: {EXTERNAL_CONDITION[i.conditionOnReceive || ""] || i.conditionOnReceive || "Chưa ghi nhận"}
                  {i.brokenQuantity ? ` · ${i.brokenQuantity} máy hỏng/không sử dụng` : ""}
                </small>
                <small>
                  {vnDate(i.startDate)} – {i.expectedReturnDate ? vnDate(i.expectedReturnDate) : "Chưa chốt"} · tính tiền từ {vnDate(i.billingEffectiveStartDate || i.billingStartDate)}
                  {i.billingEndDate ? ` đến ${vnDate(i.billingEndDate)}` : ""}
                </small>
              </span>
              <span className="eq-side">
                <b>{money(i.accruedCost || 0)}</b>
                <small>
                  {money(i.dailyCost)}/ngày × {qty} · {i.billableDays || 0} ngày
                </small>
                <small>{EXTERNAL_STATUS[i.status] || i.status}</small>
                <i className={warn === "Ổn định" ? "ok" : "warn"}>{warn}</i>
                {i.imageUrl && (
                  <span className="eq-row-actions">
                    <button type="button" onClick={() => setImage(i.imageUrl)}>
                      Xem ảnh HĐ
                    </button>
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="cr-muted as-hint">Sửa, trả hoặc chuyển thành tài sản: mở tab Thiết bị của dự án tương ứng.</p>
      {image && (
        <div className="modal-backdrop" role="presentation" onClick={() => setImage(undefined)}>
          <img className="eq-image" src={image} alt="Ảnh hợp đồng thuê/mượn" />
        </div>
      )}
    </section>
  );
}

// ── Thêm/Sửa tài sản ───────────────────────────────────────────────────────
function AssetDialog({ asset, projects, onClose, onSaved }: { asset: RoomAsset | null; projects: Project[]; onClose: () => void; onSaved: (m: string) => void }) {
  const [form, setForm] = useState<AssetForm>({
    deviceQr: asset?.deviceQr || "",
    assetCode: asset?.assetCode || "",
    name: asset?.name || "",
    deviceType: asset?.deviceType || "",
    serial: asset?.serial || "",
    status: asset?.status || "AVAILABLE",
    currentProjectId: asset?.currentProjectId || "",
    location: asset?.location || "",
    warrantyUntil: asset?.warrantyUntil?.slice(0, 10) || "",
    note: asset?.note || "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [qrReady, setQrReady] = useState(Boolean(window.qrcode));
  useEffect(() => {
    loadQrLib()
      .then(() => setQrReady(true))
      .catch(() => undefined);
  }, []);
  const set = (key: keyof AssetForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });
  const preview = qrReady ? qrDataUrl(form.deviceQr, 160) : "";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const payload: ReturnType<typeof assetPayload> & { reason?: string } = assetPayload(form);
    if (asset && isSensitiveChange(asset, payload)) {
      const reason = await ask(`Cập nhật trạng thái/nơi giữ tài sản ${asset.assetCode || asset.deviceQr}? Nhập lý do:`, "Điều chỉnh trạng thái hoặc nơi giữ theo kiểm kê/vận hành thực tế");
      if (!reason) return;
      payload.reason = reason;
    }
    setBusy(true);
    setError("");
    try {
      await api.saveAsset(payload, asset?.id);
      onSaved(asset ? `Đã cập nhật ${payload.name}.` : `Đã thêm tài sản ${payload.name}.`);
    } catch (reason) {
      setError(errText(reason, "Không lưu được tài sản"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form" onSubmit={save}>
        <header>
          <div>
            <small>Tài sản công ty</small>
            <h2>{asset ? "Sửa tài sản công ty" : "Thêm tài sản có QR"}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="as-qr-row">
          <div className="as-qr-box">{preview ? <img src={preview} alt={`QR ${form.deviceQr}`} /> : <span>QR</span>}</div>
          <div className="st-grid">
            <label className="cr-field st-wide">
              <span>Device QR</span>
              <span className="as-inline">
                <input value={form.deviceQr} onChange={set("deviceQr")} required />
                <button type="button" className="cr-btn small ghost" onClick={() => setForm({ ...form, deviceQr: suggestQr(form.assetCode, form.deviceType) })}>
                  Tạo QR
                </button>
                <button type="button" className="cr-btn small ghost" onClick={() => void printQrLabels(form).catch((x) => setError(errText(x, "Không in được QR")))}>
                  In QR
                </button>
              </span>
            </label>
            <label className="cr-field">
              <span>Mã tài sản</span>
              <input value={form.assetCode} onChange={set("assetCode")} required />
            </label>
            <label className="cr-field">
              <span>Tên thiết bị</span>
              <input value={form.name} onChange={set("name")} required />
            </label>
          </div>
        </div>
        <div className="st-grid">
          <label className="cr-field">
            <span>Loại thiết bị</span>
            <input value={form.deviceType} onChange={set("deviceType")} placeholder="VD: Máy scan A3" />
          </label>
          <label className="cr-field">
            <span>Serial</span>
            <input value={form.serial} onChange={set("serial")} />
          </label>
          <label className="cr-field">
            <span>Trạng thái</span>
            <select value={form.status} onChange={set("status")}>
              {Object.entries(ASSET_STATUS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="cr-field">
            <span>Dự án đang giữ</span>
            <select value={form.currentProjectId} onChange={set("currentProjectId")}>
              <option value="">Kho tài sản phòng</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.projectCode ? `${p.projectCode} - ` : ""}
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="cr-field">
            <span>Vị trí</span>
            <input value={form.location} onChange={set("location")} />
          </label>
          <label className="cr-field">
            <span>Hết bảo hành</span>
            <input type="date" value={form.warrantyUntil} onChange={set("warrantyUntil")} />
          </label>
          <label className="cr-field st-wide">
            <span>Ghi chú</span>
            <textarea rows={2} value={form.note} onChange={set("note")} />
          </label>
        </div>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn" disabled={busy}>
            {busy ? "Đang lưu…" : "Lưu tài sản"}
          </button>
        </footer>
      </form>
    </div>
  );
}

// Ô nhập/quét QR dùng chung cho Xuất ngoài và Điều chuyển.
function QrPicker({ onAdd }: { onAdd: (raw: string) => string }) {
  const [value, setValue] = useState("");
  const [camera, setCamera] = useState(false);
  const [message, setMessage] = useState("");
  const handler = useRef(onAdd);
  handler.current = onAdd;
  const scan = useCallback((raw: string) => setMessage(handler.current(raw)), []);
  return (
    <div className="cr-field st-wide">
      <span>Quét QR để thêm thiết bị</span>
      <span className="as-inline">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Nhập Device QR rồi Enter"
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            setMessage(onAdd(value));
            setValue("");
          }}
        />
        <button
          type="button"
          className="cr-btn small ghost"
          onClick={() => {
            setMessage(onAdd(value));
            setValue("");
          }}
        >
          Thêm
        </button>
        <button type="button" className="cr-btn small ghost" onClick={() => setCamera((v) => !v)}>
          {camera ? "Tắt camera" : "📷 Camera"}
        </button>
      </span>
      {camera && <QrScanner onScan={scan} onClose={() => setCamera(false)} />}
      {message && <small className="as-scanmsg">{message}</small>}
    </div>
  );
}

function Chips({ assets, onRemove, empty }: { assets: RoomAsset[]; onRemove: (id: string) => void; empty: string }) {
  if (!assets.length) return <p className="cr-muted">{empty}</p>;
  return (
    <ul className="as-chips">
      {assets.map((a) => (
        <li key={a.id}>
          <b>{a.deviceQr || a.assetCode}</b> {a.name}
          <small>
            {ASSET_STATUS[a.status] || a.status} · {holderLabel(a)}
          </small>
          <button type="button" aria-label={`Bỏ ${a.name}`} onClick={() => onRemove(a.id)}>
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

function readSeq(type: string, partner: string) {
  try {
    return Number(localStorage.getItem(tripKey(type, partner)) || 0) + 1;
  } catch {
    return 1;
  }
}

// ── Xuất ngoài: gửi sửa chữa/bảo hành, cho mượn ────────────────────────────
function OutboundDialog({ assets, operator, onClose, onDone }: { assets: RoomAsset[]; operator: string; onClose: () => void; onDone: (m: string) => void }) {
  const [form, setForm] = useState({ type: "REPAIR", partner: "", contact: "", returnDate: "", note: "" });
  const [ids, setIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const eligible = useMemo(() => outboundEligible(assets), [assets]);
  const picked = ids.map((id) => assets.find((a) => a.id === id)).filter(Boolean) as RoomAsset[];
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });
  const seq = readSeq(form.type, form.partner);
  const add = (raw: string) => {
    if (!raw.trim()) return "";
    const asset = matchQr(eligible, raw);
    if (!asset) return `QR ${raw.trim()} không tồn tại hoặc thiết bị không hợp lệ để xuất ngoài.`;
    if (ids.includes(asset.id)) return `Đã quét mã ${raw.trim()} trong chuyến xuất.`;
    setIds((list) => [...list, asset.id]);
    return `Đã nhận QR ${raw.trim()} - ${asset.name || asset.assetCode || "thiết bị"}.`;
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.partner.trim()) return setError("Vui lòng nhập đơn vị nhận/nơi sửa chữa.");
    if (!picked.length) return setError("Vui lòng quét ít nhất một thiết bị để xuất ngoài.");
    setBusy(true);
    setError("Đang cập nhật thiết bị...");
    const name = tripName(form.type, form.partner, seq);
    try {
      const updates = outboundUpdates(picked, { ...form, seq, operator, today: new Date().toISOString().slice(0, 10) });
      await Promise.all(updates.map((u) => api.saveAsset(u.body, u.id)));
      try {
        localStorage.setItem(tripKey(form.type, form.partner), String(seq));
      } catch {
        /* không lưu được số chuyến: lần sau đánh lại từ số cũ */
      }
      onDone(`Đã xuất ${picked.length} thiết bị: ${name}`);
    } catch (reason) {
      setError(errText(reason, "Không xuất được thiết bị"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form" onSubmit={submit}>
        <header>
          <div>
            <small>{form.partner.trim() ? tripName(form.type, form.partner, seq) : "Chọn loại xuất và đơn vị để tạo tên chuyến"}</small>
            <h2>Gửi sửa chữa/bảo hành hoặc cho mượn thiết bị</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="st-grid">
          <label className="cr-field">
            <span>Loại xuất ngoài</span>
            <select value={form.type} onChange={set("type")}>
              {Object.entries(OUTBOUND_TYPES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="cr-field">
            <span>Đơn vị nhận / nơi sửa chữa</span>
            <input value={form.partner} onChange={set("partner")} required />
          </label>
          <label className="cr-field">
            <span>Người liên hệ</span>
            <input value={form.contact} onChange={set("contact")} />
          </label>
          <label className="cr-field">
            <span>Ngày dự kiến nhận lại</span>
            <input type="date" value={form.returnDate} onChange={set("returnDate")} />
          </label>
          <QrPicker onAdd={add} />
          <div className="cr-field st-wide">
            <span>Thiết bị trong chuyến xuất ({picked.length})</span>
            <Chips assets={picked} onRemove={(id) => setIds((l) => l.filter((x) => x !== id))} empty="Chưa có thiết bị. Quét QR bằng máy quét hoặc nhập Device QR rồi Enter." />
          </div>
          <label className="cr-field st-wide">
            <span>Lý do / ghi chú phiếu xuất</span>
            <textarea rows={2} value={form.note} onChange={set("note")} />
          </label>
        </div>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn" disabled={busy}>
            {busy ? "Đang xuất…" : "Xác nhận xuất thiết bị"}
          </button>
        </footer>
      </form>
    </div>
  );
}

// ── Điều chuyển tài sản đi dự án ───────────────────────────────────────────
function TransferDialog({ assets, projects, userId, onClose, onDone }: { assets: RoomAsset[]; projects: Project[]; userId: string; onClose: () => void; onDone: (m: string) => void }) {
  const [source, setSource] = useState("WAREHOUSE");
  const [fromProjectId, setFromProjectId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [receiver, setReceiver] = useState("");
  const [staff, setStaff] = useState<Record<string, StaffMember[]>>({});
  const [scanned, setScanned] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const eligible = useMemo(() => transferEligible(assets, source, fromProjectId), [assets, source, fromProjectId]);
  const eligibleIds = new Set(eligible.map((a) => a.id));
  const scannedOk = scanned.filter((id) => eligibleIds.has(id));
  const selectedOk = selected.filter((id) => eligibleIds.has(id) && !scannedOk.includes(id));
  const byId = new Map(assets.map((a) => [a.id, a]));
  const target = projects.find((p) => p.id === projectId);
  const receivers = transferReceivers(target, staff[projectId]);
  const search = searchTransferAssets(eligible, query);

  useEffect(() => {
    if (!projectId || staff[projectId]) return;
    api
      .projectStaff(projectId)
      .then((list) => setStaff((s) => ({ ...s, [projectId]: list })))
      .catch(() => setStaff((s) => ({ ...s, [projectId]: [] })));
  }, [projectId, staff]);

  const add = (raw: string) => {
    if (!raw.trim()) return "";
    const asset = matchQr(eligible, raw);
    if (!asset) return `QR ${raw.trim()} không thuộc nguồn chuyển hoặc không ở trạng thái hợp lệ.`;
    if (scannedOk.includes(asset.id)) return `Đã quét mã ${raw.trim()} trong danh sách chuyển.`;
    setScanned((l) => [...l, asset.id]);
    setSelected((l) => l.filter((x) => x !== asset.id));
    return `Đã nhận QR ${raw.trim()} - ${asset.name || asset.assetCode || "thiết bị"}.`;
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const assetIds = [...new Set([...selectedOk, ...scannedOk])];
    const [role = "", name = ""] = receiver.split("|");
    const problem = transferError({ projectId, assetIds, receiver: name, source, fromProjectId });
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    try {
      const shipment = await api.createShipment({
        projectId,
        toHolderType: "PROJECT",
        toHolderRef: projectId,
        fromHolderType: source,
        fromHolderRef: source === "PROJECT" ? fromProjectId : "TKDA-WAREHOUSE",
        assetIds,
        assignedReceiverName: name,
        assignedReceiverRole: role,
        createdByUserId: userId,
        note: note.trim(),
      });
      await api.dispatchShipment(shipment.id, userId);
      onDone(`Đã chuyển phiếu ${shipment.shipmentCode} cho ${role} ${name}.`);
    } catch (reason) {
      setError(errText(reason, "Không tạo được phiếu chuyển"));
    } finally {
      setBusy(false);
    }
  }

  const option = (p: Project) => (
    <option key={p.id} value={p.id}>
      {p.projectCode ? `${p.projectCode} - ` : ""}
      {p.name}
    </option>
  );
  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form" onSubmit={submit}>
        <header>
          <div>
            <small>Điều chuyển</small>
            <h2>Chuyển tài sản công ty đi dự án</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="st-grid">
          <label className="cr-field">
            <span>Nguồn chuyển</span>
            <select value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="WAREHOUSE">Kho tài sản phòng</option>
              <option value="PROJECT">Dự án khác</option>
            </select>
          </label>
          {source === "PROJECT" && (
            <label className="cr-field">
              <span>Dự án chuyển đi</span>
              <select value={fromProjectId} onChange={(e) => setFromProjectId(e.target.value)}>
                <option value="">Chọn dự án chuyển đi</option>
                {projects.map(option)}
              </select>
            </label>
          )}
          <label className="cr-field">
            <span>Dự án nhận</span>
            <select
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                setReceiver("");
              }}
            >
              <option value="">Chọn dự án nhận</option>
              {projects.map(option)}
            </select>
          </label>
          <label className="cr-field">
            <span>Người nhận phụ trách</span>
            <select value={receiver} onChange={(e) => setReceiver(e.target.value)} disabled={!projectId}>
              <option value="">Chọn PM/Leader nhận phiếu</option>
              {receivers.map((r) => (
                <option key={`${r.role}|${r.name}`} value={`${r.role}|${r.name}`}>
                  {r.label}
                </option>
              ))}
            </select>
            {projectId && <small className="cr-muted">{receivers.length ? "Người này chịu trách nhiệm nhận phiếu ở dự án." : staff[projectId] ? "Dự án nhận chưa có PM/Leader hợp lệ để chỉ định." : "Đang tải PM/Leader của dự án…"}</small>}
          </label>
          <QrPicker onAdd={add} />
          <div className="cr-field st-wide">
            <span>Thiết bị đã quét ({scannedOk.length})</span>
            <Chips assets={scannedOk.map((id) => byId.get(id)!).filter(Boolean)} onRemove={(id) => setScanned((l) => l.filter((x) => x !== id))} empty="Chưa có QR đã quét." />
          </div>
          <label className="cr-field st-wide">
            <span>Tìm thiết bị để tích chọn</span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="QR, mã, tên, serial…" />
            <small className="cr-muted">
              {!eligible.length
                ? "Không có thiết bị hợp lệ tại nguồn chuyển đã chọn."
                : query.trim().length < 2
                  ? `Nhập ít nhất 2 ký tự để tìm trong ${eligible.length} thiết bị hợp lệ.`
                  : search.total
                    ? `Tìm thấy ${search.total} thiết bị${search.total > search.matches.length ? `, hiển thị ${search.matches.length} kết quả đầu` : ""}.`
                    : "Không tìm thấy thiết bị khớp tại nguồn chuyển."}
            </small>
          </label>
          {search.matches.length > 0 && (
            <ul className="as-pick st-wide">
              {search.matches.map((a) => {
                const isScanned = scannedOk.includes(a.id);
                return (
                  <li key={a.id}>
                    <label>
                      <input
                        type="checkbox"
                        disabled={isScanned}
                        checked={isScanned || selectedOk.includes(a.id)}
                        onChange={(e) => setSelected((l) => (e.target.checked ? [...l, a.id] : l.filter((x) => x !== a.id)))}
                      />
                      <span>
                        <b>{a.name || a.assetCode}</b>
                        <small>
                          {a.deviceQr || a.assetCode}
                          {a.serial ? ` · Serial ${a.serial}` : ""}
                          {a.deviceType ? ` · ${a.deviceType}` : ""}
                          {isScanned ? " · Đã thêm bằng QR" : ""}
                        </small>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="cr-field st-wide">
            <span>Thiết bị đã tích chọn ({selectedOk.length})</span>
            <Chips assets={selectedOk.map((id) => byId.get(id)!).filter(Boolean)} onRemove={(id) => setSelected((l) => l.filter((x) => x !== id))} empty="Chưa tích chọn thiết bị." />
          </div>
          <label className="cr-field st-wide">
            <span>Ghi chú phiếu chuyển</span>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </div>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn" disabled={busy}>
            {busy ? "Đang chuyển…" : "Tạo phiếu và chuyển đi"}
          </button>
        </footer>
      </form>
    </div>
  );
}
