import { createContext, useContext, useEffect, useState } from "react";
import { api, type WorkAction, type WorkCard } from "../api";
import { localInput, PRIORITIES } from "./AssignDialog";

// Tăng mỗi lần phòng chat làm mới (SSE/polling) để thẻ tự tải lại trạng thái.
export const RefreshTick = createContext(0);

export const WORK_STATUS: Record<string, { label: string; tone: string }> = {
  assigned: { label: "Chờ tiếp nhận", tone: "wait" },
  acknowledged: { label: "Đã tiếp nhận", tone: "info" },
  in_progress: { label: "Đang thực hiện", tone: "info" },
  blocked: { label: "Đang vướng", tone: "warn" },
  completed: { label: "Hoàn thành", tone: "done" },
  approved: { label: "Đã duyệt", tone: "done" },
  cancelled: { label: "Đã hủy", tone: "muted" },
};

const ACTION_LABEL: Record<WorkAction, string> = {
  acknowledge: "Tiếp nhận",
  start: "Bắt đầu",
  block: "Báo vướng",
  submit: "Nộp kết quả",
  cancel: "Hủy việc",
};

function due(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ngày ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

function nextMorning() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(9, 0, 0, 0);
  return localInput(date);
}

function ActionForm({
  card,
  action,
  onDone,
  onCancel,
}: {
  card: WorkCard;
  action: "block" | "submit" | "cancel";
  onDone: () => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const [plan, setPlan] = useState("");
  const [support, setSupport] = useState("");
  const [nextUpdate, setNextUpdate] = useState(nextMorning());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const payload: Record<string, string> =
        action === "block"
          ? {
              blockerReason: text,
              resolutionPlan: plan,
              supportNeededFrom: support,
              nextUpdateAt: new Date(nextUpdate).toISOString(),
            }
          : action === "submit"
            ? { resultSummary: text }
            : { reason: text };
      await api.workAction(card.id, action, payload);
      onDone();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Thao tác thất bại");
      setSaving(false);
    }
  }
  const label =
    action === "block" ? "Nguyên nhân vướng" : action === "submit" ? "Kết quả thực hiện" : "Lý do hủy";
  return (
    <form className="wc-work-form" onSubmit={submit}>
      <label>
        <span>{label}</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} required autoFocus />
      </label>
      {action === "block" && (
        <>
          <label>
            <span>Phương án xử lý</span>
            <textarea value={plan} onChange={(e) => setPlan(e.target.value)} rows={2} required />
          </label>
          <div className="wc-work-form-row">
            <label>
              <span>Cần hỗ trợ từ</span>
              <input value={support} onChange={(e) => setSupport(e.target.value)} placeholder="Không bắt buộc" />
            </label>
            <label>
              <span>Cập nhật tiếp lúc</span>
              <input type="datetime-local" value={nextUpdate} onChange={(e) => setNextUpdate(e.target.value)} required />
            </label>
          </div>
        </>
      )}
      {error && <output className="wc-form-error">{error}</output>}
      <div className="wc-work-form-actions">
        <button type="button" className="ghost" onClick={onCancel}>
          Thôi
        </button>
        <button type="submit" disabled={saving} className={action === "cancel" ? "danger" : ""}>
          {saving ? "Đang gửi…" : ACTION_LABEL[action]}
        </button>
      </div>
    </form>
  );
}

export function WorkCards({ messageId }: { messageId: string }) {
  const tick = useContext(RefreshTick);
  const [cards, setCards] = useState<WorkCard[]>([]);
  const [form, setForm] = useState<{ id: string; action: "block" | "submit" | "cancel" } | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  async function load() {
    try {
      setCards(await api.messageWorkItems(messageId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được đầu việc");
    } finally {
      setLoaded(true);
    }
  }
  useEffect(() => {
    void load();
  }, [messageId, tick]);

  async function quick(card: WorkCard, action: "acknowledge" | "start") {
    setBusy(card.id);
    setError("");
    try {
      await api.workAction(card.id, action);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Thao tác thất bại");
    } finally {
      setBusy("");
    }
  }

  if (!loaded) return <div className="wc-work-loading">Đang tải đầu việc…</div>;
  return (
    <div className="wc-work-list">
      {cards.map((card) => {
        const status = WORK_STATUS[card.status] || { label: card.status, tone: "muted" };
        const priority = PRIORITIES.find((p) => p.key === card.priority);
        return (
          <section key={card.id} className={`wc-work tone-${status.tone}`} aria-label={`Đầu việc ${card.code}`}>
            <header>
              <span className="wc-work-code">📋 {card.code}</span>
              <span className={`wc-work-status tone-${status.tone}`}>{status.label}</span>
              {priority && card.priority !== "normal" && (
                <span className={`wc-work-priority is-${card.priority}`}>{priority.label}</span>
              )}
              <a className="wc-work-open" href={`#/work?item=${card.id}`} title="Mở chi tiết trong Việc của tôi">
                Chi tiết ↗
              </a>
            </header>
            <b className="wc-work-title">{card.title}</b>
            <div className="wc-work-meta">
              <span>👤 {card.assignees.map((a) => a.name).join(", ") || "—"}</span>
              <span className={card.overdue ? "is-overdue" : ""}>
                ⏰ {card.overdue ? "Quá hạn · " : "Hạn "}
                {due(card.dueAt)}
              </span>
            </div>
            {card.status === "blocked" && card.blockerReason && (
              <p className="wc-work-blocker">⚠️ {card.blockerReason}</p>
            )}
            {card.allowedActions.length > 0 && form?.id !== card.id && (
              <div className="wc-work-actions">
                {card.allowedActions.map((action) =>
                  action === "acknowledge" || action === "start" ? (
                    <button
                      key={action}
                      type="button"
                      className="primary"
                      disabled={busy === card.id}
                      onClick={() => void quick(card, action)}
                    >
                      {ACTION_LABEL[action]}
                    </button>
                  ) : (
                    <button
                      key={action}
                      type="button"
                      className={action === "cancel" ? "danger" : ""}
                      onClick={() => setForm({ id: card.id, action })}
                    >
                      {ACTION_LABEL[action]}
                    </button>
                  ),
                )}
              </div>
            )}
            {form?.id === card.id && (
              <ActionForm
                card={card}
                action={form.action}
                onCancel={() => setForm(null)}
                onDone={() => {
                  setForm(null);
                  void load();
                }}
              />
            )}
          </section>
        );
      })}
      {error && <output className="wc-form-error">{error}</output>}
    </div>
  );
}
