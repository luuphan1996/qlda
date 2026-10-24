function normalizeAssignmentValue(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/\u0111/g, "d")
    .replace(/\u0110/g, "D")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^@/, "")
    .trim()
    .toLowerCase();
}

function actorMatchesAssignment(actor = {}, text = "") {
  const assignment = normalizeAssignmentValue(text);
  if (!assignment) return false;

  const fullName = normalizeAssignmentValue(actor.full_name);
  if (fullName && assignment === fullName) return true;

  const identifiers = [
    actor.employee_code,
    actor.username,
    String(actor.email || "").split("@")[0],
  ].map(normalizeAssignmentValue).filter(Boolean);

  return identifiers.some((identifier) => {
    if (assignment === identifier) return true;
    const escaped = identifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(assignment);
  });
}

function actorAssignmentPatterns(actor = {}) {
  const identifiers = [
    actor.employee_code,
    actor.username,
    String(actor.email || "").split("@")[0],
  ].map(normalizeAssignmentValue).filter(Boolean);
  return [...new Set(identifiers.flatMap((identifier) => [
    `%(${identifier})%`,
    `%[${identifier}]%`,
    `% - ${identifier}`,
    `${identifier} - %`,
  ]))];
}

module.exports = { actorMatchesAssignment, actorAssignmentPatterns };
