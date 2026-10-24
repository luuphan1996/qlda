// Kế hoạch thi công — cùng quy tắc với tab Kế hoạch của QLDA (app.js: renderConstructionPlan,
// constructionReadinessIssues, constructionAutoLagDays, planFeasibilityCheck, pendingPlanFixes,
// buildGanttColumns). Đường găng dùng chung services/web-admin/src/plan-cpm.js với QLDA.
import * as cpmModule from "../../../../services/web-admin/src/plan-cpm.js";
import type { WbsTask } from "./tasks";

type CpmResult = { byKey: Map<string, { totalFloat: number; critical: boolean }>; criticalKeys: Set<string>; hasCycle: boolean };
type CpmApi = {
  computeCriticalPath(items: PlanItem[]): CpmResult;
  normalizeItemNo(itemNo: string): string;
  isAncestorNo(parentNo: string, childNo: string): boolean;
};
export const Cpm = ((cpmModule as { default?: unknown }).default ?? (globalThis as unknown as { PlanCpm: CpmApi }).PlanCpm) as CpmApi;

export type DependencyType = "FS" | "SS" | "FF" | "SF";
export type PlanItem = {
  id?: string;
  clientKey?: string;
  predecessorKey?: string;
  predecessorId?: string | null;
  itemNo: string;
  content: string;
  startDate: string;
  endDate: string;
  milestoneStage?: string;
  workKind?: string;
  wbsReference?: string;
  dependencyType?: string;
  lagDays?: number;
  itemType?: string;
  level?: number;
};
export type PlanStatus = "draft" | "submitted" | "active" | "rejected" | "superseded";
export type ConstructionPlan = { id: string; version: number; status: PlanStatus; title?: string; revisionReason?: string; reviewReason?: string; items?: PlanItem[] };
export type PlanFix = {
  kind: "task_without_plan_row" | "unlinked_wbs_reference" | "date_mismatch" | "plan_row_behind_forecast" | string;
  severity?: string;
  itemNo?: string;
  taskName?: string;
  field?: string;
  current?: string;
  suggested?: string | { content?: string; startDate?: string; endDate?: string; wbsReference?: string };
  message: string;
};
export type PlanWbsCheck = { hasPlan?: boolean; planVersion?: number; activeVersionId?: string; mismatches?: unknown[]; fixes?: PlanFix[]; inSync?: boolean };
export type ProgressRow = { taskId: string; name: string; unit?: string; remainingQuantity?: number; forecastDate?: string | null };
export type ProgressDetail = { today?: string; rows?: ProgressRow[] };

export const STAGES = [
  { code: "SETUP", label: "Setup dự án", required: true },
  { code: "PILOT", label: "Triển khai pilot", required: false },
  { code: "ROLLOUT", label: "Triển khai đồng loạt", required: true },
  { code: "ACCEPTANCE", label: "Nghiệm thu dự án", required: true },
  { code: "MILESTONE", label: "Milestone", required: false },
];
export const stageLabel = (code?: string) => STAGES.find((s) => s.code === code)?.label || "";
export const PLAN_STATUS: Record<string, string> = { draft: "Nháp", submitted: "Chờ duyệt", active: "Đang áp dụng", rejected: "Từ chối", superseded: "Hết hiệu lực" };
export const DEPENDENCY: Record<DependencyType, string> = {
  FS: "FS · Kết thúc → Bắt đầu",
  SS: "SS · Bắt đầu → Bắt đầu",
  FF: "FF · Kết thúc → Kết thúc",
  SF: "SF · Bắt đầu → Kết thúc",
};
export const NO_WBS = "Không gắn WBS";

export const itemKey = (item: PlanItem, index = 0) => String(item.clientKey || item.id || `row-${index + 1}`);
export const predecessorOf = (item: PlanItem) => String(item.predecessorKey || item.predecessorId || "");
export const dependencyOf = (item: PlanItem) => (["FS", "SS", "FF", "SF"].includes(String(item.dependencyType || "").toUpperCase()) ? String(item.dependencyType).toUpperCase() : "FS") as DependencyType;
export const workKindOf = (item: PlanItem) => (String(item.workKind || "") === "external" ? "external" : "wbs");
export const wbsRefOf = (item: PlanItem) => String(item.wbsReference || "").trim() || NO_WBS;

// Bản lưu → bản nháp đang sửa: khóa dòng = id, tiền nhiệm trỏ theo khóa dòng.
export const toDraft = (items: PlanItem[] = []) => items.map((item) => ({ ...item, clientKey: item.id, predecessorKey: item.predecessorId || item.predecessorKey || "" }));

// TT La Mã = giai đoạn; số nguyên = nhóm; còn lại (1.1, 2.3.1…) = công việc.
export function rowKind(itemNo = "") {
  const text = String(itemNo).trim();
  if (/^[IVXLCDM]+$/i.test(text)) return { itemType: "phase", level: 0 };
  if (/^\d+$/.test(text)) return { itemType: "group", level: 1 };
  return { itemType: "task", level: 2 };
}

const dayIndex = (v: string) => {
  const t = String(v || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? Math.round(Date.parse(`${t}T00:00:00Z`) / 86_400_000) : null;
};
// Số ngày tính cả ngày bắt đầu và kết thúc.
export function durationDays(start: string, end: string) {
  const a = dayIndex(start);
  const b = dayIndex(end);
  return a == null || b == null ? 0 : Math.max(b - a + 1, 1);
}

// Lag = khoảng cách giữa mốc neo của tiền nhiệm và mốc bị ràng buộc của dòng (đúng công thức backend).
export function autoLagDays(item: PlanItem, predecessor: PlanItem | null | undefined, type: string = "FS") {
  if (!predecessor) return 0;
  const t = String(type || "FS").toUpperCase();
  const anchor = dayIndex(String((["FS", "FF"].includes(t) ? predecessor.endDate : predecessor.startDate) || ""));
  const target = dayIndex(String((["FS", "SS"].includes(t) ? item.startDate : item.endDate) || ""));
  if (anchor == null || target == null) return Number(item.lagDays || 0);
  return Math.max(-365, Math.min(365, target - anchor));
}

// Mốc hiệu lực: của chính dòng, hoặc kế thừa từ dòng cha gần nhất theo TT.
export function stageOf(items: PlanItem[], item: PlanItem) {
  const own = String(item.milestoneStage || "");
  if (own) return own;
  const no = Cpm.normalizeItemNo(item.itemNo);
  if (!no) return "";
  let best: { no: string; stage: string } | null = null;
  for (const candidate of items) {
    const stage = String(candidate.milestoneStage || "");
    if (!stage) continue;
    const cno = Cpm.normalizeItemNo(candidate.itemNo);
    if (!Cpm.isAncestorNo(cno, no)) continue;
    if (!best || cno.length > best.no.length) best = { no: cno, stage };
  }
  return best ? best.stage : "";
}

// Dòng lá = không dòng nào là con của nó theo TT. Chỉ dòng lá bị ràng buộc mốc/WBS.
export function isLeaf(items: PlanItem[], index: number) {
  const item = items[index];
  if (!item) return false;
  const no = Cpm.normalizeItemNo(item.itemNo);
  if (!no) return true;
  return !items.some((c) => Cpm.isAncestorNo(no, Cpm.normalizeItemNo(c.itemNo)));
}

export function wbsOptions(tasks: WbsTask[], current?: string) {
  const options = [NO_WBS];
  tasks
    .filter((t) => String(t.taskKind || "normal") !== "external")
    .forEach((t) => {
      const label = t.workType || t.workContent || "WBS";
      if (!options.includes(label)) options.push(label);
    });
  if (current && !options.includes(current)) options.push(current);
  return options;
}

// Điều kiện gửi duyệt (chạy lại hai luật chặn của backend): phủ đủ mốc bắt buộc; dòng lá có mốc; dòng lá WBS gắn đầu việc.
export function readinessIssues(items: PlanItem[]) {
  const stages = new Set(items.map((i) => stageOf(items, i)).filter(Boolean));
  const issues: string[] = STAGES.filter((s) => s.required && !stages.has(s.code)).map((s) => `Chưa có nội dung nào cho mốc bắt buộc “${s.label}”.`);
  let missingStage = 0;
  let missingWbs = 0;
  items.forEach((item, index) => {
    if (!isLeaf(items, index)) return;
    if (!stageOf(items, item)) missingStage += 1;
    if (workKindOf(item) === "wbs" && wbsRefOf(item) === NO_WBS) missingWbs += 1;
  });
  if (missingStage) issues.push(`${missingStage} dòng chi tiết chưa gán Mốc.`);
  if (missingWbs) issues.push(`${missingWbs} dòng chi tiết loại WBS chưa gắn đầu việc có sản lượng.`);
  return issues;
}

// Quyền: sửa/gửi/tạo điều chỉnh — Admin/BLĐ hoặc PM phụ trách; duyệt/từ chối — Admin/BLĐ.
export function planRights(role: string, access?: { role?: string }) {
  const admin = ["project-admin", "department-leadership"].includes(role);
  return { edit: admin || access?.role === "manager", approve: admin };
}
export function canDeletePlan(plan: ConstructionPlan | null | undefined, rights: { edit: boolean; approve: boolean }) {
  if (!plan || plan.status === "submitted") return false;
  return ["draft", "rejected"].includes(plan.status) ? rights.edit : rights.approve;
}

// Bản gửi lưu: đảm bảo có khóa dòng và loại dòng theo TT.
export function itemsPayload(items: PlanItem[]) {
  return items.map((item, index) => ({ ...item, clientKey: item.clientKey || item.id || `row-${Date.now()}-${index}`, ...rowKind(item.itemNo) }));
}

// ---------- Đối chiếu với tiến độ WBS ----------
function taskLookup(tasks: WbsTask[]) {
  const map = new Map<string, WbsTask>();
  tasks
    .filter((t) => String(t.taskKind || "normal") !== "external")
    .forEach((t) => [t.workType, t.workContent, `WBS ${t.workType || ""}`].filter(Boolean).forEach((v) => map.set(String(v).trim().toLowerCase(), t)));
  return map;
}
function detailFor(item: PlanItem, detail: ProgressDetail | null | undefined, tasks: WbsTask[]) {
  const ref = wbsRefOf(item);
  if (ref === NO_WBS || !detail?.rows) return null;
  const key = ref.trim().toLowerCase().replace(/^wbs\s+/, "");
  const byName = new Map(detail.rows.map((r) => [String(r.name || "").trim().toLowerCase(), r]));
  const map = taskLookup(tasks);
  const task = map.get(key) || map.get(`wbs ${key}`);
  return byName.get(key) || (task ? detail.rows.find((r) => r.taskId === task.id) || null : null);
}
const d10 = (v?: string | null) => (v ? String(v).slice(0, 10) : "");
const dayDiff = (from: string, to: string) => (dayIndex(to) ?? 0) - (dayIndex(from) ?? 0);

export const SLIP_TOLERANCE = 5;
// Kế hoạch còn giữ được hạn không: so hạn từng dòng với ngày WBS dự báo xong.
export function feasibility(items: PlanItem[], detail: ProgressDetail | null | undefined, tasks: WbsTask[], todayText = new Date().toISOString().slice(0, 10)) {
  const today = d10(detail?.today) || todayText;
  const late: { index: number; itemNo: string; content: string; ref: string; planEndDate: string; forecastDate: string; slipDays: number; overdue: boolean; remaining: number; unit: string }[] = [];
  let linked = 0;
  let unknown = 0;
  let planEnd = "";
  let forecastEnd = "";
  items.forEach((item, index) => {
    const row = detailFor(item, detail, tasks);
    if (!row) return;
    linked += 1;
    const end = d10(item.endDate);
    const remaining = Number(row.remainingQuantity || 0);
    if (remaining <= 0) return;
    const forecast = d10(row.forecastDate);
    if (!forecast) {
      unknown += 1;
      return;
    }
    if (end && end > planEnd) planEnd = end;
    if (forecast > forecastEnd) forecastEnd = forecast;
    if (!end || forecast <= end) return;
    late.push({
      index,
      itemNo: item.itemNo || "—",
      content: item.content || wbsRefOf(item),
      ref: wbsRefOf(item),
      planEndDate: end,
      forecastDate: forecast,
      slipDays: dayDiff(end, forecast),
      overdue: dayDiff(today, end) < 0,
      remaining,
      unit: row.unit || "đơn vị",
    });
  });
  late.sort((a, b) => b.slipDays - a.slipDays);
  const maxSlip = late.length ? late[0].slipDays : 0;
  const status = !linked ? "no_data" : late.length ? (late.some((r) => r.overdue) || maxSlip > SLIP_TOLERANCE ? "not_feasible" : "at_risk") : "ok";
  return { status, rows: late, linked, unknown, maxSlip, planEnd, forecastEnd, projectSlipDays: planEnd && forecastEnd && forecastEnd > planEnd ? dayDiff(planEnd, forecastEnd) : 0 };
}

// Dòng sắp/đã quá hạn hoặc dự báo trễ hạn (cảnh báo kèm vào hàng đợi cần sửa).
export function planWarnings(items: PlanItem[], detail: ProgressDetail | null | undefined, tasks: WbsTask[], todayText = new Date().toISOString().slice(0, 10)) {
  const today = d10(detail?.today) || todayText;
  const out: { itemNo: string; ref: string; tone: "danger" | "warning"; message: string }[] = [];
  const num = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
  const vn = (v: string) => v.split("-").reverse().join("/");
  items.forEach((item) => {
    const row = detailFor(item, detail, tasks);
    if (!row) return;
    const remaining = Number(row.remainingQuantity || 0);
    const end = d10(item.endDate);
    const days = end ? dayDiff(today, end) : 999;
    const lateForecast = Boolean(row.forecastDate && end && d10(row.forecastDate) > end && remaining > 0);
    const near = days >= 0 && days <= 3 && remaining > 0;
    const overdue = days < 0 && remaining > 0;
    if (!lateForecast && !near && !overdue) return;
    out.push({
      itemNo: item.itemNo || "—",
      ref: wbsRefOf(item),
      tone: overdue || lateForecast ? "danger" : "warning",
      message: overdue
        ? `Đã quá hạn ${num(Math.abs(days))} ngày, WBS còn ${num(remaining)} ${row.unit || "đơn vị"}.`
        : lateForecast
          ? `Dự báo WBS đạt ${vn(d10(row.forecastDate))}, sau hạn kế hoạch ${vn(end)}.`
          : `Còn ${num(days)} ngày đến hạn, WBS còn ${num(remaining)} ${row.unit || "đơn vị"}.`,
    });
  });
  return out;
}

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();
export function fixRowIndex(items: PlanItem[], fix: PlanFix) {
  if (fix.kind === "task_without_plan_row") return -1;
  if (fix.field === "wbsReference") return items.findIndex((i) => norm(i.itemNo) === norm(fix.itemNo) && norm(wbsRefOf(i)) === norm(fix.current));
  return items.findIndex((i) => norm(i.itemNo) === norm(fix.itemNo));
}

// Việc còn phải sửa trên bản nháp: hàng đợi của backend (bỏ mục đã xử lý ngay trên bản nháp) + dòng trễ dự báo.
export function pendingFixes(queue: PlanFix[], items: PlanItem[], detail: ProgressDetail | null | undefined, tasks: WbsTask[]) {
  const inVerdict = new Set(feasibility(items, detail, tasks).rows.map((r) => norm(r.itemNo)));
  const forecast: PlanFix[] = planWarnings(items, detail, tasks)
    .filter((w) => !inVerdict.has(norm(w.itemNo)))
    .map((w) => ({ kind: "plan_row_behind_forecast", severity: w.tone === "danger" ? "high" : "medium", itemNo: w.itemNo, taskName: w.ref, field: "endDate", current: "", suggested: "", message: `Dòng ${w.itemNo} (${w.ref}): ${w.message}` }));
  const resolved = (fix: PlanFix) => {
    if (fix.kind === "task_without_plan_row") return items.some((i) => norm(wbsRefOf(i)) === norm(fix.taskName));
    if (fix.kind === "unlinked_wbs_reference") return fixRowIndex(items, fix) === -1;
    if (fix.kind === "date_mismatch") {
      const index = fixRowIndex(items, fix);
      return index >= 0 && norm((items[index] as Record<string, unknown>)[fix.field || ""]) === norm(fix.suggested);
    }
    return false;
  };
  return [...queue.filter((f) => !resolved(f)), ...forecast];
}

// ---------- Gantt ----------
export type GanttScale = "day" | "week" | "month";
export const UNIT_WIDTH: Record<GanttScale, number> = { day: 30, week: 54, month: 96 };
const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const diffDays = (a: Date, b: Date) => Math.round((dayStart(b).getTime() - dayStart(a).getTime()) / 86_400_000);
export const parseDay = (v: string) => {
  const [y, m, d] = String(v || "").slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
export type GanttColumn = { start: Date; end: Date; label: string; sub?: string; group: string; weekend?: boolean };

export function ganttColumns(rangeStart: Date, rangeEnd: Date, scale: GanttScale): GanttColumn[] {
  const cols: GanttColumn[] = [];
  if (scale === "month") {
    let c = new Date(rangeStart.getFullYear(), rangeStart.getMonth(), 1);
    while (c <= rangeEnd) {
      const next = new Date(c.getFullYear(), c.getMonth() + 1, 1);
      cols.push({ start: c, end: addDays(next, -1), label: `Th${c.getMonth() + 1}`, group: String(c.getFullYear()) });
      c = next;
    }
    return cols;
  }
  if (scale === "week") {
    let c = addDays(rangeStart, -((rangeStart.getDay() + 6) % 7)); // tuần bắt đầu thứ Hai
    while (c <= rangeEnd) {
      cols.push({ start: c, end: addDays(c, 6), label: `${String(c.getDate()).padStart(2, "0")}/${String(c.getMonth() + 1).padStart(2, "0")}`, sub: `T${c.getMonth() + 1}`, group: `Th${c.getMonth() + 1}/${c.getFullYear()}` });
      c = addDays(c, 7);
    }
    return cols;
  }
  let c = dayStart(rangeStart);
  while (c <= rangeEnd) {
    const wd = c.getDay();
    cols.push({ start: c, end: c, label: String(c.getDate()).padStart(2, "0"), sub: WEEKDAY[wd], weekend: wd === 0 || wd === 6, group: `Th${c.getMonth() + 1}/${c.getFullYear()}` });
    c = addDays(c, 1);
  }
  return cols;
}

export function groupColumns(cols: GanttColumn[]) {
  const groups: { label: string; span: number }[] = [];
  cols.forEach((c) => {
    const last = groups[groups.length - 1];
    if (last && last.label === c.group) last.span += 1;
    else groups.push({ label: c.group, span: 1 });
  });
  return groups;
}

// Vị trí ngang (px) của một ngày trong lưới cột, nội suy trong ô chứa ngày đó.
export function offsetFor(cols: GanttColumn[], unit: number, date: Date) {
  if (!cols.length || date <= cols[0].start) return 0;
  const last = cols[cols.length - 1];
  if (date > last.end) return cols.length * unit;
  for (let i = 0; i < cols.length; i += 1) {
    const c = cols[i];
    if (date >= c.start && date <= c.end) return i * unit + (diffDays(c.start, date) / (diffDays(c.start, c.end) + 1)) * unit;
  }
  return 0;
}
