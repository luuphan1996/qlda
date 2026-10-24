"use strict";
const { randomUUID } = require("crypto");
const { isCompanyEmployee } = require("./hcns-accounts");
const { createProjectMembership } = require("./project-membership");
const codeKey = value => String(value || "").trim().toUpperCase();

// Read every page before making any writes; a partial source is never a roster.
async function fetchAllPages(fetchPage) {
  const rows = [];
  for (let page = 1; page <= 200; page++) {
    const body = await fetchPage(page);
    const data = body.data ?? body.rows ?? body.items;
    if (!Array.isArray(data)) throw new Error("HCNS trả danh sách không hợp lệ");
    rows.push(...data);
    const p = body.pagination || body.paging || {};
    const more = p.hasMore === true || Number(p.totalPages) > page || Number(p.total) > rows.length
      || (!Object.keys(p).length && data.length === 500);
    if (!more) return rows;
    if (!data.length) throw new Error("HCNS thiếu dữ liệu phân trang");
  }
  throw new Error("HCNS vượt giới hạn 200 trang; chưa thực hiện đồng bộ");
}

function groupProjects(catalog, attendance) {
  const projects = new Map();
  for (const item of catalog) {
    const code = codeKey(item.projectCode);
    if (!code || !item.projectName) continue;
    projects.set(code, { ...item, source: "project-requests", people: [...(item.personnel || []), ...(item.leaders || [])].map(p => ({ ...p, project: { code } })) });
  }
  for (const row of attendance) {
    const code = codeKey(row.project?.code);
    if (!code || !row.project?.name) continue;
    if (!projects.has(code)) projects.set(code, {
      projectCode: String(row.project.code).trim(), projectName: row.project.name,
      source: "checkin-attendance", siteLocation: row.siteAddress || row.site || "", people: [],
    });
    const project = projects.get(code);
    project.people.push(row);
    if (row.date && (!project.observedFrom || row.date < project.observedFrom)) project.observedFrom = row.date;
    if (row.date && (!project.observedTo || row.date > project.observedTo)) project.observedTo = row.date;
  }
  for (const project of projects.values()) {
    const people = new Map();
    // Most recent personnel state wins over earlier attendance in this window.
    for (const row of project.people.sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")))) {
      if (row.employeeCode) people.set(codeKey(row.employeeCode), row);
    }
    project.people = [...people.values()];
  }
  return [...projects.values()];
}

function createHcnsProjectSync({ pool, fetchSource, ensureDefaults, today }) {
  let running = false;
  async function run() {
    if (running) return { skipped: "running" };
    running = true;
    let client;
    let locked = false;
    try {
      client = await pool.connect();
      locked = (await client.query("SELECT pg_try_advisory_lock(736241093) AS locked")).rows[0].locked;
      if (!locked) return { skipped: "running" };
      const source = await fetchSource();
      const projects = groupProjects(source.catalog, source.attendance);
      const result = { source: source.source, scanned: projects.length, created: [], leaders: 0, accounts: 0, skipped: [] };
      for (const item of projects) {
        await client.query("BEGIN");
        try {
          await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [codeKey(item.projectCode)]);
          const found = await client.query("SELECT * FROM projects WHERE upper(trim(project_code))=$1", [codeKey(item.projectCode)]);
          if (found.rowCount > 1) {
            result.skipped.push({ projectCode: item.projectCode, reason: "Trùng mã dự án QLDA" });
            await client.query("ROLLBACK");
            continue;
          }
          let project = found.rows[0];
          const created = !project;
          if (!project) {
            const start = item.startDate || item.observedFrom || today();
            const end = item.endDate || item.observedTo || start;
            const provisional = !item.startDate || !item.endDate;
            project = (await client.query(
              `INSERT INTO projects(id,name,manager,manager_user_id,investor,project_code,start_date,end_date,note,status,completed,site_location)
               VALUES($1,$2,'',NULL,$3,$4,$5,$6,$7,'active',FALSE,$8) RETURNING *`,
              [randomUUID(), item.projectName, item.investorName || "Chưa cập nhật", item.projectCode, start, end < start ? start : end,
                `Tự tạo từ API HCNS (${item.source}). Chưa chỉ định PM.${provisional ? " Ngày bắt đầu/kết thúc tạm lấy từ dữ liệu phát hiện; cần xác nhận kế hoạch." : ""}`,
                item.siteLocation || ""],
            )).rows[0];
            await client.query(
              `INSERT INTO audit_logs(id,actor_id,actor_name,actor_role,action,entity_type,entity_id,project_id,details)
               VALUES($1,'system','Đồng bộ HCNS','system','create','project',$2::text,$2::uuid,$3)`,
              [randomUUID(), project.id, { source: "hcns-auto-project", projectCode: item.projectCode, provisionalDates: provisional }],
            );
          }
          // Preserve existing PM, project status, confirmed staff and historical hours.
          const company = item.people.filter(isCompanyEmployee);
          const access = await createProjectMembership({ pool: client }).syncHcns(project, company);
          let leaders = 0;
          for (const person of company) {
            if (!person.fullName) continue;
            const excluded = await client.query(
              `SELECT 1 FROM project_staff WHERE project_id=$1 AND upper(trim(employee_code))=$2
                AND (status<>'active' OR hr_profile->'projectMembership'->>'status'='excluded')`,
              [project.id, codeKey(person.employeeCode)],
            );
            if (excluded.rowCount) continue;
            await client.query(
              `INSERT INTO project_leaders(project_id,employee_code,full_name,note)
               SELECT $1,$2,$3,'Đồng bộ HCNS (nhân sự công ty)'
                WHERE NOT EXISTS(SELECT 1 FROM project_leaders WHERE project_id=$1 AND upper(trim(employee_code))=$2)
               ON CONFLICT DO NOTHING`,
              [project.id, codeKey(person.employeeCode), person.fullName],
            );
            leaders++;
          }
          const primary = await client.query("SELECT full_name,employee_code FROM project_leaders WHERE project_id=$1 AND is_active=TRUE ORDER BY created_at LIMIT 1", [project.id]);
          if (primary.rowCount) await client.query("UPDATE projects SET leader=$2 WHERE id=$1 AND trim(coalesce(leader,''))=''", [project.id, `${primary.rows[0].full_name} (${primary.rows[0].employee_code})`]);
          await ensureDefaults(project.id, client);
          await client.query("COMMIT");
          if (created) result.created.push({ id: project.id, projectCode: project.project_code });
          result.accounts += access.accounts.created.length;
          result.leaders += leaders;
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        }
      }
      return result;
    } finally {
      if (locked) await client.query("SELECT pg_advisory_unlock(736241093)");
      client?.release();
      running = false;
    }
  }
  return { run };
}
module.exports = { createHcnsProjectSync, fetchAllPages, groupProjects };
