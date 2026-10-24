"use strict";

/**
 * Chỉ số giao hàng cho dự án số hóa.
 *
 * Ba câu hỏi mà bảng điều khiển cũ không trả lời được:
 *   1. Năng suất thật trên mỗi công là bao nhiêu, so với định mức?
 *   2. Giá thành thật một đơn vị sản phẩm là bao nhiêu?
 *   3. Các khâu trong dây chuyền có đang cân đối không?
 *
 * Điểm mấu chốt của cả ba: phải tách CÔNG SẢN XUẤT (khoán sản phẩm — scan,
 * check) khỏi CÔNG NHẬT (gỡ ghim, giao nhận, support). Năng suất chỉ lấy công
 * sản xuất làm mẫu số; giá thành thì phải cộng cả hai. Gộp chung vào một mẫu số
 * làm năng suất tụt khoảng 2,5 lần so với thực tế.
 */

const HOURS_PER_MANDAY = 8;
const NON_PRODUCTION_SOURCE = "progress_update";
// Số ngày có sản lượng tối thiểu để tin tốc độ quan sát thay vì định mức.
const MIN_DAYS_FOR_OBSERVED_RATE = 3;

function num(value) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(num(value) * factor) / factor;
}

function dateOnly(value) {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  if (value instanceof Date) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(value);
  }
  return String(value).slice(0, 10);
}

function utcDate(value) {
  const text = dateOnly(value);
  return text ? new Date(`${text}T00:00:00Z`) : null;
}

function countAccruedWorkDays(fromValue, toValue, holidaySet = new Set()) {
  const from = utcDate(fromValue);
  const to = utcDate(toValue);
  if (!from || !to || from > to) return 0;
  let total = 0;
  for (const cursor = new Date(from); cursor <= to; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const day = cursor.toISOString().slice(0, 10);
    if (cursor.getUTCDay() !== 0 && !holidaySet.has(day)) total += 1;
  }
  return total;
}

function calculateExternalEquipmentAccrual(row = {}, {
  fromDate = "",
  toDate = "",
  holidaySet = new Set(),
} = {}) {
  const starts = [
    dateOnly(row.billing_start_date),
    dateOnly(row.start_date),
    dateOnly(row.project_start_date),
    dateOnly(fromDate),
  ].filter(Boolean);
  const effectiveStartDate = starts.sort().pop() || "";
  const terminalStatuses = new Set(["RETURNED", "CANCELLED", "CONVERTED"]);
  const ends = [
    dateOnly(toDate) || dateOnly(new Date()),
    dateOnly(row.expected_return_date),
    dateOnly(row.actual_return_date),
    dateOnly(row.project_end_date),
  ].filter(Boolean);
  if (terminalStatuses.has(String(row.status || "").toUpperCase()) && !row.actual_return_date) {
    const stoppedAt = dateOnly(row.updated_at);
    if (stoppedAt) ends.push(stoppedAt);
  }
  const effectiveEndDate = ends.sort()[0] || "";
  const billableDays = countAccruedWorkDays(effectiveStartDate, effectiveEndDate, holidaySet);
  const dailyCost = num(row.daily_cost) || num(row.rental_cost);
  const quantity = Math.max(num(row.quantity), 1);
  return {
    billingStartDate: dateOnly(row.billing_start_date) || dateOnly(row.start_date),
    effectiveStartDate,
    effectiveEndDate,
    billableDays,
    dailyCost,
    quantity,
    amount: dailyCost * quantity * billableDays,
  };
}

/**
 * Tiến độ dự án có nhân trọng số mốc.
 *
 * Công thức cũ chia cho tổng trọng số ĐẦU VIỆC, nên khi toàn bộ WBS nằm trong
 * một mốc (mô hình hợp lệ với dự án scan thuần), phần trăm của riêng mốc đó bị
 * trình bày như phần trăm của cả dự án.
 *
 * Mốc có đầu việc thì lấy tiến độ khối lượng; mốc không có đầu việc thì lấy
 * trạng thái do người dùng chốt (done = 100). Nhờ vậy không cần bung thêm WBS
 * cho các giai đoạn quản bằng mốc.
 */
function computeMilestoneWeightedProgress(milestones = []) {
  const rows = milestones.filter((item) => num(item.weight) > 0);
  if (!rows.length) return null;
  const totalWeight = rows.reduce((sum, item) => sum + num(item.weight), 0);
  if (totalWeight <= 0) return null;
  const weighted = rows.reduce((sum, item) => sum + num(item.weight) * num(item.progress), 0);
  return {
    progress: round(weighted / totalWeight),
    totalWeight: round(totalWeight),
    milestoneCount: rows.length,
    coveredByTasks: rows.filter((item) => num(item.taskCount) > 0).length,
    breakdown: rows.map((item) => ({
      code: item.code,
      name: item.name,
      weight: round(num(item.weight)),
      progress: round(num(item.progress)),
      contribution: round(num(item.weight) * num(item.progress) / 100),
      source: num(item.taskCount) > 0 ? "wbs" : "status",
    })),
  };
}

/**
 * Dự báo về đích theo chuỗi công đoạn nối tiếp.
 *
 * Hàm dự báo cũ cộng gộp toàn bộ khối lượng rồi chia cho tốc độ trung bình
 * chung. Scan và Check Scan là hai công đoạn NỐI TIẾP — tốc độ scan không rút
 * ngắn được thời gian check — nên cách gộp đó cho ra ngày về đích sớm giả.
 *
 * Ở đây mỗi công đoạn được dự báo bằng tốc độ của chính nó, rồi các công đoạn
 * nối tiếp được cộng dồn theo chuỗi ràng buộc. Công đoạn chưa chạy ngày nào
 * dùng định mức (target_productivity) làm tốc độ giả định, và được đánh dấu
 * `usedTargetRate` để giao diện nói rõ đó là ước tính.
 */
function forecastByStage(tasks = [], productionRows = [], dependencies = [], options = {}) {
  const {
    today = new Date().toISOString().slice(0, 10),
    holidaySet = new Set(),
    recentDays = 7,
  } = options;

  const scored = tasks.filter((task) => task.taskKind !== "rework" && task.taskKind !== "external" && task.status !== "cancelled");
  if (!scored.length) return { stages: [], forecastDate: "", status: "no_tasks", criticalStageId: "" };

  const recentDates = buildRecentWorkDates(today, recentDays, holidaySet);
  const byTask = new Map();
  productionRows.forEach((row) => {
    const key = row.taskId || row.task_id;
    if (!key) return;
    const bucket = byTask.get(key) || { total: 0, recent: 0, activeDays: new Set() };
    bucket.total += num(row.quantity);
    const day = dateOnly(row.workDate || row.work_date);
    if (recentDates.includes(day) && num(row.quantity) > 0) {
      bucket.recent += num(row.quantity);
      bucket.activeDays.add(day);
    }
    byTask.set(key, bucket);
  });

  const successorOf = new Map();
  dependencies.forEach((dep) => {
    const pred = dep.predecessorTaskId || dep.predecessor_task_id;
    const succ = dep.successorTaskId || dep.successor_task_id;
    if (!pred || !succ) return;
    if (!successorOf.has(pred)) successorOf.set(pred, []);
    successorOf.get(pred).push({ successorId: succ, lagDays: num(dep.lagDays ?? dep.lag_days) });
  });

  const stages = scored.map((task) => {
    const stats = byTask.get(task.id) || { total: 0, recent: 0, activeDays: new Set() };
    const baseline = num(task.baselineVolume || task.workVolume);
    const produced = num(task.confirmedProducedQuantity) || stats.total;
    const remaining = Math.max(baseline - produced, 0);
    const observedRate = stats.recent / Math.max(recentDates.length, 1);
    const targetRate = num(task.targetProductivity || task.productivityHours);
    // Tốc độ quan sát chỉ đáng tin khi công đoạn đã chạy đều.
    //
    // Một công đoạn mới làm thử một ngày (ví dụ Scan A3 ghi 134 tờ trong 0,25
    // công) chia cho cả 7 ngày sẽ ra tốc độ 19 tờ/ngày trong khi định mức là
    // 600 — đủ để đẩy ngày về đích ra xa hàng năm. Dưới 3 ngày có sản lượng
    // thì dùng định mức và đánh dấu là ước tính.
    const activeDayCount = stats.activeDays ? stats.activeDays.size : 0;
    const trustObserved = observedRate > 0 && activeDayCount >= MIN_DAYS_FOR_OBSERVED_RATE;
    const usedTargetRate = !trustObserved && targetRate > 0;
    const rate = trustObserved ? observedRate : (targetRate || observedRate);
    return {
      taskId: task.id,
      name: task.workType || task.workContent || "",
      baselineVolume: baseline,
      producedVolume: produced,
      remainingVolume: remaining,
      dailyRate: round(rate),
      usedTargetRate,
      workDaysNeeded: rate > 0 ? Math.ceil(remaining / rate) : null,
      startedAt: produced > 0,
      status: task.status,
    };
  });

  const stageById = new Map(stages.map((stage) => [stage.taskId, stage]));

  // Lịch của một dây chuyền số hóa có HAI ràng buộc, phải tính cả hai:
  //
  //   1. Không bắt đầu quá sớm — SS: bắt đầu sau khi khâu trước bắt đầu + độ trễ.
  //      FS: chỉ bắt đầu khi khâu trước đã xong.
  //   2. Không kết thúc trước khâu trước — dù bắt đầu sớm và chạy nhanh, khâu
  //      sau vẫn chỉ xử lý được phần khâu trước đã làm ra.
  //
  // Bỏ vế 2 thì Đặt tên sẽ "xong" trước cả Check Scan. Bỏ vế 1, hoặc coi mọi
  // ràng buộc là FS như bản đầu, thì các khâu bị xếp nối đuôi nhau và ngày về
  // đích bị đẩy ra xa hàng tháng dù thực tế chúng chạy song song lệch pha.
  const scheduled = new Map();
  const resolve = (stageId, guard = 0) => {
    if (scheduled.has(stageId)) return scheduled.get(stageId);
    const stage = stageById.get(stageId);
    if (!stage || guard > 50) return { start: today, finish: today };
    const preds = dependencies.filter((dep) => (dep.successorTaskId || dep.successor_task_id) === stageId);
    let start = today;
    let earliestFinish = "";
    preds.forEach((dep) => {
      const predId = dep.predecessorTaskId || dep.predecessor_task_id;
      if (!stageById.has(predId)) return;
      const pred = resolve(predId, guard + 1);
      const lag = num(dep.lagDays ?? dep.lag_days);
      const type = String(dep.dependencyType || dep.dependency_type || "FS").toUpperCase();
      const startsAfterFinish = type === "FS" || type === "finish_to_start".toUpperCase();
      const anchor = startsAfterFinish ? pred.finish : pred.start;
      const withLag = addWorkDays(anchor, lag, holidaySet);
      if (withLag > start) start = withLag;
      // Khâu sau không thể xong trước khâu trước (cộng độ trễ).
      const minFinish = addWorkDays(pred.finish, lag, holidaySet);
      if (minFinish > earliestFinish) earliestFinish = minFinish;
    });
    const ownFinish = stage.workDaysNeeded === null
      ? start
      : addWorkDays(start, stage.workDaysNeeded, holidaySet);
    const finish = earliestFinish && earliestFinish > ownFinish ? earliestFinish : ownFinish;
    const result = { start, finish };
    scheduled.set(stageId, result);
    return result;
  };

  stages.forEach((stage) => {
    const s = resolve(stage.taskId);
    stage.readyDate = s.start;
    stage.forecastDate = stage.workDaysNeeded === null ? "" : s.finish;
  });

  const dated = stages.filter((stage) => stage.forecastDate && stage.remainingVolume > 0);
  const critical = dated.sort((a, b) => b.forecastDate.localeCompare(a.forecastDate))[0] || null;

  // Tồn kho giữa hai công đoạn nối tiếp: khối lượng công đoạn trước đã làm
  // xong nhưng công đoạn sau chưa xử lý tới.
  //
  // Gom theo CÔNG ĐOẠN SAU chứ không theo từng cặp ràng buộc. Check Scan nhận
  // đầu vào từ cả Scan A4 lẫn Scan A3; báo theo cặp đầu tiên tìm thấy sẽ ra
  // "tồn 134" trong khi thực tế đang tồn 169.159.
  const backlogBySuccessor = new Map();
  successorOf.forEach((links, predId) => {
    const pred = stageById.get(predId);
    if (!pred) return;
    links.forEach((link) => {
      const succ = stageById.get(link.successorId);
      if (!succ) return;
      const waiting = Math.max(pred.producedVolume - succ.producedVolume, 0);
      if (waiting <= 0) return;
      const current = backlogBySuccessor.get(succ.taskId);
      if (!current || waiting > current.waitingVolume) {
        backlogBySuccessor.set(succ.taskId, {
          fromTaskId: predId,
          fromName: pred.name,
          toTaskId: succ.taskId,
          toName: succ.name,
          waitingVolume: round(waiting),
          successorStarted: succ.startedAt,
        });
      }
    });
  });
  // Tồn lớn nhất lên đầu để giao diện lấy đúng việc gấp nhất.
  const backlogs = [...backlogBySuccessor.values()].sort((a, b) => b.waitingVolume - a.waitingVolume);

  return {
    stages,
    backlogs,
    forecastDate: critical ? critical.forecastDate : "",
    criticalStageId: critical ? critical.taskId : "",
    criticalStageName: critical ? critical.name : "",
    status: critical ? (critical.usedTargetRate ? "estimated" : "ok") : "completed",
  };
}

function buildRecentWorkDates(today, count, holidaySet) {
  const dates = [];
  const cursor = new Date(`${today}T00:00:00Z`);
  let guard = 0;
  while (dates.length < count && guard < 400) {
    const key = cursor.toISOString().slice(0, 10);
    if (cursor.getUTCDay() !== 0 && !holidaySet.has(key)) dates.push(key);
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    guard += 1;
  }
  return dates;
}

function addWorkDays(fromDate, days, holidaySet) {
  if (!fromDate) return "";
  const cursor = new Date(`${fromDate}T00:00:00Z`);
  let left = Math.max(num(days), 0);
  let guard = 0;
  while (left > 0 && guard < 3650) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const key = cursor.toISOString().slice(0, 10);
    if (cursor.getUTCDay() !== 0 && !holidaySet.has(key)) left -= 1;
    guard += 1;
  }
  return cursor.toISOString().slice(0, 10);
}

function normalizedCode(value) {
  return String(value || "").trim().toUpperCase();
}

function leaderEmployeeCode(value) {
  const matched = String(value || "").match(/\(([^)]+)\)\s*$/);
  return normalizedCode(matched?.[1] || "");
}

function salaryProfileForDate(profiles = [], workDate = "") {
  return profiles.find((profile) => {
    const start = dateOnly(profile.start_date);
    const end = dateOnly(profile.end_date);
    return (!start || start <= workDate) && (!end || end >= workDate);
  }) || null;
}

function isSunday(workDate = "") {
  return new Date(`${workDate}T00:00:00Z`).getUTCDay() === 0;
}

function laborCostGroupKey(taskId, workName = "") {
  return taskId
    ? `task:${String(taskId)}`
    : `work:${normalizeName(workName || "(không ghi)")}`;
}

function calculateDeliveryOutput(rows = [], quantityField = "quantity") {
  return rows.reduce(
    (sum, row) => sum + num(row[quantityField]) * num(row.delivery_output_factor),
    0,
  );
}

const FINAL_COST_STATUSES = new Set(["approved", "admin_approved", "paid", "done"]);

function estimateRowAmount(row = {}) {
  const payload = row.payload || {};
  const explicit = num(payload.amount) || num(row.amount);
  if (explicit > 0) return explicit;
  const quantity = num(payload.quantity ?? row.quantity);
  const days = num(payload.days ?? row.duration_days) || 1;
  const unitPrice = num(payload.unitPrice ?? row.unit_price);
  return quantity * days * unitPrice;
}

function isCompanyEquipmentEstimateRow(row = {}, sectionNames = new Map()) {
  const payload = row.payload || {};
  if (String(payload.level || "").toLowerCase() !== "item") return false;
  const stt = String(payload.stt || row.item_code || "");
  const sectionName = sectionNames.get(stt.split(".")[0] || "") || "";
  const sectionKey = normalizeName(sectionName);
  const itemKey = normalizeName(row.content || payload.content || "");
  const equipmentSection = sectionKey.includes("thietbi")
    || sectionKey.includes("khauhao")
    || sectionKey.includes("maymoc");
  const equipmentItem = ["may", "thietbi", "scanner", "laptop", "computer", "mayquet", "khauhao"]
    .some((keyword) => itemKey.includes(keyword));
  const excludedItem = [
    "vanphongpham", "dodung", "nuocuong", "vanchuyen", "luutru", "congtacphi",
    "xemay", "maythue", "thuemay", "thietbithue", "maymuon", "thietbimuon",
    "mayngoai", "thietbingoai", "thue", "muon", "rental",
  ]
    .some((keyword) => itemKey.includes(keyword));
  return !excludedItem && (equipmentItem || equipmentSection) && estimateRowAmount(row) > 0;
}

function buildFullCostModel(estimateRows = [], costRows = []) {
  const sectionNames = new Map(
    estimateRows
      .filter((row) => row.payload?.level === "section")
      .map((row) => [String(row.payload?.stt || row.item_code || "").split(".")[0], row.content || ""]),
  );
  const companyEquipmentItems = estimateRows
    .filter((row) => isCompanyEquipmentEstimateRow(row, sectionNames))
    .map((row) => ({
      id: row.id || "",
      type: "company_equipment_estimate",
      source: "estimate",
      title: row.content || row.payload?.content || "Máy móc công ty",
      status: "estimate",
      amount: Math.round(estimateRowAmount(row)),
    }));

  const recognizedCostItems = [];
  const excludedCostItems = [];
  costRows.forEach((row) => {
    if (row.cost_type === "salary") return;
    const amount = num(row.amount);
    const source = String(row.payload?.source || "manual");
    const status = String(row.status || "");
    const accruedExternalEquipment = row.cost_type === "equipment"
      && source === "external_equipment"
      && amount > 0
      && !["rejected", "cancelled"].includes(status);
    const recognized = FINAL_COST_STATUSES.has(status) || accruedExternalEquipment;
    const item = {
      id: row.id || "",
      type: row.cost_type || "other",
      source,
      title: row.title || row.description || row.cost_type || "Chi phí",
      status,
      amount: Math.round(amount),
    };
    if (recognized) recognizedCostItems.push(item);
    else if (amount > 0) excludedCostItems.push(item);
  });

  const sumType = (type) => recognizedCostItems
    .filter((item) => item.type === type)
    .reduce((sum, item) => sum + item.amount, 0);
  const companyEquipmentEstimate = companyEquipmentItems.reduce((sum, item) => sum + item.amount, 0);
  const externalEquipment = sumType("equipment");
  const travelCost = sumType("leader");
  const paymentFees = sumType("payments");
  const otherRecognized = recognizedCostItems
    .filter((item) => !["equipment", "leader", "payments"].includes(item.type))
    .reduce((sum, item) => sum + item.amount, 0);
  const recognizedCostRecords = recognizedCostItems.reduce((sum, item) => sum + item.amount, 0);
  const nonLaborTotal = companyEquipmentEstimate + recognizedCostRecords;

  return {
    companyEquipmentEstimate,
    externalEquipment,
    travelCost,
    paymentFees,
    otherRecognized,
    recognizedCostRecords,
    nonLaborTotal,
    items: [...companyEquipmentItems, ...recognizedCostItems],
    excludedItems: excludedCostItems,
    excludedPendingTotal: excludedCostItems.reduce((sum, item) => sum + item.amount, 0),
  };
}

/**
 * Tính chi phí đến từng dòng công để vừa khớp kỳ lương đã chốt, vừa phân bổ
 * được về đúng WBS. Kỳ lương chỉ được dùng khi khoảng đang xem phủ trọn kỳ;
 * nếu lọc một phần tháng thì dùng profile theo ngày để không lấy cả lương tháng
 * chia cho vài ngày.
 */
function buildLaborCostModel({
  attendanceRows = [],
  taskRows = [],
  staffRows = [],
  profileRows = [],
  payrollRows = [],
  salarySettings = {},
  leaderCode = "",
  leaderRate = 0,
  defaultRate = 0,
  fromDate = "",
  toDate = "",
} = {}) {
  const taskById = new Map(taskRows.map((task) => [String(task.id), task]));
  const staffByCode = new Map(staffRows.map((staff) => [normalizedCode(staff.employee_code), staff]));
  const bonusDay = num(salarySettings.attendance_bonus_day);
  const bonusThreshold = num(salarySettings.attendance_bonus_min_hours);
  const normalHoursByEmployee = new Map();
  attendanceRows.forEach((entry) => {
    const type = String(entry.attendance_type || "").toUpperCase();
    if (type.endsWith(".OT")) return;
    const code = normalizedCode(entry.employee_code);
    normalHoursByEmployee.set(code, (normalHoursByEmployee.get(code) || 0) + num(entry.work_hours));
  });

  const missingProfileDates = new Set();
  const missingStaffCodes = new Set();
  const lines = attendanceRows.map((entry) => {
    const code = normalizedCode(entry.employee_code);
    const workDate = dateOnly(entry.work_date);
    const taskId = String(entry.work_task_id || "");
    const task = taskById.get(taskId);
    const staff = staffByCode.get(code);
    const hours = num(entry.work_hours);
    const quantity = num(entry.quantity);
    const attendanceType = String(entry.attendance_type || "").toUpperCase();
    const isOt = attendanceType.endsWith(".OT");
    const leader = Boolean(leaderCode) && code === leaderCode;
    let fallbackCost = 0;
    let fallbackSource = "project_rate_fallback";

    if (leader) {
      fallbackCost = hours / HOURS_PER_MANDAY * (leaderRate || defaultRate);
      fallbackSource = leaderRate ? "leader_estimate" : "project_rate_fallback";
    } else {
      const profile = salaryProfileForDate(profileRows, workDate);
      if (!staff) missingStaffCodes.add(code || "(trống)");
      if (!profile) missingProfileDates.add(workDate);
      const rate = num(profile?.project_salary_day) || defaultRate;
      const baseRate = num(staff?.base_salary_day);
      const target = num(task?.target_rate);
      const productivityPaid = attendanceType.startsWith("NS") && quantity > 0 && target > 0;
      let projectCost = productivityPaid ? quantity / target * rate : hours / HOURS_PER_MANDAY * rate;
      if (isOt) {
        projectCost *= isSunday(workDate)
          ? num(profile?.ot_rate_sunday) || 2
          : num(profile?.ot_rate_weekday) || 1.5;
      }
      const baseCost = hours / HOURS_PER_MANDAY * baseRate;
      const bonusEligible = !isOt
        && bonusDay > 0
        && bonusThreshold > 0
        && num(normalHoursByEmployee.get(code)) > bonusThreshold;
      const bonusCost = bonusEligible ? hours / HOURS_PER_MANDAY * bonusDay : 0;
      fallbackCost = baseCost + projectCost + bonusCost;
      fallbackSource = profile ? "salary_profile" : "project_rate_fallback";
    }

    const matchingPayroll = leader ? null : payrollRows.find((payroll) => {
      if (!["admin_approved", "calculated"].includes(String(payroll.status || ""))) return false;
      if (normalizedCode(payroll.employee_code) !== code) return false;
      const periodFrom = dateOnly(payroll.from_date);
      const periodTo = dateOnly(payroll.to_date);
      const rangeCoversPeriod = (!fromDate || fromDate <= periodFrom) && (!toDate || toDate >= periodTo);
      return rangeCoversPeriod && workDate >= periodFrom && workDate <= periodTo;
    });

    return {
      attendanceId: entry.id,
      employeeCode: code,
      taskId,
      groupKey: laborCostGroupKey(taskId, entry.work_name),
      workDate,
      hours,
      producing: quantity > 0,
      fallbackCost,
      cost: fallbackCost,
      source: fallbackSource,
      payroll: matchingPayroll,
      leader,
    };
  });

  const payrollGroups = new Map();
  lines.forEach((line, index) => {
    if (!line.payroll) return;
    const key = `${line.payroll.period_id}:${line.employeeCode}`;
    const group = payrollGroups.get(key) || { indexes: [], payroll: line.payroll };
    group.indexes.push(index);
    payrollGroups.set(key, group);
  });
  payrollGroups.forEach(({ indexes, payroll }) => {
    const fallbackTotal = indexes.reduce((sum, index) => sum + lines[index].fallbackCost, 0);
    const hoursTotal = indexes.reduce((sum, index) => sum + lines[index].hours, 0);
    const actualTotal = num(payroll.total_salary);
    indexes.forEach((index) => {
      const line = lines[index];
      const share = fallbackTotal > 0
        ? line.fallbackCost / fallbackTotal
        : (hoursTotal > 0 ? line.hours / hoursTotal : 1 / indexes.length);
      line.cost = actualTotal * share;
      line.source = payroll.status === "admin_approved" ? "approved_payroll" : "calculated_payroll";
    });
  });

  const byTask = new Map();
  lines.forEach((line) => {
    const key = line.groupKey;
    const bucket = byTask.get(key) || { cost: 0, sources: new Set() };
    bucket.cost += line.cost;
    bucket.sources.add(line.source);
    byTask.set(key, bucket);
  });
  const sources = new Set(lines.map((line) => line.source));
  const totalHours = lines.reduce((sum, line) => sum + line.hours, 0);
  const payrollCoveredHours = lines
    .filter((line) => line.source.endsWith("_payroll"))
    .reduce((sum, line) => sum + line.hours, 0);
  const profileCoveredHours = lines
    .filter((line) => !line.leader && line.source !== "project_rate_fallback")
    .reduce((sum, line) => sum + line.hours, 0);
  const leaderCost = lines.filter((line) => line.leader).reduce((sum, line) => sum + line.cost, 0);
  const totalCost = lines.reduce((sum, line) => sum + line.cost, 0);

  return {
    lines,
    byTask,
    totalCost,
    leaderCost,
    staffCost: Math.max(totalCost - leaderCost, 0),
    leaderManDays: lines.filter((line) => line.leader).reduce((sum, line) => sum + line.hours / HOURS_PER_MANDAY, 0),
    sources: [...sources],
    source: sources.size === 1 ? [...sources][0] : (sources.size ? "mixed" : "none"),
    payrollCoverage: totalHours ? round(payrollCoveredHours / totalHours * 100, 1) : 0,
    profileCoverage: totalHours ? round(profileCoveredHours / totalHours * 100, 1) : 0,
    missingProfileDates: [...missingProfileDates].filter(Boolean).sort(),
    missingStaffCodes: [...missingStaffCodes].filter(Boolean).sort(),
  };
}

/**
 * Năng suất, giá thành và cân đối dây chuyền — tính từ chấm công.
 *
 * Một dòng chấm công được coi là CÔNG SẢN XUẤT khi nó có khai khối lượng
 * (quantity > 0). Mọi dòng còn lại là CÔNG NHẬT: vẫn tốn tiền, vẫn cần thiết,
 * nhưng không tạo ra đơn vị sản phẩm đo được nên không được nằm ở mẫu số của
 * chỉ số năng suất.
 */
async function getDeliveryMetrics(pool, projectId, { fromDate = "", toDate = "" } = {}) {
  // Snapshot truyền vào một pg.Client để toàn bộ nguồn dùng chung transaction
  // REPEATABLE READ. pg.Client không hỗ trợ nhiều query đồng thời như pg.Pool,
  // nên xếp hàng các query khi thấy client có hàm release.
  if (typeof pool?.release === "function") {
    const transactionClient = pool;
    let queryTail = Promise.resolve();
    pool = {
      query(...args) {
        const result = queryTail.then(() => transactionClient.query(...args));
        queryTail = result;
        return result;
      },
    };
  }
  const params = [projectId];
  const range = [];
  if (fromDate) { params.push(fromDate); range.push(`AND a.work_date >= $${params.length}`); }
  if (toDate) { params.push(toDate); range.push(`AND a.work_date <= $${params.length}`); }
  const rangeSql = range.join(" ");

  const [
    projectResult,
    laborResult,
    dailyResult,
    taskResult,
    costResult,
    externalEquipmentResult,
    holidayResult,
    estimateResult,
    attendanceResult,
    staffResult,
    profileResult,
    payrollResult,
    salarySettingsResult,
    contractResult,
  ] = await Promise.all([
    pool.query(
      "SELECT id, name, project_code, daily_rate, delivery_output_unit, leader, start_date, end_date FROM projects WHERE id = $1",
      [projectId],
    ),
    // Gom ngày công theo nhóm việc. Nhóm = đầu việc được gắn, hoặc nội dung
    // chấm công thô khi dòng đó chưa gắn đầu việc nào.
    pool.query(
      `SELECT COALESCE(t.id::text, '') AS task_id,
              COALESCE(NULLIF(t.work_content, ''), NULLIF(t.work_type, ''), NULLIF(a.work_name, ''), '(không ghi)') AS group_name,
              COALESCE(t.task_kind, '') AS task_kind,
              COALESCE(t.weight, 0)::numeric AS weight,
              COALESCE(t.volume_unit, '') AS volume_unit,
              COALESCE(t.delivery_output_factor, 0)::numeric AS delivery_output_factor,
              COALESCE(t.target_productivity, t.productivity_hours, 0)::numeric AS target_rate,
              (a.work_task_id IS NOT NULL) AS linked,
              COALESCE(SUM(a.work_hours), 0)::numeric AS hours,
              COALESCE(SUM(a.work_hours) FILTER (WHERE COALESCE(a.quantity, 0) > 0), 0)::numeric AS producing_hours,
              COALESCE(SUM(a.quantity), 0)::numeric AS quantity,
              COUNT(*)::int AS rows
         FROM attendance_entries a
         LEFT JOIN project_tasks t ON t.id = a.work_task_id
        WHERE a.project_id = $1
          AND COALESCE(a.source, 'attendance') <> '${NON_PRODUCTION_SOURCE}'
          AND a.is_valid IS NOT FALSE
          ${rangeSql}
        GROUP BY 1, 2, 3, 4, 5, 6, 7, 8`,
      params,
    ),
    pool.query(
      `SELECT a.work_date,
              COALESCE(SUM(a.work_hours), 0)::numeric AS hours,
              COALESCE(SUM(a.work_hours) FILTER (WHERE COALESCE(a.quantity, 0) > 0), 0)::numeric AS producing_hours,
              COALESCE(SUM(a.quantity), 0)::numeric AS quantity,
              COALESCE(SUM(a.quantity * COALESCE(t.delivery_output_factor, 0)), 0)::numeric AS delivery_quantity,
              COALESCE(SUM(
                CASE
                  WHEN COALESCE(a.quantity, 0) > 0
                   AND COALESCE(t.target_productivity, t.productivity_hours, 0) > 0
                  THEN a.quantity / COALESCE(t.target_productivity, t.productivity_hours, 0)
                  ELSE 0
                END
              ), 0)::numeric AS earned_man_days
         FROM attendance_entries a
         LEFT JOIN project_tasks t ON t.id = a.work_task_id
        WHERE a.project_id = $1
          AND COALESCE(a.source, 'attendance') <> '${NON_PRODUCTION_SOURCE}'
          AND a.is_valid IS NOT FALSE
          ${rangeSql}
        GROUP BY a.work_date
        ORDER BY a.work_date`,
      params,
    ),
    pool.query(
      `SELECT id, work_type, work_content, task_kind, weight, volume_unit,
              COALESCE(baseline_volume, work_volume, 0)::numeric AS baseline_volume,
              COALESCE(target_productivity, productivity_hours, 0)::numeric AS target_rate,
              COALESCE(delivery_output_factor, 0)::numeric AS delivery_output_factor
         FROM project_tasks
        WHERE project_id = $1 AND COALESCE(task_kind, 'normal') = 'normal'
        ORDER BY weight DESC`,
      [projectId],
    ),
    pool.query(
      `SELECT id, cost_type, status, amount, title, description, payload
         FROM project_cost_records
        WHERE project_id = $1
        ORDER BY updated_at, id`,
      [projectId],
    ),
    pool.query(
      `SELECT equipment.*, project.start_date AS project_start_date,
              project.end_date AS project_end_date
         FROM project_external_equipment equipment
         JOIN projects project ON project.id = equipment.project_id
        WHERE equipment.project_id = $1`,
      [projectId],
    ),
    pool.query("SELECT day FROM non_working_days"),
    // Dự toán đã chứa sẵn kế hoạch bố trí người theo khâu (số người × số ngày).
    // Đây là mốc chuẩn tốt nhất hiện có để đối chiếu ngày công thực tế.
    // Lấy cả dòng mục (level='section') để biết dòng con thuộc nhóm chi phí nào.
    pool.query(
      `WITH active_version AS (
         SELECT id
           FROM project_estimate_versions
          WHERE project_id = $1 AND is_active = TRUE
          ORDER BY sort_order, created_at
          LIMIT 1
       ),
       versioned_rows AS (
         SELECT EXISTS (
           SELECT 1
             FROM project_estimate_rows
            WHERE project_id = $1 AND COALESCE(version_id, '') <> ''
         ) AS present
       )
       SELECT r.id, r.item_code, r.content, r.unit, r.quantity, r.unit_price,
              r.duration_days, r.amount, r.payload
         FROM project_estimate_rows r
         CROSS JOIN versioned_rows v
        WHERE r.project_id = $1
          AND (
            (v.present AND r.version_id = (SELECT id FROM active_version))
            OR
            (NOT v.present AND COALESCE(r.version_id, '') = '')
          )
        ORDER BY r.sort_order, r.id`,
      [projectId],
    ),
    pool.query(
      `SELECT a.id, a.employee_code, a.full_name, a.work_date, a.work_hours,
              a.attendance_type, a.work_task_id, a.work_name, a.quantity
         FROM attendance_entries a
        WHERE a.project_id = $1
          AND COALESCE(a.source, 'attendance') <> '${NON_PRODUCTION_SOURCE}'
          AND a.is_valid IS NOT FALSE
          ${rangeSql}`,
      params,
    ),
    pool.query(
      `SELECT employee_code, full_name, role, base_salary_day
         FROM project_staff
        WHERE project_id = $1`,
      [projectId],
    ),
    pool.query(
      `SELECT id, name, project_salary_day, ot_rate_weekday, ot_rate_sunday,
              start_date, end_date
         FROM project_salary_profiles
        WHERE project_id = $1
        ORDER BY start_date DESC, created_at DESC`,
      [projectId],
    ),
    pool.query(
      `SELECT sp.id AS period_id, sp.from_date, sp.to_date, sp.status, sp.updated_at,
              ser.employee_code, ser.total_salary
         FROM salary_periods sp
         JOIN salary_employee_results ser ON ser.salary_period_id = sp.id
        WHERE sp.project_id = $1
          AND sp.status IN ('admin_approved', 'calculated')
          AND ($2::date IS NULL OR sp.to_date >= $2::date)
          AND ($3::date IS NULL OR sp.from_date <= $3::date)
        ORDER BY CASE sp.status WHEN 'admin_approved' THEN 0 ELSE 1 END,
                 sp.updated_at DESC`,
      [projectId, fromDate || null, toDate || null],
    ),
    pool.query(
      `SELECT attendance_bonus_day, attendance_bonus_min_hours
         FROM project_salary_settings
        WHERE project_id = $1`,
      [projectId],
    ),
    pool.query(
      "SELECT COUNT(*)::int AS count FROM project_contracts WHERE project_id = $1",
      [projectId],
    ),
  ]);

  const project = projectResult.rows[0];
  if (!project) return null;

  const dailyRate = num(project.daily_rate);
  const labor = laborResult.rows;

  const totalHours = labor.reduce((sum, row) => sum + num(row.hours), 0);
  const producingHours = labor.reduce((sum, row) => sum + num(row.producing_hours), 0);
  const supportHours = Math.max(totalHours - producingHours, 0);
  const rawTotalQuantity = labor.reduce((sum, row) => sum + num(row.quantity), 0);
  const deliveryQuantity = calculateDeliveryOutput(labor);
  const plannedDeliveryQuantity = calculateDeliveryOutput(taskResult.rows, "baseline_volume");
  const deliveryOutputUnit = String(project.delivery_output_unit || "").trim();
  const deliveryConfigured = Boolean(deliveryOutputUnit)
    && taskResult.rows.some((row) => num(row.delivery_output_factor) > 0);

  const totalManDays = totalHours / HOURS_PER_MANDAY;
  const producingManDays = producingHours / HOURS_PER_MANDAY;
  const supportManDays = supportHours / HOURS_PER_MANDAY;

  // Leader hưởng đơn giá riêng, không phải đơn giá cộng tác viên.
  //
  // Đơn giá Leader lấy từ chính dòng "Leader" trong dự toán (loại trừ các dòng
  // lưu trú / công tác phí / di chuyển cũng có chữ "leader"); không có thì dùng
  // đơn giá dự án. Áp một mức cho tất cả sẽ thổi giá thành lên — và lệch với
  // bảng lương, vốn đã tách riêng hai nhóm này.
  const leaderRateRow = estimateResult.rows.find((row) =>
    row.payload?.level === "item"
    && /leader/i.test(String(row.content || ""))
    && !/lưu trú|công tác|di chuyển/i.test(String(row.content || ""))
    && num(row.payload?.unitPrice) > 0);
  const leaderRate = num(leaderRateRow?.payload?.unitPrice) || dailyRate;
  const laborCostModel = buildLaborCostModel({
    attendanceRows: attendanceResult.rows,
    taskRows: taskResult.rows,
    staffRows: staffResult.rows,
    profileRows: profileResult.rows,
    payrollRows: payrollResult.rows,
    salarySettings: salarySettingsResult.rows[0] || {},
    leaderCode: leaderEmployeeCode(project.leader),
    leaderRate,
    defaultRate: dailyRate,
    fromDate,
    toDate,
  });
  const leaderManDays = laborCostModel.leaderManDays;
  const staffManDays = Math.max(totalManDays - leaderManDays, 0);

  const staffLaborCost = laborCostModel.staffCost;
  const leaderLaborCost = laborCostModel.leaderCost;
  const laborCost = laborCostModel.totalCost;
  const producingLaborCost = laborCostModel.lines
    .filter((line) => line.producing)
    .reduce((sum, line) => sum + line.cost, 0);
  const holidaySet = new Set(holidayResult.rows.map((row) => dateOnly(row.day)));
  const externalAccrualRows = externalEquipmentResult.rows.map((row) => {
    const accrual = calculateExternalEquipmentAccrual(row, {
      fromDate,
      toDate,
      holidaySet,
    });
    return {
      id: `external-equipment:${row.id}`,
      cost_type: "equipment",
      status: "accrued",
      amount: accrual.amount,
      title: row.name || row.temporary_code || "Máy thuê ngoài",
      description: `${accrual.billableDays} ngày tính phí`,
      payload: {
        source: "external_equipment",
        externalEquipmentId: row.id,
        billingStartDate: accrual.billingStartDate,
        billingEffectiveStartDate: accrual.effectiveStartDate,
        billingEndDate: accrual.effectiveEndDate,
        billableDays: accrual.billableDays,
        dailyCost: accrual.dailyCost,
        quantity: accrual.quantity,
        accrualMode: "read_only_as_of",
      },
    };
  });
  const nonExternalCostRows = costResult.rows.filter((row) => (
    String(row.payload?.source || "") !== "external_equipment"
  ));
  const fullCostModel = buildFullCostModel(
    estimateResult.rows,
    [...nonExternalCostRows, ...externalAccrualRows],
  );
  const otherCost = fullCostModel.nonLaborTotal;

  // Định mức tham chiếu: trung bình định mức các đầu việc tính điểm, có trọng số.
  const scoredTasks = taskResult.rows.filter((row) => num(row.target_rate) > 0);
  const targetWeightTotal = scoredTasks.reduce((sum, row) => sum + Math.max(num(row.weight), 0.0001), 0);
  const targetRate = scoredTasks.length
    ? scoredTasks.reduce((sum, row) => sum + num(row.target_rate) * Math.max(num(row.weight), 0.0001), 0) / targetWeightTotal
    : 0;

  const actualRate = producingManDays > 0 && deliveryConfigured ? deliveryQuantity / producingManDays : 0;
  const naiveRate = totalManDays > 0 && deliveryConfigured ? deliveryQuantity / totalManDays : 0;

  // Hiệu suất so định mức, tính an toàn về đơn vị.
  //
  // So thẳng "trang/công thực tế" với một định mức bình quân là so lệch đơn vị:
  // định mức Scan A4 là 4.000 trang/công còn Scan A3 chỉ 600, nên bình quân
  // theo trọng số không có nghĩa vật lý. Cách đúng là quy về NGÀY CÔNG: mỗi
  // khối lượng đã làm "đáng giá" bao nhiêu công theo định mức của chính nó,
  // rồi so với số công thực tế đã bỏ ra.
  const earnedByTask = new Map();
  laborResult.rows.forEach((row) => {
    const taskId = row.task_id;
    const rate = num(row.target_rate);
    const quantity = num(row.quantity);
    if (!taskId || rate <= 0 || quantity <= 0) return;
    earnedByTask.set(taskId, (earnedByTask.get(taskId) || 0) + quantity / rate);
  });
  const earnedManDays = [...earnedByTask.values()].reduce((sum, value) => sum + value, 0);
  const efficiency = producingManDays > 0 && earnedManDays > 0
    ? earnedManDays / producingManDays * 100
    : null;

  const daily = dailyResult.rows.map((row) => {
    const dayProducing = num(row.producing_hours) / HOURS_PER_MANDAY;
    const dayTotal = num(row.hours) / HOURS_PER_MANDAY;
    const dayDeliveryQuantity = num(row.delivery_quantity);
    const dayEarned = num(row.earned_man_days);
    return {
      workDate: dateOnly(row.work_date),
      manDays: round(dayTotal),
      producingManDays: round(dayProducing),
      supportManDays: round(dayTotal - dayProducing),
      rawQuantity: num(row.quantity),
      quantity: deliveryConfigured ? round(dayDeliveryQuantity) : num(row.quantity),
      deliveryQuantity: deliveryConfigured ? round(dayDeliveryQuantity) : null,
      ratePerManDay: dayProducing > 0 && deliveryConfigured
        ? Math.round(dayDeliveryQuantity / dayProducing)
        : null,
      targetAttainment: dayProducing > 0 && dayEarned > 0
        ? round(dayEarned / dayProducing * 100, 1)
        : null,
      supportShare: dayTotal > 0 ? round((dayTotal - dayProducing) / dayTotal * 100, 1) : null,
    };
  });

  // Cân đối dây chuyền: mỗi nhóm việc so với tổng công sản xuất.
  const breakdown = labor
    .map((row) => {
      const groupManDays = num(row.hours) / HOURS_PER_MANDAY;
      const groupProducing = num(row.producing_hours) / HOURS_PER_MANDAY;
      const directCost = laborCostModel.byTask.get(laborCostGroupKey(row.task_id, row.group_name))
        || { cost: 0, sources: new Set() };
      const groupQuantity = num(row.quantity);
      const target = num(row.target_rate);
      const outputFactor = num(row.delivery_output_factor);
      return {
        taskId: row.task_id || "",
        name: row.group_name,
        taskKind: row.task_kind || (row.linked ? "normal" : ""),
        linked: row.linked === true,
        weight: round(num(row.weight)),
        manDays: round(groupManDays),
        producingManDays: round(groupProducing),
        quantity: groupQuantity,
        unit: row.volume_unit || "",
        deliveryOutputFactor: outputFactor,
        deliveryQuantity: outputFactor > 0 ? round(groupQuantity * outputFactor) : 0,
        rows: row.rows,
        ratePerManDay: groupProducing > 0 ? Math.round(groupQuantity / groupProducing) : null,
        targetRate: round(target),
        efficiency: groupProducing > 0 && target > 0 && groupQuantity > 0
          ? round((groupQuantity / target) / groupProducing * 100, 1)
          : null,
        laborCost: Math.round(directCost.cost),
        laborCostSource: directCost.sources.size === 1 ? [...directCost.sources][0] : (directCost.sources.size ? "mixed" : "none"),
        costPerUnit: groupQuantity > 0 ? round(directCost.cost / groupQuantity, 1) : null,
        shareOfLabor: totalManDays > 0 ? round(groupManDays / totalManDays * 100, 1) : 0,
        ratioToProduction: producingManDays > 0 ? round(groupManDays / producingManDays) : null,
        countsToProgress: num(row.weight) > 0,
      };
    })
    .sort((a, b) => b.manDays - a.manDays);

  const unlinkedManDays = breakdown
    .filter((row) => !row.linked)
    .reduce((sum, row) => sum + row.manDays, 0);
  const supportGroups = breakdown.filter((row) => row.producingManDays <= 0);
  const supportRatio = producingManDays > 0 ? supportManDays / producingManDays : null;
  const contractConfigured = num(contractResult.rows[0]?.count) > 0;
  const dataIssues = [];
  if (!attendanceResult.rows.length) {
    dataIssues.push({ code: "NO_ATTENDANCE", severity: "info", message: "Chưa phát sinh chấm công hợp lệ." });
  }
  if (!deliveryConfigured) {
    dataIssues.push({
      code: "DELIVERY_OUTPUT_NOT_CONFIGURED",
      severity: "warning",
      message: "Chưa cấu hình đơn vị đầu ra hoặc hệ số quy đổi WBS.",
    });
  }
  if (unlinkedManDays > 0) {
    dataIssues.push({
      code: "UNLINKED_ATTENDANCE",
      severity: "warning",
      message: `${round(unlinkedManDays)} công chưa gắn đầu việc.`,
    });
  }
  if (laborCostModel.missingProfileDates.length) {
    dataIssues.push({
      code: "MISSING_SALARY_PROFILE",
      severity: "warning",
      message: `Thiếu profile lương cho ngày: ${laborCostModel.missingProfileDates.slice(0, 5).join(", ")}.`,
    });
  }
  if (laborCostModel.missingStaffCodes.length) {
    dataIssues.push({
      code: "MISSING_PROJECT_STAFF",
      severity: "warning",
      message: `Chấm công có mã chưa thuộc danh sách nhân sự: ${laborCostModel.missingStaffCodes.slice(0, 5).join(", ")}.`,
    });
  }
  if (laborCostModel.sources.includes("project_rate_fallback")) {
    dataIssues.push({
      code: "LABOR_RATE_FALLBACK",
      severity: "warning",
      message: "Một phần chi phí công đang dùng đơn giá chung của dự án.",
    });
  }
  if (!contractConfigured) {
    dataIssues.push({
      code: "CONTRACT_NOT_CONFIGURED",
      severity: "info",
      message: "Chưa có hợp đồng nên chưa tính đơn giá bán và biên lợi nhuận.",
    });
  }
  if (fullCostModel.excludedPendingTotal > 0) {
    dataIssues.push({
      code: "PENDING_NON_LABOR_COST_EXCLUDED",
      severity: "info",
      message: `${Math.round(fullCostModel.excludedPendingTotal).toLocaleString("vi-VN")}đ chi phí ngoài lương đang chờ duyệt, chưa cộng vào giá thành.`,
    });
  }
  const dataStatus = dataIssues.some((issue) => issue.severity === "error")
    ? "error"
    : (dataIssues.some((issue) => issue.severity === "warning") ? "partial" : "ok");

  return {
    projectId,
    projectCode: project.project_code || "",
    fromDate,
    toDate,
    dailyRate,
    deliveryOutput: {
      configured: deliveryConfigured,
      unit: deliveryOutputUnit,
      actualQuantity: deliveryConfigured ? round(deliveryQuantity) : null,
      plannedQuantity: deliveryConfigured ? round(plannedDeliveryQuantity) : null,
      completionPercent: deliveryConfigured && plannedDeliveryQuantity > 0
        ? round(deliveryQuantity / plannedDeliveryQuantity * 100, 1)
        : null,
      rules: taskResult.rows
        .filter((row) => num(row.delivery_output_factor) > 0)
        .map((row) => ({
          taskId: row.id,
          name: row.work_type || row.work_content || "",
          sourceUnit: row.volume_unit || "",
          factor: num(row.delivery_output_factor),
        })),
    },
    laborCost: {
      total: Math.round(laborCost),
      staffCost: Math.round(staffLaborCost),
      leaderCost: Math.round(leaderLaborCost),
      source: laborCostModel.source,
      sources: laborCostModel.sources,
      payrollCoveragePercent: laborCostModel.payrollCoverage,
      profileCoveragePercent: laborCostModel.profileCoverage,
      currency: "VND",
    },
    dataQuality: {
      status: dataStatus,
      issues: dataIssues,
      attendanceRows: attendanceResult.rows.length,
      outputConfigured: deliveryConfigured,
      contractConfigured,
    },
    commercial: {
      contractConfigured,
      sellingUnitPrice: null,
      grossMargin: null,
      message: contractConfigured
        ? "Chưa ánh xạ đơn giá bán vào chỉ số giao hàng."
        : "Chưa có hợp đồng.",
    },
    labor: {
      totalManDays: round(totalManDays),
      producingManDays: round(producingManDays),
      supportManDays: round(supportManDays),
      supportShare: totalManDays > 0 ? round(supportManDays / totalManDays * 100, 1) : 0,
      unlinkedManDays: round(unlinkedManDays),
      unlinkedShare: totalManDays > 0 ? round(unlinkedManDays / totalManDays * 100, 1) : 0,
      supportRatio: supportRatio === null ? null : round(supportRatio),
    },
    productivity: {
      totalQuantity: deliveryConfigured ? round(deliveryQuantity) : round(rawTotalQuantity),
      rawTotalQuantity: round(rawTotalQuantity),
      unit: deliveryConfigured ? deliveryOutputUnit : "",
      ratePerManDay: producingManDays > 0 && deliveryConfigured ? Math.round(actualRate) : null,
      naiveRatePerManDay: totalManDays > 0 && deliveryConfigured ? Math.round(naiveRate) : null,
      targetRate: Math.round(targetRate),
      // Hiệu suất theo ngày công — chỉ số chính, an toàn về đơn vị.
      earnedManDays: round(earnedManDays),
      efficiency: efficiency === null ? null : round(efficiency, 1),
      // Giữ lại phép so trực tiếp với định mức bình quân để tham khảo; chỉ có
      // nghĩa khi dự án chỉ có một loại khối lượng.
      targetAttainment: efficiency === null ? null : round(efficiency, 1),
      // Sai số nếu ai đó lấy tổng ngày công làm mẫu số — chính là lỗi mà bảng
      // điều khiển cũ khiến người đọc dễ mắc.
      naiveUnderstatement: naiveRate > 0 && actualRate > 0 ? round(actualRate / naiveRate) : null,
      daysAtOrAboveTarget: daily.filter((row) => row.targetAttainment !== null && row.targetAttainment >= 100).length,
      daysMeasured: daily.filter((row) => row.targetAttainment !== null).length,
    },
    unitCost: {
      laborCost: Math.round(laborCost),
      producingLaborCost: Math.round(producingLaborCost),
      supportLaborCost: Math.round(laborCost - producingLaborCost),
      otherCost: Math.round(otherCost),
      // Bóc rõ giá thành gồm những gì, để người đọc không phải đoán.
      breakdown: {
        staffManDays: round(staffManDays),
        staffRate: dailyRate,
        staffCost: Math.round(staffLaborCost),
        leaderManDays: round(leaderManDays),
        leaderRate,
        leaderCost: Math.round(leaderLaborCost),
        companyEquipmentEstimate: Math.round(fullCostModel.companyEquipmentEstimate),
        externalEquipment: Math.round(fullCostModel.externalEquipment),
        travelCost: Math.round(fullCostModel.travelCost),
        paymentFees: Math.round(fullCostModel.paymentFees),
        otherRecognized: Math.round(fullCostModel.otherRecognized),
        recognizedCostRecords: Math.round(fullCostModel.recognizedCostRecords),
        otherCostItems: fullCostModel.items,
        excludedPendingCost: Math.round(fullCostModel.excludedPendingTotal),
        includes: [
          "Tiền công cộng tác viên",
          "Tiền công Leader",
          "Máy công ty theo dự toán",
          "Máy thuê/mua theo chi phí ghi nhận",
          "Công tác phí đã duyệt",
          "Thanh toán phí đã duyệt",
        ],
        excludes: ["Chi phí chờ duyệt thông thường", "Chi phí bị từ chối hoặc hủy"],
      },
      unit: deliveryOutputUnit,
      costSource: laborCostModel.source,
      costPerUnit: deliveryConfigured && deliveryQuantity > 0 ? round(laborCost / deliveryQuantity, 1) : null,
      producingCostPerUnit: deliveryConfigured && deliveryQuantity > 0 ? round(producingLaborCost / deliveryQuantity, 1) : null,
      fullCostPerUnit: deliveryConfigured && deliveryQuantity > 0 ? round((laborCost + otherCost) / deliveryQuantity, 1) : null,
      // Bao nhiêu lần chênh nếu chỉ tính công sản xuất — con số dễ bị dùng nhầm
      // khi đàm phán đơn giá.
      understatementFactor: producingLaborCost > 0 ? round(laborCost / producingLaborCost) : null,
      currency: "VND",
    },
    fullCost: {
      total: Math.round(laborCost + otherCost),
      laborCost: Math.round(laborCost),
      nonLaborCost: Math.round(otherCost),
      costPerUnit: deliveryConfigured && deliveryQuantity > 0
        ? round((laborCost + otherCost) / deliveryQuantity, 1)
        : null,
      unit: deliveryOutputUnit,
      currency: "VND",
      components: {
        companyEquipmentEstimate: Math.round(fullCostModel.companyEquipmentEstimate),
        externalEquipment: Math.round(fullCostModel.externalEquipment),
        travelCost: Math.round(fullCostModel.travelCost),
        paymentFees: Math.round(fullCostModel.paymentFees),
        otherRecognized: Math.round(fullCostModel.otherRecognized),
      },
      items: fullCostModel.items,
      excludedPendingCost: Math.round(fullCostModel.excludedPendingTotal),
    },
    pipeline: {
      ratioLabel: buildRatioLabel(breakdown, producingManDays),
      supportToProduction: supportRatio === null ? null : round(supportRatio),
      groups: breakdown,
      supportGroupCount: supportGroups.length,
    },
    stages: breakdown,
    daily,
    remainingEstimate: buildRemainingEstimate(taskResult.rows, dailyRate, targetRate),
    budgetVsActual: buildBudgetVsActual(
      estimateResult.rows.filter((row) => row.payload?.level === "item"),
      breakdown,
      dailyRate,
      new Map(estimateResult.rows
        .filter((row) => row.payload?.level === "section")
        .map((row) => [String(row.payload?.stt || ""), row.content || ""])),
    ),
  };
}

/** Bỏ dấu tiếng Việt và ký tự thừa để so khớp tên khâu giữa dự toán và chấm công. */
function normalizeName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const STOP_TOKENS = new Set(["tai", "lieu", "cua", "va", "cho", "theo", "cac", "vien"]);

// C\u00f9ng m\u1ed9t c\u00f4ng \u0111o\u1ea1n nh\u01b0ng d\u1ef1 to\u00e1n v\u00e0 ch\u1ea5m c\u00f4ng hay g\u1ecdi kh\u00e1c nhau.
const TOKEN_SYNONYMS = new Map([
  ["nho", "go"],    // nh\u1ed5 ghim = g\u1ee1 ghim
  ["thao", "go"],   // th\u00e1o ghim = g\u1ee1 ghim
  ["kep", "ghim"],
]);

function nameTokens(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u0111/gi, "d")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token && !STOP_TOKENS.has(token))
    .map((token) => TOKEN_SYNONYMS.get(token) || token);
}

/**
 * Mức khớp giữa tên dòng dự toán và tên nhóm chấm công: tỉ lệ từ khoá của dòng
 * dự toán được nhóm chấm công phủ.
 *
 * Khớp theo chuỗi con không đủ — dự toán ghi "Nhổ ghim" còn chấm công ghi
 * "Gỡ ghim + Giao nhận": cùng một việc nhưng khác từ, nên "nhoghim" không nằm
 * trong "goghimgiaonhan". Khớp theo từ thì "ghim" bắt được cả hai.
 */
function matchScore(plannedName, groupName) {
  const plannedTokens = nameTokens(plannedName);
  if (!plannedTokens.length) return 0;
  const groupTokens = new Set(nameTokens(groupName));
  const hits = plannedTokens.filter((token) => groupTokens.has(token)).length;
  return hits / plannedTokens.length;
}

const MATCH_THRESHOLD = 0.5;

/**
 * Ngày công thực tế so với ngày công dự toán, theo từng khâu.
 *
 * Trả lời câu hỏi mà không bảng nào trong hệ thống trả lời được: dự án đã tiêu
 * bao nhiêu phần trăm quỹ ngày công, và tiêu cho khâu nào. Một dự án tiêu 80%
 * quỹ công để làm 30% khối lượng là vấn đề nghiêm trọng hơn nhiều so với việc
 * chậm vài ngày, nhưng trước đây không có chỗ nào nhìn thấy.
 */
function buildBudgetVsActual(estimateRows = [], laborBreakdown = [], dailyRate = 0, sectionNames = new Map()) {
  const rows = estimateRows.map((row) => {
    const payload = row.payload || {};
    const stt = String(payload.stt || "");
    const sectionKey = stt.split(".")[0] || "";
    return {
      name: row.content || payload.content || "",
      normalized: normalizeName(row.content || payload.content),
      stt,
      sectionKey,
      sectionName: sectionNames.get(sectionKey) || "",
      people: num(payload.quantity),
      days: num(payload.days),
      plannedManDays: round(num(payload.quantity) * num(payload.days)),
      unitPrice: num(payload.unitPrice),
      plannedCost: Math.round(num(payload.amount)),
      isLabor: String(payload.unit || "").trim().toLowerCase() === "người",
    };
  }).filter((row) => row.isLabor);

  // Không phải mọi dòng tính theo "Người × ngày" đều là ngày công LÀM VIỆC.
  // Công tác phí, lưu trú, di chuyển cũng có đơn vị "Người" và cũng nhân theo
  // ngày, nhưng chúng là chi phí đi kèm — gộp vào quỹ ngày công sẽ thổi phồng
  // mẫu số và làm tỉ lệ đốt quỹ trông nhẹ hơn thực tế.
  const sections = new Map();
  rows.forEach((row) => {
    const bucket = sections.get(row.sectionKey) || { key: row.sectionKey, name: row.sectionName, plannedManDays: 0, rowCount: 0 };
    bucket.plannedManDays = round(bucket.plannedManDays + row.plannedManDays);
    bucket.rowCount += 1;
    sections.set(row.sectionKey, bucket);
  });
  const laborSection = [...sections.values()].find((section) => {
    const name = normalizeName(section.name);
    return name.includes("nhansu") || name.includes("nhancong");
  }) || null;
  const planned = laborSection ? rows.filter((row) => row.sectionKey === laborSection.key) : rows;

  const actualGroups = laborBreakdown.map((row) => ({ ...row, normalized: normalizeName(row.name) }));

  // Một nhóm chấm công có thể gộp nhiều dòng dự toán ("Gỡ ghim + Giao nhận"
  // ứng với cả "Nhổ ghim" lẫn "Giao nhận"), nên khớp theo cụm chứ không
  // một-đối-một — nếu không, một dòng sẽ trông như vượt 190% còn dòng kia 0%.
  //
  // Bước 1: duyệt theo nhóm chấm công (đã xếp giảm dần theo ngày công). Mỗi
  // nhóm chỉ nhận những dòng dự toán khớp NGANG mức cao nhất của chính nó —
  // nếu không, "Check scan" (chung từ "scan") sẽ bị hút nhầm vào nhóm "Scan A4"
  // dù khâu check chưa chạy ngày nào.
  const buckets = new Map(); // khoá cụm -> { plannedRows, groups }
  const takenPlanned = new Set();
  actualGroups.forEach((group) => {
    if (group.manDays <= 0) return;
    const scores = planned.map((row) => ({ row, score: matchScore(row.name, group.name) }));
    const topScore = scores.reduce((max, item) => Math.max(max, item.score), 0);
    if (topScore < MATCH_THRESHOLD) return;
    const winners = scores
      .filter((item) => item.score >= topScore - 1e-9 && !takenPlanned.has(item.row.name))
      .map((item) => item.row);
    if (!winners.length) return;
    winners.forEach((row) => takenPlanned.add(row.name));
    buckets.set(group.name, { plannedRows: winners, groups: [group] });
  });

  // Bước 2: nhóm chấm công nào chưa vào cụm nào thì gắn vào cụm mà nó khớp nhất
  // (ví dụ "Gỡ ghim giao nhận" ghi tách khỏi "Gỡ ghim + Giao nhận").
  const claimed = new Set([...buckets.values()].flatMap(({ groups }) => groups.map((group) => group.name)));
  actualGroups.forEach((group) => {
    if (claimed.has(group.name) || group.manDays <= 0) return;
    let bestKey = "";
    let bestScore = 0;
    buckets.forEach((bucket, key) => {
      bucket.plannedRows.forEach((row) => {
        const score = matchScore(row.name, group.name);
        if (score > bestScore) { bestScore = score; bestKey = key; }
      });
    });
    if (bestKey && bestScore >= MATCH_THRESHOLD) {
      buckets.get(bestKey).groups.push(group);
      claimed.add(group.name);
    }
  });

  const items = [...buckets.values()].map(({ plannedRows, groups }) => {
    const plannedManDays = round(plannedRows.reduce((sum, row) => sum + row.plannedManDays, 0));
    const plannedCost = plannedRows.reduce((sum, row) => sum + row.plannedCost, 0);
    const actualManDays = round(groups.reduce((sum, group) => sum + group.manDays, 0));
    const unitPrice = plannedRows[0]?.unitPrice || dailyRate;
    return {
      name: plannedRows.map((row) => row.name).join(" + "),
      actualGroup: groups.map((group) => group.name).join(" + "),
      plannedPeople: plannedRows.reduce((sum, row) => sum + row.people, 0),
      plannedManDays,
      plannedCost,
      actualManDays,
      actualCost: Math.round(actualManDays * unitPrice),
      consumedShare: plannedManDays > 0 ? round(actualManDays / plannedManDays * 100, 1) : null,
      overspent: plannedManDays > 0 && actualManDays > plannedManDays,
      started: actualManDays > 0,
    };
  }).sort((a, b) => b.actualManDays - a.actualManDays);

  const matchedPlannedNames = new Set([...buckets.values()].flatMap(({ plannedRows }) => plannedRows.map((row) => row.name)));
  const notStarted = planned
    .filter((row) => !matchedPlannedNames.has(row.name))
    .map((row) => ({ name: row.name, plannedManDays: row.plannedManDays, plannedCost: row.plannedCost }));

  const unmatchedActual = actualGroups
    .filter((group) => !claimed.has(group.name) && group.manDays > 0)
    .map((group) => ({ name: group.name, manDays: group.manDays }));

  const plannedManDays = planned.reduce((sum, row) => sum + row.plannedManDays, 0);
  const actualManDays = laborBreakdown.reduce((sum, row) => sum + row.manDays, 0);

  return {
    hasEstimate: planned.length > 0,
    laborSectionName: laborSection ? laborSection.name : "",
    plannedManDays: round(plannedManDays),
    actualManDays: round(actualManDays),
    remainingManDays: round(Math.max(plannedManDays - actualManDays, 0)),
    consumedShare: plannedManDays > 0 ? round(actualManDays / plannedManDays * 100, 1) : null,
    plannedLaborCost: planned.reduce((sum, row) => sum + row.plannedCost, 0),
    items,
    notStarted,
    notStartedManDays: round(notStarted.reduce((sum, row) => sum + row.plannedManDays, 0)),
    unmatchedActual,
    overspentCount: items.filter((row) => row.overspent).length,
    sections: [...sections.values()],
  };
}

function buildRatioLabel(breakdown, producingManDays) {
  if (!producingManDays) return "";
  const parts = breakdown
    .filter((row) => row.manDays > 0)
    .slice(0, 4)
    .map((row) => `${row.name} ${row.ratioToProduction ?? "–"}`);
  return parts.join(" : ");
}

/**
 * Chi phí nhân công còn lại theo định mức — để biết giá thành khi đủ khâu,
 * không chỉ giá thành của phần đã chạy.
 */
function buildRemainingEstimate(taskRows = [], dailyRate = 0, fallbackRate = 0) {
  const items = taskRows.map((row) => {
    const baseline = num(row.baseline_volume);
    const rate = num(row.target_rate) || fallbackRate;
    const manDays = rate > 0 ? baseline / rate : 0;
    const deliveryOutputFactor = num(row.delivery_output_factor);
    return {
      taskId: row.id,
      name: row.work_type || row.work_content || "",
      baselineVolume: baseline,
      deliveryOutputFactor,
      deliveryVolume: round(baseline * deliveryOutputFactor),
      targetRate: round(rate),
      manDaysNeeded: round(manDays),
      laborCost: Math.round(manDays * dailyRate),
    };
  });
  const totalManDays = items.reduce((sum, row) => sum + row.manDaysNeeded, 0);
  const totalVolume = items.reduce((sum, row) => sum + row.deliveryVolume, 0);
  return {
    items,
    totalManDaysNeeded: round(totalManDays),
    totalLaborCost: Math.round(totalManDays * dailyRate),
    projectedCostPerUnit: totalVolume > 0 ? round(totalManDays * dailyRate / totalVolume, 1) : null,
  };
}

module.exports = {
  buildLaborCostModel,
  buildFullCostModel,
  buildRemainingEstimate,
  calculateExternalEquipmentAccrual,
  calculateDeliveryOutput,
  computeMilestoneWeightedProgress,
  dateOnly,
  forecastByStage,
  getDeliveryMetrics,
  addWorkDays,
};
