'use strict';
// Quyền nghiệp vụ bổ sung theo user + dự án (additive, không thay vai mặc định).
// Danh mục quyền và kho dữ liệu nằm ở platforms/shared-libraries/node/business-user-permissions.js;
// file này chỉ là tầng HTTP + transaction/audit cho identity-service.
//
// Factory: createBusinessAccessService({ pool, roleGroups, shared })
//   .catalog(actor)                    -> { status, body }
//   .read(actor, targetId)             -> { status, body }
//   .replace(actor, targetId, payload) -> { status, body }
//   .grantsFor(userId)                 -> mảng grant để serialize vào session
const { randomUUID } = require("crypto");

const MAX_REASON_LENGTH = 500;
const MAX_GRANTS = 200;
const MAX_PROJECTS = 2000;
const SYSTEM_ADMIN_ROLE = "system-admin";
const SELF_ACCESS_DENIED = "Không thể tự cấp hay tự thay đổi quyền nghiệp vụ của chính mình. Cần Ban lãnh đạo hoặc Admin dự án khác thực hiện.";
const TARGET_DENIED = "Chỉ cấp quyền bổ sung cho tài khoản Admin dự án, Quản lý dự án, Leader hoặc Support dự án.";
const MANAGER_DENIED = "Chỉ Ban lãnh đạo hoặc Admin dự án được cấp quyền nghiệp vụ bổ sung.";
const ROLE_CHANGE_DENIED = "Đổi vai của người nhận quyền cần xác nhận rõ ràng (confirmRoleChange = true).";

function failure(status, error, code) {
  const body = { error };
  if (code) body.code = code;
  return { status, body };
}

function sameId(left, right) {
  const a = String(left || "").toLowerCase();
  const b = String(right || "").toLowerCase();
  return Boolean(a) && a === b;
}

function createBusinessAccessService({ pool, roleGroups, shared }) {
  const allowedKeys = new Set(shared.CATALOG.map((item) => item.key));
  // Cache cột thật của bảng projects. Chỉ cache khi TÌM THẤY bảng: identity-service
  // có thể khởi động trước project-service, lúc đó bảng chưa tồn tại và lần gọi
  // sau vẫn phải dò lại thay vì ghi nhớ "không có dự án" vĩnh viễn.
  let projectColumns = null;

  async function resolveProjectColumns(db) {
    if (projectColumns) return projectColumns;
    const result = await db.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'projects'`,
    );
    if (!result.rowCount) return null;
    const columns = new Set(result.rows.map((row) => row.column_name));
    const nameColumn = columns.has("name") ? "name" : (columns.has("title") ? "title" : "");
    const codeColumn = columns.has("project_code") ? "project_code" : (columns.has("code") ? "code" : "");
    if (!columns.has("id") || !nameColumn) return null;
    projectColumns = { nameColumn, codeColumn };
    return projectColumns;
  }

  // Chỉ trả dữ liệu mỏng (id/tên/mã) — không kéo toàn bộ hồ sơ dự án về identity.
  async function listAvailableProjects() {
    try {
      const columns = await resolveProjectColumns(pool);
      if (!columns) return [];
      const codeExpr = columns.codeColumn ? `COALESCE(p.${columns.codeColumn}, '')` : "''";
      const result = await pool.query(
        `SELECT p.id, COALESCE(p.${columns.nameColumn}, '') AS name, ${codeExpr} AS code
           FROM projects p
          ORDER BY COALESCE(p.${columns.nameColumn}, '')
          LIMIT ${MAX_PROJECTS}`,
      );
      return result.rows;
    } catch (error) {
      console.warn(`[identity-service] cannot list projects for business access: ${error.message}`);
      return [];
    }
  }

  async function projectsExist(client, projectIds) {
    if (!projectIds.length) return true;
    const columns = await resolveProjectColumns(client);
    if (!columns) return false; // Chưa có bảng projects: không thể xác nhận dự án.
    const result = await client.query("SELECT id FROM projects WHERE id = ANY($1::uuid[])", [projectIds]);
    const found = new Set(result.rows.map((row) => String(row.id).toLowerCase()));
    return projectIds.every((id) => found.has(id));
  }

  async function readVersion(db, userId) {
    const result = await db.query(
      "SELECT version FROM identity_business_access_versions WHERE user_id = $1",
      [userId],
    );
    return result.rowCount ? Number(result.rows[0].version || 0) : 0;
  }

  async function grantsFor(userId) {
    try {
      return await shared.listBusinessGrants(pool, userId);
    } catch (error) {
      // Thiếu bảng quyền không được phép làm sập đăng nhập; coi như chưa có grant.
      console.warn(`[identity-service] business grants unavailable: ${error.message}`);
      return [];
    }
  }

  function roleOf(roleKey) {
    return roleGroups.find((role) => role.key === roleKey) || null;
  }

  function baselineOf(roleKey) {
    const role = roleOf(roleKey);
    return Array.isArray(role?.permissions) ? [...role.permissions] : [];
  }

  async function buildView(targetId, { withProjects = false } = {}) {
    const result = await pool.query("SELECT id, role_key FROM identity_users WHERE id = $1", [targetId]);
    if (!result.rowCount) return null;
    const target = result.rows[0];
    return {
      userId: target.id,
      roleKey: target.role_key,
      version: await readVersion(pool, target.id),
      baseline: baselineOf(target.role_key),
      // Giữ nguyên định dạng grant của module dùng chung để project-service đọc được.
      grants: await shared.listBusinessGrants(pool, target.id),
      availableProjects: withProjects ? await listAvailableProjects() : [],
    };
  }

  function catalog(actor) {
    const roleKey = shared.roleKey(actor);
    const isBusinessRole = shared.RECIPIENT_ROLES.includes(roleKey) || shared.MANAGER_ROLES.includes(roleKey);
    if (!isBusinessRole || roleKey === SYSTEM_ADMIN_ROLE) return failure(403, "Chỉ vai nghiệp vụ được xem danh mục quyền bổ sung.");
    return {
      status: 200,
      body: {
        version: shared.VERSION,
        permissions: shared.CATALOG,
        roles: shared.RECIPIENT_ROLES.map((key) => ({
          key,
          name: roleOf(key)?.name || key,
          permissions: baselineOf(key),
        })),
        roleBaseline: Object.fromEntries(shared.RECIPIENT_ROLES.map((key) => [key, baselineOf(key)])),
      },
    };
  }

  async function read(actor, targetId) {
    if (!actor) return failure(401, "Phiên đăng nhập không hợp lệ");
    if (!shared.UUID.test(String(targetId || ""))) return failure(400, "userId không hợp lệ");
    const isManager = shared.canManageBusinessAccess(actor);
    const isSelf = sameId(actor.id, targetId);
    if (!isManager && !isSelf) return failure(403, "Không có quyền xem quyền nghiệp vụ của người khác");
    const result = await pool.query("SELECT id, role_key FROM identity_users WHERE id = $1", [targetId]);
    if (!result.rowCount) return failure(404, "Không tìm thấy user");
    const target = result.rows[0];
    if (!isManager && !shared.canReceiveBusinessAccess(target)) {
      return failure(403, "Tài khoản kỹ thuật không có quyền nghiệp vụ bổ sung");
    }
    // Manager chỉ xem được người nhận hợp lệ; không lộ quyền của tài khoản kỹ thuật/BLĐ.
    if (isManager && !isSelf && !shared.canReceiveBusinessAccess(target)) return failure(403, TARGET_DENIED);
    const body = await buildView(target.id, { withProjects: isManager });
    if (!body) return failure(404, "Không tìm thấy user");
    return { status: 200, body };
  }

  function validateReplacement(payload) {
    const body = payload && typeof payload === "object" ? payload : {};
    const roleKey = typeof body.roleKey === "string" ? body.roleKey.trim() : "";
    // Chỉ 4 vai nhận quyền; system-admin/BLĐ/vai lạ và wildcard bị chặn tại đây.
    if (!shared.RECIPIENT_ROLES.includes(roleKey)) return { error: TARGET_DENIED };
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!reason) return { error: "Vui lòng nhập lý do cấp/thay đổi quyền." };
    if (reason.length > MAX_REASON_LENGTH) return { error: `Lý do tối đa ${MAX_REASON_LENGTH} ký tự.` };
    if (!Number.isInteger(body.version) || body.version < 0) return { error: "Phiên bản quyền không hợp lệ." };
    if (!Array.isArray(body.grants)) return { error: "Danh sách quyền không hợp lệ." };
    if (body.grants.length > MAX_GRANTS) return { error: `Tối đa ${MAX_GRANTS} quyền cho một user.` };
    const seen = new Set();
    const grants = [];
    for (const item of body.grants) {
      const permission = typeof item?.permission === "string" ? item.permission.trim() : "";
      const projectId = typeof item?.projectId === "string" ? item.projectId.trim().toLowerCase() : "";
      // Chỉ nhận đúng 6 khóa trong CATALOG: khóa quản trị, khóa kỹ thuật và "*" đều trượt.
      if (!allowedKeys.has(permission)) return { error: `Quyền không hợp lệ: ${permission || "(trống)"}` };
      if (!shared.UUID.test(projectId)) return { error: "projectId không hợp lệ." };
      const key = `${permission}:${projectId}`;
      if (seen.has(key)) return { error: "Danh sách quyền bị trùng (cùng quyền và dự án)." };
      seen.add(key);
      grants.push({ permission, projectId });
    }
    return { roleKey, reason, version: body.version, grants, confirmRoleChange: body.confirmRoleChange === true };
  }

  async function withWriteLock(work) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // Cùng khóa với mọi thay đổi user: đọc lại actor/vai và ghi phải nguyên tử.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('identity-system-admin-guard'))");
      const outcome = await work(client);
      if (outcome?.abort) {
        await client.query("ROLLBACK");
        return outcome;
      }
      await client.query("COMMIT");
      return outcome;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch (_) { /* bỏ qua lỗi rollback */ }
      throw error;
    } finally {
      client.release();
    }
  }

  async function replace(actor, targetId, payload) {
    if (!actor) return failure(401, "Phiên đăng nhập không hợp lệ");
    if (!shared.UUID.test(String(targetId || ""))) return failure(400, "userId không hợp lệ");
    if (!shared.canManageBusinessAccess(actor)) return failure(403, MANAGER_DENIED);
    // Chặn tự cấp quyền trước mọi kiểm tra khác; so sánh UUID không phân biệt hoa/thường.
    if (sameId(actor.id, targetId)) return failure(409, SELF_ACCESS_DENIED, "SELF_ACCESS_DENIED");
    const input = validateReplacement(payload);
    if (input.error) return failure(400, input.error);

    const outcome = await withWriteLock(async (client) => {
      // Đọc lại actor TRONG transaction: token cũ không được cấp quyền sau khi bị hạ vai.
      const actorResult = await client.query(
        "SELECT id, role_key, full_name, username, status FROM identity_users WHERE id = $1",
        [actor.id],
      );
      const currentActor = actorResult.rows[0];
      if (!currentActor || currentActor.status !== "active" || !shared.canManageBusinessAccess(currentActor)) {
        return { abort: failure(403, "Phiên đăng nhập không còn quyền cấp quyền nghiệp vụ.", "SESSION_STALE") };
      }
      const targetResult = await client.query(
        "SELECT id, role_key, status FROM identity_users WHERE id = $1 FOR UPDATE",
        [targetId],
      );
      if (!targetResult.rowCount) return { abort: failure(404, "Không tìm thấy user") };
      const target = targetResult.rows[0];
      if (!shared.canReceiveBusinessAccess(target)) return { abort: failure(403, TARGET_DENIED) };

      const roleChanged = target.role_key !== input.roleKey;
      if (roleChanged && !input.confirmRoleChange) {
        return { abort: failure(409, ROLE_CHANGE_DENIED, "ROLE_CHANGE_CONFIRM_REQUIRED") };
      }

      const versionResult = await client.query(
        "SELECT version FROM identity_business_access_versions WHERE user_id = $1 FOR UPDATE",
        [targetId],
      );
      const currentVersion = versionResult.rowCount ? Number(versionResult.rows[0].version || 0) : 0;
      if (input.version !== currentVersion) {
        return { abort: failure(409, "Quyền đã được người khác thay đổi. Vui lòng tải lại trước khi lưu.", "VERSION_CONFLICT") };
      }

      const projectIds = [...new Set(input.grants.map((grant) => grant.projectId))];
      if (!(await projectsExist(client, projectIds))) {
        return { abort: failure(400, "Dự án không tồn tại hoặc đã bị xoá.") };
      }

      const existingResult = await client.query(
        `SELECT id, permission, project_id
           FROM identity_business_permission_grants
          WHERE user_id = $1 AND revoked_at IS NULL
          FOR UPDATE`,
        [targetId],
      );
      const existing = new Map(existingResult.rows.map((row) => [
        `${row.permission}:${String(row.project_id).toLowerCase()}`,
        row,
      ]));
      const desired = new Set(input.grants.map((grant) => `${grant.permission}:${grant.projectId}`));
      const toRevoke = existingResult.rows
        .filter((row) => !desired.has(`${row.permission}:${String(row.project_id).toLowerCase()}`))
        .map((row) => row.id);
      const toInsert = input.grants.filter((grant) => !existing.has(`${grant.permission}:${grant.projectId}`));

      if (toRevoke.length) {
        await client.query(
          `UPDATE identity_business_permission_grants
              SET revoked_at = NOW(), revoked_by = $2
            WHERE id = ANY($1::uuid[])`,
          [toRevoke, currentActor.id],
        );
      }
      for (const grant of toInsert) {
        await client.query(
          `INSERT INTO identity_business_permission_grants
             (id, user_id, permission, project_id, granted_by, granted_at, reason)
           VALUES ($1, $2, $3, $4, $5, NOW(), $6)`,
          [randomUUID(), targetId, grant.permission, grant.projectId, currentActor.id, input.reason],
        );
      }

      if (roleChanged) {
        // Chỉ đổi role_key; không đụng mật khẩu/hồ sơ/trạng thái.
        await client.query(
          "UPDATE identity_users SET role_key = $2, updated_at = NOW() WHERE id = $1",
          [targetId, input.roleKey],
        );
      }

      const nextVersion = await client.query(
        `INSERT INTO identity_business_access_versions (user_id, version, changed_at, changed_by)
         VALUES ($1, 1, NOW(), $2)
         ON CONFLICT (user_id) DO UPDATE
           SET version = identity_business_access_versions.version + 1,
               changed_at = NOW(),
               changed_by = EXCLUDED.changed_by
         RETURNING version`,
        [targetId, currentActor.id],
      );
      const version = Number(nextVersion.rows[0].version);

      // Audit nằm TRONG transaction: rollback thì không có bản ghi kiểm toán mồ côi,
      // và không dùng logAudit (vốn nuốt lỗi) cho thay đổi quyền.
      await client.query(
        `INSERT INTO audit_logs
           (id, actor_id, actor_name, actor_role, action, entity_type, entity_id, details, ip_address)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          randomUUID(),
          currentActor.id,
          currentActor.full_name || currentActor.username || "",
          currentActor.role_key,
          "business_access_update",
          "identity_business_access",
          targetId,
          {
            reason: input.reason,
            roleChanged,
            fromRole: target.role_key,
            toRole: input.roleKey,
            before: existingResult.rows.map((row) => ({ permission: row.permission, projectId: row.project_id })),
            after: input.grants,
            version,
          },
          "",
        ],
      );

      return { ok: true, version };
    });

    if (outcome.abort) return outcome.abort;
    const body = await buildView(targetId, { withProjects: true });
    if (!body) return failure(404, "Không tìm thấy user");
    return { status: 200, body };
  }

  return { catalog, read, replace, grantsFor };
}

module.exports = { createBusinessAccessService };