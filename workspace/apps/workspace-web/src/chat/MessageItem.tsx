import { memo, useEffect, useRef, useState, type RefObject } from "react";
import { api, type Attachment, type Message } from "../api";
import { usePresence } from "./live";
import { Popover } from "./Popover";
import { RichText } from "./RichText";
import { WorkCards } from "./WorkCards";
import { OpsCardView } from "./OpsCard";
import { MeetingCard } from "../meetings/MeetingCard";
import { ProgressCard } from "./ProgressCard";
import {
  avatarColor,
  fileSize,
  initials,
  labelInfo,
  LABELS,
  QUICK_REACTIONS,
  REACTIONS,
} from "./text";

export type MessageActions = {
  react: (m: Message, emoji: string) => void;
  openThread?: (m: Message) => void;
  quote: (m: Message) => void;
  setLabels: (m: Message, labels: string[]) => void;
  pin: (m: Message) => void;
  edit: (m: Message, body: string) => Promise<void>;
  recall: (m: Message) => void;
  hide: (m: Message) => void;
  history: (m: Message) => void;
  filterTag: (tag: string) => void;
  jumpTo: (id: string) => void;
  setEditing: (id: string | null) => void;
  assign: (m: Message) => void;
  // Bot "Nhập tiến độ": đọc tin báo cáo và cộng sản lượng vào tiến độ dự án.
  importProgress: (m: Message) => void;
  preview: (file: Attachment, m: Message) => void;
};

function time(iso: string) {
  return new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

export function Avatar({ id, name, size = "" }: { id: string; name: string; size?: string }) {
  const { online } = usePresence();
  return (
    <span className={`wc-avatar ${size}`} style={{ background: avatarColor(id) }}>
      {initials(name)}
      {online.has(String(id)) && <i className="wc-online-dot" title="Đang hoạt động" />}
    </span>
  );
}

function ImageAttachment({ file, onOpen }: { file: Attachment; onOpen: () => void }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let objectUrl = "";
    let alive = true;
    api
      .fetchAttachmentBlob(file.id)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (alive) setUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id]);
  if (failed) return <FileAttachment file={file} onOpen={onOpen} />;
  return (
    <button type="button" className="wc-image" onClick={onOpen} title={`Xem ${file.name}`}>
      {url ? <img src={url} alt={file.name} loading="lazy" /> : <span>Đang tải ảnh…</span>}
    </button>
  );
}

function FileAttachment({ file, onOpen }: { file: Attachment; onOpen: () => void }) {
  const ext = file.name.split(".").pop()?.toUpperCase().slice(0, 4) || "FILE";
  return (
    <span className="wc-file-card">
      <button type="button" className="wc-file-open" onClick={onOpen} title="Xem trong trình duyệt">
        <span className="wc-ext">{ext}</span>
        <span>
          <b>{file.name}</b>
          <small>{fileSize(file.size)} · Bấm để xem</small>
        </span>
      </button>
      <button
        type="button"
        className="wc-file-download"
        title="Tải xuống"
        aria-label={`Tải xuống ${file.name}`}
        onClick={() => void api.downloadAttachment(file.id, file.name)}
      >
        ⬇
      </button>
    </span>
  );
}

function ReadersPopover({ message, anchor, onClose }: { message: Message; anchor: RefObject<HTMLElement | null>; onClose: () => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.messageReaders>>>();
  const [error, setError] = useState("");
  useEffect(() => {
    api
      .messageReaders(message.id)
      .then(setData)
      .catch((reason) => setError(reason.message));
  }, [message.id, message.readCount]);
  return (
    <Popover anchor={anchor} onClose={onClose} className="wc-menu wc-readers">
      <span className="wc-menu-title">Đã xem · {data?.readers.length ?? "…"}</span>
      {error && <small className="wc-form-error">{error}</small>}
      {data?.readers.map((r) => (
        <div key={r.id} className="wc-reader">
          <Avatar id={r.id} name={r.name} size="xs" />
          <span>{r.name}</span>
          <time>{new Date(r.readAt).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}</time>
        </div>
      ))}
      {data && data.unread.length > 0 && (
        <>
          <span className="wc-menu-title">Chưa xem · {data.unread.length}</span>
          {data.unread.map((u) => (
            <div key={u.id} className="wc-reader is-unread">
              <Avatar id={u.id} name={u.name} size="xs" />
              <span>{u.name}</span>
            </div>
          ))}
        </>
      )}
    </Popover>
  );
}

export const MessageItem = memo(function MessageItem({
  message: m,
  grouped,
  meId,
  meName,
  canManage,
  canWrite,
  canAssign,
  canImportProgress = false,
  names,
  inThread,
  editing,
  highlighted,
  showSeen,
  actions,
}: {
  message: Message;
  grouped: boolean;
  meId: string;
  meName: string;
  canManage: boolean;
  canWrite: boolean;
  canAssign: boolean;
  canImportProgress?: boolean;
  names: string[];
  inThread?: boolean;
  editing: boolean;
  highlighted?: boolean;
  showSeen?: boolean;
  actions: MessageActions;
}) {
  const [menu, setMenu] = useState<"" | "react" | "label" | "more" | "readers" | "seen">("");
  const [draft, setDraft] = useState(m.body);
  const [saving, setSaving] = useState(false);
  const reactBtn = useRef<HTMLButtonElement>(null);
  const labelBtn = useRef<HTMLButtonElement>(null);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const seenBtn = useRef<HTMLButtonElement>(null);
  const editArea = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing) {
      setDraft(m.body);
      requestAnimationFrame(() => {
        const el = editArea.current;
        el?.focus();
        el?.setSelectionRange(el.value.length, el.value.length);
      });
    }
  }, [editing]);

  const recalled = m.status !== "active";
  const mine = m.actorId === meId;
  const labels = m.tags.filter((t) => t.kind === "label").map((t) => t.tag);
  const images = m.attachments.filter((f) => f.type?.startsWith("image/"));
  const files = m.attachments.filter((f) => !f.type?.startsWith("image/"));
  const close = () => setMenu("");

  async function saveEdit() {
    const body = draft.trim();
    if (!body || body === m.body) return actions.setEditing(null);
    setSaving(true);
    try {
      await actions.edit(m, body);
      actions.setEditing(null);
    } finally {
      setSaving(false);
    }
  }

  const mentioned = m.mentions.includes(meId);
  const assigned = (m.metadata.workItemIds?.length || 0) > 0;
  if (m.messageType === "system")
    return (
      <article id={`msg-${m.id}`} className={`wc-msg wc-system-line${highlighted ? " is-highlighted" : ""}`}>
        <div className="wc-gutter">
          <time className="wc-hover-time">{time(m.createdAt)}</time>
        </div>
        <p>
          {m.body}
          <time>{time(m.createdAt)}</time>
        </p>
      </article>
    );
  const recalledText =
    m.recalledBy && m.recalledBy !== m.actorName
      ? `Tin nhắn đã bị ${m.recalledBy} thu hồi`
      : mine
        ? "Bạn đã thu hồi một tin nhắn"
        : `${m.actorName} đã thu hồi một tin nhắn`;
  const extraReaders = Math.max(m.readCount - m.readers.slice(0, 5).length, 0);
  return (
    <article
      id={`msg-${m.id}`}
      tabIndex={0}
      className={[
        "wc-msg",
        grouped ? "is-grouped" : "",
        m.pinnedAt ? "is-pinned" : "",
        mentioned ? "is-mentioned" : "",
        highlighted ? "is-highlighted" : "",
        menu ? "has-menu" : "",
      ].join(" ")}
    >
      <div className="wc-gutter">
        {grouped ? <time className="wc-hover-time">{time(m.createdAt)}</time> : <Avatar id={m.actorId} name={m.actorName} />}
      </div>
      <div className="wc-content">
        {!grouped && (
          <header>
            <b>{m.actorName}</b>
            <time title={new Date(m.createdAt).toLocaleString("vi-VN")}>{time(m.createdAt)}</time>
            {m.messageType === "quick_report" && <span className="wc-kind">Báo cáo nhanh</span>}
            {m.pinnedAt && <span className="wc-kind pinned">📌 Đã ghim</span>}
          </header>
        )}
        {m.metadata.quote && !recalled && (
          <button type="button" className="wc-quote" onClick={() => actions.jumpTo(m.metadata.quote!.messageId)}>
            <b>{m.metadata.quote.actorName}</b>
            <span>{m.metadata.quote.excerpt}</span>
          </button>
        )}
        {editing ? (
          <div className="wc-edit">
            <textarea
              ref={editArea}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void saveEdit();
                }
                if (e.key === "Escape") actions.setEditing(null);
              }}
            />
            <div>
              <small>Enter lưu · Esc hủy</small>
              <button type="button" className="ghost" onClick={() => actions.setEditing(null)}>
                Hủy
              </button>
              <button type="button" disabled={saving} onClick={() => void saveEdit()}>
                Lưu
              </button>
            </div>
          </div>
        ) : recalled ? (
          <p className="wc-body is-recalled">⤺ {recalledText}</p>
        ) : (
          m.body && (
            <p className="wc-body">
              <RichText body={m.body} names={names} meName={meName} onTag={actions.filterTag} />
              {m.editedAt && <small className="wc-edited"> (đã sửa)</small>}
            </p>
          )
        )}
        {images.length > 0 && (
          <div className="wc-images">
            {images.map((file) => (
              <ImageAttachment key={file.id} file={file} onOpen={() => actions.preview(file, m)} />
            ))}
          </div>
        )}
        {files.length > 0 && (
          <div className="wc-files">
            {files.map((file) => (
              <FileAttachment key={file.id} file={file} onOpen={() => actions.preview(file, m)} />
            ))}
          </div>
        )}
        {labels.length > 0 && (
          <div className="wc-labels">
            {labels.map((key) => {
              const info = labelInfo(key);
              return (
                <button
                  key={key}
                  type="button"
                  className="wc-label"
                  style={{ ["--c" as string]: info?.color }}
                  title="Lọc tin có nhãn này"
                  onClick={() => actions.filterTag(key)}
                >
                  {info?.label || key}
                </button>
              );
            })}
          </div>
        )}
        {assigned && !recalled && <WorkCards messageId={m.id} />}
        {m.metadata.kind === "ops_card" && m.metadata.card && !recalled && <OpsCardView card={m.metadata.card} />}
        {m.metadata.kind === "meeting" && m.metadata.meetingId && !recalled && <MeetingCard meetingId={m.metadata.meetingId} />}
        {m.metadata.progressImport && !recalled && <ProgressCard messageId={m.id} />}
        {(m.reactions.length > 0 || (!inThread && m.replyCount > 0)) && (
          <div className="wc-footer">
            {m.reactions.map((r) => (
              <button
                key={r.emoji}
                type="button"
                className={`wc-reaction${r.mine ? " is-mine" : ""}`}
                title={r.names.join(", ")}
                disabled={recalled}
                onClick={() => actions.react(m, r.emoji)}
              >
                {r.emoji} <span>{r.count}</span>
              </button>
            ))}
            {!inThread && m.replyCount > 0 && actions.openThread && (
              <button type="button" className="wc-thread-link" onClick={() => actions.openThread!(m)}>
                💬 {m.replyCount} trả lời
              </button>
            )}
          </div>
        )}
        {showSeen && mine && !recalled && (
          <div className="wc-seen">
            <button
              ref={seenBtn}
              type="button"
              title="Xem ai đã xem"
              onClick={() => setMenu(menu === "seen" ? "" : "seen")}
            >
              {m.readCount > 0 ? (
                <>
                  <span>Đã xem</span>
                  {m.readers.slice(0, 5).map((r) => (
                    <Avatar key={r.id} id={r.id} name={r.name} size="xxs" />
                  ))}
                  {extraReaders > 0 && <small>+{extraReaders}</small>}
                </>
              ) : (
                <span>✓ Đã gửi</span>
              )}
            </button>
            {menu === "seen" && <ReadersPopover message={m} anchor={seenBtn} onClose={close} />}
          </div>
        )}
      </div>
      {!recalled && !editing && (
        <div className="wc-toolbar" role="toolbar" aria-label="Thao tác tin nhắn">
          {QUICK_REACTIONS.map((emoji) => (
            <button key={emoji} type="button" title={`Thả ${emoji}`} onClick={() => actions.react(m, emoji)}>
              {emoji}
            </button>
          ))}
          <button ref={reactBtn} type="button" title="Thêm cảm xúc" onClick={() => setMenu(menu === "react" ? "" : "react")}>
            ☺︎+
          </button>
          {!inThread && actions.openThread && (
            <button type="button" title="Trả lời theo luồng" onClick={() => actions.openThread!(m)}>
              💬
            </button>
          )}
          {canWrite && (
            <button type="button" title="Trích dẫn trả lời" onClick={() => actions.quote(m)}>
              ↩
            </button>
          )}
          {canImportProgress && m.messageType === "message" && !m.metadata.progressImport && !m.metadata.source && /\d/.test(m.body) && (
            <button type="button" title="Nhập tiến độ từ báo cáo này" onClick={() => actions.importProgress(m)}>
              📈
            </button>
          )}
          {canAssign && m.messageType === "message" && !assigned && (
            <button type="button" title="Giao việc từ tin này" onClick={() => actions.assign(m)}>
              📋
            </button>
          )}
          {canWrite && (
            <button ref={labelBtn} type="button" title="Gắn nhãn" onClick={() => setMenu(menu === "label" ? "" : "label")}>
              🏷
            </button>
          )}
          <button ref={moreBtn} type="button" title="Thêm" onClick={() => setMenu(menu === "more" ? "" : "more")}>
            ⋯
          </button>
          {menu === "react" && (
            <Popover anchor={reactBtn} onClose={close} className="wc-react-pop">
              {REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    actions.react(m, emoji);
                    close();
                  }}
                >
                  {emoji}
                </button>
              ))}
            </Popover>
          )}
          {menu === "label" && (
            <Popover anchor={labelBtn} onClose={close} className="wc-menu">
              <span className="wc-menu-title">Gắn nhãn tin nhắn</span>
              {LABELS.map((label) => {
                const on = labels.includes(label.key);
                return (
                  <button
                    key={label.key}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={on}
                    onClick={() =>
                      actions.setLabels(m, on ? labels.filter((k) => k !== label.key) : [...labels, label.key])
                    }
                  >
                    <span className="wc-dot" style={{ background: label.color }} />
                    {label.label}
                    {on && <span className="wc-check">✓</span>}
                  </button>
                );
              })}
            </Popover>
          )}
          {menu === "readers" && <ReadersPopover message={m} anchor={moreBtn} onClose={close} />}
          {menu === "more" && (
            <Popover anchor={moreBtn} onClose={close} className="wc-menu">
              <button type="button" onClick={() => setMenu("readers")}>
                👁 Ai đã xem ({m.readCount})
              </button>
              {(mine || canManage) && (
                <button type="button" onClick={() => (actions.pin(m), close())}>
                  📌 {m.pinnedAt ? "Bỏ ghim" : "Ghim tin"}
                </button>
              )}
              {mine && (
                <button type="button" onClick={() => (actions.setEditing(m.id), close())}>
                  ✏️ Sửa tin
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(m.body).catch(() => undefined);
                  close();
                }}
              >
                📋 Sao chép nội dung
              </button>
              {m.editedAt && (
                <button type="button" onClick={() => (actions.history(m), close())}>
                  🕘 Lịch sử chỉnh sửa
                </button>
              )}
              <button type="button" onClick={() => (actions.hide(m), close())}>
                🙈 Xóa ở phía tôi
              </button>
              {(mine || canManage) && (
                <button type="button" className="danger" onClick={() => (actions.recall(m), close())}>
                  ⤺ Thu hồi với mọi người
                </button>
              )}
            </Popover>
          )}
        </div>
      )}
    </article>
  );
});
