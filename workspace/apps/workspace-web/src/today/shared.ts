import type { OperationQueue } from "../api";

// Hàng việc của Phòng điều hành (operationQueue() trong project-service).
export const QUEUES: { key: OperationQueue; label: string; tone: string }[] = [
  { key: "overdue", label: "Quá hạn", tone: "danger" },
  { key: "dueToday", label: "Đến hạn hôm nay", tone: "warn" },
  { key: "blocked", label: "Đang vướng", tone: "warn" },
  { key: "awaitingApproval", label: "Chờ duyệt", tone: "info" },
  { key: "attention", label: "Cần chú ý", tone: "muted" },
];

export const SEVERITY: Record<string, { label: string }> = {
  HIGH: { label: "Mức cao" },
  MEDIUM: { label: "Mức trung bình" },
  LOW: { label: "Mức thấp" },
};

export const REPORT_SEVERITY: Record<string, { label: string; tone: string }> = {
  normal: { label: "Bình thường", tone: "ok" },
  attention: { label: "Cần chú ý", tone: "warn" },
  blocked: { label: "Đang bị chặn", tone: "danger" },
};

const WEEKDAYS = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

// "2026-10-01" → "Thứ Năm, 01/10/2026"
export function vnLongDate(date: string) {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  if (!y) return "";
  const day = new Date(y, m - 1, d);
  return `${WEEKDAYS[day.getDay()]}, ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
}

export function relativeTime(iso: string, now = Date.now()) {
  const minutes = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} giờ trước`;
  return `${Math.round(hours / 24)} ngày trước`;
}

// Ngày theo giờ máy người dùng (không dùng toISOString vì đó là UTC).
export function localDate(now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
