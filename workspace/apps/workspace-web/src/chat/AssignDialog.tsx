import { useEffect, useState } from "react";
import { api, type Channel, type Message, type WorkAssignee } from "../api";

export const PRIORITIES = [
  { key: "low", label: "Thấp" },
  { key: "normal", label: "Bình thường" },
  { key: "high", label: "Cao" },
  { key: "urgent", label: "Khẩn" },
];

// "YYYY-MM-DDTHH:mm" theo giờ máy cho <input type="datetime-local">.
export function localInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function defaultDue(now = new Date()) {
  const due = new Date(now);
  due.setDate(due.getDate() + 1);
  due.setHours(17, 0, 0, 0);
  return localInput(due);
}

export function AssignDialog({
  message,
  channel,
  onClose,
  onDone,
}: {
  message: Message;
  channel: Channel;
  onClose: () => void;
  onDone: (updated: Message) => void;
}) {
  const firstLine = message.body.split("\n")[0].slice(0, 240);
  const [title, setTitle] = useState(firstLine || "Xử lý nội dung trao đổi");
  const [description, setDescription] = useState(message.body);
  const [expectedOutput, setExpectedOutput] = useState(
    "Cập nhật kết quả xử lý trên Hộp việc và phản hồi trong luồng trao đổi.",
  );
  const [recipient, setRecipient] = useState(channel.projectId ? "project" : "");
  const [dueAt, setDueAt] = useState(defaultDue());
  const [priority, setPriority] = useState("normal");
  const [includeAttachments, setIncludeAttachments] = useState(true);
  const [people, setPeople] = useState<WorkAssignee[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .workAssignees(channel.id)
      .then(setPeople)
      .catch((reason) => setError(reason.message));
  }, [channel.id]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!recipient) return setError("Vui lòng chọn người nhận.");
    setSaving(true);
    setError("");
    try {
      const result = await api.convertToWorkItem(message.id, {
        title,
        description,
        expectedOutput,
        dueAt: new Date(dueAt).toISOString(),
        priority,
        recipient: recipient === "project" ? { type: "project" } : { type: "user", id: recipient },
        includeAttachments,
      });
      onDone(result.message);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể giao việc");
      setSaving(false);
    }
  }

  const inProject = people.filter((p) => p.projectRole);
  const others = people.filter((p) => !p.projectRole);
  return (
    <div className="modal-backdrop" role="presentation">
      <form className="wc-dialog wc-assign" onSubmit={submit} aria-labelledby="wc-assign-title">
        <header>
          <div>
            <span className="wc-eyebrow">GIAO VIỆC TỪ TIN NHẮN</span>
            <h2 id="wc-assign-title">Tạo đầu việc trong Hộp việc</h2>
          </div>
          <button type="button" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <blockquote className="wc-assign-source">
          <b>{message.actorName}</b>
          <span>{message.body || "(chỉ có file đính kèm)"}</span>
        </blockquote>
        <label>
          <span>Tiêu đề đầu việc</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={240} required />
        </label>
        <div className="wc-assign-row">
          <label>
            <span>Giao cho</span>
            <select value={recipient} onChange={(e) => setRecipient(e.target.value)} required>
              {!channel.projectId && <option value="">— Chọn PM hoặc Leader —</option>}
              {channel.projectId && <option value="project">Cả dự án (PM + Leader phụ trách)</option>}
              {inProject.length > 0 && (
                <optgroup label="Phụ trách dự án này">
                  {inProject.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.projectRole}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="PM / Leader khác">
                {others.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.role === "project-manager" ? "PM" : "Leader"}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          <label>
            <span>Hạn hoàn thành</span>
            <input
              type="datetime-local"
              value={dueAt}
              min={localInput(new Date())}
              onChange={(e) => setDueAt(e.target.value)}
              required
            />
          </label>
        </div>
        <div className="wc-priority" role="radiogroup" aria-label="Mức ưu tiên">
          {PRIORITIES.map((p) => (
            <button
              key={p.key}
              type="button"
              role="radio"
              aria-checked={priority === p.key}
              className={`is-${p.key}${priority === p.key ? " is-on" : ""}`}
              onClick={() => setPriority(p.key)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <label>
          <span>Nội dung yêu cầu</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} required />
        </label>
        <label>
          <span>Kết quả cần có</span>
          <textarea value={expectedOutput} onChange={(e) => setExpectedOutput(e.target.value)} rows={2} required />
        </label>
        {message.attachments.length > 0 && (
          <label className="wc-check-row">
            <input
              type="checkbox"
              checked={includeAttachments}
              onChange={(e) => setIncludeAttachments(e.target.checked)}
            />
            Đính kèm {message.attachments.length} file của tin nhắn vào đầu việc
          </label>
        )}
        <p className="wc-assign-note">
          Theo quy tắc Hộp việc: Admin/BLĐ giao cho PM hoặc Leader; PM giao cho Leader thuộc dự án mình phụ trách.
          Tiến độ đầu việc sẽ tự cập nhật vào luồng của tin nhắn này.
        </p>
        {error && <output className="wc-form-error">{error}</output>}
        <footer>
          <button type="button" className="ghost" onClick={onClose}>
            Hủy
          </button>
          <button type="submit" disabled={saving}>
            {saving ? "Đang giao…" : "Giao việc"}
          </button>
        </footer>
      </form>
    </div>
  );
}
