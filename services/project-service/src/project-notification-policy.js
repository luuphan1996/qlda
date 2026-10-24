"use strict";
// Routine execution reminders stop on completion. Settlement, acceptance,
// equipment return and explicit human messages remain actionable.
const EXECUTION_RULES = new Set([
  "TASK_OVERDUE", "TASK_LATE_START", "PROGRESS_STALLED", "PRODUCTION_MISSING_TODAY",
  "PLAN_WBS_OUT_OF_SYNC", "STAGE_BACKLOG_BLOCKED", "PRODUCTIVITY_BELOW_TARGET",
  "MANDAY_BURN_RATE", "STAFF_MISSING", "TASKS_MISSING", "TASK_WEIGHT_INVALID",
  "EQUIPMENT_MISSING", "LEADER_GAP", "MILESTONE_WITHOUT_WBS", "HANDBOOK_MISSING", "HANDBOOK_COVERAGE_GAP",
]);
function isCompleted(project = {}) { return project.completed === true || project.status === "completed"; }
function suppressAlert(project, alert = {}) { return isCompleted(project) && EXECUTION_RULES.has(alert.type); }
function isExecutionReminder(row = {}) {
  if (row.source !== "system") return false;
  const meta = row.metadata || {};
  if (["deadline.overdue", "deadline.upcoming"].includes(meta.eventType)) return true;
  if (Array.isArray(meta.ruleCodes) && meta.ruleCodes.length) return meta.ruleCodes.every(code => EXECUTION_RULES.has(code));
  return EXECUTION_RULES.has(meta.ruleCode);
}
module.exports = { isCompleted, suppressAlert, isExecutionReminder };
