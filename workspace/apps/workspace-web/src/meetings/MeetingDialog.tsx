import { useState } from "react";
import { api, type Channel, type Participant } from "../api";
import { localInput } from "../chat/AssignDialog";
import { nextSlot } from "./format";
import "./meetings.css";

// Đặt lịch họp trong một phòng: không làm gọi video, chỉ dán link Meet/Teams/Zalo có sẵn.
export function MeetingDialog({
  channel,
  participants,
  meId,
  onClose,
  onCreated,
}: {
  channel: Channel;
  participants: Participant[];
  meId: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const slot = nextSlot();
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(localInput(slot.start));
  const [end, setEnd] = useState(localInput(slot.end));
  const [url, setUrl] = useState("");
  const [agenda, setAgenda] = useState("");
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(channel.type === "direct" && channel.directPeer ? [channel.directPeer.id] : []),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const others = participants.filter((p) => String(p.id) !== String(meId));

  const toggle = (id: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.createMeeting(channel.id, {
        title: title.trim(),
        startsAt: new Date(start).toISOString(),
        endsAt: end ? new Date(end).toISOString() : undefined,
        meetingUrl: url.trim() || undefined,
        agenda: agenda.trim(),
        attendeeIds: [...picked],
      });
      onCreated();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không đặt được lịch họp");
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <form className="room-dialog mt-dialog" onSubmit={submit} onClick={(e) => e.stopPropagation()} aria-label="Đặt lịch họp">
        <header>
          <div>
            <span className="eyebrow">ĐẶT LỊCH HỌP · {channel.name}</span>
            <h2>Cuộc họp mới</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng">×</button>
        </header>
        <label>
          <span>Tiêu đề</span>
          <input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ví dụ: Họp tiến độ tuần 40" autoFocus />
        </label>
        <div className="mt-row">
          <label>
            <span>Bắt đầu</span>
            <input type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label>
            <span>Kết thúc</span>
            <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        <label>
          <span>Link họp (Google Meet, Teams, Zalo…)</span>
          <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://meet.google.com/…" />
        </label>
        <label>
          <span>Nội dung</span>
          <textarea rows={3} maxLength={4000} value={agenda} onChange={(e) => setAgenda(e.target.value)} placeholder="Các vấn đề cần bàn" />
        </label>
        <fieldset className="mt-people">
          <legend>Người dự ({picked.size + 1})</legend>
          <small>Bạn luôn có trong danh sách. Người được mời sẽ được nhắc tên và nhắc lại 15 phút trước giờ họp.</small>
          <div>
            {others.map((p) => (
              <label key={p.id} className={picked.has(String(p.id)) ? "is-on" : ""}>
                <input type="checkbox" checked={picked.has(String(p.id))} onChange={() => toggle(String(p.id))} />
                {p.name}
              </label>
            ))}
            {!others.length && <em>Phòng chưa có ai khác.</em>}
          </div>
        </fieldset>
        {error && <output className="bot-error">{error}</output>}
        <footer>
          <span />
          <div className="mt-buttons">
            <button type="button" className="secondary" onClick={onClose}>Hủy</button>
            <button disabled={busy || !title.trim()}>{busy ? "Đang lưu…" : "Đặt lịch"}</button>
          </div>
        </footer>
      </form>
    </div>
  );
}
