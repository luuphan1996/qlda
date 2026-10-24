import type { Capabilities } from "./api";
import ROLLOUT from "../../../services/web-admin/src/module-rollout.json";
import type { View } from "./route";
import type { IconName } from "./ui/Icon";

// Một nguồn duy nhất cho menu Workspace: nhãn, biểu tượng, chỗ trên mobile và
// quyền cần có. Ẩn/hiện theo /api/identity/capabilities (permission-matrix.js),
// không viết cứng theo vai trò ở từng màn.
export type NavGroup = "ops" | "resources" | "admin";
export const NAV_GROUPS: { key: NavGroup; label: string }[] = [
  { key: "ops", label: "Vận hành" },
  { key: "resources", label: "Tài nguyên phòng" },
  { key: "admin", label: "Quản trị" },
];

export type NavItem = {
  view: View;
  label: string;
  icon: IconName;
  // Nhóm trên thanh bên: vận hành hằng ngày → tài nguyên phòng → quản trị hệ thống.
  group: NavGroup;
  // Có trên thanh điều hướng dưới của mobile; mục còn lại nằm trong "Thêm".
  mobile: boolean;
  // Miền quyền (permission-matrix.js) phải khác "none" thì mới hiện.
  requires?: string;
  // Hoặc: có một trong các quyền identity-service (capabilities.permissions).
  requiresAny?: string[];
  // Leader đang là PM của ít nhất một dự án cũng được mở (canCreateRoot của server).
  orManager?: boolean;
};

export const NAV: NavItem[] = [
  { view: "today", label: "Hôm nay", icon: "home", group: "ops", mobile: true },
  { view: "work", label: "Việc của tôi", icon: "check", group: "ops", mobile: true },
  { view: "chat", label: "Trao đổi", icon: "chat", group: "ops", mobile: true },
  { view: "projects", label: "Dự án", icon: "folder", group: "ops", mobile: true },
  // Người duyệt các mục chờ duyệt (sản lượng, chấm công, CR…) là Admin/BLĐ, PM, Leader;
  // register:manage (RAID) có đúng tập vai trò đó: Support = "none".
  { view: "approvals", label: "Phê duyệt", icon: "approve", group: "ops", mobile: false, requires: "register:manage" },
  // Tài liệu phòng TKDA: mọi vai đều xem; server lọc theo phân vùng (Tài liệu Phòng chỉ Admin/BLĐ).
  { view: "handbook", label: "Tài liệu phòng", icon: "book", group: "resources", mobile: false },
  // Quản lý tài sản phòng: chỉ Admin (asset:manage = isAssetAdmin trên server).
  { view: "assets", label: "Quản lý tài sản", icon: "box", group: "resources", mobile: false, requires: "asset:manage" },
  // Quản trị tài khoản: Admin/PM quản trị (PM chỉ Leader/Support), BLĐ chỉ xem.
  { view: "users", label: "Quản trị tài khoản", icon: "user", group: "admin", mobile: false, requiresAny: ["user:manage", "user:manage:subordinate", "user:read"] },
  // Biểu mẫu báo cáo + lịch tạo báo cáo: Admin/BLĐ/PM (project:create) hoặc Leader đang là PM dự án.
  { view: "report-templates", label: "Biểu mẫu báo cáo", icon: "report", group: "admin", mobile: false, requires: "project:create", orManager: true },
  // Cấu hình hệ thống (sao lưu dữ liệu): Admin/BLĐ; khôi phục chỉ Admin (server kiểm lại).
  { view: "settings", label: "Cấu hình hệ thống", icon: "settings", group: "admin", mobile: false, requires: "system:backup" },
  // Cấu hình bot: Admin/BLĐ và PM (project:create = full), Leader/Support không có.
  { view: "bots", label: "Cấu hình bot", icon: "bot", group: "admin", mobile: false, requires: "project:create" },
];

// Dự phòng khi chưa tải được capabilities: khớp permissionState() hiện tại.
const FALLBACK: Record<string, string[]> = {
  "register:manage": ["project-admin", "department-leadership", "project-manager", "project-leader"],
  "project:create": ["project-admin", "department-leadership", "project-manager"],
  "asset:manage": ["project-admin"],
  "system:backup": ["project-admin", "department-leadership"],
};

export function can(caps: Capabilities | null | undefined, role: string, domain: string) {
  const state = caps?.domains?.[domain]?.state;
  if (state) return state !== "none";
  return FALLBACK[domain]?.includes(role) ?? false;
}

// Dự phòng khi chưa tải được capabilities: quyền tài khoản theo vai (identity-service roleGroups).
const FALLBACK_PERMISSIONS: Record<string, string[]> = {
  "project-admin": ["user:manage"],
  "department-leadership": ["user:read"],
  "project-manager": ["user:manage:subordinate"],
};
export function permissionsOf(caps: Capabilities | null | undefined, role: string) {
  return caps?.permissions || FALLBACK_PERMISSIONS[role] || [];
}

export function visibleNav(caps: Capabilities | null | undefined, role: string, managesProject = false) {
  const perms = permissionsOf(caps, role);
  return NAV.filter(
    (item) =>
      ((!item.requires || can(caps, role, item.requires)) && (!item.requiresAny || item.requiresAny.some((p) => perms.includes(p)))) ||
      (item.orManager && role === "project-leader" && managesProject),
  );
}

export function canOpen(view: View, caps: Capabilities | null | undefined, role: string, managesProject = false) {
  return visibleNav(caps, role, managesProject).some((item) => item.view === view);
}

export function mobileNav(items: NavItem[]) {
  return { primary: items.filter((item) => item.mobile), more: items.filter((item) => !item.mobile) };
}

// Phân hệ còn chạy trên web QLDA (module-rollout.json, state "qlda"): hiện trong menu
// Workspace thành nhóm "Trên QLDA" để mọi việc đều bắt đầu từ một nơi.
export type QldaLink = { key: string; label: string; icon: string; hash: string };
export function qldaLinks(role: string): QldaLink[] {
  return ROLLOUT.modules
    .filter((m) => m.state === "qlda" && (!("roles" in m) || !m.roles || (m.roles as string[]).includes(role)))
    .map((m) => ({ key: m.key, label: m.label, icon: (m as { icon?: string }).icon || "↗", hash: m.qlda }));
}

// Menu theo nhóm, bỏ nhóm rỗng (vai trò không có mục nào trong nhóm).
export function groupedNav(items: NavItem[]) {
  return NAV_GROUPS.map((g) => ({ ...g, items: items.filter((item) => item.group === g.key) })).filter((g) => g.items.length);
}

export function navLabel(view: View) {
  return NAV.find((item) => item.view === view)?.label || "";
}
