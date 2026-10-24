import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Message, Participant, SendPayload } from "../api";
import { Popover } from "./Popover";
import {
  activeMentionIds,
  applyCompletion,
  avatarColor,
  detectTrigger,
  EMOJIS,
  fold,
  initials,
  type Trigger,
} from "./text";

const MAX_FILE = 7 * 1024 * 1024;
const MAX_FILES = 10;

function readDraft(key: string) {
  try {
    return sessionStorage.getItem(`wc.draft.${key}`) || "";
  } catch {
    return "";
  }
}
function writeDraft(key: string, value: string) {
  try {
    if (value) sessionStorage.setItem(`wc.draft.${key}`, value);
    else sessionStorage.removeItem(`wc.draft.${key}`);
  } catch {
    /* bản nháp chỉ là tiện ích, bỏ qua khi trình duyệt chặn storage */
  }
}

type Upload = { key: string; name: string; id?: string; error?: string };
type Suggestion = { key: string; insert: string; label: string; hint?: string; person?: Participant };

export function Composer({
  draftKey,
  placeholder,
  participants,
  meId,
  hashtags,
  quote,
  onClearQuote,
  droppedFiles,
  onDroppedConsumed,
  upload,
  onSend,
  onEditLast,
  onTyping,
  autoFocus,
}: {
  draftKey: string;
  placeholder: string;
  participants: Participant[];
  meId: string;
  hashtags: string[];
  quote?: Message;
  onClearQuote?: () => void;
  droppedFiles?: File[] | null;
  onDroppedConsumed?: () => void;
  upload: (file: File) => Promise<{ id: string; name: string }>;
  onSend: (payload: SendPayload) => Promise<void>;
  onEditLast?: () => void;
  onTyping?: () => void;
  autoFocus?: boolean;
}) {
  // Báo "đang soạn tin" tối đa mỗi 2,5 giây; bên nhận tự tắt sau 6 giây.
  const lastTyping = useRef(0);
  function signalTyping(next: string) {
    if (!onTyping || !next.trim() || Date.now() - lastTyping.current < 2500) return;
    lastTyping.current = Date.now();
    onTyping();
  }
  const [value, setValue] = useState(() => readDraft(draftKey));
  const [picked, setPicked] = useState<Participant[]>([]);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [active, setActive] = useState(0);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const emojiButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setValue(readDraft(draftKey));
    setPicked([]);
    setUploads([]);
    setTrigger(null);
    setError("");
    if (autoFocus) area.current?.focus();
  }, [draftKey]);
  useEffect(() => writeDraft(draftKey, value), [draftKey, value]);
  useEffect(() => {
    if (quote) area.current?.focus();
  }, [quote?.id]);
  useEffect(() => {
    if (droppedFiles?.length) {
      void addFiles(droppedFiles);
      onDroppedConsumed?.();
    }
  }, [droppedFiles]);
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value]);

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!trigger) return [];
    const q = fold(trigger.query);
    if (trigger.kind === "@")
      return participants
        .filter((p) => p.id !== meId)
        .filter((p) => fold(p.name).includes(q) || fold(p.username).includes(q))
        .slice(0, 8)
        .map((p) => ({
          key: p.id,
          insert: `@${p.name}`,
          label: p.name,
          hint: p.username,
          person: p,
        }));
    const found = hashtags.filter((tag) => fold(tag).startsWith(q)).slice(0, 8);
    const typed = trigger.query.toLowerCase();
    if (typed && !found.includes(typed)) found.push(typed);
    return found.map((tag) => ({
      key: tag,
      insert: `#${tag}`,
      label: `#${tag}`,
      hint: hashtags.includes(tag) ? "" : "thẻ mới",
    }));
  }, [trigger, participants, hashtags, meId]);

  function syncTrigger(el: HTMLTextAreaElement) {
    const next = detectTrigger(el.value, el.selectionStart ?? el.value.length);
    setTrigger(next);
    setActive(0);
  }

  function setCaret(position: number) {
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(position, position);
    });
  }

  function choose(item: Suggestion) {
    const el = area.current;
    if (!el || !trigger) return;
    const result = applyCompletion(value, trigger, el.selectionStart ?? value.length, item.insert);
    setValue(result.value);
    if (item.person)
      setPicked((rows) => (rows.some((r) => r.id === item.person!.id) ? rows : [...rows, item.person!]));
    setTrigger(null);
    setCaret(result.caret);
  }

  function insertAtCaret(text: string, openTrigger = false) {
    const el = area.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const needsSpace = openTrigger && start > 0 && !/\s/.test(value[start - 1]);
    const piece = `${needsSpace ? " " : ""}${text}`;
    const next = value.slice(0, start) + piece + value.slice(end);
    setValue(next);
    const caret = start + piece.length;
    setCaret(caret);
    if (openTrigger) setTrigger(detectTrigger(next, caret));
  }

  function wrap(before: string, after = before) {
    const el = area.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    const selected = value.slice(s, e);
    setValue(value.slice(0, s) + before + selected + after + value.slice(e));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + before.length, e + before.length);
    });
  }

  async function addFiles(files: File[]) {
    setError("");
    const room = MAX_FILES - uploads.length;
    if (files.length > room) setError(`Mỗi tin tối đa ${MAX_FILES} file.`);
    for (const file of files.slice(0, Math.max(room, 0))) {
      const key = `${file.name}-${file.size}-${Math.random()}`;
      if (file.size > MAX_FILE) {
        setUploads((rows) => [...rows, { key, name: file.name, error: "vượt 7MB" }]);
        continue;
      }
      setUploads((rows) => [...rows, { key, name: file.name }]);
      try {
        const saved = await upload(file);
        setUploads((rows) => rows.map((r) => (r.key === key ? { ...r, id: saved.id } : r)));
      } catch (reason) {
        const message = reason instanceof Error ? reason.message : "lỗi tải lên";
        setUploads((rows) => rows.map((r) => (r.key === key ? { ...r, error: message } : r)));
      }
    }
  }

  const pending = uploads.some((u) => !u.id && !u.error);
  const ready = uploads.filter((u) => u.id);
  const canSend = !sending && !pending && (value.trim().length > 0 || ready.length > 0);

  async function send() {
    if (!canSend) return;
    const body = value.trim();
    setSending(true);
    setError("");
    try {
      await onSend({
        body,
        mentions: activeMentionIds(body, picked),
        attachmentIds: ready.map((u) => u.id!),
        quoteMessageId: quote?.id,
      });
      setValue("");
      setPicked([]);
      setUploads([]);
      onClearQuote?.();
      area.current?.focus();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể gửi tin");
    } finally {
      setSending(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (suggestions.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        setActive((i) => (i + step + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        choose(suggestions[active]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setTrigger(null);
        return;
      }
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === "b" || e.key === "i")) {
      e.preventDefault();
      wrap(e.key === "b" ? "**" : "_");
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
      return;
    }
    if (e.key === "ArrowUp" && !value && onEditLast) {
      e.preventDefault();
      onEditLast();
    }
    if (e.key === "Escape" && quote) onClearQuote?.();
  }

  return (
    <div
      className={`wc-composer${dragging ? " is-dragging" : ""}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        e.stopPropagation();
        setDragging(false);
        void addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      {quote && (
        <div className="wc-compose-quote">
          <span>
            Trích dẫn <b>{quote.actorName}</b>: {quote.body.slice(0, 140)}
          </span>
          <button type="button" aria-label="Bỏ trích dẫn" onClick={onClearQuote}>
            ×
          </button>
        </div>
      )}
      {uploads.length > 0 && (
        <div className="wc-compose-files">
          {uploads.map((u) => (
            <span key={u.key} className={u.error ? "is-error" : u.id ? "" : "is-loading"}>
              📎 {u.name}
              {u.error ? ` · ${u.error}` : u.id ? "" : " · đang tải…"}
              <button
                type="button"
                aria-label={`Bỏ ${u.name}`}
                onClick={() => setUploads((rows) => rows.filter((r) => r.key !== u.key))}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      {suggestions.length > 0 && (
        <ul className="wc-suggest" role="listbox">
          <li className="wc-suggest-title">
            {trigger?.kind === "@" ? "Nhắc tên thành viên" : "Gắn thẻ chủ đề"}
          </li>
          {suggestions.map((item, index) => (
            <li
              key={item.key}
              role="option"
              aria-selected={index === active}
              className={index === active ? "is-active" : ""}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(item);
              }}
              onMouseEnter={() => setActive(index)}
            >
              {item.person && (
                <span className="wc-avatar xs" style={{ background: avatarColor(item.person.id) }}>
                  {initials(item.person.name)}
                </span>
              )}
              <b>{item.label}</b>
              {item.hint && <small>{item.hint}</small>}
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={area}
        rows={1}
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => {
          setValue(e.target.value);
          syncTrigger(e.target);
          signalTyping(e.target.value);
        }}
        onClick={(e) => syncTrigger(e.currentTarget)}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") syncTrigger(e.currentTarget);
        }}
        onBlur={() => setTimeout(() => setTrigger(null), 120)}
        onPaste={(e) => {
          const files = Array.from(e.clipboardData.files);
          if (files.length) {
            e.preventDefault();
            void addFiles(files);
          }
        }}
      />
      <div className="wc-compose-bar">
        <div className="wc-tools">
          <button type="button" className="wc-format" title="In đậm (Ctrl+B)" onClick={() => wrap("**")}>
            <b>B</b>
          </button>
          <button type="button" className="wc-format" title="In nghiêng (Ctrl+I)" onClick={() => wrap("_")}>
            <i>I</i>
          </button>
          <button type="button" className="wc-format" title="Mã" onClick={() => wrap("`")}>
            {"</>"}
          </button>
          <span className="wc-sep wc-format" />
          <button type="button" title="Nhắc tên (@)" onClick={() => insertAtCaret("@", true)}>
            @
          </button>
          <button type="button" title="Gắn thẻ chủ đề (#)" onClick={() => insertAtCaret("#", true)}>
            #
          </button>
          <button
            ref={emojiButton}
            type="button"
            title="Biểu tượng cảm xúc"
            aria-expanded={emojiOpen}
            onClick={() => setEmojiOpen((v) => !v)}
          >
            😊
          </button>
          <label className="wc-file" title="Đính kèm file (tối đa 7MB, hoặc kéo-thả / dán)">
            📎
            <input
              type="file"
              multiple
              accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip"
              onChange={(e) => {
                void addFiles(Array.from(e.target.files || []));
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <span className="wc-hint">Enter gửi · Shift+Enter xuống dòng</span>
        <button type="button" className="wc-send" disabled={!canSend} onClick={() => void send()}>
          {sending ? "Đang gửi…" : "Gửi"}
        </button>
      </div>
      {emojiOpen && (
        <Popover anchor={emojiButton} onClose={() => setEmojiOpen(false)} className="wc-emoji-grid">
          {EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                insertAtCaret(emoji);
                setEmojiOpen(false);
              }}
            >
              {emoji}
            </button>
          ))}
        </Popover>
      )}
      {error && <output className="wc-compose-error">{error}</output>}
    </div>
  );
}
