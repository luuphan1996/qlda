// Cấu hình hệ thống (màn #/settings của QLDA) = Sao lưu dữ liệu. Cùng quy tắc với app.js:
// renderBackupSystemStatus, formatStorageBytes, formatBackupAge, backupSnapshotBytes,
// requestRestoreCredentials. Server (GET/POST /api/projects/system/backup*) là nguồn sự thật.

export type BackupSnapshot = {
  snapshot: string;
  createdAt?: string;
  checksum?: string;
  copyMode?: string;
  databaseBytes?: number;
  files?: Record<string, { bytes?: number } | undefined>;
};
export type BackupStatus = {
  status: "healthy" | "stale" | "failed" | "missing" | string;
  automatic?: { enabled?: boolean; schedule?: string; localTime?: string; timezone?: string };
  retention?: { keepSuccessful?: number; minimumSuccessful?: number };
  latest?: BackupSnapshot | null;
  lastSuccess?: { timestamp?: string } | null;
  ageSeconds?: number | null;
  snapshotCount?: number;
  snapshots?: BackupSnapshot[];
  storage?: {
    root?: string;
    availableBytes?: number;
    permissionStatus?: string;
    copyMode?: string;
    localReplicaRoot?: string;
    localReplicaLatest?: string;
  };
  controlsAvailable?: boolean;
  restoreControlsAvailable?: boolean;
  run?: { status?: string; requestedBy?: string; startedAt?: string | null; finishedAt?: string | null; exitCode?: number | null };
  restore?: { status?: string; snapshot?: string; message?: string };
};

export const canManageBackup = (role: string) => role === "project-admin" || role === "department-leadership";
// Khôi phục chỉ Admin dự án (server: actor.role_key === "project-admin").
export const canRestoreBackup = (role: string) => role === "project-admin";

export function storageBytes(value: unknown) {
  const bytes = Number(value);
  if (value === null || value === undefined || value === "" || !Number.isFinite(bytes) || bytes < 0) return "--";
  if (bytes < 1024) return `${bytes} B`;
  let current = bytes;
  let unit = "B";
  for (const next of ["KB", "MB", "GB", "TB"]) {
    current /= 1024;
    unit = next;
    if (current < 1024) break;
  }
  return `${current >= 100 ? current.toFixed(0) : current >= 10 ? current.toFixed(1) : current.toFixed(2)} ${unit}`;
}

export function backupAge(seconds: unknown) {
  const value = Number(seconds);
  if (seconds === null || seconds === undefined || !Number.isFinite(value)) return "Chưa có dữ liệu";
  if (value < 60) return "Vừa hoàn tất";
  if (value < 3600) return `${Math.floor(value / 60)} phút trước`;
  if (value < 86400) return `${Math.floor(value / 3600)} giờ trước`;
  return `${Math.floor(value / 86400)} ngày trước`;
}

export function snapshotBytes(item: BackupSnapshot) {
  return Number(item.databaseBytes || 0) + Number(item.files?.uploads?.bytes || 0) + Number(item.files?.exports?.bytes || 0) + Number(item.files?.events?.bytes || 0);
}

export const isRestoring = (data?: BackupStatus | null) => ["running", "rolling_back"].includes(data?.restore?.status || "");
export const isRunning = (data?: BackupStatus | null) => data?.run?.status === "running";
// Đang chạy backup hoặc khôi phục thì hỏi lại trạng thái mỗi 2 giây (scheduleBackupStatusPoll).
export const shouldPoll = (data?: BackupStatus | null) => isRunning(data) || isRestoring(data);
export const controlsDisabled = (data?: BackupStatus | null) => !data?.controlsAvailable || isRunning(data) || isRestoring(data);

export type Tone = "healthy" | "running" | "warning" | "error";
export function banner(data: BackupStatus): { title: string; detail: string; tone: Tone } {
  const restore = data.restore || {};
  const run = data.run || {};
  if (isRestoring(data)) {
    const rolling = restore.status === "rolling_back";
    return {
      title: rolling ? "Đang quay lại trạng thái an toàn" : "Đang khôi phục dữ liệu",
      detail: restore.message || `Snapshot ${restore.snapshot || "đã chọn"}.`,
      tone: rolling ? "warning" : "running",
    };
  }
  if (isRunning(data)) return { title: "Đang tạo snapshot", detail: `Yêu cầu bởi ${run.requestedBy || "quản trị viên"}.`, tone: "running" };
  const map: Record<string, [string, string, Tone]> = {
    healthy: ["Backup đang hoạt động", "Snapshot gần nhất đã được xác thực.", "healthy"],
    stale: ["Backup đã quá 26 giờ", "Cần kiểm tra cron, NAS và log backup.", "warning"],
    failed: ["Lần backup gần nhất thất bại", "Snapshot thành công cũ vẫn được giữ nguyên.", "error"],
    missing: ["Chưa có snapshot", "Chưa ghi nhận lần backup thành công.", "error"],
  };
  const [title, detail, tone] = map[data.status] || map.missing;
  return { title, detail, tone };
}

export const restoreConfirmation = (snapshot: string) => `KHOI PHUC ${snapshot}`;
// Kiểm tra form khôi phục như requestRestoreCredentials (trước khi xác thực lại mật khẩu).
export function restoreError(snapshot: string, form: { password: string; reason: string; confirmation: string }) {
  if (form.confirmation.trim() !== restoreConfirmation(snapshot)) return `Cần nhập chính xác: ${restoreConfirmation(snapshot)}`;
  if (!form.reason.trim()) return "Bắt buộc nhập lý do khôi phục.";
  if (!form.password) return "Nhập mật khẩu Admin hiện tại.";
  return "";
}
