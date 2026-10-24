import { useEffect, useMemo, useState } from "react";
import { api, type Project, type StaffMember } from "../api";
import "../cost/cost.css";
import "./attendance-import.css";
import type { AttendanceRow } from "./attendance";
import { AttendanceImport as AI, type ImportPayload, type TaskLike } from "./attendance-import";

// Sửa chấm công một người trong một ngày (như "Chi tiết chấm công ngày" của QLDA):
// dòng có sẵn → PUT, dòng mới → POST, dòng bị bỏ → xóa kèm lý do.
type Line = { id: string; workHours: number; attendanceType: string; workTaskId: string; workName: string; quantity: number };

export function AttendancePersonEditor({
  project,
  date,
  person,
  others,
  onClose,
  onSaved,
}: {
  project: Project;
  date: string;
  // Người đang sửa (bỏ trống = thêm công cho người chưa có dòng trong ngày).
  person?: { code: string; name: string; rows: AttendanceRow[] };
  // Dòng của những người khác trong ngày (để kiểm tra trùng/quá giờ đúng như QLDA).
  others: AttendanceRow[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [tasks, setTasks] = useState<TaskLike[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [who, setWho] = useState(person?.code || "");
  const [lines, setLines] = useState<Line[]>(
    () =>
      person?.rows.map((r) => ({ id: r.id, workHours: r.workHours, attendanceType: r.attendanceType, workTaskId: r.workTaskId, workName: r.workName, quantity: r.quantity })) || [
        { id: "", workHours: 8, attendanceType: "CC", workTaskId: "", workName: "", quantity: 0 },
      ],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.projectTasks(project.id).then((t) => setTasks(t as unknown as TaskLike[])).catch(() => setTasks([]));
    api.projectStaff(project.id).then(setStaff).catch(() => setStaff([]));
  }, [project.id]);

  const member = staff.find((s) => s.employeeCode === who);
  const fullName = member?.fullName || person?.name || "";
  const payloads: ImportPayload[] = lines.map((l, i) => ({
    employeeCode: who,
    fullName,
    workDate: date,
    taskSlot: i + 1,
    workHours: Number(l.workHours || 0),
    attendanceType: l.attendanceType,
    workTaskId: l.workTaskId,
    workName: l.workName,
    quantity: Number(l.quantity || 0),
  }));
  const warnings = useMemo(() => {
    if (!tasks.length || !who) return [] as string[];
    const ctx = { staff, tasks, leader: project.leader || "", checkinRows: [], checkinAllRows: [], checkinMeta: null };
    const checked = AI.validateRows(ctx, payloads, others as unknown as ImportPayload[]);
    return checked.flatMap((p, i) => (p.previewErrors || []).map((e) => `Dòng ${i + 1}: ${e}`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, staff, who, lines, others]);

  const update = (i: number, patch: Partial<Line>) => setLines((list) => list.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function save() {
    setError("");
    if (!who) return setError("Chọn nhân sự.");
    if (!lines.length) return setError("Cần ít nhất một dòng công việc.");
    const bad = lines.findIndex((l) => !l.workName || !(Number(l.workHours) > 0));
    if (bad >= 0) return setError(`Dòng ${bad + 1} thiếu công việc hoặc giờ làm.`);
    setBusy(true);
    try {
      const kept = new Set<string>();
      for (const [i, payload] of payloads.entries()) {
        const id = lines[i].id;
        const body = { ...payload, checkResult: "OK", isValid: true, note: "Sửa từ chi tiết chấm công ngày (Workspace)" };
        if (id) {
          kept.add(id);
          await api.updateAttendance(project.id, id, body);
        } else await api.createAttendance(project.id, body);
      }
      for (const row of person?.rows || []) if (!kept.has(row.id)) await api.deleteAttendance(project.id, row.id, "Cập nhật lại chi tiết chấm công nhân sự");
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <div className="ai-dialog" role="dialog" aria-label="Sửa chấm công nhân sự">
        <header>
          <div>
            <small>{date.split("-").reverse().join("/")}</small>
            <h2>{person ? `Sửa công · ${person.name}` : "Thêm công cho nhân sự"}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        {!person && (
          <label className="cr-field">
            <span>Nhân sự</span>
            <select value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Chọn nhân sự trong dự án…</option>
              {staff
                // Nhân sự công ty (mã NV…) không chấm công ngày theo bảng Leader.
                .filter((s) => s.isActive !== false && AI.filterDaily({ staff, tasks, leader: "", checkinRows: [], checkinAllRows: [], checkinMeta: null }, [s]).length > 0)
                .map((s) => (
                  <option key={s.employeeCode} value={s.employeeCode}>
                    {s.fullName} ({s.employeeCode})
                  </option>
                ))}
            </select>
          </label>
        )}
        <div className="ai-groups">
          {lines.map((line, i) => (
            <div key={i} className="ai-row ai-edit-row">
              <label>
                <span>Giờ</span>
                <input type="number" min="0" step="0.25" inputMode="decimal" value={line.workHours} onChange={(e) => update(i, { workHours: Number(e.target.value) })} />
              </label>
              <label>
                <span>Loại</span>
                <select value={line.attendanceType} onChange={(e) => update(i, { attendanceType: e.target.value })}>
                  {AI.ATTENDANCE_TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label className="ai-task">
                <span>Công việc</span>
                <select
                  value={line.workTaskId}
                  onChange={(e) => {
                    const t = tasks.find((x) => x.id === e.target.value);
                    update(i, { workTaskId: e.target.value, workName: t ? `${t.workType} - ${t.workContent}` : "" });
                  }}
                >
                  <option value="">{line.workName && !line.workTaskId ? `${AI.workTitle(line.workName)} (chưa khớp WBS)` : "Chọn công việc…"}</option>
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.taskKind === "external" ? t.workContent : `${t.workType} - ${t.workContent}`}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Khối lượng</span>
                <input type="number" min="0" step="any" inputMode="decimal" value={line.quantity} onChange={(e) => update(i, { quantity: Number(e.target.value) })} />
              </label>
              {lines.length > 1 && (
                <button type="button" className="cr-remove" onClick={() => setLines((list) => list.filter((_, j) => j !== i))}>
                  Bỏ dòng {i + 1}
                </button>
              )}
            </div>
          ))}
        </div>
        <button
          type="button"
          className="cr-btn small ghost"
          onClick={() => setLines((list) => [...list, { id: "", workHours: 8, attendanceType: "CC", workTaskId: "", workName: "", quantity: 0 }])}
        >
          ＋ Thêm dòng công việc
        </button>
        {warnings.length > 0 && (
          <ul className="ai-warnings">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button type="button" className="cr-btn" disabled={busy} onClick={() => void save()}>
            {busy ? "Đang lưu…" : "Lưu chấm công"}
          </button>
        </footer>
      </div>
    </div>
  );
}
