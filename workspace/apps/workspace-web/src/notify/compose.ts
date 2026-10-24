// Soạn & gửi thông báo (hộp "Gửi thông báo" của QLDA: openComposeModal/sendCompose).
// Server (assertNotificationComposePermission) là hàng rào thật: Admin/BLĐ gửi mọi phạm vi,
// người khác chỉ gửi "Theo dự án" cho dự án mình là PM.
import type { Project } from "../api";

export type ComposeScope = "department" | "project" | "role" | "personal";
export type ComposeForm = {
  scope: ComposeScope;
  projectId: string;
  roleKey: string;
  userIds: string[];
  priority: "normal" | "important" | "urgent";
  expiresInDays: number;
  title: string;
  body: string;
};

export const SCOPES: [ComposeScope, string][] = [
  ["department", "Toàn phòng"],
  ["project", "Theo dự án"],
  ["role", "Theo vai trò"],
  ["personal", "Cá nhân"],
];
export const PRIORITIES: [ComposeForm["priority"], string][] = [
  ["normal", "Thường"],
  ["important", "Quan trọng"],
  ["urgent", "Khẩn"],
];
export const EXPIRY_DAYS: [number, string][] = [
  [0, "Không tự hết hạn"],
  [1, "1 ngày"],
  [3, "3 ngày"],
  [7, "7 ngày"],
  [30, "30 ngày"],
];

export const isPrivileged = (role: string) => role === "project-admin" || role === "department-leadership";
// Nút "Soạn" như canSendNotifications (Admin/BLĐ/PM), thêm Leader đang là PM dự án (server cho phép).
export const canCompose = (role: string, managesProject: boolean) => isPrivileged(role) || role === "project-manager" || (role === "project-leader" && managesProject);
export const scopesFor = (role: string) => (isPrivileged(role) ? SCOPES : SCOPES.filter(([s]) => s === "project"));
// Admin/BLĐ chọn mọi dự án; người khác chỉ dự án mình là PM (QLDA so tên PM, ở đây dùng access.role của server).
export const projectsFor = (role: string, projects: Project[]) => (isPrivileged(role) ? projects : projects.filter((p) => p.access?.role === "manager"));

export function emptyForm(role: string): ComposeForm {
  return { scope: isPrivileged(role) ? "department" : "project", projectId: "", roleKey: "", userIds: [], priority: "normal", expiresInDays: 7, title: "", body: "" };
}

export function previewText(form: ComposeForm, roleName = "") {
  const target =
    form.scope === "department"
      ? "toàn bộ nhân sự phòng"
      : form.scope === "project"
        ? "thành viên dự án đã chọn (PM, Leader, Support)"
        : form.scope === "role"
          ? `nhóm vai trò "${roleName}"`
          : `${form.userIds.length} người được chọn`;
  return `Sẽ gửi đến: ${target}.${form.expiresInDays ? ` Tự ẩn sau ${form.expiresInDays} ngày.` : " Không tự hết hạn."}`;
}

// Payload như sendCompose; thông báo dự án mở thẳng hub dự án (#/qlda/<id> → Workspace).
export function composePayload(form: ComposeForm, now = new Date()) {
  const title = form.title.trim();
  if (!title) return { error: "Vui lòng nhập tiêu đề" };
  const payload: Record<string, unknown> = { scope: form.scope, title, body: form.body.trim(), priority: form.priority };
  if (form.expiresInDays > 0) {
    const at = new Date(now);
    at.setDate(at.getDate() + form.expiresInDays);
    payload.expiresAt = at.toISOString();
  }
  if (form.scope === "project") {
    if (!form.projectId) return { error: "Vui lòng chọn dự án" };
    payload.projectId = form.projectId;
    payload.link = `#/qlda/${form.projectId}`;
  } else if (form.scope === "role") {
    if (!form.roleKey) return { error: "Vui lòng chọn vai trò" };
    payload.roleKey = form.roleKey;
  } else if (form.scope === "personal") {
    if (!form.userIds.length) return { error: "Vui lòng chọn người nhận" };
    payload.userIds = form.userIds;
  }
  return { payload };
}
