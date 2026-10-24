import { useCallback, useEffect, useRef, useState } from "react";
import { askText } from "../ui/dialogs";
import { api, type Bootstrap, type Project } from "../api";
import { AttendanceImportDialog } from "./AttendanceImport";
import { AttendancePersonEditor } from "./AttendancePersonEditor";
import { TracklistMonth } from "./TracklistMonth";
import { localDate } from "../today/shared";
import {
  ATTENDANCE_TYPE,
  CHECK_LABEL,
  byPerson,
  dayStatus,
  dayTone,
  recentDays,
  type AttendanceDay,
  isIssue,
  lockState,
  unresolvedIssues,
  type AttendanceRow,
  type EditRequest,
} from "./attendance";
import "./field.css";

const STATUS: Record<string, { label: string; tone: string }> = {
  empty: { label: "Chưa có công", tone: "muted" },
  draft: { label: "Chờ PM duyệt", tone: "warn" },
  approved: { label: "PM đã duyệt · đã chuyển HCNS", tone: "ok" },
  rejected: { label: "PM trả lại", tone: "danger" },
  mixed: { label: "Duyệt một phần", tone: "warn" },
};

type Dialog = { kind: "approve" | "reject" | "unlock" | "review-approve" | "review-reject"; request?: EditRequest } | null;

// Chấm công theo ngày: xem, PM duyệt/trả lại ngày, Leader xin mở sửa ngày đã khóa,
// BLĐ duyệt mở sửa. Nhập công hàng loạt kèm đối soát check-in: AttendanceImport.
export function AttendanceSection({ project, boot }: { project: Project; boot: Bootstrap }) {
  const role = boot.actor.role;
  const [date, setDate] = useState(localDate());
  const [days, setDays] = useState<AttendanceDay[]>([]);
  const strip = recentDays(localDate(), 14);
  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Điện thoại: cuộn để thấy hôm nay (ô cuối).
    if (stripRef.current) stripRef.current.scrollLeft = stripRef.current.scrollWidth;
  }, [days]);
  // Dải 14 ngày: thấy ngay ngày nào chưa có công / chờ duyệt / đã duyệt.
  // Mở lần đầu: tự chọn ngày gần nhất còn chờ duyệt (hoặc gần nhất có công).
  useEffect(() => {
    api
      .attendanceDays(project.id, strip[0], strip[strip.length - 1])
      .then((list) => {
        setDays(list);
        const pending = [...list].filter((d) => d.pendingRows > 0).sort((a, b) => b.workDate.localeCompare(a.workDate))[0];
        const latest = [...list].filter((d) => d.attendanceRows > 0).sort((a, b) => b.workDate.localeCompare(a.workDate))[0];
        const pick = pending || latest;
        if (pick && !list.some((d) => d.workDate === localDate() && d.attendanceRows > 0)) setDate(pick.workDate);
      })
      .catch(() => setDays([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);
  const [rows, setRows] = useState<AttendanceRow[]>();
  const [requests, setRequests] = useState<EditRequest[]>([]);
  const [open, setOpen] = useState<string>("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [reason, setReason] = useState("");
  const [override, setOverride] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [view, setView] = useState<"day" | "month">("day");
  const [month, setMonth] = useState(() => localDate().slice(0, 7));
  // undefined = đóng; null = thêm công cho người mới; key = sửa người đó.
  const [editing, setEditing] = useState<string | null>();
  const [error, setError] = useState("");

  const isPm = ["project-admin", "department-leadership"].includes(role) || project.access?.role === "manager";
  const isLeadership = role === "department-leadership";
  const canEdit = project.access?.manage || project.access?.attendance;

  const load = useCallback(async () => {
    setError("");
    try {
      const [list, reqs] = await Promise.all([
        api.attendance(project.id, date),
        api.attendanceEditRequests(project.id, date).catch(() => []),
      ]);
      setRows(list);
      setRequests(reqs);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được chấm công");
      setRows([]);
    }
  }, [project.id, date]);
  useEffect(() => void load(), [load]);

  const list = rows || [];
  const people = byPerson(list);
  const status = dayStatus(list);
  const issues = unresolvedIssues(list);
  const lock = lockState(list, requests, role, date);
  const pendingRequest = requests.find((r) => r.workDate === date && r.status === "pending");
  const approvedBy = list.find((r) => r.pmApprovalStatus === "pm_approved");
  const totalHours = people.reduce((sum, p) => sum + p.hours, 0);
  const locked = lock === "locked" || lock === "unlock_pending";

  function start(next: Dialog) {
    setDialog(next);
    setReason("");
    setOverride(false);
    setError("");
  }

  async function submit() {
    if (!dialog) return;
    if (!reason.trim()) return setError("Cần nhập lý do.");
    setBusy(true);
    setError("");
    try {
      if (dialog.kind === "approve") await api.reviewAttendanceDay(project.id, date, "pm_approved", reason.trim(), override);
      if (dialog.kind === "reject") await api.reviewAttendanceDay(project.id, date, "rejected", reason.trim());
      if (dialog.kind === "unlock") await api.requestAttendanceEdit(project.id, date, reason.trim());
      if (dialog.kind === "review-approve" && dialog.request) await api.reviewAttendanceEdit(project.id, dialog.request.id, "approved", reason.trim());
      if (dialog.kind === "review-reject" && dialog.request) await api.reviewAttendanceEdit(project.id, dialog.request.id, "rejected", reason.trim());
      setDialog(null);
      await load();
      api.attendanceDays(project.id, strip[0], strip[strip.length - 1]).then(setDays).catch(() => undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Thao tác không thành công");
    } finally {
      setBusy(false);
    }
  }

  async function removeRow(row: AttendanceRow) {
    const why = await askText(`Xóa dòng công của ${row.fullName}? Nhập lý do:`, { defaultValue: "Điều chỉnh dữ liệu chấm công theo rà soát" });
    if (!why?.trim()) return;
    try {
      await api.deleteAttendance(project.id, row.id, why.trim());
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không xóa được");
    }
  }

  const DIALOG_TITLE: Record<NonNullable<Dialog>["kind"], string> = {
    approve: "PM duyệt chấm công ngày",
    reject: "Trả lại chấm công ngày",
    unlock: "Xin PBP mở sửa chấm công",
    "review-approve": "Duyệt mở sửa chấm công",
    "review-reject": "Từ chối mở sửa chấm công",
  };
  const s = STATUS[status];

  const viewTabs = (
    <div className="fd-viewtabs" role="tablist" aria-label="Kiểu xem chấm công">
      <button type="button" role="tab" aria-selected={view === "day"} className={view === "day" ? "is-on" : ""} onClick={() => setView("day")}>
        Theo ngày
      </button>
      <button type="button" role="tab" aria-selected={view === "month"} className={view === "month" ? "is-on" : ""} onClick={() => setView("month")}>
        Tracklist tháng
      </button>
    </div>
  );
  if (view === "month")
    return (
      <section className="fd-page">
        {viewTabs}
        <TracklistMonth
          project={project}
          month={month}
          onMonth={setMonth}
          onOpenDay={(d) => {
            setDate(d);
            setView("day");
          }}
        />
      </section>
    );

  return (
    <section className="fd-page">
      {viewTabs}
      <header className="fd-head">
        <label>
          <span>Ngày công</span>
          <input type="date" value={date} max={localDate()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        {canEdit && (
          <div className="fd-head-actions">
            <button type="button" className="fd-btn" onClick={() => setImporting(true)}>
              ＋ Nhập công từ Excel
            </button>
            {!locked && (
              <button type="button" className="fd-btn ghost" onClick={() => setEditing(null)}>
                ＋ Công 1 người
              </button>
            )}
          </div>
        )}
      </header>
      {editing !== undefined &&
        (() => {
          const person = editing ? people.find((p) => (p.code || p.name) === editing) : undefined;
          return (
            <AttendancePersonEditor
              project={project}
              date={date}
              person={person ? { code: person.code, name: person.name, rows: person.rows } : undefined}
              others={list.filter((r) => !person || !person.rows.some((x) => x.id === r.id))}
              onClose={() => setEditing(undefined)}
              onSaved={() => {
                setEditing(undefined);
                void load();
                api.attendanceDays(project.id, strip[0], strip[strip.length - 1]).then(setDays).catch(() => undefined);
              }}
            />
          );
        })()}
      {importing && (
        <AttendanceImportDialog
          project={project}
          date={date}
          canAddStaff={isPm}
          onClose={() => setImporting(false)}
          onDone={(workDate) => {
            setImporting(false);
            if (workDate === date) void load();
            else setDate(workDate);
            api.attendanceDays(project.id, strip[0], strip[strip.length - 1]).then(setDays).catch(() => undefined);
          }}
        />
      )}

      <div className="fd-strip" role="tablist" aria-label="14 ngày gần nhất" ref={stripRef}>
        {strip.map((d) => {
          const info = days.find((x) => x.workDate === d);
          const tone = dayTone(info);
          const dt = new Date(`${d}T00:00:00`);
          return (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={d === date}
              className={`fd-day tone-${tone}${d === date ? " is-on" : ""}`}
              title={info ? `${info.attendanceRows} dòng · ${info.pendingRows} chờ duyệt` : "Chưa có công"}
              onClick={() => setDate(d)}
            >
              <small>{["CN", "T2", "T3", "T4", "T5", "T6", "T7"][dt.getDay()]}</small>
              <b>{dt.getDate()}</b>
              <i aria-hidden />
            </button>
          );
        })}
      </div>
      <p className="fd-legend">
        <i className="tone-pending" /> Chờ PM duyệt <i className="tone-issue" /> Có lệch check-in <i className="tone-approved" /> Đã duyệt{" "}
        <i className="tone-rejected" /> Trả lại
      </p>

      <div className={`fd-daybar tone-${s.tone}`}>
        <div>
          <strong>{s.label}</strong>
          <small>
            {people.length} người · {totalHours.toLocaleString("vi-VN")} giờ
            {issues > 0 && ` · ${issues} dòng thiếu/lệch chưa có lý do`}
            {approvedBy?.pmApprovedByName && ` · Duyệt bởi ${approvedBy.pmApprovedByName}`}
          </small>
        </div>
        <div className="fd-daybar-actions">
          {isPm && status !== "empty" && status !== "approved" && (
            <button type="button" className="fd-btn" onClick={() => start({ kind: "approve" })}>Duyệt ngày</button>
          )}
          {isPm && status !== "empty" && (
            <button type="button" className="fd-btn ghost" onClick={() => start({ kind: "reject" })}>Trả lại</button>
          )}
          {lock === "locked" && role === "project-leader" && (
            <button type="button" className="fd-btn" onClick={() => start({ kind: "unlock" })}>Xin mở sửa</button>
          )}
        </div>
      </div>

      {lock === "locked" && <output className="fd-notice">Ngày đã được PM duyệt và chuyển HCNS nên đã khóa. Leader gửi yêu cầu PBP mở sửa kèm lý do.</output>}
      {lock === "unlock_pending" && <output className="fd-notice">Đang chờ PBP duyệt yêu cầu mở sửa: “{pendingRequest?.requestReason}”.</output>}
      {lock === "unlocked" && <output className="fd-notice">PBP đã mở sửa ngày này. Sửa xong, PM duyệt lại để khóa.</output>}

      {isLeadership && pendingRequest && (
        <div className="fd-card fd-request">
          <div>
            <strong>{pendingRequest.requestedByName} xin mở sửa chấm công ngày này</strong>
            <small>Lý do: {pendingRequest.requestReason}</small>
          </div>
          <div className="fd-daybar-actions">
            <button type="button" className="fd-btn" onClick={() => start({ kind: "review-approve", request: pendingRequest })}>Cho mở sửa</button>
            <button type="button" className="fd-btn ghost" onClick={() => start({ kind: "review-reject", request: pendingRequest })}>Từ chối</button>
          </div>
        </div>
      )}

      {dialog && (
        <div className="fd-card fd-dialog" role="dialog" aria-label={DIALOG_TITLE[dialog.kind]}>
          <h3>{DIALOG_TITLE[dialog.kind]}</h3>
          <textarea rows={3} value={reason} autoFocus onChange={(e) => setReason(e.target.value)} placeholder="Lý do (bắt buộc, được lưu vào nhật ký)" />
          {dialog.kind === "approve" && issues > 0 && (
            <label className="fd-check">
              <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
              Còn {issues} dòng thiếu/lệch chưa có lý do — tôi xác nhận duyệt ngoại lệ
            </label>
          )}
          <div className="fd-daybar-actions">
            <button type="button" className="fd-btn ghost" disabled={busy} onClick={() => setDialog(null)}>Hủy</button>
            <button type="button" className="fd-btn" disabled={busy || (dialog.kind === "approve" && issues > 0 && !override)} onClick={() => void submit()}>
              {busy ? "Đang gửi…" : "Xác nhận"}
            </button>
          </div>
        </div>
      )}
      {error && <output className="fd-error">{error}</output>}

      {!rows ? (
        <p className="wc-muted">Đang tải chấm công…</p>
      ) : people.length === 0 ? (
        <div className="fd-empty">Chưa có chấm công ngày này. Leader bấm “Nhập công từ Excel” để dán bảng công và đối soát check-in.</div>
      ) : (
        <ul className="fd-people">
          {people.map((p) => {
            const key = p.code || p.name;
            return (
              <li key={key} className={open === key ? "is-open" : ""}>
                <button type="button" className="fd-person" aria-expanded={open === key} onClick={() => setOpen(open === key ? "" : key)}>
                  <b aria-hidden>{p.name.slice(0, 1)}</b>
                  <span>
                    <strong>{p.name}</strong>
                    <small>{p.code}</small>
                  </span>
                  {p.ot && <i className="fd-chip warn">OT</i>}
                  {p.issue && <i className="fd-chip danger">Lệch check-in</i>}
                  <em>{p.hours.toLocaleString("vi-VN")} giờ</em>
                </button>
                {open === key && canEdit && !locked && (
                  <div className="fd-person-actions">
                    <button type="button" className="fd-btn small" onClick={() => setEditing(key)}>
                      Sửa công {p.name}
                    </button>
                  </div>
                )}
                {open === key && (
                  <ul className="fd-rows">
                    {p.rows.map((r) => (
                      <li key={r.id}>
                        <span>
                          <strong>{ATTENDANCE_TYPE[r.attendanceType] || r.attendanceType} · {r.workHours} giờ</strong>
                          <small>
                            {r.workName || "Không gắn công việc"}
                            {r.quantity > 0 && ` · ${r.quantity.toLocaleString("vi-VN")}`}
                          </small>
                          {r.apiCheckStatus && (
                            <small className={isIssue(r) && !r.approvalReason ? "fd-warn" : ""}>
                              {CHECK_LABEL[r.apiCheckStatus] || r.apiCheckStatus}
                              {r.apiHours != null && ` (check-in ${r.apiHours} giờ)`}
                              {r.approvalReason && ` · Lý do: ${r.approvalReason}`}
                            </small>
                          )}
                        </span>
                        {canEdit && !locked && (
                          <button type="button" className="fd-btn small ghost" onClick={() => void removeRow(r)}>Xóa</button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
