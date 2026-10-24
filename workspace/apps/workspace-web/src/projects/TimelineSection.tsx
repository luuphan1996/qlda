import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { askText, confirmAction } from "../ui/dialogs";
import { api, ApiError, downloadFile, type Bootstrap, type PlanImportPreview, type Project } from "../api";
import "../cost/cost.css";
import "../field/attendance-import.css";
import { vnDate } from "../export";
import {
  autoLagDays,
  canDeletePlan,
  DEPENDENCY,
  dependencyOf,
  durationDays,
  feasibility,
  fixRowIndex,
  isLeaf,
  itemKey,
  itemsPayload,
  NO_WBS,
  pendingFixes,
  PLAN_STATUS,
  planRights,
  predecessorOf,
  readinessIssues,
  rowKind,
  stageLabel,
  stageOf,
  STAGES,
  toDraft,
  wbsOptions,
  wbsRefOf,
  workKindOf,
  type ConstructionPlan,
  type DependencyType,
  type GanttScale,
  type PlanFix,
  type PlanItem,
  type PlanWbsCheck,
  type ProgressDetail,
} from "./plan";
import { PlanGantt } from "./PlanGantt";
import type { WbsTask } from "./tasks";

const num = (n: number) => Number(n || 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 });
const STATUS_LONG: Record<string, string> = { draft: "Nháp", submitted: "Đang chờ Admin/BLĐ duyệt", active: "Đang áp dụng", rejected: "Đã từ chối", superseded: "Đã được thay thế" };
const vnToday = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });

// Tab Kế hoạch thi công — thay tab Kế hoạch của QLDA. Sửa/gửi/điều chỉnh: Admin/BLĐ hoặc PM
// phụ trách; duyệt/từ chối: Admin/BLĐ. Kế hoạch đã duyệt là bất biến: muốn đổi phải tạo bản điều chỉnh.
export function TimelineSection({ project, boot }: { project: Project; boot: Bootstrap }) {
  const rights = planRights(boot.actor.role, project.access);
  const [plans, setPlans] = useState<ConstructionPlan[]>();
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<PlanItem[]>([]);
  const [dirty, setDirty] = useState(false);
  const [editing, setEditing] = useState(-1);
  const [tasks, setTasks] = useState<WbsTask[]>([]);
  const [detail, setDetail] = useState<ProgressDetail | null>(null);
  const [check, setCheck] = useState<PlanWbsCheck>({});
  const [scale, setScale] = useState<GanttScale>("week");
  const [blockers, setBlockers] = useState<{ itemNo?: string; message: string }[]>([]);
  const [pasting, setPasting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const select = useCallback((list: ConstructionPlan[], id: string) => {
    setSelectedId(id);
    setDraft(toDraft(list.find((p) => p.id === id)?.items));
    setDirty(false);
    setEditing(-1);
    setBlockers([]);
  }, []);
  const loadPlans = useCallback(
    async (preferId?: string) => {
      const list = await api.constructionPlans(project.id);
      setPlans(list);
      // Như QLDA: ưu tiên bản đang xử lý (nháp/chờ duyệt), rồi bản đang áp dụng.
      const id =
        (preferId && list.some((p) => p.id === preferId) && preferId) ||
        list.find((p) => p.status === "draft" || p.status === "submitted")?.id ||
        list.find((p) => p.status === "active")?.id ||
        list[0]?.id ||
        "";
      select(list, id);
      return list;
    },
    [project.id, select],
  );
  const loadContext = useCallback(async () => {
    const [t, d, c] = await Promise.all([api.wbsTasks(project.id), api.progressDetail(project.id).catch(() => null), api.projectControlRoom(project.id).catch(() => null)]);
    setTasks(t);
    setDetail(d);
    setCheck(c?.planWbsCheck || {});
  }, [project.id]);
  useEffect(() => {
    Promise.all([loadPlans(), loadContext()]).catch((e) => setError(e instanceof Error ? e.message : "Không tải được kế hoạch"));
  }, [loadPlans, loadContext]);

  const plan = plans?.find((p) => p.id === selectedId) || null;
  const editable = rights.edit && (!plan || plan.status === "draft");
  const fixes = useMemo(() => pendingFixes(check.fixes || [], draft, detail, tasks), [check, draft, detail, tasks]);
  const feas = useMemo(() => feasibility(draft, detail, tasks), [draft, detail, tasks]);
  const readiness = useMemo(() => (plan?.status === "draft" && editable ? readinessIssues(draft) : []), [plan, editable, draft]);
  const fixFields = useMemo(() => {
    const map = new Map<number, Set<string>>();
    fixes.forEach((f) => {
      const i = fixRowIndex(draft, f);
      if (i < 0) return;
      if (!map.has(i)) map.set(i, new Set());
      map.get(i)!.add(f.field || "");
    });
    return map;
  }, [fixes, draft]);
  if (!plans) return <p className="wc-muted">Đang tải kế hoạch…</p>;

  const change = (next: PlanItem[]) => {
    setDraft(next);
    setDirty(true);
  };
  const updateRow = (index: number, patch: Partial<PlanItem>) => {
    const next = draft.map((r, i) => (i === index ? { ...r, ...patch } : r));
    // Chọn tiền nhiệm/quan hệ hoặc đổi ngày thì lag tự tính lại (vẫn sửa tay đè lên được).
    if ("predecessorKey" in patch || "dependencyType" in patch || "startDate" in patch || "endDate" in patch) {
      const row = next[index];
      const pred = next.find((c, i) => itemKey(c, i) === predecessorOf(row));
      row.lagDays = predecessorOf(row) ? autoLagDays(row, pred, row.dependencyType) : 0;
    }
    change(next);
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= draft.length) return;
    const next = [...draft];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    change(next);
    if (editing === from) setEditing(to);
  };
  const remove = (index: number) => {
    // Xóa dòng phải dọn luôn tiền nhiệm trỏ tới nó (không thì lần lưu sau vỡ khóa ngoại).
    const dead = itemKey(draft[index], index);
    change(draft.filter((_, i) => i !== index).map((r) => (r.predecessorKey === dead ? { ...r, predecessorKey: "" } : r)));
    setEditing(-1);
  };

  async function run<T>(fn: () => Promise<T>, message: string | ((r: T) => string)) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fn();
      setNotice(typeof message === "function" ? message(r) : message);
      return r;
    } catch (e) {
      if (e instanceof ApiError && e.details.length) setBlockers(e.details);
      setError(e instanceof Error ? e.message : "Thao tác thất bại");
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (plan && plan.status !== "draft") return setError("Kế hoạch đã duyệt không sửa được. Hãy bấm “Tạo yêu cầu điều chỉnh”.");
    const saved = await run(
      () => api.saveConstructionPlan(project.id, { title: plan?.title || "Kế hoạch gốc V1", revisionReason: plan?.revisionReason || "", items: itemsPayload(draft) }, plan?.id),
      "Đã lưu bản nháp kế hoạch.",
    );
    if (saved) {
      await loadPlans(saved.id);
      void loadContext();
    }
  }
  async function transition(action: "submit" | "approve" | "reject" | "create-revision") {
    if (!plan) return;
    if (action === "submit" && dirty) return setError("Bản nháp còn thay đổi chưa lưu — bấm “Lưu bản nháp” trước khi gửi duyệt.");
    let reason = "";
    if (action === "reject" || action === "create-revision") {
      reason = await askText(action === "reject" ? "Từ chối kế hoạch? Nhập lý do:" : "Tạo phiên bản điều chỉnh? Nhập lý do:", { danger: action === "reject" });
      if (!reason) return;
    }
    setBlockers([]);
    const result = await run(
      () => api.planAction(project.id, plan.id, action, reason),
      { approve: "Đã duyệt và áp dụng kế hoạch.", submit: "Đã gửi kế hoạch chờ duyệt.", reject: "Đã trả kế hoạch về bản nháp.", "create-revision": "Đã tạo phiên bản điều chỉnh." }[action],
    );
    if (result !== undefined) {
      await loadPlans(action === "create-revision" ? result.id : plan.id);
      void loadContext();
    } else if (action === "create-revision") {
      // Đã có sẵn bản điều chỉnh đang xử lý thì mở nó cho người dùng sửa tiếp.
      const list = await loadPlans();
      const pending = list.find((p) => p.status === "draft" || p.status === "submitted");
      if (pending) setNotice(`Đã có sẵn phiên bản điều chỉnh V${pending.version} đang xử lý — đã mở để bạn tiếp tục.`);
    }
  }
  async function removePlan() {
    if (!plan) return;
    const warn =
      plan.status === "active" ? "\n\nCẢNH BÁO: đây là kế hoạch ĐANG ÁP DỤNG. Đầu việc WBS giữ nguyên ngày/mốc đã nhận nhưng không còn kế hoạch làm căn cứ." : "";
    if (!(await confirmAction(`Xóa kế hoạch V${plan.version} (${PLAN_STATUS[plan.status]}) cùng ${(plan.items || []).length} dòng?${warn}\n\nKhông hoàn tác được.`, { ok: "Xóa kế hoạch", danger: true }))) return;
    const reason = await askText("Xóa kế hoạch? Nhập lý do:");
    if (!reason) return;
    const ok = await run(() => api.deleteConstructionPlan(project.id, plan.id, reason), `Đã xóa kế hoạch V${plan.version}.`);
    if (ok !== undefined) await loadPlans();
  }
  // Nhập file: kế hoạch đã duyệt là bất biến → cần một bản nháp để nhận dữ liệu (tự đề nghị tạo bản điều chỉnh).
  async function ensureDraftForImport() {
    if (!plan || plan.status === "draft") return true;
    const pending = plans!.find((p) => p.status === "draft");
    if (pending) {
      select(plans!, pending.id);
      setNotice(`Đã chuyển sang bản nháp V${pending.version} để nhận dữ liệu.`);
      return true;
    }
    if (plan.status === "submitted") {
      setError("Kế hoạch đang chờ duyệt. Hãy “Từ chối” hoặc chờ duyệt xong rồi mới nhập bản mới.");
      return false;
    }
    if (!(await confirmAction(`Kế hoạch V${plan.version} đang áp dụng nên không sửa trực tiếp được. Tạo phiên bản điều chỉnh để nạp file này?`, { ok: "Tạo bản điều chỉnh" }))) return false;
    const reason = await askText("Tạo phiên bản điều chỉnh? Nhập lý do:", { defaultValue: "Nhập lại kế hoạch từ file Excel" });
    if (!reason) return false;
    const revision = await run(() => api.planAction(project.id, plan.id, "create-revision", reason), (r) => `Đã tạo bản nháp V${r.version} để nhận dữ liệu.`);
    if (!revision) return false;
    await loadPlans(revision.id);
    return true;
  }
  async function importFile(file: File) {
    if (!(await ensureDraftForImport())) return;
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    const preview = await run(() => api.planImportPreview(project.id, { fileBase64: base64 }), (r) => `Đã nạp ${r.rows.length} dòng vào bản nháp. Bấm “Lưu bản nháp” để ghi lại.`);
    if (!preview) return;
    change(preview.rows.map((r, i) => ({ ...r, clientKey: r.clientKey || `import-${Date.now()}-${i}` })));
    setEditing(-1);
    if (preview.errors?.length) setError(preview.errors.map((e) => `Dòng ${e.row}: ${e.message}`).join(" · "));
  }
  function focusRow(itemNo?: string) {
    const i = draft.findIndex((r) => String(r.itemNo).trim().toLowerCase() === String(itemNo || "").trim().toLowerCase());
    if (i < 0) return setNotice("Không còn thấy dòng này trong bản nháp — có thể đã được sửa.");
    setEditing(i);
    requestAnimationFrame(() => document.querySelector(`[data-plan-row="${i}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }
  function openFix(fix: PlanFix) {
    if (!editable) return setError(plan?.status === "active" ? "Kế hoạch đang áp dụng — bấm “Tạo yêu cầu điều chỉnh” để sửa." : "Bạn không sửa được bản này.");
    if (fix.kind === "task_without_plan_row") {
      const s = (typeof fix.suggested === "object" && fix.suggested) || {};
      change([...draft, { clientKey: `row-${Date.now()}`, itemNo: "", content: s.content || fix.taskName || "", startDate: s.startDate || "", endDate: s.endDate || "", wbsReference: s.wbsReference || fix.taskName || "" }]);
      setEditing(draft.length);
      return;
    }
    focusRow(fix.itemNo);
  }
  async function applyForecastDates() {
    if (!editable) return;
    if (!feas.rows.length) return setNotice("Không còn dòng nào trễ so với dự báo WBS.");
    if (!(await confirmAction(`Đặt lại ngày kết thúc của ${feas.rows.length} dòng theo ngày WBS dự báo hoàn thành? Chỉ đổi ngày kết thúc; vẫn phải bấm Lưu.`, { ok: "Đặt lại ngày" }))) return;
    const next = [...draft];
    feas.rows.forEach((r) => (next[r.index] = { ...next[r.index], endDate: r.forecastDate }));
    change(next);
    setNotice(`Đã đặt hạn mới cho ${feas.rows.length} dòng. Bấm “Lưu bản nháp” để chốt.`);
  }

  const mark = (index: number, field: string) => (fixFields.get(index)?.has(field) ? " needs-fix" : "");

  return (
    <section className="pl-page">
      <div className="cf-card">
        <header>
          <div className="pl-version">
            <select value={selectedId} onChange={(e) => select(plans, e.target.value)} disabled={!plans.length} aria-label="Phiên bản kế hoạch">
              {!plans.length && <option value="">Chưa có kế hoạch</option>}
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  V{p.version} · {PLAN_STATUS[p.status] || p.status}
                </option>
              ))}
            </select>
            <span>
              <b>{plan ? plan.title || `Kế hoạch V${plan.version}` : "Khởi tạo kế hoạch dự án"}</b>
              <small>
                {plan ? STATUS_LONG[plan.status] || plan.status : "Chưa có kế hoạch gốc — nhập bảng, dán hoặc nhập file Excel để tạo V1."}
                {plan?.revisionReason ? ` · Lý do điều chỉnh: ${plan.revisionReason}` : ""}
                {plan?.reviewReason && plan.status === "rejected" ? ` · Lý do từ chối: ${plan.reviewReason}` : ""}
                {dirty ? " · có thay đổi chưa lưu" : ""}
              </small>
            </span>
          </div>
          <span className="cf-actions">
            {editable && (
              <button type="button" className="cr-btn" disabled={busy} onClick={() => void save()}>
                Lưu bản nháp
              </button>
            )}
            {editable && plan?.status === "draft" && (
              <button type="button" className="cr-btn ghost" disabled={busy} onClick={() => void transition("submit")}>
                Gửi duyệt
              </button>
            )}
            {rights.approve && plan?.status === "submitted" && (
              <>
                <button type="button" className="cr-btn" disabled={busy} onClick={() => void transition("approve")}>
                  Duyệt & áp dụng
                </button>
                <button type="button" className="cr-btn ghost danger-text" disabled={busy} onClick={() => void transition("reject")}>
                  Từ chối
                </button>
              </>
            )}
            {rights.edit && plan?.status === "active" && (
              <button type="button" className="cr-btn ghost" disabled={busy} onClick={() => void transition("create-revision")}>
                Tạo yêu cầu điều chỉnh
              </button>
            )}
            <details className="tk-more">
              <summary className="cr-btn ghost">Thêm ▾</summary>
              <div>
                {editable && <button type="button" onClick={() => setPasting(true)}>Dán bảng từ Excel</button>}
                {rights.edit && <button type="button" onClick={() => fileRef.current?.click()}>Nhập file Excel</button>}
                <button type="button" onClick={() => void downloadFile(`/api/projects/${project.id}/construction-plans/template`, "mau-ke-hoach-tien-do.xlsx").catch((e) => setError(e.message))}>
                  Tải mẫu kế hoạch
                </button>
                {plan && (
                  <button
                    type="button"
                    onClick={() => void downloadFile(`/api/projects/${project.id}/construction-plans/${plan.id}/pdf?scale=${scale}`, `ke-hoach-${project.projectCode || project.id}-v${plan.version}.pdf`).catch((e) => setError(e.message))}
                  >
                    Tải PDF kế hoạch
                  </button>
                )}
                {canDeletePlan(plan, rights) && (
                  <button type="button" className="danger-text" onClick={() => void removePlan()}>
                    Xóa phiên bản này
                  </button>
                )}
              </div>
            </details>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void importFile(f);
              }}
            />
          </span>
        </header>
        {readiness.length > 0 ? (
          <div className="pl-readiness">
            <b>Chưa gửi duyệt được</b>
            <ul>
              {readiness.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        ) : plan?.status === "draft" && editable ? (
          <div className="pl-readiness is-ready">
            <b>Đủ điều kiện gửi duyệt</b> — đã phủ các mốc bắt buộc và mọi dòng WBS đều gắn đầu việc.
          </div>
        ) : null}
        {blockers.length > 0 && (
          <div className="pl-readiness">
            <b>Server chặn gửi duyệt — {blockers.length} việc phải xử lý</b>
            <ul>
              {blockers.map((b, i) => (
                <li key={i}>
                  {b.itemNo ? `Dòng ${b.itemNo}: ` : ""}
                  {b.message}{" "}
                  {b.itemNo && (
                    <button type="button" className="wk-link" onClick={() => focusRow(b.itemNo)}>
                      Mở dòng
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {error && <output className="cr-error">{error}</output>}
      {notice && <output key={notice} className="pj-staff-notice">{notice}</output>}

      {(feas.status === "not_feasible" || feas.status === "at_risk") && plan && (
        <div className={`cf-card pl-feas ${feas.status === "not_feasible" ? "tone-bad" : "tone-warn"}`}>
          <header>
            <h3>
              {feas.status === "not_feasible"
                ? `Kế hoạch V${plan.version} KHÔNG đảm bảo cho tiến độ đang chạy — cần điều chỉnh.`
                : `Kế hoạch V${plan.version} đang sát nút, có nguy cơ không giữ được hạn.`}
            </h3>
            <span className="cf-actions">
              {editable && (
                <button type="button" className="cr-btn ghost" onClick={applyForecastDates}>
                  Đặt hạn theo dự báo WBS
                </button>
              )}
              {rights.edit && plan.status === "active" && (
                <button type="button" className="cr-btn ghost" onClick={() => void transition("create-revision")}>
                  Tạo yêu cầu điều chỉnh
                </button>
              )}
            </span>
          </header>
          <p className="cr-muted">
            {num(feas.rows.length)}/{num(feas.linked)} dòng gắn WBS không kịp hạn, chậm nhất {num(feas.maxSlip)} ngày.
            {feas.projectSlipDays ? ` Phần việc còn lại: hạn muộn nhất ${vnDate(feas.planEnd)} → dự báo xong ${vnDate(feas.forecastEnd)}, chậm ${num(feas.projectSlipDays)} ngày.` : ""}
            {feas.unknown ? ` ${num(feas.unknown)} dòng chưa đủ sản lượng để dự báo.` : ""}
          </p>
          <div className="cr-table-wrap">
            <table className="cr-table">
              <thead>
                <tr>
                  <th>Dòng</th>
                  <th>Công việc</th>
                  <th>Hạn kế hoạch</th>
                  <th>Dự báo theo WBS</th>
                  <th>Chậm</th>
                  <th>Còn lại</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {feas.rows.map((r) => (
                  <tr key={r.index}>
                    <td>{r.itemNo}</td>
                    <td>
                      {r.content}
                      <small>{r.ref}</small>
                    </td>
                    <td>
                      {vnDate(r.planEndDate)}
                      {r.overdue && <small>đã quá hạn</small>}
                    </td>
                    <td>
                      <b>{vnDate(r.forecastDate)}</b>
                    </td>
                    <td>
                      <b>{num(r.slipDays)} ngày</b>
                    </td>
                    <td>
                      {num(r.remaining)} {r.unit}
                    </td>
                    <td>
                      {editable && (
                        <button type="button" className="wk-link" onClick={() => focusRow(r.itemNo)}>
                          Sửa dòng
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small className="cr-muted">Cảnh báo tự động từ kế hoạch và sản lượng WBS; không tự tạo phiếu rủi ro hay yêu cầu thay đổi.</small>
        </div>
      )}

      {fixes.length > 0 && (
        <div className="cf-card">
          <header>
            <h3>Thông số kế hoạch cần xem lại</h3>
            <span className="cr-muted">{fixes.length} mục · so với danh mục đầu việc và dự báo WBS</span>
          </header>
          <ul className="cf-list">
            {fixes.map((f, i) => (
              <li key={i} className={f.severity === "high" ? "sev-HIGH" : "sev-MEDIUM"}>
                <span>
                  <b>
                    {f.kind === "task_without_plan_row"
                      ? `Thiếu dòng cho đầu việc “${f.taskName}”`
                      : f.kind === "unlinked_wbs_reference"
                        ? `Dòng ${f.itemNo}: WBS tham chiếu không khớp`
                        : f.kind === "date_mismatch"
                          ? `Dòng ${f.itemNo}: ${f.field === "startDate" ? "ngày bắt đầu" : "ngày kết thúc"} lệch WBS`
                          : `Dòng ${f.itemNo}: hạn kết thúc`}
                  </b>
                  <small>{f.message}</small>
                </span>
                {editable && (
                  <button type="button" className="wk-link" onClick={() => openFix(f)}>
                    {f.kind === "task_without_plan_row" ? "Thêm dòng" : "Sửa dòng"} →
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {(check.mismatches?.length || 0) > 0 && rights.edit && (
        <div className="cf-card">
          <header>
            <h3>{check.mismatches!.length} đầu việc WBS đang lệch ngày so với kế hoạch đang áp dụng</h3>
            <button
              type="button"
              className="cr-btn ghost"
              onClick={() =>
                void run(
                  () => api.syncPlanDates(project.id),
                  (r) => (r.applied?.length ? `Đã cập nhật ngày cho ${r.applied.length} đầu việc theo kế hoạch V${r.planVersion}.` : "Mọi đầu việc đã khớp kế hoạch."),
                ).then(() => loadContext())
              }
            >
              Cập nhật đầu việc theo kế hoạch
            </button>
          </header>
          <p className="cr-muted">Chỉ đổi ngày bắt đầu/kết thúc của đầu việc, không đụng khối lượng hay trọng số.</p>
        </div>
      )}

      <div className="cf-card">
        <header>
          <h3>Bảng kế hoạch ({draft.length} dòng)</h3>
          {editable && (
            <button
              type="button"
              className="cr-btn small ghost"
              onClick={() => {
                change([...draft, { clientKey: `row-${Date.now()}`, itemNo: "", content: "", startDate: "", endDate: "" }]);
                setEditing(draft.length);
              }}
            >
              ＋ Thêm dòng
            </button>
          )}
        </header>
        <div className="cr-table-wrap">
          <table className="cr-table pl-table">
            <thead>
              <tr>
                <th>STT</th>
                <th>Tên công việc</th>
                <th>Bắt đầu</th>
                <th>Kết thúc</th>
                <th>Số ngày</th>
                <th>Mốc</th>
                <th>Loại</th>
                <th>Tiền nhiệm</th>
                <th>QH</th>
                <th>Lag</th>
                <th>WBS tham chiếu</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {draft.length === 0 && (
                <tr>
                  <td colSpan={12}>Chưa có dòng nào. {editable ? "Thêm dòng, dán bảng hoặc nhập file Excel." : ""}</td>
                </tr>
              )}
              {draft.map((item, index) => {
                const level = rowKind(item.itemNo).level;
                const stage = stageOf(draft, item);
                const leaf = isLeaf(draft, index);
                const kind = workKindOf(item);
                const pred = draft.find((c, i) => itemKey(c, i) === predecessorOf(item));
                const dep = dependencyOf(item);
                const lag = Number(item.lagDays || 0);
                return (
                  <React.Fragment key={itemKey(item, index)}>
                    <tr data-plan-row={index} className={`pl-level-${level}${fixFields.has(index) ? " pl-row-fix" : ""}${editing === index ? " is-editing" : ""}`}>
                      <td>
                        <b>{item.itemNo || "—"}</b>
                      </td>
                      <td className="pl-content">{item.content || "Chưa nhập nội dung"}</td>
                      <td className={mark(index, "startDate")}>{vnDate(item.startDate)}</td>
                      <td className={mark(index, "endDate")}>{vnDate(item.endDate)}</td>
                      <td>{durationDays(item.startDate, item.endDate) || "—"}</td>
                      <td className={leaf && !stage ? "needs-fix" : ""} title={item.milestoneStage ? "Mốc của dòng này" : "Kế thừa từ dòng cha"}>
                        {stageLabel(stage) || "Chưa gán"}
                      </td>
                      <td>{kind === "external" ? "Việc ngoài" : "WBS"}</td>
                      <td className="pl-content">{pred ? `${pred.itemNo || "?"} · ${pred.content || ""}` : predecessorOf(item) ? "Không tìm thấy" : "—"}</td>
                      <td title={DEPENDENCY[dep]}>{predecessorOf(item) ? dep : ""}</td>
                      <td>{lag ? `${lag > 0 ? "+" : ""}${lag}n` : "—"}</td>
                      <td className={`pl-content${mark(index, "wbsReference")}${leaf && kind === "wbs" && wbsRefOf(item) === NO_WBS ? " needs-fix" : ""}`}>{wbsRefOf(item)}</td>
                      <td className="pl-actions">
                        {editable && (
                          <>
                            <button type="button" onClick={() => setEditing(editing === index ? -1 : index)}>
                              {editing === index ? "Xong" : "Sửa"}
                            </button>
                            <button type="button" aria-label="Lên một dòng" onClick={() => move(index, index - 1)}>
                              ↑
                            </button>
                            <button type="button" aria-label="Xuống một dòng" onClick={() => move(index, index + 1)}>
                              ↓
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                    {editable && editing === index && (
                      <tr className="pl-editor-row">
                        <td colSpan={12}>
                          <RowEditor
                            item={item}
                            index={index}
                            items={draft}
                            tasks={tasks}
                            onChange={(patch) => updateRow(index, patch)}
                            onRemove={() => remove(index)}
                            onDone={() => setEditing(-1)}
                          />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="cf-card">
        <header>
          <h3>Gantt kế hoạch</h3>
          <select value={scale} onChange={(e) => setScale(e.target.value as GanttScale)} aria-label="Thang thời gian">
            <option value="week">Tuần</option>
            <option value="day">Ngày</option>
            <option value="month">Tháng</option>
          </select>
        </header>
        <PlanGantt items={draft} scale={scale} todayText={vnToday()} />
      </div>

      {pasting && (
        <PasteDialog
          project={project}
          onClose={() => setPasting(false)}
          onApply={(rows) => {
            change(rows.map((r, i) => ({ ...r, clientKey: r.clientKey || `preview-${Date.now()}-${i}` })));
            setEditing(-1);
            setPasting(false);
            setNotice("Đã áp dụng dữ liệu đã rà soát vào bản nháp. Bấm “Lưu bản nháp” để ghi lại.");
          }}
        />
      )}
    </section>
  );
}

function RowEditor({
  item,
  index,
  items,
  tasks,
  onChange,
  onRemove,
  onDone,
}: {
  item: PlanItem;
  index: number;
  items: PlanItem[];
  tasks: WbsTask[];
  onChange: (patch: Partial<PlanItem>) => void;
  onRemove: () => void;
  onDone: () => void;
}) {
  const inherited = stageOf(items, { ...item, milestoneStage: "" });
  const kind = workKindOf(item);
  return (
    <div className="pl-editor">
      <label>
        <span>STT</span>
        <input value={item.itemNo} onChange={(e) => onChange({ itemNo: e.target.value })} placeholder="I, 1, 1.1…" autoFocus />
      </label>
      <label className="pl-wide">
        <span>Tên công việc</span>
        <input value={item.content} onChange={(e) => onChange({ content: e.target.value })} />
      </label>
      <label>
        <span>Bắt đầu</span>
        <input type="date" value={item.startDate || ""} onChange={(e) => onChange({ startDate: e.target.value })} />
      </label>
      <label>
        <span>Kết thúc</span>
        <input type="date" value={item.endDate || ""} min={item.startDate || undefined} onChange={(e) => onChange({ endDate: e.target.value })} />
      </label>
      <label>
        <span>Mốc</span>
        <select value={item.milestoneStage || ""} onChange={(e) => onChange({ milestoneStage: e.target.value })}>
          <option value="">{inherited ? `Theo dòng cha (${stageLabel(inherited)})` : "— Chưa gán —"}</option>
          {STAGES.map((s) => (
            <option key={s.code} value={s.code}>
              {s.label}
              {s.required ? "" : " (tuỳ chọn)"}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Loại công việc</span>
        <select value={kind} onChange={(e) => onChange({ workKind: e.target.value })}>
          <option value="wbs">WBS</option>
          <option value="external">Việc ngoài</option>
        </select>
      </label>
      <label className="pl-wide">
        <span>Tiền nhiệm</span>
        <select value={predecessorOf(item)} onChange={(e) => onChange({ predecessorKey: e.target.value })}>
          <option value="">Không phụ thuộc</option>
          {items.map((c, i) =>
            i === index ? null : (
              <option key={itemKey(c, i)} value={itemKey(c, i)}>
                {c.itemNo || i + 1} · {c.content || "Chưa nhập nội dung"}
              </option>
            ),
          )}
        </select>
      </label>
      <label>
        <span>Quan hệ</span>
        <select value={dependencyOf(item)} onChange={(e) => onChange({ dependencyType: e.target.value as DependencyType })}>
          {(Object.keys(DEPENDENCY) as DependencyType[]).map((t) => (
            <option key={t} value={t}>
              {DEPENDENCY[t]}
            </option>
          ))}
        </select>
      </label>
      <label title="Tự tính theo tiền nhiệm, quan hệ và ngày đang nhập. Vẫn sửa tay đè lên được.">
        <span>Lag ngày (tự tính)</span>
        <input type="number" min="-365" max="365" step="1" value={Number(item.lagDays || 0)} onChange={(e) => onChange({ lagDays: Number(e.target.value) })} />
      </label>
      <label className="pl-wide">
        <span>{kind === "external" ? "WBS tham chiếu (tuỳ chọn)" : "WBS tham chiếu (bắt buộc)"}</span>
        <select value={wbsRefOf(item)} onChange={(e) => onChange({ wbsReference: e.target.value })}>
          {wbsOptions(tasks, wbsRefOf(item)).map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </label>
      <span className="pl-editor-actions">
        <button type="button" className="cr-btn small" onClick={onDone}>
          Xong
        </button>
        <button type="button" className="cr-btn small ghost danger-text" onClick={onRemove}>
          × Xóa dòng
        </button>
      </span>
    </div>
  );
}

function PasteDialog({ project, onClose, onApply }: { project: Project; onClose: () => void; onApply: (rows: PlanItem[]) => void }) {
  const [text, setText] = useState("");
  const [fit, setFit] = useState(true);
  const [preview, setPreview] = useState<PlanImportPreview>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function review() {
    setError("");
    if (!text.trim()) return setError("Vui lòng dán bảng kế hoạch từ Excel.");
    setBusy(true);
    try {
      const p = await api.planImportPreview(project.id, { pastedText: text, fitParentDates: fit });
      setPreview(p);
      if (p.errors?.length) setError(p.errors.map((e) => `Dòng ${e.row}: ${e.message}`).join(" · "));
    } catch (e) {
      setPreview(undefined);
      setError(e instanceof Error ? e.message : "Không rà soát được");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop" role="presentation">
      <div className="ai-dialog" role="dialog" aria-label="Dán kế hoạch từ Excel">
        <header>
          <div>
            <small>{project.name}</small>
            <h2>Dán bảng kế hoạch từ Excel</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <p className="ai-hint">Chọn vùng bảng kế hoạch theo mẫu (STT, tên công việc, ngày bắt đầu, ngày kết thúc, mốc, loại…) rồi dán vào đây.</p>
        <textarea className="ai-paste" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Dán bảng (Ctrl+V)…" autoFocus />
        <label className="wc-check-row">
          <input type="checkbox" checked={fit} onChange={(e) => setFit(e.target.checked)} /> Tự điều chỉnh ngày dòng cha theo các dòng con
        </label>
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" disabled={busy} onClick={() => void review()}>
            {busy ? "Đang rà soát…" : "Rà soát & xem trước"}
          </button>
        </footer>
        {preview && (
          <>
            <p className="ai-summary">
              {preview.rows.length} dòng ·{" "}
              {preview.adjustments?.length
                ? `Đề xuất điều chỉnh ngày dòng cha: ${preview.adjustments.map((a) => `${a.itemNo}: ${vnDate(a.beforeStart)}–${vnDate(a.beforeEnd)} → ${vnDate(a.afterStart)}–${vnDate(a.afterEnd)}`).join(" · ")}`
                : "Không cần điều chỉnh ngày dòng cha."}
            </p>
            <div className="cr-table-wrap">
              <table className="cr-table pl-table">
                <thead>
                  <tr>
                    <th>STT</th>
                    <th>Tên công việc</th>
                    <th>Bắt đầu</th>
                    <th>Kết thúc</th>
                    <th>Mốc</th>
                    <th>Loại</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r, i) => (
                    <tr key={i} className={`pl-level-${rowKind(r.itemNo).level}`}>
                      <td>
                        <b>{r.itemNo}</b>
                      </td>
                      <td>{r.content}</td>
                      <td>{vnDate(r.startDate)}</td>
                      <td>{vnDate(r.endDate)}</td>
                      <td>{stageLabel(r.milestoneStage) || "—"}</td>
                      <td>{workKindOf(r) === "external" ? "Việc ngoài" : "WBS"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PlanGantt items={preview.rows} scale="week" todayText={vnToday()} />
          </>
        )}
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button type="button" className="cr-btn" disabled={!preview?.valid} onClick={() => preview && onApply(preview.rows)}>
            Áp dụng vào bản nháp
          </button>
        </footer>
      </div>
    </div>
  );
}
