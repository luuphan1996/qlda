function dateText(value) {
  return value ? String(value).slice(0, 10) : "";
}

function addDays(value, amount) {
  const date = new Date(`${dateText(value)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function nextWorkday(today, holidays = new Set()) {
  let value = today;
  do {
    value = addDays(value, 1);
    const day = new Date(`${value}T00:00:00Z`).getUTCDay();
    if (day !== 0 && !holidays.has(value)) return value;
  } while (true);
}

function shortOwner(value = "") {
  const clean = String(value).replace(/\s*\([^)]*\)\s*$/, "").trim();
  return clean.split(/\s+/).filter(Boolean).pop() || "Leader";
}

function formatNumber(value) {
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(value || 0));
}

function formatPercent(value) {
  return `${formatNumber(value)}%`;
}

function openItems(items, terminal) {
  return (Array.isArray(items) ? items : []).filter((item) => !terminal.includes(String(item.status || "").toLowerCase()));
}

function uniqueNames(items, limit = 3) {
  return [...new Set(items.map((item) => String(item.name || "").trim()).filter(Boolean))].slice(0, limit);
}

function actionKey(item) {
  return `${item.ownerName}|${item.sourceCode}|${item.action}`.toLocaleLowerCase("vi");
}

function earlierDueAt(items, defaultDueAt) {
  const dates = items
    .map((item) => dateText(item.endDate || item.dueDate || item.deadline))
    .filter(Boolean)
    .sort();
  if (!dates.length) return defaultDueAt;
  const businessDueAt = `${dates[0]}T10:00:00+07:00`;
  return businessDueAt < defaultDueAt ? businessDueAt : defaultDueAt;
}

function buildExecutiveActions(input = {}) {
  const project = input.project || {};
  const detail = input.detail || { rows: [] };
  const control = input.control || {};
  const legacyRecommendations = Array.isArray(input.recommendations) ? input.recommendations : [];
  const rows = Array.isArray(detail.rows) ? detail.rows : [];
  const today = input.today || detail.today;
  const defaultDueDate = nextWorkday(today, input.holidays || new Set());
  const defaultDueAt = `${defaultDueDate}T10:00:00+07:00`;
  const ownerName = shortOwner(project.leader);
  const ownerRole = "Leader dự án";
  const actions = [];
  const push = ({ priority, action, evidence, sourceCode, taskIds = [], dueAt = defaultDueAt }) => {
    actions.push({ priority, ownerName, ownerRole, action, dueAt, evidence, sourceCode, taskIds });
  };

  const planned = Number(control.baselineProgress ?? project.baselineProgress ?? 0);
  const actual = Number(control.actualProgress ?? detail.overallProgress ?? project.actualProgress ?? 0);
  const variance = Number((actual - planned).toFixed(2));
  const taskCount = rows.length;
  const confirmedProductionCount = rows.filter((row) => Number(row.cumulativeQuantity || 0) > 0).length;

  if (!taskCount) {
    push({
      priority: 1,
      action: "nhập đầy đủ danh mục công việc, khối lượng và thời hạn kế hoạch",
      evidence: "Dự án chưa có công việc kế hoạch để điều hành",
      sourceCode: "missing_plan",
    });
  } else if (!confirmedProductionCount) {
    push({
      priority: 1,
      action: "nhập và xác nhận sản lượng đã thực hiện; nếu chưa phát sinh phải ghi rõ nguyên nhân",
      evidence: `Đã có ${taskCount} công việc nhưng chưa có sản lượng xác nhận`,
      sourceCode: "missing_confirmed_production",
      taskIds: rows.map((row) => row.taskId).filter(Boolean),
    });
  }

  const groups = {
    overdue: legacyRecommendations.filter((item) => item.code === "overdue"),
    dueSoon: legacyRecommendations.filter((item) => item.code === "due_soon"),
    stale: legacyRecommendations.filter((item) => ["not_started", "no_update"].includes(item.code)),
    atRisk: legacyRecommendations.filter((item) => item.code === "at_risk"),
  };
  if (groups.overdue.length) {
    const names = uniqueNames(groups.overdue);
    push({
      priority: 1,
      action: `chốt phương án bù và nguồn lực cho ${names.join(", ")}`,
      evidence: `${groups.overdue.length} công việc đã quá hạn`,
      sourceCode: "overdue_tasks",
      taskIds: groups.overdue.map((item) => item.taskId).filter(Boolean),
      dueAt: earlierDueAt(groups.overdue, defaultDueAt),
    });
  } else if (groups.dueSoon.length) {
    const names = uniqueNames(groups.dueSoon);
    push({
      priority: 2,
      action: `xác nhận năng lực hoàn thành ${names.join(", ")} và báo ngay nếu cần bổ sung nguồn lực`,
      evidence: `${groups.dueSoon.length} công việc còn không quá 3 ngày làm việc`,
      sourceCode: "due_soon_tasks",
      taskIds: groups.dueSoon.map((item) => item.taskId).filter(Boolean),
      dueAt: earlierDueAt(groups.dueSoon, defaultDueAt),
    });
  }
  if (groups.stale.length) {
    const names = uniqueNames(groups.stale);
    push({
      priority: 2,
      action: `cập nhật sản lượng hoặc xác nhận tạm dừng đối với ${names.join(", ")}`,
      evidence: `${groups.stale.length} công việc chưa bắt đầu hoặc không cập nhật 7 ngày`,
      sourceCode: "stale_tasks",
      taskIds: groups.stale.map((item) => item.taskId).filter(Boolean),
    });
  } else if (groups.atRisk.length) {
    const names = uniqueNames(groups.atRisk);
    push({
      priority: 2,
      action: `điều chỉnh năng suất hoặc nguồn lực cho ${names.join(", ")}`,
      evidence: `${groups.atRisk.length} công việc có tốc độ thấp hơn mức cần`,
      sourceCode: "at_risk_tasks",
      taskIds: groups.atRisk.map((item) => item.taskId).filter(Boolean),
    });
  }

  if (variance < -0.01) {
    push({
      priority: 2,
      action: `gửi PM phương án bù phần chậm ${formatNumber(Math.abs(variance))} điểm tiến độ`,
      evidence: `Kế hoạch ${formatPercent(planned)}, thực tế ${formatPercent(actual)}`,
      sourceCode: "negative_schedule_variance",
    });
  }

  const registerOpen = openItems(input.registerItems, ["closed", "done", "resolved"]);
  const changeOpen = openItems(input.changes, ["approved", "rejected", "cancelled", "canceled", "closed"]);
  const acceptanceOpen = openItems(input.acceptances, ["completed", "approved", "accepted", "cancelled", "canceled"]);
  const workOpen = openItems(input.workItems, ["completed", "approved", "cancelled", "canceled"]);
  const governance = [
    registerOpen.length ? `${registerOpen.length} rủi ro/vướng mắc` : "",
    changeOpen.length ? `${changeOpen.length} đề nghị thay đổi` : "",
    acceptanceOpen.length ? `${acceptanceOpen.length} hồ sơ nghiệm thu` : "",
    workOpen.length ? `${workOpen.length} Hộp việc` : "",
  ].filter(Boolean);
  if (governance.length) {
    push({
      priority: 3,
      action: `xử lý và cập nhật trạng thái ${governance.join(", ")}`,
      evidence: governance.join("; "),
      sourceCode: "open_governance_items",
    });
  }

  const deduped = [];
  const seen = new Set();
  for (const item of actions.sort((a, b) => a.priority - b.priority)) {
    const key = actionKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
    if (deduped.length === 3) break;
  }
  if (!deduped.length) {
    push({
      priority: 3,
      action: "duy trì cập nhật sản lượng trong ngày và báo ngay khi phát sinh vướng mắc",
      evidence: "Chưa phát hiện việc cần can thiệp ngay",
      sourceCode: "maintain_daily_update",
    });
    deduped.push(actions[actions.length - 1]);
  }

  const current = [];
  if (!taskCount) current.push("chưa có kế hoạch công việc");
  else if (!confirmedProductionCount) current.push("chưa có sản lượng xác nhận");
  if (groups.overdue.length) current.push(`${groups.overdue.length} công việc quá hạn`);
  else if (groups.dueSoon.length) current.push(`${groups.dueSoon.length} công việc sắp hạn`);
  if (groups.stale.length) current.push(`${groups.stale.length} công việc thiếu cập nhật`);
  if (governance.length) current.push(governance.join(", "));
  if (!current.length) current.push(variance < 0 ? "tiến độ đang thấp hơn kế hoạch" : "chưa phát hiện việc cần can thiệp ngay");

  return {
    projectSnapshot: {
      plannedProgress: planned,
      actualProgress: actual,
      variance,
      summary: current.join("; "),
    },
    actions: deduped,
  };
}

module.exports = {
  buildExecutiveActions,
  nextWorkday,
  shortOwner,
};
