import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { askText } from "../ui/dialogs";
import { api, downloadFile, uploadXlsx, type Bootstrap, type Milestone, type Project } from "../api";
import "../cost/cost.css";
import { safeFileName, vnDate } from "../export";
import {
  assignees,
  deadline,
  displayName,
  filterTasks,
  isDone,
  isExternal,
  minimumStaff,
  projectWeight,
  sortTasks,
  statusCounts,
  TASK_ACTIONS,
  TASK_STATUS,
  taskForm,
  taskFormError,
  taskPayload,
  taskProgress,
  unlinkedWithOutput,
  wbsSummary,
  weightComplete,
  type Flow,
  type SortMode,
  type StatusFilter,
  type TaskForm,
  type WbsTask,
} from "./tasks";

const num = (n: number) => Number(n || 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 });
const pct = (n: number) => `${num(n)}%`;

// Tab Công việc (WBS) — thay tab Công việc của QLDA. Nút trên từng việc theo allowedActions
// server trả về (không đoán quyền ở client).
export function TasksSection({ project, boot }: { project: Project; boot: Bootstrap }) {
  const role = boot.actor.role;
  const isAdmin = ["project-admin", "department-leadership"].includes(role);
  const canWrite = isAdmin || Boolean(project.access?.manage);
  const isPm = isAdmin || project.access?.role === "manager";
  const [tasks, setTasks] = useState<WbsTask[]>();
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [flow, setFlow] = useState<Flow>("normal");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [sort, setSort] = useState<SortMode>("priority");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ task?: WbsTask; kind: Flow }>();
  const [delivery, setDelivery] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const list = await api.wbsTasks(project.id);
      setTasks(list);
      setSelected((s) => new Set([...s].filter((id) => list.some((t) => t.id === id))));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được công việc");
      setTasks([]);
    }
  }, [project.id]);
  useEffect(() => {
    void load();
    api.projectMilestones(project.id).then(setMilestones).catch(() => setMilestones([]));
  }, [load, project.id]);

  const visible = useMemo(() => sortTasks(filterTasks(tasks || [], flow, status, q), sort), [tasks, flow, status, q, sort]);
  if (!tasks) return <p className="wc-muted">Đang tải công việc…</p>;
  const counts = statusCounts(tasks, flow);
  const summary = wbsSummary(visible, tasks);
  const weight = projectWeight(tasks);
  const milestoneName = (code?: string) => milestones.find((m) => m.code === code)?.name || (code === "TRIEN_KHAI" ? "Triển khai" : code || "");
  const deletable = visible.filter((t) => t.allowedActions?.includes("delete"));

  async function run<T>(fn: () => Promise<T>, message: string | ((result: T) => string)) {
    setError("");
    setNotice("");
    try {
      const result = await fn();
      setNotice(typeof message === "function" ? message(result) : message);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Thao tác thất bại");
    }
  }
  async function act(task: WbsTask, action: string) {
    if (action === "edit") return setEditing({ task, kind: isExternal(task) ? "external" : "normal" });
    const meta = TASK_ACTIONS[action];
    let reason = "";
    if (meta?.reason) {
      reason = await askText(`${meta.label} công việc "${displayName(task)}"? Nhập lý do:`, { defaultValue: meta.hint || "" });
      if (!reason) return;
    }
    if (action === "delete") void run(() => api.deleteTask(project.id, task.id, reason), "Đã xóa công việc.");
    else void run(() => api.transitionTask(project.id, task.id, action, reason), `Đã ${meta?.label.toLowerCase() || action} công việc.`);
  }
  async function bulkDelete() {
    const ids = [...selected];
    const reason = await askText(`Xóa ${ids.length} công việc? Sản lượng đã ghi nhận của các công việc này cũng bị xóa theo. Nhập lý do:`);
    if (!reason) return;
    void run(
      () => api.bulkDeleteTasks(project.id, ids, reason),
      (r) => {
        setSelected(new Set());
        return `Đã xóa ${r.deleted ?? ids.length} công việc.`;
      },
    );
  }

  const chips: [StatusFilter, string, number][] = [
    ["all", "Tất cả", counts.all],
    ["attention", "Cần xử lý", counts.attention],
    ...(counts.unlinked ? ([["unlinked", "Chưa gắn kế hoạch", counts.unlinked]] as [StatusFilter, string, number][]) : []),
    ["paused", "Tạm dừng", counts.paused],
    ["doing", "Đang thực hiện", counts.doing],
    ["todo", "Chưa bắt đầu", counts.todo],
    ["done", "Hoàn thành", counts.done],
  ];

  return (
    <section className="tk-page">
      <div className="tk-bar">
        <div className="fd-viewtabs" role="tablist" aria-label="Luồng công việc">
          <button type="button" role="tab" aria-selected={flow === "normal"} className={flow === "normal" ? "is-on" : ""} onClick={() => setFlow("normal")}>
            WBS dự án
          </button>
          <button type="button" role="tab" aria-selected={flow === "external"} className={flow === "external" ? "is-on" : ""} onClick={() => setFlow("external")}>
            Việc ngoài
          </button>
        </div>
        <span className="tk-actions">
          {canWrite && (
            <button type="button" className="cr-btn" onClick={() => setEditing({ kind: flow })}>
              ＋ {flow === "external" ? "Việc ngoài" : "Công việc"}
            </button>
          )}
          <details className="tk-more">
            <summary className="cr-btn ghost">Excel & công cụ ▾</summary>
            <div>
              <button type="button" onClick={() => void downloadFile(`/api/projects/${project.id}/tasks-template`, "Template_import_CV.xlsx").catch((e) => setError(e.message))}>
                Tải mẫu nhập công việc
              </button>
              {canWrite && (
                <button type="button" onClick={() => fileRef.current?.click()}>
                  Nhập công việc từ Excel
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  void downloadFile(`/api/projects/${project.id}/tasks-export`, `${safeFileName(`van-hanh-cong-viec-${project.name}-${new Date().toISOString().slice(0, 10)}`)}.xlsx`).catch((e) =>
                    setError(e.message),
                  )
                }
              >
                Xuất Excel công việc
              </button>
              {isPm && (
                <button
                  type="button"
                  onClick={() =>
                    void run(
                      () => api.syncPlanDates(project.id),
                      (r) => (r.applied?.length ? `Đã cập nhật ngày/mốc cho ${r.applied.length} đầu việc theo kế hoạch V${r.planVersion}.` : "Mọi đầu việc đã khớp kế hoạch."),
                    )
                  }
                >
                  Đồng bộ ngày theo kế hoạch
                </button>
              )}
              {canWrite && (
                <button type="button" onClick={() => setDelivery(true)}>
                  Hệ số sản lượng bàn giao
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
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              void run(
                () => uploadXlsx<{ imported?: number; updated?: number }>(`/api/projects/${project.id}/tasks-import`, file),
                (r) => {
                  const updated = Number(r.updated || 0);
                  const created = Math.max(Number(r.imported || 0) - updated, 0);
                  return updated ? `Đã nhập ${r.imported} công việc: cập nhật ${updated}, thêm mới ${created}.` : `Đã thêm mới ${created} công việc.`;
                },
              );
            }}
          />
        </span>
      </div>

      {flow === "normal" ? (
        <div className="eq-kpis tk-rail">
          <article>
            <span>WBS đang xem</span>
            <b>{summary.count}</b>
          </article>
          <article>
            <span>Khối lượng KH</span>
            <b>{num(summary.planned)}</b>
          </article>
          <article>
            <span>Lũy kế hiện tại</span>
            <b>{num(summary.cumulative)}</b>
          </article>
          <article className={weightComplete(weight) ? "" : "is-warn"}>
            <span>Tỉ trọng toàn dự án</span>
            <b>{pct(weight)}</b>
          </article>
          <article>
            <span>Tiến độ scope</span>
            <b>{pct(summary.progress)}</b>
          </article>
        </div>
      ) : (
        <div className="eq-kpis tk-rail">
          <article>
            <span>Việc ngoài</span>
            <b>{counts.all}</b>
          </article>
          <article>
            <span>Đang thực hiện</span>
            <b>{counts.doing}</b>
          </article>
          <article>
            <span>Hoàn thành</span>
            <b>{counts.done}</b>
          </article>
          <article className={counts.attention ? "is-warn" : ""}>
            <span>Cần xử lý</span>
            <b>{counts.attention}</b>
          </article>
          <article>
            <span>Thiếu ngày</span>
            <b>{visible.filter((t) => t.needsDates).length}</b>
          </article>
        </div>
      )}
      <p className={`cr-muted${weightComplete(weight) ? "" : " tk-warn"}`}>
        {weightComplete(weight) ? "Tổng tỉ trọng dự án đã đủ 100% (gồm việc ngoài)." : `Tổng tỉ trọng dự án ${pct(weight)} — phải đủ 100% mới gửi duyệt kế hoạch được.`}
      </p>

      <div className="tk-filters">
        <div className="cr-chips" role="tablist" aria-label="Lọc trạng thái">
          {chips.map(([key, label, count]) => (
            <button key={key} type="button" className={status === key ? "is-on" : ""} onClick={() => setStatus(key)}>
              {label} {count}
            </button>
          ))}
        </div>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm tên việc, người phụ trách…" aria-label="Tìm công việc" />
        <select value={sort} onChange={(e) => setSort(e.target.value as SortMode)} aria-label="Sắp xếp">
          <option value="priority">Ưu tiên xử lý</option>
          <option value="deadline">Hạn kết thúc</option>
          <option value="weight">Tỉ trọng</option>
          <option value="assignee">Người phụ trách</option>
        </select>
      </div>
      {error && <output className="cr-error">{error}</output>}
      {notice && <output key={notice} className="pj-staff-notice">{notice}</output>}
      {selected.size > 0 && (
        <div className="tk-bulk">
          Đã chọn {selected.size} công việc
          <button type="button" className="cr-btn small danger" onClick={bulkDelete}>
            Xóa đã chọn
          </button>
          <button type="button" className="cr-btn small ghost" onClick={() => setSelected(new Set())}>
            Bỏ chọn
          </button>
          {deletable.length > selected.size && (
            <button type="button" className="cr-btn small ghost" onClick={() => setSelected(new Set(deletable.map((t) => t.id)))}>
              Chọn tất cả {deletable.length}
            </button>
          )}
        </div>
      )}
      {!visible.length && <p className="cr-empty">{flow === "external" ? "Chưa có công việc ngoài." : "Chưa có WBS phù hợp bộ lọc."}</p>}
      <ul className="tk-list">
        {visible.map((task) => {
          const ext = isExternal(task);
          const p = taskProgress(task);
          const d = deadline(task);
          const halted = ["paused", "cancelled"].includes(task.status);
          const unlinked = unlinkedWithOutput(task);
          const actions = (task.allowedActions || []).filter((a) => TASK_ACTIONS[a]);
          return (
            <li key={task.id} className={`tk-card dl-${d.key}${halted ? " is-halted" : ""}`} style={{ "--tk-progress": `${ext ? (isDone(task.status) ? 100 : 0) : p.percent}%` } as React.CSSProperties}>
              <div className="tk-main">
                {task.allowedActions?.includes("delete") && (
                  <input
                    type="checkbox"
                    aria-label={`Chọn ${displayName(task)}`}
                    checked={selected.has(task.id)}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(task.id);
                      else next.delete(task.id);
                      setSelected(next);
                    }}
                  />
                )}
                <span className={`tk-pill ${ext ? "ng" : task.productivityHours > 0 ? "ns" : "cc"}`}>{ext ? "NG" : task.productivityHours > 0 ? "NS" : "CC"}</span>
                <span className="tk-title">
                  <b>{displayName(task)}</b>
                  <small className={unlinked ? "tk-warn" : ""}>
                    {ext
                      ? task.workContent && displayName(task) !== task.workContent
                        ? `Gắn WBS: ${task.workContent}`
                        : "Công việc ngoài · có tỉ trọng trong 100% dự án"
                      : task.milestoneCode
                        ? milestoneName(task.milestoneCode)
                        : unlinked
                          ? `Có sản lượng nhưng CHƯA gắn dòng kế hoạch (${num(p.cumulative)} ${task.volumeUnit})`
                          : "Chưa gắn dòng kế hoạch"}
                    {task.assignee && ` · ${task.assignee}`}
                  </small>
                  <span className="tk-badges">
                    {halted && <i className="warn">{TASK_STATUS[task.status]}</i>}
                    {task.statusLocked && <i>{isDone(task.status) ? "Đã chốt hoàn thành" : "Đang làm tiếp (chốt tay)"}</i>}
                    {task.hasPayrollData && !task.allowedActions?.includes("delete") && <i title="Đã có chấm công/sản lượng gắn vào; chỉ Trưởng/Phó phòng mới xóa được.">Khóa xóa · đã có lương</i>}
                    {d.key !== "normal" && d.key !== "done" && <i className={d.key === "overdue" ? "danger" : "warn"}>{d.label}</i>}
                  </span>
                </span>
              </div>
              <dl className="tk-nums">
                {ext ? (
                  <>
                    <div>
                      <dt>Bắt đầu</dt>
                      <dd className={task.needsDates ? "tk-warn" : ""}>{vnDate(task.startDate) || "--"}</dd>
                    </div>
                    <div>
                      <dt>Kết thúc</dt>
                      <dd className={task.needsDates ? "tk-warn" : ""}>{vnDate(task.endDate) || "--"}</dd>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <dt>Kế hoạch</dt>
                      <dd>
                        {num(p.planned)} {task.volumeUnit}
                      </dd>
                    </div>
                    <div>
                      <dt>Lũy kế</dt>
                      <dd>
                        {num(p.cumulative)} <small>còn {num(p.remaining)}</small>
                      </dd>
                    </div>
                  </>
                )}
                <div>
                  <dt>Tỉ trọng</dt>
                  <dd>
                    {pct(task.weight)}
                    {!ext && <small>{task.startDate && task.endDate ? `${vnDate(task.startDate)} → ${vnDate(task.endDate)}` : "Chờ kế hoạch"}</small>}
                  </dd>
                </div>
                <div>
                  <dt>{ext || halted ? "Trạng thái" : "Tiến độ"}</dt>
                  <dd>{ext || halted ? TASK_STATUS[task.status] || "Chưa bắt đầu" : pct(p.percent)}</dd>
                </div>
              </dl>
              <span className="tk-bar-mini" aria-hidden />
              <div className="tk-row-actions">
                {actions.length === 0 && <small className="cr-muted">Chỉ xem</small>}
                {actions.map((a) => (
                  <button key={a} type="button" className={`${TASK_ACTIONS[a].primary ? "is-primary" : ""}${TASK_ACTIONS[a].danger ? " is-danger" : ""}`} onClick={() => act(task, a)}>
                    {TASK_ACTIONS[a].label}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {editing && (
        <TaskDialog
          project={project}
          tasks={tasks}
          task={editing.task}
          kind={editing.kind}
          onClose={() => setEditing(undefined)}
          onSaved={(message) => {
            setEditing(undefined);
            setNotice(message);
            void load();
          }}
        />
      )}
      {delivery && <DeliveryConfigDialog project={project} onClose={() => setDelivery(false)} onSaved={(m) => (setDelivery(false), setNotice(m))} />}
    </section>
  );
}

function TaskDialog({
  project,
  tasks,
  task,
  kind,
  onClose,
  onSaved,
}: {
  project: Project;
  tasks: WbsTask[];
  task?: WbsTask;
  kind: Flow;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [f, setF] = useState<TaskForm>(() => ({ ...taskForm(task), kind: task ? taskForm(task).kind : kind }));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key: keyof TaskForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [key]: ["productivityHours", "weight", "workVolume"].includes(key) ? Number(e.target.value) : e.target.value });
  const people = assignees(project);
  const headcount = minimumStaff(f);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const problem = taskFormError(f, { project, tasks, editingId: task?.id, editingAssignee: task?.assignee });
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    try {
      await api.saveTask(project.id, taskPayload(f), task?.id);
      onSaved(task ? "Đã cập nhật công việc." : "Đã thêm công việc mới.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được công việc");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form" onSubmit={save}>
        <header>
          <div>
            <small>{project.name}</small>
            <h2>{task ? "Sửa công việc" : f.kind === "external" ? "Thêm việc ngoài" : "Thêm công việc"}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        {!task && (
          <div className="cr-chips" role="radiogroup" aria-label="Loại công việc">
            <button type="button" className={f.kind === "normal" ? "is-on" : ""} onClick={() => setF({ ...f, kind: "normal", workType: f.workType || f.externalName })}>
              Công việc dự án (WBS)
            </button>
            <button type="button" className={f.kind === "external" ? "is-on" : ""} onClick={() => setF({ ...f, kind: "external", externalName: f.externalName || f.workType })}>
              Việc ngoài (setup, họp, giao nhận…)
            </button>
          </div>
        )}
        {f.kind === "external" ? (
          <div className="st-grid">
            <label className="cr-field st-wide">
              <span>Tên việc ngoài</span>
              <input value={f.externalName} onChange={set("externalName")} placeholder="VD: Họp khởi động với CĐT" required />
            </label>
            <label className="cr-field">
              <span>Bắt đầu</span>
              <input type="date" value={f.startDate} onChange={set("startDate")} required />
            </label>
            <label className="cr-field">
              <span>Kết thúc</span>
              <input type="date" value={f.endDate} min={f.startDate} onChange={set("endDate")} required />
            </label>
            <label className="cr-field">
              <span>Tỉ trọng (%)</span>
              <input type="number" min="0" max="100" step="0.01" value={f.weight} onChange={set("weight")} />
            </label>
          </div>
        ) : (
          <div className="st-grid">
            <label className="cr-field st-wide-2">
              <span>Tên công việc (loại)</span>
              <input value={f.workType} onChange={set("workType")} placeholder="VD: Scan" required />
            </label>
            <label className="cr-field">
              <span>Người phụ trách</span>
              <select value={f.assignee} onChange={set("assignee")} required>
                <option value="">Chọn PM/Leader của dự án</option>
                {people.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
                {f.assignee && !people.some((p) => p.value === f.assignee) && <option value={f.assignee}>Đang lock - {f.assignee}</option>}
              </select>
            </label>
            <label className="cr-field st-wide">
              <span>Nội dung</span>
              <input value={f.workContent} onChange={set("workContent")} placeholder="VD: Scan A4 tài liệu phông lưu trữ (để trống = theo tên)" />
            </label>
            <label className="cr-field">
              <span>Khối lượng kế hoạch</span>
              <input type="number" min="0" step="any" value={f.workVolume} onChange={set("workVolume")} />
            </label>
            <label className="cr-field">
              <span>Đơn vị</span>
              <input value={f.volumeUnit} onChange={set("volumeUnit")} placeholder="Trang, Hộp…" />
            </label>
            <label className="cr-field">
              <span>Năng suất định mức/ngày</span>
              <input type="number" min="0" step="any" value={f.productivityHours} onChange={set("productivityHours")} />
            </label>
            <label className="cr-field">
              <span>Tỉ trọng (%)</span>
              <input type="number" min="0" max="100" step="0.01" value={f.weight} onChange={set("weight")} />
            </label>
            <div className="cr-field st-wide-2">
              <span>Ngày kế hoạch</span>
              <small className="cr-muted">
                {f.startDate && f.endDate
                  ? `${vnDate(f.startDate)} → ${vnDate(f.endDate)} — theo dòng kế hoạch đang gắn; muốn đổi thì sửa kế hoạch rồi duyệt lại.`
                  : "Chưa có ngày — công việc tự ăn ngày của dòng kế hoạch gắn nó sau khi kế hoạch được duyệt."}
                {headcount > 0 && ` Nhân sự tối thiểu: ${headcount} người.`}
              </small>
            </div>
          </div>
        )}
        <label className="cr-field">
          <span>Ghi chú</span>
          <textarea rows={2} value={f.note} onChange={set("note")} />
        </label>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn" disabled={busy}>
            {busy ? "Đang lưu…" : "Lưu công việc"}
          </button>
        </footer>
      </form>
    </div>
  );
}

// Hệ số quy đổi đầu ra giao hàng của từng WBS (sửa hàng loạt như QLDA).
function DeliveryConfigDialog({ project, onClose, onSaved }: { project: Project; onClose: () => void; onSaved: (message: string) => void }) {
  const [rows, setRows] = useState<{ taskId: string; taskName: string; volumeUnit: string; deliveryOutputFactor: number }[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    api
      .deliveryOutputConfig(project.id)
      .then((d) => setRows(d.rows || []))
      .catch((e) => setError(e instanceof Error ? e.message : "Không tải được cấu hình"));
  }, [project.id]);
  async function save() {
    try {
      const r = await api.saveDeliveryOutputConfig(
        project.id,
        (rows || []).map((x) => ({ taskId: x.taskId, deliveryOutputFactor: Number(x.deliveryOutputFactor || 0) })),
      );
      onSaved(r.applied?.length ? `Đã cập nhật hệ số cho ${r.applied.length} đầu việc.` : "Không có hệ số nào thay đổi.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không lưu được");
    }
  }
  return (
    <div className="modal-backdrop" role="presentation">
      <div className="cr-dialog" role="dialog" aria-label="Hệ số sản lượng bàn giao">
        <header>
          <div>
            <small>{project.name}</small>
            <h2>Hệ số quy đổi sản lượng bàn giao</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <p className="cr-muted">Đơn vị bàn giao của dự án: {project.deliveryOutputUnit || "chưa đặt (Cấu hình dự án)"}. Hệ số = 1 đơn vị đầu việc quy ra bao nhiêu đơn vị bàn giao.</p>
        {!rows && !error && <p className="cr-muted">Đang tải…</p>}
        {rows && (
          <div className="cr-table-wrap">
            <table className="cr-table">
              <thead>
                <tr>
                  <th>Đầu việc</th>
                  <th>Đơn vị</th>
                  <th>Hệ số</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={3}>Dự án chưa có đầu việc WBS nào để cấu hình.</td>
                  </tr>
                )}
                {rows.map((r, i) => (
                  <tr key={r.taskId}>
                    <td>{r.taskName}</td>
                    <td>{r.volumeUnit || "—"}</td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        step="0.0001"
                        value={r.deliveryOutputFactor}
                        onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, deliveryOutputFactor: Number(e.target.value) } : x)))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Đóng
          </button>
          <button type="button" className="cr-btn" disabled={!rows?.length} onClick={() => void save()}>
            Lưu hệ số
          </button>
        </footer>
      </div>
    </div>
  );
}
