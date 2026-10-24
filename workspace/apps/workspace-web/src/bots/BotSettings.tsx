import React, { useEffect, useState } from "react";
import { api, type WorkspaceBot } from "../api";
import { OpsBotSettings } from "./OpsBotSettings";

export function BotSettings() {
  const [bots, setBots] = useState<WorkspaceBot[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [form, setForm] = useState({ name: "", basicInstructions: "", basicContext: "", enabled: false, historyEnabled: false, historyLimit: 30 });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.bots().then((items) => {
      setBots(items);
      if (items[0]) setSelectedId(items[0].id);
    }).catch((reason) => setError(reason.message));
  }, []);

  const bot = bots.find((item) => item.id === selectedId);
  useEffect(() => {
    if (!bot) return;
    setForm({
      name: bot.name,
      basicInstructions: bot.basicInstructions,
      basicContext: bot.basicContext,
      enabled: bot.status === "active",
      historyEnabled: bot.historyEnabled,
      historyLimit: bot.historyLimit,
    });
    setNotice("");
    setError("");
  }, [bot?.id]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!bot) return;
    setSaving(true); setNotice(""); setError("");
    try {
      const updated = await api.updateBot(bot.id, form);
      setBots((items) => items.map((item) => item.id === updated.id ? updated : item));
      setNotice("Đã lưu cấu hình bot. Hướng dẫn mới áp dụng từ tin nhắn tiếp theo.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể lưu cấu hình bot.");
    } finally { setSaving(false); }
  }

  return (
    <section className="bot-settings-page">
      <header>
        <span className="eyebrow">QUẢN TRỊ TRỢ LÝ</span>
        <p>Thiết lập cách bot xưng hô, nguyên tắc trả lời và ngữ cảnh nghiệp vụ cơ bản. Không nhập API key hoặc mật khẩu tại đây.</p>
      </header>
      <OpsBotSettings />
      <h3 className="bot-section-title">Trợ lý AI</h3>
      {error && <output className="bot-error">{error}</output>}
      {!bots.length && !error ? <p>Không có bot AI nào trong phạm vi anh được quản lý.</p> : null}
      {bot ? (
        <form className="bot-settings-form" onSubmit={save}>
          <aside className="bot-scope-card">
            <span className={`bot-status ${form.enabled ? "active" : "disabled"}`}>{form.enabled ? "ĐANG HOẠT ĐỘNG" : "ĐANG TẮT"}</span>
            <h3>{bot.name}</h3>
            <dl>
              <div><dt>Dự án</dt><dd>{bot.projectName} · {bot.projectCode}</dd></div>
              <div><dt>Phòng hoạt động</dt><dd>{bot.channelName}</dd></div>
              <div><dt>Cách gọi</dt><dd>{bot.wakeWords.map((word) => `@${word}`).join(", ")}</dd></div>
              <div><dt>Mô hình kết nối</dt><dd>{bot.runtime} {bot.runtimeVersion}</dd></div>
            </dl>
          </aside>
          <div className="bot-fields">
            <label><span>Tên hiển thị</span><input maxLength={80} value={form.name} disabled={!bot.canManage} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label><span>Hướng dẫn cơ bản</span><small>Quy định vai trò, giọng điệu, điều được làm và không được làm.</small><textarea maxLength={4000} rows={8} value={form.basicInstructions} disabled={!bot.canManage} placeholder="Ví dụ: Trả lời ngắn gọn, ưu tiên nêu đầu việc, người phụ trách và thời hạn..." onChange={(e) => setForm({ ...form, basicInstructions: e.target.value })} /><em>{form.basicInstructions.length}/4000</em></label>
            <label><span>Ngữ cảnh cơ bản</span><small>Thông tin ổn định về dự án/phòng ban. Không nhập dữ liệu mật hoặc thông tin cá nhân.</small><textarea maxLength={8000} rows={10} value={form.basicContext} disabled={!bot.canManage} placeholder="Ví dụ: Dự án thuộc phòng TKDA; các nhóm chính gồm khảo sát, sản xuất, QC và bàn giao..." onChange={(e) => setForm({ ...form, basicContext: e.target.value })} /><em>{form.basicContext.length}/8000</em></label>
            <label className="bot-toggle"><input type="checkbox" checked={form.enabled} disabled={!bot.canManage || !bot.providerConfigured} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} /><span>Cho phép bot trả lời khi được gọi tên</span></label>
            <fieldset className="bot-history-settings">
              <legend>Theo dõi trao đổi</legend>
              <label className="bot-toggle"><input type="checkbox" checked={form.historyEnabled} disabled={!bot.canManage} onChange={(e) => setForm({ ...form, historyEnabled: e.target.checked })} /><span>Cho phép đọc lịch sử của phòng được gắn</span></label>
              <label><span>Số tin nhắn gần nhất</span><input type="number" min={5} max={100} value={form.historyLimit} disabled={!bot.canManage || !form.historyEnabled} onChange={(e) => setForm({ ...form, historyLimit: Number(e.target.value) })} /></label>
              <small>Bot chỉ đọc các tin nhắn trước câu gọi bot trong phòng “Trao đổi chung”; không đọc phòng nhóm hoặc dự án khác.</small>
            </fieldset>
            {!bot.providerConfigured && <p className="bot-warning">Chưa có cấu hình nhà cung cấp AI nên chưa thể bật bot.</p>}
            {bot.canManage ? <button disabled={saving || !form.name.trim()}>{saving ? "Đang lưu…" : "Lưu cấu hình"}</button> : <p>Chỉ Admin, BLĐ hoặc PM dự án được sửa cấu hình này.</p>}
            {notice && <output>{notice}</output>}
          </div>
        </form>
      ) : null}
    </section>
  );
}
