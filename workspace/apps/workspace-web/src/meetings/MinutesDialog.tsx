import { useEffect, useState } from "react";
import { api, type Meeting, type WorkAssignee } from "../api";
import { defaultDue } from "../chat/AssignDialog";
import "./meetings.css";

type Row = { title: string; assigneeId: string; dueAt: string };

// Biên bản: kết luận và việc cần làm. Việc có người nhận (PM/Leader) thành đầu việc Hộp việc.
export function MinutesDialog({ meeting, onClose, onSaved }: { meeting: Meeting; onClose: () => void; onSaved: () => void }) {
  const [summary, setSummary] = useState("");
  const [decisions, setDecisions] = useState("");
  const [rows, setRows] = useState<Row[]>([{ title: "", assigneeId: "", dueAt: defaultDue() }]);
  const [assignees, setAssignees] = useState<WorkAssignee[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // Cùng danh sách người nhận như khi giao việc từ tin nhắn (đúng quy tắc Hộp việc).
    api.workAssignees(meeting.channelId).then(setAssignees).catch(() => setAssignees([]));
  }, [meeting.channelId]);

  const update = (index: number, patch: Partial<Row>) => setRows((list) => list.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.saveMinutes(meeting.id, {
        summary: summary.trim(),
        decisions: decisions.trim(),
        actions: rows
          .filter((r) => r.title.trim())
          .map((r) => ({
            title: r.title.trim(),
            assigneeId: r.assigneeId || undefined,
            dueAt: r.assigneeId && r.dueAt ? new Date(r.dueAt).toISOString() : undefined,
          })),
      });
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được biên bản");
      setBusy(false);
    }
  }

  const toCreate = rows.filter((r) => r.title.trim() && r.assigneeId).length;
  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <form className="room-dialog mt-dialog" onSubmit={submit} onClick={(e) => e.stopPropagation()} aria-label="Ghi biên bản">
        <header>
          <div>
            <span className="eyebrow">BIÊN BẢN HỌP</span>
            <h2>{meeting.title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng">×</button>
        </header>
        <label>
          <span>Tóm tắt</span>
          <textarea rows={3} maxLength={8000} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Nội dung đã trao đổi" autoFocus />
        </label>
        <label>
          <span>Kết luận</span>
          <textarea rows={3} maxLength={8000} value={decisions} onChange={(e) => setDecisions(e.target.value)} placeholder="Các quyết định đã chốt" />
        </label>
        <fieldset className="mt-actions">
          <legend>Việc cần làm</legend>
          <small>Chọn người nhận (PM/Leader) để tạo đầu việc trên Hộp việc; để trống nếu chỉ ghi nhận.</small>
          {rows.map((row, index) => (
            <div key={index} className="mt-action-row">
              <input aria-label="Việc" placeholder={`Việc ${index + 1}`} maxLength={240} value={row.title} onChange={(e) => update(index, { title: e.target.value })} />
              <select aria-label="Người nhận" value={row.assigneeId} onChange={(e) => update(index, { assigneeId: e.target.value })}>
                <option value="">— Chỉ ghi nhận —</option>
                {assignees.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
              <input aria-label="Hạn" type="datetime-local" disabled={!row.assigneeId} value={row.dueAt} onChange={(e) => update(index, { dueAt: e.target.value })} />
              <button type="button" className="mt-remove" aria-label="Bỏ dòng" onClick={() => setRows((list) => list.filter((_, i) => i !== index))}>×</button>
            </div>
          ))}
          <button type="button" className="secondary mt-add" onClick={() => setRows((list) => [...list, { title: "", assigneeId: "", dueAt: defaultDue() }])}>
            ＋ Thêm việc
          </button>
        </fieldset>
        {error && <output className="bot-error">{error}</output>}
        <footer>
          <small>{toCreate ? `Sẽ tạo ${toCreate} đầu việc trên Hộp việc.` : "Không tạo đầu việc nào."}</small>
          <div className="mt-buttons">
            <button type="button" className="secondary" onClick={onClose}>Hủy</button>
            <button disabled={busy}>{busy ? "Đang lưu…" : "Lưu biên bản"}</button>
          </div>
        </footer>
      </form>
    </div>
  );
}
