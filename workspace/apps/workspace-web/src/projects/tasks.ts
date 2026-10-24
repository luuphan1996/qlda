// Công việc (WBS) — cùng quy tắc với tab Công việc của QLDA (app.js: renderTaskTable,
// getTaskQuantityMap, getTaskDeadlineInfo, handleTaskSubmit; ui-catalog.js: taskActions).
import type { Project } from "../api";

export const EXTERNAL_WORK_TYPE = "Công việc ngoài";
export const WEIGHT_TOLERANCE = 0.01;

export type WbsTask = {
  id: string;
  taskKind?: "normal" | "external" | "rework" | string;
  workType: string;
  workContent: string;
  assignee: string;
  productivityHours: number;
  weight: number;
  workVolume: number;
  baselineVolume?: number;
  volumeUnit: string;
  startDate: string;
  endDate: string;
  status: string;
  statusLocked?: boolean;
  milestoneCode?: string;
  note?: string;
  confirmedProducedQuantity?: number;
  allowedActions?: string[];
  hasPayrollData?: boolean;
  needsDates?: boolean;
};

export const TASK_STATUS: Record<string, string> = {
  planned: "Đã lập kế hoạch",
  ready: "Sẵn sàng",
  in_progress: "Đang thực hiện",
  paused: "Tạm dừng",
  completed: "Hoàn thành sản xuất",
  accepted: "Đã nghiệm thu",
  cancelled: "Đã hủy",
};

// Nút thao tác hiện theo allowedActions server trả về; reason = bắt buộc lý do (như ui-catalog.js).
export const TASK_ACTIONS: Record<string, { label: string; primary?: boolean; danger?: boolean; reason?: boolean; hint?: string }> = {
  start: { label: "Bắt đầu", primary: true },
  pause: { label: "Tạm dừng", reason: true, hint: "Nêu vướng mắc và thời điểm dự kiến tiếp tục" },
  resume: { label: "Tiếp tục", primary: true, reason: true, hint: "Nêu lý do điều chỉnh trạng thái WBS" },
  complete: { label: "Hoàn thành", primary: true },
  reopen: { label: "Hoàn trả công việc", reason: true, hint: "Nêu phát sinh khiến công việc phải làm tiếp" },
  cancel: { label: "Hủy công việc", danger: true, reason: true, hint: "Nêu lý do điều chỉnh trạng thái WBS" },
  restore: { label: "Khôi phục", primary: true, reason: true, hint: "Nêu lý do khôi phục công việc đã hủy" },
  edit: { label: "Sửa" },
  delete: { label: "Xóa", danger: true, reason: true, hint: "Điều chỉnh WBS/kế hoạch dự án" },
};

export const isExternal = (t: Pick<WbsTask, "taskKind">) => String(t.taskKind || "normal") === "external";
export const isDone = (status = "") => ["completed", "accepted", "done"].includes(status);
const isDoing = (status = "") => ["in_progress", "doing"].includes(status);
export function bucket(status = "") {
  if (["planned", "ready", "todo"].includes(status)) return "todo";
  if (isDoing(status)) return "doing";
  if (isDone(status)) return "done";
  return status || "todo";
}

export function displayName(t: WbsTask) {
  if (!isExternal(t)) return t.workType || "Công việc";
  const type = String(t.workType || "").trim();
  const content = String(t.workContent || "").trim();
  if (!type || type.toLowerCase() === EXTERNAL_WORK_TYPE.toLowerCase()) return content || EXTERNAL_WORK_TYPE;
  return type;
}

const midnight = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
const day = (v: string) => {
  const [y, m, d] = String(v || "").slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1).getTime();
};

export function deadline(t: WbsTask, now = new Date()) {
  if (isDone(t.status)) return { key: "done", label: "Đã hoàn thành", score: 5 };
  if (!t.endDate) return { key: "normal", label: "Chờ kế hoạch", score: 4 };
  const days = Math.ceil((day(t.endDate) - midnight(now)) / 86_400_000);
  if (days < 0) return { key: "overdue", label: `Quá hạn ${Math.abs(days)} ngày`, score: 0 };
  if (days === 0) return { key: "today", label: "Hạn hôm nay", score: 1 };
  if (days <= 3) return { key: "soon", label: `Còn ${days} ngày`, score: 2 };
  return { key: "normal", label: `Còn ${days} ngày`, score: 4 };
}

export const needsAttention = (t: WbsTask, now = new Date()) => t.status === "paused" || deadline(t, now).key === "overdue";
export const unlinkedWithOutput = (t: WbsTask) => !isExternal(t) && !t.milestoneCode && Number(t.confirmedProducedQuantity || 0) > 0;

// Lũy kế = sản lượng đã xác nhận; việc đã chốt hoàn thành mà chưa có sản lượng thì coi như đủ kế hoạch.
export function taskProgress(t: WbsTask) {
  const planned = Number(t.baselineVolume || t.workVolume || 0);
  const recorded = Number(t.confirmedProducedQuantity || 0);
  const cumulative = isDone(t.status) && planned > 0 && recorded === 0 ? planned : recorded;
  const percent = isDone(t.status) ? 100 : planned > 0 ? Math.min((cumulative / planned) * 100, 100) : 0;
  return { planned, cumulative, remaining: Math.max(planned - cumulative, 0), percent };
}

// Tổng tỉ trọng dự án (WBS + việc ngoài, trừ việc làm lại) — phải đủ 100% mới gửi duyệt kế hoạch.
export const projectWeight = (tasks: WbsTask[]) => tasks.filter((t) => String(t.taskKind || "normal") !== "rework").reduce((s, t) => s + Number(t.weight || 0), 0);
export const weightComplete = (w: number) => Math.abs(w - 100) <= WEIGHT_TOLERANCE;

export function wbsSummary(visible: WbsTask[], all: WbsTask[]) {
  const official = visible.filter((t) => !isExternal(t));
  const rows = official.map(taskProgress);
  const planned = rows.reduce((s, r) => s + r.planned, 0);
  const cumulative = rows.reduce((s, r) => s + r.cumulative, 0);
  const weight = projectWeight(all);
  const raw = planned > 0 ? Math.min((cumulative / planned) * 100, 100) : 0;
  const weighted = weight > 0 ? official.reduce((s, t, i) => s + rows[i].percent * Number(t.weight || 0), 0) / weight : raw;
  return { count: official.length, planned, cumulative, weight, progress: weighted, done: official.filter((t) => isDone(t.status)).length };
}

export type Flow = "normal" | "external";
export type StatusFilter = "all" | "attention" | "unlinked" | "todo" | "doing" | "paused" | "done";

export function filterTasks(tasks: WbsTask[], flow: Flow, status: StatusFilter, q: string, now = new Date()) {
  const query = q.trim().toLowerCase();
  return tasks
    .filter((t) => (isExternal(t) ? "external" : "normal") === flow)
    .filter((t) =>
      status === "all"
        ? true
        : status === "attention"
          ? needsAttention(t, now)
          : status === "unlinked"
            ? unlinkedWithOutput(t)
            : t.status === status || bucket(t.status) === status,
    )
    .filter((t) => !query || [t.assignee, t.workType, t.workContent, t.note || ""].join(" ").toLowerCase().includes(query));
}

export type SortMode = "priority" | "deadline" | "weight" | "assignee";
const STATUS_PRIORITY: Record<string, number> = { paused: 0, in_progress: 1, doing: 1, ready: 2, planned: 2, todo: 2, completed: 4, accepted: 5, done: 4 };
export function sortTasks(tasks: WbsTask[], mode: SortMode, now = new Date()) {
  return [...tasks].sort((a, b) => {
    if (mode === "deadline") return day(a.endDate) - day(b.endDate);
    if (mode === "weight") return Number(b.weight || 0) - Number(a.weight || 0);
    if (mode === "assignee") return String(a.assignee || "").localeCompare(String(b.assignee || ""), "vi");
    return deadline(a, now).score - deadline(b, now).score || (STATUS_PRIORITY[a.status] ?? 3) - (STATUS_PRIORITY[b.status] ?? 3) || day(a.endDate) - day(b.endDate);
  });
}

export function statusCounts(tasks: WbsTask[], flow: Flow, now = new Date()) {
  const list = tasks.filter((t) => (isExternal(t) ? "external" : "normal") === flow);
  return {
    all: list.length,
    attention: list.filter((t) => needsAttention(t, now)).length,
    unlinked: list.filter(unlinkedWithOutput).length,
    todo: list.filter((t) => bucket(t.status) === "todo").length,
    doing: list.filter((t) => bucket(t.status) === "doing").length,
    paused: list.filter((t) => t.status === "paused").length,
    done: list.filter((t) => bucket(t.status) === "done").length,
  };
}

// Người phụ trách: PM và (nếu chưa bị khóa) Leader của dự án — getProjectTaskAssignees.
export function assignees(project: Pick<Project, "manager" | "leader" | "leaderLocked">) {
  const list = [{ label: `PM - ${project.manager}`, value: project.manager }];
  if (project.leader && !project.leaderLocked) list.push({ label: `Leader - ${project.leader}`, value: project.leader });
  return list;
}

export type TaskForm = {
  kind: Flow;
  workType: string;
  workContent: string;
  externalName: string;
  assignee: string;
  productivityHours: number;
  weight: number;
  workVolume: number;
  volumeUnit: string;
  startDate: string;
  endDate: string;
  note: string;
};

export function taskForm(t?: WbsTask | null): TaskForm {
  const ext = t ? isExternal(t) : false;
  return {
    kind: ext ? "external" : "normal",
    workType: ext ? "" : t?.workType || "",
    workContent: ext ? "" : t?.workContent || "",
    externalName: ext ? t?.workContent || "" : "",
    assignee: t?.assignee || "",
    productivityHours: Number(t?.productivityHours || 0),
    weight: Number(t?.weight || 0),
    workVolume: Number(t?.workVolume || 0),
    volumeUnit: t?.volumeUnit || "",
    startDate: t?.startDate?.slice(0, 10) || "",
    endDate: t?.endDate?.slice(0, 10) || "",
    note: t?.note || "",
  };
}

// Payload POST/PUT /tasks: việc dự án không gửi ngày (ngày ăn theo kế hoạch thi công).
export function taskPayload(f: TaskForm) {
  if (f.kind === "external")
    return {
      taskKind: "external",
      assignee: "",
      workType: EXTERNAL_WORK_TYPE,
      workContent: f.externalName.trim(),
      productivityHours: 0,
      weight: Number(f.weight || 0),
      workVolume: 0,
      volumeUnit: "",
      startDate: f.startDate,
      endDate: f.endDate,
      note: f.note.trim(),
    };
  return {
    taskKind: "normal",
    assignee: f.assignee.trim(),
    workType: f.workType.trim(),
    workContent: f.workContent.trim() || f.workType.trim(),
    productivityHours: Number(f.productivityHours || 0),
    weight: Number(f.weight || 0),
    workVolume: Number(f.workVolume || 0),
    volumeUnit: f.volumeUnit.trim(),
    startDate: "",
    endDate: "",
    note: f.note.trim(),
  };
}

export function taskFormError(f: TaskForm, ctx: { project: Pick<Project, "leader" | "leaderLocked">; tasks: WbsTask[]; editingId?: string; editingAssignee?: string }) {
  if (f.kind === "external") {
    if (!f.externalName.trim()) return "Vui lòng nhập tên công việc ngoài.";
    if (!f.startDate || !f.endDate) return "Công việc ngoài phải có đủ ngày bắt đầu và ngày kết thúc.";
    if (f.startDate > f.endDate) return "Ngày kết thúc công việc phải sau hoặc bằng ngày bắt đầu.";
    return "";
  }
  if (!f.workType.trim()) return "Vui lòng nhập tên công việc.";
  if (!f.assignee.trim()) return "Vui lòng chọn PM hoặc Leader đang phụ trách dự án.";
  if (ctx.project.leaderLocked && f.assignee === ctx.project.leader && ctx.editingAssignee !== ctx.project.leader) return "Leader đã bị lock trong dự án, không thể giao việc mới.";
  const other = ctx.tasks.filter((t) => t.id !== ctx.editingId && !isExternal(t)).reduce((s, t) => s + Number(t.weight || 0), 0);
  const next = other + Number(f.weight || 0);
  if (next > 100 + WEIGHT_TOLERANCE)
    return `Tổng tỉ trọng công việc không được vượt 100%. Hiện tại sẽ thành ${Number(next.toFixed(2))}% (còn trống ${Number(Math.max(100 - other, 0).toFixed(2))}%).`;
  return "";
}

// Nhân sự tối thiểu để kịp hạn (khối lượng ÷ (năng suất × số ngày)) — gợi ý hiển thị trong form.
export function minimumStaff(f: Pick<TaskForm, "workVolume" | "productivityHours" | "startDate" | "endDate">) {
  const volume = Number(f.workVolume || 0);
  const productivity = Number(f.productivityHours || 0);
  if (!volume || !productivity || !f.startDate || !f.endDate) return 0;
  const days = Math.max(1, Math.round((day(f.endDate) - day(f.startDate)) / 86_400_000) + 1);
  return Math.ceil(volume / (productivity * days));
}
