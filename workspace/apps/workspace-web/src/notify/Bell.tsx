import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api, type AppNotification } from "../api";
import { openLink } from "../links";
import { navigate } from "../route";
import { relativeTime } from "../today/shared";
import { ComposeDialog } from "./ComposeDialog";

const PRIORITY: Record<string, string> = { urgent: "Khẩn", important: "Quan trọng" };

// Chuông thông báo dùng chung với web QLDA: đọc ở đâu cũng đánh dấu đã đọc ở cả hai nơi.
// canCompose: Admin/BLĐ/PM (hoặc Leader đang là PM dự án) có nút "Soạn" để gửi thông báo.
export function Bell({ role = "", canCompose = false }: { role?: string; canCompose?: boolean }) {
  const [composing, setComposing] = useState(false);
  const [sent, setSent] = useState("");
  const [count, setCount] = useState(0);
  const [items, setItems] = useState<AppNotification[]>();
  const [open, setOpen] = useState(false);
  const refreshCount = useCallback(() => {
    api
      .unreadNotifications()
      .then((r) => setCount(r.count))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    refreshCount();
    const timer = window.setInterval(refreshCount, 60_000);
    window.addEventListener("focus", refreshCount);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshCount);
    };
  }, [refreshCount]);
  function toggle() {
    const next = !open;
    setOpen(next);
    if (next)
      api
        .notifications()
        .then(setItems)
        .catch(() => setItems([]));
  }
  async function openItem(item: AppNotification) {
    setOpen(false);
    if (!item.read) {
      await api.readNotification(item.id).catch(() => undefined);
      refreshCount();
    }
    if (item.link) openLink(item.link, navigate);
  }
  async function readAll() {
    await api.readAllNotifications().catch(() => undefined);
    setItems((list) => list?.map((n) => ({ ...n, read: true })));
    setCount(0);
  }
  useEffect(() => {
    if (!sent) return;
    const t = window.setTimeout(() => setSent(""), 5000);
    return () => window.clearTimeout(t);
  }, [sent]);
  return (
    <div className="bell-wrap">
      <button type="button" className="bell" aria-label={`Thông báo${count ? `, ${count} chưa đọc` : ""}`} aria-expanded={open} onClick={toggle}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {count > 0 && <b>{count > 99 ? "99+" : count}</b>}
      </button>
      {open && (
        <>
          <div className="actor-scrim" onClick={() => setOpen(false)} />
          <div className="bell-panel" role="dialog" aria-label="Thông báo">
            <header>
              <strong>Thông báo</strong>
              <span className="bell-actions">
                {count > 0 && (
                  <button type="button" onClick={() => void readAll()}>
                    Đánh dấu đã đọc hết
                  </button>
                )}
                {canCompose && (
                  <button
                    type="button"
                    className="bell-compose"
                    onClick={() => {
                      setOpen(false);
                      setComposing(true);
                    }}
                  >
                    ✎ Soạn
                  </button>
                )}
              </span>
            </header>
            {!items && <p className="bell-empty">Đang tải…</p>}
            {items && !items.length && <p className="bell-empty">Chưa có thông báo.</p>}
            {items?.map((item) => (
              <button key={item.id} type="button" className={`bell-item${item.read ? "" : " is-unread"}`} onClick={() => void openItem(item)}>
                <span>
                  {PRIORITY[item.priority] && <em className={`bell-pri pri-${item.priority}`}>{PRIORITY[item.priority]}</em>}
                  <strong>{item.title}</strong>
                </span>
                {item.body && <small>{item.body}</small>}
                <small className="bell-meta">
                  {item.createdByName ? `${item.createdByName} · ` : ""}
                  {relativeTime(item.createdAt)}
                </small>
              </button>
            ))}
          </div>
        </>
      )}
      {/* Vẽ ra body: thanh đầu trang (.top, sticky z-index 20) tạo lớp xếp chồng riêng nên hộp
          thoại bên trong sẽ nằm dưới thanh điều hướng dưới (z-index 40) trên điện thoại. */}
      {composing &&
        createPortal(
          <ComposeDialog
            role={role}
            onClose={() => setComposing(false)}
            onSent={(message) => {
              setComposing(false);
              setSent(message);
            }}
          />,
          document.body,
        )}
      {sent && (
        <output className="bell-sent" role="status">
          {sent}
        </output>
      )}
    </div>
  );
}
