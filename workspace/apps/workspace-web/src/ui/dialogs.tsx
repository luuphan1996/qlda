import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "../cost/cost.css";
import "./dialogs.css";

// Hộp xác nhận / nhập lý do dùng chung, thay window.confirm/prompt của trình duyệt (xấu, khác nhau
// từng máy, khó dùng trên điện thoại). Gọi như hàm: `if (!(await confirmAction("Xoá…"))) return;`,
// `const reason = await askText("Nhập lý do…", { defaultValue: "…" })` ("" khi huỷ).
export type AskField = { key: string; label: string; defaultValue?: string; required?: boolean; placeholder?: string; multiline?: boolean };
type Request = {
  id: number;
  title: string;
  message: string;
  ok: string;
  danger: boolean;
  fields: AskField[];
  resolve: (value: Record<string, string> | null) => void;
};

let seq = 0;
let push: ((r: Request) => void) | null = null;
const pending: Request[] = [];

function open(r: Omit<Request, "id" | "resolve">) {
  return new Promise<Record<string, string> | null>((resolve) => {
    const req = { ...r, id: ++seq, resolve };
    if (push) push(req);
    else pending.push(req);
  });
}

// Câu hỏi có "xóa/hủy/khôi phục…" thì nút đồng ý tô đỏ để người dùng biết là thao tác khó hoàn tác.
const DANGER = /\b(xóa|xoá|hủy|huỷ|khôi phục|ghi đè|khóa|báo hỏng)\b/i;
function split(question: string) {
  // "Xóa tài liệu X? Nhập lý do:" → tiêu đề "Xóa tài liệu X?", nhãn ô "Lý do".
  const m = /^(.*?[?.!])\s*(Nhập\s+)?(.+?):?\s*$/s.exec(question.trim());
  if (m && m[1].length < question.trim().length) return { title: m[1].trim(), label: capitalize(m[3].trim().replace(/:$/, "")) };
  return { title: question.trim().replace(/:$/, ""), label: "" };
}
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export async function confirmAction(message: string, opts: { title?: string; ok?: string; danger?: boolean } = {}) {
  const lines = message.split(/\n+/);
  const title = opts.title || (lines.length > 1 || message.length > 90 ? "Xác nhận thao tác" : message);
  const body = title === message ? "" : message;
  const result = await open({ title, message: body, ok: opts.ok || "Đồng ý", danger: opts.danger ?? DANGER.test(message), fields: [] });
  return result !== null;
}

// Nút đồng ý ghi đúng hành động khi câu hỏi bắt đầu bằng động từ ("Xóa tài liệu…?" → "Xóa").
const VERB = /^(Mở khóa|Xóa|Xoá|Hủy|Huỷ|Khóa|Báo hỏng|Khôi phục|Duyệt|Từ chối|Trả|Chuyển)(?=\s)/;
const verbOf = (title: string) => VERB.exec(title)?.[1] || "";

export async function askText(question: string, opts: { defaultValue?: string; required?: boolean; label?: string; ok?: string; danger?: boolean; placeholder?: string } = {}) {
  const { title, label } = split(question);
  const result = await open({
    title,
    message: "",
    ok: opts.ok || verbOf(title) || "Xác nhận",
    danger: opts.danger ?? DANGER.test(question),
    fields: [{ key: "value", label: opts.label || label || "Nội dung", defaultValue: opts.defaultValue || "", required: opts.required ?? true, placeholder: opts.placeholder, multiline: true }],
  });
  return result ? result.value.trim() : "";
}

// Nhiều ô trong một hộp (vd. trả thiết bị: lý do + tình trạng). Trả null khi huỷ.
export function askFields(title: string, fields: AskField[], opts: { message?: string; ok?: string; danger?: boolean } = {}) {
  return open({ title, message: opts.message || "", ok: opts.ok || verbOf(title) || "Xác nhận", danger: opts.danger ?? DANGER.test(title), fields });
}

// Esc đóng hộp thoại trên cùng cho MỌI màn: trước đây chỉ vài hộp thoại tự bắt Esc, còn lại
// (đề nghị chi phí, nhân sự, thiết bị…) phải bấm ×. Đóng bằng chính nút ×/Hủy của hộp thoại
// để đi đúng đường đóng của nó. Form đã sửa thì hỏi trước để không mất dữ liệu đang nhập.
const CLOSE_TEXT = /^(Hủy|Huỷ|Đóng|×|✕)$/;
// Hộp thoại tự xử lý Esc (hộp hỏi lý do, soạn thông báo, xem tệp): không đóng chồng lần nữa.
const SELF_ESC = ".ui-ask-backdrop, .nt-compose";
export function topDialogClose(doc: Document = document) {
  if (doc.querySelector(".wc-viewer")) return null;
  const top = [...doc.querySelectorAll<HTMLElement>(".modal-backdrop")].at(-1);
  if (!top || top.matches(SELF_ESC) || top.querySelector(SELF_ESC)) return null;
  const close =
    top.querySelector<HTMLElement>('.cr-close, button[aria-label="Đóng"]') ||
    [...top.querySelectorAll<HTMLButtonElement>("button")].find((b) => CLOSE_TEXT.test((b.textContent || "").trim())) ||
    null;
  return close ? { top, close } : null;
}
function useEscCloses() {
  useEffect(() => {
    const markDirty = (e: Event) => (e.target as HTMLElement | null)?.closest?.(".modal-backdrop")?.setAttribute("data-dirty", "1");
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const hit = topDialogClose();
      if (!hit) return;
      e.preventDefault();
      if (hit.top.dataset.dirty !== "1") return hit.close.click();
      void confirmAction("Đóng hộp thoại và bỏ các thay đổi chưa lưu?", { title: "Bỏ thay đổi chưa lưu?", ok: "Bỏ thay đổi", danger: true }).then(
        (ok) => ok && hit.close.click(),
      );
    };
    document.addEventListener("input", markDirty, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("input", markDirty, true);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
}

export function DialogHost() {
  const [queue, setQueue] = useState<Request[]>([]);
  useEscCloses();
  useEffect(() => {
    push = (r) => setQueue((q) => [...q, r]);
    if (pending.length) setQueue((q) => [...q, ...pending.splice(0)]);
    return () => {
      push = null;
    };
  }, []);
  const current = queue[0];
  if (!current) return null;
  const done = (value: Record<string, string> | null) => {
    current.resolve(value);
    setQueue((q) => q.slice(1));
  };
  return createPortal(<AskDialog key={current.id} req={current} onDone={done} />, document.body);
}

function AskDialog({ req, onDone }: { req: Request; onDone: (v: Record<string, string> | null) => void }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(req.fields.map((f) => [f.key, f.defaultValue || ""])));
  const [error, setError] = useState("");
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!req.fields.length) okRef.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onDone(null);
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [req, onDone]);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const missing = req.fields.find((f) => f.required !== false && !String(values[f.key] || "").trim());
    if (missing) return setError(`Vui lòng nhập ${missing.label.toLowerCase()}.`);
    onDone(values);
  }
  return (
    <div className="modal-backdrop ui-ask-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onDone(null)}>
      <form className="ui-ask" role="alertdialog" aria-modal="true" aria-labelledby={`ui-ask-${req.id}`} onSubmit={submit}>
        <header>
          <h2 id={`ui-ask-${req.id}`}>{req.title}</h2>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={() => onDone(null)}>
            ×
          </button>
        </header>
        {req.message && <p className="ui-ask-msg">{req.message}</p>}
        {req.fields.map((f, i) => (
          <label key={f.key} className="cr-field">
            <span>
              {f.label}
              {f.required === false && <small> (không bắt buộc)</small>}
            </span>
            {f.multiline ? (
              <textarea
                rows={2}
                value={values[f.key]}
                placeholder={f.placeholder}
                autoFocus={i === 0}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                onKeyDown={(e) => {
                  // Enter gửi luôn (lý do thường một dòng); Shift+Enter xuống dòng.
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
            ) : (
              <input value={values[f.key]} placeholder={f.placeholder} autoFocus={i === 0} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
            )}
          </label>
        ))}
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={() => onDone(null)}>
            Hủy
          </button>
          <button ref={okRef} className={`cr-btn${req.danger ? " danger" : ""}`} data-ui-ok>
            {req.ok}
          </button>
        </footer>
      </form>
    </div>
  );
}
