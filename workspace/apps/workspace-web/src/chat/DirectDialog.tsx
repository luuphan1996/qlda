import { useEffect, useMemo, useState } from "react";
import { api, type WorkspaceUser } from "../api";

const ROLE: Record<string, string> = {
  "department-leadership": "BLĐ",
  "project-admin": "Admin",
  "project-manager": "PM",
  "project-leader": "Leader",
  "project-support": "Support",
};

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();

// Chọn người trong phòng TKDA để mở tin nhắn trực tiếp (gọi lại vẫn ra cùng kênh).
export function DirectDialog({ onClose, onOpened }: { onClose: () => void; onOpened: (channelId: string) => void }) {
  const [people, setPeople] = useState<WorkspaceUser[]>();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api.directPeople().then(setPeople).catch((reason) => setError(reason.message));
  }, []);

  const shown = useMemo(() => {
    const q = fold(query.trim());
    return (people || []).filter((p) => !q || fold(`${p.name} ${p.username}`).includes(q));
  }, [people, query]);

  async function open(userId: string) {
    setBusy(userId);
    setError("");
    try {
      const channel = await api.openDirect(userId);
      onOpened(channel.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không mở được tin nhắn");
      setBusy("");
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div className="room-dialog direct-dialog" role="dialog" aria-label="Tin nhắn mới" onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <span className="eyebrow">TIN NHẮN TRỰC TIẾP</span>
            <h2>Nhắn riêng cho…</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng">×</button>
        </header>
        <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm theo tên…" aria-label="Tìm người" />
        {error && <output className="bot-error">{error}</output>}
        <ul>
          {!people && !error && <li className="is-muted">Đang tải danh bạ…</li>}
          {people && shown.length === 0 && <li className="is-muted">Không tìm thấy ai.</li>}
          {shown.map((p) => (
            <li key={p.id}>
              <button type="button" disabled={Boolean(busy)} onClick={() => void open(p.id)}>
                <b aria-hidden>{p.name.slice(0, 1)}</b>
                <span>{p.name}</span>
                <small>{ROLE[p.role] || p.role}</small>
              </button>
            </li>
          ))}
        </ul>
        <p className="direct-note">Tin nhắn riêng chỉ hai người xem được, vẫn lưu trên máy chủ và giao việc được như trong phòng.</p>
      </div>
    </div>
  );
}
