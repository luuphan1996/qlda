import { useContext, useEffect, useState } from "react";
import { askFields } from "../ui/dialogs";
import { api, type Meeting } from "../api";
import { RefreshTick } from "../chat/WorkCards";
import { openLink } from "../links";
import { navigate } from "../route";
import { meetingHost, meetingWhen } from "./format";
import { MinutesDialog } from "./MinutesDialog";
import "./meetings.css";

const STATUS: Record<Meeting["status"], string> = { scheduled: "Sắp diễn ra", done: "Đã họp", cancelled: "Đã hủy" };

// Thẻ cuộc họp dưới tin thông báo: giờ họp, link, người dự, biên bản và việc cần làm.
export function MeetingCard({ meetingId }: { meetingId: string }) {
  const tick = useContext(RefreshTick);
  const [meeting, setMeeting] = useState<Meeting>();
  const [error, setError] = useState("");
  const [writing, setWriting] = useState(false);
  const [open, setOpen] = useState(false);

  const load = () => api.meeting(meetingId).then(setMeeting).catch((reason) => setError(reason.message));
  useEffect(() => void load(), [meetingId, tick]);

  if (error) return <div className="mt-card is-muted">Không tải được cuộc họp: {error}</div>;
  if (!meeting) return <div className="mt-card is-muted">Đang tải cuộc họp…</div>;

  async function cancel() {
    const answer = await askFields("Hủy cuộc họp?", [{ key: "reason", label: "Lý do hủy", required: false, multiline: true }], { ok: "Hủy cuộc họp", danger: true });
    if (!answer) return;
    const reason = answer.reason.trim();
    try {
      setMeeting(await api.cancelMeeting(meeting!.id, reason));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không hủy được");
    }
  }

  const started = new Date(meeting.startsAt).getTime() <= Date.now() + 15 * 60_000;
  return (
    <div className={`mt-card status-${meeting.status}`}>
      <header>
        <strong>📅 {meeting.title}</strong>
        <span className="mt-status">{STATUS[meeting.status]}</span>
      </header>
      <p className="mt-when">
        {meetingWhen(meeting.startsAt, meeting.endsAt)}
        {meeting.meetingUrl && ` · ${meetingHost(meeting.meetingUrl)}`}
      </p>
      <p className="mt-people-line">👥 {meeting.attendees.map((a) => a.name).join(", ")}</p>
      {meeting.agenda && <p className="mt-agenda">{meeting.agenda}</p>}

      {meeting.status === "done" && (
        <div className="mt-minutes">
          <button type="button" className="mt-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? "▾" : "▸"} Biên bản{meeting.actions.length ? ` · ${meeting.actions.length} việc` : ""}
          </button>
          {open && (
            <>
              {meeting.summary && <p><b>Tóm tắt:</b> {meeting.summary}</p>}
              {meeting.decisions && <p><b>Kết luận:</b> {meeting.decisions}</p>}
              {meeting.actions.length > 0 && (
                <ul>
                  {meeting.actions.map((a) => (
                    <li key={a.id}>
                      <span>{a.title}</span>
                      {a.workItemId ? (
                        <button type="button" onClick={() => navigate("work", { item: a.workItemId! })}>
                          {a.workItemCode} · {a.assigneeName}
                        </button>
                      ) : (
                        <small>Ghi nhận</small>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}

      {meeting.status === "scheduled" && (
        <footer>
          {meeting.meetingUrl && (
            <button type="button" className={started ? "mt-primary" : ""} onClick={() => openLink(meeting.meetingUrl, navigate)}>
              Vào họp
            </button>
          )}
          {meeting.canManage && (
            <>
              <button type="button" onClick={() => setWriting(true)}>Ghi biên bản</button>
              <button type="button" className="mt-ghost" onClick={() => void cancel()}>Hủy họp</button>
            </>
          )}
        </footer>
      )}
      {writing && (
        <MinutesDialog
          meeting={meeting}
          onClose={() => setWriting(false)}
          onSaved={() => {
            setWriting(false);
            setOpen(true);
            void load();
          }}
        />
      )}
    </div>
  );
}
