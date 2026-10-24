// Biểu mẫu báo cáo (màn #/report-templates của QLDA) — cùng quy tắc với app.js:
// rptSlug, syncRptFieldsFromDom, saveReportTemplate (key duy nhất, chỉ gửi nguồn khác "manual"),
// openReportScheduleModal/saveReportSchedule. Server: operational-work.js
// (validateReportFields, sanitizeReportSource, upsertTemplate) là hàng rào thật.

export type FieldType = "section" | "number" | "progress" | "issue-list" | "text";
export type ProductionLine = { taskId: string; multiplier: number };
export type FieldSource =
  | { kind: "manual" }
  | { kind: "attendance"; mode: "fulltime" | "parttime" | "present"; thresholdHours: number }
  | { kind: "equipment"; assetDeviceTypeLike: string[]; externalTypeLike: string[]; status?: string }
  | { kind: "production"; lines: ProductionLine[]; planFromTaskVolume?: boolean; planOverride?: number };
export type ReportField = { key: string; label: string; type: FieldType; group?: string; unit?: string; cumulative?: boolean; source?: FieldSource; uid?: string };
// Khóa riêng của form (không gửi lên server) để đổi thứ tự đầu mục không làm lệch ô nhập.
let uidSeq = 0;
const uid = () => `f${++uidSeq}`;
export type ReportTemplate = {
  id: string;
  name: string;
  work_type: "daily_report" | "weekly_report" | string;
  project_id: string | null;
  active: boolean;
  fields: ReportField[];
};
export type ReportSchedule = {
  id: string;
  projectId: string;
  projectName?: string;
  workType: "daily_report" | "weekly_report" | string;
  generationTime: string;
  dueTime: string;
  dueOffsetDays: number;
  weekDays: number[];
  evidenceRequired: boolean;
  active: boolean;
};

export const WORK_TYPES: [string, string][] = [
  ["daily_report", "Báo cáo ngày"],
  ["weekly_report", "Báo cáo tuần"],
];
export const reportTypeLabel = (workType: string) => (workType === "weekly_report" ? "Báo cáo tuần" : "Báo cáo ngày");
export const WEEKDAYS: [number, string][] = [
  [1, "T2"],
  [2, "T3"],
  [3, "T4"],
  [4, "T5"],
  [5, "T6"],
  [6, "T7"],
  [7, "CN"],
];
export const FIELD_TYPE: Record<FieldType, string> = { section: "Nhóm", number: "Số", progress: "Tiến độ", "issue-list": "KK/ĐX", text: "Chữ" };

// Quyền như canManageReportTemplates + canCreateRoot: Admin/BLĐ/PM, hoặc Leader đang là PM của dự án.
export const TEMPLATE_ROLES = ["project-admin", "department-leadership", "project-manager"];
export const canManageTemplates = (role: string, managesProject: boolean) => TEMPLATE_ROLES.includes(role) || (role === "project-leader" && managesProject);
// Lịch báo cáo: Admin/BLĐ mọi dự án; còn lại chỉ dự án mình là PM (assertProjectCreatorAccess).
export const isPrivileged = (role: string) => role === "project-admin" || role === "department-leadership";

// Mẫu đầu mục mới theo nút "+ Nhóm/Số liệu/Tiến độ/Khó khăn/Ghi chú" của QLDA.
export function newField(type: FieldType): ReportField {
  if (type === "progress") return { uid: uid(), key: "", label: "", type, unit: "trang", source: { kind: "production", lines: [], planFromTaskVolume: true } };
  if (type === "issue-list") return { uid: uid(), key: "", label: "Khó khăn & Đề xuất", type };
  if (type === "number") return { uid: uid(), key: "", label: "", type, unit: "", cumulative: false, source: { kind: "manual" } };
  return { uid: uid(), key: "", label: "", type };
}

// Nạp biểu mẫu vào form: giữ bản sao sâu của nguồn để sửa không đụng dữ liệu gốc.
export function editableFields(fields: ReportField[] = []): ReportField[] {
  return fields.map((f) => ({
    uid: uid(),
    key: f.key || "",
    label: f.label || "",
    type: f.type || "text",
    unit: f.unit || "",
    cumulative: Boolean(f.cumulative),
    source: f.source && typeof f.source === "object" ? JSON.parse(JSON.stringify(f.source)) : f.type === "progress" ? { kind: "production", lines: [], planFromTaskVolume: true } : { kind: "manual" },
  }));
}

// Đổi loại nguồn của đầu mục số: tham số mặc định như rptSourceParamsHtml.
export function sourceOfKind(kind: string): FieldSource {
  if (kind === "attendance") return { kind, mode: "fulltime", thresholdHours: 6 };
  if (kind === "equipment") return { kind, assetDeviceTypeLike: [], externalTypeLike: [] };
  if (kind === "production") return { kind, lines: [{ taskId: "", multiplier: 1 }] };
  return { kind: "manual" };
}

export function slug(label: string) {
  const base = String(label || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/);
  if (!base[0]) return `field${Date.now().toString(36)}`;
  return base.map((word, i) => (i === 0 ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())).join("");
}
export const splitPatterns = (value: string) =>
  String(value || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

// Payload như saveReportTemplate: key tự sinh và không trùng; chỉ số liệu/tiến độ mang nguồn.
export function templatePayload(form: { name: string; workType: string; projectId: string; active: boolean; fields: ReportField[] }) {
  const name = form.name.trim();
  if (!name) return { error: "Vui lòng nhập tên biểu mẫu." };
  if (!form.fields.length) return { error: "Cần ít nhất một đầu mục." };
  const used = new Set<string>();
  const fields: ReportField[] = [];
  for (const f of form.fields) {
    const label = (f.label || "").trim();
    if (!label) return { error: "Mỗi đầu mục cần có nhãn hiển thị." };
    const key = (f.key || "").trim() || slug(f.type === "section" ? `sec ${label}` : label);
    let unique = key;
    let n = 2;
    while (used.has(unique)) unique = `${key}${n++}`;
    used.add(unique);
    const entry: ReportField = { key: unique, label, type: f.type };
    if ((f.type === "number" || f.type === "progress") && f.unit?.trim()) entry.unit = f.unit.trim();
    if (f.type === "number" && f.cumulative) entry.cumulative = true;
    if ((f.type === "number" || f.type === "progress") && f.source && f.source.kind !== "manual") entry.source = cleanSource(f.source, f.type);
    fields.push(entry);
  }
  return { payload: { name, workType: form.workType, projectId: form.projectId || null, active: form.active, fields } };
}

function cleanSource(source: FieldSource, type: FieldType): FieldSource {
  if (source.kind !== "production") return source;
  const out: FieldSource = { kind: "production", lines: source.lines.map((l) => ({ taskId: l.taskId, multiplier: Number(l.multiplier) || 1 })) };
  if (type === "progress") {
    out.planFromTaskVolume = source.planFromTaskVolume !== false;
    if (!out.planFromTaskVolume && source.planOverride != null && !Number.isNaN(Number(source.planOverride))) out.planOverride = Number(source.planOverride);
  }
  return out;
}

export function templateStats(tpl: Pick<ReportTemplate, "fields">) {
  const fields = Array.isArray(tpl.fields) ? tpl.fields : [];
  const numbers = fields.filter((f) => f.type === "number");
  return { total: fields.length, numbers: numbers.length, cumulative: numbers.filter((f) => f.cumulative).length };
}

// ---- Lịch tạo & giao báo cáo ----

export type ScheduleForm = Omit<ReportSchedule, "id" | "projectName">;
export function scheduleForm(s?: ReportSchedule | null): ScheduleForm {
  const workType = s?.workType || "daily_report";
  return {
    projectId: s?.projectId || "",
    workType,
    generationTime: s?.generationTime || "16:45",
    dueTime: s?.dueTime || "23:59",
    dueOffsetDays: s?.dueOffsetDays ?? 0,
    weekDays: s?.weekDays?.length ? [...s.weekDays] : workType === "weekly_report" ? [5] : [1, 2, 3, 4, 5],
    evidenceRequired: Boolean(s?.evidenceRequired),
    active: s ? s.active !== false : true,
  };
}
export function scheduleError(form: ScheduleForm) {
  if (!form.projectId) return "Vui lòng chọn dự án.";
  if (!form.weekDays.length) return "Chọn ít nhất một ngày trong tuần.";
  return "";
}
export function scheduleSummary(s: ReportSchedule) {
  const days = [...s.weekDays].sort((a, b) => a - b).map((d) => WEEKDAYS.find(([n]) => n === d)?.[1] || String(d)).join(", ") || "—";
  const offset = s.dueOffsetDays > 0 ? ` (${s.dueOffsetDays === 1 ? "hôm sau" : `+${s.dueOffsetDays} ngày`})` : "";
  return `Tạo ${s.generationTime || "--"} · hạn ${s.dueTime || "--"}${offset} · ${days}${s.evidenceRequired ? " · cần minh chứng" : ""}`;
}
// Mỗi dự án chỉ có một lịch cho mỗi loại (server: ON CONFLICT (project_id, code)).
export function existingSchedule(list: ReportSchedule[], projectId: string, workType: string, editingId = "") {
  return list.find((s) => s.projectId === projectId && s.workType === workType && s.id !== editingId) || null;
}
