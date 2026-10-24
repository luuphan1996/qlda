// Quản trị tài khoản (màn #/users của QLDA) — cùng quy tắc với app.js: canManageUsers,
// canManageUserRole (PM chỉ quản trị Leader/Support), handleUserSubmit, toggleUserStatus,
// và bảng "Quyền theo vai trò" vẽ từ permission-matrix.js dùng chung.
import * as matrixModule from "../../../../services/web-admin/src/permission-matrix.js";

export type Role = { key: string; name: string; description?: string; permissions?: string[] };
export type AccountUser = {
  id: string;
  username: string;
  employeeCode: string;
  fullName: string;
  email: string;
  emailVerified?: boolean;
  title: string;
  department: string;
  roleKey: string;
  role?: Role;
  status: "active" | "locked" | string;
  phone: string;
  note: string;
  mustChangePassword: boolean;
  createdAt?: string;
};
export type UserPage = {
  rows: AccountUser[];
  total: number;
  page: number;
  pageSize: number;
  summary?: { active?: number; locked?: number; attention?: number; activeByRole?: Record<string, number>; totalByRole?: Record<string, number> };
};

export const USER_PAGE_SIZE = 25;
// PM có "user:manage:subordinate": quản trị được Leader/Support. Server chặn lại lần nữa.
export const MANAGEABLE_BY_PM = ["project-leader", "project-support"];

export const canManageUsers = (perms: string[]) => perms.includes("user:manage") || perms.includes("user:manage:subordinate");
export const canReadUsers = (perms: string[]) => canManageUsers(perms) || perms.includes("user:read");
export function canManageRole(perms: string[], ...roleKeys: (string | undefined)[]) {
  if (perms.includes("user:manage")) return true;
  if (!perms.includes("user:manage:subordinate")) return false;
  return roleKeys.filter(Boolean).every((k) => MANAGEABLE_BY_PM.includes(k!));
}
// Chỉ chào những vai người đang đăng nhập cấp được.
export const grantableRoles = (roles: Role[], perms: string[]) => roles.filter((r) => canManageRole(perms, r.key));

export type Filters = { q: string; role: string; status: string };
export const EMPTY_FILTERS: Filters = { q: "", role: "all", status: "all" };
export function userQuery(f: Filters, page: number, pageSize = USER_PAGE_SIZE) {
  const q = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (f.q.trim()) q.set("q", f.q.trim());
  if (f.role && f.role !== "all") q.set("role", f.role);
  if (f.status === "attention") q.set("attention", "true");
  else if (f.status && f.status !== "all") q.set("status", f.status);
  return q;
}

export type UserForm = {
  fullName: string;
  employeeCode: string;
  username: string;
  password: string;
  email: string;
  title: string;
  department: string;
  roleKey: string;
  status: string;
  phone: string;
  note: string;
};
export const emptyForm = (roleKey = ""): UserForm => ({
  fullName: "",
  employeeCode: "",
  username: "",
  password: "",
  email: "",
  title: "",
  department: "TKDA",
  roleKey,
  status: "active",
  phone: "",
  note: "",
});
export const formOf = (u: AccountUser): UserForm => ({
  fullName: u.fullName,
  employeeCode: u.employeeCode,
  username: u.username,
  password: "",
  email: u.email,
  title: u.title,
  department: u.department,
  roleKey: u.roleKey,
  status: u.status,
  phone: u.phone || "",
  note: u.note || "",
});
export function userPayload(f: UserForm) {
  return {
    fullName: f.fullName.trim(),
    employeeCode: f.employeeCode.trim(),
    username: f.username.trim().toLowerCase(),
    password: f.password.trim(),
    email: f.email.trim(),
    title: f.title.trim(),
    department: f.department.trim(),
    roleKey: f.roleKey,
    status: f.status,
    phone: f.phone.trim(),
    note: f.note.trim(),
  };
}
// Kiểm tra sớm trước khi gửi (server kiểm lại đầy đủ chính sách mật khẩu).
export function formError(perms: string[], payload: ReturnType<typeof userPayload>, editing: AccountUser | null) {
  if (!canManageUsers(perms)) return "Bạn không có quyền quản trị tài khoản. PM chỉ tạo/sửa được tài khoản Leader và Support.";
  if (!canManageRole(perms, payload.roleKey, editing?.roleKey)) return "Bạn không được cấp vai này. PM chỉ tạo/sửa được tài khoản Leader và Support.";
  if (!editing && payload.password.length < 6) return "Mật khẩu ban đầu cần tối thiểu 6 ký tự.";
  return "";
}
// Đổi trạng thái khi sửa: server bắt lý do (giống nút Khóa/Mở).
export const statusChanged = (editing: AccountUser | null, payload: { status: string }) => Boolean(editing && editing.status !== payload.status);

// Khóa/mở: QLDA gửi lại cả bản ghi kèm status mới, password rỗng và lý do.
export function togglePayload(u: AccountUser, reason: string) {
  const { role: _role, emailVerified: _v, createdAt: _c, ...rest } = u;
  return { ...rest, status: u.status === "active" ? "locked" : "active", password: "", reason };
}

// ── Bảng quyền theo vai (permission-matrix.js) ─────────────────────────────
type Domain = { key: string; label: string; group: string; scopeNote?: string };
type Matrix = { PERMISSION_DOMAINS: Domain[]; PERMISSION_GROUPS: string[]; permissionState: (d: Domain, roleKey: string) => "full" | "scoped" | "none" };
export const Matrix = ((matrixModule as { default?: unknown }).default ?? matrixModule) as Matrix;

export function permissionTable(roles: Role[]) {
  return Matrix.PERMISSION_GROUPS.map((group) => ({
    group,
    rows: Matrix.PERMISSION_DOMAINS.filter((d) => d.group === group).map((d) => ({
      key: d.key,
      label: d.label,
      note: d.scopeNote || "",
      states: roles.map((r) => Matrix.permissionState(d, r.key)),
    })),
  }));
}
