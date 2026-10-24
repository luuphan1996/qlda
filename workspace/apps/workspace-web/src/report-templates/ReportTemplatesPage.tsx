import React, { useCallback, useEffect, useState } from "react";
import { confirmAction } from "../ui/dialogs";
import { api, type Bootstrap, type Project } from "../api";
import type { WbsTask } from "../projects/tasks";
import "../cost/cost.css";
import "../field/field.css";
import "../assets/assets.css";
import {
  FIELD_TYPE,
  WEEKDAYS,
  WORK_TYPES,
  editableFields,
  existingSchedule,
  isPrivileged,
  newField,
  reportTypeLabel,
  scheduleError,
  scheduleForm,
  scheduleSummary,
  sourceOfKind,
  splitPatterns,
  templatePayload,
  templateStats,
  type FieldSource,
  type FieldType,
  type ProductionLine,
  type ReportField,
  type ReportSchedule,
  type ReportTemplate,
  type ScheduleForm,
} from "./model";
import "./report-templates.css";

const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const projectLabel = (p?: Pick<Project, "name" | "projectCode"> | null) => (p ? (p.projectCode ? `${p.projectCode} - ${p.name}` : p.name) : "");

// Biểu mẫu báo cáo — thay màn #/report-templates của QLDA: biểu mẫu đầu mục Leader điền khi
// nộp báo cáo ngày/tuần, và lịch để hệ thống tự tạo & giao báo cáo cho từng dự án.
export function ReportTemplatesPage({ boot }: { boot: Bootstrap }) {
  const role = boot.actor.role;
  const [templates, setTemplates] = useState<ReportTemplate[]>();
  const [schedules, setSchedules] = useState<ReportSchedule[]>();
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editTpl, setEditTpl] = useState<ReportTemplate | null | undefined>(undefined);
  const [editSch, setEditSch] = useState<ReportSchedule | null | undefined>(undefined);

  const load = useCallback(() => {
    api
      .reportTemplates()
      .then(setTemplates)
      .catch((e) => setError(errText(e, "Không tải được biểu mẫu")));
    api
      .reportSchedules()
      .then(setSchedules)
      .catch((e) => setError(errText(e, "Không tải được lịch báo cáo")));
  }, []);
  useEffect(() => {
    load();
    api
      .projectList()
      .then(setProjects)
      .catch(() => setProjects([]));
  }, [load]);

  const done = (message: string) => {
    setEditTpl(undefined);
    setEditSch(undefined);
    setError("");
    setNotice(message);
    load();
  };
  async function remove(fn: () => Promise<unknown>, question: string, message: string) {
    if (!(await confirmAction(question, { ok: "Xoá", danger: true }))) return;
    setError("");
    setNotice("");
    try {
      await fn();
      done(message);
    } catch (e) {
      setError(errText(e, "Không xoá được"));
    }
  }
  const projectName = (id: string | null) => projectLabel(projects.find((p) => p.id === id)) || "Dự án";
  // Lịch: Admin/BLĐ chọn mọi dự án; PM/Leader chỉ dự án mình là PM (server kiểm lại).
  const scheduleProjects = isPrivileged(role) ? projects : projects.filter((p) => p.access?.role === "manager");

  return (
    <section className="fd-page eq-page rt-page">
      {error && <output className="cr-error">{error}</output>}
      {notice && <output key={notice} className="pj-staff-notice">{notice}</output>}

      <section className="rt-block">
        <header className="as-head">
          <div>
            <small>Vận hành báo cáo</small>
            <h3>Biểu mẫu báo cáo ngày/tuần</h3>
            <p>Cấu hình bộ đầu mục Leader điền khi nộp báo cáo. Số liệu "luỹ kế" tự cộng dồn từ ngày trước.</p>
          </div>
          <button type="button" className="cr-btn" onClick={() => setEditTpl(null)}>
            ＋ Biểu mẫu
          </button>
        </header>
        <ul className="eq-list">
          {templates?.map((tpl) => {
            const stats = templateStats(tpl);
            return (
              <li key={tpl.id} className={tpl.active ? "" : "rt-off"}>
                <span className="eq-main">
                  <b>
                    {tpl.name}
                    {!tpl.active && <i className="rt-badge muted">Tạm tắt</i>}
                  </b>
                  <span className="rt-badges">
                    <i className="rt-badge">{reportTypeLabel(tpl.work_type)}</i>
                    <i className={`rt-badge${tpl.project_id ? "" : " accent"}`}>{tpl.project_id ? projectName(tpl.project_id) : "Mặc định (toàn hệ thống)"}</i>
                  </span>
                  <small>
                    {stats.total} đầu mục · {stats.numbers} số liệu · {stats.cumulative} luỹ kế
                  </small>
                </span>
                <span className="eq-side">
                  <span className="eq-row-actions">
                    <button type="button" onClick={() => setEditTpl(tpl)}>
                      Sửa
                    </button>
                    <button type="button" className="danger" onClick={() => void remove(() => api.deleteReportTemplate(tpl.id), `Xoá biểu mẫu "${tpl.name}"?`, `Đã xoá biểu mẫu "${tpl.name}".`)}>
                      Xoá
                    </button>
                  </span>
                </span>
              </li>
            );
          })}
          {!templates && <li className="fd-empty">Đang tải…</li>}
          {templates?.length === 0 && <li className="fd-empty">Chưa có biểu mẫu. Tạo biểu mẫu để Leader điền báo cáo theo đầu mục.</li>}
        </ul>
      </section>

      <section className="rt-block">
        <header className="as-head">
          <div>
            <small>Tự động hoá</small>
            <h3>Lịch tạo & giao báo cáo</h3>
            <p>Bật lịch cho từng dự án để hệ thống tự tạo & giao báo cáo đúng giờ. Dự án chưa có lịch sẽ KHÔNG tự tạo báo cáo.</p>
          </div>
          <button type="button" className="cr-btn" onClick={() => setEditSch(null)}>
            ＋ Lịch
          </button>
        </header>
        <ul className="eq-list">
          {schedules?.map((s) => {
            const name = s.projectName || projectName(s.projectId);
            return (
              <li key={s.id} className={s.active ? "" : "rt-off"}>
                <span className="eq-main">
                  <b>
                    {name}
                    <i className={`rt-badge ${s.active ? "accent" : "muted"}`}>{s.active ? "Đang bật" : "Tắt"}</i>
                  </b>
                  <span className="rt-badges">
                    <i className="rt-badge">{reportTypeLabel(s.workType)}</i>
                  </span>
                  <small>{scheduleSummary(s)}</small>
                </span>
                <span className="eq-side">
                  <span className="eq-row-actions">
                    <button type="button" onClick={() => setEditSch(s)}>
                      Sửa
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => void remove(() => api.deleteReportSchedule(s.id), `Xoá lịch báo cáo của "${name}"? Hệ thống sẽ ngừng tự tạo báo cáo cho dự án này.`, `Đã xoá lịch báo cáo của "${name}".`)}
                    >
                      Xoá
                    </button>
                  </span>
                </span>
              </li>
            );
          })}
          {!schedules && <li className="fd-empty">Đang tải…</li>}
          {schedules?.length === 0 && <li className="fd-empty">Chưa có lịch nào. Thêm lịch để hệ thống tự tạo & giao báo cáo cho dự án.</li>}
        </ul>
      </section>

      {editTpl !== undefined && <TemplateDialog template={editTpl} projects={projects} onClose={() => setEditTpl(undefined)} onSaved={done} />}
      {editSch !== undefined && <ScheduleDialog schedule={editSch} schedules={schedules || []} projects={scheduleProjects} onClose={() => setEditSch(undefined)} onSaved={done} />}
    </section>
  );
}

function TemplateDialog({ template, projects, onClose, onSaved }: { template: ReportTemplate | null; projects: Project[]; onClose: () => void; onSaved: (m: string) => void }) {
  const [name, setName] = useState(template?.name || "");
  const [workType, setWorkType] = useState(template?.work_type || "daily_report");
  const [projectId, setProjectId] = useState(template?.project_id || "");
  const [active, setActive] = useState(template ? template.active !== false : true);
  const [fields, setFields] = useState<ReportField[]>(() => editableFields(template?.fields));
  const [tasks, setTasks] = useState<WbsTask[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const wasDefault = Boolean(template) && !template?.project_id;

  useEffect(() => {
    if (!projectId) return setTasks([]);
    let live = true;
    api
      .wbsTasks(projectId)
      .then((list) => live && setTasks(Array.isArray(list) ? list : []))
      .catch(() => live && setTasks([]));
    return () => {
      live = false;
    };
  }, [projectId]);

  const patch = (idx: number, change: Partial<ReportField>) => setFields((list) => list.map((f, i) => (i === idx ? { ...f, ...change } : f)));
  const move = (idx: number, dir: -1 | 1) =>
    setFields((list) => {
      const to = idx + dir;
      if (to < 0 || to >= list.length) return list;
      const next = [...list];
      [next[idx], next[to]] = [next[to], next[idx]];
      return next;
    });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const result = templatePayload({ name, workType, projectId, active, fields });
    if (result.error || !result.payload) return setError(result.error || "");
    let id = template?.id;
    // Như QLDA: mẫu mặc định gán sang một dự án thì lưu thành bản sao, giữ nguyên mẫu chung.
    if (wasDefault && result.payload.projectId) {
      if (
        !(await confirmAction("Đây là MẪU MẶC ĐỊNH dùng chung cho mọi dự án. Bạn đang gán nó cho một dự án cụ thể — nếu chuyển hẳn, các dự án khác sẽ MẤT mẫu chung. Lưu thành bản sao cho dự án và GIỮ NGUYÊN mẫu mặc định?", {
          title: "Lưu thành bản sao?",
          ok: "Lưu thành bản sao",
          danger: false,
        }))
      )
        return;
      id = undefined;
    }
    setBusy(true);
    setError("");
    try {
      await api.saveReportTemplate(result.payload, id);
      onSaved(id ? `Đã cập nhật biểu mẫu "${result.payload.name}".` : `Đã tạo biểu mẫu "${result.payload.name}".`);
    } catch (reason) {
      setError(errText(reason, "Không lưu được biểu mẫu"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form rt-dialog" onSubmit={save} autoComplete="off">
        <header>
          <div>
            <small>Biểu mẫu báo cáo</small>
            <h2>{template ? "Sửa biểu mẫu" : "Tạo biểu mẫu"}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="rt-meta">
          <label className="cr-field">
            <span>Tên biểu mẫu</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required autoFocus />
          </label>
          <label className="cr-field">
            <span>Loại báo cáo</span>
            <select value={workType} onChange={(e) => setWorkType(e.target.value)}>
              {WORK_TYPES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="cr-field">
            <span>Phạm vi áp dụng</span>
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">Mặc định (toàn hệ thống)</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {projectLabel(p)}
                </option>
              ))}
            </select>
          </label>
          <label className="rt-check">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Đang áp dụng
          </label>
        </div>
        <div className="rt-fields-head">
          <b>Đầu mục biểu mẫu</b>
          <span>
            {(
              [
                ["section", "+ Nhóm"],
                ["number", "+ Số liệu"],
                ["progress", "+ Tiến độ (%)"],
                ["issue-list", "+ Khó khăn/Đề xuất"],
                ["text", "+ Ghi chú"],
              ] as [FieldType, string][]
            ).map(([type, label]) => (
              <button key={type} type="button" className="cr-btn small ghost" onClick={() => setFields((list) => [...list, newField(type)])}>
                {label}
              </button>
            ))}
          </span>
        </div>
        <ol className="rt-fields">
          {fields.map((f, idx) => (
            <FieldEditor
              key={f.uid || idx}
              field={f}
              index={idx}
              count={fields.length}
              tasks={tasks}
              hasProject={Boolean(projectId)}
              onChange={(change) => patch(idx, change)}
              onMove={(dir) => move(idx, dir)}
              onRemove={() => setFields((list) => list.filter((_, i) => i !== idx))}
            />
          ))}
          {!fields.length && <li className="fd-empty">Chưa có đầu mục. Thêm "Nhóm", "Số liệu", "Tiến độ", "Khó khăn/Đề xuất" hoặc "Ghi chú".</li>}
        </ol>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn" disabled={busy}>
            {busy ? "Đang lưu…" : "Lưu biểu mẫu"}
          </button>
        </footer>
      </form>
    </div>
  );
}

function FieldEditor({
  field: f,
  index,
  count,
  tasks,
  hasProject,
  onChange,
  onMove,
  onRemove,
}: {
  field: ReportField;
  index: number;
  count: number;
  tasks: WbsTask[];
  hasProject: boolean;
  onChange: (change: Partial<ReportField>) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const metric = f.type === "number" || f.type === "progress";
  const source = (f.source || { kind: "manual" }) as FieldSource;
  const setSource = (next: FieldSource) => onChange({ source: next });
  const n = index + 1;
  return (
    <li className={`rt-field is-${f.type}`}>
      <div className="rt-field-row">
        <i className={`rt-type is-${f.type}`}>{FIELD_TYPE[f.type]}</i>
        <input aria-label={`Nhãn đầu mục ${n}`} placeholder={f.type === "section" ? "Tên nhóm (VD: Tiến độ)" : "Nhãn hiển thị"} value={f.label} onChange={(e) => onChange({ label: e.target.value })} />
        {f.type !== "section" && <input aria-label={`Mã đầu mục ${n}`} className="rt-key" placeholder="mã (tự tạo)" value={f.key} onChange={(e) => onChange({ key: e.target.value })} />}
        {metric && <input aria-label={`Đơn vị đầu mục ${n}`} className="rt-unit" placeholder="đơn vị" value={f.unit || ""} onChange={(e) => onChange({ unit: e.target.value })} />}
        {f.type === "number" && (
          <label className="rt-check">
            <input type="checkbox" checked={Boolean(f.cumulative)} onChange={(e) => onChange({ cumulative: e.target.checked })} /> Luỹ kế
          </label>
        )}
        <span className="rt-move">
          <button type="button" title="Lên" aria-label={`Đưa đầu mục ${n} lên`} disabled={index === 0} onClick={() => onMove(-1)}>
            ↑
          </button>
          <button type="button" title="Xuống" aria-label={`Đưa đầu mục ${n} xuống`} disabled={index === count - 1} onClick={() => onMove(1)}>
            ↓
          </button>
          <button type="button" className="danger" title="Xoá" aria-label={`Xoá đầu mục ${n}`} onClick={onRemove}>
            ✕
          </button>
        </span>
      </div>
      {f.type === "progress" && source.kind === "production" && (
        <div className="rt-source">
          <small>Nguồn: Sản lượng (dòng công việc)</small>
          <Lines lines={source.lines} tasks={tasks} hasProject={hasProject} onChange={(lines) => setSource({ ...source, lines })} />
          <label className="rt-check">
            <input type="checkbox" checked={source.planFromTaskVolume !== false} onChange={(e) => setSource({ ...source, planFromTaskVolume: e.target.checked })} /> Lấy kế hoạch từ khối lượng dòng công việc
          </label>
          {source.planFromTaskVolume === false && (
            <label className="cr-field">
              <span>Kế hoạch (nhập tay)</span>
              <input type="number" min={0} step="any" value={source.planOverride ?? ""} onChange={(e) => setSource({ ...source, planOverride: e.target.value === "" ? undefined : Number(e.target.value) })} />
            </label>
          )}
        </div>
      )}
      {f.type === "number" && (
        <div className="rt-source">
          <label className="cr-field">
            <span>Nguồn</span>
            <select aria-label={`Nguồn đầu mục ${n}`} value={source.kind} onChange={(e) => setSource(sourceOfKind(e.target.value))}>
              <option value="manual">Nhập tay</option>
              <option value="attendance">Chấm công</option>
              <option value="equipment">Thiết bị</option>
              <option value="production" disabled={!hasProject}>
                Sản lượng{hasProject ? "" : " (cần chọn dự án)"}
              </option>
            </select>
          </label>
          {source.kind === "attendance" && (
            <>
              <label className="cr-field">
                <span>Loại</span>
                <select value={source.mode} onChange={(e) => setSource({ ...source, mode: e.target.value as "fulltime" })}>
                  <option value="fulltime">Fulltime (&gt; ngưỡng)</option>
                  <option value="parttime">Part time (≤ ngưỡng)</option>
                  <option value="present">Đi làm (có công)</option>
                </select>
              </label>
              <label className="cr-field">
                <span>Ngưỡng giờ</span>
                <input type="number" min={0} step="any" value={source.thresholdHours} onChange={(e) => setSource({ ...source, thresholdHours: Number(e.target.value) || 6 })} />
              </label>
            </>
          )}
          {source.kind === "equipment" && (
            <>
              <label className="cr-field">
                <span>Mẫu device_type (tài sản)</span>
                <input placeholder="VD: A4%, A3%" defaultValue={source.assetDeviceTypeLike.join(", ")} onBlur={(e) => setSource({ ...source, assetDeviceTypeLike: splitPatterns(e.target.value) })} />
              </label>
              <label className="cr-field">
                <span>Mẫu thiết bị thuê/mượn</span>
                <input placeholder="tuỳ chọn" defaultValue={source.externalTypeLike.join(", ")} onBlur={(e) => setSource({ ...source, externalTypeLike: splitPatterns(e.target.value) })} />
              </label>
            </>
          )}
          {source.kind === "production" && <Lines lines={source.lines} tasks={tasks} hasProject={hasProject} onChange={(lines) => setSource({ ...source, lines })} />}
        </div>
      )}
    </li>
  );
}

function Lines({ lines, tasks, hasProject, onChange }: { lines: ProductionLine[]; tasks: WbsTask[]; hasProject: boolean; onChange: (lines: ProductionLine[]) => void }) {
  const rows = lines.length ? lines : [{ taskId: "", multiplier: 1 }];
  const set = (i: number, change: Partial<ProductionLine>) => onChange(rows.map((l, j) => (j === i ? { ...l, ...change } : l)));
  return (
    <div className="rt-lines">
      {!hasProject && <small className="cr-muted">Chọn một dự án cụ thể để lấy danh sách dòng công việc.</small>}
      {rows.map((line, i) => (
        <div key={i} className="rt-line">
          <select aria-label="Dòng công việc" value={line.taskId} onChange={(e) => set(i, { taskId: e.target.value })}>
            <option value="">-- Chọn dòng công việc --</option>
            {line.taskId && !tasks.some((t) => String(t.id) === line.taskId) && <option value={line.taskId}>(dòng không còn trong WBS)</option>}
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {`${t.workType ? `${t.workType} · ` : ""}${t.workContent || "(không tên)"}${t.workVolume ? ` — KH ${Number(t.workVolume).toLocaleString("vi-VN")} ${t.volumeUnit || ""}` : ""}`}
              </option>
            ))}
          </select>
          <label title="Hệ số nhân (VD A3 = 2)">
            ×
            <input aria-label="Hệ số nhân" type="number" min={0} step="any" value={line.multiplier} onChange={(e) => set(i, { multiplier: Number(e.target.value) })} />
          </label>
          <button type="button" className="danger" aria-label="Xoá dòng" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            ✕
          </button>
        </div>
      ))}
      <button type="button" className="cr-btn small ghost" onClick={() => onChange([...rows, { taskId: "", multiplier: 1 }])}>
        + Thêm dòng công việc
      </button>
    </div>
  );
}

function ScheduleDialog({ schedule, schedules, projects, onClose, onSaved }: { schedule: ReportSchedule | null; schedules: ReportSchedule[]; projects: Project[]; onClose: () => void; onSaved: (m: string) => void }) {
  const [form, setForm] = useState<ScheduleForm>(() => scheduleForm(schedule));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ScheduleForm>(key: K, value: ScheduleForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const options = projects.map((p) => ({ id: p.id, name: projectLabel(p) }));
  if (schedule && !options.some((p) => p.id === schedule.projectId)) options.unshift({ id: schedule.projectId, name: schedule.projectName || schedule.projectId });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const problem = scheduleError(form);
    if (problem) return setError(problem);
    // Khác QLDA: mỗi dự án chỉ có một lịch mỗi loại; server ghi đè lịch cũ không báo, nên hỏi trước.
    const clash = existingSchedule(schedules, form.projectId, form.workType, schedule?.id);
    if (clash && !(await confirmAction(`Dự án này đã có lịch ${reportTypeLabel(form.workType).toLowerCase()} (${scheduleSummary(clash)}). Lưu sẽ ghi đè lịch đó. Tiếp tục?`, { title: "Ghi đè lịch hiện có?", ok: "Ghi đè", danger: true }))) return;
    setBusy(true);
    setError("");
    try {
      await api.saveReportSchedule(form, schedule?.id);
      onSaved(schedule ? "Đã cập nhật lịch." : "Đã thêm lịch.");
    } catch (reason) {
      setError(errText(reason, "Không lưu được lịch"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form" onSubmit={save} autoComplete="off">
        <header>
          <div>
            <small>Lịch tạo & giao báo cáo</small>
            <h2>{schedule ? "Sửa lịch báo cáo" : "Thêm lịch báo cáo"}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="rt-meta">
          <label className="cr-field">
            <span>Dự án</span>
            <select value={form.projectId} onChange={(e) => set("projectId", e.target.value)} disabled={Boolean(schedule)} required>
              <option value="">-- Chọn dự án --</option>
              {options.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="cr-field">
            <span>Loại báo cáo</span>
            <select value={form.workType} onChange={(e) => set("workType", e.target.value)}>
              {WORK_TYPES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="cr-field">
            <span>Giờ tạo & nhắc</span>
            <input type="time" value={form.generationTime} onChange={(e) => set("generationTime", e.target.value)} />
          </label>
          <label className="cr-field">
            <span>Giờ hạn nộp</span>
            <input type="time" value={form.dueTime} onChange={(e) => set("dueTime", e.target.value)} />
          </label>
          <label className="cr-field">
            <span>Hạn nộp vào</span>
            <select value={String(form.dueOffsetDays)} onChange={(e) => set("dueOffsetDays", Number(e.target.value))}>
              <option value="0">Trong ngày</option>
              <option value="1">Sáng hôm sau</option>
            </select>
          </label>
        </div>
        <fieldset className="rt-days">
          <legend>Ngày trong tuần áp dụng</legend>
          {WEEKDAYS.map(([d, label]) => (
            <label key={d} className={form.weekDays.includes(d) ? "is-on" : ""}>
              <input
                type="checkbox"
                checked={form.weekDays.includes(d)}
                onChange={(e) => set("weekDays", e.target.checked ? [...form.weekDays, d].sort((a, b) => a - b) : form.weekDays.filter((x) => x !== d))}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <div className="rt-flags">
          <label className="rt-check">
            <input type="checkbox" checked={form.active} onChange={(e) => set("active", e.target.checked)} /> Đang bật
          </label>
          <label className="rt-check">
            <input type="checkbox" checked={form.evidenceRequired} onChange={(e) => set("evidenceRequired", e.target.checked)} /> Bắt buộc file minh chứng
          </label>
        </div>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn" disabled={busy}>
            {busy ? "Đang lưu…" : "Lưu lịch"}
          </button>
        </footer>
      </form>
    </div>
  );
}
