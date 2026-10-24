// Chấm công theo ngày: hiển thị, trạng thái khóa và điều kiện duyệt — bám đúng
// quy tắc của project-service (assertAttendanceMutationAllowed, approveAttendanceDay).

export type AttendanceRow = {
  id: string;
  employeeCode: string;
  fullName: string;
  workDate: string;
  workHours: number;
  // Thứ tự dòng công việc của người đó trong ngày (Công việc 1, 2…).
  taskSlot?: number;
  attendanceType: "NS" | "CC" | "NS.OT" | "CC.OT" | string;
  workTaskId: string;
  workName: string;
  quantity: number;
  source: string;
  apiCheckStatus: string;
  apiHours: number | null;
  approvalReason: string;
  pmApprovalStatus: "draft" | "pm_approved" | "rejected" | string;
  pmApprovedByName: string;
  pmApprovalReason: string;
  note: string;
};

export type EditRequest = {
  id: string;
  workDate: string;
  status: "pending" | "approved" | "rejected" | "closed";
  requestReason: string;
  requestedByName: string;
  reviewReason: string;
  reviewedByName: string;
};

// Tổng hợp một ngày công (GET /attendance/review): dùng cho dải ngày.
export type AttendanceDay = {
  workDate: string;
  status: string;
  attendanceRows: number;
  approvedRows: number;
  pendingRows: number;
  rejectedRows: number;
  unresolvedIssueCount: number;
};

// Trạng thái một ô trong dải ngày.
export function dayTone(day: AttendanceDay | undefined) {
  if (!day || !day.attendanceRows) return "none";
  if (day.rejectedRows) return "rejected";
  if (day.pendingRows) return day.unresolvedIssueCount ? "issue" : "pending";
  return "approved";
}

// N ngày gần nhất (mới nhất bên phải), theo lịch máy người dùng.
export function recentDays(today: string, count = 14) {
  const [y, m, d] = today.split("-").map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const day = new Date(y, m - 1, d - i);
    out.push(`${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`);
  }
  return out;
}

export const ATTENDANCE_TYPE: Record<string, string> = {
  NS: "Năng suất",
  CC: "Công nhật",
  "NS.OT": "Năng suất OT",
  "CC.OT": "Công nhật OT",
};

// Dòng thiếu/lệch so với check-in (api_check_status) mà PM phải thấy lý do trước khi duyệt.
const ISSUE_STATUSES = new Set(["missing_api", "missing-api", "api-invalid", "missing-excel", "hour-diff"]);
// Cùng nhãn với attendanceCompareIssueMeta của web QLDA.
export const CHECK_LABEL: Record<string, string> = {
  match: "Khớp check-in",
  "minor-diff": "Lệch nhẹ",
  "api-exempt": "Miễn API",
  "missing-api": "Thiếu check-in",
  missing_api: "Thiếu check-in",
  "api-invalid": "Check-in vắng/chưa chấm",
  "missing-excel": "Thiếu dòng công",
  "hour-diff": "Sai giờ so với check-in",
};

export function dayRows(rows: AttendanceRow[]) {
  return rows.filter((r) => (r.source || "attendance") !== "progress_update");
}

export function isIssue(row: AttendanceRow) {
  return ISSUE_STATUSES.has(String(row.apiCheckStatus || ""));
}

// Gom theo người: tổng giờ, có OT không, các dòng của người đó.
export function byPerson(rows: AttendanceRow[]) {
  const map = new Map<string, { code: string; name: string; hours: number; ot: boolean; issue: boolean; rows: AttendanceRow[] }>();
  for (const row of dayRows(rows)) {
    const key = row.employeeCode || row.fullName;
    const person = map.get(key) || { code: row.employeeCode, name: row.fullName, hours: 0, ot: false, issue: false, rows: [] };
    person.hours += Number(row.workHours || 0);
    person.ot ||= String(row.attendanceType).endsWith(".OT");
    person.issue ||= isIssue(row) && !row.approvalReason.trim();
    person.rows.push(row);
    map.set(key, person);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

export type DayStatus = "empty" | "draft" | "approved" | "rejected" | "mixed";

export function dayStatus(rows: AttendanceRow[]): DayStatus {
  const list = dayRows(rows);
  if (!list.length) return "empty";
  const statuses = new Set(list.map((r) => r.pmApprovalStatus || "draft"));
  if (statuses.size > 1) return "mixed";
  const only = [...statuses][0];
  return only === "pm_approved" ? "approved" : only === "rejected" ? "rejected" : "draft";
}

export function unresolvedIssues(rows: AttendanceRow[]) {
  return dayRows(rows).filter((r) => isIssue(r) && !String(r.approvalReason || "").trim()).length;
}

// Leader/Support bị khóa khi ngày có dòng PM đã duyệt, trừ khi BLĐ đã mở sửa.
export type LockState = "open" | "locked" | "unlock_pending" | "unlocked";

export function lockState(rows: AttendanceRow[], requests: EditRequest[], role: string, date: string): LockState {
  if (!["project-leader", "project-support"].includes(role)) return "open";
  if (!dayRows(rows).some((r) => r.pmApprovalStatus === "pm_approved")) return "open";
  const forDay = requests.filter((r) => r.workDate === date);
  if (forDay.some((r) => r.status === "approved")) return "unlocked";
  if (forDay.some((r) => r.status === "pending")) return "unlock_pending";
  return "locked";
}
