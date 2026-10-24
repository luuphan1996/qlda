"use strict";
const { createHcnsAccounts } = require("./hcns-accounts");
const normalize = value => String(value || "").trim().toLowerCase();
const PRIVILEGED = new Set(["project-admin", "department-leadership"]);
const PM_CANDIDATES = new Set(["project-manager", "project-leader", "department-leadership"]);
const fail = (message, statusCode = 403) => Object.assign(new Error(message), { statusCode });
function isAssignedManager(project, actor, legacyMatch = false) {
  if (!actor?.id || actor.status === "locked") return false;
  const assignedId = project.manager_user_id || project.managerUserId;
  if (assignedId) return PM_CANDIDATES.has(actor.role_key) && String(assignedId) === String(actor.id);
  return actor.role_key === "project-manager" && legacyMatch;
}
function eligibleHcnsCodes(project, rows = []) {
  const code = normalize(project.project_code);
  if (!code) return [];
  return [...new Set(rows.filter(row => normalize(row.project?.code) === code && row.isActive !== false
    && !row.resignDate && normalize(row.employeeCode)).map(row => normalize(row.employeeCode)))];
}
function createProjectMembership({pool}) {
  const hcnsAccounts = createHcnsAccounts({ pool });
  async function init() {
    await pool.query(`ALTER TABLE projects ADD COLUMN IF NOT EXISTS manager_user_id UUID REFERENCES identity_users(id) ON DELETE SET NULL;
      CREATE TABLE IF NOT EXISTS project_hcns_memberships (
        project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES identity_users(id) ON DELETE CASCADE,
        employee_code TEXT NOT NULL, source_project_code TEXT NOT NULL,
        first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY(project_id,user_id));
      CREATE INDEX IF NOT EXISTS project_hcns_memberships_user ON project_hcns_memberships(user_id);`);
  }
  async function prepareManager(payload, previous, actor) {
    const manager = String(payload.manager ?? previous?.manager ?? "").trim();
    const requestedId = payload.managerUserId === undefined ? (manager === String(previous?.manager || "").trim() ? previous?.manager_user_id || null : null) : (payload.managerUserId || null);
    if (!PRIVILEGED.has(actor?.role_key)) {
      if (manager !== String(previous?.manager || "").trim() || String(requestedId || "") !== String(previous?.manager_user_id || "")) {
        throw fail("Chỉ Admin hoặc Ban lãnh đạo phòng được chọn/thay PM của dự án.");
      }
      return {manager, managerUserId:previous?.manager_user_id || null};
    }
    if (!manager && !requestedId) return {manager:"",managerUserId:null};
    const candidates = (await pool.query("SELECT id,full_name,employee_code,role_key FROM identity_users WHERE status='active' AND role_key=ANY($1::text[])", [[...PM_CANDIDATES]])).rows;
    const matches = candidates.filter(user => requestedId
      ? String(user.id) === String(requestedId)
      : normalize(`${user.full_name} (${user.employee_code})`) === normalize(manager) || normalize(user.employee_code) === normalize(manager));
    if (matches.length !== 1) throw fail("Vui lòng chọn đúng một tài khoản PM, Leader hoặc Ban lãnh đạo phòng đang hoạt động trong danh sách PM dự án.",400);
    const user = matches[0];
    return {manager:`${user.full_name} (${user.employee_code})`,managerUserId:user.id};
  }
  async function syncHcns(project, rows) {
    // Nhân sự công ty HCNS xác nhận thuộc dự án mà chưa có tài khoản thì tạo luôn,
    // để bước gắn quyền dự án ngay dưới đây nhận họ trong cùng lần đồng bộ.
    const projectCode = normalize(project.project_code);
    const accounts = projectCode
      ? await hcnsAccounts.ensureAccounts(rows.filter(row => normalize(row.project?.code) === projectCode), {projectId:project.id, projectCode:project.project_code})
      : {created:[],skipped:[]};
    const codes = eligibleHcnsCodes(project,rows);
    if (!codes.length) return {matched:0,accounts};
    // Never infer identity from a name or a user-supplied employee list.
    // A PM account may also participate as a project Leader when HCNS confirms
    // the exact employee + project code. This does not make that account the PM;
    // manager authority still requires projects.manager_user_id.
    const result=await pool.query(`INSERT INTO project_hcns_memberships(project_id,user_id,employee_code,source_project_code)
      SELECT $1,u.id,u.employee_code,$3 FROM identity_users u
       WHERE u.status='active'
         AND lower(trim(u.employee_code))=ANY($2::text[])
         AND (SELECT count(*) FROM identity_users other WHERE lower(trim(other.employee_code))=lower(trim(u.employee_code)))=1
         AND NOT EXISTS (SELECT 1 FROM project_staff s WHERE s.project_id=$1 AND lower(trim(s.employee_code))=lower(trim(u.employee_code)) AND (s.status<>'active' OR s.hr_profile->'projectMembership'->>'status'='excluded'))
      ON CONFLICT(project_id,user_id) DO UPDATE SET employee_code=EXCLUDED.employee_code,source_project_code=EXCLUDED.source_project_code,last_seen_at=NOW()
      RETURNING user_id`,[project.id,codes,project.project_code]);
    return {matched:result.rowCount,accounts};
  }
  async function hasHcnsAccess(projectId,actor) {
    if (!actor?.id || actor.status === "locked") return false;
    const result=await pool.query(`SELECT 1 FROM project_hcns_memberships h JOIN projects p ON p.id=h.project_id
      WHERE h.project_id=$1 AND h.user_id=$2 AND lower(trim(h.employee_code))=$3
        AND lower(trim(h.source_project_code))=lower(trim(p.project_code))
        AND NOT EXISTS (SELECT 1 FROM project_staff s WHERE s.project_id=p.id AND lower(trim(s.employee_code))=$3 AND (s.status<>'active' OR s.hr_profile->'projectMembership'->>'status'='excluded'))`,
      [projectId,actor.id,normalize(actor.employee_code)]);
    return result.rowCount>0;
  }
  return {init,prepareManager,syncHcns,hasHcnsAccess};
}
module.exports={createProjectMembership,isAssignedManager,eligibleHcnsCodes};
