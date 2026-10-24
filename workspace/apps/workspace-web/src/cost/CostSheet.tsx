import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Bootstrap, type Project } from "../api";
import { CostRequestsSection } from "./CostRequests";
import { SalarySettings } from "./SalarySettings";
import { exportSalaryExcel } from "./salary-export";
import { EstimateManager } from "./EstimateManager";
import { exportWorkbook, safeFileName, sheet } from "../export";
import { EstimatePickerRow, initialPicks, useEstimateContext, withEstimate, type EstimateContext } from "./EstimatePicker";
import {
  approvalBlock,
  assignEstimates,
  CostModel,
  costStatusLabel,
  costStatusTone,
  emptyStore,
  hasFullCostAccess,
  isReviewDrivenSalary,
  money,
  monthLabel,
  salarySourceLabel,
  vnDate,
  type CostItem,
  type CostStore,
  type EstimatePick,
  type ExternalEquipmentCostSource,
  type PayrollPeriod,
} from "./model";
import "./cost.css";

type Tab = "requests" | "salary" | "equipment" | "estimate";
const TABS: [Tab, string][] = [
  ["requests", "Thanh toán & công tác phí"],
  ["salary", "Lương"],
  ["equipment", "Thuê thiết bị"],
  ["estimate", "Dự toán"],
];

const pad = (n: number) => String(n).padStart(2, "0");
// Như populateCostMonthOptions của QLDA: 12 tháng trước tới 12 tháng sau.
function monthOptions(now = new Date()) {
  const list: string[] = [];
  for (let offset = 12; offset >= -12; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    list.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  }
  return list;
}

type Loaded = { store: CostStore; periods: PayrollPeriod[] };

// ---------- Tab Chi phí của hub dự án ----------
export function CostSection({ project, boot }: { project: Project; boot: Bootstrap }) {
  const role = boot.actor.role;
  const full = hasFullCostAccess(role, project.access.role);
  const [tab, setTab] = useState<Tab>("requests");
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  });
  const [data, setData] = useState<Loaded>();
  const [error, setError] = useState("");
  const [open, setOpen] = useState<{ kind: "salary" | "equipment"; id: string }>();

  const load = useCallback(async () => {
    if (!full) return;
    setError("");
    try {
      const [store, periods, equipment] = await Promise.all([
        api.costStore(project.id),
        api.payroll(project.id),
        api.equipmentState(project.id).catch(() => ({ external: [] })),
      ]);
      const base = emptyStore(store.state);
      const normalized = CostModel.normalizeMonthlyPayrollPeriods(periods);
      // Giống renderCostModule: ghép kỳ lương và thiết bị thuê vào bảng chi phí trước khi tổng hợp.
      const derived = CostModel.syncDerivedCostRecords(base, normalized, (equipment.external || []) as ExternalEquipmentCostSource[], project.id);
      setData({ store: { ...base, salary: derived.salary, equipment: derived.equipment }, periods: normalized });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được bảng chi phí");
    }
  }, [full, project.id]);
  useEffect(() => {
    void load();
  }, [load]);

  // Người chỉ có quyền lập đề nghị (Leader, nhân sự chính thức) chỉ thấy hồ sơ của mình.
  if (!full) return <CostRequestsSection project={project} boot={boot} />;

  const summary = data ? CostModel.costSummary(data.store, month, project.id) : undefined;
  const opened = data && open ? data.store[open.kind].find((item) => item.id === open.id) : undefined;

  return (
    <section className="cs-page">
      <header className="cr-head">
        <div className="cr-filters">
          <label>
            <span>Tháng</span>
            <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Tháng chi phí">
              {monthOptions().map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </label>
          <div className="cr-chips" role="tablist" aria-label="Nhóm chi phí">
            {TABS.map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "is-on" : ""} onClick={() => setTab(key)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>
      {error && <output className="cr-error">{error}</output>}
      <div className="cs-summary" aria-label="Tổng hợp chi phí">
        <SummaryCard label="Lương nhân sự" value={summary?.salary} hint="Đã duyệt trong tháng" />
        <SummaryCard label="Thuê thiết bị" value={summary?.equipment} hint="Đã phát sinh/đã duyệt" />
        <SummaryCard label="Công tác phí" value={summary?.leader} hint="Đã duyệt trong tháng" />
        <SummaryCard label="Thanh toán" value={summary?.payments} hint="Đã duyệt trong tháng" />
        <SummaryCard label="Đã chi (toàn dự án)" value={summary?.estimateSpent} hint="Khoản đã duyệt cuối" />
        <SummaryCard
          label="Còn lại dự toán"
          value={summary?.estimateRemaining}
          hint={summary ? `Dự toán ${money(summary.estimateTotal)}` : ""}
          negative={(summary?.estimateRemaining || 0) < 0}
        />
      </div>

      {tab === "requests" && <CostRequestsSection project={project} boot={boot} month={month} onChanged={() => void load()} />}
      {tab !== "requests" && !data && !error && <p className="cr-muted">Đang tải…</p>}
      {data && tab === "salary" && (
        <SalaryPanel project={project} role={role} month={month} data={data} onOpen={(id) => setOpen({ kind: "salary", id })} onChanged={load} />
      )}
      {data && tab === "equipment" && <EquipmentPanel role={role} month={month} store={data.store} onOpen={(id) => setOpen({ kind: "equipment", id })} />}
      {data && tab === "estimate" && <EstimatePanel project={project} store={data.store} onChanged={load} />}
      {data && opened && open && (
        <CostItemDialog
          kind={open.kind}
          item={opened}
          projectId={project.id}
          role={role}
          store={data.store}
          period={open.kind === "salary" ? data.periods.find((p) => CostModel.monthDateRange(opened.month).fromDate === p.fromDate) : undefined}
          onClose={() => setOpen(undefined)}
          onChanged={() => {
            setOpen(undefined);
            void load();
          }}
        />
      )}
    </section>
  );
}

function SummaryCard({ label, value, hint, negative }: { label: string; value?: number; hint: string; negative?: boolean }) {
  return (
    <article className={`cs-card${negative ? " is-negative" : ""}`}>
      <span>{label}</span>
      <b>{value === undefined ? "…" : money(value)}</b>
      <small>{hint}</small>
    </article>
  );
}

// ---------- Lương ----------
function SalaryPanel({
  project,
  role,
  month,
  data,
  onOpen,
  onChanged,
}: {
  project: Project;
  role: string;
  month: string;
  data: Loaded;
  onOpen: (id: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rows = data.store.salary.filter((item) => item.month === month);
  const period = data.periods.find((p) => p.fromDate === CostModel.monthDateRange(month).fromDate);
  // Như nút Tính lương của QLDA: luôn tính tròn tháng đang chọn.
  async function calculate() {
    setBusy(true);
    setError("");
    try {
      const range = CostModel.monthDateRange(month);
      await api.calculatePayroll(project.id, range.fromDate, range.toDate);
      await onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tính được lương");
    } finally {
      setBusy(false);
    }
  }
  async function exportExcel() {
    if (!period) return;
    setBusy(true);
    setError("");
    try {
      await exportSalaryExcel(project, period, data.store.salaryConfig);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không xuất được bảng lương");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="cs-panel">
      <div className="cs-panel-head">
        <p className="cr-muted">
          Lương lấy từ chấm công đã chốt; Admin/BLĐ duyệt từ ngày 01–05 tháng kế tiếp.
          {period ? ` Kỳ ${vnDate(period.fromDate)} – ${vnDate(period.toDate)}: ${period.results.length} nhân sự.` : ""}
        </p>
        <div className="cs-actions">
          <button type="button" className="cr-btn ghost" disabled={busy} onClick={() => void calculate()}>
            {busy ? "Đang tính…" : `Tính lương ${monthLabel(month).toLowerCase()}`}
          </button>
          <button
            type="button"
            className="cr-btn ghost"
            disabled={busy || !period}
            title={period ? "Sheet Lương (CTV) + Bảng theo dõi công, theo mẫu của phòng" : "Tính lương tháng này trước khi xuất"}
            onClick={() => void exportExcel()}
          >
            ⤓ Xuất bảng lương
          </button>
        </div>
      </div>
      {error && <output className="cr-error">{error}</output>}
      <SalarySettings project={project} config={data.store.salaryConfig} onChanged={() => void onChanged()} />
      {!rows.length && <p className="cr-empty">Chưa có kỳ lương trong tháng này.</p>}
      <ul className="cr-list">
        {rows.map((item) => {
          const block = item.status === "approved" ? "" : isReviewDrivenSalary(item) ? "Khóa từ đối soát Admin." : approvalBlock(item, role, "chi phí lương");
          return (
            <li key={item.id}>
              <button type="button" onClick={() => onOpen(item.id)}>
                <span className="cr-kind">Lương</span>
                <span className="cr-main">
                  <b>{item.title || `Kỳ lương ${monthLabel(item.month).toLowerCase()}`}</b>
                  <small>
                    {vnDate(item.fromDate)}
                    {item.toDate ? ` – ${vnDate(item.toDate)}` : ""} · {item.staffCount || 0} nhân sự
                    {salarySourceLabel(item) ? ` · ${salarySourceLabel(item)}` : ""}
                  </small>
                  {block && <small className="cr-muted">{block}</small>}
                </span>
                <span className="cr-amount">{money(CostModel.linesAmount(item))}</span>
                <span className={`cr-status tone-${costStatusTone(item.status)}`}>{costStatusLabel(item)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---------- Thuê thiết bị ----------
function EquipmentPanel({ role, month, store, onOpen }: { role: string; month: string; store: CostStore; onOpen: (id: string) => void }) {
  const rows = store.equipment.filter((item) => item.month === month);
  return (
    <div className="cs-panel">
      <p className="cr-muted">Chi phí thuê/mượn thiết bị tự phát sinh theo số ngày tính tiền; Admin/BLĐ duyệt từ ngày 01–05 tháng kế tiếp.</p>
      {!rows.length && <p className="cr-empty">Chưa có chi phí thuê thiết bị trong tháng này.</p>}
      <ul className="cr-list">
        {rows.map((item) => {
          const block = item.status === "approved" ? "" : approvalBlock(item, role, "chi phí thuê thiết bị");
          return (
            <li key={item.id}>
              <button type="button" onClick={() => onOpen(item.id)}>
                <span className="cr-kind kind-leader">Thiết bị</span>
                <span className="cr-main">
                  <b>{item.title || "Chưa đặt tên lô"}</b>
                  <small>
                    {item.equipmentName || "—"}
                    {item.temporaryCode ? ` · ${item.temporaryCode}` : ""} · {item.quantity || 1} TB × {money(item.dailyCost || 0)}/ngày ×{" "}
                    {item.billableDays || 0} ngày
                  </small>
                  <small>
                    {vnDate(item.fromDate)}
                    {item.toDate ? ` – ${vnDate(item.toDate)}` : ""}
                    {item.providerName ? ` · ${item.providerName}` : ""}
                  </small>
                  {block && <small className="cr-muted">{block}</small>}
                </span>
                <span className="cr-amount">{money(CostModel.linesAmount(item))}</span>
                <span className={`cr-status tone-${costStatusTone(item.status)}`}>{costStatusLabel(item)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---------- Dự toán (xem) ----------
function EstimatePanel({ project, store, onChanged }: { project: Project; store: CostStore; onChanged: () => Promise<void> }) {
  const view = useMemo(() => CostModel.materializeEstimateVersions(store), [store]);
  const [versionId, setVersionId] = useState(view.activeVersionId);
  const [managing, setManaging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = view.versions.some((v) => v.id === versionId) ? versionId : view.activeVersionId;
  const rows = CostModel.estimateRowsForVersion(view, current);
  const equipmentRowId = CostModel.equipmentEstimateRowId(CostModel.estimateRowsForVersion(view, view.activeVersionId));
  const spent = CostModel.estimateSpentMap(store, "", equipmentRowId);
  const total = CostModel.estimateRowsTotal(rows);
  const spentTotal = CostModel.estimateSpentTotal(store, "");
  const manager = managing && <EstimateManager project={project} store={store} onChanged={onChanged} onClose={() => setManaging(false)} />;
  const manageButton = (
    <button type="button" className="cr-btn ghost" onClick={() => setManaging(true)}>
      Quản lý dự toán
    </button>
  );
  if (!view.versions.length)
    return (
      // {manager} giữ đúng vị trí con đầu tiên như nhánh có dữ liệu, để lưu bản đầu tiên xong
      // hộp quản lý không bị dựng lại (mất trạng thái mở khóa).
      <div className="cs-panel">
        {manager}
        <p className="cr-empty">Dự án chưa có dự toán.</p>
        <div>{manageButton}</div>
      </div>
    );
  const versionName = view.versions.find((v) => v.id === current)?.name || "";
  // Như exportEstimateExcel của QLDA: xuất đúng phiên bản đang xem.
  async function exportExcel() {
    setError("");
    const header = ["STT", "Nội dung chi phí", "ĐVT", "Số lượng", "Đơn giá", "Thành tiền", "Ghi chú"];
    const data = rows.map((r) => [
      r.stt || "",
      r.content || "",
      r.unit || "",
      Number(r.quantity || 0),
      Number(r.unitPrice || 0),
      Number(r.amount || Number(r.quantity || 0) * Number(r.unitPrice || 0)),
      r.note || "",
    ]);
    try {
      await exportWorkbook(project.id, `du-toan-${safeFileName(project.name)}${versionName ? `-${safeFileName(versionName)}` : ""}`, [
        sheet(versionName ? `Dự toán - ${versionName}` : "Dự toán", header, data),
      ]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không xuất được Excel");
    }
  }
  async function setActive() {
    setBusy(true);
    setError("");
    try {
      await api.patchCostStore(project.id, CostModel.setActiveEstimatePatch(view, current));
      await onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không đặt được phiên bản áp dụng");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="cs-panel">
      {manager}
      <div className="cs-panel-head cs-estimate-actions">
        {manageButton}
        {current !== view.activeVersionId && (
          <button type="button" className="cr-btn ghost" disabled={busy} onClick={() => void setActive()}>
            Đặt “{versionName}” áp dụng
          </button>
        )}
        <button type="button" className="cr-btn ghost" onClick={() => void exportExcel()}>
          Xuất Excel
        </button>
      </div>
      {error && <output className="cr-error">{error}</output>}
      <div className="cs-panel-head">
        <label className="cr-field">
          <span>Phiên bản</span>
          <select value={current} onChange={(e) => setVersionId(e.target.value)} aria-label="Phiên bản dự toán">
            {view.versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} · {v.estimateType === "pilot" ? "Pilot" : "Dự toán V"}
                {v.id === view.activeVersionId ? " · Đang áp dụng" : ""}
              </option>
            ))}
          </select>
        </label>
        <div className="cs-totals">
          <span>
            Tổng dự toán <b>{money(total)}</b>
          </span>
          <span>
            Đã chi <b>{money(spentTotal)}</b>
          </span>
          <span className={total - spentTotal < 0 ? "is-negative" : ""}>
            Còn lại <b>{money(total - spentTotal)}</b>
          </span>
        </div>
      </div>
      <div className="cr-table-wrap">
        <table className="cr-table cs-estimate">
          <thead>
            <tr>
              <th>STT</th>
              <th>Nội dung</th>
              <th>ĐVT</th>
              <th>SL</th>
              <th>Đơn giá</th>
              <th>Ngày</th>
              <th>Thành tiền</th>
              <th>Đã chi</th>
              <th>Còn lại</th>
              <th>Ghi chú</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const used = Number(spent.get(row.id) || 0);
              const left = Number(row.amount || 0) - used;
              return (
                <tr key={row.id} className={`${row.level === "section" ? "is-section" : ""} depth-${Math.min(row.hierarchyDepth || 0, 4)}`}>
                  <td>{row.stt}</td>
                  <td>
                    {row.content || "—"}
                    {row.virtual && <small> 🔒 Tự động từ bản Pilot</small>}
                  </td>
                  <td>{row.unit}</td>
                  <td>{row.quantity ? Number(row.quantity).toLocaleString("vi-VN") : ""}</td>
                  <td>{row.unitPrice ? money(row.unitPrice) : ""}</td>
                  <td>{row.days ? Number(row.days).toLocaleString("vi-VN") : ""}</td>
                  <td>{money(Number(row.amount || 0))}</td>
                  <td>{money(used)}</td>
                  <td className={left < 0 ? "is-negative" : ""}>{money(left)}</td>
                  <td>{row.note}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- Chi tiết + duyệt lương / thuê thiết bị ----------
function CostItemDialog({
  kind,
  item,
  projectId,
  role,
  store,
  period,
  onClose,
  onChanged,
}: {
  kind: "salary" | "equipment";
  item: CostItem;
  projectId: string;
  role: string;
  store: CostStore;
  period?: PayrollPeriod;
  onClose: () => void;
  onChanged: () => void;
}) {
  const label = kind === "salary" ? "chi phí lương" : "chi phí thuê thiết bị";
  const lines = item.lines || [];
  const estimate = useEstimateContext(projectId, true, store);
  // Thiết bị thuê mặc định vào mục "thiết bị/máy móc/thuê mua" của dự toán đang áp dụng.
  const fallback = kind === "equipment" && item.source === "external_equipment" ? estimate.equipmentRowId : "";
  const [picks, setPicks] = useState<EstimatePick[]>(() => initialPicks(lines, fallback));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locked = kind === "salary" && isReviewDrivenSalary(item);
  const manualEquipment = kind === "equipment" && item.source !== "external_equipment";
  const block = item.status === "approved" ? "" : locked ? "Khóa từ đối soát Admin: không duyệt rời rạc." : approvalBlock(item, role, label);
  const canApprove = item.status !== "approved" && !block && !manualEquipment;
  const spent = useMemo(() => estimate.spent(item.id), [estimate, item.id]);
  const assignments = assignEstimates(lines, picks, estimate.options, spent);

  async function approve() {
    const failed = assignments.find((a) => a.error);
    if (failed) return setError(failed.error);
    if (!reason.trim()) return setError(`Cần nhập lý do duyệt ${label}.`);
    setBusy(true);
    setError("");
    try {
      const next = lines.map((line, index) => withEstimate(line, assignments[index]));
      if (kind === "salary") await api.reviewSalaryCost(projectId, item.id, { decision: "approve", reason: reason.trim(), lines: next });
      else await api.approveEquipmentCost(projectId, item.id, { reason: reason.trim(), lines: next });
      onChanged();
    } catch (reason_) {
      setError(reason_ instanceof Error ? reason_.message : "Duyệt thất bại");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div className="cr-dialog" role="dialog" aria-label={item.title || label} onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <small>
              {kind === "salary" ? "Chi phí lương" : "Chi phí thuê thiết bị"} · {monthLabel(item.month)}
            </small>
            <h2>{item.title || label}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="cr-facts">
          <span className={`cr-status tone-${costStatusTone(item.status)}`}>{costStatusLabel(item)}</span>
          <span>
            {vnDate(item.fromDate)}
            {item.toDate ? ` – ${vnDate(item.toDate)}` : ""}
          </span>
          {kind === "salary" && <span>{item.staffCount || 0} nhân sự</span>}
          {salarySourceLabel(item) && <span>{salarySourceLabel(item)}</span>}
          {item.approvedByName && <span>Duyệt: {item.approvedByName}</span>}
          <b>{money(CostModel.linesAmount(item))}</b>
        </div>
        {item.approvalReason && <p className="cr-muted">Lý do duyệt: {item.approvalReason}</p>}
        {item.rejectReason && <p className="cr-reject">Từ chối: {item.rejectReason}</p>}

        <div className="cr-table-wrap">
          <table className="cr-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Nội dung</th>
                <th>Đơn giá</th>
                <th>Thành tiền</th>
                <th>Mục dự toán</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, index) => (
                <LineRow
                  key={index}
                  index={index}
                  line={line}
                  canApprove={canApprove}
                  estimate={estimate}
                  pick={picks[index] || { estimateRowId: fallback, explanation: "" }}
                  remaining={assignments[index]?.remainingAfterApproval || 0}
                  onPick={(pick) => setPicks((all) => all.map((p, i) => (i === index ? pick : p)))}
                />
              ))}
            </tbody>
          </table>
        </div>

        {kind === "salary" && period && period.results.length > 0 && <SalaryResults period={period} />}

        {block && <p className="cr-muted">{block}</p>}
        {manualEquipment && item.status !== "approved" && <p className="cr-muted">Chi phí thiết bị nhập tay chưa có luồng duyệt riêng trên Workspace.</p>}
        {error && <output className="cr-error">{error}</output>}
        {canApprove && (
          <div className="cr-reason">
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                kind === "salary" ? "Lý do duyệt — vd: Đã đối chiếu kỳ lương và mục dự toán" : "Lý do duyệt — vd: Đã đối chiếu số ngày, đơn giá và mục dự toán"
              }
            />
            <div>
              <button type="button" className="cr-btn ghost" onClick={onClose}>
                Đóng
              </button>
              <button type="button" className="cr-btn" disabled={busy || !estimate.ready} onClick={() => void approve()}>
                {busy ? "Đang duyệt…" : "Duyệt"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function LineRow({
  index,
  line,
  canApprove,
  estimate,
  pick,
  remaining,
  onPick,
}: {
  index: number;
  line: NonNullable<CostItem["lines"]>[number];
  canApprove: boolean;
  estimate: EstimateContext;
  pick: EstimatePick;
  remaining: number;
  onPick: (pick: EstimatePick) => void;
}) {
  return (
    <>
      <tr>
        <td>{index + 1}</td>
        <td>
          {line.description || "—"}
          {line.note && <small>{line.note}</small>}
        </td>
        <td>{money(Number(line.unitPrice || 0))}</td>
        <td>{money(CostModel.lineAmount(line))}</td>
        <td>
          {line.estimateRowLabel || (canApprove ? "" : "—")}
          {line.approvalExplanation && <small>Giải trình: {line.approvalExplanation}</small>}
        </td>
      </tr>
      {canApprove && (
        <tr className="cr-estimate">
          <td colSpan={5}>
            {estimate.ready ? (
              <EstimatePickerRow ctx={estimate} pick={pick} remaining={remaining} onChange={onPick} />
            ) : (
              <small className="cr-muted">Đang tải dự toán…</small>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function SalaryResults({ period }: { period: PayrollPeriod }) {
  const rows = [...period.results].sort((a, b) => b.totalSalary - a.totalSalary);
  return (
    <details className="cs-results">
      <summary>Bảng lương chi tiết · {rows.length} nhân sự</summary>
      <div className="cr-table-wrap">
        <table className="cr-table">
          <thead>
            <tr>
              <th>Nhân sự</th>
              <th>Giờ thường</th>
              <th>Giờ OT</th>
              <th>Lương cơ bản</th>
              <th>Lương dự án</th>
              <th>Lương OT</th>
              <th>Tổng</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id || r.employeeCode}>
                <td>
                  {r.fullName}
                  <small>
                    {r.employeeCode}
                    {r.salaryProfileNames ? ` · ${r.salaryProfileNames}` : ""}
                  </small>
                </td>
                <td>{r.normalHours.toLocaleString("vi-VN")}</td>
                <td>{r.otHours.toLocaleString("vi-VN")}</td>
                <td>{money(r.baseAmount)}</td>
                <td>{money(r.projectAmount)}</td>
                <td>{money(r.otAmount)}</td>
                <td>
                  <b>{money(r.totalSalary)}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
