import React, { useCallback, useEffect, useState } from "react";
import { askText, confirmAction } from "../ui/dialogs";
import { api, type Bootstrap } from "../api";
import "../cost/cost.css";
import "../field/field.css";
import "../assets/assets.css";
import {
  backupAge,
  banner,
  canRestoreBackup,
  controlsDisabled,
  isRestoring,
  isRunning,
  restoreConfirmation,
  restoreError,
  shouldPoll,
  snapshotBytes,
  storageBytes,
  type BackupStatus,
} from "./model";
import "./settings.css";

const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const ask = (question: string, fallback: string) => askText(question, { defaultValue: fallback });
const dateTime = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("vi-VN") : "");

// Cấu hình hệ thống — thay màn #/settings của QLDA: trạng thái sao lưu, chạy ngay, kiểm tra
// snapshot, khôi phục (chỉ Admin, xác thực lại mật khẩu + gõ xác nhận như QLDA).
export function SettingsPage({ boot }: { boot: Bootstrap }) {
  const role = boot.actor.role;
  const [data, setData] = useState<BackupStatus>();
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [restoring, setRestoring] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await api.backupStatus());
      setLoadError("");
    } catch (e) {
      setLoadError(errText(e, "Không tải được trạng thái backup"));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!shouldPoll(data)) return;
    const t = window.setTimeout(() => void load(), 2000);
    return () => window.clearTimeout(t);
  }, [data, load]);

  async function act(key: string, fn: () => Promise<string>) {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      setNotice(await fn());
      await load();
    } catch (e) {
      setError(errText(e, "Thao tác thất bại"));
    } finally {
      setBusy("");
    }
  }
  const run = async () => {
    const reason = await ask("Chạy một snapshot đầy đủ ngay bây giờ? Nhập lý do:", "Backup bổ sung ngoài lịch tự động 21:00");
    if (reason)
      void act("run", async () => {
        await api.runBackup(reason);
        return "Đã bắt đầu backup. Trạng thái sẽ tự cập nhật.";
      });
  };
  const verify = (snapshot: string) =>
    act(`verify:${snapshot}`, async () => {
      const result = await api.verifyBackup(snapshot);
      return result.output || "Snapshot hợp lệ.";
    });
  async function startRestore(snapshot: string) {
    // Như QLDA: kiểm tra snapshot trước, hỏi xác nhận, rồi mới mở form xác thực.
    setBusy(`verify:${snapshot}`);
    setError("");
    setNotice("");
    try {
      const result = await api.verifyBackup(snapshot);
      setNotice(result.output || "Snapshot hợp lệ.");
    } catch (e) {
      setError(errText(e, "Snapshot không hợp lệ"));
      return;
    } finally {
      setBusy("");
    }
    if (!(await confirmAction(`Khôi phục ${snapshot} sẽ thay thế CSDL và tệp vận hành hiện tại. Hệ thống có thể gián đoạn vài phút. Tiếp tục?`, { title: `Khôi phục snapshot ${snapshot}?`, ok: "Tiếp tục", danger: true }))) return;
    setRestoring(snapshot);
  }

  if (!data)
    return (
      <section className="fd-page sy-page">
        {loadError ? <output className="cr-error">Không tải được trạng thái backup: {loadError}</output> : <p className="cr-muted">Đang tải trạng thái…</p>}
      </section>
    );
  const b = banner(data);
  const disabled = controlsDisabled(data);
  const canRestore = canRestoreBackup(role);
  const snapshots = data.snapshots || [];
  const storage = data.storage || {};

  return (
    <section className="fd-page eq-page sy-page">
      <header className="as-head">
        <div>
          <small>Hạ tầng dữ liệu</small>
          <p>Sao lưu PostgreSQL và tệp vận hành (uploads, exports, events) lên NAS, kèm bản sao thứ hai.</p>
        </div>
        <div className="as-head-actions">
          <button type="button" className="cr-btn ghost" disabled={Boolean(busy)} onClick={() => void act("refresh", async () => "Đã làm mới trạng thái.")}>
            ↻ Làm mới
          </button>
          <button type="button" className="cr-btn ghost" disabled={disabled || !data.latest || Boolean(busy)} onClick={() => void verify("latest")}>
            {busy === "verify:latest" ? "Đang kiểm tra…" : "✓ Kiểm tra"}
          </button>
          <button type="button" className="cr-btn" disabled={disabled || Boolean(busy)} onClick={run}>
            {isRunning(data) ? "Đang chạy…" : "▶ Chạy ngay"}
          </button>
        </div>
      </header>
      {loadError && <output className="cr-error">Không tải được trạng thái backup: {loadError}</output>}
      {error && <output className="cr-error">{error}</output>}
      {notice && <output key={notice} className="pj-staff-notice">{notice}</output>}

      <div className={`sy-banner is-${b.tone}`} role="status">
        <span aria-hidden />
        <div>
          <b>{b.title}</b>
          <small>{b.detail}</small>
        </div>
      </div>

      <div className="eq-kpis sy-kpis">
        <article>
          <span>Lần thành công cuối</span>
          <b>{dateTime(data.lastSuccess?.timestamp) || "Chưa có"}</b>
          <small>{backupAge(data.ageSeconds)}</small>
        </article>
        <article>
          <span>Snapshot hiện tại</span>
          <b>{data.latest?.snapshot || "Chưa có"}</b>
          <small>{Number(data.snapshotCount || 0)} snapshot thành công</small>
        </article>
        <article>
          <span>Dung lượng NAS còn lại</span>
          <b>{storageBytes(storage.availableBytes)}</b>
          <small>{storage.copyMode === "hardlink" ? "Tối ưu bằng hardlink" : "Sao chép đầy đủ"}</small>
        </article>
        <article>
          <span>Retention</span>
          <b>{Number(data.retention?.keepSuccessful || 7)} bản</b>
          <small>Không tự xóa dưới {Number(data.retention?.minimumSuccessful || 5)} bản</small>
        </article>
      </div>

      <section className="sy-card">
        <div className="sy-card-head">
          <div>
            <small>Lịch tự động</small>
            <h3>{data.automatic?.localTime || "21:00"} hằng ngày</h3>
          </div>
          <i className={data.automatic?.enabled ? "ok" : "warn"}>{data.automatic?.enabled ? "Đang bật" : "Đã tắt"}</i>
        </div>
        <dl className="sy-config">
          <div>
            <dt>Timezone</dt>
            <dd>{data.automatic?.timezone || "Asia/Ho_Chi_Minh"}</dd>
          </div>
          <div>
            <dt>Biểu thức cron</dt>
            <dd>{data.automatic?.schedule || "0 21 * * *"}</dd>
          </div>
          <div>
            <dt>Phạm vi</dt>
            <dd>PostgreSQL, uploads, exports, events</dd>
          </div>
          <div>
            <dt>Vị trí lưu</dt>
            <dd>{storage.root || "--"}</dd>
          </div>
          <div>
            <dt>Bản sao thứ hai</dt>
            <dd>{storage.localReplicaLatest ? `${storage.localReplicaRoot} · ${storage.localReplicaLatest}` : storage.localReplicaRoot || "--"}</dd>
          </div>
        </dl>
      </section>

      {storage.permissionStatus === "nas-forced-permissions" && (
        <output className="cr-error sy-alert">
          <b>NAS chưa khóa quyền đọc theo tài khoản.</b> NAS đang áp dụng quyền 755. Cần cấu hình ACL phía Synology.
        </output>
      )}

      <section className="sy-card">
        <div className="sy-card-head">
          <div>
            <small>Lịch sử gần nhất</small>
            <h3>Snapshot đã xác thực</h3>
          </div>
        </div>
        <ul className="eq-list sy-history">
          {snapshots.map((item, index) => (
            <li key={item.snapshot}>
              <span className="eq-main">
                <b>
                  {item.snapshot}
                  {index === 0 && <i className="sy-latest">Mới nhất</i>}
                </b>
                <small>{dateTime(item.createdAt) || "Chưa rõ thời gian"}</small>
                <small>
                  {storageBytes(snapshotBytes(item))} · Checksum {item.checksum === "success" ? "hợp lệ" : item.checksum || "--"} · {item.copyMode === "hardlink" ? "Hardlink" : "Đầy đủ"}
                </small>
              </span>
              <span className="eq-side">
                <span className="eq-row-actions">
                  <button type="button" disabled={disabled || Boolean(busy)} onClick={() => void verify(item.snapshot)}>
                    {busy === `verify:${item.snapshot}` ? "Đang kiểm tra…" : "Kiểm tra"}
                  </button>
                  {canRestore && (
                    <button type="button" className="danger" disabled={disabled || !data.restoreControlsAvailable || Boolean(busy)} onClick={() => void startRestore(item.snapshot)}>
                      Khôi phục
                    </button>
                  )}
                </span>
              </span>
            </li>
          ))}
          {!snapshots.length && <li className="fd-empty">Chưa có snapshot. Hệ thống chưa ghi nhận bản backup thành công.</li>}
        </ul>
      </section>

      {restoring && (
        <RestoreDialog
          snapshot={restoring}
          onClose={() => setRestoring("")}
          onStarted={() => {
            setRestoring("");
            setError("");
            setNotice("Đã bắt đầu khôi phục. Hệ thống sẽ yêu cầu đăng nhập lại khi hoàn tất.");
            void load();
          }}
        />
      )}
      {isRestoring(data) && <p className="cr-muted">Đang khôi phục: các thao tác sao lưu tạm khóa cho tới khi xong.</p>}
    </section>
  );
}

function RestoreDialog({ snapshot, onClose, onStarted }: { snapshot: string; onClose: () => void; onStarted: () => void }) {
  const [form, setForm] = useState({ password: "", reason: "", confirmation: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });
  const confirmation = restoreConfirmation(snapshot);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = restoreError(snapshot, form);
    if (problem) return setError(problem);
    setBusy(true);
    setError("Đang xác thực lại tài khoản…");
    try {
      await api.reauth(form.password);
    } catch (reason) {
      setBusy(false);
      return setError(errText(reason, "Mật khẩu không đúng."));
    }
    try {
      await api.restoreBackup({ snapshot, reason: form.reason.trim(), confirmation: form.confirmation.trim() });
      onStarted();
    } catch (reason) {
      setError(errText(reason, "Không bắt đầu được khôi phục"));
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form" onSubmit={submit} autoComplete="off" aria-label="Xác nhận khôi phục dữ liệu">
        <header>
          <div>
            <small>Khôi phục dữ liệu</small>
            <h2>Snapshot {snapshot}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <p className="cr-muted">Hệ thống sẽ tự backup trạng thái hiện tại, tạm dừng dịch vụ, khôi phục dữ liệu và thu hồi toàn bộ phiên đăng nhập.</p>
        <label className="cr-field">
          <span>Mật khẩu Admin hiện tại</span>
          <input type="password" value={form.password} onChange={set("password")} autoComplete="current-password" required autoFocus />
        </label>
        <label className="cr-field">
          <span>Lý do khôi phục</span>
          <textarea rows={3} value={form.reason} onChange={set("reason")} required />
        </label>
        <label className="cr-field">
          <span>
            Nhập chính xác <b>{confirmation}</b>
          </span>
          <input value={form.confirmation} onChange={set("confirmation")} autoComplete="off" required />
        </label>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn danger" disabled={busy}>
            Khôi phục
          </button>
        </footer>
      </form>
    </div>
  );
}
