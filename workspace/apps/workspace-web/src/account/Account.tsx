import React, { useEffect, useState } from "react";
import { api, type Me } from "../api";

// Đổi mật khẩu: dùng chung cho màn bắt buộc (tài khoản mới/được đặt lại) và hộp thoại tài khoản.
// identity-service giữ phiên hiện tại, thu hồi các phiên khác sau khi đổi.
function PasswordForm({ userId, onDone }: { userId: string; onDone: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (next !== again) return setError("Mật khẩu nhập lại không khớp.");
    if (next === current) return setError("Mật khẩu mới phải khác mật khẩu hiện tại.");
    setBusy(true);
    try {
      await api.changePassword(userId, current, next);
      onDone();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không đổi được mật khẩu");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="acc-form" onSubmit={submit}>
      <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="Mật khẩu hiện tại" autoComplete="current-password" required />
      <input type="password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="Mật khẩu mới" autoComplete="new-password" required />
      <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} placeholder="Nhập lại mật khẩu mới" autoComplete="new-password" required />
      {error && <output>{error}</output>}
      <button disabled={busy}>{busy ? "Đang đổi…" : "Đổi mật khẩu"}</button>
    </form>
  );
}

export function ForcedPasswordChange({ me, onLogout }: { me: Me; onLogout: () => void }) {
  return (
    <main className="center">
      <div className="login">
        <span className="pilot">PHÒNG TRIỂN KHAI DỰ ÁN</span>
        <h1>Đổi mật khẩu</h1>
        <p>
          Chào {me.fullName || me.username}. Tài khoản của bạn vừa được tạo hoặc đặt lại mật khẩu, cần đổi mật khẩu trước khi dùng Workspace.
        </p>
        <PasswordForm userId={me.id} onDone={() => location.reload()} />
        <button type="button" className="secondary" onClick={onLogout}>
          Đăng xuất
        </button>
      </div>
    </main>
  );
}

export function AccountDialog({ onClose }: { onClose: () => void }) {
  const [me, setMe] = useState<Me>();
  const [form, setForm] = useState({ fullName: "", email: "", phone: "", note: "" });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    api
      .me()
      .then((data) => {
        setMe(data);
        setForm({ fullName: data.fullName || "", email: data.email || "", phone: data.phone || "", note: data.note || "" });
      })
      .catch((reason) => setError(reason.message));
  }, []);
  const field = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value });
  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!me) return;
    setError("");
    setMessage("");
    try {
      setMe(await api.updateProfile(me.id, form));
      setMessage("Đã lưu hồ sơ.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được hồ sơ");
    }
  }
  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div className="login acc-dialog" role="dialog" aria-label="Tài khoản của tôi" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Tài khoản của tôi</h2>
          <button type="button" className="secondary" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        {!me && !error && <p>Đang tải…</p>}
        {me && (
          <>
            <form className="acc-form" onSubmit={saveProfile}>
              <small>Tên đăng nhập: {me.username}</small>
              <input value={form.fullName} onChange={field("fullName")} placeholder="Họ tên" required />
              <input type="email" value={form.email} onChange={field("email")} placeholder="Email" required />
              <input value={form.phone} onChange={field("phone")} placeholder="Số điện thoại" />
              <input value={form.note} onChange={field("note")} placeholder="Ghi chú" />
              <button>Lưu hồ sơ</button>
            </form>
            <h3>Đổi mật khẩu</h3>
            <PasswordForm userId={me.id} onDone={() => setMessage("Đã đổi mật khẩu. Các phiên đăng nhập khác đã bị đăng xuất.")} />
          </>
        )}
        {message && <p className="acc-ok">{message}</p>}
        {error && <output>{error}</output>}
      </div>
    </div>
  );
}
