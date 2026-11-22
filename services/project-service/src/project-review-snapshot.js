"use strict";

const { createHash, randomUUID } = require("crypto");

const SCHEMA_VERSION = "2.0";
const VIETNAM_TIME_ZONE = "Asia/Ho_Chi_Minh";
const DONE_TASK_STATUSES = new Set(["accepted", "completed", "done"]);
const TERMINAL_REPORT_STATUSES = new Set([
  "submitted", "approved", "completed", "done", "closed", "cancelled",
]);
const NORMAL_TASK_KINDS = new Set(["", "normal"]);
const MIN_OBSERVED_DAYS = 3;
const RECENT_WORK_DAYS = 7;

function num(value) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(num(value) * factor) / factor;
}

function clamp(value, minimum = 0, maximum = 100) {
  return Math.min(Math.max(num(value), minimum), maximum);
}

function dateOnly(value) {
  if (!value) return "";
  if (value instanceof Date) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: VIETNAM_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(value);
  }
  return String(value).slice(0, 10);
}

function todayInVietnam(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: VIETNAM_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function normalizeAsOf(value, now = new Date()) {
  const fallback = todayInVietnam(now);
  if (value == null || value === "") return fallback;
  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const error = new Error("asOf phải theo định dạng YYYY-MM-DD.");
    error.statusCode = 400;
    throw error;
  }
  const parsed = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
    const error = new Error("asOf không phải ngày hợp lệ.");
    error.statusCode = 400;
    throw error;
  }
  return text;
}

function utcDate(value) {
  const text = dateOnly(value);
  return text ? new Date(`${text}T00:00:00Z`) : null;
}

function addCalendarDays(value, days) {
  const date = utcDate(value);
  if (!date) return "";
  date.setUTCDate(date.getUTCDate() + Number(days || 0));
  return date.toISOString().slice(0, 10);
}

function differenceCalendarDays(left, right) {
  const leftDate = utcDate(left);
  const rightDate = utcDate(right);
  if (!leftDate || !rightDate) return null;
  return Math.round((leftDate - rightDate) / 86400000);
}

function isBillableDay(value, holidaySet = new Set()) {
  const date = utcDate(value);
  if (!date) return false;
  return date.getUTCDay() !== 0 && !holidaySet.has(dateOnly(value));
}

function nextBillableDay(value, holidaySet = new Set()) {
  let cursor = dateOnly(value);
  let guard = 0;
  while (cursor && !isBillableDay(cursor, holidaySet) && guard < 370) {
    cursor = addCalendarDays(cursor, 1);
    guard += 1;
  }
  return cursor;
}

function addBillableDays(value, days, holidaySet = new Set()) {
  let cursor = nextBillableDay(value, holidaySet);
  if (!cursor) return "";
  let remaining = Math.max(Math.trunc(Number(days || 0)), 0);
  while (remaining > 0) {
    cursor = addCalendarDays(cursor, 1);
    cursor = nextBillableDay(cursor, holidaySet);
    remaining -= 1;
  }
  return cursor;
}

function addSignedBillableDays(value, days, holidaySet = new Set()) {
  const amount = Math.trunc(Number(days || 0));
  if (amount >= 0) return addBillableDays(value, amount, holidaySet);
  let cursor = dateOnly(value);
  let remaining = Math.abs(amount);
  while (cursor && remaining > 0) {
    cursor = addCalendarDays(cursor, -1);
    if (isBillableDay(cursor, holidaySet)) remaining -= 1;
  }
  return cursor;
}

function countBillableDays(fromValue, toValue, holidaySet = new Set()) {
  const from = utcDate(fromValue);
  const to = utcDate(toValue);
  if (!from || !to || from > to) return 0;
  let total = 0;
  for (const cursor = new Date(from); cursor <= to; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const day = cursor.toISOString().slice(0, 10);
    if (isBillableDay(day, holidaySet)) total += 1;
  }
  return total;
}

function recentBillableDates(asOf, count = RECENT_WORK_DAYS, holidaySet = new Set()) {
  const dates = [];
  let cursor = dateOnly(asOf);
  let guard = 0;
  while (cursor && dates.length < count && guard < 400) {
    if (isBillableDay(cursor, holidaySet)) dates.push(cursor);
    cursor = addCalendarDays(cursor, -1);
    guard += 1;
  }
  return dates;
}

function previousBillableDay(value, holidaySet = new Set()) {
  let cursor = addCalendarDays(value, -1);
  let guard = 0;
  while (cursor && !isBillableDay(cursor, holidaySet) && guard < 370) {
    cursor = addCalendarDays(cursor, -1);
    guard += 1;
  }
  return cursor;
}

function freshnessThroughDate(asOf, generatedAt = "", holidaySet = new Set(), cutoffHour = 17) {
  if (!generatedAt) return asOf;
  const instant = new Date(generatedAt);
  if (Number.isNaN(instant.getTime())) return asOf;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: VIETNAM_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant).map((part) => [part.type, part.value]));
  const localDate = `${parts.year}-${parts.month}-${parts.day}`;
  if (localDate === asOf && Number(parts.hour || 0) < cutoffHour) {
    return previousBillableDay(asOf, holidaySet);
  }
  return asOf;
}

function snapshotRevision(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 20);
}

function taskField(task, camel, snake, fallback = "") {
  if (task[camel] != null) return task[camel];
  if (task[snake] != null) return task[snake];
  return fallback;
}

function taskName(task = {}) {
  return String(taskField(task, "workType", "work_type")
    || taskField(task, "workContent", "work_content")
    || "");
}

function normalTasks(tasks = []) {
  return tasks.filter((task) => {
    const kind = String(taskField(task, "taskKind", "task_kind", "normal") || "normal").toLowerCase();
    const status = String(task.status || "").toLowerCase();
    return NORMAL_TASK_KINDS.has(kind) && status !== "cancelled";
  });
}

// Các đầu việc chiếm trọng số trong kế hoạch: WBS thường + việc ngoài (không
// tính việc làm lại và việc đã huỷ).
function weightPlanTasks(tasks = []) {
  return tasks.filter((task) => {
    const kind = String(taskField(task, "taskKind", "task_kind", "normal") || "normal").toLowerCase();
    return (NORMAL_TASK_KINDS.has(kind) || kind === "external") && String(task.status || "").toLowerCase() !== "cancelled";
  });
}

function taskBaseline(task = {}) {
  return num(taskField(task, "baselineVolume", "baseline_volume",
    taskField(task, "workVolume", "work_volume", 0)));
}

function taskTarget(task = {}) {
  return num(taskField(task, "targetProductivity", "target_productivity",
    taskField(task, "productivityHours", "productivity_hours", 0)));
}

function taskProgress(task = {}, cumulative = 0) {
  if (DONE_TASK_STATUSES.has(String(task.status || "").toLowerCase())) return 100;
  const baseline = taskBaseline(task);
  return baseline > 0 ? clamp(num(cumulative) / baseline * 100) : 0;
}

function taskPlannedProgress(task = {}, asOf, holidaySet = new Set()) {
  const startDate = dateOnly(taskField(task, "startDate", "start_date"));
  const endDate = dateOnly(taskField(task, "endDate", "end_date"));
  if (!startDate || !endDate || asOf < startDate) return 0;
  if (asOf >= endDate) return 100;
  const totalDays = countBillableDays(startDate, endDate, holidaySet) || 1;
  return clamp(countBillableDays(startDate, asOf, holidaySet) / totalDays * 100);
}

function normalizeProductionRows(rows = []) {
  return rows.map((row) => ({
    taskId: row.taskId || row.task_id || "",
    workDate: dateOnly(row.workDate || row.work_date),
    quantity: num(row.quantity),
    confirmedQuantity: num(row.confirmedQuantity ?? row.confirmed_quantity),
    source: row.source || "",
  })).filter((row) => row.taskId && row.workDate);
}

function buildProductionByTask(rows = []) {
  const byTask = new Map();
  normalizeProductionRows(rows).forEach((row) => {
    const bucket = byTask.get(row.taskId) || {
      rows: [],
      cumulativeEffective: 0,
      cumulativeConfirmed: 0,
      pendingReconciliation: 0,
      lastRecordDate: "",
      firstEffectiveDate: "",
      lastEffectiveDate: "",
      lastConfirmedDate: "",
    };
    bucket.rows.push(row);
    bucket.cumulativeEffective += row.quantity;
    bucket.cumulativeConfirmed += row.confirmedQuantity;
    bucket.pendingReconciliation += Math.max(row.quantity - row.confirmedQuantity, 0);
    if (row.workDate > bucket.lastRecordDate) bucket.lastRecordDate = row.workDate;
    if (row.quantity > 0 && (!bucket.firstEffectiveDate || row.workDate < bucket.firstEffectiveDate)) {
      bucket.firstEffectiveDate = row.workDate;
    }
    if (row.quantity > 0 && row.workDate > bucket.lastEffectiveDate) bucket.lastEffectiveDate = row.workDate;
    if (row.confirmedQuantity > 0 && row.workDate > bucket.lastConfirmedDate) bucket.lastConfirmedDate = row.workDate;
    byTask.set(row.taskId, bucket);
  });
  return byTask;
}

function weightedTaskProgress(tasks, productionByTask, asOf, holidaySet, mode) {
  const rows = normalTasks(tasks);
  const totalWeight = rows.reduce((sum, task) => sum + num(task.weight), 0);
  if (!rows.length) {
    return {
      plannedPercent: 0,
      actualPercent: 0,
      variancePoints: 0,
      totalWeight: 0,
      taskCount: 0,
      weightValid: false,
    };
  }
  const resolver = (task) => {
    if (mode === "planned") return taskPlannedProgress(task, asOf, holidaySet);
    const production = productionByTask.get(task.id) || {};
    return taskProgress(task, production.cumulativeEffective);
  };
  const weighted = totalWeight > 0
    ? rows.reduce((sum, task) => sum + resolver(task) * num(task.weight), 0) / totalWeight
    : rows.reduce((sum, task) => sum + resolver(task), 0) / rows.length;
  // Trần 100% khi lập WBS tính CẢ việc ngoài (validateTaskWeightTotal), nên kiểm
  // tra "đủ 100%" cũng phải tính như vậy — nếu không, dự án có việc ngoài luôn bị
  // báo thiếu trọng số mà người dùng không cách nào sửa được.
  const plannedWeight = weightPlanTasks(tasks).reduce((sum, task) => sum + num(task.weight), 0);
  return {
    value: round(weighted),
    totalWeight: round(plannedWeight),
    executionWeight: round(totalWeight),
    taskCount: rows.length,
    weightValid: Math.abs(plannedWeight - 100) <= 0.5,
  };
}

function milestoneTaskProgress(tasks, productionByTask, asOf, holidaySet, milestoneCode, mode) {
  const rows = normalTasks(tasks).filter((task) => String(
    taskField(task, "milestoneCode", "milestone_code", "TRIEN_KHAI") || "TRIEN_KHAI",
  ) === milestoneCode);
  if (!rows.length) return null;
  const totalWeight = rows.reduce((sum, task) => sum + num(task.weight), 0);
  const resolver = (task) => mode === "planned"
    ? taskPlannedProgress(task, asOf, holidaySet)
    : taskProgress(task, (productionByTask.get(task.id) || {}).cumulativeEffective);
  const value = totalWeight > 0
    ? rows.reduce((sum, task) => sum + resolver(task) * num(task.weight), 0) / totalWeight
    : rows.reduce((sum, task) => sum + resolver(task), 0) / rows.length;
  return { value: round(value), taskCount: rows.length, taskWeight: round(totalWeight) };
}

function milestonePlannedDate(milestone = {}) {
  return dateOnly(
    milestone.plannedDate || milestone.planned_date
    || milestone.endDate || milestone.end_date,
  );
}

function isMilestoneDone(milestone = {}) {
  return DONE_TASK_STATUSES.has(String(milestone.status || "").toLowerCase());
}

function milestoneFallbackProgress(milestone = {}, asOf, mode) {
  if (mode === "actual") {
    // Chỉ trạng thái đã hoàn thành mới là 100%. Mốc quá ngày mà chưa xong phải
    // là 0% (overdue), KHÔNG được tự nhảy 100% chỉ vì asOf >= plannedDate.
    return isMilestoneDone(milestone) ? 100 : 0;
  }
  // Nhánh kế hoạch: đường kế hoạch (baseline) đúng là 100% sau hạn, dùng để
  // tính chênh lệch; tiến độ thực vẫn 0% nếu mốc chưa xong.
  const plannedDate = milestonePlannedDate(milestone);
  if (!plannedDate) return 0;
  return String(asOf || "") >= plannedDate ? 100 : 0;
}

function calculateProgress({ tasks = [], milestones = [], productionRows = [], asOf, holidaySet = new Set() }) {
  const productionByTask = buildProductionByTask(productionRows);
  const wbsPlanned = weightedTaskProgress(tasks, productionByTask, asOf, holidaySet, "planned");
  const wbsActual = weightedTaskProgress(tasks, productionByTask, asOf, holidaySet, "actual");
  const executionWbs = {
    basis: "task_weighted",
    plannedPercent: wbsPlanned.value || 0,
    actualPercent: wbsActual.value || 0,
    variancePoints: round((wbsActual.value || 0) - (wbsPlanned.value || 0)),
    totalWeight: wbsActual.totalWeight,
    taskCount: wbsActual.taskCount,
    weightValid: wbsActual.weightValid,
  };
  // Có đầu việc WBS là có sản lượng theo trọng số: tiến độ chính thức lấy từ đây.
  const wbsHasData = Number(executionWbs.taskCount) > 0;
  const officialFromWbs = wbsHasData
    ? { percent: executionWbs.actualPercent, source: "wbs" }
    : { percent: null, source: "none" };

  const phases = milestones.filter((milestone) => (
    num(milestone.weight) > 0
    && String(milestone.milestoneType || milestone.milestone_type || "phase") !== "checkpoint"
  ));
  const totalMilestoneWeight = phases.reduce((sum, milestone) => sum + num(milestone.weight), 0);
  if (!phases.length || totalMilestoneWeight <= 0) {
    return {
      overall: {
        basis: "task_weighted_fallback",
        plannedPercent: executionWbs.plannedPercent,
        actualPercent: executionWbs.actualPercent,
        variancePoints: executionWbs.variancePoints,
        totalWeight: executionWbs.totalWeight,
        milestoneCount: 0,
        coveredByTasks: 0,
      },
      executionWbs,
      official: officialFromWbs,
    };
  }

  const breakdown = phases.map((milestone) => {
    const code = String(milestone.code || "");
    const plannedTask = milestoneTaskProgress(tasks, productionByTask, asOf, holidaySet, code, "planned");
    const actualTask = milestoneTaskProgress(tasks, productionByTask, asOf, holidaySet, code, "actual");
    const plannedPercent = plannedTask
      ? plannedTask.value
      : milestoneFallbackProgress(milestone, asOf, "planned");
    const actualPercent = actualTask
      ? actualTask.value
      : milestoneFallbackProgress(milestone, asOf, "actual");
    const plannedDate = milestonePlannedDate(milestone);
    // Mốc quá hạn mà chưa hoàn thành: giữ 0% (hoặc tiến độ thực) và gắn cờ để
    // báo cáo nói rõ là trễ, không được tính như đã xong.
    const overdue = Boolean(plannedDate)
      && String(asOf || "") > plannedDate
      && !isMilestoneDone(milestone)
      && round(actualPercent) < 100;
    return {
      code,
      name: milestone.name || code,
      weight: round(milestone.weight),
      plannedPercent: round(plannedPercent),
      actualPercent: round(actualPercent),
      source: actualTask ? "wbs" : "milestone_status",
      taskCount: actualTask?.taskCount || 0,
      plannedDate: plannedDate || null,
      overdue,
    };
  });
  const plannedPercent = breakdown.reduce(
    (sum, row) => sum + row.plannedPercent * row.weight,
    0,
  ) / totalMilestoneWeight;
  const actualPercent = breakdown.reduce(
    (sum, row) => sum + row.actualPercent * row.weight,
    0,
  ) / totalMilestoneWeight;
  return {
    overall: {
      basis: "milestone_weighted",
      plannedPercent: round(plannedPercent),
      actualPercent: round(actualPercent),
      variancePoints: round(actualPercent - plannedPercent),
      totalWeight: round(totalMilestoneWeight),
      milestoneCount: phases.length,
      coveredByTasks: breakdown.filter((row) => row.source === "wbs").length,
      overdueCount: breakdown.filter((row) => row.overdue).length,
      breakdown,
    },
    executionWbs,
    // Tiến độ chính thức: sản lượng trọng số WBS khi có đầu việc, ngược lại
    // dùng mốc (đã gắn overdue, không tự 100% khi quá hạn).
    official: wbsHasData
      ? officialFromWbs
      : { percent: round(actualPercent), source: "milestone" },
  };
}

function buildStageSnapshots({
  tasks = [],
  productionRows = [],
  dependencies = [],
  asOf,
  generatedAt = "",
  holidaySet = new Set(),
}) {
  const rows = normalTasks(tasks);
  const productionByTask = buildProductionByTask(productionRows);
  const freshnessDate = freshnessThroughDate(asOf, generatedAt, holidaySet);
  const recentDates = recentBillableDates(freshnessDate, RECENT_WORK_DAYS, holidaySet);
  const recentSet = new Set(recentDates);
  const stageById = new Map();
  const stages = rows.map((task) => {
    const production = productionByTask.get(task.id) || {
      rows: [],
      cumulativeEffective: 0,
      cumulativeConfirmed: 0,
      pendingReconciliation: 0,
      lastRecordDate: "",
      firstEffectiveDate: "",
      lastEffectiveDate: "",
      lastConfirmedDate: "",
    };
    const recentRows = production.rows.filter((row) => recentSet.has(row.workDate) && row.quantity > 0);
    const recentQuantity = recentRows.reduce((sum, row) => sum + row.quantity, 0);
    const activeRecentDates = new Set(recentRows.map((row) => row.workDate));
    const observedDailyRate = recentQuantity / Math.max(recentDates.length, 1);
    const targetPerManday = taskTarget(task);
    const plannedCapacityFte = num(taskField(task, "plannedCapacityFte", "planned_capacity_fte", 0));
    const baselineQuantity = taskBaseline(task);
    const cumulativeEffective = production.cumulativeEffective;
    const remainingQuantity = Math.max(baselineQuantity - cumulativeEffective, 0);
    const startDate = dateOnly(taskField(task, "startDate", "start_date"));
    const endDate = dateOnly(taskField(task, "endDate", "end_date"));
    const requiredFrom = [asOf, startDate].filter(Boolean).sort().pop() || asOf;
    const remainingWorkDays = countBillableDays(requiredFrom, endDate, holidaySet);
    // Hết ngày làm việc mà còn khối lượng: quá hạn, KHÔNG quy khối lượng còn lại
    // về 1 ngày (sẽ ra FTE khổng lồ). Trả null + cờ overdue để cảnh báo.
    const taskOverdue = remainingQuantity > 0 && !(remainingWorkDays > 0);
    const requiredDaily = remainingQuantity > 0
      ? (taskOverdue ? null : remainingQuantity / remainingWorkDays)
      : 0;
    const lastOutputDate = production.lastEffectiveDate;
    const daysWithoutOutput = lastOutputDate
      ? countBillableDays(addCalendarDays(lastOutputDate, 1), freshnessDate, holidaySet)
      : null;
    let rateSource = "insufficient";
    let forecastDailyRate = 0;
    if (observedDailyRate > 0 && activeRecentDates.size >= MIN_OBSERVED_DAYS) {
      rateSource = "observed";
      forecastDailyRate = observedDailyRate;
    } else if (plannedCapacityFte > 0 && targetPerManday > 0) {
      rateSource = "capacity_plan";
      forecastDailyRate = plannedCapacityFte * targetPerManday;
    }
    const latestDate = production.lastRecordDate || "";
    const latestStatus = !latestDate
      ? "none"
      : (production.pendingReconciliation > 0
        && production.lastEffectiveDate >= production.lastConfirmedDate ? "effective" : "confirmed");
    const stage = {
      taskId: task.id,
      name: taskName(task),
      assignee: String(taskField(task, "assignee", "assignee", "") || ""),
      unit: String(taskField(task, "volumeUnit", "volume_unit", "") || ""),
      startDate,
      endDate,
      status: String(task.status || ""),
      milestoneCode: String(taskField(task, "milestoneCode", "milestone_code", "TRIEN_KHAI") || "TRIEN_KHAI"),
      weight: round(task.weight),
      baselineQuantity: round(baselineQuantity),
      cumulativeEffective: round(cumulativeEffective),
      cumulativeConfirmed: round(production.cumulativeConfirmed),
      pendingReconciliation: round(production.pendingReconciliation),
      progressPercent: round(taskProgress(task, cumulativeEffective)),
      remainingQuantity: round(remainingQuantity),
      lastEffectiveDate: production.lastEffectiveDate,
      firstEffectiveDate: production.firstEffectiveDate,
      lastConfirmedDate: production.lastConfirmedDate,
      latest: {
        date: latestDate || null,
        quantity: latestDate
          ? round(production.rows.filter((row) => row.workDate === latestDate)
            .reduce((sum, row) => sum + (latestStatus === "confirmed" ? row.confirmedQuantity : row.quantity), 0))
          : null,
        status: latestStatus,
      },
      daysWithoutOutput,
      targetPerManday: round(targetPerManday),
      plannedCapacityFte: round(plannedCapacityFte),
      observedDailyRate: round(observedDailyRate),
      observedActiveDays: activeRecentDates.size,
      recentWorkDaySample: recentDates.length,
      rateSource,
      forecastDailyRate: round(forecastDailyRate),
      remainingWorkDays,
      requiredDaily: requiredDaily === null ? null : round(requiredDaily),
      // FTE thực (2 chữ số), không làm tròn lên tối thiểu 1 cho từng đầu việc:
      // cộng dồn nhiều đầu việc nhỏ trước đây làm phình nhu cầu nhân lực.
      requiredFte: targetPerManday > 0 && requiredDaily > 0
        ? round(requiredDaily / targetPerManday)
        : (requiredDaily === 0 ? 0 : null),
      overdue: taskOverdue,
      readiness: "ready",
      requiredFrom,
      dependencyReadyDate: "",
      forecastDate: "",
      forecastStatus: "insufficient",
      scheduleStatus: "insufficient",
    };
    stageById.set(stage.taskId, stage);
    return stage;
  });

  const issues = [];
  const predecessorsBySuccessor = new Map();
  dependencies.forEach((dependency) => {
    const predecessorTaskId = dependency.predecessorTaskId || dependency.predecessor_task_id;
    const successorTaskId = dependency.successorTaskId || dependency.successor_task_id;
    if (!predecessorTaskId || !successorTaskId) return;
    const list = predecessorsBySuccessor.get(successorTaskId) || [];
    list.push({
      predecessorTaskId,
      successorTaskId,
      dependencyType: String(dependency.dependencyType || dependency.dependency_type || "FS").toUpperCase(),
      lagDays: num(dependency.lagDays ?? dependency.lag_days),
      quantityFactor: num(dependency.quantityFactor ?? dependency.quantity_factor) || 1,
    });
    predecessorsBySuccessor.set(successorTaskId, list);
  });

  stages.forEach((stage) => {
    const task = rows.find((item) => item.id === stage.taskId) || {};
    const predecessors = predecessorsBySuccessor.get(stage.taskId) || [];
    let dependencyReadyDate = "";
    let blocked = false;
    let dependencyInputAvailable = 0;
    let dependencyPlannedInput = 0;
    let dependencyMissing = false;
    predecessors.forEach((dependency) => {
      const predecessor = stageById.get(dependency.predecessorTaskId);
      if (!predecessor) {
        dependencyMissing = true;
        blocked = true;
        issues.push({
          code: "DEPENDENCY_TASK_MISSING",
          severity: "error",
          source: "dependencies",
          taskId: stage.taskId,
          predecessorTaskId: dependency.predecessorTaskId,
          message: `${stage.name} tham chiếu công việc tiền nhiệm không tồn tại.`,
        });
        return;
      }
      const anchor = ["SS", "SF"].includes(dependency.dependencyType)
        ? (predecessor.firstEffectiveDate || predecessor.startDate)
        : (predecessor.remainingQuantity <= 0
          ? (predecessor.lastEffectiveDate || predecessor.endDate)
          : predecessor.endDate);
      const plannedReady = anchor
        ? addSignedBillableDays(anchor, dependency.lagDays, holidaySet)
        : "";
      if (plannedReady > dependencyReadyDate) dependencyReadyDate = plannedReady;
      if (stage.startDate && plannedReady && stage.startDate < plannedReady) {
        issues.push({
          code: "DEPENDENCY_START_CONFLICT",
          severity: "warning",
          source: "dependencies",
          taskId: stage.taskId,
          predecessorTaskId: predecessor.taskId,
          message: `${stage.name} bắt đầu ${stage.startDate} trước ngày khả dụng ${plannedReady} theo ràng buộc ${dependency.dependencyType}.`,
        });
      }
      dependencyInputAvailable += predecessor.cumulativeEffective * dependency.quantityFactor;
      dependencyPlannedInput += predecessor.baselineQuantity * dependency.quantityFactor;
      if (plannedReady && asOf < plannedReady) blocked = true;
      if (["SS", "SF"].includes(dependency.dependencyType)) {
        if (predecessor.cumulativeEffective <= 0) blocked = true;
      } else if (predecessor.remainingQuantity > 0) {
        blocked = true;
      }
    });
    stage.dependencyReadyDate = dependencyReadyDate;
    stage.dependencyPlannedInput = predecessors.length ? round(dependencyPlannedInput) : null;
    stage.dependencyInputAvailable = predecessors.length ? round(dependencyInputAvailable) : null;
    stage.waitingInput = predecessors.length
      ? round(Math.max(dependencyInputAvailable - stage.cumulativeEffective, 0))
      : null;
    const flowTolerance = Math.max(1, stage.baselineQuantity * 0.01);
    const flowMismatch = predecessors.length > 0
      && Math.abs(dependencyPlannedInput - stage.baselineQuantity) > flowTolerance;
    stage.dependencyFlowStatus = !predecessors.length
      ? "not_applicable"
      : (flowMismatch ? "mismatch" : "ok");
    if (flowMismatch) {
      issues.push({
        code: "DEPENDENCY_QUANTITY_MISMATCH",
        severity: "warning",
        source: "dependencies",
        taskId: stage.taskId,
        message: `${stage.name} có khối lượng kế hoạch ${round(stage.baselineQuantity)} nhưng luồng tiền nhiệm sau quy đổi là ${round(dependencyPlannedInput)}.`,
      });
    }

    const demandStart = [asOf, stage.startDate, dependencyReadyDate]
      .filter(Boolean)
      .sort()
      .pop() || asOf;
    stage.requiredFrom = demandStart;
    stage.remainingWorkDays = countBillableDays(demandStart, stage.endDate, holidaySet);
    stage.overdue = stage.remainingQuantity > 0 && !(stage.remainingWorkDays > 0);
    stage.requiredDaily = stage.remainingQuantity > 0
      ? (stage.overdue ? null : round(stage.remainingQuantity / stage.remainingWorkDays))
      : 0;
    stage.requiredFte = stage.targetPerManday > 0 && stage.requiredDaily > 0
      ? round(stage.requiredDaily / stage.targetPerManday)
      : (stage.requiredDaily === 0 ? 0 : null);

    const taskStatus = String(task.status || "").toLowerCase();
    const missingConfiguration = stage.baselineQuantity <= 0
      || !stage.startDate
      || !stage.endDate
      || stage.targetPerManday <= 0;
    if (stage.remainingQuantity <= 0 || DONE_TASK_STATUSES.has(taskStatus)) {
      stage.readiness = "done";
    } else if (taskStatus === "paused") {
      stage.readiness = "paused";
    } else if (missingConfiguration || dependencyMissing || flowMismatch) {
      stage.readiness = "insufficient_data";
    } else if (stage.startDate && asOf < stage.startDate) {
      stage.readiness = "not_due";
    } else if (blocked) {
      stage.readiness = "blocked_by_predecessor";
    } else if (stage.daysWithoutOutput != null && stage.daysWithoutOutput >= 2) {
      stage.readiness = "stale";
    } else if (!stage.lastEffectiveDate && stage.startDate && asOf >= stage.startDate
      && countBillableDays(stage.startDate, freshnessDate, holidaySet) >= 2) {
      stage.readiness = "stale";
    } else if (stage.lastEffectiveDate) {
      stage.readiness = "in_progress";
    } else {
      stage.readiness = "ready";
    }
  });

  return { stages, issues, predecessorsBySuccessor };
}

function applyStageForecast({
  stages = [],
  dependencies = [],
  asOf,
  projectEndDate = "",
  holidaySet = new Set(),
}) {
  const stageById = new Map(stages.map((stage) => [stage.taskId, stage]));
  const dependenciesBySuccessor = new Map();
  dependencies.forEach((dependency) => {
    const predecessorTaskId = dependency.predecessorTaskId || dependency.predecessor_task_id;
    const successorTaskId = dependency.successorTaskId || dependency.successor_task_id;
    if (!predecessorTaskId || !successorTaskId) return;
    const list = dependenciesBySuccessor.get(successorTaskId) || [];
    list.push({
      predecessorTaskId,
      dependencyType: String(dependency.dependencyType || dependency.dependency_type || "FS").toUpperCase(),
      lagDays: num(dependency.lagDays ?? dependency.lag_days),
      quantityFactor: num(dependency.quantityFactor ?? dependency.quantity_factor) || 1,
    });
    dependenciesBySuccessor.set(successorTaskId, list);
  });

  const scheduled = new Map();
  function resolve(stageId, stack = new Set()) {
    if (scheduled.has(stageId)) return scheduled.get(stageId);
    const stage = stageById.get(stageId);
    if (!stage) return { startDate: asOf, finishDate: "", status: "insufficient" };
    if (stack.has(stageId)) return { startDate: asOf, finishDate: "", status: "insufficient" };
    const nextStack = new Set(stack);
    nextStack.add(stageId);
    let startDate = nextBillableDay(
      [asOf, stage.startDate].filter(Boolean).sort().pop() || asOf,
      holidaySet,
    );
    let earliestFinish = "";
    let dependencyPlannedInput = 0;
    const stageDependencies = dependenciesBySuccessor.get(stageId) || [];
    stageDependencies.forEach((dependency) => {
      const predecessor = resolve(dependency.predecessorTaskId, nextStack);
      const predecessorStage = stageById.get(dependency.predecessorTaskId);
      dependencyPlannedInput += num(predecessorStage?.baselineQuantity) * dependency.quantityFactor;
      const anchor = ["SS", "SF"].includes(dependency.dependencyType)
        ? predecessor.startDate
        : predecessor.finishDate;
      const ready = anchor ? addSignedBillableDays(anchor, dependency.lagDays, holidaySet) : "";
      if (ready && ready > startDate) startDate = ready;
      if (predecessor.finishDate && predecessor.finishDate > earliestFinish) {
        earliestFinish = predecessor.finishDate;
      }
    });

    let finishDate = "";
    let status = stage.rateSource;
    const flowTolerance = Math.max(1, num(stage.baselineQuantity) * 0.01);
    const flowMismatch = stageDependencies.length > 0
      && Math.abs(dependencyPlannedInput - num(stage.baselineQuantity)) > flowTolerance;
    if (stage.remainingQuantity <= 0) {
      finishDate = stage.lastEffectiveDate || asOf;
      status = "completed";
    } else if (flowMismatch || stage.readiness === "insufficient_data") {
      status = "insufficient";
      stage.workDaysNeeded = null;
    } else if (stage.forecastDailyRate > 0) {
      const workDaysNeeded = Math.max(1, Math.ceil(stage.remainingQuantity / stage.forecastDailyRate));
      finishDate = addBillableDays(startDate, workDaysNeeded - 1, holidaySet);
      if (earliestFinish && earliestFinish > finishDate) finishDate = earliestFinish;
      stage.workDaysNeeded = workDaysNeeded;
    } else {
      status = "insufficient";
      stage.workDaysNeeded = null;
    }
    const resolved = { startDate, finishDate, status };
    scheduled.set(stageId, resolved);
    return resolved;
  }

  stages.forEach((stage) => {
    const schedule = resolve(stage.taskId);
    stage.forecastStartDate = schedule.startDate;
    stage.forecastDate = schedule.finishDate;
    stage.forecastStatus = schedule.status;
    if (stage.remainingQuantity <= 0) {
      stage.scheduleStatus = "done";
    } else if (stage.startDate && asOf < stage.startDate) {
      stage.scheduleStatus = "not_due";
    } else if (stage.endDate && asOf > stage.endDate) {
      stage.scheduleStatus = "overdue";
    } else if (!stage.forecastDate) {
      stage.scheduleStatus = "insufficient";
    } else if (stage.endDate && stage.forecastDate > stage.endDate) {
      stage.scheduleStatus = "at_risk";
    } else {
      stage.scheduleStatus = "on_track";
    }
  });

  const incomplete = stages.filter((stage) => stage.remainingQuantity > 0);
  const missing = incomplete.filter((stage) => !stage.forecastDate);
  const dated = incomplete.filter((stage) => stage.forecastDate)
    .sort((left, right) => right.forecastDate.localeCompare(left.forecastDate));
  const critical = dated[0] || null;
  const sources = new Set(incomplete.map((stage) => stage.rateSource));
  let status = "completed";
  let confidence = "high";
  if (missing.length) {
    status = "insufficient";
    confidence = "insufficient";
  } else if (sources.has("capacity_plan")) {
    status = "capacity_plan";
    confidence = "medium";
  } else if (incomplete.length) {
    status = "observed";
    confidence = "high";
  }
  const assumptions = [];
  if (sources.has("capacity_plan")) {
    assumptions.push("Công đoạn chưa đủ mẫu thực tế dùng định mức nhân với FTE kế hoạch.");
  }
  if (sources.has("observed")) {
    assumptions.push(`Tốc độ quan sát lấy trên ${RECENT_WORK_DAYS} ngày làm việc gần nhất và chỉ dùng khi có ít nhất ${MIN_OBSERVED_DAYS} ngày phát sinh.`);
  }
  if (missing.length) {
    assumptions.push(`Thiếu tốc độ cho ${missing.length} công đoạn nên chưa thể dự báo ngày hoàn thành toàn dự án.`);
  }
  if (stages.some((stage) => stage.dependencyFlowStatus === "mismatch")) {
    assumptions.push("Có luồng khối lượng giữa các công đoạn chưa khớp hệ số quy đổi; không phát hành ngày dự báo cho luồng này.");
  }
  return {
    status,
    confidence,
    forecastDate: missing.length ? "" : (critical?.forecastDate || ""),
    projectEndDate,
    varianceCalendarDays: !missing.length && critical?.forecastDate && projectEndDate
      ? differenceCalendarDays(critical.forecastDate, projectEndDate)
      : null,
    criticalStageId: critical?.taskId || "",
    criticalStageName: critical?.name || "",
    assumptions,
    stages: stages.map((stage) => ({
      taskId: stage.taskId,
      name: stage.name,
      rateSource: stage.rateSource,
      dailyRate: stage.forecastDailyRate,
      workDaysNeeded: stage.workDaysNeeded ?? null,
      startDate: stage.forecastStartDate || "",
      forecastDate: stage.forecastDate || "",
      scheduleStatus: stage.scheduleStatus,
    })),
  };
}

function sanitizeDeliveryMetrics(metrics, financial = "aggregate") {
  if (!metrics) return null;
  if (financial !== "aggregate") {
    const budget = metrics.budgetVsActual || {};
    return {
      projectId: metrics.projectId || "",
      projectCode: metrics.projectCode || "",
      fromDate: metrics.fromDate || "",
      toDate: metrics.toDate || "",
      deliveryOutput: metrics.deliveryOutput || null,
      labor: metrics.labor || null,
      productivity: metrics.productivity || null,
      stages: (Array.isArray(metrics.stages) ? metrics.stages : []).map((stage) => ({
        taskId: stage.taskId,
        name: stage.name,
        manDays: stage.manDays,
        producingManDays: stage.producingManDays,
        quantity: stage.quantity,
        unit: stage.unit,
        ratePerManDay: stage.ratePerManDay,
        targetRate: stage.targetRate,
        efficiency: stage.efficiency,
      })),
      commercial: metrics.commercial ? {
        contractConfigured: Boolean(
          metrics.commercial.contractConfigured
          ?? metrics.commercial.hasContract,
        ),
        message: String(metrics.commercial.message || ""),
      } : null,
      dataQuality: metrics.dataQuality ? {
        ...metrics.dataQuality,
        issues: (metrics.dataQuality.issues || []).map((issue) => (
          issue.code === "PENDING_NON_LABOR_COST_EXCLUDED"
            ? { ...issue, message: "Có chi phí ngoài lương chờ duyệt, chưa cộng vào giá thành." }
            : issue
        )),
      } : null,
      budgetVsActual: {
        hasEstimate: budget.hasEstimate,
        plannedManDays: budget.plannedManDays,
        actualManDays: budget.actualManDays,
        remainingManDays: budget.remainingManDays,
        consumedShare: budget.consumedShare,
        overspentCount: budget.overspentCount,
        items: (budget.items || []).map((item) => ({
          name: item.name,
          plannedManDays: item.plannedManDays,
          actualManDays: item.actualManDays,
          consumedShare: item.consumedShare,
          overspent: item.overspent,
        })),
      },
      financialVisibility: "hidden",
    };
  }
  return {
    projectId: metrics.projectId || "",
    projectCode: metrics.projectCode || "",
    fromDate: metrics.fromDate || "",
    toDate: metrics.toDate || "",
    deliveryOutput: metrics.deliveryOutput || null,
    laborCost: metrics.laborCost || null,
    labor: metrics.labor || null,
    productivity: metrics.productivity || null,
    unitCost: metrics.unitCost ? {
      laborCost: metrics.unitCost.laborCost,
      producingLaborCost: metrics.unitCost.producingLaborCost,
      supportLaborCost: metrics.unitCost.supportLaborCost,
      otherCost: metrics.unitCost.otherCost,
      costPerUnit: metrics.unitCost.costPerUnit,
      producingCostPerUnit: metrics.unitCost.producingCostPerUnit,
      fullCostPerUnit: metrics.unitCost.fullCostPerUnit,
      unit: metrics.unitCost.unit,
      currency: metrics.unitCost.currency,
    } : null,
    fullCost: metrics.fullCost ? {
      total: metrics.fullCost.total,
      laborCost: metrics.fullCost.laborCost,
      nonLaborCost: metrics.fullCost.nonLaborCost,
      costPerUnit: metrics.fullCost.costPerUnit,
      unit: metrics.fullCost.unit,
      currency: metrics.fullCost.currency,
      components: metrics.fullCost.components || {},
      excludedPendingCost: metrics.fullCost.excludedPendingCost || 0,
    } : null,
    stages: Array.isArray(metrics.stages) ? metrics.stages : [],
    commercial: metrics.commercial || null,
    dataQuality: metrics.dataQuality || null,
    budgetVsActual: metrics.budgetVsActual || null,
    financialVisibility: "aggregate",
  };
}

function buildAcceptanceSummary(raw = {}, deliveryOutput = null) {
  const contractCount = num(raw.contractCount);
  const deliverableCount = num(raw.deliverableCount);
  const mappedDeliverableCount = num(raw.mappedDeliverableCount);
  const roundCount = num(raw.roundCount);
  const itemCount = num(raw.itemCount);
  const hasAnyConfiguration = contractCount + deliverableCount + roundCount > 0;
  const units = [...new Set((raw.units || []).filter(Boolean))];
  const deliveryUnit = String(deliveryOutput?.unit || "");
  const unitsComparable = Boolean(deliveryUnit)
    && units.length > 0
    && units.every((unit) => String(unit).toLowerCase() === deliveryUnit.toLowerCase());
  const fullyConfigured = contractCount > 0
    && deliverableCount > 0
    && mappedDeliverableCount > 0
    && unitsComparable;
  const submittedVolume = num(raw.submittedVolume);
  const acceptedVolume = num(raw.acceptedVolume);
  const actualDelivery = num(deliveryOutput?.actualQuantity);
  return {
    status: !hasAnyConfiguration ? "not_configured" : (fullyConfigured ? "configured" : "partial"),
    unit: deliveryUnit,
    contractCount,
    deliverableCount,
    mappedDeliverableCount,
    roundCount,
    itemCount,
    submittedVolume: unitsComparable ? round(submittedVolume) : null,
    acceptedVolume: unitsComparable ? round(acceptedVolume) : null,
    pendingReviewVolume: fullyConfigured && unitsComparable
      ? round(Math.max(submittedVolume - acceptedVolume, 0))
      : null,
    pendingEligibleVolume: fullyConfigured && unitsComparable && deliveryOutput?.configured
      ? round(Math.max(actualDelivery - submittedVolume, 0))
      : null,
    unitsComparable,
    configuredUnits: units,
    message: !hasAnyConfiguration
      ? "Chưa có hợp đồng và cấu hình nghiệm thu; không suy diễn khối lượng chờ nghiệm thu từ sản lượng thô."
      : (mappedDeliverableCount <= 0
        ? "Chưa ánh xạ deliverable với WBS và đơn vị nghiệm thu; không suy diễn khối lượng chờ nghiệm thu."
        : (!unitsComparable
          ? "Đơn vị nghiệm thu chưa so sánh được với đơn vị giao hàng quy đổi."
          : "")),
  };
}

function buildDeliveryApproval(tasks = [], stages = [], deliveryOutput = null) {
  if (!deliveryOutput) return null;
  const taskById = new Map(tasks.map((task) => [String(task.id), task]));
  const configured = deliveryOutput.configured === true;
  const operationalQuantity = deliveryOutput.actualQuantity == null
    ? null
    : num(deliveryOutput.actualQuantity);
  const approvedQuantity = configured
    ? stages.reduce((sum, stage) => {
      const task = taskById.get(String(stage.taskId)) || {};
      const factor = num(taskField(task, "deliveryOutputFactor", "delivery_output_factor", 0));
      return sum + num(stage.cumulativeConfirmed) * factor;
    }, 0)
    : null;
  const comparableOperational = operationalQuantity == null
    ? stages.reduce((sum, stage) => {
      const task = taskById.get(String(stage.taskId)) || {};
      const factor = num(taskField(task, "deliveryOutputFactor", "delivery_output_factor", 0));
      return sum + num(stage.cumulativeEffective) * factor;
    }, 0)
    : operationalQuantity;
  const pendingApprovalQuantity = approvedQuantity == null
    ? null
    : Math.max(comparableOperational - approvedQuantity, 0);
  const approvalCoveragePercent = comparableOperational > 0 && approvedQuantity != null
    ? clamp(approvedQuantity / comparableOperational * 100)
    : null;
  return {
    ...deliveryOutput,
    operationalQuantity: operationalQuantity == null ? null : round(operationalQuantity),
    approvedQuantity: approvedQuantity == null ? null : round(approvedQuantity),
    pendingApprovalQuantity: pendingApprovalQuantity == null ? null : round(pendingApprovalQuantity),
    approvalCoveragePercent: approvalCoveragePercent == null ? null : round(approvalCoveragePercent),
    approvalStatus: !configured
      ? "insufficient_data"
      : (pendingApprovalQuantity > 0 ? "partial" : "approved"),
  };
}

function buildActions({
  project,
  stages,
  reportCompliance,
  issues,
  forecast,
  deliveryMetrics,
  asOf,
  holidaySet,
}) {
  const actions = [];
  const nextDueDate = addBillableDays(addCalendarDays(asOf, 1), 0, holidaySet);
  const budgetShare = num(deliveryMetrics?.budgetVsActual?.consumedShare);
  const deliveryShare = num(
    deliveryMetrics?.deliveryOutput?.completionPercent
    ?? deliveryMetrics?.deliveryOutput?.completionRate,
  );
  if (budgetShare > 100) {
    actions.push({
      code: "CONTROL_LABOR_BUDGET",
      priority: "urgent",
      ownerRole: "project-manager",
      ownerName: project.manager || "",
      dueDate: nextDueDate,
      title: "Chốt phương án nhân lực và phần việc còn lại theo quỹ công",
      evidence: `Đã dùng ${round(budgetShare, 1)}% quỹ công trong khi giao hàng đạt ${round(deliveryShare, 1)}%.`,
    });
  }
  if (num(forecast?.varianceCalendarDays) > 0 && actions.length < 3) {
    actions.push({
      code: "RECOVER_PROJECT_FORECAST",
      priority: "urgent",
      ownerRole: "project-manager",
      ownerName: project.manager || "",
      dueDate: nextDueDate,
      title: `Bổ sung công suất cho ${forecast.criticalStageName || "đường găng"}`,
      evidence: `Dự báo hiện trễ hạn dự án ${forecast.varianceCalendarDays} ngày.`,
    });
  }
  const dependencyIssue = issues.find((issue) => issue.code === "DEPENDENCY_START_CONFLICT");
  if (dependencyIssue && actions.length < 3) {
    actions.push({
      code: "REBASELINE_DEPENDENCY",
      priority: "high",
      ownerRole: "project-manager",
      ownerName: project.manager || "",
      dueDate: nextDueDate,
      title: "Rà soát lại ngày WBS và ràng buộc công đoạn",
      evidence: dependencyIssue.message,
    });
  }
  const urgentStage = stages
    .filter((stage) => ["overdue", "at_risk"].includes(stage.scheduleStatus)
      || ["blocked_by_predecessor", "stale"].includes(stage.readiness))
    .sort((left, right) => {
      const rank = (stage) => (
        stage.scheduleStatus === "overdue" ? 0
          : stage.readiness === "blocked_by_predecessor" ? 1
            : stage.scheduleStatus === "at_risk" ? 2 : 3
      );
      return rank(left) - rank(right) || num(right.weight) - num(left.weight);
    })[0];
  if (urgentStage && actions.length < 3) {
    actions.push({
      code: urgentStage.readiness === "blocked_by_predecessor" ? "UNBLOCK_STAGE" : "RECOVER_STAGE",
      priority: urgentStage.scheduleStatus === "overdue" ? "urgent" : "high",
      ownerRole: "project-leader",
      ownerName: project.leader || "",
      dueDate: nextDueDate,
      title: `${urgentStage.readiness === "blocked_by_predecessor" ? "Gỡ chặn" : "Cập nhật phương án"} ${urgentStage.name}`,
      evidence: `${round(urgentStage.remainingQuantity)} ${urgentStage.unit || "đơn vị"} còn lại; trạng thái dữ liệu ${urgentStage.readiness}, lịch ${urgentStage.scheduleStatus}.`,
    });
  }
  if (reportCompliance.overdueCount > 0 && actions.length < 3) {
    const first = reportCompliance.items[0] || {};
    actions.push({
      code: "SUBMIT_OVERDUE_DAILY_REPORT",
      priority: "high",
      ownerRole: "project-leader",
      ownerName: first.assigneeName || project.leader || "",
      dueDate: nextDueDate,
      title: `Hoàn tất ${reportCompliance.overdueCount} báo cáo ngày quá hạn`,
      evidence: first.recurrenceKey
        ? `Báo cáo cũ nhất chưa hoàn tất: ${first.recurrenceKey}, hạn ${first.dueAt || ""}.`
        : "Có báo cáo ngày đã quá hạn trên Hộp việc.",
    });
  }
  return actions.slice(0, 3);
}

function buildRiskSummary({ progress, forecast, deliveryMetrics, issues }) {
  let level = "low";
  const reasons = [];
  const raise = (next, reason) => {
    const rank = { low: 0, medium: 1, high: 2, critical: 3 };
    if (rank[next] > rank[level]) level = next;
    if (reason) reasons.push(reason);
  };
  if (issues.some((issue) => issue.severity === "error")) raise("critical", "Có nguồn dữ liệu lỗi.");
  else if (issues.some((issue) => issue.severity === "warning")) raise("medium", "Chất lượng dữ liệu chưa đầy đủ.");
  if (num(deliveryMetrics?.budgetVsActual?.consumedShare) > 100) {
    raise("critical", "Quỹ công đã vượt dự toán.");
  }
  if (num(progress?.overall?.variancePoints) < -5) raise("high", "Tiến độ toàn dự án chậm kế hoạch.");
  if (num(forecast?.varianceCalendarDays) > 0) raise("critical", "Dự báo trễ hạn dự án.");
  if (forecast?.status === "insufficient") raise("medium", "Chưa đủ công suất để phát hành ngày dự báo.");
  return { level, reasons: [...new Set(reasons)] };
}

function dataQualityStatus(issues = []) {
  if (issues.some((issue) => issue.severity === "error")) return "error";
  if (issues.some((issue) => issue.severity === "warning")) return "partial";
  return "ok";
}

function sourceState(status, error = "") {
  return { status, error: error || "" };
}

async function runOptionalSource(client, name, index, loader, fallback) {
  const savepoint = `review_source_${index}`;
  await client.query(`SAVEPOINT ${savepoint}`);
  try {
    const value = await loader();
    await client.query(`RELEASE SAVEPOINT ${savepoint}`);
    return { name, status: value == null ? "no_data" : "ok", value, error: "" };
  } catch (error) {
    await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
    await client.query(`RELEASE SAVEPOINT ${savepoint}`);
    return {
      name,
      status: "error",
      value: fallback,
      error: error.message || String(error),
    };
  }
}

async function queryProject(client, projectId) {
  const result = await client.query(
    `SELECT id, project_code, status, completed, start_date, end_date, manager, leader,
            delivery_output_unit
       FROM projects
      WHERE id = $1`,
    [projectId],
  );
  return result.rows[0] || null;
}

async function queryTasks(client, projectId) {
  const result = await client.query(
    `SELECT id, project_id, assignee, work_type, work_content, volume_unit, weight, milestone_code,
            delivery_output_factor, planned_capacity_fte, task_kind,
            COALESCE(baseline_volume, work_volume, 0)::numeric AS baseline_volume,
            COALESCE(target_productivity, productivity_hours, 0)::numeric AS target_productivity,
            start_date, end_date, status
       FROM project_tasks
      WHERE project_id = $1
      ORDER BY start_date, created_at`,
    [projectId],
  );
  return result.rows;
}

async function queryEffectiveProduction(client, projectId, asOf) {
  const result = await client.query(
    `WITH attendance_daily AS (
       SELECT work_date, work_task_id AS task_id,
              COALESCE(SUM(quantity), 0)::numeric AS quantity,
              COALESCE(SUM(quantity) FILTER (WHERE pm_approval_status = 'pm_approved'), 0)::numeric AS approved_quantity
         FROM attendance_entries
        WHERE project_id = $1
          AND work_date <= $2::date
          AND is_valid IS NOT FALSE
          AND work_task_id IS NOT NULL
          AND COALESCE(source, 'attendance') <> 'progress_update'
        GROUP BY work_date, work_task_id
     ), production_daily AS (
       SELECT work_date, task_id,
              COALESCE(SUM(quantity) FILTER (
                WHERE source = 'daily_progress'
                   OR COALESCE(source_key, '') LIKE 'daily-progress:%'
              ), 0)::numeric AS daily_quantity,
              COALESCE(SUM(quantity) FILTER (
                WHERE source <> 'daily_progress'
                  AND COALESCE(source_key, '') NOT LIKE 'daily-progress:%'
              ), 0)::numeric AS manual_quantity,
              BOOL_OR(source = 'daily_progress' OR COALESCE(source_key, '') LIKE 'daily-progress:%') AS has_daily_saved
         FROM task_production_entries
        WHERE project_id = $1
          AND work_date <= $2::date
          AND status = 'confirmed'
        GROUP BY work_date, task_id
     ), effective_daily AS (
       SELECT COALESCE(a.work_date, p.work_date) AS work_date,
              COALESCE(a.task_id, p.task_id) AS task_id,
              CASE
                WHEN COALESCE(p.has_daily_saved, FALSE) THEN COALESCE(p.daily_quantity, 0)
                WHEN COALESCE(a.quantity, 0) > 0 THEN a.quantity
                ELSE COALESCE(p.manual_quantity, 0)
              END::numeric AS quantity,
              CASE
                WHEN COALESCE(p.has_daily_saved, FALSE) THEN COALESCE(p.daily_quantity, 0)
                ELSE COALESCE(a.approved_quantity, 0)
              END::numeric AS approved_quantity,
              COALESCE(p.has_daily_saved, FALSE) AS has_daily_saved,
              COALESCE(a.quantity, 0)::numeric AS attendance_quantity
         FROM attendance_daily a
         FULL JOIN production_daily p
           ON p.task_id = a.task_id
          AND p.work_date = a.work_date
     )
     SELECT work_date, task_id, quantity,
            LEAST(quantity, approved_quantity)::numeric AS confirmed_quantity,
            CASE
              WHEN has_daily_saved THEN 'daily_progress'
              WHEN attendance_quantity > 0 THEN 'attendance'
              ELSE 'production'
            END AS source
       FROM effective_daily
      ORDER BY work_date, task_id`,
    [projectId, asOf],
  );
  return result.rows;
}

async function queryMilestones(client, projectId) {
  const result = await client.query(
    `SELECT id, code, name, weight, status, start_date, end_date, planned_date,
            COALESCE(milestone_type, 'phase') AS milestone_type
       FROM project_milestones
      WHERE project_id = $1
      ORDER BY sort_order, created_at`,
    [projectId],
  );
  return result.rows;
}

async function queryDependencies(client, projectId) {
  const result = await client.query(
    `SELECT id, predecessor_task_id, successor_task_id, dependency_type, lag_days,
            quantity_factor
       FROM project_task_dependencies
      WHERE project_id = $1
      ORDER BY created_at`,
    [projectId],
  );
  return result.rows;
}

async function queryHolidays(client) {
  const result = await client.query("SELECT day FROM non_working_days");
  return new Set(result.rows.map((row) => dateOnly(row.day)));
}

async function queryConstructionPlan(client, projectId) {
  const result = await client.query(
    `WITH active_version AS (
       SELECT id, version
         FROM construction_plan_versions
        WHERE project_id = $1
          AND status IN ('active', 'approved')
        ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, version DESC
        LIMIT 1
     )
     SELECT item.id, item.item_no, item.content, item.start_date, item.end_date,
            item.wbs_reference, item.dependency_type, item.lag_days,
            predecessor.content AS predecessor_content,
            predecessor.wbs_reference AS predecessor_wbs_reference,
            version.version
       FROM active_version version
       JOIN construction_plan_items item ON item.version_id = version.id
       LEFT JOIN construction_plan_items predecessor ON predecessor.id = item.predecessor_id
      ORDER BY item.sort_order, item.id`,
    [projectId],
  );
  return result.rows;
}

async function queryGovernance(client, projectId, asOf) {
  const result = await client.query(
    `SELECT
       (SELECT COUNT(*)::int
          FROM project_register_items
         WHERE project_id = $1
           AND item_type IN ('risk','issue')
           AND status NOT IN ('closed','done','resolved')) AS open_risk_count,
       (SELECT COUNT(*)::int
          FROM project_register_items
         WHERE project_id = $1
           AND item_type IN ('risk','issue')
           AND status NOT IN ('closed','done','resolved')
           AND due_date < $2::date) AS overdue_risk_count,
       (SELECT COUNT(*)::int
          FROM project_change_requests
         WHERE project_id = $1 AND status = 'submitted') AS pending_change_count`,
    [projectId, asOf],
  );
  const row = result.rows[0] || {};
  return {
    openRiskCount: num(row.open_risk_count),
    overdueRiskCount: num(row.overdue_risk_count),
    pendingChangeCount: num(row.pending_change_count),
  };
}

function buildPlanWbsIssues(tasks = [], dependencies = [], planRows = []) {
  const normalized = (value) => String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const taskById = new Map(tasks.map((task) => [String(task.id), task]));
  const taskByName = new Map(tasks.map((task) => [normalized(taskName(task)), task]));
  const planPredecessors = new Map();
  planRows.forEach((row) => {
    const successor = taskByName.get(normalized(row.wbs_reference));
    if (!successor) return;
    const predecessorReference = normalized(row.predecessor_wbs_reference || row.predecessor_content);
    if (!predecessorReference || predecessorReference === normalized(taskName(successor))) return;
    const values = planPredecessors.get(String(successor.id)) || new Set();
    values.add(predecessorReference);
    planPredecessors.set(String(successor.id), values);
  });
  const issues = [];
  dependencies.forEach((dependency) => {
    const predecessorId = String(dependency.predecessorTaskId || dependency.predecessor_task_id || "");
    const successorId = String(dependency.successorTaskId || dependency.successor_task_id || "");
    const predecessor = taskById.get(predecessorId);
    const successor = taskById.get(successorId);
    const planned = planPredecessors.get(successorId);
    if (!predecessor || !successor || !planned?.size) return;
    const expected = normalized(taskName(predecessor));
    if ([...planned].some((value) => value.includes(expected) || expected.includes(value))) return;
    issues.push({
      code: "PLAN_WBS_DEPENDENCY_CONFLICT",
      severity: "warning",
      source: "constructionPlan",
      taskId: successorId,
      predecessorTaskId: predecessorId,
      message: `${taskName(successor)} có tiền nhiệm khác nhau giữa kế hoạch thi công và dependency WBS.`,
    });
  });
  return issues;
}

async function queryAcceptance(client, projectId) {
  const counts = await client.query(
    `SELECT
       (SELECT COUNT(*)::int FROM project_contracts WHERE project_id = $1) AS contract_count,
       (SELECT COUNT(*)::int FROM project_deliverables WHERE project_id = $1) AS deliverable_count,
       (SELECT COUNT(*)::int
          FROM project_deliverables
         WHERE project_id = $1
           AND CARDINALITY(source_task_ids) > 0
           AND COALESCE(unit, '') <> '') AS mapped_deliverable_count,
       (SELECT COUNT(*)::int FROM project_acceptance_rounds WHERE project_id = $1) AS round_count`,
    [projectId],
  );
  const items = await client.query(
    `SELECT COUNT(*)::int AS item_count,
            COALESCE(SUM(submitted_volume), 0)::numeric AS submitted_volume,
            COALESCE(SUM(accepted_volume), 0)::numeric AS accepted_volume,
            ARRAY_REMOVE(ARRAY_AGG(DISTINCT NULLIF(unit, '')), NULL) AS units
       FROM project_acceptance_items
      WHERE project_id = $1`,
    [projectId],
  );
  const deliverableUnits = await client.query(
    `SELECT ARRAY_REMOVE(ARRAY_AGG(DISTINCT NULLIF(unit, '')), NULL) AS units
       FROM project_deliverables
      WHERE project_id = $1`,
    [projectId],
  );
  return {
    contractCount: counts.rows[0]?.contract_count || 0,
    deliverableCount: counts.rows[0]?.deliverable_count || 0,
    mappedDeliverableCount: counts.rows[0]?.mapped_deliverable_count || 0,
    roundCount: counts.rows[0]?.round_count || 0,
    itemCount: items.rows[0]?.item_count || 0,
    submittedVolume: items.rows[0]?.submitted_volume || 0,
    acceptedVolume: items.rows[0]?.accepted_volume || 0,
    units: [
      ...(items.rows[0]?.units || []),
      ...(deliverableUnits.rows[0]?.units || []),
    ],
  };
}

async function queryReportCompliance(client, projectId, asOf) {
  const result = await client.query(
    `SELECT work.id, work.recurrence_key, work.due_at, work.status,
            COALESCE(NULLIF(user_row.full_name, ''), NULLIF(user_row.employee_code, ''), '') AS assignee_name
       FROM operational_work_items work
       LEFT JOIN identity_users user_row ON user_row.id = work.assignee_id
      WHERE work.project_id = $1
        AND work.work_type = 'daily_report'
        AND NOT (work.status = ANY($3::text[]))
        AND work.due_at <= CASE
          WHEN $2::date = CURRENT_DATE THEN CURRENT_TIMESTAMP
          ELSE ((($2::date + 1)::timestamp + TIME '09:00') AT TIME ZONE 'Asia/Ho_Chi_Minh')
        END
      ORDER BY work.due_at, work.created_at`,
    [projectId, asOf, [...TERMINAL_REPORT_STATUSES]],
  );
  return {
    overdueCount: result.rows.length,
    items: result.rows.map((row) => ({
      id: row.id,
      recurrenceKey: row.recurrence_key || "",
      dueAt: row.due_at ? new Date(row.due_at).toISOString() : "",
      status: row.status || "",
      assigneeName: row.assignee_name || "",
    })),
  };
}

function insufficientForecast(stages = [], projectEndDate = "", reason = "") {
  const allDone = stages.length > 0 && stages.every((stage) => (
    stage.remainingQuantity === 0 || stage.readiness === "done"
  ));
  return {
    status: allDone ? "completed" : "insufficient",
    confidence: allDone ? "high" : "insufficient",
    forecastDate: allDone
      ? (stages.map((stage) => stage.lastEffectiveDate).filter(Boolean).sort().pop() || "")
      : "",
    projectEndDate,
    varianceCalendarDays: null,
    criticalStageId: "",
    criticalStageName: "",
    assumptions: reason ? [reason] : [],
    stages: stages.map((stage) => ({
      taskId: stage.taskId,
      name: stage.name,
      rateSource: stage.rateSource || "insufficient",
      dailyRate: stage.forecastDailyRate || 0,
      workDaysNeeded: null,
      startDate: "",
      forecastDate: "",
      scheduleStatus: stage.readiness === "done" ? "done" : "insufficient",
    })),
  };
}

function invalidateStageDerivations(stages = [], {
  productionUnavailable = false,
  dependencyUnavailable = false,
  calendarUnavailable = false,
} = {}) {
  stages.forEach((stage) => {
    if (productionUnavailable) {
      stage.cumulativeEffective = null;
      stage.cumulativeConfirmed = null;
      stage.pendingReconciliation = null;
      stage.progressPercent = null;
      stage.remainingQuantity = null;
      stage.lastEffectiveDate = null;
      stage.firstEffectiveDate = null;
      stage.lastConfirmedDate = null;
      stage.latest = { date: null, quantity: null, status: "error" };
      stage.daysWithoutOutput = null;
      stage.observedDailyRate = null;
      stage.observedActiveDays = null;
      stage.rateSource = "insufficient";
      stage.forecastDailyRate = 0;
    }
    if (dependencyUnavailable) {
      stage.dependencyReadyDate = null;
      stage.dependencyPlannedInput = null;
      stage.dependencyInputAvailable = null;
      stage.dependencyFlowStatus = "insufficient_data";
      stage.waitingInput = null;
    }
    if (productionUnavailable || dependencyUnavailable || calendarUnavailable) {
      if (stage.readiness !== "done") stage.readiness = "insufficient_data";
      stage.requiredFrom = null;
      stage.remainingWorkDays = null;
      stage.requiredDaily = null;
      stage.requiredFte = null;
      stage.forecastDate = "";
      stage.forecastStatus = "insufficient";
      stage.scheduleStatus = "insufficient";
    }
  });
  return stages;
}

async function buildSnapshot(client, projectId, {
  asOf,
  generatedAt,
  getDeliveryMetrics,
  view = "overall",
  financial = "hidden",
}) {
  const projectRow = await queryProject(client, projectId);
  if (!projectRow) {
    const error = new Error("Không tìm thấy dự án.");
    error.statusCode = 404;
    throw error;
  }
  const project = {
    id: projectRow.id,
    code: projectRow.project_code || "",
    status: projectRow.status || "",
    startDate: dateOnly(projectRow.start_date),
    endDate: dateOnly(projectRow.end_date),
    manager: projectRow.manager || "",
    leader: projectRow.leader || "",
    deliveryOutputUnit: projectRow.delivery_output_unit || "",
  };

  let optionalIndex = 0;
  const tasksSource = await runOptionalSource(
    client,
    "tasks",
    optionalIndex += 1,
    () => queryTasks(client, projectId),
    [],
  );
  const productionSource = await runOptionalSource(
    client,
    "production",
    optionalIndex += 1,
    () => queryEffectiveProduction(client, projectId, asOf),
    [],
  );
  const milestonesSource = await runOptionalSource(
    client,
    "milestones",
    optionalIndex += 1,
    () => queryMilestones(client, projectId),
    [],
  );
  const dependenciesSource = await runOptionalSource(
    client,
    "dependencies",
    optionalIndex += 1,
    () => queryDependencies(client, projectId),
    [],
  );
  const holidaysSource = await runOptionalSource(
    client,
    "holidays",
    optionalIndex += 1,
    () => queryHolidays(client),
    new Set(),
  );
  const tasks = tasksSource.value;
  const productionRows = productionSource.value;
  const milestones = milestonesSource.value;
  const dependencies = dependenciesSource.value;
  const holidaySet = holidaysSource.value;

  const deliverySource = await runOptionalSource(
    client,
    "deliveryMetrics",
    optionalIndex += 1,
    () => getDeliveryMetrics(client, projectId, { toDate: asOf }),
    null,
  );
  const acceptanceSource = await runOptionalSource(
    client,
    "acceptance",
    optionalIndex += 1,
    () => queryAcceptance(client, projectId),
    {
      contractCount: 0,
      deliverableCount: 0,
      mappedDeliverableCount: 0,
      roundCount: 0,
      itemCount: 0,
      submittedVolume: 0,
      acceptedVolume: 0,
      units: [],
    },
  );
  const reportSource = await runOptionalSource(
    client,
    "reportCompliance",
    optionalIndex += 1,
    () => queryReportCompliance(client, projectId, asOf),
    { overdueCount: 0, items: [] },
  );
  const constructionPlanSource = await runOptionalSource(
    client,
    "constructionPlan",
    optionalIndex += 1,
    () => queryConstructionPlan(client, projectId),
    [],
  );
  const governanceSource = await runOptionalSource(
    client,
    "governance",
    optionalIndex += 1,
    () => queryGovernance(client, projectId, asOf),
    { openRiskCount: null, overdueRiskCount: null, pendingChangeCount: null },
  );

  const calculatedProgress = calculateProgress({
    tasks,
    milestones,
    productionRows,
    asOf,
    holidaySet,
  });
  const stageModel = buildStageSnapshots({
    tasks,
    productionRows,
    dependencies,
    asOf,
    generatedAt,
    holidaySet,
  });
  const coreProgressUnavailable = tasksSource.status === "error"
    || productionSource.status === "error";
  const progress = coreProgressUnavailable
    ? {
      overall: null,
      executionWbs: null,
      official: { percent: null, source: "none" },
    }
    : {
      overall: milestonesSource.status === "error" ? null : calculatedProgress.overall,
      executionWbs: calculatedProgress.executionWbs,
      official: calculatedProgress.official || { percent: null, source: "none" },
    };
  if (!coreProgressUnavailable && holidaysSource.status === "error") {
    progress.executionWbs = {
      ...progress.executionWbs,
      plannedPercent: null,
      variancePoints: null,
    };
    if (progress.overall) {
      progress.overall = {
        ...progress.overall,
        plannedPercent: null,
        variancePoints: null,
      };
    }
  }
  invalidateStageDerivations(stageModel.stages, {
    productionUnavailable: productionSource.status === "error",
    dependencyUnavailable: dependenciesSource.status === "error",
    calendarUnavailable: holidaysSource.status === "error",
  });
  const canForecast = tasksSource.status !== "error"
    && productionSource.status !== "error"
    && dependenciesSource.status !== "error"
    && holidaysSource.status !== "error"
    && tasks.length > 0;
  const forecast = canForecast
    ? applyStageForecast({
      stages: stageModel.stages,
      dependencies,
      asOf,
      projectEndDate: project.endDate,
      holidaySet,
    })
    : insufficientForecast(
      stageModel.stages,
      project.endDate,
      "Có nguồn WBS, sản lượng, dependency hoặc lịch làm việc không khả dụng; không phát hành ngày dự báo.",
    );
  const sourceDeliveryMetrics = deliverySource.value;
  const deliveryApprovalUnavailable = tasksSource.status === "error"
    || productionSource.status === "error";
  const delivery = deliveryApprovalUnavailable && sourceDeliveryMetrics?.deliveryOutput
    ? {
      ...sourceDeliveryMetrics.deliveryOutput,
      operationalQuantity: sourceDeliveryMetrics.deliveryOutput.actualQuantity ?? null,
      approvedQuantity: null,
      pendingApprovalQuantity: null,
      approvalCoveragePercent: null,
      approvalStatus: "insufficient_data",
    }
    : buildDeliveryApproval(
      tasks,
      stageModel.stages,
      sourceDeliveryMetrics?.deliveryOutput || null,
    );
  const rawDeliveryMetrics = sourceDeliveryMetrics
    ? { ...sourceDeliveryMetrics, deliveryOutput: delivery }
    : null;
  const deliveryMetrics = sanitizeDeliveryMetrics(rawDeliveryMetrics, financial);
  const acceptance = acceptanceSource.status === "error"
    ? {
      status: "error",
      unit: delivery?.unit || "",
      contractCount: null,
      deliverableCount: null,
      mappedDeliverableCount: null,
      roundCount: null,
      itemCount: null,
      submittedVolume: null,
      acceptedVolume: null,
      pendingReviewVolume: null,
      pendingEligibleVolume: null,
      unitsComparable: false,
      configuredUnits: [],
      message: "Nguồn nghiệm thu lỗi; không suy diễn khối lượng chờ nghiệm thu.",
    }
    : buildAcceptanceSummary(acceptanceSource.value, delivery);
  const reportCompliance = reportSource.status === "error"
    ? { status: "error", overdueCount: null, items: [] }
    : { status: "ok", ...reportSource.value };

  const issues = [
    ...stageModel.issues,
    ...buildPlanWbsIssues(tasks, dependencies, constructionPlanSource.value),
  ];
  if (tasksSource.status !== "error" && !tasks.length) {
    issues.push({
      code: "NO_WBS_TASKS",
      severity: "error",
      source: "tasks",
      message: "Dự án chưa có đầu việc WBS để tính tiến độ.",
    });
  } else if (progress.executionWbs && !progress.executionWbs.weightValid) {
    issues.push({
      code: "WBS_WEIGHT_INVALID",
      severity: "warning",
      source: "tasks",
      message: `Tổng trọng số WBS là ${progress.executionWbs.totalWeight}%, chưa bằng 100%.`,
    });
  }
  if (milestonesSource.status !== "error" && !milestones.length) {
    issues.push({
      code: "NO_PROJECT_MILESTONES",
      severity: "warning",
      source: "milestones",
      message: "Thiếu milestone nên tiến độ toàn dự án đang dùng WBS làm giá trị dự phòng.",
    });
  } else if (progress.overall && Math.abs(num(progress.overall.totalWeight) - 100) > 0.5) {
    issues.push({
      code: "MILESTONE_WEIGHT_INVALID",
      severity: "warning",
      source: "milestones",
      message: `Tổng trọng số milestone là ${progress.overall.totalWeight}%, chưa bằng 100%.`,
    });
  }
  stageModel.stages.filter((stage) => (
    stage.remainingQuantity > 0
    && stage.targetPerManday > 0
    && stage.plannedCapacityFte <= 0
    && stage.rateSource === "insufficient"
  )).forEach((stage) => {
    issues.push({
      code: "PLANNED_CAPACITY_MISSING",
      severity: "warning",
      source: "tasks",
      taskId: stage.taskId,
      message: `${stage.name} thiếu FTE kế hoạch và chưa đủ mẫu tốc độ; chưa phát hành ngày dự báo.`,
    });
  });
  const pendingReconciliationStages = stageModel.stages
    .filter((stage) => num(stage.pendingReconciliation) > 0);
  if (num(delivery?.pendingApprovalQuantity) > 0) {
    issues.push({
      code: "UNCONFIRMED_EFFECTIVE_OUTPUT",
      severity: "warning",
      source: "production",
      message: `${round(delivery.pendingApprovalQuantity)} ${delivery.unit || "đơn vị giao hàng"} sản lượng vận hành chưa được PM duyệt/xác nhận.`,
    });
  }
  (deliveryMetrics?.dataQuality?.issues || []).forEach((issue) => {
    issues.push({
      code: issue.code || "DELIVERY_DATA_QUALITY",
      severity: issue.severity || "warning",
      source: "deliveryMetrics",
      message: issue.message || "Dữ liệu chỉ số giao hàng chưa đầy đủ.",
    });
  });
  [
    tasksSource,
    productionSource,
    milestonesSource,
    dependenciesSource,
    holidaysSource,
    deliverySource,
    acceptanceSource,
    reportSource,
    constructionPlanSource,
    governanceSource,
  ].filter((source) => source.status === "error")
    .forEach((source) => {
      issues.push({
        code: `SOURCE_${source.name.toUpperCase()}_ERROR`,
        severity: "error",
        source: source.name,
        message: source.error,
      });
    });
  if (acceptance.status === "not_configured") {
    issues.push({
      code: "ACCEPTANCE_NOT_CONFIGURED",
      severity: "info",
      source: "acceptance",
      message: acceptance.message,
    });
  } else if (acceptance.status !== "error" && !acceptance.unitsComparable) {
    issues.push({
      code: "ACCEPTANCE_UNIT_NOT_COMPARABLE",
      severity: "warning",
      source: "acceptance",
      message: acceptance.message,
    });
  }
  const qualityStatus = dataQualityStatus(issues);
  const sourceStatus = {
    project: sourceState("ok"),
    tasks: sourceState(tasksSource.status === "ok" && !tasks.length ? "no_data" : tasksSource.status, tasksSource.error),
    production: sourceState(productionSource.status === "ok" && !productionRows.length ? "no_data" : productionSource.status, productionSource.error),
    milestones: sourceState(milestonesSource.status === "ok" && !milestones.length ? "no_data" : milestonesSource.status, milestonesSource.error),
    dependencies: sourceState(dependenciesSource.status === "ok" && !dependencies.length ? "no_data" : dependenciesSource.status, dependenciesSource.error),
    holidays: sourceState(holidaysSource.status, holidaysSource.error),
    deliveryMetrics: sourceState(deliverySource.status, deliverySource.error),
    acceptance: sourceState(acceptanceSource.status, acceptanceSource.error),
    reportCompliance: sourceState(reportSource.status, reportSource.error),
    constructionPlan: sourceState(constructionPlanSource.status, constructionPlanSource.error),
    governance: sourceState(governanceSource.status, governanceSource.error),
  };
  const actions = buildActions({
    project,
    stages: stageModel.stages,
    reportCompliance,
    issues,
    forecast,
    deliveryMetrics: rawDeliveryMetrics,
    asOf,
    holidaySet,
  });
  const risk = buildRiskSummary({
    progress,
    forecast,
    deliveryMetrics: rawDeliveryMetrics,
    issues,
  });
  const laborBudget = rawDeliveryMetrics?.budgetVsActual ? {
    plannedManDays: rawDeliveryMetrics.budgetVsActual.plannedManDays,
    actualManDays: rawDeliveryMetrics.budgetVsActual.actualManDays,
    remainingManDays: rawDeliveryMetrics.budgetVsActual.remainingManDays,
    consumedShare: rawDeliveryMetrics.budgetVsActual.consumedShare,
    overspent: num(rawDeliveryMetrics.budgetVsActual.consumedShare) > 100,
  } : null;
  const cost = financial === "aggregate" && rawDeliveryMetrics
    ? {
      visibility: "aggregate",
      currency: "VND",
      laborCost: rawDeliveryMetrics.laborCost?.total ?? null,
      laborCostPerUnit: rawDeliveryMetrics.unitCost?.costPerUnit ?? null,
      fullCost: rawDeliveryMetrics.fullCost?.total ?? null,
      fullCostPerUnit: rawDeliveryMetrics.fullCost?.costPerUnit
        ?? rawDeliveryMetrics.unitCost?.fullCostPerUnit
        ?? null,
      unit: rawDeliveryMetrics.fullCost?.unit
        || rawDeliveryMetrics.deliveryOutput?.unit
        || project.deliveryOutputUnit,
      components: rawDeliveryMetrics.fullCost?.components || null,
      excludedPendingCost: rawDeliveryMetrics.fullCost?.excludedPendingCost ?? null,
      payrollCoveragePercent: rawDeliveryMetrics.laborCost?.payrollCoveragePercent ?? null,
      salaryProfileCoveragePercent: rawDeliveryMetrics.laborCost?.profileCoveragePercent ?? null,
    }
    : {
      visibility: "hidden",
      message: "Số tiền được ẩn theo quyền kênh; chỉ trả tỷ lệ và mức cảnh báo.",
    };
  const snapshot = {
    schemaVersion: SCHEMA_VERSION,
    runId: randomUUID(),
    status: qualityStatus,
    generatedAt,
    asOf: generatedAt,
    asOfDate: asOf,
    view,
    financialVisibility: financial,
    project,
    progress,
    production: {
      lastEffectiveDate: stageModel.stages.map((stage) => stage.lastEffectiveDate).filter(Boolean).sort().pop() || "",
      lastConfirmedDate: stageModel.stages.map((stage) => stage.lastConfirmedDate).filter(Boolean).sort().pop() || "",
      pendingReconciliationStageCount: pendingReconciliationStages.length,
      pendingReconciliationByStage: pendingReconciliationStages.map((stage) => ({
        taskId: stage.taskId,
        name: stage.name,
        unit: stage.unit,
        quantity: stage.pendingReconciliation,
      })),
    },
    delivery,
    deliveryMetrics,
    laborBudget,
    cost,
    acceptance,
    forecast,
    stages: stageModel.stages,
    upcomingMilestones: milestones
      .filter((milestone) => !["done", "completed"].includes(String(milestone.status || "").toLowerCase()))
      .map((milestone) => ({
        id: milestone.id,
        code: milestone.code || "",
        name: milestone.name || "",
        date: dateOnly(milestone.plannedDate || milestone.planned_date || milestone.endDate || milestone.end_date),
        status: milestone.status || "",
      }))
      .sort((left, right) => String(left.date || "9999-12-31").localeCompare(String(right.date || "9999-12-31"))),
    reportCompliance,
    governance: governanceSource.status === "error"
      ? { openRiskCount: null, overdueRiskCount: null, pendingChangeCount: null }
      : governanceSource.value,
    actions,
    risk,
    sourceStatus,
    dataQuality: {
      status: qualityStatus,
      issues,
    },
  };
  snapshot.dataRevision = snapshotRevision({
    project: snapshot.project,
    progress: snapshot.progress,
    production: snapshot.production,
    delivery: snapshot.delivery,
    laborBudget: snapshot.laborBudget,
    acceptance: snapshot.acceptance,
    forecast: snapshot.forecast,
    stages: snapshot.stages,
    reportCompliance: snapshot.reportCompliance,
    governance: snapshot.governance,
    sourceStatus: snapshot.sourceStatus,
    financialSource: rawDeliveryMetrics ? {
      deliveryOutput: rawDeliveryMetrics.deliveryOutput || null,
      laborCost: rawDeliveryMetrics.laborCost || null,
      unitCost: rawDeliveryMetrics.unitCost || null,
      fullCost: rawDeliveryMetrics.fullCost || null,
      budgetVsActual: rawDeliveryMetrics.budgetVsActual || null,
      dataQuality: rawDeliveryMetrics.dataQuality || null,
    } : null,
    upcomingMilestones: snapshot.upcomingMilestones,
    actions: snapshot.actions,
    risk: snapshot.risk,
    dataQuality: snapshot.dataQuality,
  });
  return snapshot;
}

function createProjectReviewSnapshotService({ pool, getDeliveryMetrics }) {
  if (!pool || typeof pool.connect !== "function") {
    throw new Error("project-review-snapshot cần pool có hàm connect.");
  }
  if (typeof getDeliveryMetrics !== "function") {
    throw new Error("project-review-snapshot cần hàm getDeliveryMetrics.");
  }

  async function inReadOnlySnapshot(callback) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const timestamp = await client.query("SELECT transaction_timestamp() AS as_of");
      const generatedAt = new Date(timestamp.rows[0]?.as_of || Date.now()).toISOString();
      const value = await callback(client, generatedAt);
      await client.query("COMMIT");
      return value;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function getProjectReviewSnapshot(projectId, options = {}) {
    const view = ["overall", "progress", "brief"].includes(String(options.view || "").toLowerCase())
      ? String(options.view).toLowerCase()
      : "overall";
    const financial = String(options.financial || "").toLowerCase() === "aggregate"
      ? "aggregate"
      : "hidden";
    return inReadOnlySnapshot((client, generatedAt) => {
      const asOf = normalizeAsOf(options.asOf, new Date(generatedAt));
      return buildSnapshot(client, projectId, {
        asOf,
        generatedAt,
        getDeliveryMetrics,
        view,
        financial,
      });
    });
  }

  async function getProjectReviewSnapshots(projectIds = [], options = {}) {
    const view = ["overall", "progress", "brief"].includes(String(options.view || "").toLowerCase())
      ? String(options.view).toLowerCase()
      : "brief";
    const financial = String(options.financial || "").toLowerCase() === "aggregate"
      ? "aggregate"
      : "hidden";
    const ids = [...new Set(projectIds.filter(Boolean))];
    return inReadOnlySnapshot(async (client, generatedAt) => {
      const asOf = normalizeAsOf(options.asOf, new Date(generatedAt));
      const items = [];
      const errors = [];
      for (let index = 0; index < ids.length; index += 1) {
        const savepoint = `review_project_${index}`;
        await client.query(`SAVEPOINT ${savepoint}`);
        try {
          const item = await buildSnapshot(client, ids[index], {
            asOf,
            generatedAt,
            getDeliveryMetrics,
            view,
            financial,
          });
          await client.query(`RELEASE SAVEPOINT ${savepoint}`);
          items.push(item);
        } catch (error) {
          await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
          await client.query(`RELEASE SAVEPOINT ${savepoint}`);
          errors.push({
            projectId: ids[index],
            statusCode: error.statusCode || 500,
            error: error.message || String(error),
          });
        }
      }
      return {
        schemaVersion: SCHEMA_VERSION,
        runId: randomUUID(),
        status: errors.length ? (items.length ? "partial" : "error") : "ok",
        generatedAt,
        asOf: generatedAt,
        asOfDate: asOf,
        view,
        financialVisibility: financial,
        count: items.length,
        items,
        errors,
      };
    });
  }

  return {
    getProjectReviewSnapshot,
    getProjectReviewSnapshots,
  };
}

module.exports = {
  SCHEMA_VERSION,
  addBillableDays,
  applyStageForecast,
  buildAcceptanceSummary,
  buildDeliveryApproval,
  buildPlanWbsIssues,
  buildRiskSummary,
  buildStageSnapshots,
  calculateProgress,
  createProjectReviewSnapshotService,
  dateOnly,
  normalizeAsOf,
  sanitizeDeliveryMetrics,
};
