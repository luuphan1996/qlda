import { useEffect, useState } from "react";
import { api, type ReportForm, type WorkDetail as Detail } from "../api";
import { Avatar } from "../chat/MessageItem";
import { FileViewer, type ViewerFile } from "../chat/FileViewer";
import { localInput } from "../chat/AssignDialog";
import { fileSize } from "../chat/text";
import { navigate } from "../route";
import { ReportFields } from "./ReportForm";
import { chatMessageId, dueText, EVENT, isOpen, PRIORITY, shortDateTime, SOURCE, STATUS, WORK_TYPE } from "./shared";

type Panel = "" | "block" | "submit" | "cancel";

function nextMorning() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return localInput(d);
}

export function WorkDetail({
  id,
  initialPanel = "",
  onClose,
  onChanged,
}: {
  id: string;
  initialPanel?: Panel;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [item, setItem] = useState<Detail>();
  const [panel, setPanel] = useState<Panel>(initialPanel);
  const [form, setForm] = useState<ReportForm>();
  const [text, setText] = useState("");
  const [plan, setPlan] = useState("");
  const [support, setSupport] = useState("");
  const [nextUpdate, setNextUpdate] = useState(nextMorning());
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [viewer, setViewer] = useState<ViewerFile>();

  const fail = (reason: unknown) => setError(reason instanceof Error ? reason.message : "Thao tác thất bại");
  const load = () => api.workItem(id).then(setItem).catch(fail);
  useEffect(() => {
    setItem(undefined);
    setPanel(initialPanel);
    setError("");
    void load();
  }, [id, initialPanel]);
  useEffect(() => {
    if (panel === "submit" && item && item.workType !== "standard" && !form)
      api.reportForm(item.id).then(setForm).catch(fail);
  }, [panel, item?.id]);

  async function act(action: string, payload: Record<string, unknown> = {}) {
    if (!item) return;
    setBusy(true);
    setError("");
    try {
      await api.workAction(item.id, action as never, payload);
      setPanel("");
      setText("");
      setPlan("");
      await load();
      onChanged();
    } catch (reason) {
      fail(reason);
    } finally {
      setBusy(false);
    }
  }

  async function addEvidence(files: FileList | null) {
    if (!item || !files?.length) return;
    setUploading(true);
    setError("");
    try {
      for (const file of Array.from(files)) {
        if (file.size > 7 * 1024 * 1024) throw new Error(`${file.name} vượt giới hạn 7MB.`);
        await api.uploadWorkFile(item.id, file, "result");
      }
      await load();
    } catch (reason) {
      fail(reason);
    } finally {
      setUploading(false);
    }
  }

  async function sendComment() {
    if (!item || !comment.trim()) return;
    setBusy(true);
    try {
      await api.workComment(item.id, comment.trim());
      setComment("");
      await load();
    } catch (reason) {
      fail(reason);
    } finally {
      setBusy(false);
    }
  }

  async function openSource() {
    if (!item) return;
    try {
      const where = await api.locateMessage(chatMessageId(item));
      navigate("chat", { channel: where.channelId, message: where.messageId });
    } catch (reason) {
      fail(reason);
    }
  }

  const status = item ? STATUS[item.status] : undefined;
  const can = (action: string) => Boolean(item?.allowedActions.includes(action));
  // Minh chứng đã tải lên nhưng chưa gắn vào lần nộp nào (sẽ gắn khi nộp).
  const pendingEvidence = item?.attachments.filter((a) => a.purpose === "result" && !a.submissionId) || [];
  return (
    <aside className="wk-detail" aria-label="Chi tiết đầu việc">
      <header>
        <div>
          <span className="wc-eyebrow">{item ? `${WORK_TYPE[item.workType] || "Đầu việc"} · ${item.code}` : "ĐẦU VIỆC"}</span>
          <h3>{item?.title || "Đang tải…"}</h3>
        </div>
        <button type="button" aria-label="Đóng" onClick={onClose}>
          ×
        </button>
      </header>
      {error && (
        <output className="wc-error">
          {error}
          <button type="button" aria-label="Đóng" onClick={() => setError("")}>
            ×
          </button>
        </output>
      )}
      {item && status && (
        <div className="wk-detail-body">
          <div className="wk-badges">
            <span className={`wk-status tone-${status.tone}`}>{status.label}</span>
            {item.priority !== "normal" && <span className={`wk-priority is-${item.priority}`}>{PRIORITY[item.priority]}</span>}
            <span className={`wk-due${item.overdue ? " is-overdue" : ""}`}>⏰ {dueText(item)}</span>
          </div>

          {/* Thao tác chính theo quyền Hộp việc */}
          {isOpen(item) && item.allowedActions.some((a) => ["acknowledge", "start", "block", "submit", "cancel"].includes(a)) && (
            <div className="wk-actions">
              {can("acknowledge") && (
                <button type="button" className="wk-primary" disabled={busy} onClick={() => void act("acknowledge")}>
                  Tiếp nhận
                </button>
              )}
              {can("start") && (
                <button type="button" className="wk-primary" disabled={busy} onClick={() => void act("start")}>
                  {item.status === "blocked" ? "Tiếp tục thực hiện" : "Bắt đầu"}
                </button>
              )}
              {can("submit") && (
                <button type="button" className={panel === "submit" ? "is-on" : ""} onClick={() => setPanel(panel === "submit" ? "" : "submit")}>
                  {item.workType === "standard" ? "Nộp kết quả" : "Nộp báo cáo"}
                </button>
              )}
              {can("block") && (
                <button type="button" className={panel === "block" ? "is-on" : ""} onClick={() => setPanel(panel === "block" ? "" : "block")}>
                  Báo vướng
                </button>
              )}
              {can("cancel") && (
                <button type="button" className={`danger${panel === "cancel" ? " is-on" : ""}`} onClick={() => setPanel(panel === "cancel" ? "" : "cancel")}>
                  Hủy việc
                </button>
              )}
            </div>
          )}

          {panel === "block" && (
            <form
              className="wk-panel"
              onSubmit={(e) => {
                e.preventDefault();
                void act("block", { blockerReason: text, resolutionPlan: plan, supportNeededFrom: support, nextUpdateAt: new Date(nextUpdate).toISOString() });
              }}
            >
              <label>
                <span>Nguyên nhân vướng</span>
                <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} required autoFocus />
              </label>
              <label>
                <span>Phương án xử lý</span>
                <textarea rows={2} value={plan} onChange={(e) => setPlan(e.target.value)} required />
              </label>
              <div className="wk-row">
                <label>
                  <span>Cần hỗ trợ từ</span>
                  <input value={support} onChange={(e) => setSupport(e.target.value)} placeholder="Không bắt buộc" />
                </label>
                <label>
                  <span>Cập nhật tiếp lúc</span>
                  <input type="datetime-local" value={nextUpdate} onChange={(e) => setNextUpdate(e.target.value)} required />
                </label>
              </div>
              <button type="submit" className="wk-primary" disabled={busy}>
                Gửi báo vướng
              </button>
            </form>
          )}

          {panel === "submit" && item.workType === "standard" && (
            <form
              className="wk-panel"
              onSubmit={(e) => {
                e.preventDefault();
                void act("submit", { resultSummary: text });
              }}
            >
              <label>
                <span>Kết quả thực hiện</span>
                <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} required autoFocus />
              </label>
              <div className="wk-evidence">
                <span>
                  Minh chứng {item.evidenceRequired ? <b className="wk-required">(bắt buộc)</b> : "(không bắt buộc)"}
                </span>
                {pendingEvidence.map((a) => (
                  <small key={a.id}>📎 {a.name}</small>
                ))}
                <label className="wk-link">
                  {uploading ? "Đang tải…" : "＋ Đính kèm tệp"}
                  <input type="file" multiple hidden onChange={(e) => void addEvidence(e.target.files)} />
                </label>
              </div>
              <button type="submit" className="wk-primary" disabled={busy || uploading}>
                Nộp kết quả
              </button>
            </form>
          )}
          {panel === "submit" && item.workType !== "standard" && (
            <div className="wk-panel">
              {!form && <p className="wc-muted">Đang tải biểu mẫu…</p>}
              {form && !form.available && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act("submit", { resultSummary: text });
                  }}
                >
                  <label>
                    <span>Nội dung báo cáo (chưa có biểu mẫu cho loại báo cáo này)</span>
                    <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} required />
                  </label>
                  <button type="submit" className="wk-primary" disabled={busy}>
                    Nộp báo cáo
                  </button>
                </form>
              )}
              {form?.available && <ReportFields form={form} saving={busy} onSubmit={(reportPayload) => void act("submit", { reportPayload })} />}
            </div>
          )}

          {panel === "cancel" && (
            <form
              className="wk-panel is-danger"
              onSubmit={(e) => {
                e.preventDefault();
                void act("cancel", { reason: text });
              }}
            >
              <label>
                <span>Lý do hủy</span>
                <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} required autoFocus />
              </label>
              <button type="submit" className="danger" disabled={busy}>
                Xác nhận hủy việc
              </button>
            </form>
          )}

          {item.status === "blocked" && (
            <section className="wk-blocker">
              <b>⚠️ Đang vướng</b>
              <p>{item.blockerReason}</p>
              {item.resolutionPlan && <p>Phương án: {item.resolutionPlan}</p>}
              {item.supportNeededFrom && <p>Cần hỗ trợ: {item.supportNeededFrom}</p>}
              {item.nextUpdateAt && <small>Cập nhật tiếp: {shortDateTime(item.nextUpdateAt)}</small>}
            </section>
          )}

          <dl className="wk-meta">
            <dt>Người giao</dt>
            <dd>{item.assignerName || (item.origin === "system" ? "Hệ thống" : "—")}</dd>
            <dt>Người nhận</dt>
            <dd className="wk-people">
              {item.assignees.map((a) => (
                <span key={a.id}>
                  <Avatar id={a.id} name={a.name} size="xs" /> {a.name}
                </span>
              ))}
            </dd>
            {item.projectName && (
              <>
                <dt>Dự án</dt>
                <dd>{item.projectName}</dd>
              </>
            )}
            <dt>Nguồn</dt>
            <dd>
              {chatMessageId(item) ? (
                <button type="button" className="wk-link" onClick={() => void openSource()}>
                  💬 Tin nhắn trong Trao đổi ↗
                </button>
              ) : (
                SOURCE[item.sourceType] || item.sourceType
              )}
            </dd>
            <dt>Bắt đầu</dt>
            <dd>{shortDateTime(item.startAt)}</dd>
          </dl>

          <section className="wk-section">
            <h4>Yêu cầu</h4>
            <p className="wk-pre">{item.description}</p>
            <h4>Kết quả cần có</h4>
            <p className="wk-pre">{item.expectedOutput}</p>
          </section>

          {item.submissions.length > 0 && (
            <section className="wk-section">
              <h4>Kết quả đã nộp</h4>
              {item.submissions.map((s) => (
                <article key={s.id} className="wk-submission">
                  <small>
                    Lần {s.version} · {s.submittedByName} · {shortDateTime(s.submittedAt)}
                  </small>
                  <p className="wk-pre">{s.resultSummary}</p>
                </article>
              ))}
            </section>
          )}

          {item.attachments.length > 0 && (
            <section className="wk-section">
              <h4>Tệp ({item.attachments.length})</h4>
              {item.attachments.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className="wk-file"
                  onClick={() => setViewer({ id: a.attachmentId, name: a.name, type: a.type, size: a.size, createdAt: a.createdAt, source: "project" })}
                >
                  <span className="wc-ext">{a.name.split(".").pop()?.toUpperCase().slice(0, 4)}</span>
                  <span>
                    <b>{a.name}</b>
                    <small>
                      {a.purpose === "result" ? "Minh chứng" : "Tệp giao việc"} · {fileSize(a.size)}
                    </small>
                  </span>
                </button>
              ))}
            </section>
          )}

          <section className="wk-section">
            <h4>Trao đổi & lịch sử</h4>
            <div className="wk-comment">
              <textarea
                rows={2}
                value={comment}
                placeholder="Trao đổi về đầu việc này… (Ctrl+Enter để gửi)"
                onChange={(e) => setComment(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void sendComment();
                }}
              />
              <button type="button" disabled={busy || !comment.trim()} onClick={() => void sendComment()}>
                Gửi
              </button>
            </div>
            <ol className="wk-timeline">
              {item.events.map((ev) => (
                <li key={ev.id} className={ev.eventType === "comment" ? "is-comment" : ""}>
                  <b>{ev.actorName || "Hệ thống"}</b> {EVENT[ev.eventType] || ev.eventType}
                  {ev.toStatus && ev.fromStatus !== ev.toStatus && ev.eventType !== "created" && (
                    <span className="wk-arrow"> → {STATUS[ev.toStatus as keyof typeof STATUS]?.label || ev.toStatus}</span>
                  )}
                  <time>{shortDateTime(ev.createdAt)}</time>
                  {ev.note && <p className="wk-pre">{ev.note}</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
      {viewer && <FileViewer file={viewer} onClose={() => setViewer(undefined)} />}
    </aside>
  );
}
