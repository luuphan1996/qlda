// Tài liệu phòng TKDA (màn #/handbook của QLDA) — cùng quy tắc với app.js:
// HANDBOOK_SCOPE_CATEGORIES, canWriteHandbookDoc (gương handbookWritePermissionError của
// project-service), handbookSurveyGroups/MonthKey, handleHandbookDocumentSubmit.
import type { Project } from "../api";
import { projectStatusOf } from "../projects/project-form";

export type HandbookScope = "handbook" | "department" | "survey" | "project";
export type HandbookStatus = "active" | "draft" | "archived";
export type HandbookDoc = {
  id: string;
  category: string;
  title: string;
  description: string;
  url: string;
  attachmentId: string;
  attachmentName: string;
  version: string;
  effectiveDate: string;
  status: HandbookStatus | string;
  milestoneCode: string;
  scope: HandbookScope;
  projectId: string;
  projectName: string;
  ownerId: string;
  ownerName: string;
  ownerEmployeeCode: string;
  updatedBy: string;
  createdAt?: string;
  updatedAt?: string;
};
export type SurveyRankEntry = { ownerKey: string; name: string; employeeCode: string; count: number };
export type SurveyLevel = {
  employeeCode: string;
  total: number;
  level: number;
  levelName: string;
  levelIcon?: string;
  nextName?: string | null;
  remaining?: number;
};
export type SurveyTier = { level: number; name: string; min: number; icon?: string };
export type SurveyBoard = {
  monthKey: string;
  ranking: SurveyRankEntry[];
  champion: SurveyRankEntry | null;
  tied: SurveyRankEntry[];
  levelTiers?: SurveyTier[];
  levels?: SurveyLevel[];
};

export const SCOPE_LABEL: Record<HandbookScope, string> = {
  handbook: "Sổ tay triển khai",
  department: "Tài liệu Phòng",
  survey: "Báo cáo khảo sát",
  project: "Tài liệu dự án",
};

export const SCOPE_CATEGORIES: Record<HandbookScope, [string, string][]> = {
  handbook: [
    ["forms", "Biểu mẫu phòng"],
    ["processes", "Quy trình triển khai"],
    ["rules", "Quy định triển khai"],
    ["tools", "Công cụ phần mềm"],
  ],
  department: [
    ["dept-internal", "Nội bộ phòng"],
    ["dept-hr", "Nhân sự"],
    ["dept-finance", "Tài chính"],
    ["dept-other", "Khác"],
  ],
  survey: [
    ["survey-report", "Báo cáo khảo sát"],
    ["survey-field", "Dữ liệu hiện trường"],
    ["survey-other", "Khác"],
  ],
  project: [
    ["project-report", "Báo cáo"],
    ["project-doc", "Văn bản - tài liệu"],
    ["project-letter", "Công văn liên quan"],
    ["project-drawing", "Bản vẽ - hồ sơ kỹ thuật"],
    ["project-other", "Khác"],
  ],
};

// 4 danh mục Sổ tay: tiêu đề và câu khi trống giống các khối tĩnh trong index.html của QLDA.
export const GUIDE_SECTIONS: { key: string; tab: string; title: string; hint: string; empty: string }[] = [
  {
    key: "forms",
    tab: "Biểu mẫu phòng",
    title: "Kho biểu mẫu dùng trong dự án",
    hint: "Biểu mẫu Word/Excel/PDF hoặc liên kết nội bộ, có version và ngày hiệu lực.",
    empty: "Chưa có biểu mẫu hiệu lực. Admin có thể tải tệp lên hoặc gắn liên kết ở thư viện bên dưới.",
  },
  {
    key: "processes",
    tab: "Quy trình triển khai",
    title: "Luồng triển khai chuẩn",
    hint: "Quy trình phòng thống nhất về tiếp nhận, lập kế hoạch, triển khai và nghiệm thu dự án.",
    empty: "Chưa có quy trình hiệu lực. Khi có tài liệu, dự án sẽ nhận gợi ý theo milestone phù hợp.",
  },
  {
    key: "rules",
    tab: "Quy định triển khai",
    title: "Nguyên tắc vận hành nội bộ",
    hint: "Quy định về cập nhật tiến độ, điều chuyển thiết bị, phân quyền và trách nhiệm dự án.",
    empty: "Chưa có quy định hiệu lực. Cập nhật quy định để người dùng tra cứu đúng version đang áp dụng.",
  },
  {
    key: "tools",
    tab: "Công cụ phần mềm triển khai",
    title: "Danh mục công cụ dùng trong phòng",
    hint: "Phần mềm, hệ thống và liên kết công cụ phục vụ triển khai dự án.",
    empty: "Chưa có công cụ hoặc liên kết hiệu lực. Thêm địa chỉ truy cập hoặc tệp hướng dẫn để đội triển khai dùng ngay trong hệ thống.",
  },
];

// Mốc mặc định của server (PLAN_MILESTONE_STAGES): validateHandbookDocument chỉ nhận các mã này.
export const MILESTONES: [string, string][] = [
  ["SETUP", "Setup dự án"],
  ["PILOT", "Triển khai pilot"],
  ["ROLLOUT", "Triển khai đồng loạt"],
  ["ACCEPTANCE", "Nghiệm thu dự án"],
  ["MILESTONE", "Milestone"],
];
export const milestoneName = (code: string) => MILESTONES.find(([c]) => c === code)?.[1] || code;

export const STATUS_LABEL: Record<string, string> = { active: "Hiệu lực", draft: "Nháp", archived: "Lưu trữ" };

const SHORT_GUIDE: Record<string, string> = { forms: "Biểu mẫu", processes: "Quy trình", rules: "Quy định", tools: "Công cụ" };
export function categoryLabel(category: string, scope?: HandbookScope) {
  if (scope && scope !== "handbook") return SCOPE_CATEGORIES[scope].find(([k]) => k === category)?.[1] || category || "Khác";
  return SHORT_GUIDE[category] || category || "Khác";
}

export const scopeOf = (doc: Pick<HandbookDoc, "scope">): HandbookScope => doc.scope || "handbook";

// Phân vùng tài liệu như loadHandbookDocuments: Sổ tay tách riêng, phần còn lại theo scope.
export function splitDocs(all: HandbookDoc[]) {
  return {
    handbook: all.filter((d) => scopeOf(d) === "handbook"),
    department: all.filter((d) => d.scope === "department"),
    survey: all.filter((d) => d.scope === "survey"),
    project: all.filter((d) => d.scope === "project"),
  };
}

export function todayIso(now = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

// "Đang dùng" khi hiệu lực và đã tới ngày hiệu lực (tính hết ngày hôm nay).
export function isEffective(doc: Pick<HandbookDoc, "status" | "effectiveDate">, today = todayIso()) {
  if (doc.status !== "active") return false;
  const date = String(doc.effectiveDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return true;
  return date <= today;
}
export function effectiveState(doc: Pick<HandbookDoc, "status" | "effectiveDate">, today = todayIso()) {
  if (isEffective(doc, today)) return { key: "effective", label: "Đang dùng" };
  if (doc.status !== "active") return { key: doc.status || "inactive", label: STATUS_LABEL[doc.status] || doc.status || "Hiệu lực" };
  return { key: "future", label: "Chưa tới ngày hiệu lực" };
}

// Thứ tự thẻ Sổ tay: đang dùng trước, rồi ngày hiệu lực mới nhất, rồi cập nhật mới nhất.
export function sortGuide(docs: HandbookDoc[], today = todayIso()) {
  return [...docs].sort(
    (a, b) =>
      Number(isEffective(b, today)) - Number(isEffective(a, today)) ||
      String(b.effectiveDate || "").localeCompare(String(a.effectiveDate || "")) ||
      String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")),
  );
}

export const isAdminLike = (role: string) => role === "project-admin" || role === "department-leadership";

// Gương handbookWritePermissionError. Server vẫn là hàng rào thật; hàm này chỉ quyết định
// có hiện nút thao tác hay không. `access.manage` của dự án = getProjectAccess().manage.
export function canWrite(role: string, doc: { scope?: HandbookScope; projectId?: string }, projects: Pick<Project, "id" | "access">[]) {
  const scope = doc.scope || "handbook";
  if (scope === "handbook" || scope === "department") return isAdminLike(role);
  if (isAdminLike(role)) return true;
  if (scope === "survey" && !doc.projectId) return role === "project-manager" || role === "project-leader";
  const project = projects.find((p) => p.id === doc.projectId);
  return Boolean(project?.access?.manage);
}

// Tệp nội bộ /api/projects/files/<id>/download cần token: mở bằng FileViewer trong Workspace.
export function internalFileId(doc: Pick<HandbookDoc, "url" | "attachmentId">) {
  const match = /^\/api\/projects\/files\/([0-9a-f-]{36})(?:\/download)?(?:[?#].*)?$/i.exec(doc.url || "");
  if (match) return match[1];
  return !doc.url && doc.attachmentId ? doc.attachmentId : "";
}
export function externalUrl(doc: Pick<HandbookDoc, "url">) {
  return /^https?:\/\//i.test(doc.url || "") ? doc.url : "";
}

// ---- Báo cáo khảo sát: nhóm theo người nộp → tháng ----

export function surveyOwner(doc: HandbookDoc) {
  const employeeCode = String(doc.ownerEmployeeCode || "").trim().toUpperCase();
  return {
    name: String(doc.ownerName || doc.updatedBy || "Chưa xác định nhân sự"),
    employeeCode,
    routeCode: employeeCode || "CHUA-XAC-DINH",
  };
}
export function surveyMonthKey(doc: Pick<HandbookDoc, "effectiveDate" | "createdAt">) {
  const match = String(doc.effectiveDate || doc.createdAt || "").match(/^(\d{4})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}` : "unknown";
}
export function monthLabel(key: string) {
  if (!/^\d{4}-\d{2}$/.test(key)) return "Chưa xác định tháng";
  const [y, m] = key.split("-");
  return `Tháng ${Number(m)}/${y}`;
}
// Đường dẫn tháng dạng MM-YYYY như QLDA (#/handbook/work/survey/<mã>/<MM-YYYY>).
export function monthRoute(key: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(key);
  return match ? `${match[2]}-${match[1]}` : "chua-xac-dinh";
}
export function routeMonthKey(route: string) {
  if (route.toLowerCase() === "chua-xac-dinh") return "unknown";
  const match = /^(\d{2})-(\d{4})$/.exec(route);
  if (!match || Number(match[1]) < 1 || Number(match[1]) > 12) return "";
  return `${match[2]}-${match[1]}`;
}

export type SurveyGroup = { owner: ReturnType<typeof surveyOwner>; months: Map<string, HandbookDoc[]>; docs: HandbookDoc[] };
export function surveyGroups(docs: HandbookDoc[]) {
  const owners = new Map<string, SurveyGroup>();
  for (const doc of docs) {
    const owner = surveyOwner(doc);
    if (!owners.has(owner.routeCode)) owners.set(owner.routeCode, { owner, months: new Map(), docs: [] });
    const bucket = owners.get(owner.routeCode)!;
    const key = surveyMonthKey(doc);
    if (!bucket.months.has(key)) bucket.months.set(key, []);
    bucket.months.get(key)!.push(doc);
    bucket.docs.push(doc);
  }
  return owners;
}
export function filterSurvey(docs: HandbookDoc[], keyword: string, category: string) {
  const q = keyword.trim().toLowerCase();
  return docs.filter((doc) => {
    if (category && doc.category !== category) return false;
    if (!q) return true;
    const owner = surveyOwner(doc);
    return [owner.name, owner.employeeCode, doc.title, doc.description, doc.projectName, doc.attachmentName].some((v) => String(v || "").toLowerCase().includes(q));
  });
}

export const championCode = (board?: SurveyBoard | null) => String(board?.champion?.employeeCode || "").toUpperCase();
export function levelOf(board: SurveyBoard | null | undefined, routeCode: string) {
  const code = routeCode.toUpperCase();
  if (!code || code === "CHUA-XAC-DINH") return null;
  const entry = (board?.levels || []).find((item) => String(item.employeeCode || "").toUpperCase() === code);
  return entry && entry.level > 0 ? entry : null;
}
export function levelHint(entry: SurveyLevel) {
  return entry.nextName ? `${entry.total} báo cáo luỹ kế · còn ${entry.remaining} để lên ${entry.nextName}` : `${entry.total} báo cáo luỹ kế · cấp cao nhất`;
}

// ---- Tài liệu dự án ----

const OPEN_STATUSES = ["active", "paused", "planned"];
export function visibleProjects(projects: Project[], keyword: string, showClosed: boolean) {
  const q = keyword.trim().toLowerCase();
  return projects.filter((p) => {
    if (!showClosed && !OPEN_STATUSES.includes(projectStatusOf(p))) return false;
    if (!q) return true;
    return [p.name, p.projectCode, p.manager, p.leader, p.investor].some((v) => String(v || "").toLowerCase().includes(q));
  });
}
export function docCounts(docs: HandbookDoc[]) {
  const counts: Record<string, number> = {};
  for (const doc of docs) if (doc.projectId) counts[doc.projectId] = (counts[doc.projectId] || 0) + 1;
  return counts;
}

// ---- Form thêm/sửa ----

export type DocForm = {
  id: string;
  scope: HandbookScope;
  projectId: string;
  category: string;
  title: string;
  description: string;
  url: string;
  attachmentId: string;
  version: string;
  effectiveDate: string;
  milestoneCode: string;
  status: string;
};
export function formOf(doc: HandbookDoc | null, scope: HandbookScope, category = "", projectId = "", today = todayIso()): DocForm {
  const active = doc ? scopeOf(doc) : scope;
  const categories = SCOPE_CATEGORIES[active].map(([k]) => k);
  const wanted = doc?.category || category;
  return {
    id: doc?.id || "",
    scope: active,
    projectId: doc?.projectId || projectId,
    category: categories.includes(wanted) ? wanted : categories[0],
    title: doc?.title || "",
    description: doc?.description || "",
    url: doc?.url || "",
    attachmentId: doc?.attachmentId || "",
    version: doc?.version || "v1",
    // Báo cáo khảo sát mặc định ngày hôm nay (dùng để xếp vào tháng báo cáo).
    effectiveDate: String(doc?.effectiveDate || "").slice(0, 10) || (active === "survey" && !doc ? today : ""),
    milestoneCode: doc?.milestoneCode || "",
    status: doc?.status || "active",
  };
}

// Payload như handleHandbookDocumentSubmit: URL nhập tay ưu tiên hơn tệp vừa tải lên.
// Khác QLDA: khi sửa và chọn tệp mới, ô liên kết đang là URL tệp nội bộ cũ thì thay bằng
// tệp mới (QLDA giữ URL cũ nên tệp vừa tải lên không bao giờ được mở).
export function docPayload(form: DocForm, uploaded?: { id: string; url?: string } | null) {
  const needsProject = form.scope === "project" || form.scope === "survey";
  const manual = form.url.trim();
  const url = uploaded?.url && (!manual || /^\/api\/projects\/files\//.test(manual)) ? uploaded.url : manual || uploaded?.url || "";
  return {
    id: form.id || undefined,
    scope: form.scope,
    projectId: needsProject ? form.projectId : "",
    category: form.category,
    title: form.title.trim(),
    description: form.description.trim(),
    url,
    attachmentId: uploaded?.id || form.attachmentId || "",
    version: form.version.trim() || "v1",
    effectiveDate: form.effectiveDate || "",
    milestoneCode: form.scope === "handbook" ? form.milestoneCode : "",
    status: form.status || "active",
  };
}
export function formError(form: DocForm, hasFile: boolean) {
  if (!form.title.trim()) return "Thiếu tên tài liệu";
  if (form.scope === "project" && !form.projectId) return "Vui lòng chọn dự án cho tài liệu.";
  if (!form.url.trim() && !form.attachmentId && !hasFile) return "Cần nhập liên kết hoặc chọn tệp tải lên.";
  return "";
}
// Báo cáo khảo sát chưa gắn dự án dùng kind riêng để server cho PM/Leader upload.
export const uploadKind = (scope: HandbookScope, projectId: string) => (scope === "survey" && !projectId ? "handbook-survey" : "handbook");

// ---- Điều hướng ----

export type HandbookRoute = { tab: "guide" | "work"; sub: string; person: string; month: string; project: string };
const LEGACY_GUIDE = ["forms", "processes", "rules", "tools"];
export const WORK_SUBS = ["department", "survey", "project"];

export function routeOf(params: URLSearchParams): HandbookRoute {
  const tab = params.get("tab") === "work" ? "work" : "guide";
  const raw = params.get("sub") || "";
  const sub = tab === "guide" ? (LEGACY_GUIDE.includes(raw) ? raw : "forms") : WORK_SUBS.includes(raw) ? raw : "survey";
  return {
    tab,
    sub,
    person: sub === "survey" ? (params.get("person") || "").trim() : "",
    month: sub === "survey" ? (params.get("month") || "").trim() : "",
    project: sub === "project" ? params.get("project") || "" : "",
  };
}

// Link QLDA "#/handbook/<tab>/<sub>/<ngữ cảnh>/<chi tiết>" (kể cả bookmark cũ "#/handbook/rules")
// → tham số màn Workspace. Thông báo "Ông trùm khảo sát" của server dùng dạng này.
export function paramsFromQlda(hash: string): Record<string, string> | null {
  const match = /^#\/handbook(?:\/([^?#]*))?(?:\?.*)?$/.exec(hash);
  if (!match) return null;
  const parts = (match[1] || "").split("/").filter(Boolean).map((p) => decodeURIComponent(p));
  if (!parts.length) return {};
  if (LEGACY_GUIDE.includes(parts[0])) return { tab: "guide", sub: parts[0] };
  if (parts[0] === "guide") return parts[1] && LEGACY_GUIDE.includes(parts[1]) ? { tab: "guide", sub: parts[1] } : { tab: "guide" };
  if (parts[0] !== "work") return {};
  const sub = WORK_SUBS.includes(parts[1] || "") ? parts[1] : "survey";
  const out: Record<string, string> = { tab: "work", sub };
  if (sub === "survey" && parts[2]) out.person = parts[2];
  if (sub === "survey" && parts[3]) out.month = parts[3];
  if (sub === "project" && parts[2]) out.project = parts[2];
  return out;
}
