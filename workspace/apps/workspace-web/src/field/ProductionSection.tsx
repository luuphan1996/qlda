import { useCallback, useEffect, useMemo, useState } from "react";
import { askText } from "../ui/dialogs";
import { api, type Bootstrap, type Project } from "../api";
import { localDate } from "../today/shared";
import { attendanceByTask, buildProductionSave, dailyRows, taskLabel, type ProductionEntry, type ProductionTask } from "./production";
import "./field.css";

const fmt = (n: number) => Number(n || 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 });

// Sản lượng ngày theo "lũy kế đúng" — cùng thuật toán và cùng API với tab Sản lượng của QLDA.
export function ProductionSection({ project, boot }: { project: Project; boot: Bootstrap }) {
  const [date, setDate] = useState(localDate());
  const [tasks, setTasks] = useState<ProductionTask[]>();
  const [entries, setEntries] = useState<ProductionEntry[]>([]);
  const [fromAttendance, setFromAttendance] = useState<Map<string, number>>();
  const [targets, setTargets] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const canWrite = project.access?.manage || project.access?.attendance;
  const canConfirm = project.access?.manage;

  const load = useCallback(async () => {
    setError("");
    try {
      const [taskList, entryList] = await Promise.all([api.projectTasks(project.id), api.production(project.id)]);
      setTasks(taskList);
      setEntries(entryList);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được sản lượng");
    }
  }, [project.id]);
  useEffect(() => void load(), [load]);

  // Đổi ngày: bỏ số đang gõ và số lấy từ chấm công của ngày cũ.
  useEffect(() => {
    setTargets({});
    setFromAttendance(undefined);
    setNotice("");
  }, [date]);

  const rows = useMemo(() => dailyRows(tasks || [], entries, date, fromAttendance), [tasks, entries, date, fromAttendance]);
  const dayEntries = entries.filter((e) => e.workDate === date);
  const taskById = new Map((tasks || []).map((t) => [t.id, t]));

  async function pullAttendance() {
    setError("");
    try {
      const list = await api.attendance(project.id, date);
      setFromAttendance(attendanceByTask(list));
      setTargets({});
      setNotice("Đã lấy sản lượng từ chấm công. Hãy sửa lại số đúng trước khi lưu.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lấy được chấm công");
    }
  }

  async function save() {
    const { error: invalid, ops } = buildProductionSave(rows, targets, date, {
      employeeCode: boot.actor.employeeCode || "",
      username: boot.actor.username || "",
      name: boot.actor.name,
    });
    if (invalid) return setError(invalid);
    if (!ops.length) return setNotice("Không có thay đổi để lưu.");
    setBusy(true);
    setError("");
    try {
      for (const op of ops) await api.saveProduction(project.id, op);
      setNotice(`Đã cập nhật tiến độ thực tế cho ${ops.length} công việc.`);
      setTargets({});
      setFromAttendance(undefined);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được sản lượng");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function confirm(entry: ProductionEntry) {
    try {
      await api.confirmProduction(project.id, entry.id);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không xác nhận được");
    }
  }

  async function remove(entry: ProductionEntry) {
    const reason = await askText("Xóa dòng sản lượng? Nhập lý do:", { defaultValue: "Nhập nhầm sản lượng" });
    if (!reason?.trim()) return;
    try {
      await api.saveProduction(project.id, { method: "DELETE", id: entry.id, body: { reason: reason.trim() } });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không xóa được");
    }
  }

  if (!tasks && !error) return <p className="wc-muted">Đang tải sản lượng…</p>;
  return (
    <section className="fd-page">
      <header className="fd-head">
        <label>
          <span>Ngày sản lượng</span>
          <input type="date" value={date} max={localDate()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <div className="fd-head-actions">
          {canWrite && <button type="button" className="fd-btn ghost" onClick={() => void pullAttendance()}>⤓ Lấy từ chấm công</button>}
        </div>
      </header>
      <ol className="fd-steps">
        <li>Lấy từ chấm công (nếu có)</li>
        <li>Sửa lũy kế đúng đến hết ngày</li>
        <li>Lưu — hệ thống tự tính phần của ngày</li>
      </ol>
      {error && <output className="fd-error">{error}</output>}
      {notice && <output className="fd-notice">{notice}</output>}

      {rows.length === 0 ? (
        <div className="fd-empty">Chưa có công việc sản lượng. Thêm công việc có khối lượng ở tab Công việc (WBS).</div>
      ) : (
        <div className="fd-prod-list">
          {rows.map((r) => {
            const value = targets[r.task.id] ?? r.suggested;
            const today = Math.max(Number(value) - r.otherDatesTotal, 0);
            const plan = Number(r.task.workVolume || 0);
            return (
              <article key={r.task.id} className={`fd-prod-row${r.existingCount > 1 ? " is-blocked" : ""}`}>
                <div className="fd-prod-name">
                  <strong>{taskLabel(r.task)}</strong>
                  <small>{r.task.assignee || "Chưa phân công"}{plan ? ` · KH ${fmt(plan)} ${r.task.volumeUnit}` : ""}</small>
                </div>
                <dl>
                  <div><dt>Đã lưu lũy kế</dt><dd>{fmt(r.cumulative)}</dd></div>
                  <div><dt>Chấm công ngày</dt><dd>{r.attendanceQuantity == null ? "—" : fmt(r.attendanceQuantity)}</dd></div>
                  <div><dt>Phần của ngày</dt><dd className={today > 0 ? "is-up" : ""}>{fmt(today)}</dd></div>
                </dl>
                <label className="fd-prod-input">
                  <span>Lũy kế đúng</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.01"
                    disabled={!canWrite || r.existingCount > 1}
                    value={value}
                    onChange={(e) => setTargets({ ...targets, [r.task.id]: Number(e.target.value) })}
                    aria-label={`Sản lượng lũy kế đúng của ${taskLabel(r.task)}`}
                  />
                  <em>{r.task.volumeUnit}</em>
                </label>
                {r.existingCount > 1 && <small className="fd-warn">Có {r.existingCount} dòng nguồn trong ngày — nên gộp lại thành một dòng.</small>}
              </article>
            );
          })}
        </div>
      )}
      {canWrite && rows.length > 0 && (
        <div className="fd-savebar">
          <button type="button" className="fd-btn" disabled={busy} onClick={() => void save()}>
            {busy ? "Đang lưu…" : "Lưu lũy kế"}
          </button>
        </div>
      )}
      {!canWrite && <p className="fd-muted">Bạn chỉ có quyền xem sản lượng dự án này.</p>}

      <section className="fd-card">
        <h3>Dòng sản lượng ngày {date.split("-").reverse().join("/")}</h3>
        {dayEntries.length === 0 ? (
          <p className="fd-muted">Chưa có dòng nào.</p>
        ) : (
          <ul className="fd-entries">
            {dayEntries.map((e) => (
              <li key={e.id}>
                <span>
                  <strong>{taskLabel(taskById.get(e.taskId) || { workType: "", workContent: "" })}</strong>
                  <small>{fmt(e.quantity)} {e.unit} · {e.performerName || "—"} · {e.source}</small>
                </span>
                <b className={`fd-chip ${e.status === "confirmed" ? "ok" : "warn"}`}>{e.status === "confirmed" ? "Đã xác nhận" : "Chờ xác nhận"}</b>
                {canConfirm && e.status === "draft" && <button type="button" className="fd-btn small" onClick={() => void confirm(e)}>Xác nhận</button>}
                {canWrite && <button type="button" className="fd-btn small ghost" onClick={() => void remove(e)}>Xóa</button>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
