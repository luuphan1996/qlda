import type { IconName } from "../ui/Icon";
import ROLLOUT from "../../../../services/web-admin/src/module-rollout.json";
// Phân hệ của hub dự án. Nhóm, nhãn và quyền theo vai trò giữ đúng như
// services/web-admin/src/ui-catalog.js để người dùng QLDA thấy quen.
// native = đã chạy trong workspace; còn lại mở đúng tab trên web QLDA. Trạng thái lấy từ
// services/web-admin/src/module-rollout.json — cùng file web QLDA đọc để gợi ý/chuyển hướng.
export type SectionKey =
  | "overview"
  | "chat"
  | "work"
  | "tasks"
  | "production"
  | "timeline"
  | "risk"
  | "acceptance"
  | "staff"
  | "attendance"
  | "equipment"
  | "cost"
  | "contracts"
  | "config"
  | "audit";

export type Section = {
  key: SectionKey;
  label: string;
  group: "overview" | "execution" | "resources" | "more";
  icon: IconName;
  native: boolean;
  roles?: string[];
  qldaTab?: string;
  hint: string;
  // partial: Workspace làm được một phần; qldaOnly = việc vẫn làm trên QLDA.
  state?: RolloutState;
  qldaOnly?: string[];
};

export type RolloutState = "qlda" | "partial" | "both" | "workspace";
type RolloutEntry = string | { state?: string; workspaceCan?: string[]; qldaOnly?: string[] };

// Mục projectTabs là chuỗi trạng thái (định dạng cũ) hoặc object.
export function rolloutOf(value: RolloutEntry | undefined): { state: RolloutState; qldaOnly: string[] } | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string") return { state: value as RolloutState, qldaOnly: [] };
  return { state: (value.state || "qlda") as RolloutState, qldaOnly: value.qldaOnly || [] };
}

const MANAGE = ["department-leadership", "project-admin", "project-manager"];

export const GROUPS: { key: Section["group"]; label: string }[] = [
  { key: "overview", label: "Điều hành" },
  { key: "execution", label: "Thực hiện" },
  { key: "resources", label: "Nguồn lực" },
  { key: "more", label: "Quản trị" },
];

const SECTION_LIST: Section[] = [
  { key: "overview", label: "Tổng quan", group: "overview", icon: "overview", native: true, hint: "Tiến độ, dự báo, mốc và cảnh báo" },
  { key: "chat", label: "Trao đổi", group: "overview", icon: "chat", native: true, hint: "Các phòng trao đổi của dự án" },
  { key: "work", label: "Việc", group: "overview", icon: "check", native: true, hint: "Hộp việc của dự án" },
  { key: "tasks", label: "Công việc (WBS)", group: "execution", icon: "list", native: false, qldaTab: "tasks", hint: "Đầu mục công việc, khối lượng, tỉ trọng" },
  { key: "production", label: "Sản lượng", group: "execution", icon: "output", native: true, qldaTab: "production", hint: "Nhập và xác nhận sản lượng theo ngày" },
  { key: "timeline", label: "Kế hoạch", group: "execution", icon: "plan", native: false, qldaTab: "timeline", hint: "Kế hoạch gốc, mốc, S-Curve" },
  { key: "risk", label: "Rủi ro", group: "execution", icon: "risk", native: false, qldaTab: "risk", roles: MANAGE, hint: "Rủi ro, vấn đề, yêu cầu thay đổi" },
  { key: "acceptance", label: "Nghiệm thu", group: "execution", icon: "accept", native: false, qldaTab: "acceptance", roles: [...MANAGE, "project-leader"], hint: "Hạng mục bàn giao và đợt nghiệm thu" },
  { key: "staff", label: "Nhân sự", group: "resources", icon: "users", native: true, qldaTab: "staff", hint: "Nhân sự tham gia dự án" },
  { key: "attendance", label: "Chấm công", group: "resources", icon: "clock", native: true, qldaTab: "attendance", hint: "Công, OT, đối soát và duyệt" },
  { key: "equipment", label: "Thiết bị", group: "resources", icon: "tool", native: true, qldaTab: "equipment", hint: "Thiết bị nhận/trả, thuê/mượn" },
  { key: "cost", label: "Chi phí", group: "more", icon: "money", native: false, qldaTab: "cost", hint: "Lương, thanh toán, dự toán" },
  { key: "contracts", label: "Hợp đồng", group: "more", icon: "contract", native: false, qldaTab: "contracts", roles: MANAGE, hint: "Hợp đồng và thanh toán theo đợt" },
  { key: "config", label: "Cấu hình", group: "more", icon: "settings", native: false, qldaTab: "config", roles: MANAGE, hint: "Thông tin, PM/Leader, cấu hình lương" },
  { key: "audit", label: "Nhật ký", group: "more", icon: "history", native: false, qldaTab: "audit", hint: "Nhật ký thao tác của dự án" },
];

// "chat"/"work" là phân hệ mới của Workspace (không có tab tương ứng trên QLDA).
export const SECTIONS: Section[] = SECTION_LIST.map((s) => {
  if (s.key === "chat" || s.key === "work") return s;
  const rollout = rolloutOf((ROLLOUT.projectTabs as Record<string, RolloutEntry>)[s.key]);
  return rollout ? { ...s, native: rollout.state !== "qlda", state: rollout.state, qldaOnly: rollout.qldaOnly } : s;
});

export function visibleSections(role: string) {
  return SECTIONS.filter((s) => !s.roles || s.roles.includes(role));
}

export function sectionOf(key: string | null | undefined, role: string): Section {
  return visibleSections(role).find((s) => s.key === key) || SECTIONS[0];
}

// Mức sức khỏe dự án (health engine: HIGH → risk, MEDIUM → watch).
export const HEALTH: Record<string, { label: string; tone: string }> = {
  risk: { label: "Cần xử lý", tone: "danger" },
  watch: { label: "Cần theo dõi", tone: "warn" },
  ok: { label: "Ổn định", tone: "ok" },
  "": { label: "Đang tính…", tone: "muted" },
};

// Số ngày lịch từ hôm nay tới ngày kết thúc (0 = hôm nay, âm = đã qua).
export function daysUntil(date: string, now = new Date()) {
  if (!date) return null;
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  const end = new Date(y, m - 1, d).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((end - today) / 86_400_000);
}

export function deadlineText(date: string, completed: boolean, now = new Date()) {
  const days = daysUntil(date, now);
  if (days == null) return "Chưa có ngày kết thúc";
  if (completed) return "Đã hoàn thành";
  if (days < 0) return `Trễ ${-days} ngày`;
  if (days === 0) return "Kết thúc hôm nay";
  return `Còn ${days} ngày`;
}

// "Võ Lý Anh Trung (NV031)" → "Võ Lý Anh Trung"
export function personName(text: string) {
  return String(text || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
}

export function vnDate(value: string) {
  if (!value) return "—";
  const [y, m, d] = value.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function num(value: number | null | undefined, digits = 0) {
  return Number(value || 0).toLocaleString("vi-VN", { maximumFractionDigits: digits });
}
