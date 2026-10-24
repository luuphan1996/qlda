// Form dự án (tạo ở danh sách, sửa ở tab Cấu hình) — cùng payload và quy tắc với
// handleSubmit / applyHcnsProjectRequest của QLDA.
import type { DirectoryUser, HcnsPerson, HcnsProjectRequest, Project } from "../api";
import { sheet } from "../export";
import { signalOf } from "../today/portfolio";

export const PROJECT_STATUS: [string, string][] = [
  ["planned", "Chưa chạy"],
  ["active", "Đang thực hiện"],
  ["paused", "Tạm dừng"],
  ["completed", "Hoàn thành"],
];
export const projectStatusOf = (p: Pick<Project, "status" | "completed">) => p.status || (p.completed ? "completed" : "active");

export type ProjectFormValues = {
  projectCode: string;
  name: string;
  manager: string;
  leader: string;
  leaderStartDate: string;
  leaderEndDate: string;
  investor: string;
  siteLocation: string;
  status: string;
  deliveryOutputUnit: string;
  startDate: string;
  endDate: string;
  note: string;
};

const d10 = (v?: string | null) => (v ? String(v).slice(0, 10) : "");
export function formValues(p?: Project | null): ProjectFormValues {
  return {
    projectCode: p?.projectCode || "",
    name: p?.name || "",
    manager: p?.manager || "",
    leader: p?.leader || "",
    leaderStartDate: d10(p?.leaderStartDate || p?.startDate),
    leaderEndDate: d10(p?.leaderEndDate || p?.endDate),
    investor: p?.investor || "",
    siteLocation: p?.siteLocation || "",
    status: p ? projectStatusOf(p) : "active",
    deliveryOutputUnit: p?.deliveryOutputUnit || "",
    startDate: d10(p?.startDate),
    endDate: d10(p?.endDate),
    note: p?.note || "",
  };
}

export function validateProject(v: ProjectFormValues) {
  // Cùng các trường bắt buộc với validateProject của project-service.
  if (!v.name.trim()) return "Vui lòng nhập tên dự án.";
  if (!v.investor.trim()) return "Vui lòng nhập tên chủ đầu tư.";
  if (!v.startDate || !v.endDate) return "Vui lòng nhập đủ ngày bắt đầu và ngày kết thúc.";
  if (v.startDate > v.endDate) return "Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.";
  return "";
}

// "Tên (Mã NV)" — dạng QLDA lưu ở projects.manager/leader để khớp quyền theo mã.
export const assignment = (u: DirectoryUser) => `${u.fullName} (${u.employeeCode})`;
// PM có thể chọn tài khoản PM hoặc Leader; Leader chỉ chọn tài khoản Leader.
export function assignableUsers(users: DirectoryUser[], role: "project-manager" | "project-leader") {
  return users
    .filter((u) => u.status === "active" && (role === "project-manager" ? ["project-manager", "project-leader"].includes(u.roleKey) : u.roleKey === role))
    .sort((a, b) => a.fullName.localeCompare(b.fullName, "vi"));
}

export function projectPayload(v: ProjectFormValues, opts: { existing?: Project | null; canPickManager: boolean; users: DirectoryUser[]; hcnsLeaders?: HcnsPerson[] }) {
  const picked = opts.users.find((u) => assignment(u) === v.manager);
  return {
    projectCode: v.projectCode.trim(),
    name: v.name.trim(),
    manager: v.manager.trim(),
    // Chỉ Admin/BLĐ đổi PM; người khác giữ nguyên tài khoản PM đang gắn.
    managerUserId: opts.canPickManager ? picked?.id || (v.manager ? opts.existing?.managerUserId : null) || null : opts.existing?.managerUserId || null,
    leader: v.leader.trim(),
    leaderStartDate: v.leaderStartDate || "",
    leaderEndDate: v.leaderEndDate || "",
    leaderLocked: opts.existing?.leaderLocked || false,
    investor: v.investor.trim(),
    siteLocation: v.siteLocation.trim(),
    status: v.status,
    deliveryOutputUnit: v.deliveryOutputUnit.trim(),
    startDate: v.startDate,
    endDate: v.endDate,
    note: v.note.trim(),
    completed: v.status === "completed",
    hcnsLeaders: opts.hcnsLeaders || undefined,
  };
}

export function hcnsStatusToProjectStatus(value = "") {
  const status = value.trim().toLowerCase();
  if (["completed", "complete", "done", "hoan thanh", "da hoan thanh"].includes(status)) return "completed";
  if (["paused", "pause", "tam dung", "on hold"].includes(status)) return "paused";
  if (["planned", "pending", "draft", "cho duyet", "chua chay", "moi tao"].includes(status)) return "planned";
  return "active";
}

export function peopleSummary(rows: HcnsPerson[] = [], fallback = "chưa có") {
  if (!rows.length) return fallback;
  return (
    rows
      .slice(0, 5)
      .map((p) => [p.fullName, p.employeeCode ? `(${p.employeeCode})` : ""].filter(Boolean).join(" "))
      .join(", ") + (rows.length > 5 ? `, +${rows.length - 5}` : "")
  );
}

export function applyHcns(v: ProjectFormValues, item: HcnsProjectRequest): ProjectFormValues {
  const note = [item.note || "", item.requestId ? `HCNS Request: ${item.requestId}` : "", `Leader HCNS: ${peopleSummary(item.leaders)}`, `Nhân sự tham gia HCNS: ${peopleSummary(item.personnel)}`]
    .filter(Boolean)
    .join("\n");
  return {
    ...v,
    projectCode: item.projectCode || v.projectCode,
    name: item.projectName || v.name,
    investor: item.investorName || v.investor,
    siteLocation: item.siteLocation || v.siteLocation,
    status: item.operationStatus ? hcnsStatusToProjectStatus(item.operationStatus) : v.status,
    startDate: d10(item.startDate) || v.startDate,
    endDate: d10(item.endDate) || v.endDate,
    note: note || v.note,
  };
}

// Tín hiệu dự án (getProjectSignal của QLDA) — dùng cho file Excel danh sách dự án.
export function projectSignal(p: Pick<Project, "status" | "completed" | "startDate" | "endDate">, now = new Date()) {
  return signalOf(p, now).label;
}

export function projectsExportSheet(projects: Project[], now = new Date()) {
  const label = (p: Project) => PROJECT_STATUS.find(([v]) => v === projectStatusOf(p))?.[1] || "Đang thực hiện";
  const vn = (d?: string) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");
  return sheet(
    "Danh sách dự án",
    ["STT", "Mã dự án", "Tên dự án", "CĐT", "Vị trí dự án", "Ngày bắt đầu", "Ngày kết thúc", "Trạng thái vận hành", "Tín hiệu", "Ghi chú"],
    projects.map((p, i) => [i + 1, p.projectCode || "", p.name || "", p.investor || "", p.siteLocation || "", vn(p.startDate), vn(p.endDate), label(p), projectSignal(p, now), p.note || ""]),
  );
}
