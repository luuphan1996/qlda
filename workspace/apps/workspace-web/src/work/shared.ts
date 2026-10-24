import type { WorkItem, WorkStatus } from "../api";

export const STATUS: Record<WorkStatus, { label: string; tone: string }> = {
  assigned: { label: "Chờ tiếp nhận", tone: "wait" },
  acknowledged: { label: "Đã tiếp nhận", tone: "info" },
  in_progress: { label: "Đang thực hiện", tone: "info" },
  blocked: { label: "Đang vướng", tone: "warn" },
  completed: { label: "Hoàn thành", tone: "done" },
  approved: { label: "Đã duyệt", tone: "done" },
  cancelled: { label: "Đã hủy", tone: "muted" },
};

export const PRIORITY: Record<string, string> = { low: "Thấp", normal: "Bình thường", high: "Cao", urgent: "Khẩn" };

export const SOURCE: Record<string, string> = {
  system: "Hệ thống",
  meeting: "Cuộc họp",
  phone: "Điện thoại",
  zalo: "Zalo",
  email: "Email",
  document: "Văn bản",
  other: "Khác",
};

export const WORK_TYPE: Record<string, string> = {
  standard: "Đầu việc",
  daily_report: "Báo cáo ngày",
  weekly_report: "Báo cáo tuần",
};

export const EVENT: Record<string, string> = {
  created: "đã giao việc",
  acknowledge: "đã tiếp nhận",
  start: "đã bắt đầu",
  block: "báo vướng",
  submit: "đã nộp kết quả",
  cancel: "đã hủy",
  comment: "trao đổi",
  update: "đã cập nhật",
};

// Cột Kanban: hoàn thành gộp "completed" + "approved"; đã hủy chỉ ở dạng danh sách.
export const COLUMNS: { key: string; label: string; statuses: WorkStatus[]; action?: string }[] = [
  { key: "assigned", label: "Chờ tiếp nhận", statuses: ["assigned"] },
  { key: "acknowledged", label: "Đã tiếp nhận", statuses: ["acknowledged"], action: "acknowledge" },
  { key: "in_progress", label: "Đang thực hiện", statuses: ["in_progress"], action: "start" },
  { key: "blocked", label: "Đang vướng", statuses: ["blocked"], action: "block" },
  { key: "done", label: "Hoàn thành", statuses: ["completed", "approved"], action: "submit" },
];

export function isOpen(item: Pick<WorkItem, "status">) {
  return !["completed", "approved", "cancelled"].includes(item.status);
}

const pad = (n: number) => String(n).padStart(2, "0");
export function shortDateTime(iso: string) {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

// "Quá hạn 5 giờ", "Còn 3 giờ", "Hạn 17:00 01/10".
export function dueText(item: Pick<WorkItem, "effectiveDueAt" | "status" | "overdue">, now = Date.now()) {
  if (!item.effectiveDueAt) return "Chưa có hạn";
  const hours = (new Date(item.effectiveDueAt).getTime() - now) / 3_600_000;
  if (!isOpen(item)) return `Hạn ${shortDateTime(item.effectiveDueAt)}`;
  if (hours < 0) {
    const late = -hours;
    return late < 24 ? `Quá hạn ${Math.max(1, Math.round(late))} giờ` : `Quá hạn ${Math.round(late / 24)} ngày`;
  }
  if (hours < 24) return `Còn ${Math.max(1, Math.round(hours))} giờ`;
  return `Hạn ${shortDateTime(item.effectiveDueAt)}`;
}

export function chatMessageId(item: Pick<WorkItem, "sourceReference">) {
  return /^Workspace message ([0-9a-f-]{36})$/i.exec(item.sourceReference || "")?.[1] || "";
}

// Kéo thẻ sang cột → hành động tương ứng; chỉ hợp lệ nếu Hộp việc cho phép.
export function dropAction(item: WorkItem, columnKey: string) {
  const column = COLUMNS.find((c) => c.key === columnKey);
  if (!column?.action || column.statuses.includes(item.status)) return null;
  return item.allowedActions.includes(column.action) ? column.action : "";
}
