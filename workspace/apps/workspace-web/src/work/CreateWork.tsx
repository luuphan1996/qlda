import { useEffect, useState } from "react";
import { api, type ProjectLite, type WorkAssignee } from "../api";
import { defaultDue, localInput, PRIORITIES } from "../chat/AssignDialog";
import { SOURCE } from "./shared";

// Giao việc mới trực tiếp (không từ tin nhắn). Quy tắc người nhận do Hộp việc
// kiểm tra: Admin/BLĐ giao PM/Leader; PM giao Leader thuộc dự án mình.
export function CreateWork({
  projects,
  onClose,
  onCreated,
}: {
  projects: ProjectLite[];
  onClose: () => void;
  onCreated: (ids: string[]) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [expectedOutput, setExpectedOutput] = useState("");
  const [projectId, setProjectId] = useState("");
  const [recipient, setRecipient] = useState("");
  const [dueAt, setDueAt] = useState(defaultDue());
  const [priority, setPriority] = useState("normal");
  const [sourceType, setSourceType] = useState("meeting");
  const [evidenceRequired, setEvidenceRequired] = useState(false);
  const [people, setPeople] = useState<WorkAssignee[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.workAssignees("").then(setPeople).catch((reason) => setError(reason.message));
  }, []);
  useEffect(() => {
    if (!projectId && recipient === "project") setRecipient("");
  }, [projectId]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!recipient) return setError("Vui lòng chọn người nhận.");
    setSaving(true);
    setError("");
    try {
      const result = await api.createWorkItem({
        title,
        description,
        expectedOutput,
        startAt: new Date().toISOString(),
        dueAt: new Date(dueAt).toISOString(),
        priority,
        sourceType,
        evidenceRequired,
        projectId: projectId || null,
        recipient: recipient === "project" ? { type: "project", id: projectId } : { type: "user", id: recipient },
      });
      onCreated(result.items.map((i) => i.id));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể giao việc");
      setSaving(false);
    }
  }

  const active = projects.filter((p) => !p.completed && p.status !== "completed");
  return (
    <div className="modal-backdrop" role="presentation">
      <form className="wc-dialog wc-assign" onSubmit={submit} aria-labelledby="wk-create-title">
        <header>
          <div>
            <span className="wc-eyebrow">HỘP VIỆC</span>
            <h2 id="wk-create-title">Giao việc mới</h2>
          </div>
          <button type="button" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <label>
          <span>Tiêu đề</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={240} required autoFocus />
        </label>
        <div className="wc-assign-row">
          <label>
            <span>Dự án</span>
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">— Việc chung của phòng —</option>
              {active.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.projectCode ? `${p.projectCode} · ` : ""}
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Giao cho</span>
            <select value={recipient} onChange={(e) => setRecipient(e.target.value)} required>
              <option value="">— Chọn người nhận —</option>
              {projectId && <option value="project">Cả dự án (PM + Leader phụ trách)</option>}
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.role === "project-manager" ? "PM" : "Leader"}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="wc-assign-row">
          <label>
            <span>Hạn hoàn thành</span>
            <input type="datetime-local" value={dueAt} min={localInput(new Date())} onChange={(e) => setDueAt(e.target.value)} required />
          </label>
          <label>
            <span>Nguồn yêu cầu</span>
            <select value={sourceType} onChange={(e) => setSourceType(e.target.value)}>
              {Object.entries(SOURCE)
                .filter(([key]) => key !== "system")
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </select>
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
          <textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} required />
        </label>
        <label>
          <span>Kết quả cần có</span>
          <textarea rows={2} value={expectedOutput} onChange={(e) => setExpectedOutput(e.target.value)} required />
        </label>
        <label className="wc-check-row">
          <input type="checkbox" checked={evidenceRequired} onChange={(e) => setEvidenceRequired(e.target.checked)} />
          Bắt buộc đính kèm minh chứng khi nộp kết quả
        </label>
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
