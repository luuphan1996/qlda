"use strict";

const { createHash } = require("node:crypto");

const QUALITY_PENALTY = Object.freeze({ critical: 35, error: 24, warning: 10, info: 3 });
const SOURCE_OWNER = Object.freeze({
  project: "PM",
  tasks: "PM/Leader",
  production: "Leader/Support",
  milestones: "PM",
  dependencies: "PM",
  holidays: "Admin",
  deliveryMetrics: "PM/Leader",
  acceptance: "PM/Leader",
  reportCompliance: "PM/Leader",
  constructionPlan: "PM",
  governance: "PM",
  cost: "PM/Admin",
});

function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(number(value) * factor) / factor;
}

function clamp(value, min, max) {
  return Math.min(Math.max(number(value), min), max);
}

function dateOnly(value) {
  const text = String(value || "");
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : "";
}

function addCalendarDays(date, days) {
  const base = dateOnly(date);
  if (!base) return null;
  const parsed = new Date(`${base}T00:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + Math.trunc(number(days)));
  return parsed.toISOString().slice(0, 10);
}

function addBusinessDays(date, days) {
  let remaining = Math.max(0, Math.ceil(number(days)));
  let result = dateOnly(date);
  if (!result) return null;
  while (remaining > 0) {
    result = addCalendarDays(result, 1);
    const day = new Date(`${result}T00:00:00Z`).getUTCDay();
    if (day !== 0 && day !== 6) remaining -= 1;
  }
  return result;
}

function daysBetween(from, to) {
  const left = dateOnly(from);
  const right = dateOnly(to);
  if (!left || !right) return null;
  return Math.round((new Date(`${right}T00:00:00Z`) - new Date(`${left}T00:00:00Z`)) / 86400000);
}

function ownerFor(source = "") {
  return SOURCE_OWNER[source] || "PM";
}

function issueImpact(issue = {}) {
  const source = String(issue.source || "");
  if (["production", "tasks", "dependencies", "milestones", "constructionPlan"].includes(source)) {
    return "Dự báo tiến độ và nhu cầu nguồn lực có thể sai.";
  }
  if (["deliveryMetrics", "cost"].includes(source)) return "Giá thành, EAC và biên lợi nhuận không đủ tin cậy.";
  if (source === "acceptance") return "Khối lượng đủ điều kiện nghiệm thu/thanh toán có thể bị thiếu.";
  if (source === "reportCompliance") return "Báo cáo điều hành có thể thiếu hoặc chậm xác nhận.";
  return "Ảnh hưởng độ tin cậy của báo cáo điều hành.";
}

function normalizeQualityIssue(issue = {}) {
  const severity = String(issue.severity || "warning").toLowerCase();
  const source = String(issue.source || "project");
  return {
    code: String(issue.code || "DATA_QUALITY_ISSUE"),
    severity: QUALITY_PENALTY[severity] ? severity : "warning",
    source,
    owner: ownerFor(source),
    message: String(issue.message || "Dữ liệu chưa đầy đủ."),
    impact: issueImpact({ ...issue, source }),
    action: `Kiểm tra và cập nhật dữ liệu ${source} trước kỳ báo cáo tiếp theo.`,
  };
}

function buildDataQualityCockpit(snapshot = {}) {
  const issues = (snapshot.dataQuality?.issues || []).map(normalizeQualityIssue);
  Object.entries(snapshot.sourceStatus || {}).forEach(([source, state]) => {
    if (state?.status !== "error") return;
    if (issues.some((issue) => issue.source === source && issue.severity === "error")) return;
    issues.push(normalizeQualityIssue({
      code: `SOURCE_${String(source).toUpperCase()}_ERROR`,
      severity: "error",
      source,
      message: state.error || `Không đọc được nguồn ${source}.`,
    }));
  });
  const score = clamp(100 - issues.reduce((sum, issue) => sum + QUALITY_PENALTY[issue.severity], 0), 0, 100);
  const grade = score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 40 ? "D" : "E";
  return {
    score,
    grade,
    status: score >= 75 ? "reliable" : score >= 50 ? "attention" : "blocked",
    freshnessDate: dateOnly(snapshot.asOfDate || snapshot.asOf),
    issueCount: issues.length,
    blockingCount: issues.filter((issue) => ["critical", "error"].includes(issue.severity)).length,
    owners: [...new Set(issues.map((issue) => issue.owner))],
    issues,
  };
}

function progressPercent(snapshot = {}) {
  // Tiến độ chính thức (sản lượng trọng số WBS) được ưu tiên; overall chỉ là
  // nguồn dự phòng cho snapshot cũ chưa có trường official.
  return clamp(
    snapshot.progress?.official?.percent
      ?? snapshot.progress?.overall?.actualPercent
      ?? snapshot.progress?.executionWbs?.actualPercent
      ?? snapshot.delivery?.completionPercent
      ?? 0,
    0,
    100,
  );
}

function remainingManDays(snapshot = {}) {
  const explicit = number(snapshot.laborBudget?.remainingManDays, NaN);
  if (Number.isFinite(explicit) && explicit >= 0) return explicit;
  const planned = number(snapshot.laborBudget?.plannedManDays, 0);
  const actual = number(snapshot.laborBudget?.actualManDays, 0);
  if (planned > 0) return Math.max(planned - actual, 0);
  return 0;
}

const MISSING_CAPACITY_REASON = "Chưa có số liệu năng lực (FTE kế hoạch)";

function buildForecastScenarios(snapshot = {}, requested = []) {
  const asOf = dateOnly(snapshot.asOfDate || snapshot.asOf) || new Date().toISOString().slice(0, 10);
  const remaining = remainingManDays(snapshot);
  // "Năng lực hiện tại" phải là FTE kế hoạch của công đoạn. Lấy requiredFte
  // (nhu cầu) hay số assignee sẽ tự bịa ra năng lực rồi cho ra ngày về đích đẹp.
  const plannedCapacity = (snapshot.stages || []).reduce(
    (sum, stage) => sum + Math.max(number(stage.plannedCapacityFte), 0),
    0,
  );
  const defaultFte = plannedCapacity > 0 ? round(plannedCapacity) : 0;
  const scenarios = (Array.isArray(requested) && requested.length ? requested : [
    { key: "current", name: "Năng lực hiện tại", capacityFte: defaultFte, overtimePercent: 0, productivityFactor: 1 },
    {
      key: "reinforced",
      name: "Bổ sung nguồn lực",
      capacityFte: defaultFte > 0 ? round(defaultFte + 1) : 0,
      overtimePercent: 0,
      productivityFactor: 1,
    },
    { key: "overtime", name: "Tăng ca kiểm soát", capacityFte: defaultFte, overtimePercent: 20, productivityFactor: 1 },
  ]).slice(0, 8);
  const projectEnd = dateOnly(snapshot.project?.endDate);
  const baseForecast = dateOnly(snapshot.forecast?.forecastDate);
  return scenarios.map((scenario, index) => {
    const rawCapacityFte = Number(scenario.capacityFte ?? defaultFte);
    const capped = Number.isFinite(rawCapacityFte) && rawCapacityFte > 500;
    const capacityFte = clamp(rawCapacityFte, 0.1, 500);
    const overtimePercent = clamp(scenario.overtimePercent, 0, 50);
    const productivityFactor = clamp(scenario.productivityFactor ?? 1, 0.25, 3);
    const dependencyLagDays = clamp(scenario.dependencyLagDays, 0, 365);
    const effectiveFte = round(capacityFte * (1 + overtimePercent / 100) * productivityFactor);
    // Dưới 0,5 FTE (hoặc NaN) thì không đủ cơ sở dự báo: trả insufficient chứ
    // không chia ra một ngày về đích trông như thật.
    const hasCapacity = Number.isFinite(effectiveFte) && effectiveFte >= 0.5;
    const hasEffort = Number.isFinite(remaining) && remaining >= 0;
    const effortDays = hasCapacity && hasEffort && remaining > 0
      ? Math.ceil(remaining / effectiveFte)
      : 0;
    const effortValid = hasCapacity && Number.isFinite(effortDays);
    const forecastDate = !effortValid
      ? null
      : remaining > 0
        ? addBusinessDays(asOf, effortDays + dependencyLagDays)
        : (baseForecast || asOf);
    const varianceDays = projectEnd && forecastDate ? daysBetween(projectEnd, forecastDate) : null;
    let status = "insufficient";
    let reason = null;
    if (!hasCapacity) {
      reason = defaultFte <= 0 && scenario.capacityFte == null
        ? MISSING_CAPACITY_REASON
        : "Năng lực (FTE) không hợp lệ để dự báo";
    } else if (!effortValid) {
      reason = "Không tính được khối lượng công việc còn lại";
    } else if (!remaining && progressPercent(snapshot) < 100) {
      reason = "Chưa có khối lượng còn lại để dự báo";
    } else {
      status = number(varianceDays) > 0 ? "late" : "on_track";
    }
    const result = {
      key: String(scenario.key || `scenario-${index + 1}`),
      name: String(scenario.name || `Kịch bản ${index + 1}`),
      capacityFte,
      overtimePercent,
      productivityFactor,
      dependencyLagDays,
      effectiveFte,
      remainingManDays: round(remaining),
      effortWorkDays: effortValid ? effortDays : null,
      forecastDate,
      varianceDays,
      status,
      reason: status === "insufficient" ? reason : null,
      confidence: status === "insufficient"
        ? "insufficient"
        : (snapshot.forecast?.confidence || "medium"),
    };
    if (capped) result.capped = true;
    return result;
  });
}

function buildCostAtCompletion(snapshot = {}) {
  if (snapshot.cost?.visibility !== "aggregate") {
    return { visibility: "hidden", status: "restricted", currency: "VND" };
  }
  const actual = Math.max(number(snapshot.cost?.fullCost), 0);
  const completion = progressPercent(snapshot);
  const committed = Math.max(number(snapshot.cost?.committedCost ?? snapshot.cost?.excludedPendingCost), 0);
  const estimateAtCompletion = completion > 0 ? round(actual / (completion / 100), 0) : null;
  const estimateToComplete = estimateAtCompletion === null ? null : Math.max(round(estimateAtCompletion - actual, 0), 0);
  const budget = number(snapshot.cost?.approvedBudget, NaN);
  return {
    visibility: "aggregate",
    status: estimateAtCompletion === null ? "insufficient" : "calculated",
    currency: snapshot.cost?.currency || "VND",
    progressPercent: completion,
    budget: Number.isFinite(budget) ? budget : null,
    actual,
    committed,
    estimateToComplete,
    estimateAtCompletion,
    varianceAtCompletion: Number.isFinite(budget) && estimateAtCompletion !== null ? round(budget - estimateAtCompletion, 0) : null,
    confidence: completion >= 25 ? "medium" : "low",
    method: "actual-cost / physical-progress",
  };
}

function impactLevel(value, limits) {
  const absolute = Math.abs(number(value));
  return absolute >= limits.high ? "high" : absolute >= limits.medium ? "medium" : absolute > 0 ? "low" : "none";
}

function buildChangeImpact(snapshot = {}, change = {}) {
  const cost = buildCostAtCompletion(snapshot);
  const scheduleDays = number(change.scheduleImpactDays ?? change.schedule_impact_days);
  const costImpact = number(change.costImpact ?? change.cost_impact);
  const volumeImpact = number(change.volumeImpact ?? change.volume_impact);
  const currentForecast = dateOnly(snapshot.forecast?.forecastDate || snapshot.project?.endDate);
  const projectedForecast = currentForecast ? addCalendarDays(currentForecast, scheduleDays) : null;
  const remainingDays = Math.max(daysBetween(snapshot.asOfDate || snapshot.asOf, currentForecast) || 0, 1);
  const additionalFte = volumeImpact > 0 ? round(volumeImpact / remainingDays) : 0;
  const dimensions = {
    schedule: { value: scheduleDays, unit: "day", level: impactLevel(scheduleDays, { medium: 5, high: 15 }) },
    cost: { value: costImpact, unit: "VND", level: impactLevel(costImpact, { medium: 50_000_000, high: 250_000_000 }) },
    volume: { value: volumeImpact, unit: snapshot.delivery?.unit || "unit", level: impactLevel(volumeImpact, { medium: 100, high: 1000 }) },
    resource: { value: additionalFte, unit: "FTE", level: impactLevel(additionalFte, { medium: 1, high: 3 }) },
  };
  const levels = Object.values(dimensions).map((item) => item.level);
  const overall = levels.includes("high") ? "high" : levels.includes("medium") ? "medium" : levels.includes("low") ? "low" : "none";
  return {
    changeId: change.id || "",
    code: change.code || "",
    assessedAt: snapshot.asOf || new Date().toISOString(),
    dataRevision: snapshot.dataRevision || "",
    overall,
    dimensions,
    projectedForecastDate: projectedForecast,
    projectedEstimateAtCompletion: cost.estimateAtCompletion === null || cost.estimateAtCompletion === undefined
      ? null
      : round(cost.estimateAtCompletion + costImpact, 0),
    blockers: [
      ...(!String(change.scopeImpact || change.scope_impact || "").trim() ? ["Thiếu mô tả tác động phạm vi."] : []),
      ...(buildDataQualityCockpit(snapshot).status === "blocked" ? ["Chất lượng dữ liệu đang ở mức blocked."] : []),
    ],
  };
}

function ruleAlert(rule, value, context = {}) {
  const raw = `${rule.code}|${context.projectId || ""}|${context.dataRevision || ""}|${value}`;
  return {
    code: rule.code,
    severity: rule.severity,
    value,
    threshold: rule.threshold,
    message: rule.message,
    owner: rule.owner,
    dueInHours: rule.dueInHours,
    dedupeKey: createHash("sha256").update(raw).digest("hex").slice(0, 24),
  };
}

function evaluateProductRules(snapshot = {}, intelligence = {}) {
  const quality = intelligence.dataQuality || buildDataQualityCockpit(snapshot);
  const cost = intelligence.costControl || buildCostAtCompletion(snapshot);
  const forecastDate = dateOnly(snapshot.forecast?.forecastDate);
  const endDate = dateOnly(snapshot.project?.endDate);
  const slipDays = forecastDate && endDate ? Math.max(daysBetween(endDate, forecastDate), 0) : 0;
  const context = { projectId: snapshot.project?.id, dataRevision: snapshot.dataRevision };
  const alerts = [];
  if (quality.score < 60) alerts.push(ruleAlert({ code: "DATA_QUALITY_BLOCKED", severity: "critical", threshold: 60, message: "Chất lượng dữ liệu không đủ để phát hành báo cáo.", owner: "PM", dueInHours: 8 }, quality.score, context));
  if (slipDays >= 5) alerts.push(ruleAlert({ code: "FORECAST_SLIP", severity: slipDays >= 15 ? "critical" : "warning", threshold: 5, message: `Dự báo hoàn thành trễ ${slipDays} ngày.`, owner: "PM", dueInHours: 24 }, slipDays, context));
  if (snapshot.laborBudget?.overspent) alerts.push(ruleAlert({ code: "LABOR_BUDGET_OVERSPENT", severity: "critical", threshold: 100, message: "Công thực tế đã vượt ngân sách nhân công.", owner: "PM/Admin", dueInHours: 8 }, snapshot.laborBudget.consumedShare, context));
  if (cost.varianceAtCompletion !== null && cost.varianceAtCompletion < 0) alerts.push(ruleAlert({ code: "EAC_OVER_BUDGET", severity: "critical", threshold: 0, message: "EAC đang vượt ngân sách được duyệt.", owner: "PM/Admin", dueInHours: 8 }, cost.varianceAtCompletion, context));
  return alerts;
}

function buildAcceptanceToCash(snapshot = {}) {
  const acceptance = snapshot.acceptance || {};
  const eligible = number(acceptance.pendingEligibleVolume);
  const pendingReview = number(acceptance.pendingReviewVolume);
  return {
    status: acceptance.status || "not_configured",
    unit: snapshot.delivery?.unit || "",
    produced: number(snapshot.delivery?.actualQuantity),
    accepted: number(snapshot.delivery?.approvedQuantity),
    pendingReview,
    eligibleForPayment: eligible,
    blockedVolume: Math.max(pendingReview - eligible, 0),
    blockers: [
      ...(acceptance.status === "not_configured" ? ["Chưa cấu hình liên kết hợp đồng và deliverable."] : []),
      ...(acceptance.unitsComparable === false ? ["Đơn vị khối lượng chưa thể đối chiếu."] : []),
    ],
  };
}

function buildProductIntelligence(snapshot = {}) {
  const dataQuality = buildDataQualityCockpit(snapshot);
  const costControl = buildCostAtCompletion(snapshot);
  const intelligence = {
    schemaVersion: "1.0",
    generatedAt: snapshot.asOf || new Date().toISOString(),
    dataRevision: snapshot.dataRevision || "",
    project: snapshot.project || null,
    dataQuality,
    forecastScenarios: buildForecastScenarios(snapshot),
    costControl,
    acceptanceToCash: buildAcceptanceToCash(snapshot),
  };
  intelligence.alerts = evaluateProductRules(snapshot, intelligence);
  intelligence.releaseReadiness = {
    status: dataQuality.status === "blocked" || intelligence.alerts.some((alert) => alert.severity === "critical") ? "blocked" : "ready_with_review",
    blockers: [
      ...dataQuality.issues.filter((issue) => ["critical", "error"].includes(issue.severity)).map((issue) => issue.message),
      ...intelligence.alerts.filter((alert) => alert.severity === "critical").map((alert) => alert.message),
    ],
  };
  return intelligence;
}

function buildPortfolioCapacity(snapshots = []) {
  const projects = snapshots.map((snapshot) => {
    const requiredFte = round((snapshot.stages || []).reduce((sum, stage) => sum + Math.max(number(stage.requiredFte), 0), 0));
    return {
      projectId: snapshot.project?.id || "",
      projectCode: snapshot.project?.code || "",
      manager: snapshot.project?.manager || "",
      leader: snapshot.project?.leader || "",
      requiredFte,
      forecastDate: dateOnly(snapshot.forecast?.forecastDate),
      confidence: snapshot.forecast?.confidence || "insufficient",
      dataQualityScore: buildDataQualityCockpit(snapshot).score,
    };
  });
  return {
    generatedAt: new Date().toISOString(),
    projectCount: projects.length,
    requiredFte: round(projects.reduce((sum, project) => sum + project.requiredFte, 0)),
    insufficientProjectCount: projects.filter((project) => project.confidence === "insufficient").length,
    projects: projects.sort((left, right) => right.requiredFte - left.requiredFte),
  };
}

function buildExecutiveDraft(snapshot = {}, period = "weekly") {
  const intelligence = buildProductIntelligence(snapshot);
  const quality = intelligence.dataQuality;
  const scenario = intelligence.forecastScenarios[0] || {};
  const actualProgress = progressPercent(snapshot);
  const variance = number(snapshot.progress?.overall?.variancePoints ?? snapshot.progress?.executionWbs?.variancePoints);
  const missing = quality.issues.map((issue) => ({
    code: issue.code,
    owner: issue.owner,
    message: issue.message,
    impact: issue.impact,
  }));
  return {
    schemaVersion: "1.0",
    status: intelligence.releaseReadiness.status === "blocked" ? "blocked" : "draft",
    period: ["daily", "weekly"].includes(period) ? period : "weekly",
    generatedAt: snapshot.asOf || new Date().toISOString(),
    dataRevision: snapshot.dataRevision || "",
    project: snapshot.project || null,
    sections: {
      executiveSummary: actualProgress >= 100
        ? "Dự án đã hoàn thành khối lượng theo dữ liệu hiện tại."
        : `Tiến độ thực tế ${round(actualProgress)}%, chênh ${round(variance)} điểm phần trăm so với kế hoạch.`,
      progress: {
        actualPercent: actualProgress,
        variancePoints: round(variance),
        forecastDate: scenario.forecastDate || snapshot.forecast?.forecastDate || null,
        forecastStatus: scenario.status || snapshot.forecast?.status || "insufficient",
      },
      resources: {
        plannedManDays: snapshot.laborBudget?.plannedManDays ?? null,
        actualManDays: snapshot.laborBudget?.actualManDays ?? null,
        remainingManDays: remainingManDays(snapshot),
        requiredFte: round((snapshot.stages || []).reduce((sum, stage) => sum + Math.max(number(stage.requiredFte), 0), 0)),
      },
      cost: intelligence.costControl,
      acceptanceToCash: intelligence.acceptanceToCash,
      risksAndActions: intelligence.alerts,
      dataQuality: { score: quality.score, grade: quality.grade, status: quality.status },
    },
    missingContent: missing,
    confirmation: {
      required: true,
      owner: snapshot.project?.manager || "PM",
      confirmed: false,
      confirmedAt: null,
    },
  };
}

module.exports = {
  addBusinessDays,
  buildAcceptanceToCash,
  buildChangeImpact,
  buildCostAtCompletion,
  buildDataQualityCockpit,
  buildExecutiveDraft,
  buildForecastScenarios,
  buildPortfolioCapacity,
  buildProductIntelligence,
  evaluateProductRules,
};
