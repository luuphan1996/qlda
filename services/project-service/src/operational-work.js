const { randomUUID } = require("crypto");
const {
  PAUSED_CODE,
  PAUSED_WORK_ERROR,
  isOperationalCenterPaused,
} = require("./operational-feature-policy");

const PRIVILEGED_ROLES = new Set(["project-admin", "department-leadership"]);
const ROOT_CREATOR_ROLES = new Set(["project-admin", "department-leadership", "project-manager"]);
const OPEN_STATUSES = ["assigned", "acknowledged", "in_progress", "blocked"];
const WORK_TYPES = new Set(["standard", "daily_report", "weekly_report"]);
const PRIORITIES = new Set(["low", "normal", "high", "urgent"]);
const SOURCE_TYPES = new Set(["system", "meeting", "phone", "zalo", "email", "document", "other"]);

function createHttpError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function cleanText(value = "") {
  return String(value || "").trim();
}

function normalizeLookup(value = "") {
  return cleanText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

function dateOnly(value) {
  if (!value) return "";
  return String(value instanceof Date ? value.toISOString() : value).slice(0, 10);
}

function vietnamParts(value = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${map.hour}:${map.minute}`,
    hour: Number(map.hour),
    minute: Number(map.minute),
  };
}

function localTimestamp(date, time) {
  return new Date(`${date}T${time}:00+07:00`);
}

function addDateDays(value, days) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + Number(days || 0));
  return date.toISOString().slice(0, 10);
}

function isoWeekMonday(value) {
  const date = new Date(`${value}T00:00:00Z`);
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - day + 1);
  return date.toISOString().slice(0, 10);
}

function isWeekday(value) {
  const date = new Date(`${value}T00:00:00Z`);
  return date.getUTCDay() >= 1 && date.getUTCDay() <= 5;
}

// ISO weekday: 1 = Monday ... 7 = Sunday.
function isoWeekday(value) {
  return new Date(`${value}T00:00:00Z`).getUTCDay() || 7;
}

function effectiveDueAt(row = {}) {
  return row.resubmit_due_at || row.due_at;
}

function roleOf(actor = {}) {
  return actor.role_key || actor.roleKey || "";
}

function actorId(actor = {}) {
  return String(actor.id || "");
}

function isPrivileged(actor = {}) {
  return PRIVILEGED_ROLES.has(roleOf(actor));
}

function isTerminal(status = "") {
  return ["completed", "approved", "cancelled"].includes(status);
}

function rowAssignees(row = {}) {
  if (Array.isArray(row.assignees) && row.assignees.length) return row.assignees;
  if (!row.assignee_id && !row.assigneeId) return [];
  return [{
    id: row.assignee_id || row.assigneeId,
    name: row.assignee_name || row.assigneeName || "",
    roleKey: row.assignee_role || row.assigneeRole || "",
  }];
}

function rowAssigneeIds(row = {}) {
  return rowAssignees(row).map((item) => String(item.id || "")).filter(Boolean);
}

function buildWorkCode(now = new Date()) {
  return `CV-${vietnamParts(now).date.replaceAll("-", "")}-${randomUUID().slice(0, 6).toUpperCase()}`;
}

function toApiSubmission(row = {}) {
  return {
    id: row.id,
    workItemId: row.work_item_id,
    version: Number(row.version || 0),
    resultSummary: row.result_summary || "",
    reportPayload: row.report_payload || {},
    autoSnapshot: row.auto_snapshot || {},
    status: row.status,
    submittedBy: row.submitted_by,
    submittedByName: row.submitted_by_name || "",
    submittedAt: row.submitted_at,
    reviewedBy: row.reviewed_by,
    reviewedByName: row.reviewed_by_name || "",
    reviewedAt: row.reviewed_at,
    reviewReason: row.review_reason || "",
    resubmitDueAt: row.resubmit_due_at,
  };
}

function workItemAllowedActions(row = {}, actor = {}) {
  const status = row.status || "";
  const actorKey = actorId(actor);
  const isAssignee = rowAssigneeIds(row).includes(actorKey);
  const isAssigner = String(row.assigner_id || row.assignerId || "") === actorKey;
  const actions = [];
  if (isAssignee && status === "assigned") actions.push("acknowledge");
  if (isAssignee && ["acknowledged", "blocked"].includes(status)) actions.push("start");
  if (isAssignee && ["acknowledged", "in_progress"].includes(status)) actions.push("block");
  if (isAssignee && OPEN_STATUSES.includes(status)) actions.push("submit");
  if (row.origin !== "system" && (isAssigner || isPrivileged(actor)) && !isTerminal(status)) actions.push("edit", "cancel");
  if (isAssignee || isAssigner || isPrivileged(actor)) actions.push("comment");
  return [...new Set(actions)];
}

function toApiWorkItem(row = {}, actor = {}) {
  const dueAt = effectiveDueAt(row);
  const now = Date.now();
  const dueTime = dueAt ? new Date(dueAt).getTime() : Number.NaN;
  const remainingHours = Number.isNaN(dueTime) ? null : Number(((dueTime - now) / 3600000).toFixed(1));
  return {
    id: row.id,
    code: row.code,
    projectId: row.project_id,
    projectName: row.project_name || "",
    parentId: row.parent_id,
    templateId: row.template_id,
    recurrenceKey: row.recurrence_key || "",
    workType: row.work_type,
    title: row.title,
    description: row.description || "",
    expectedOutput: row.expected_output || "",
    sourceType: row.source_type,
    sourceReference: row.source_reference || "",
    sourceUrl: row.source_url || "",
    priority: row.priority,
    status: row.status,
    origin: row.origin || "manual",
    assignmentGroupId: row.assignment_group_id,
    assignerId: row.assigner_id,
    assignerName: row.assigner_name || "",
    assignerActive: row.assigner_status === "active",
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_name || "",
    assigneeRole: row.assignee_role || "",
    assignees: rowAssignees(row),
    accountableId: row.accountable_id,
    accountableName: row.accountable_name || "",
    startAt: row.start_at,
    dueAt: row.due_at,
    resubmitDueAt: row.resubmit_due_at,
    effectiveDueAt: dueAt,
    remainingHours,
    overdue: !isTerminal(row.status) && remainingHours !== null && remainingHours < 0,
    acknowledgedAt: row.acknowledged_at,
    startedAt: row.started_at,
    submittedAt: row.submitted_at,
    approvedAt: row.approved_at,
    cancelledAt: row.cancelled_at,
    blockerReason: row.blocker_reason || "",
    supportNeededFrom: row.support_needed_from || "",
    resolutionPlan: row.resolution_plan || "",
    nextUpdateAt: row.next_update_at,
    evidenceRequired: Boolean(row.evidence_required),
    blocking: Boolean(row.blocking),
    childCount: Number(row.child_count || 0),
    openChildCount: Number(row.open_child_count || 0),
    attachmentCount: Number(row.attachment_count || 0),
    latestSubmission: row.latest_submission_id ? toApiSubmission({
      id: row.latest_submission_id,
      work_item_id: row.id,
      version: row.latest_submission_version,
      result_summary: row.latest_result_summary,
      report_payload: row.latest_report_payload,
      auto_snapshot: row.latest_auto_snapshot,
      status: row.latest_submission_status,
      submitted_by: row.latest_submitted_by,
      submitted_by_name: row.latest_submitted_by_name,
      submitted_at: row.latest_submitted_at,
      reviewed_by: row.latest_reviewed_by,
      reviewed_by_name: row.latest_reviewed_by_name,
      reviewed_at: row.latest_reviewed_at,
      review_reason: row.latest_review_reason,
      resubmit_due_at: row.latest_resubmit_due_at,
    }) : null,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    allowedActions: workItemAllowedActions(row, actor),
  };
}

const WORK_ITEM_SELECT = `
  SELECT wi.*,
         p.name AS project_name,
         p.project_code AS project_code,
         assigner.full_name AS assigner_name,
         assigner.status AS assigner_status,
         assignee.full_name AS assignee_name,
         assignee.role_key AS assignee_role,
         accountable.full_name AS accountable_name,
         COALESCE(recipient_list.assignees, '[]'::jsonb) AS assignees,
         child_counts.child_count,
         child_counts.open_child_count,
         attachment_counts.attachment_count,
         latest.id AS latest_submission_id,
         latest.version AS latest_submission_version,
         latest.result_summary AS latest_result_summary,
         latest.report_payload AS latest_report_payload,
         latest.auto_snapshot AS latest_auto_snapshot,
         latest.status AS latest_submission_status,
         latest.submitted_by AS latest_submitted_by,
         latest_submitter.full_name AS latest_submitted_by_name,
         latest.submitted_at AS latest_submitted_at,
         latest.reviewed_by AS latest_reviewed_by,
         latest_reviewer.full_name AS latest_reviewed_by_name,
         latest.reviewed_at AS latest_reviewed_at,
         latest.review_reason AS latest_review_reason,
         latest.resubmit_due_at AS latest_resubmit_due_at
    FROM operational_work_items wi
    LEFT JOIN projects p ON p.id = wi.project_id
    LEFT JOIN identity_users assigner ON assigner.id = wi.assigner_id
    LEFT JOIN identity_users assignee ON assignee.id = wi.assignee_id
    LEFT JOIN identity_users accountable ON accountable.id = wi.accountable_id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object(
               'id', recipient.id,
               'name', recipient.full_name,
               'roleKey', recipient.role_key,
               'active', recipient.status = 'active'
             ) ORDER BY recipient.full_name) AS assignees
        FROM operational_work_assignees work_assignee
        JOIN identity_users recipient ON recipient.id = work_assignee.user_id
       WHERE work_assignee.work_item_id = wi.id
    ) recipient_list ON TRUE
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS child_count,
             COUNT(*) FILTER (WHERE blocking = TRUE AND status NOT IN ('completed','approved','cancelled'))::int AS open_child_count
        FROM operational_work_items child
       WHERE child.parent_id = wi.id
    ) child_counts ON TRUE
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS attachment_count
        FROM operational_work_item_attachments attachment
       WHERE attachment.work_item_id = wi.id
    ) attachment_counts ON TRUE
    LEFT JOIN LATERAL (
      SELECT submission.*
        FROM operational_work_submissions submission
       WHERE submission.work_item_id = wi.id
       ORDER BY submission.version DESC
       LIMIT 1
    ) latest ON TRUE
    LEFT JOIN identity_users latest_submitter ON latest_submitter.id = latest.submitted_by
    LEFT JOIN identity_users latest_reviewer ON latest_reviewer.id = latest.reviewed_by
`;

function createOperationalWorkService({
  pool,
  createNotification,
  resolveRecipients,
  getProjectAccess,
  getNonWorkingDaySet,
  getProjectControlRoom,
}) {
  // ===== Kill-switch trung tâm điều hành =====
  // Chốt chặn tầng service: HTTP route đã bị chặn ở server.js, nhưng service này
  // còn được gọi TRỰC TIẾP từ tiến trình khác (workspace-pilot: tạo việc từ tin
  // nhắn / biên bản họp). Guard ở đây bảo đảm không có đường nào sinh đầu việc
  // mới trong thời gian tạm ngưng, kể cả khi gọi ngoài HTTP.
  function operationalPausedError() {
    const error = createHttpError(PAUSED_WORK_ERROR, 423);
    error.code = PAUSED_CODE;
    return error;
  }

  function assertOperationalActive() {
    if (isOperationalCenterPaused()) throw operationalPausedError();
  }

  // Không tạo đầu việc định kỳ, không gửi nhắc việc (trả object mới mỗi lần gọi
  // để caller không vô tình chia sẻ/mutate trạng thái chung).
  function emptyScanResult() {
    return {
      materialized: { created: 0, skipped: 0, configurationErrors: 0 },
      reminders: { created: 0, skipped: 0, recipients: 0 },
    };
  }

  async function safeNotify(notification, recipients) {
    try {
      return await createNotification(notification, [...new Set((recipients || []).filter(Boolean))]);
    } catch (error) {
      console.warn(`[project-service] operational notification skipped: ${error.message}`);
      return { id: null, recipients: 0 };
    }
  }

  async function getUser(id, db = pool) {
    const result = await db.query(
      "SELECT id, username, employee_code, full_name, email, role_key, department, status FROM identity_users WHERE id = $1",
      [id],
    );
    return result.rows[0] || null;
  }

  async function resolveAssignmentUser(text, roleKey = "", db = pool) {
    const lookup = normalizeLookup(text);
    if (!lookup) return null;
    const result = await db.query(
      `SELECT id, username, employee_code, full_name, email, role_key, status
         FROM identity_users
        WHERE status = 'active' AND ($1 = '' OR role_key = $1)`,
      [roleKey],
    );
    return result.rows.find((user) => {
      const values = [user.full_name, user.employee_code, user.username, String(user.email || "").split("@")[0]]
        .map(normalizeLookup)
        .filter(Boolean);
      return values.some((value) => lookup === value || lookup.includes(value));
    }) || null;
  }

  async function getWorkItemRow(id, db = pool, forUpdate = false) {
    const suffix = forUpdate ? " FOR UPDATE OF wi" : "";
    const result = await db.query(`${WORK_ITEM_SELECT} WHERE wi.id = $1${suffix}`, [id]);
    return result.rows[0] || null;
  }

  async function canAccessWorkItem(actor, workItemOrId, options = {}) {
    const row = typeof workItemOrId === "string" ? await getWorkItemRow(workItemOrId) : workItemOrId;
    if (!row || !actor) return false;
    if (isPrivileged(actor)) return true;
    const id = actorId(actor);
    if (rowAssigneeIds(row).includes(id)) return true;
    if ([row.assigner_id, row.created_by].some((value) => String(value || "") === id)) return true;
    if (row.project_id) {
      const access = await getProjectAccess(row.project_id, actor);
      if (access.role === "manager") return true;
    }
    if (options.write) return false;
    return false;
  }

  async function assertProjectCreatorAccess(actor, projectId) {
    if (isPrivileged(actor)) return;
    if (!projectId) {
      throw createHttpError("PM chỉ được giao việc trong dự án mình phụ trách.", 403);
    }
    const access = await getProjectAccess(projectId, actor);
    if (!access.exists) throw createHttpError("Không tìm thấy dự án.", 404);
    if (access.role !== "manager") throw createHttpError("Bạn không phụ trách dự án này.", 403);
  }

  async function validateAssignee(assigneeId, allowedRoles, db = pool) {
    const user = await getUser(assigneeId, db);
    if (!user || user.status !== "active") throw createHttpError("Người nhận không tồn tại hoặc đã ngừng hoạt động.");
    const roles = new Set(Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles]);
    if (!roles.has(user.role_key)) {
      throw createHttpError("Chỉ được giao đầu việc cho PM hoặc Leader.");
    }
    return user;
  }

  async function resolveProjectRecipients(projectId, db = pool) {
    const projectResult = await db.query(
      "SELECT id, name, manager, manager_user_id, leader, status, completed FROM projects WHERE id = $1",
      [projectId],
    );
    const project = projectResult.rows[0];
    if (!project) throw createHttpError("Không tìm thấy dự án.", 404);
    if (project.completed || project.status === "completed") throw createHttpError("Dự án đã hoàn thành.", 409);
    const manager = project.manager_user_id ? await getUser(project.manager_user_id, db) : await resolveAssignmentUser(project.manager, "project-manager", db);
    const leader = await resolveAssignmentUser(project.leader, "project-leader", db);
    if (!manager || manager.status !== "active" || !["project-manager", "project-leader"].includes(manager.role_key) || !leader) {
      throw createHttpError("Dự án phải có PM và Leader đang hoạt động trước khi nhận đầu việc.", 409);
    }
    return { project, manager, leader };
  }

  async function assertPmCanTargetLeader(actor, leaderId, preferredProjectId = "", db = pool) {
    if (isPrivileged(actor)) return preferredProjectId || null;
    const projects = await db.query(
      `SELECT id, leader FROM projects
        WHERE completed = FALSE AND status <> 'completed'
        ${preferredProjectId ? "AND id = $1" : ""}`,
      preferredProjectId ? [preferredProjectId] : [],
    );
    for (const project of projects.rows) {
      const access = await getProjectAccess(project.id, actor);
      if (access.role !== "manager") continue;
      const leader = await resolveAssignmentUser(project.leader, "project-leader", db);
      if (leader && String(leader.id) === String(leaderId)) return project.id;
    }
    throw createHttpError("PM chỉ được giao cho Leader thuộc dự án mình phụ trách.", 403);
  }

  function validateCorePayload(payload = {}) {
    if (!cleanText(payload.title)) throw createHttpError("Vui lòng nhập tiêu đề đầu việc.");
    if (!cleanText(payload.description)) throw createHttpError("Vui lòng nhập nội dung/yêu cầu đầu việc.");
    if (!cleanText(payload.expectedOutput)) throw createHttpError("Vui lòng nhập yêu cầu đầu ra.");
    const startAt = new Date(payload.startAt || Date.now());
    const dueAt = new Date(payload.dueAt || "");
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(dueAt.getTime()) || dueAt <= startAt) {
      throw createHttpError("Deadline phải sau thời điểm bắt đầu.");
    }
  }

  async function addEvent(db, workItemId, eventType, actor, fromStatus = "", toStatus = "", note = "", payload = {}) {
    const eventId = randomUUID();
    await db.query(
      `INSERT INTO operational_work_events
         (id, work_item_id, event_type, from_status, to_status, actor_id, actor_name, note, payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [eventId, workItemId, eventType, fromStatus, toStatus, actor?.id || null, actor?.full_name || actor?.username || "Hệ thống", note, payload],
    );
    return eventId;
  }

  async function attachExistingFiles(db, workItemId, attachmentIds = [], purpose = "source", actor = null, submissionId = null) {
    for (const attachmentId of [...new Set((attachmentIds || []).filter(Boolean))]) {
      const exists = await db.query("SELECT 1 FROM file_attachments WHERE id = $1", [attachmentId]);
      if (!exists.rowCount) throw createHttpError(`Không tìm thấy file đính kèm ${attachmentId}.`);
      await db.query(
        `INSERT INTO operational_work_item_attachments
           (id, work_item_id, submission_id, attachment_id, purpose, created_by)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (work_item_id, attachment_id) DO UPDATE
           SET submission_id = COALESCE(EXCLUDED.submission_id, operational_work_item_attachments.submission_id),
               purpose = EXCLUDED.purpose`,
        [randomUUID(), workItemId, submissionId, attachmentId, purpose, actor?.id || null],
      );
    }
  }

  async function createSingleWorkItem(payload, actor, options = {}) {
    validateCorePayload(payload);
    const client = options.db;
    if (!client) throw new Error("createSingleWorkItem requires a transaction client");
    const assigneeIds = [...new Set((payload.assigneeIds || [payload.assigneeId]).filter(Boolean))];
    if (!assigneeIds.length) throw createHttpError("Vui lòng chọn người nhận.");
    const primaryAssigneeId = assigneeIds[0];
    const projectId = payload.projectId || null;
    const id = randomUUID();
    const workType = WORK_TYPES.has(payload.workType) ? payload.workType : "standard";
    const priority = PRIORITIES.has(payload.priority) ? payload.priority : "normal";
    const sourceType = SOURCE_TYPES.has(payload.sourceType) ? payload.sourceType : options.system ? "system" : "other";
    const createdBy = actor?.id || primaryAssigneeId;
    const result = await client.query(
      `INSERT INTO operational_work_items (
         id, code, project_id, parent_id, template_id, recurrence_key, work_type,
         title, description, expected_output, source_type, source_reference, source_url,
         priority, status, assigner_id, assignee_id, accountable_id, start_at, due_at,
         evidence_required, blocking, origin, assignment_group_id, created_by, updated_by
       ) VALUES ($1,$2,$3,NULL,NULL,$4,$5,$6,$7,$8,$9,$10,$11,$12,'assigned',$13,$14,$14,$15,$16,$17,FALSE,$18,$19,$20,$20)
       RETURNING *`,
      [
        id,
        payload.code || buildWorkCode(),
        projectId,
        payload.recurrenceKey || null,
        workType,
        cleanText(payload.title),
        cleanText(payload.description),
        cleanText(payload.expectedOutput),
        sourceType,
        cleanText(payload.sourceReference),
        cleanText(payload.sourceUrl),
        priority,
        options.system ? null : actor?.id,
        primaryAssigneeId,
        new Date(payload.startAt || Date.now()),
        new Date(payload.dueAt),
        Boolean(payload.evidenceRequired),
        options.system ? "system" : "manual",
        payload.assignmentGroupId || null,
        createdBy,
      ],
    );
    for (const assigneeId of assigneeIds) {
      await client.query(
        `INSERT INTO operational_work_assignees (id, work_item_id, user_id)
         VALUES ($1,$2,$3) ON CONFLICT (work_item_id, user_id) DO NOTHING`,
        [randomUUID(), id, assigneeId],
      );
    }
    await attachExistingFiles(client, id, payload.sourceAttachmentIds || payload.attachmentIds, "source", actor);
    await addEvent(client, id, "created", options.system ? null : actor, "", "assigned", cleanText(payload.reason), {
      sourceType,
      projectId,
      origin: options.system ? "system" : "manual",
      assigneeIds,
      assignmentGroupId: payload.assignmentGroupId || null,
    });
    return result.rows[0];
  }

  async function notifyAssigned(row, recipientIds, reportTitle = "") {
    return safeNotify({
      title: reportTitle || "Bạn có đầu việc mới",
      body: reportTitle
        ? `${row.code}: ${row.title}`
        : `${row.code}: ${row.title} - hạn ${new Date(row.due_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}`,
      scope: "personal",
      projectId: row.project_id,
      priority: row.priority === "urgent" ? "urgent" : row.priority === "high" ? "important" : "normal",
      link: `#/work-items/${row.id}`,
      source: "system",
      metadata: { workItemId: row.id, actionLabel: "Mở đầu việc", eventType: reportTitle ? "work.report.created" : "work.assigned" },
      dedupeKey: `work:${row.id}:${reportTitle ? "report-created" : "assigned"}`,
    }, recipientIds);
  }

  async function canCreateRoot(actor) {
    if (ROOT_CREATOR_ROLES.has(roleOf(actor))) return true;
    if (roleOf(actor) !== "project-leader") return false;
    return Boolean((await pool.query("SELECT 1 FROM projects WHERE manager_user_id=$1 LIMIT 1", [actor.id])).rowCount);
  }

  async function createWorkItem(payload, actor) {
    assertOperationalActive();
    if (!await canCreateRoot(actor)) throw createHttpError("Bạn không có quyền giao đầu việc.", 403);
    validateCorePayload(payload);
    const recipient = payload.recipient || (payload.assigneeId ? { type: "user", id: payload.assigneeId } : null);
    if (!recipient || !["user", "project"].includes(recipient.type) || !recipient.id) {
      throw createHttpError("Vui lòng chọn người nhận hoặc dự án nhận.");
    }
    const client = await pool.connect();
    const createdRows = [];
    const assignmentGroupId = recipient.type === "project" ? randomUUID() : null;
    try {
      await client.query("BEGIN");
      if (recipient.type === "project") {
        await assertProjectCreatorAccess(actor, recipient.id);
        const { manager, leader } = await resolveProjectRecipients(recipient.id, client);
        for (const user of [manager, leader]) {
          createdRows.push(await createSingleWorkItem({
            ...payload,
            projectId: recipient.id,
            assignmentGroupId,
            assigneeIds: [user.id],
          }, actor, { db: client }));
        }
      } else {
        const user = await validateAssignee(recipient.id, ["project-manager", "project-leader"], client);
        if (!isPrivileged(actor) && user.role_key !== "project-leader") {
          throw createHttpError("PM chỉ được giao đầu việc cho Leader.", 403);
        }
        const projectId = !isPrivileged(actor)
          ? await assertPmCanTargetLeader(actor, user.id, payload.projectId || "", client)
          : payload.projectId || null;
        createdRows.push(await createSingleWorkItem({ ...payload, projectId, assigneeIds: [user.id] }, actor, { db: client }));
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    const items = [];
    for (const created of createdRows) {
      const hydrated = await getWorkItemRow(created.id);
      await notifyAssigned(hydrated, rowAssigneeIds(hydrated));
      items.push(toApiWorkItem(hydrated, actor));
    }
    return { items, assignmentGroupId, recipientType: recipient.type };
  }

  async function listWorkItems(actor, filters = {}) {
    const clauses = [];
    const params = [];
    const add = (sql, value) => {
      params.push(value);
      clauses.push(sql.replace("?", `$${params.length}`));
    };
    const view = filters.view || "mine";
    if (view === "mine") add("EXISTS (SELECT 1 FROM operational_work_assignees mine WHERE mine.work_item_id = wi.id AND mine.user_id = ?)", actorId(actor));
    else if (view === "created") add("wi.assigner_id = ?", actorId(actor));
    else if (view === "approval") clauses.push("FALSE");
    else if (!isPrivileged(actor)) {
      // Khi đã lọc theo một dự án, chỉ cần quyền của đúng dự án đó: điều kiện
      // `wi.project_id = <projectId>` bên dưới đã loại mọi dự án khác khỏi
      // `ANY(managed)`, nên kết quả giống hệt việc kiểm quyền toàn bộ dự án
      // (trước đây 5 truy vấn × mọi dự án, tuần tự — 450–700 ms mỗi lần mở dự án).
      const scopedProjectId = filters.projectId && filters.projectId !== "internal" ? String(filters.projectId) : "";
      const projectRows = scopedProjectId
        ? [{ id: scopedProjectId }]
        : (await pool.query("SELECT id FROM projects")).rows;
      const accessList = await Promise.all(projectRows.map((project) => getProjectAccess(project.id, actor)));
      const managedProjectIds = projectRows
        .filter((project, index) => accessList[index]?.role === "manager")
        .map((project) => project.id);
      params.push(actorId(actor), managedProjectIds);
      clauses.push(`(wi.assigner_id = $${params.length - 1} OR EXISTS (SELECT 1 FROM operational_work_assignees visible WHERE visible.work_item_id = wi.id AND visible.user_id = $${params.length - 1}) OR wi.project_id = ANY($${params.length}::uuid[]))`);
    }
    // projectStatus=active: chỉ việc của dự án đang thực hiện (và việc nội bộ
    // không thuộc dự án). Trang Việc & duyệt dùng; tab việc trong chi tiết dự án
    // không truyền nên vẫn xem được việc của dự án đã tạm dừng/hoàn thành.
    if (filters.projectStatus === "active") {
      clauses.push("(wi.project_id IS NULL OR (COALESCE(NULLIF(p.status, ''), 'active') = 'active' AND NOT COALESCE(p.completed, FALSE)))");
    }
    if (filters.projectId === "internal") clauses.push("wi.project_id IS NULL");
    else if (filters.projectId) add("wi.project_id = ?", filters.projectId);
    if (filters.status && filters.status !== "all") add("wi.status = ?", filters.status);
    if (filters.priority && filters.priority !== "all") add("wi.priority = ?", filters.priority);
    if (filters.search) add("LOWER(CONCAT_WS(' ', wi.code, wi.title, wi.description, wi.expected_output)) LIKE ?", `%${cleanText(filters.search).toLowerCase()}%`);
    if (filters.dueFrom) add("COALESCE(wi.resubmit_due_at, wi.due_at) >= ?::timestamptz", filters.dueFrom);
    if (filters.dueTo) add("COALESCE(wi.resubmit_due_at, wi.due_at) <= ?::timestamptz", filters.dueTo);
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const result = await pool.query(
      `${WORK_ITEM_SELECT} ${where}
       ORDER BY
         CASE wi.status WHEN 'blocked' THEN 0 WHEN 'assigned' THEN 1 WHEN 'acknowledged' THEN 2 ELSE 3 END,
         COALESCE(wi.resubmit_due_at, wi.due_at), wi.created_at DESC
       LIMIT 300`,
      params,
    );
    const rows = result.rows.map((row) => toApiWorkItem(row, actor));
    const nowText = vietnamParts().date;
    return {
      rows,
      summary: {
        total: rows.length,
        dueToday: rows.filter((item) => dateOnly(item.effectiveDueAt) === nowText && !isTerminal(item.status)).length,
        overdue: rows.filter((item) => item.overdue).length,
        blocked: rows.filter((item) => item.status === "blocked").length,
        completed: rows.filter((item) => ["completed", "approved"].includes(item.status)).length,
      },
    };
  }

  async function listEvents(workItemId) {
    const result = await pool.query(
      "SELECT * FROM operational_work_events WHERE work_item_id = $1 ORDER BY created_at DESC",
      [workItemId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      eventType: row.event_type,
      fromStatus: row.from_status,
      toStatus: row.to_status,
      actorId: row.actor_id,
      actorName: row.actor_name,
      note: row.note,
      payload: row.payload || {},
      createdAt: row.created_at,
    }));
  }

  async function listSubmissions(workItemId) {
    const result = await pool.query(
      `SELECT submission.*, submitter.full_name AS submitted_by_name, reviewer.full_name AS reviewed_by_name
         FROM operational_work_submissions submission
         LEFT JOIN identity_users submitter ON submitter.id = submission.submitted_by
         LEFT JOIN identity_users reviewer ON reviewer.id = submission.reviewed_by
        WHERE submission.work_item_id = $1
        ORDER BY submission.version DESC`,
      [workItemId],
    );
    return result.rows.map(toApiSubmission);
  }

  async function listAttachments(workItemId) {
    const result = await pool.query(
      `SELECT link.id, link.submission_id, link.purpose, link.created_at,
              file.id AS attachment_id, file.original_name, file.mime_type, file.file_size, file.public_path
         FROM operational_work_item_attachments link
         JOIN file_attachments file ON file.id = link.attachment_id
        WHERE link.work_item_id = $1
        ORDER BY link.created_at`,
      [workItemId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      attachmentId: row.attachment_id,
      submissionId: row.submission_id,
      purpose: row.purpose,
      name: row.original_name,
      type: row.mime_type,
      size: Number(row.file_size || 0),
      url: row.public_path,
      createdAt: row.created_at,
    }));
  }

  async function getWorkItem(id, actor) {
    const row = await getWorkItemRow(id);
    if (!row) throw createHttpError("Không tìm thấy đầu việc.", 404);
    if (!await canAccessWorkItem(actor, row)) throw createHttpError("Bạn không có quyền xem đầu việc này.", 403);
    const [events, submissions, attachments] = await Promise.all([
      listEvents(id),
      listSubmissions(id),
      listAttachments(id),
    ]);
    return {
      ...toApiWorkItem(row, actor),
      events,
      submissions,
      attachments,
    };
  }

  async function transition(id, actor, action, payload = {}) {
    assertOperationalActive();
    const client = await pool.connect();
    let row;
    let submission = null;
    let notifyRecipients = [];
    let notificationTitle = "Đầu việc được cập nhật";
    let eventNote = cleanText(payload.reason || payload.resultSummary || payload.blockerReason);
    try {
      await client.query("BEGIN");
      row = await getWorkItemRow(id, client, true);
      if (!row) throw createHttpError("Không tìm thấy đầu việc.", 404);
      const assigneeIds = rowAssigneeIds(row);
      const isAssignee = assigneeIds.includes(actorId(actor));
      const isAssigner = String(row.assigner_id) === actorId(actor);
      const previous = row.status;
      if (action === "acknowledge") {
        if (!isAssignee || previous !== "assigned") throw createHttpError("Chỉ người nhận được xác nhận đầu việc đang chờ tiếp nhận.", 403);
        await client.query("UPDATE operational_work_items SET status = 'acknowledged', acknowledged_at = NOW(), updated_by = $2, updated_at = NOW() WHERE id = $1", [id, actor.id]);
        row.status = "acknowledged";
        notifyRecipients = [row.assigner_id];
        notificationTitle = "Đầu việc đã được tiếp nhận";
      } else if (action === "start") {
        if (!isAssignee || !["acknowledged", "blocked"].includes(previous)) throw createHttpError("Đầu việc chưa thể chuyển sang đang thực hiện.", 409);
        await client.query("UPDATE operational_work_items SET status = 'in_progress', started_at = COALESCE(started_at, NOW()), blocker_reason = '', support_needed_from = '', resolution_plan = '', next_update_at = NULL, updated_by = $2, updated_at = NOW() WHERE id = $1", [id, actor.id]);
        row.status = "in_progress";
      } else if (action === "block") {
        if (!isAssignee || !["acknowledged", "in_progress"].includes(previous)) throw createHttpError("Chỉ người nhận được báo vướng cho đầu việc đang mở.", 403);
        const blockerReason = cleanText(payload.blockerReason);
        const resolutionPlan = cleanText(payload.resolutionPlan);
        if (!blockerReason || !resolutionPlan || !payload.nextUpdateAt) throw createHttpError("Cần nhập nguyên nhân, phương án và thời điểm cập nhật tiếp theo.");
        await client.query(
          `UPDATE operational_work_items
              SET status = 'blocked', blocker_reason = $2, support_needed_from = $3,
                  resolution_plan = $4, next_update_at = $5, updated_by = $6, updated_at = NOW()
            WHERE id = $1`,
          [id, blockerReason, cleanText(payload.supportNeededFrom), resolutionPlan, payload.nextUpdateAt, actor.id],
        );
        row.status = "blocked";
        eventNote = blockerReason;
        notifyRecipients = [row.assigner_id];
        notificationTitle = "Đầu việc đang vướng";
      } else if (action === "submit") {
        if (!isAssignee || !OPEN_STATUSES.includes(previous)) throw createHttpError("Đầu việc chưa thể nộp.", 409);
        // Structured "fill-in" report if a field template applies; else free text.
        const template = await resolveReportTemplate(row, client);
        let resultSummary;
        let reportPayload;
        if (template) {
          const reportDate = reportDateOf(row);
          const [cumulative, autoValues] = await Promise.all([
            reportCumulativeBaseline(row, template, reportDate, client),
            computeAutoValues(template, row.project_id, reportDate, client),
          ]);
          reportPayload = normalizeReportPayload(template, payload.reportPayload, { cumulative, autoValues });
          resultSummary = composeReportSummary(template, reportPayload, {
            reportDate,
            projectCode: row.project_code,
            projectName: row.project_name,
          });
        } else {
          resultSummary = cleanText(payload.resultSummary);
          if (!resultSummary) throw createHttpError("Vui lòng nhập kết quả thực hiện.");
          reportPayload = payload.reportPayload || {};
        }
        await attachExistingFiles(client, id, payload.attachmentIds, "result", actor);
        const evidence = await client.query("SELECT COUNT(*)::int AS count FROM operational_work_item_attachments WHERE work_item_id = $1 AND purpose = 'result'", [id]);
        if (row.evidence_required && Number(evidence.rows[0]?.count || 0) === 0) {
          throw createHttpError("Đầu việc này bắt buộc có minh chứng kết quả.");
        }
        const versions = await client.query("SELECT COALESCE(MAX(version), 0)::int AS version FROM operational_work_submissions WHERE work_item_id = $1", [id]);
        const version = Number(versions.rows[0]?.version || 0) + 1;
        const autoSnapshot = row.work_type === "standard" ? {} : await buildReportDraft(row, pool);
        const submissionResult = await client.query(
          `INSERT INTO operational_work_submissions
             (id, work_item_id, version, result_summary, report_payload, auto_snapshot, status, submitted_by)
           VALUES ($1,$2,$3,$4,$5,$6,'completed',$7)
           RETURNING *`,
          [randomUUID(), id, version, resultSummary, reportPayload, autoSnapshot, actor.id],
        );
        submission = submissionResult.rows[0];
        await client.query("UPDATE operational_work_item_attachments SET submission_id = $2 WHERE work_item_id = $1 AND purpose = 'result' AND submission_id IS NULL", [id, submission.id]);
        await client.query("UPDATE operational_work_items SET status = 'completed', submitted_at = NOW(), approved_at = NULL, resubmit_due_at = NULL, updated_by = $2, updated_at = NOW() WHERE id = $1", [id, actor.id]);
        row.status = "completed";
        notifyRecipients = [row.assigner_id, ...assigneeIds].filter((recipientId) => String(recipientId || "") !== actorId(actor));
        notificationTitle = "Đầu việc đã hoàn thành";
      } else if (action === "cancel") {
        const reason = cleanText(payload.reason);
        if (!reason) throw createHttpError("Vui lòng nhập lý do hủy đầu việc.");
        if (row.origin === "system" || (!isAssigner && !isPrivileged(actor)) || isTerminal(previous)) throw createHttpError("Bạn không có quyền hủy đầu việc này.", 403);
        await client.query("UPDATE operational_work_items SET status = 'cancelled', cancelled_at = NOW(), updated_by = $2, updated_at = NOW() WHERE id = $1", [id, actor.id]);
        row.status = "cancelled";
        eventNote = reason;
        notifyRecipients = assigneeIds;
        notificationTitle = "Đầu việc đã bị hủy";
      } else {
        throw createHttpError("Hành động đầu việc không được hỗ trợ.", 404);
      }
      await addEvent(client, id, action, actor, previous, row.status, eventNote, payload);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    const hydrated = await getWorkItemRow(id);
    if (notifyRecipients.length) {
      await safeNotify({
        title: notificationTitle,
        body: `${hydrated.code}: ${hydrated.title}`,
        scope: "personal",
        projectId: hydrated.project_id,
        priority: hydrated.status === "blocked" ? "important" : "normal",
        link: `#/work-items/${id}`,
        source: "system",
        metadata: { workItemId: id, actionLabel: "Mở đầu việc", eventType: `work.${action}` },
        dedupeKey: `work:${id}:${action}:${submission?.version || hydrated.updated_at.toISOString?.() || Date.now()}`,
      }, notifyRecipients);
    }
    return getWorkItem(id, actor);
  }

  async function updateWorkItem(id, actor, payload = {}) {
    assertOperationalActive();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const row = await getWorkItemRow(id, client, true);
      if (!row) throw createHttpError("Không tìm thấy đầu việc.", 404);
      if (row.origin === "system") throw createHttpError("Không thể sửa báo cáo do hệ thống tạo.", 409);
      if (String(row.assigner_id) !== actorId(actor) && !isPrivileged(actor)) throw createHttpError("Chỉ người giao được sửa đầu việc.", 403);
      if (isTerminal(row.status)) throw createHttpError("Không thể sửa đầu việc ở trạng thái hiện tại.", 409);
      const dueAt = payload.dueAt ? new Date(payload.dueAt) : new Date(row.due_at);
      const changedControl = String(dueAt.toISOString()) !== String(new Date(row.due_at).toISOString());
      const reason = cleanText(payload.reason);
      if (changedControl && !reason) throw createHttpError("Cần nhập lý do khi đổi người nhận hoặc deadline.");
      if (dueAt <= new Date(row.start_at)) throw createHttpError("Deadline phải sau thời điểm bắt đầu.");
      await client.query(
        `UPDATE operational_work_items
            SET title = $2, description = $3, expected_output = $4, source_type = $5,
                source_reference = $6, source_url = $7, priority = $8,
                due_at = $9, evidence_required = $10, updated_by = $11, updated_at = NOW()
          WHERE id = $1`,
        [id, cleanText(payload.title || row.title), cleanText(payload.description || row.description), cleanText(payload.expectedOutput || row.expected_output), SOURCE_TYPES.has(payload.sourceType) ? payload.sourceType : row.source_type, cleanText(payload.sourceReference ?? row.source_reference), cleanText(payload.sourceUrl ?? row.source_url), PRIORITIES.has(payload.priority) ? payload.priority : row.priority, dueAt, payload.evidenceRequired ?? row.evidence_required, actor.id],
      );
      await addEvent(client, id, "updated", actor, row.status, row.status, reason, { changedControl });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    const updated = await getWorkItem(id, actor);
    await safeNotify({
      title: "Đầu việc đã được cập nhật",
      body: `${updated.code}: ${updated.title}`,
      scope: "personal",
      projectId: updated.projectId,
      priority: "important",
      link: `#/work-items/${id}`,
      source: "system",
      metadata: { workItemId: id, actionLabel: "Kiểm tra thay đổi", eventType: "work.updated" },
      dedupeKey: `work:${id}:updated:${Date.now()}`,
    }, updated.assignees.map((assignee) => assignee.id));
    return updated;
  }

  async function buildReportDraft(workItemOrId, db = pool) {
    const row = typeof workItemOrId === "string" ? await getWorkItemRow(workItemOrId, db) : workItemOrId;
    if (!row) throw createHttpError("Không tìm thấy đầu việc.", 404);
    if (!row.project_id || row.work_type === "standard") return { available: false, message: "Đầu việc không có dữ liệu báo cáo tự động." };
    const reportDate = row.recurrence_key && /^\d{4}-\d{2}-\d{2}$/.test(row.recurrence_key)
      ? row.recurrence_key
      : dateOnly(row.due_at);
    const toDate = reportDate;
    const fromDate = row.work_type === "weekly_report" ? isoWeekMonday(toDate) : toDate;
    const [control, staff, attendance, production, equipment, register] = await Promise.all([
      getProjectControlRoom(row.project_id),
      db.query(
        `SELECT COUNT(*) FILTER (WHERE status = 'active')::int AS active_count,
                COUNT(*) FILTER (WHERE start_date BETWEEN $2::date AND $3::date)::int AS new_count
           FROM project_staff WHERE project_id = $1`,
        [row.project_id, fromDate, toDate],
      ),
      db.query(
        `SELECT COUNT(DISTINCT employee_code)::int AS present_count,
                COALESCE(SUM(work_hours), 0)::numeric AS work_hours
           FROM attendance_entries
          WHERE project_id = $1 AND work_date BETWEEN $2::date AND $3::date AND is_valid = TRUE`,
        [row.project_id, fromDate, toDate],
      ),
      db.query(
        `SELECT COALESCE(SUM(quantity) FILTER (WHERE work_date BETWEEN $2::date AND $3::date), 0)::numeric AS period_quantity,
                COALESCE(SUM(quantity) FILTER (WHERE work_date <= $3::date), 0)::numeric AS cumulative_quantity,
                COUNT(DISTINCT work_date) FILTER (WHERE work_date BETWEEN $2::date AND $3::date)::int AS production_days
           FROM task_production_entries
          WHERE project_id = $1 AND status = 'confirmed'`,
        [row.project_id, fromDate, toDate],
      ),
      db.query(
        `SELECT
           (SELECT COUNT(*) FROM assets WHERE current_project_id = $1 AND status IN ('BROKEN','MAINTENANCE'))::int
           + (SELECT COUNT(*) FROM project_external_equipment WHERE project_id = $1 AND status NOT IN ('IN_USE','RETURNED','CONVERTED','CANCELLED'))::int AS issue_count`,
        [row.project_id],
      ),
      db.query(
        `SELECT COUNT(*) FILTER (WHERE item_type IN ('risk','issue') AND status NOT IN ('closed','done','resolved'))::int AS open_count,
                COUNT(*) FILTER (WHERE item_type IN ('risk','issue') AND status NOT IN ('closed','done','resolved') AND due_date < $2::date)::int AS overdue_count
           FROM project_register_items WHERE project_id = $1`,
        [row.project_id, toDate],
      ),
    ]);
    const staffRow = staff.rows[0] || {};
    const attendanceRow = attendance.rows[0] || {};
    const productionRow = production.rows[0] || {};
    const productionDays = Number(productionRow.production_days || 0);
    const periodQuantity = Number(productionRow.period_quantity || 0);
    return {
      available: true,
      projectId: row.project_id,
      projectName: row.project_name || "",
      reportType: row.work_type,
      fromDate,
      toDate,
      generatedAt: new Date().toISOString(),
      staffing: {
        active: staffRow.active_count === null ? null : Number(staffRow.active_count || 0),
        present: attendanceRow.present_count === null ? null : Number(attendanceRow.present_count || 0),
        newInPeriod: staffRow.new_count === null ? null : Number(staffRow.new_count || 0),
        workHours: attendanceRow.work_hours === null ? null : Number(attendanceRow.work_hours || 0),
      },
      production: {
        period: productionRow.period_quantity === null ? null : periodQuantity,
        cumulative: productionRow.cumulative_quantity === null ? null : Number(productionRow.cumulative_quantity || 0),
        averagePerProductionDay: productionDays ? Number((periodQuantity / productionDays).toFixed(2)) : null,
        productionDays,
      },
      progress: control ? {
        baseline: control.baselineProgress,
        actual: control.actualProgress,
        variance: control.scheduleVariance,
        forecastDate: control.forecastDate || null,
        averageDailyProductivity: control.avgDailyProductivity,
        requiredDailyProductivity: control.requiredDailyProductivity,
      } : null,
      work: control ? {
        totalTasks: control.taskCounts?.total ?? null,
        notStarted: control.taskCounts?.notStarted ?? null,
        overdue: control.taskCounts?.overdue ?? null,
        paused: control.taskCounts?.paused ?? null,
        rework: control.taskCounts?.rework ?? null,
      } : null,
      acceptance: control ? {
        acceptedVolume: control.acceptedVolume,
        pendingVolume: control.pendingAcceptanceVolume,
        rejectedVolume: control.rejectedVolume,
        pendingCount: control.pendingAcceptanceCount,
      } : null,
      governance: {
        openRisksAndIssues: Number(register.rows[0]?.open_count || 0),
        overdueRisksAndIssues: Number(register.rows[0]?.overdue_count || 0),
        pendingChanges: control?.pendingChangeCount ?? null,
        nextMilestone: control?.nextMilestone || null,
      },
      equipmentIssueCount: equipment.rows[0]?.issue_count === null ? null : Number(equipment.rows[0]?.issue_count || 0),
    };
  }

  async function getReportDraft(id, actor) {
    const row = await getWorkItemRow(id);
    if (!row) throw createHttpError("Không tìm thấy đầu việc.", 404);
    if (!await canAccessWorkItem(actor, row)) throw createHttpError("Bạn không có quyền xem báo cáo này.", 403);
    return buildReportDraft(row);
  }

  // ---- Structured "fill-in" report field templates ---------------------------

  function reportFieldList(template) {
    return Array.isArray(template?.fields) ? template.fields : [];
  }

  function reportNumberFields(template) {
    return reportFieldList(template).filter((field) => field && field.type === "number" && field.key);
  }

  function reportCumulativeKeys(template) {
    return reportNumberFields(template).filter((field) => field.cumulative).map((field) => field.key);
  }

  function toNumber(value) {
    const num = Number(value);
    return Number.isFinite(num) ? num : 0;
  }

  // Resolve the active field template for a work item: project-specific first,
  // then the system-wide default (project_id IS NULL) for that work_type.
  async function resolveReportTemplate(row, db = pool) {
    if (!row || row.work_type === "standard") return null;
    const result = await db.query(
      `SELECT * FROM operational_report_field_templates
        WHERE active AND work_type = $2
          AND (project_id = $1 OR project_id IS NULL)
        ORDER BY (project_id IS NOT NULL) DESC
        LIMIT 1`,
      [row.project_id, row.work_type],
    );
    return result.rows[0] || null;
  }

  function reportDateOf(row) {
    return row.recurrence_key && /^\d{4}-\d{2}-\d{2}$/.test(row.recurrence_key)
      ? row.recurrence_key
      : dateOnly(row.due_at);
  }

  // Cumulative carry-over = the stored total of the most recent prior day's
  // submission for the same project/work_type. Totals are editable, so we carry
  // the leader's last confirmed total forward rather than re-summing raw inputs.
  async function reportCumulativeBaseline(row, template, reportDate, db = pool) {
    const keys = reportCumulativeKeys(template);
    const baseline = Object.fromEntries(keys.map((key) => [key, 0]));
    if (!keys.length || !row.project_id) return baseline;
    const result = await db.query(
      `SELECT s.report_payload AS payload
         FROM operational_work_submissions s
         JOIN operational_work_items o ON o.id = s.work_item_id
        WHERE o.project_id = $1 AND o.work_type = $2
          AND o.recurrence_key IS NOT NULL AND o.recurrence_key < $3
        ORDER BY o.recurrence_key DESC, s.version DESC
        LIMIT 1`,
      [row.project_id, row.work_type, reportDate],
    );
    const metrics = result.rows[0]?.payload?.metrics || {};
    for (const key of keys) {
      const cell = metrics[key] || {};
      baseline[key] = toNumber(cell.total != null ? cell.total : cell.today);
    }
    return baseline;
  }

  // ---- Auto data sources (chấm công / thiết bị / sản lượng) ------------------

  function reportSourceOf(field) {
    const source = field && field.source;
    if (!source || typeof source !== "object" || !source.kind) return { kind: "manual" };
    return source;
  }

  // Fields that hold a numeric metric: plain number or a progress (%) field.
  function reportMetricFields(template) {
    return reportFieldList(template).filter((field) => field && field.key && (field.type === "number" || field.type === "progress"));
  }

  function reportAutoFields(template) {
    return reportMetricFields(template).filter((field) => reportSourceOf(field).kind !== "manual");
  }

  // Compute a single auto field value from its configured data source.
  async function computeAutoField(field, projectId, reportDate, db) {
    if (!projectId || !reportDate) return null;
    const source = reportSourceOf(field);
    if (source.kind === "attendance") {
      const threshold = toNumber(source.thresholdHours) || 6;
      const result = await db.query(
        `SELECT COUNT(*) FILTER (WHERE hours > $3) AS fulltime,
                COUNT(*) FILTER (WHERE hours > 0 AND hours <= $3) AS parttime,
                COUNT(*) FILTER (WHERE hours > 0) AS present
           FROM (SELECT employee_code, SUM(work_hours) AS hours
                   FROM attendance_entries
                  WHERE project_id = $1 AND work_date = $2 AND is_valid = TRUE
                  GROUP BY employee_code) s`,
        [projectId, reportDate, threshold],
      );
      const row = result.rows[0] || {};
      const mode = source.mode === "parttime" ? "parttime" : source.mode === "present" ? "present" : "fulltime";
      return { today: Number(row[mode] || 0), auto: true };
    }
    if (source.kind === "equipment") {
      const assetPatterns = Array.isArray(source.assetDeviceTypeLike) ? source.assetDeviceTypeLike.filter(Boolean) : [];
      const extPatterns = Array.isArray(source.externalTypeLike) ? source.externalTypeLike.filter(Boolean) : [];
      let count = 0;
      if (assetPatterns.length) {
        const result = await db.query(
          `SELECT COUNT(*)::int AS c FROM assets
            WHERE current_project_id = $1 AND device_type ILIKE ANY($2)
              ${source.status === "all" ? "" : "AND status IN ('AVAILABLE','IN_USE')"}`,
          [projectId, assetPatterns],
        );
        count += Number(result.rows[0]?.c || 0);
      }
      if (extPatterns.length) {
        // Rented/borrowed equipment often leaves equipment_type blank and carries
        // the description in name/batch_name, so match all three text fields.
        const result = await db.query(
          `SELECT COALESCE(SUM(quantity), 0)::int AS c FROM project_external_equipment
            WHERE project_id = $1 AND status = 'IN_USE'
              AND (equipment_type ILIKE ANY($2) OR name ILIKE ANY($2) OR batch_name ILIKE ANY($2))`,
          [projectId, extPatterns],
        );
        count += Number(result.rows[0]?.c || 0);
      }
      return { today: count, auto: true };
    }
    if (source.kind === "production") {
      const lines = Array.isArray(source.lines) ? source.lines.filter((line) => line && line.taskId) : [];
      if (!lines.length) return { today: 0, total: 0, auto: true };
      const taskIds = lines.map((line) => String(line.taskId));
      // Use the same "effective daily" logic as listProjectTasks: daily output is
      // primarily logged in attendance_entries (per-person quantity); confirmed
      // task_production_entries with a saved daily-progress override wins when present.
      const result = await db.query(
        `WITH attendance_daily AS (
           SELECT work_task_id AS task_id, work_date, COALESCE(SUM(quantity), 0)::numeric AS quantity
             FROM attendance_entries
            WHERE project_id = $1 AND is_valid = TRUE AND work_task_id = ANY($3::uuid[])
              AND quantity > 0 AND COALESCE(source, 'attendance') <> 'progress_update'
            GROUP BY work_task_id, work_date
         ),
         production_daily AS (
           SELECT task_id, work_date, COALESCE(SUM(quantity), 0)::numeric AS quantity,
                  BOOL_OR(source = 'daily_progress' OR source_key LIKE 'daily-progress:%') AS has_daily_saved
             FROM task_production_entries
            WHERE project_id = $1 AND status = 'confirmed' AND task_id = ANY($3::uuid[])
            GROUP BY task_id, work_date
         ),
         effective_daily AS (
           SELECT COALESCE(a.task_id, p.task_id) AS task_id,
                  COALESCE(a.work_date, p.work_date) AS work_date,
                  CASE
                    WHEN COALESCE(p.has_daily_saved, FALSE) THEN COALESCE(p.quantity, 0)
                    WHEN COALESCE(a.quantity, 0) > 0 THEN a.quantity
                    ELSE COALESCE(p.quantity, 0)
                  END::numeric AS quantity
             FROM attendance_daily a
             FULL JOIN production_daily p ON p.task_id = a.task_id AND p.work_date = a.work_date
         )
         SELECT task_id::text AS task_id,
                COALESCE(SUM(quantity) FILTER (WHERE work_date = $2), 0)::numeric AS today,
                COALESCE(SUM(quantity) FILTER (WHERE work_date <= $2), 0)::numeric AS total
           FROM effective_daily
          GROUP BY task_id`,
        [projectId, reportDate, taskIds],
      );
      const map = new Map(result.rows.map((r) => [String(r.task_id), r]));
      let today = 0;
      let total = 0;
      for (const line of lines) {
        const mult = toNumber(line.multiplier) || 1;
        const rec = map.get(String(line.taskId)) || {};
        today += toNumber(rec.today) * mult;
        total += toNumber(rec.total) * mult;
      }
      const out = { today, total, auto: true };
      if (field.type === "progress") {
        let plan = toNumber(source.planOverride);
        if (source.planFromTaskVolume) {
          const planResult = await db.query(`SELECT id::text AS id, work_volume FROM project_tasks WHERE id = ANY($1::uuid[])`, [taskIds]);
          const planMap = new Map(planResult.rows.map((r) => [String(r.id), toNumber(r.work_volume)]));
          plan = lines.reduce((sum, line) => sum + (planMap.get(String(line.taskId)) || 0) * (toNumber(line.multiplier) || 1), 0);
        }
        out.plan = plan;
        out.percent = plan > 0 ? Number(((total / plan) * 100).toFixed(1)) : null;
      }
      return out;
    }
    return null;
  }

  // Compute every auto field for the report form; auto-source errors fall back to manual.
  async function computeAutoValues(template, projectId, reportDate, db) {
    const fields = reportAutoFields(template);
    const values = {};
    await Promise.all(fields.map(async (field) => {
      try {
        const value = await computeAutoField(field, projectId, reportDate, db);
        if (value) values[field.key] = value;
      } catch (_) { /* ignore: leave field manual */ }
    }));
    return values;
  }

  async function buildReportForm(workItemOrId, db = pool) {
    const row = typeof workItemOrId === "string" ? await getWorkItemRow(workItemOrId, db) : workItemOrId;
    if (!row) throw createHttpError("Không tìm thấy đầu việc.", 404);
    const template = await resolveReportTemplate(row, db);
    if (!template) return { available: false };
    const reportDate = reportDateOf(row);
    const [cumulative, autoValues] = await Promise.all([
      reportCumulativeBaseline(row, template, reportDate, db),
      computeAutoValues(template, row.project_id, reportDate, db),
    ]);
    return {
      available: true,
      templateId: template.id,
      templateName: template.name,
      workType: template.work_type,
      projectName: row.project_name || "",
      projectCode: row.project_code || "",
      reportDate,
      fields: reportFieldList(template),
      cumulative,
      autoValues,
    };
  }

  async function getReportForm(id, actor) {
    const row = await getWorkItemRow(id);
    if (!row) throw createHttpError("Không tìm thấy đầu việc.", 404);
    if (!await canAccessWorkItem(actor, row)) throw createHttpError("Bạn không có quyền xem báo cáo này.", 403);
    return buildReportForm(row);
  }

  function formatReportNumber(value) {
    const num = toNumber(value);
    return Number.isInteger(num) ? num.toLocaleString("vi-VN") : String(num);
  }

  // Compose the canonical result_summary text from structured metrics so every
  // existing view / PDF / notification keeps working unchanged.
  function composeReportSummary(template, payload, ctx = {}) {
    const metrics = payload?.metrics || {};
    const notes = payload?.notes || {};
    const [y, m, d] = String(ctx.reportDate || "").split("-");
    const dateLabel = y ? `${d}/${m}/${y}` : "";
    const projectLabel = ctx.projectCode || ctx.projectName || "";
    const lines = [`Báo cáo công việc dự án ${projectLabel} ngày ${dateLabel}:`];
    let currentGroup = null;
    for (const field of reportFieldList(template)) {
      if (!field || !field.key) continue;
      if (field.type === "section") {
        currentGroup = field.label || "";
        lines.push(`- ${currentGroup}:`);
        continue;
      }
      if (field.group && field.group !== currentGroup && !reportFieldList(template).some((f) => f.type === "section" && f.label === field.group)) {
        currentGroup = field.group;
        lines.push(`- ${currentGroup}:`);
      }
      const unit = field.unit ? ` ${field.unit}` : "";
      if (field.type === "number") {
        const cell = metrics[field.key] || {};
        if (field.cumulative) {
          lines.push(`+ ${field.label} hôm nay: ${formatReportNumber(cell.today)}${unit}`);
          lines.push(`+ ${field.label} luỹ kế: ${formatReportNumber(cell.total)}${unit}`);
        } else {
          lines.push(`+ ${field.label}: ${formatReportNumber(cell.today)}${unit}`);
        }
      } else if (field.type === "progress") {
        const cell = metrics[field.key] || {};
        const planPart = cell.plan ? ` / KH ${formatReportNumber(cell.plan)}${unit}` : "";
        const pctPart = cell.percent != null ? ` = ${cell.percent}%` : "";
        lines.push(`+ ${field.label} hôm nay: ${formatReportNumber(cell.today)}${unit}`);
        lines.push(`+ ${field.label} luỹ kế: ${formatReportNumber(cell.total)}${unit}${planPart}${pctPart}`);
      } else if (field.type === "issue-list") {
        const pairs = Array.isArray(notes[field.key]) ? notes[field.key] : [];
        lines.push(`- ${field.label}:`);
        if (!pairs.length) {
          lines.push(`+ Không`);
        } else {
          pairs.forEach((pair, index) => {
            const difficulty = cleanText(pair?.difficulty) || "(chưa nêu)";
            const proposal = cleanText(pair?.proposal);
            lines.push(`+ Khó khăn ${index + 1}: ${difficulty}${proposal ? ` | Đề xuất: ${proposal}` : ""}`);
          });
        }
      } else if (field.type === "text") {
        const text = cleanText(notes[field.key]);
        lines.push(`- ${field.label}: ${text || "Không"}`);
      }
    }
    const extra = cleanText(payload?.extraNote);
    if (extra) lines.push(`- Ghi chú thêm: ${extra}`);
    return lines.join("\n");
  }

  // Normalize + validate a client-submitted structured payload against the template.
  // Auto fields fall back to server-computed autoValues when the leader left them blank,
  // but the leader's edited value always wins.
  function normalizeReportPayload(template, rawPayload, options = {}) {
    const cumulative = options.cumulative || {};
    const autoValues = options.autoValues || {};
    const raw = rawPayload && typeof rawPayload === "object" ? rawPayload : {};
    const rawMetrics = raw.metrics && typeof raw.metrics === "object" ? raw.metrics : {};
    const rawNotes = raw.notes && typeof raw.notes === "object" ? raw.notes : {};
    const pickNum = (clientVal, autoVal) => (clientVal == null || clientVal === "" ? toNumber(autoVal) : Math.max(0, toNumber(clientVal)));
    const metrics = {};
    for (const field of reportMetricFields(template)) {
      const cell = rawMetrics[field.key] || {};
      const auto = autoValues[field.key] || {};
      const isAuto = reportSourceOf(field).kind !== "manual";
      if (field.type === "progress") {
        const today = pickNum(cell.today, auto.today);
        const total = pickNum(cell.total, auto.total);
        const plan = cell.plan == null || cell.plan === "" ? toNumber(auto.plan) : Math.max(0, toNumber(cell.plan));
        const percent = plan > 0 ? Number(((total / plan) * 100).toFixed(1)) : null;
        metrics[field.key] = { today, total, plan, percent, auto: isAuto };
      } else if (field.cumulative) {
        const today = pickNum(cell.today, auto.today);
        const fallbackTotal = isAuto && auto.total != null ? toNumber(auto.total) : toNumber(cumulative[field.key]) + today;
        const total = cell.total == null || cell.total === "" ? fallbackTotal : Math.max(0, toNumber(cell.total));
        metrics[field.key] = isAuto ? { today, total, auto: true } : { today, total };
      } else {
        const today = pickNum(cell.today, auto.today);
        metrics[field.key] = isAuto ? { today, auto: true } : { today };
      }
    }
    const notes = {};
    for (const field of reportFieldList(template)) {
      if (!field?.key) continue;
      if (field.type === "text") {
        notes[field.key] = cleanText(rawNotes[field.key]);
      } else if (field.type === "issue-list") {
        const rawPairs = Array.isArray(rawNotes[field.key]) ? rawNotes[field.key] : [];
        notes[field.key] = rawPairs
          .map((pair) => ({ difficulty: cleanText(pair?.difficulty), proposal: cleanText(pair?.proposal) }))
          .filter((pair) => pair.difficulty || pair.proposal);
      }
    }
    return { templateId: template.id, metrics, notes, extraNote: cleanText(raw.extraNote) };
  }

  async function listReportFieldTemplates(actor, filters = {}) {
    if (!await canCreateRoot(actor)) throw createHttpError("Bạn không có quyền xem cấu hình biểu mẫu báo cáo.", 403);
    const params = [];
    let where = "";
    if (filters.projectId) {
      params.push(filters.projectId);
      where = `WHERE project_id = $1 OR project_id IS NULL`;
    }
    const result = await pool.query(
      `SELECT * FROM operational_report_field_templates ${where}
        ORDER BY (project_id IS NULL) DESC, work_type, name`,
      params,
    );
    const visible = [];
    for (const row of result.rows) {
      if (ROOT_CREATOR_ROLES.has(roleOf(actor)) || !row.project_id || (await getProjectAccess(row.project_id, actor)).role === "manager") visible.push(row);
    }
    return visible;
  }

  function sanitizeStringList(value) {
    if (!Array.isArray(value)) return [];
    return value.map((item) => cleanText(item)).filter(Boolean);
  }

  function sanitizeReportSource(rawSource, fieldType) {
    const source = rawSource && typeof rawSource === "object" ? rawSource : {};
    const kind = ["attendance", "equipment", "production"].includes(source.kind) ? source.kind : "manual";
    if (kind === "attendance") {
      const mode = ["fulltime", "parttime", "present"].includes(source.mode) ? source.mode : "fulltime";
      const thresholdHours = toNumber(source.thresholdHours) || 6;
      return { kind, mode, thresholdHours };
    }
    if (kind === "equipment") {
      const clean = { kind, assetDeviceTypeLike: sanitizeStringList(source.assetDeviceTypeLike), externalTypeLike: sanitizeStringList(source.externalTypeLike) };
      if (source.status === "all") clean.status = "all";
      return clean;
    }
    if (kind === "production") {
      const lines = (Array.isArray(source.lines) ? source.lines : [])
        .map((line) => ({ taskId: cleanText(line?.taskId), multiplier: toNumber(line?.multiplier) || 1 }))
        .filter((line) => line.taskId);
      const clean = { kind, lines };
      if (fieldType === "progress") {
        clean.planFromTaskVolume = source.planFromTaskVolume !== false;
        if (source.planOverride != null && source.planOverride !== "") clean.planOverride = Math.max(0, toNumber(source.planOverride));
      }
      return clean;
    }
    return { kind: "manual" };
  }

  function validateReportFields(fields) {
    if (!Array.isArray(fields)) throw createHttpError("Danh sách đầu mục không hợp lệ.");
    const seen = new Set();
    const clean = [];
    for (const field of fields) {
      if (!field || typeof field !== "object") continue;
      const type = ["number", "text", "section", "progress", "issue-list"].includes(field.type) ? field.type : "text";
      const key = cleanText(field.key);
      const label = cleanText(field.label);
      if (!key || !label) throw createHttpError("Mỗi đầu mục cần có key và nhãn.");
      if (seen.has(key)) throw createHttpError(`Trùng key đầu mục: ${key}`);
      seen.add(key);
      const entry = { key, type, label };
      if (field.group) entry.group = cleanText(field.group);
      if (field.unit) entry.unit = cleanText(field.unit);
      if (type === "number" && field.cumulative) entry.cumulative = true;
      if (type === "number" || type === "progress") {
        const source = sanitizeReportSource(field.source, type);
        if (source.kind !== "manual") entry.source = source;
      }
      clean.push(entry);
    }
    return clean;
  }

  async function upsertReportFieldTemplate(payload = {}, actor) {
    assertOperationalActive();
    if (!await canCreateRoot(actor)) throw createHttpError("Bạn không có quyền cấu hình biểu mẫu báo cáo.", 403);
    const name = cleanText(payload.name);
    if (!name) throw createHttpError("Vui lòng nhập tên biểu mẫu.");
    const workType = ["daily_report", "weekly_report"].includes(payload.workType) ? payload.workType : "daily_report";
    const projectId = payload.projectId ? cleanText(payload.projectId) : null;
    if (!ROOT_CREATOR_ROLES.has(roleOf(actor))) {
      await assertProjectCreatorAccess(actor, projectId);
      if (payload.id) {
        const old = await pool.query("SELECT project_id FROM operational_report_field_templates WHERE id=$1", [payload.id]);
        if (!old.rowCount) throw createHttpError("Không tìm thấy biểu mẫu.", 404);
        await assertProjectCreatorAccess(actor, old.rows[0].project_id);
      }
    }
    const fields = validateReportFields(payload.fields);
    const active = payload.active !== false;
    const fieldsJson = JSON.stringify(fields);
    if (payload.id) {
      const result = await pool.query(
        `UPDATE operational_report_field_templates
            SET name = $2, work_type = $3, project_id = $4, fields = $5::jsonb,
                active = $6, updated_by = $7, updated_at = NOW()
          WHERE id = $1 RETURNING *`,
        [payload.id, name, workType, projectId, fieldsJson, active, actor.id],
      );
      if (!result.rowCount) throw createHttpError("Không tìm thấy biểu mẫu.", 404);
      return result.rows[0];
    }
    const result = await pool.query(
      `INSERT INTO operational_report_field_templates
         (id, name, work_type, project_id, fields, active, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$7) RETURNING *`,
      [randomUUID(), name, workType, projectId, fieldsJson, active, actor.id],
    );
    return result.rows[0];
  }

  async function deleteReportFieldTemplate(id, actor) {
    assertOperationalActive();
    if (!await canCreateRoot(actor)) throw createHttpError("Bạn không có quyền xoá biểu mẫu báo cáo.", 403);
    if (!ROOT_CREATOR_ROLES.has(roleOf(actor))) {
      const old = await pool.query("SELECT project_id FROM operational_report_field_templates WHERE id=$1", [id]);
      if (!old.rowCount) throw createHttpError("Không tìm thấy biểu mẫu.", 404);
      await assertProjectCreatorAccess(actor, old.rows[0].project_id);
    }
    const result = await pool.query("DELETE FROM operational_report_field_templates WHERE id = $1 RETURNING id", [id]);
    if (!result.rowCount) throw createHttpError("Không tìm thấy biểu mẫu.", 404);
    return { id };
  }

  async function attachFile(workItemId, attachmentId, purpose, actor) {
    assertOperationalActive();
    const row = await getWorkItemRow(workItemId);
    if (!row) throw createHttpError("Không tìm thấy đầu việc.", 404);
    if (!await canAccessWorkItem(actor, row, { write: true })) throw createHttpError("Bạn không có quyền đính kèm file cho đầu việc này.", 403);
    const normalizedPurpose = ["source", "result", "discussion"].includes(purpose) ? purpose : "source";
    if (normalizedPurpose === "result" && !rowAssigneeIds(row).includes(actorId(actor))) throw createHttpError("Chỉ người nhận được tải minh chứng kết quả.", 403);
    await attachExistingFiles(pool, workItemId, [attachmentId], normalizedPurpose, actor);
    await addEvent(pool, workItemId, "attachment_added", actor, row.status, row.status, "", { attachmentId, purpose: normalizedPurpose });
    return listAttachments(workItemId);
  }

  async function addComment(workItemId, actor, payload = {}) {
    assertOperationalActive();
    const row = await getWorkItemRow(workItemId);
    if (!row) throw createHttpError("Không tìm thấy đầu việc.", 404);
    if (!await canAccessWorkItem(actor, row)) throw createHttpError("Bạn không có quyền trao đổi trong đầu việc này.", 403);
    const note = cleanText(payload.note);
    if (!note) throw createHttpError("Vui lòng nhập nội dung trao đổi.");
    const eventId = await addEvent(pool, workItemId, "comment", actor, row.status, row.status, note);
    const recipients = [row.assigner_id, ...rowAssigneeIds(row)]
      .filter((id) => String(id || "") !== actorId(actor));
    await safeNotify({
      title: "Có trao đổi mới trong đầu việc",
      body: `${row.code}: ${row.title}`,
      scope: "personal",
      projectId: row.project_id,
      priority: "normal",
      link: `#/work-items/${workItemId}`,
      source: "system",
      metadata: { workItemId, actionLabel: "Mở trao đổi", eventType: "work.comment" },
      dedupeKey: `work:${workItemId}:comment:${eventId}`,
    }, recipients);
    return listEvents(workItemId);
  }

  async function canAccessAttachment(attachmentId, actor) {
    const result = await pool.query(
      `${WORK_ITEM_SELECT}
       JOIN operational_work_item_attachments link ON link.work_item_id = wi.id
       WHERE link.attachment_id = $1`,
      [attachmentId],
    );
    if (!result.rowCount) return null;
    return canAccessWorkItem(actor, result.rows[0]);
  }

  // ---- Per-project report generation schedule (opt-in, admin-configurable) ---

  function mapWorkTemplate(row) {
    return {
      id: row.id,
      scopeType: row.scope_type,
      projectId: row.project_id,
      projectName: row.project_name || "",
      code: row.code,
      title: row.title,
      workType: row.work_type,
      recurrenceType: row.recurrence_type,
      generationTime: String(row.generation_time || "").slice(0, 5),
      dueTime: String(row.due_time || "").slice(0, 5),
      dueOffsetDays: Number(row.due_offset_days || 0),
      weekDay: row.week_day,
      weekDays: Array.isArray(row.week_days) ? row.week_days : [],
      priority: row.priority,
      evidenceRequired: row.evidence_required,
      active: row.active,
    };
  }

  function sanitizeTime(value, fallback) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(cleanText(value));
    if (!match) return fallback;
    const h = Math.min(23, Math.max(0, Number(match[1])));
    return `${String(h).padStart(2, "0")}:${match[2]}`;
  }

  function sanitizeWeekDays(value, workType) {
    const days = [...new Set((Array.isArray(value) ? value : []).map((d) => Number(d)).filter((d) => d >= 1 && d <= 7))].sort((a, b) => a - b);
    if (days.length) return days;
    return workType === "weekly_report" ? [5] : [1, 2, 3, 4, 5];
  }

  async function listTemplates(actor, filters = {}) {
    if (!await canCreateRoot(actor)) throw createHttpError("Bạn không có quyền xem lịch báo cáo.", 403);
    const params = [];
    let where = "WHERE t.work_type IN ('daily_report','weekly_report')";
    if (filters.projectId) { params.push(filters.projectId); where += ` AND t.project_id = $${params.length}`; }
    const result = await pool.query(
      `SELECT t.*, p.name AS project_name FROM operational_work_templates t
         LEFT JOIN projects p ON p.id = t.project_id
         ${where}
        ORDER BY p.name, t.work_type`,
      params,
    );
    const visible = [];
    for (const row of result.rows) {
      if (isPrivileged(actor) || (await getProjectAccess(row.project_id, actor)).role === "manager") visible.push(row);
    }
    return visible.map(mapWorkTemplate);
  }

  async function upsertTemplate(payload = {}, actor, id = "") {
    assertOperationalActive();
    if (!await canCreateRoot(actor)) throw createHttpError("Bạn không có quyền cấu hình lịch báo cáo.", 403);
    const projectId = cleanText(payload.projectId);
    if (!projectId) throw createHttpError("Vui lòng chọn dự án cho lịch báo cáo.");
    await assertProjectCreatorAccess(actor, projectId);
    const workType = ["daily_report", "weekly_report"].includes(payload.workType) ? payload.workType : "daily_report";
    const isWeekly = workType === "weekly_report";
    const generationTime = sanitizeTime(payload.generationTime, "16:45");
    const dueTime = sanitizeTime(payload.dueTime, "23:59");
    const dueOffsetDays = Math.min(7, Math.max(0, Number(payload.dueOffsetDays) || 0));
    const weekDays = sanitizeWeekDays(payload.weekDays, workType);
    const active = payload.active !== false;
    const evidenceRequired = !!payload.evidenceRequired;
    const priority = PRIORITIES.has(payload.priority) ? payload.priority : "normal";
    const recurrenceType = isWeekly ? "weekly" : "daily";
    const weekDay = weekDays[0] || (isWeekly ? 5 : 1);
    const code = isWeekly ? "WEEKLY_REPORT" : "DAILY_REPORT";
    const title = isWeekly ? "Báo cáo tuần dự án" : "Báo cáo ngày dự án";
    const description = isWeekly ? "Báo cáo tuần tự tạo theo lịch." : "Báo cáo ngày tự tạo theo lịch.";
    const expectedOutput = isWeekly ? "Đánh giá tuần, hành động khắc phục, kế hoạch tuần tiếp theo." : "Nhận xét, vướng mắc, hành động xử lý và kế hoạch ngày tiếp theo.";
    if (id) {
      const previous = await pool.query("SELECT project_id FROM operational_work_templates WHERE id=$1", [id]);
      if (!previous.rowCount) throw createHttpError("Không tìm thấy lịch báo cáo.", 404);
      await assertProjectCreatorAccess(actor, previous.rows[0].project_id);
      const result = await pool.query(
        `UPDATE operational_work_templates
            SET work_type=$2, recurrence_type=$3, generation_time=$4, due_time=$5,
                week_day=$6, week_days=$7, priority=$8, evidence_required=$9, active=$10,
                due_offset_days=$12, updated_by=$11, updated_at=NOW()
          WHERE id=$1 RETURNING *, (SELECT name FROM projects WHERE id=operational_work_templates.project_id) AS project_name`,
        [id, workType, recurrenceType, generationTime, dueTime, weekDay, weekDays, priority, evidenceRequired, active, actor.id, dueOffsetDays],
      );
      if (!result.rowCount) throw createHttpError("Không tìm thấy lịch báo cáo.", 404);
      return mapWorkTemplate(result.rows[0]);
    }
    const result = await pool.query(
      `INSERT INTO operational_work_templates
         (id, scope_type, project_id, code, title, description, expected_output, work_type,
          recurrence_type, generation_time, due_time, week_day, week_days, priority,
          evidence_required, active, due_offset_days, created_by, updated_by)
       VALUES ($1,'project',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$17,$16,$16)
       ON CONFLICT (project_id, code) DO UPDATE SET
         work_type=EXCLUDED.work_type, recurrence_type=EXCLUDED.recurrence_type,
         generation_time=EXCLUDED.generation_time, due_time=EXCLUDED.due_time,
         week_day=EXCLUDED.week_day, week_days=EXCLUDED.week_days, priority=EXCLUDED.priority,
         evidence_required=EXCLUDED.evidence_required, active=EXCLUDED.active,
         due_offset_days=EXCLUDED.due_offset_days, updated_by=EXCLUDED.updated_by, updated_at=NOW()
       RETURNING *, (SELECT name FROM projects WHERE id=operational_work_templates.project_id) AS project_name`,
      [randomUUID(), projectId, code, title, description, expectedOutput, workType, recurrenceType,
        generationTime, dueTime, weekDay, weekDays, priority, evidenceRequired, active, actor.id, dueOffsetDays],
    );
    return mapWorkTemplate(result.rows[0]);
  }

  async function deleteTemplate(id, actor) {
    assertOperationalActive();
    if (!await canCreateRoot(actor)) throw createHttpError("Bạn không có quyền xoá lịch báo cáo.", 403);
    const row = await pool.query("SELECT project_id FROM operational_work_templates WHERE id=$1", [id]);
    if (!row.rowCount) throw createHttpError("Không tìm thấy lịch báo cáo.", 404);
    await assertProjectCreatorAccess(actor, row.rows[0].project_id);
    await pool.query("DELETE FROM operational_work_templates WHERE id=$1", [id]);
    return { id };
  }

  // Opt-in: only projects with an active schedule row in operational_work_templates
  // get auto-generated reports. Time / weekdays / deadline come from that row.
  async function materializeRecurringWork(now = new Date()) {
    // Tạm ngưng: trả 0 NGAY, trước mọi truy vấn template/recipient và trước khi
    // mở transaction — không đọc, không ghi, không phát thông báo.
    if (isOperationalCenterPaused()) return { created: 0, skipped: 0, configurationErrors: 0 };
    const local = vietnamParts(now);
    const templates = await pool.query(
      `SELECT t.*, p.name AS project_name
         FROM operational_work_templates t
         JOIN projects p ON p.id = t.project_id
        WHERE t.active AND t.work_type IN ('daily_report','weekly_report')
          AND p.completed = FALSE AND p.status <> 'completed'`,
    );
    let created = 0;
    let skipped = 0;
    let configurationErrors = 0;
    const todayWeekday = isoWeekday(local.date); // 1=Mon..7=Sun
    const [reportYear, reportMonth, reportDay] = local.date.split("-");
    const displayDate = `${reportDay}/${reportMonth}/${reportYear}`;
    for (const tpl of templates.rows) {
      const isWeekly = tpl.work_type === "weekly_report";
      const generationTime = String(tpl.generation_time || "16:45").slice(0, 5);
      if (local.time < generationTime) continue;
      const days = Array.isArray(tpl.week_days) && tpl.week_days.length
        ? tpl.week_days
        : (isWeekly ? [tpl.week_day || 5] : [1, 2, 3, 4, 5]);
      if (!days.includes(todayWeekday)) continue;
      let recipients;
      try {
        recipients = await resolveProjectRecipients(tpl.project_id);
      } catch (error) {
        configurationErrors += 1;
        console.warn(`[project-service] report schedule skipped for ${tpl.project_id}: ${error.message}`);
        continue;
      }
      const recurrenceKey = isWeekly ? `week:${isoWeekMonday(local.date)}` : local.date;
      const assigneeIds = isWeekly ? [recipients.manager.id, recipients.leader.id] : [recipients.leader.id];
      const title = isWeekly
        ? `Báo cáo tuần của dự án ${tpl.project_name} - ${local.date}`
        : `Báo cáo ngày ${displayDate} của dự án ${tpl.project_name}`;
      const description = isWeekly
        ? "Tổng hợp biến động nhân sự, sản lượng, tiến độ, năng suất, milestone, nghiệm thu và rủi ro trong tuần."
        : `PM: ${recipients.manager.full_name} · Leader: ${recipients.leader.full_name}\nRà soát nhân sự, sản lượng, năng suất, đầu việc chậm, thiết bị và vướng mắc trong ngày.`;
      const expectedOutput = isWeekly
        ? "Bổ sung đánh giá tuần, hành động khắc phục, kế hoạch tuần tiếp theo và file báo cáo."
        : "Bổ sung nhận xét, vướng mắc, hành động xử lý và kế hoạch ngày tiếp theo.";
      const dueTime = String(tpl.due_time || "23:59").slice(0, 5);
      const dueDate = addDateDays(local.date, tpl.due_offset_days || 0);
      const client = await pool.connect();
      let createdRow = null;
      try {
        await client.query("BEGIN");
        createdRow = await createSingleWorkItem({
          projectId: tpl.project_id,
          recurrenceKey,
          workType: tpl.work_type,
          title,
          description,
          expectedOutput,
          sourceType: "system",
          sourceReference: tpl.code,
          priority: PRIORITIES.has(tpl.priority) ? tpl.priority : "normal",
          assigneeIds,
          startAt: localTimestamp(local.date, generationTime),
          dueAt: localTimestamp(dueDate, dueTime),
          evidenceRequired: tpl.evidence_required,
        }, null, { db: client, system: true });
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        skipped += 1;
        if (error.code !== "23505") console.warn(`[project-service] recurring work skipped: ${error.message}`);
      } finally {
        client.release();
      }
      if (createdRow) {
        const hydrated = await getWorkItemRow(createdRow.id);
        await notifyAssigned(hydrated, assigneeIds, isWeekly ? `Nhắc báo cáo tuần lúc ${generationTime}` : `Nhắc báo cáo ngày lúc ${generationTime}`);
        created += 1;
      }
    }
    return { created, skipped, configurationErrors };
  }

  async function scanReminders(now = new Date()) {
    // Tạm ngưng: không quét đầu việc đến hạn, không gửi nhắc việc.
    if (isOperationalCenterPaused()) return { created: 0, skipped: 0, recipients: 0 };
    const rows = await pool.query(
      `${WORK_ITEM_SELECT}
       WHERE wi.status = ANY($1::text[]) AND wi.origin = 'manual' AND wi.due_at <= $2`,
      [OPEN_STATUSES, now],
    );
    const stats = { created: 0, skipped: 0, recipients: 0 };
    async function send(row) {
      const result = await safeNotify({
        title: "Đầu việc đã đến hạn",
        body: `${row.code}: ${row.title}`,
        scope: "personal",
        projectId: row.project_id,
        priority: "urgent",
        link: `#/work-items/${row.id}`,
        source: "system",
        metadata: { workItemId: row.id, actionLabel: "Mở đầu việc", reminderStage: "due" },
        dedupeKey: `work:${row.id}:reminder:due`,
      }, rowAssigneeIds(row));
      if (result.id) stats.created += 1;
      else stats.skipped += 1;
      stats.recipients += result.recipients || 0;
    }
    for (const row of rows.rows) await send(row);
    return stats;
  }

  async function scan(now = new Date()) {
    // Tạm ngưng: worker vẫn được gọi (dùng chung với scan deadline/champion),
    // nhưng phần đầu việc định kỳ + nhắc việc trả rỗng và KHÔNG chạm DB.
    if (isOperationalCenterPaused()) return emptyScanResult();
    const materialized = await materializeRecurringWork(now);
    const reminders = await scanReminders(now);
    return { materialized, reminders };
  }

  async function listOperationAlerts(actor = null) {
    const params = [OPEN_STATUSES];
    let access = "";
    if (actor && !isPrivileged(actor)) {
      params.push(actorId(actor));
      access = ` AND (wi.assigner_id = $2 OR EXISTS (SELECT 1 FROM operational_work_assignees visible WHERE visible.work_item_id = wi.id AND visible.user_id = $2))`;
    }
    const result = await pool.query(
      `${WORK_ITEM_SELECT} WHERE wi.status = ANY($1::text[])
         AND (wi.project_id IS NULL
              OR NOT (COALESCE(NULLIF(p.status, ''), 'active') = 'completed' OR COALESCE(p.completed, FALSE)))${access}`,
      params,
    );
    const now = new Date();
    return result.rows.flatMap((row) => {
      const due = new Date(effectiveDueAt(row));
      const hours = (due - now) / 3600000;
      let severity = "LOW";
      let title = "";
      let message = "";
      if (row.status === "blocked") {
        severity = "HIGH";
        title = "Đầu việc đang vướng";
        message = row.blocker_reason || "Cần hỗ trợ xử lý vướng mắc.";
      } else if (hours < 0) {
        severity = "HIGH";
        title = "Đầu việc quá hạn";
        message = `Đã quá hạn ${Math.max(Math.floor(Math.abs(hours)), 1)} giờ.`;
      } else if (hours <= 24) {
        severity = "MEDIUM";
        title = "Đầu việc sắp đến hạn";
        message = `Còn ${Math.max(Math.ceil(hours), 1)} giờ.`;
      } else return [];
      return [{
        id: `work:${row.id}`,
        type: `WORK_${row.status.toUpperCase()}`,
        severity,
        priority: severity === "HIGH" ? 1 : 2,
        projectId: row.project_id || "",
        projectName: row.project_name || "Nội bộ phòng",
        category: "work-items",
        title: `${title}: ${row.title}`,
        message,
        status: row.status,
        dueAt: effectiveDueAt(row),
        overdue: hours < 0,
        actionLabel: "Mở Hộp việc",
        evidence: `${row.code} - ${rowAssignees(row).map((assignee) => assignee.name).join(", ") || "Chưa rõ người nhận"}`,
        link: `#/work-items/${row.id}`,
      }];
    });
  }

  async function projectWorkSummary(projectId, fromDate = "", toDate = "") {
    const params = [projectId];
    let range = "";
    if (fromDate && toDate) {
      params.push(fromDate, toDate);
      range = " AND wi.created_at::date BETWEEN $2::date AND $3::date";
    }
    const result = await pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status IN ('completed','approved'))::int AS completed,
              COUNT(*) FILTER (WHERE status = 'blocked')::int AS blocked,
              COUNT(*) FILTER (WHERE status NOT IN ('completed','approved','cancelled') AND due_at < NOW())::int AS overdue,
              COUNT(*) FILTER (WHERE submitted_at IS NOT NULL AND submitted_at <= due_at)::int AS submitted_on_time
         FROM operational_work_items wi
        WHERE project_id = $1${range}`,
      params,
    );
    const row = result.rows[0] || {};
    const total = Number(row.total || 0);
    return {
      total,
      approved: Number(row.completed || 0),
      completed: Number(row.completed || 0),
      awaitingApproval: 0,
      blocked: Number(row.blocked || 0),
      overdue: Number(row.overdue || 0),
      submittedOnTime: Number(row.submitted_on_time || 0),
      onTimeRate: total ? Number(((Number(row.submitted_on_time || 0) / total) * 100).toFixed(2)) : null,
    };
  }

  return {
    canAccessWorkItem,
    canAccessAttachment,
    createWorkItem,
    updateWorkItem,
    listWorkItems,
    getWorkItem,
    transition,
    getReportDraft,
    getReportForm,
    buildReportForm,
    composeReportSummary,
    normalizeReportPayload,
    listReportFieldTemplates,
    upsertReportFieldTemplate,
    deleteReportFieldTemplate,
    attachFile,
    addComment,
    listTemplates,
    upsertTemplate,
    deleteTemplate,
    scan,
    listOperationAlerts,
    projectWorkSummary,
  };
}

module.exports = { createOperationalWorkService };
