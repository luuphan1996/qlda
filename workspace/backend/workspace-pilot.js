const { randomUUID } = require("crypto");
const { createOpsBots, isBotEnabled, BOT_KEYS, BOT_LABELS } = require("./workspace-ops-bots");
const { createProgressBot } = require("./workspace-progress-bot");

const WORKSPACE_ID = "00000000-0000-4000-8000-000000000001";
const ADMIN_ROLES = new Set(["project-admin", "department-leadership"]);
const PROJECT_ROLES = new Set([
  "project-admin",
  "department-leadership",
  "project-manager",
  "project-leader",
  "project-support",
]);
// Bộ kênh chuẩn của mỗi dự án, đúng thứ tự hiện trong Trao đổi:
// Báo cáo (Leader báo tiến độ + thẻ bot) · Trao đổi chung · Nhận thiết bị (phiếu chuyển tự đăng)
// · Quản trị lãnh đạo (chỉ Admin/BLĐ và PM dự án).
const PROJECT_ROOMS = [
  { type: "work_group", key: "report", label: "Báo cáo" },
  { type: "project", key: "", label: "Trao đổi chung" },
  { type: "work_group", key: "equipment", label: "Nhận thiết bị" },
  { type: "work_group", key: "leadership", label: "Quản trị lãnh đạo" },
];
// Phòng nhóm việc cũ (trước 10/2026), gần như không dùng: phòng trống thì xóa, có tin thì lưu trữ.
const RETIRED_GROUPS = ["survey", "production", "qc", "handover"];
const LEADERSHIP_KEY = "leadership";
const isLeadershipRoom = (channel) => channel?.channel_type === "work_group" && channel?.work_group_key === LEADERSHIP_KEY;
// Kênh lãnh đạo: Admin/BLĐ hoặc PM phụ trách dự án (access.role "manager"; Admin là "privileged").
const canSeeLeadership = (user, access) => ADMIN_ROLES.has(user?.role_key) || access?.role === "manager";
// Giữ khớp CHECK trong 027_workspace_chat_reactions_tags.sql.
const REACTIONS = new Set(["👍", "✅", "❤️", "😄", "👀", "🙏", "🎉", "❗"]);
const LABELS = new Set([
  "quan-trong",
  "can-xu-ly",
  "quyet-dinh",
  "da-xong",
  "cau-hoi",
]);

// "#ten-the" đứng sau khoảng trắng/dấu câu. Ký tự trước là chữ, số hoặc "/"
// thì bỏ qua để không bắt nhầm anchor trong URL (vd "trang#muc", ".../#x").
function extractHashtags(body) {
  const tags = new Set();
  for (const match of String(body || "").matchAll(
    /(^|[^\p{L}\p{N}_&/])#([\p{L}\p{N}_-]{1,40})/gu,
  ))
    tags.add(match[2].normalize("NFC").toLowerCase());
  return [...tags].slice(0, 10);
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function text(value, max = 4000) {
  return String(value == null ? "" : value)
    .trim()
    .slice(0, max);
}

function uuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || ""),
  );
}

function publicMessage(row) {
  const recalled = row.status === "recalled";
  return {
    id: row.id,
    clientId: row.client_id,
    channelId: row.channel_id,
    parentMessageId: row.parent_message_id,
    actorId: row.actor_id,
    actorName: row.actor_name,
    body: recalled ? "Tin nhắn đã được thu hồi" : row.body,
    messageType: row.message_type,
    status: row.status,
    pinnedAt: row.pinned_at,
    editedAt: row.edited_at,
    createdAt: row.created_at,
    metadata: recalled ? {} : row.metadata || {},
    mentions: row.mentions || [],
    readCount: Number(row.read_count || 0),
    replyCount: Number(row.reply_count || 0),
    readByMe: Boolean(row.read_by_me),
    readers: row.recent_readers || [],
    recalledBy: recalled ? row.recalled_by_name || "" : "",
    attachments: recalled ? [] : row.attachments || [],
    reactions: recalled ? [] : row.reactions || [],
    tags: recalled ? [] : row.tags || [],
  };
}

// Cột tổng hợp cho một dòng tin `m`. $1 luôn là id người xem (tính "mine",
// "readByMe"); câu gọi đánh số các tham số còn lại từ $2.
const MESSAGE_VIEW_COLUMNS = `m.*,
  COALESCE((SELECT array_agg(mm.user_id) FROM workspace_message_mentions mm WHERE mm.message_id=m.id), '{}') AS mentions,
  (SELECT COUNT(*)::int FROM workspace_message_receipts r WHERE r.message_id=m.id AND r.user_id::text<>m.actor_id) AS read_count,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id',x.user_id,'name',x.name) ORDER BY x.read_at DESC)
    FROM (SELECT r.user_id,r.read_at,COALESCE(NULLIF(u.full_name,''),u.username) AS name
            FROM workspace_message_receipts r JOIN identity_users u ON u.id=r.user_id
           WHERE r.message_id=m.id AND r.user_id::text<>m.actor_id ORDER BY r.read_at DESC LIMIT 8) x),'[]'::jsonb) AS recent_readers,
  (SELECT COALESCE(NULLIF(u.full_name,''),u.username) FROM workspace_message_revisions rv JOIN identity_users u ON u.id::text=rv.actor_id
    WHERE rv.message_id=m.id AND rv.action='recall' AND m.status='recalled' ORDER BY rv.created_at DESC LIMIT 1) AS recalled_by_name,
  (SELECT COUNT(*)::int FROM workspace_messages reply WHERE reply.parent_message_id=m.id AND reply.status='active') AS reply_count,
  EXISTS(SELECT 1 FROM workspace_message_receipts rr WHERE rr.message_id=m.id AND rr.user_id=$1::uuid) AS read_by_me,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.original_name,'type',f.mime_type,'size',f.file_size,'url','/api/workspace/attachments/'||f.id||'/download') ORDER BY a.created_at)
    FROM workspace_message_attachments a JOIN file_attachments f ON f.id=a.attachment_id WHERE a.message_id=m.id),'[]'::jsonb) AS attachments,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('emoji',x.emoji,'count',x.cnt,'mine',x.mine,'names',x.names) ORDER BY x.first_at)
    FROM (SELECT rx.emoji, COUNT(*)::int AS cnt, bool_or(rx.user_id=$1::uuid) AS mine,
                 array_agg(COALESCE(NULLIF(u.full_name,''),u.username,'') ORDER BY rx.created_at) AS names,
                 MIN(rx.created_at) AS first_at
            FROM workspace_message_reactions rx LEFT JOIN identity_users u ON u.id=rx.user_id
           WHERE rx.message_id=m.id GROUP BY rx.emoji) x),'[]'::jsonb) AS reactions,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('tag',t.tag,'kind',t.kind) ORDER BY t.kind DESC,t.created_at)
    FROM workspace_message_tags t WHERE t.message_id=m.id),'[]'::jsonb) AS tags`;

// Ngày theo giờ Việt Nam (UTC+7): báo cáo gửi lúc 6h sáng không bị tính sang hôm trước.
function vietnamDate(now = Date.now()) {
  return new Date(now + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function publicChannel(row) {
  return {
    id: row.id,
    projectId: row.project_id,
    type: row.channel_type,
    name: row.channel_type === "direct" ? row.direct_peer?.name || row.name : row.name,
    workGroupKey: row.channel_type === "direct" ? "" : row.work_group_key,
    // Dự án đã hoàn thành: Trao đổi ẩn khỏi danh sách phòng (vẫn mở được từ hub dự án).
    projectCompleted: Boolean(row.project_completed),
    directPeer: row.direct_peer || null,
    description: row.description,
    isReadOnly: row.is_read_only,
    membershipMode: row.membership_mode || "open",
    memberRole: row.member_role || "",
    memberCount: Number(row.member_count || 0),
    canManage: Boolean(row.can_manage),
    status: row.status,
    unreadCount: Number(row.unread_count || 0),
    mentionCount: Number(row.mention_count || 0),
    muted: Boolean(row.muted),
    favorite: Boolean(row.favorite),
    hidden: Boolean(row.hidden),
    isSystem: row.created_by === "system",
    lastMessage: row.last_at
      ? {
          body:
            row.last_type === "message" && !row.last_body && row.last_has_files
              ? "📎 Tệp đính kèm"
              : String(row.last_body || "").slice(0, 140),
          actorName: row.last_actor || "",
          type: row.last_type,
          createdAt: row.last_at,
        }
      : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Nhóm tệp theo phần mở rộng, dùng chung cho lọc và đếm ở kho tệp.
const FILE_KIND_SQL = `CASE
  WHEN f.mime_type LIKE 'image/%' THEN 'image'
  WHEN lower(f.original_name) ~ '\\.pdf$' THEN 'pdf'
  WHEN lower(f.original_name) ~ '\\.(xls|xlsx|csv)$' THEN 'sheet'
  WHEN lower(f.original_name) ~ '\\.(doc|docx|txt|ppt|pptx)$' THEN 'document'
  WHEN lower(f.original_name) ~ '\\.(zip|rar|7z)$' THEN 'archive'
  ELSE 'other' END`;
const FILE_KINDS = new Set(["image", "pdf", "sheet", "document", "archive", "other"]);
const CHANNEL_ROLES = new Set(["manager", "member", "viewer"]);

function createWorkspacePilot({
  pool,
  getProjectAccess,
  readJson,
  sendJson,
  logAudit,
  operationalWork,
  handleEventStream,
  broadcastEvent,
  presence,
  saveAttachment,
  getAttachment,
  sendAttachment,
  listOperationsToday = null,
  getNonWorkingDaySet = null,
  // Hàm sản lượng của QLDA (server.js) để bot "Nhập tiến độ" ghi qua đúng nghiệp vụ.
  production = null,
}) {
  async function projectAccess(actor, projectId) {
    if (!projectId)
      return {
        view: PROJECT_ROLES.has(actor?.role_key),
        manage: ADMIN_ROLES.has(actor?.role_key),
        role: "department",
      };
    return getProjectAccess(projectId, actor);
  }

  // Quyết định quyền xem/ghi một kênh khi đã biết quyền dự án và vai trò trong kênh.
  // Dùng chung cho getChannel (một kênh) và listVisibleChannels (theo lô).
  function resolveChannelAccess(channel, actor, access, memberRole, options = {}) {
    if (!access?.view) return null;
    // Tin nhắn riêng: chỉ hai người trong cuộc, kể cả Admin/BLĐ cũng không đọc được.
    if (channel.channel_type === "direct") {
      if (!memberRole) return null;
      if (options.write && !PROJECT_ROLES.has(actor.role_key)) return null;
      return { ...channel, access, memberRole, canManage: false };
    }
    if (isLeadershipRoom(channel) && !canSeeLeadership(actor, access)) return null;
    const canManage =
      ADMIN_ROLES.has(actor.role_key) ||
      access.role === "manager" ||
      memberRole === "manager";
    if (channel.membership_mode === "restricted" && !memberRole && !canManage)
      return null;
    if (options.write) {
      if (memberRole === "viewer") return null;
      if (channel.is_read_only && !canManage) return null;
      if (!PROJECT_ROLES.has(actor.role_key)) return null;
    }
    return { ...channel, access, memberRole, canManage };
  }

  async function getChannel(channelId, actor, options = {}) {
    const result = await pool.query(
      "SELECT * FROM workspace_channels WHERE id=$1 AND workspace_id=$2 AND status='active'",
      [channelId, WORKSPACE_ID],
    );
    const channel = result.rows[0];
    if (!channel) return null;
    const access = await projectAccess(actor, channel.project_id);
    if (!access?.view) return null;
    const membership = await pool.query(
      "SELECT role FROM workspace_channel_members WHERE channel_id=$1 AND user_id=$2::uuid",
      [channel.id, actor.id],
    );
    return resolveChannelAccess(channel, actor, access, membership.rows[0]?.role || "", options);
  }

  async function addOutbox(
    client,
    eventType,
    aggregateType,
    aggregateId,
    payload,
  ) {
    await client.query(
      "INSERT INTO workspace_domain_outbox(id,event_type,aggregate_type,aggregate_id,payload) VALUES($1,$2,$3,$4,$5)",
      [randomUUID(), eventType, aggregateType, aggregateId, payload || {}],
    );
  }

  async function addActivity(
    client,
    actor,
    eventType,
    entityType,
    entityId,
    projectId,
    details = {},
  ) {
    await client.query(
      "INSERT INTO workspace_activity_events(id,workspace_id,project_id,actor_id,event_type,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [
        randomUUID(),
        WORKSPACE_ID,
        projectId || null,
        actor.id,
        eventType,
        entityType,
        entityId,
        details,
      ],
    );
  }

  async function listVisibleChannels(actor) {
    await ensureProjectChannels();
    const result = await pool.query(
      `SELECT c.*,
              (SELECT COUNT(*)::int FROM workspace_messages m
                 WHERE m.channel_id=c.id AND m.status='active' AND m.actor_id<>$2::text
                   AND NOT EXISTS(SELECT 1 FROM workspace_message_receipts r WHERE r.message_id=m.id AND r.user_id=$2::uuid)) AS unread_count,
              (SELECT COUNT(*)::int FROM workspace_messages m JOIN workspace_message_mentions mm ON mm.message_id=m.id AND mm.user_id=$2::uuid
                 WHERE m.channel_id=c.id AND m.status='active'
                   AND NOT EXISTS(SELECT 1 FROM workspace_message_receipts r WHERE r.message_id=m.id AND r.user_id=$2::uuid)) AS mention_count,
              last.body AS last_body, last.actor_name AS last_actor, last.message_type AS last_type, last.created_at AS last_at,
              EXISTS(SELECT 1 FROM workspace_message_attachments a WHERE a.message_id=last.id) AS last_has_files,
              COALESCE(pref.muted,FALSE) AS muted, COALESCE(pref.favorite,FALSE) AS favorite, COALESCE(pref.hidden,FALSE) AS hidden,
              mine.role AS my_member_role,
              CASE WHEN c.channel_type='direct' THEN
                (SELECT jsonb_build_object('id',u.id,'name',COALESCE(NULLIF(u.full_name,''),u.username))
                   FROM workspace_channel_members dm JOIN identity_users u ON u.id=dm.user_id
                  WHERE dm.channel_id=c.id AND dm.user_id<>$2::uuid LIMIT 1)
              END AS direct_peer,
              (SELECT COUNT(*)::int FROM workspace_channel_members cm WHERE cm.channel_id=c.id) AS member_count,
              (proj.status='completed' OR COALESCE((to_jsonb(proj)->>'completed')::boolean,FALSE)) AS project_completed
         FROM workspace_channels c
         LEFT JOIN projects proj ON proj.id=c.project_id
         LEFT JOIN workspace_channel_members mine ON mine.channel_id=c.id AND mine.user_id=$2::uuid
         LEFT JOIN LATERAL (SELECT id,body,actor_name,message_type,created_at FROM workspace_messages lm
                             WHERE lm.channel_id=c.id AND lm.status='active' ORDER BY lm.created_at DESC LIMIT 1) last ON TRUE
         LEFT JOIN workspace_channel_prefs pref ON pref.channel_id=c.id AND pref.user_id=$2::uuid
        WHERE c.workspace_id=$1 AND c.status='active'
        ORDER BY CASE c.channel_type WHEN 'announcement' THEN 0 WHEN 'department' THEN 1 WHEN 'project' THEN 2 ELSE 3 END, c.name`,
      [WORKSPACE_ID, actor.id],
    );
    // Mỗi dự án có nhiều kênh: chỉ hỏi quyền dự án một lần cho mỗi dự án.
    const accessByProject = new Map();
    const visible = [];
    for (const row of result.rows) {
      const key = row.project_id || "";
      if (!accessByProject.has(key))
        accessByProject.set(key, await projectAccess(actor, row.project_id));
      const allowed = resolveChannelAccess(row, actor, accessByProject.get(key), row.my_member_role || "");
      if (allowed)
        visible.push(
          publicChannel({
            ...row,
            member_role: allowed.memberRole,
            can_manage: allowed.canManage,
          }),
        );
    }
    return visible;
  }

  // Tạo bộ kênh chuẩn cho dự án còn chạy bằng một câu lệnh; dự án đã đủ kênh không bị ghi.
  // Dự án hoàn thành/lưu trữ không sinh kênh mới.
  let roomsMigrated = null;
  async function ensureProjectChannels() {
    const values = PROJECT_ROOMS.map((_, i) => `($${i * 3 + 2},$${i * 3 + 3},$${i * 3 + 4})`).join(",");
    await pool.query(
      `INSERT INTO workspace_channels(id,workspace_id,project_id,channel_type,name,work_group_key,description,created_by)
       SELECT gen_random_uuid(),$1,p.id,d.channel_type,p.name||' · '||d.label,d.work_group_key,d.label||' của dự án '||p.name,'system'
         FROM projects p
        CROSS JOIN (VALUES ${values}) AS d(channel_type,work_group_key,label)
        WHERE COALESCE(p.status,'') NOT IN ('archived','completed') AND NOT COALESCE((to_jsonb(p)->>'completed')::boolean,FALSE)
          AND NOT EXISTS(SELECT 1 FROM workspace_channels wc
                          WHERE wc.workspace_id=$1 AND wc.project_id=p.id
                            AND wc.channel_type=d.channel_type AND wc.work_group_key=d.work_group_key)
       ON CONFLICT(workspace_id,project_id,channel_type,work_group_key) DO NOTHING`,
      [WORKSPACE_ID, ...PROJECT_ROOMS.flatMap((r) => [r.type, r.key, r.label])],
    );
    roomsMigrated ||= migrateProjectRooms().catch((error) => {
      roomsMigrated = null;
      throw error;
    });
    await roomsMigrated;
  }

  // Một lần mỗi tiến trình (idempotent): bỏ phòng nhóm việc cũ và chuyển cấu hình bot
  // (cảnh báo dự án, nhắc báo cáo) từ Trao đổi chung sang kênh Báo cáo.
  async function migrateProjectRooms() {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const removed = await client.query(
        `DELETE FROM workspace_channels c
          WHERE c.workspace_id=$1 AND c.channel_type='work_group' AND c.work_group_key=ANY($2::text[])
            AND NOT EXISTS(SELECT 1 FROM workspace_messages m WHERE m.channel_id=c.id)
          RETURNING c.id`,
        [WORKSPACE_ID, RETIRED_GROUPS],
      );
      const archived = await client.query(
        `UPDATE workspace_channels SET status='archived',updated_at=NOW()
          WHERE workspace_id=$1 AND channel_type='work_group' AND work_group_key=ANY($2::text[]) AND status='active'
          RETURNING id`,
        [WORKSPACE_ID, RETIRED_GROUPS],
      );
      const hasBotSettings = (await client.query("SELECT to_regclass('workspace_ops_bot_settings') AS t")).rows[0].t;
      if (hasBotSettings) await client.query(
        `INSERT INTO workspace_ops_bot_settings(channel_id,bot_key,enabled,updated_by,updated_at)
         SELECT r.id,s.bot_key,s.enabled,s.updated_by,NOW()
           FROM workspace_ops_bot_settings s
           JOIN workspace_channels p ON p.id=s.channel_id AND p.channel_type='project'
           JOIN workspace_channels r ON r.workspace_id=p.workspace_id AND r.project_id=p.project_id
                                    AND r.channel_type='work_group' AND r.work_group_key='report'
          WHERE s.bot_key IN ('health_digest','report_reminder','work_due')
         ON CONFLICT(channel_id,bot_key) DO NOTHING`,
      );
      await client.query("COMMIT");
      if (removed.rowCount || archived.rowCount)
        console.log(`[workspace] Bỏ phòng nhóm việc cũ: xóa ${removed.rowCount} phòng trống, lưu trữ ${archived.rowCount} phòng có tin.`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function bootstrap(actor) {
    const channels = await listVisibleChannels(actor);
    const inbox = await inboxData(actor, 30);
    return {
      // "pilot" khi chạy môi trường thử nghiệm tách dữ liệu (start-pilot.sh đặt QLDA_ENVIRONMENT=pilot).
      environment: process.env.QLDA_ENVIRONMENT === "pilot" ? "pilot" : "production",
      workspace: {
        id: WORKSPACE_ID,
        code: "TKDA",
        name: "Workspace Phòng TKDA",
      },
      actor: {
        id: actor.id,
        name: actor.full_name || actor.username,
        role: actor.role_key,
        // QLDA ghi người thực hiện sản lượng theo mã nhân viên.
        username: actor.username || "",
        employeeCode: actor.employee_code || "",
      },
      channels,
      counters: {
        // Phòng đã tắt thông báo/ẩn không cộng vào badge, trừ khi có @mình.
        unread: channels.reduce(
          (sum, item) =>
            sum +
            (item.projectCompleted ? 0 : item.muted || item.hidden ? item.mentionCount : item.unreadCount),
          0,
        ),
        mentions: inbox.mentions.length,
      },
      realtime: { transport: "sse", endpoint: "/api/workspace/events" },
    };
  }

  async function createChannel(payload, actor) {
    const channelType = text(payload.type, 30);
    const projectId = uuid(payload.projectId) ? payload.projectId : null;
    const group = channelType === "work_group" ? `custom:${randomUUID()}` : "";
    if (!["department", "work_group"].includes(channelType))
      throw Object.assign(
        new Error("Phòng trao đổi phải thuộc phòng TKDA hoặc một dự án."),
        { statusCode: 400 },
      );
    if (channelType === "work_group" && !projectId)
      throw Object.assign(new Error("Phòng dự án phải gắn với dự án."), {
        statusCode: 400,
      });
    if (channelType === "department" && projectId)
      throw Object.assign(new Error("Phòng TKDA không được gắn dự án."), {
        statusCode: 400,
      });
    const access = await projectAccess(actor, projectId);
    if (!ADMIN_ROLES.has(actor.role_key) && access.role !== "manager")
      throw Object.assign(
        new Error("Chỉ Admin/BLĐ hoặc PM dự án được tạo kênh."),
        { statusCode: 403 },
      );
    const name = text(payload.name, 160);
    if (!name)
      throw Object.assign(new Error("Tên phòng là bắt buộc."), {
        statusCode: 400,
      });
    const membershipMode =
      payload.membershipMode === "open" ? "open" : "restricted";
    const members = Array.isArray(payload.members) ? payload.members : [];
    const id = randomUUID();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `INSERT INTO workspace_channels(id,workspace_id,project_id,channel_type,name,work_group_key,description,membership_mode,is_read_only,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [
          id,
          WORKSPACE_ID,
          projectId,
          channelType,
          name,
          group,
          text(payload.description, 500),
          membershipMode,
          Boolean(payload.isReadOnly),
          actor.id,
        ],
      );
      await client.query(
        "INSERT INTO workspace_channel_members(channel_id,user_id,role) VALUES($1,$2::uuid,'manager') ON CONFLICT(channel_id,user_id) DO UPDATE SET role='manager'",
        [id, actor.id],
      );
      for (const member of members.slice(0, 200)) {
        if (!uuid(member.userId) || member.userId === actor.id) continue;
        const role = ["manager", "member", "viewer"].includes(member.role)
          ? member.role
          : "member";
        await client.query(
          "INSERT INTO workspace_channel_members(channel_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(channel_id,user_id) DO UPDATE SET role=EXCLUDED.role",
          [id, member.userId, role],
        );
      }
      await addActivity(
        client,
        actor,
        "channel.created",
        "channel",
        id,
        projectId,
        { membershipMode },
      );
      await addOutbox(client, "channel.created", "channel", id, {
        projectId,
        membershipMode,
      });
      await client.query("COMMIT");
      broadcastEvent?.({
        action: "created",
        entityType: "workspace_channel",
        entityId: id,
        projectId,
        at: Date.now(),
      });
      return publicChannel({
        ...result.rows[0],
        member_role: "manager",
        can_manage: true,
        member_count: members.length + 1,
      });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function eligibleUsers(actor, url) {
    // Quản lý của một phòng (kể cả không phải PM) được lấy danh sách người
    // trong phạm vi phòng đó để thêm thành viên.
    const channelId = url.searchParams.get("channelId");
    const managed = uuid(channelId) ? await getChannel(channelId, actor) : null;
    if (uuid(channelId) && !managed?.canManage)
      throw Object.assign(new Error("Bạn không có quyền quản lý thành viên."), {
        statusCode: 403,
      });
    const projectId = managed
      ? managed.project_id || ""
      : text(url.searchParams.get("projectId"), 50);
    if (projectId && !uuid(projectId))
      throw Object.assign(new Error("Dự án không hợp lệ."), {
        statusCode: 400,
      });
    if (
      !managed &&
      !ADMIN_ROLES.has(actor.role_key) &&
      (!projectId || (await projectAccess(actor, projectId)).role !== "manager")
    )
      throw Object.assign(new Error("Bạn không có quyền quản lý thành viên."), {
        statusCode: 403,
      });
    const users = await pool.query(
      "SELECT id,username,full_name,role_key,employee_code FROM identity_users WHERE status='active' ORDER BY full_name,username",
    );
    const visible = [];
    for (const user of users.rows) {
      if (
        !projectId ||
        (await projectAccess({ ...user, role_key: user.role_key }, projectId))
          .view
      )
        visible.push({
          id: user.id,
          username: user.username,
          name: user.full_name || user.username,
          role: user.role_key,
        });
    }
    return visible;
  }

  async function listChannelMembers(channelId, actor) {
    const channel = await getChannel(channelId, actor);
    if (!channel?.canManage)
      throw Object.assign(new Error("Bạn không có quyền quản lý phòng này."), {
        statusCode: 403,
      });
    return (
      await pool.query(
        `SELECT u.id,u.username,u.full_name,cm.role FROM workspace_channel_members cm JOIN identity_users u ON u.id=cm.user_id WHERE cm.channel_id=$1 ORDER BY CASE cm.role WHEN 'manager' THEN 0 WHEN 'member' THEN 1 ELSE 2 END,u.full_name,u.username`,
        [channelId],
      )
    ).rows.map((row) => ({
      id: row.id,
      username: row.username,
      name: row.full_name || row.username,
      role: row.role,
    }));
  }

  async function replaceChannelMembers(channelId, payload, actor) {
    const channel = await getChannel(channelId, actor);
    if (!channel?.canManage)
      throw Object.assign(new Error("Bạn không có quyền quản lý phòng này."), {
        statusCode: 403,
      });
    const members = Array.isArray(payload.members) ? payload.members : [];
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "DELETE FROM workspace_channel_members WHERE channel_id=$1",
        [channelId],
      );
      for (const member of members.slice(0, 200)) {
        if (!uuid(member.userId)) continue;
        const role = ["manager", "member", "viewer"].includes(member.role)
          ? member.role
          : "member";
        await client.query(
          "INSERT INTO workspace_channel_members(channel_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
          [channelId, member.userId, role],
        );
      }
      await client.query(
        "INSERT INTO workspace_channel_members(channel_id,user_id,role) VALUES($1,$2::uuid,'manager') ON CONFLICT(channel_id,user_id) DO NOTHING",
        [channelId, actor.id],
      );
      await addActivity(
        client,
        actor,
        "channel.members.updated",
        "channel",
        channelId,
        channel.project_id,
        { memberCount: members.length },
      );
      await client.query("COMMIT");
      broadcastEvent?.({
        action: "members.updated",
        entityType: "workspace_channel",
        entityId: channelId,
        projectId: channel.project_id,
        at: Date.now(),
      });
      return listChannelMembers(channelId, actor);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function updateChannel(channelId, payload, actor) {
    const channel = await getChannel(channelId, actor);
    if (!channel?.canManage)
      throw Object.assign(new Error("Bạn không có quyền quản lý phòng này."), {
        statusCode: 403,
      });
    const status = payload.status === "archived" ? "archived" : "active";
    if (status === "archived" && channel.created_by === "system")
      throw Object.assign(
        new Error("Phòng mặc định của phòng ban/dự án không lưu trữ được."),
        { statusCode: 400 },
      );
    const mode = payload.membershipMode === "open" ? "open" : "restricted";
    const result = await pool.query(
      "UPDATE workspace_channels SET name=$2,description=$3,membership_mode=$4,is_read_only=$5,status=$6,updated_at=NOW() WHERE id=$1 RETURNING *",
      [
        channelId,
        text(payload.name, 160) || channel.name,
        text(payload.description, 500),
        mode,
        Boolean(payload.isReadOnly),
        status,
      ],
    );
    const renamed = result.rows[0].name !== channel.name;
    if (renamed || status === "archived")
      await insertSystemMessage(
        channel,
        actor,
        status === "archived"
          ? `🗄 ${actorName(actor)} đã lưu trữ phòng`
          : `✏️ ${actorName(actor)} đã đổi tên phòng thành “${result.rows[0].name}”`,
        { kind: "channel", event: status === "archived" ? "archived" : "renamed" },
      );
    broadcastEvent?.({
      action: "updated",
      entityType: "workspace_channel",
      entityId: channelId,
      projectId: channel.project_id,
      at: Date.now(),
    });
    return publicChannel({
      ...result.rows[0],
      member_role: channel.memberRole,
      can_manage: true,
    });
  }

  function actorName(actor) {
    return actor?.full_name || actor?.username || "Hệ thống";
  }

  // Dòng hệ thống trong phòng (ai thêm/xóa ai, rời phòng, đổi tên...). Để trong
  // dòng thời gian như các app chat, không thay cho audit.
  async function insertSystemMessage(channel, actor, body, metadata, parentId = null) {
    // Thành viên đổi → bỏ đệm danh sách người nhận "đang gõ" của phòng.
    if (metadata.kind === "membership") peopleCache.delete(channel.id);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const id = randomUUID();
      await client.query(
        `INSERT INTO workspace_messages(id,client_id,channel_id,parent_message_id,actor_id,actor_name,body,message_type,metadata)
         VALUES($1,$2,$3,$4,$5,$6,$7,'system',$8)`,
        [id, `sys-${randomUUID()}`, channel.id, parentId, actor?.id || "system", actorName(actor), body, metadata],
      );
      await addActivity(
        client,
        actor || { id: "system" },
        `${metadata.kind}.${metadata.event}`,
        parentId ? "message" : "channel",
        parentId || channel.id,
        channel.project_id,
        metadata,
      );
      await client.query("COMMIT");
      broadcastMessage("system", id, channel.project_id);
      return id;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  function httpError(message, statusCode = 400) {
    return Object.assign(new Error(message), { statusCode });
  }

  async function manageableChannel(channelId, actor) {
    const channel = await getChannel(channelId, actor);
    if (!channel) throw httpError("Không tìm thấy phòng.", 404);
    if (!channel.canManage) throw httpError("Bạn không có quyền quản lý phòng này.", 403);
    return channel;
  }

  async function userNames(ids) {
    if (!ids.length) return new Map();
    const rows = (
      await pool.query(
        "SELECT id,COALESCE(NULLIF(full_name,''),username) AS name FROM identity_users WHERE id = ANY($1::uuid[])",
        [ids],
      )
    ).rows;
    return new Map(rows.map((row) => [String(row.id), row.name]));
  }

  // Phòng hạn chế phải luôn còn ít nhất một quản lý.
  async function assertKeepsManager(channel, changedUserId, nextRole) {
    if (channel.membership_mode !== "restricted" || nextRole === "manager") return;
    const managers = (
      await pool.query(
        "SELECT user_id FROM workspace_channel_members WHERE channel_id=$1 AND role='manager'",
        [channel.id],
      )
    ).rows.map((row) => String(row.user_id));
    if (managers.length === 1 && managers[0] === String(changedUserId))
      throw httpError("Phòng cần ít nhất một quản lý. Hãy chỉ định quản lý khác trước.", 409);
  }

  async function setPrefs(channelId, payload, actor) {
    const channel = await getChannel(channelId, actor);
    if (!channel) throw httpError("Không tìm thấy phòng.", 404);
    const current = (
      await pool.query(
        "SELECT muted,favorite,hidden FROM workspace_channel_prefs WHERE channel_id=$1 AND user_id=$2::uuid",
        [channelId, actor.id],
      )
    ).rows[0] || { muted: false, favorite: false, hidden: false };
    const pick = (key) => (typeof payload[key] === "boolean" ? payload[key] : current[key]);
    const next = { muted: pick("muted"), favorite: pick("favorite"), hidden: pick("hidden") };
    await pool.query(
      `INSERT INTO workspace_channel_prefs(channel_id,user_id,muted,favorite,hidden,updated_at)
       VALUES($1,$2::uuid,$3,$4,$5,NOW())
       ON CONFLICT(channel_id,user_id) DO UPDATE SET muted=EXCLUDED.muted,favorite=EXCLUDED.favorite,hidden=EXCLUDED.hidden,updated_at=NOW()`,
      [channelId, actor.id, next.muted, next.favorite, next.hidden],
    );
    return next;
  }

  async function leaveChannel(channelId, actor) {
    const channel = await getChannel(channelId, actor);
    if (!channel) throw httpError("Không tìm thấy phòng.", 404);
    if (channel.channel_type === "direct")
      throw httpError("Tin nhắn trực tiếp không rời được. Bạn có thể ẩn hoặc tắt thông báo.", 400);
    if (channel.membership_mode !== "restricted")
      throw httpError(
        "Phòng này mở cho mọi người trong phạm vi dự án/phòng ban nên không rời được. Bạn có thể tắt thông báo hoặc ẩn phòng.",
        400,
      );
    if (!channel.memberRole) throw httpError("Bạn không phải thành viên của phòng này.", 400);
    const others = Number(
      (
        await pool.query(
          "SELECT COUNT(*)::int AS count FROM workspace_channel_members WHERE channel_id=$1 AND user_id<>$2::uuid",
          [channelId, actor.id],
        )
      ).rows[0].count,
    );
    if (others > 0) await assertKeepsManager(channel, actor.id, "member");
    await pool.query(
      "DELETE FROM workspace_channel_members WHERE channel_id=$1 AND user_id=$2::uuid",
      [channelId, actor.id],
    );
    await pool.query(
      "DELETE FROM workspace_channel_prefs WHERE channel_id=$1 AND user_id=$2::uuid",
      [channelId, actor.id],
    );
    await insertSystemMessage(channel, actor, `🚪 ${actorName(actor)} đã rời phòng`, {
      kind: "membership",
      event: "left",
      userIds: [actor.id],
    });
    return { status: "left", channelId };
  }

  async function addMembers(channelId, payload, actor) {
    const channel = await manageableChannel(channelId, actor);
    const role = CHANNEL_ROLES.has(payload.role) ? payload.role : "member";
    const ids = [
      ...new Set((Array.isArray(payload.userIds) ? payload.userIds : []).filter(uuid)),
    ].slice(0, 200);
    if (!ids.length) throw httpError("Chọn ít nhất một người để thêm.", 400);
    const users = (
      await pool.query(
        "SELECT id,username,full_name,role_key,status FROM identity_users WHERE id = ANY($1::uuid[])",
        [ids],
      )
    ).rows;
    const added = [];
    for (const user of users) {
      if (user.status !== "active") continue;
      // Không thêm người không xem được dự án của phòng: họ sẽ không mở được.
      if (!(await projectAccess(user, channel.project_id)).view)
        throw httpError(
          `${user.full_name || user.username} không thuộc phạm vi dự án của phòng này.`,
          400,
        );
      const inserted = await pool.query(
        "INSERT INTO workspace_channel_members(channel_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(channel_id,user_id) DO NOTHING RETURNING user_id",
        [channelId, user.id, role],
      );
      if (inserted.rowCount) added.push(user);
    }
    if (added.length && channel.membership_mode === "restricted")
      await insertSystemMessage(
        channel,
        actor,
        `➕ ${actorName(actor)} đã thêm ${added.map((u) => u.full_name || u.username).join(", ")} vào phòng`,
        { kind: "membership", event: "added", userIds: added.map((u) => u.id) },
      );
    return channelPeople(channel);
  }

  async function updateMember(channelId, userId, payload, actor) {
    const channel = await manageableChannel(channelId, actor);
    const role = text(payload.role, 20);
    if (!CHANNEL_ROLES.has(role)) throw httpError("Vai trò không hợp lệ.", 400);
    const target = (
      await pool.query("SELECT id,username,full_name,role_key,status FROM identity_users WHERE id=$1::uuid", [userId])
    ).rows[0];
    if (!target || target.status !== "active") throw httpError("Không tìm thấy người dùng.", 404);
    if (channel.membership_mode === "restricted") {
      const exists = await pool.query(
        "SELECT 1 FROM workspace_channel_members WHERE channel_id=$1 AND user_id=$2::uuid",
        [channelId, userId],
      );
      if (!exists.rowCount) throw httpError("Người này chưa ở trong phòng.", 404);
    } else if (!(await projectAccess(target, channel.project_id)).view) {
      throw httpError("Người này không thuộc phạm vi của phòng.", 400);
    }
    await assertKeepsManager(channel, userId, role);
    await pool.query(
      `INSERT INTO workspace_channel_members(channel_id,user_id,role) VALUES($1,$2::uuid,$3)
       ON CONFLICT(channel_id,user_id) DO UPDATE SET role=EXCLUDED.role`,
      [channelId, userId, role],
    );
    const label = { manager: "quản lý", member: "thành viên", viewer: "chỉ xem" }[role];
    await insertSystemMessage(
      channel,
      actor,
      `🛡 ${actorName(actor)} đã đặt ${target.full_name || target.username} làm ${label}`,
      { kind: "membership", event: "role", userIds: [userId], role },
    );
    return channelPeople(channel);
  }

  async function removeMember(channelId, userId, actor) {
    const channel = await manageableChannel(channelId, actor);
    if (String(userId) === String(actor.id))
      throw httpError("Dùng “Rời phòng” để tự rời phòng.", 400);
    await assertKeepsManager(channel, userId, "member");
    const removed = await pool.query(
      "DELETE FROM workspace_channel_members WHERE channel_id=$1 AND user_id=$2::uuid RETURNING user_id",
      [channelId, userId],
    );
    if (!removed.rowCount) throw httpError("Người này chưa ở trong phòng.", 404);
    if (channel.membership_mode === "restricted") {
      const name = (await userNames([userId])).get(String(userId)) || "Thành viên";
      await insertSystemMessage(
        channel,
        actor,
        `➖ ${actorName(actor)} đã xóa ${name} khỏi phòng`,
        { kind: "membership", event: "removed", userIds: [userId] },
      );
    }
    return channelPeople(channel);
  }

  async function channelInfo(channelId, actor) {
    const channel = await getChannel(channelId, actor);
    if (!channel) throw httpError("Không tìm thấy phòng.", 404);
    const stats = (
      await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM workspace_messages m WHERE m.channel_id=$1 AND m.status='active' AND m.message_type<>'system') AS messages,
           (SELECT COUNT(*)::int FROM workspace_messages m WHERE m.channel_id=$1 AND m.status='active' AND m.pinned_at IS NOT NULL) AS pinned,
           (SELECT COUNT(*)::int FROM workspace_message_attachments a JOIN workspace_messages m ON m.id=a.message_id WHERE m.channel_id=$1 AND m.status='active') AS files,
           (SELECT name FROM projects WHERE id=$2) AS project_name,
           (SELECT COALESCE(NULLIF(full_name,''),username) FROM identity_users WHERE id::text=$3) AS creator_name`,
        [channelId, channel.project_id, channel.created_by],
      )
    ).rows[0];
    const prefs = (
      await pool.query(
        "SELECT muted,favorite,hidden FROM workspace_channel_prefs WHERE channel_id=$1 AND user_id=$2::uuid",
        [channelId, actor.id],
      )
    ).rows[0] || {};
    const people = await channelPeople(channel);
    const me = people.find((p) => String(p.id) === String(actor.id));
    return {
      id: channel.id,
      name: channel.name,
      description: channel.description,
      type: channel.channel_type,
      projectId: channel.project_id,
      projectName: stats.project_name || "",
      membershipMode: channel.membership_mode,
      isReadOnly: channel.is_read_only,
      isSystem: channel.created_by === "system",
      createdAt: channel.created_at,
      createdBy: channel.created_by === "system" ? "Hệ thống" : stats.creator_name || "",
      myRole: channel.canManage ? "manager" : me?.channelRole || channel.memberRole || "member",
      canManage: channel.canManage,
      canLeave: channel.membership_mode === "restricted" && Boolean(channel.memberRole),
      counts: {
        members: people.length,
        messages: stats.messages,
        pinned: stats.pinned,
        files: stats.files,
      },
      prefs: {
        muted: Boolean(prefs.muted),
        favorite: Boolean(prefs.favorite),
        hidden: Boolean(prefs.hidden),
      },
    };
  }

  async function channelFiles(channelId, actor, url) {
    if (!(await getChannel(channelId, actor))) throw httpError("Không tìm thấy phòng.", 404);
    const kind = FILE_KINDS.has(url.searchParams.get("kind")) ? url.searchParams.get("kind") : "";
    const query = escapeLike(text(url.searchParams.get("q"), 120));
    const sender = uuid(url.searchParams.get("sender")) ? url.searchParams.get("sender") : "";
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 60), 1), 200);
    const offset = Math.max(Number(url.searchParams.get("offset") || 0), 0);
    const base = `FROM workspace_message_attachments a
         JOIN workspace_messages m ON m.id=a.message_id AND m.status='active'
         JOIN file_attachments f ON f.id=a.attachment_id
        WHERE m.channel_id=$1`;
    const items = (
      await pool.query(
        `SELECT f.id,f.original_name,f.mime_type,f.file_size,a.created_at,m.id AS message_id,m.parent_message_id,
                m.actor_id,m.actor_name,${FILE_KIND_SQL} AS kind
           ${base}
            AND ($2='' OR ${FILE_KIND_SQL}=$2)
            AND ($3='' OR f.original_name ILIKE '%'||$3||'%' ESCAPE '\\')
            AND ($4='' OR m.actor_id=$4)
          ORDER BY a.created_at DESC LIMIT $5 OFFSET $6`,
        [channelId, kind, query, sender, limit + 1, offset],
      )
    ).rows;
    const counts = Object.fromEntries(
      (
        await pool.query(`SELECT ${FILE_KIND_SQL} AS kind, COUNT(*)::int AS count ${base} GROUP BY 1`, [channelId])
      ).rows.map((row) => [row.kind, row.count]),
    );
    return {
      items: items.slice(0, limit).map((row) => ({
        id: row.id,
        name: row.original_name,
        type: row.mime_type,
        size: Number(row.file_size || 0),
        kind: row.kind,
        createdAt: row.created_at,
        messageId: row.message_id,
        parentMessageId: row.parent_message_id,
        actorId: row.actor_id,
        actorName: row.actor_name,
      })),
      hasMore: items.length > limit,
      counts,
    };
  }

  async function channelLinks(channelId, actor) {
    if (!(await getChannel(channelId, actor))) throw httpError("Không tìm thấy phòng.", 404);
    return (
      await pool.query(
        `SELECT l.url, m.id AS message_id, m.parent_message_id, m.actor_name, m.created_at
           FROM workspace_messages m,
                LATERAL (SELECT DISTINCT (regexp_matches(m.body, 'https?://[^\\s<>"]+[^\\s<>".,;:!?)\\]]', 'g'))[1] AS url) l
          WHERE m.channel_id=$1 AND m.status='active' AND m.message_type='message'
          ORDER BY m.created_at DESC LIMIT 200`,
        [channelId],
      )
    ).rows.map((row) => ({
      url: row.url,
      messageId: row.message_id,
      parentMessageId: row.parent_message_id,
      actorName: row.actor_name,
      createdAt: row.created_at,
    }));
  }

  // ---- Hiện diện, đang gõ, đã xem ----
  function presenceSnapshot() {
    return {
      online: presence?.onlineUserIds?.() || [],
      lastSeen: presence?.lastSeen?.() || {},
    };
  }

  // Người nhận sự kiện "đang gõ" = đúng những người xem được phòng. Lưu đệm
  // 60 giây vì sự kiện này đến dày.
  const peopleCache = new Map();
  async function channelAudience(channel) {
    const cached = peopleCache.get(channel.id);
    if (cached && cached.until > Date.now()) return cached.ids;
    const ids = (await channelPeople(channel)).map((p) => String(p.id));
    peopleCache.set(channel.id, { ids, until: Date.now() + 60_000 });
    return ids;
  }
  const lastTyping = new Map();
  async function typing(channelId, payload, actor) {
    const channel = await getChannel(channelId, actor, { write: true });
    if (!channel) throw httpError("Bạn không gửi tin được trong phòng này.", 403);
    const parentId = uuid(payload.parentMessageId) ? payload.parentMessageId : null;
    const key = `${actor.id}:${channelId}:${parentId || ""}`;
    if (Date.now() - (lastTyping.get(key) || 0) < 1500) return { ok: true, throttled: true };
    lastTyping.set(key, Date.now());
    const audience = (await channelAudience(channel)).filter((id) => id !== String(actor.id));
    presence?.sendTo?.(audience, "typing", {
      channelId,
      parentMessageId: parentId,
      userId: actor.id,
      name: actorName(actor),
      at: Date.now(),
    });
    return { ok: true };
  }

  async function messageReaders(messageId, actor) {
    const message = (
      await pool.query("SELECT id,channel_id,actor_id FROM workspace_messages WHERE id=$1", [messageId])
    ).rows[0];
    const channel = message && (await getChannel(message.channel_id, actor));
    if (!channel) throw httpError("Không tìm thấy tin nhắn.", 404);
    const readers = (
      await pool.query(
        `SELECT r.user_id AS id,COALESCE(NULLIF(u.full_name,''),u.username) AS name,r.read_at
           FROM workspace_message_receipts r JOIN identity_users u ON u.id=r.user_id
          WHERE r.message_id=$1 AND r.user_id::text<>$2 ORDER BY r.read_at DESC`,
        [messageId, message.actor_id],
      )
    ).rows.map((row) => ({ id: row.id, name: row.name, readAt: row.read_at }));
    const seen = new Set(readers.map((r) => String(r.id)));
    const unread = (await channelPeople(channel))
      .filter((p) => !seen.has(String(p.id)) && String(p.id) !== String(message.actor_id))
      .map((p) => ({ id: p.id, name: p.name }));
    return { readers, unread };
  }

  // Mở đúng phòng/luồng của một tin (từ Hộp việc, thông báo...). Không lộ
  // gì nếu người xem không vào được phòng đó.
  async function locateMessage(messageId, actor) {
    const message = (
      await pool.query("SELECT id,channel_id,parent_message_id,status FROM workspace_messages WHERE id=$1", [messageId])
    ).rows[0];
    if (!message || !(await getChannel(message.channel_id, actor)))
      throw httpError("Không tìm thấy tin nhắn hoặc bạn không có quyền xem phòng.", 404);
    return {
      messageId: message.id,
      channelId: message.channel_id,
      parentMessageId: message.parent_message_id,
      recalled: message.status !== "active",
    };
  }

  async function hideMessage(messageId, actor) {
    const message = (
      await pool.query("SELECT channel_id FROM workspace_messages WHERE id=$1", [messageId])
    ).rows[0];
    if (!message || !(await getChannel(message.channel_id, actor)))
      throw httpError("Không tìm thấy tin nhắn.", 404);
    await pool.query(
      "INSERT INTO workspace_message_hidden(message_id,user_id) VALUES($1,$2::uuid) ON CONFLICT DO NOTHING",
      [messageId, actor.id],
    );
    return { status: "hidden", messageId };
  }

  async function listMessages(channelId, actor, url) {
    if (!(await getChannel(channelId, actor)))
      throw Object.assign(
        new Error("Không tìm thấy kênh hoặc bạn không có quyền xem."),
        { statusCode: 404 },
      );
    const limit = Math.min(
      Math.max(Number(url.searchParams.get("limit") || 50), 1),
      100,
    );
    const before = url.searchParams.get("before");
    const query = text(url.searchParams.get("q"), 200);
    const pinned = url.searchParams.get("pinned") === "1";
    const parentId = uuid(url.searchParams.get("parentId"))
      ? url.searchParams.get("parentId")
      : null;
    const thread = Boolean(parentId);
    const tag = text(url.searchParams.get("tag"), 40).toLowerCase();
    const result = await pool.query(
      `SELECT ${MESSAGE_VIEW_COLUMNS}
         FROM workspace_messages m
        WHERE m.channel_id=$2 AND ($3::timestamptz IS NULL OR m.created_at<$3)
          AND ($5='' OR (m.status='active' AND m.body ILIKE '%'||$5||'%' ESCAPE '\\'))
          AND ($6::boolean=FALSE OR m.pinned_at IS NOT NULL)
          AND (($8::boolean=FALSE AND m.parent_message_id IS NULL) OR ($8::boolean=TRUE AND m.parent_message_id=$7))
          AND ($9='' OR EXISTS(SELECT 1 FROM workspace_message_tags tf WHERE tf.message_id=m.id AND tf.tag=$9))
          AND NOT EXISTS(SELECT 1 FROM workspace_message_hidden h WHERE h.message_id=m.id AND h.user_id=$1::uuid)
        ORDER BY m.created_at DESC LIMIT $4`,
      [
        actor.id,
        channelId,
        before || null,
        limit,
        escapeLike(query),
        pinned,
        parentId,
        thread,
        tag,
      ],
    );
    return result.rows.reverse().map(publicMessage);
  }

  async function messageView(messageId, actor) {
    const result = await pool.query(
      `SELECT ${MESSAGE_VIEW_COLUMNS} FROM workspace_messages m WHERE m.id=$2`,
      [actor.id, messageId],
    );
    return result.rows[0] ? publicMessage(result.rows[0]) : null;
  }

  // Tin còn hoạt động và kênh chứa nó mà người dùng được xem (hoặc được ghi).
  async function loadActiveMessage(messageId, actor, options = {}) {
    const found = await pool.query(
      "SELECT id,channel_id,status FROM workspace_messages WHERE id=$1",
      [messageId],
    );
    const message = found.rows[0];
    const channel =
      message && (await getChannel(message.channel_id, actor, options));
    if (!message || !channel)
      throw Object.assign(
        new Error(
          options.write
            ? "Không tìm thấy tin nhắn hoặc bạn không có quyền thao tác."
            : "Không tìm thấy tin nhắn.",
        ),
        { statusCode: options.write ? 403 : 404 },
      );
    if (message.status !== "active")
      throw Object.assign(new Error("Tin nhắn đã được thu hồi."), {
        statusCode: 409,
      });
    return { message, channel };
  }

  async function syncHashtags(client, messageId, body, actor) {
    await client.query(
      "DELETE FROM workspace_message_tags WHERE message_id=$1 AND kind='hashtag'",
      [messageId],
    );
    for (const tag of extractHashtags(body))
      await client.query(
        "INSERT INTO workspace_message_tags(message_id,tag,kind,created_by) VALUES($1,$2,'hashtag',$3) ON CONFLICT DO NOTHING",
        [messageId, tag, actor.id],
      );
  }

  function broadcastMessage(action, messageId, projectId) {
    broadcastEvent?.({
      action,
      entityType: "workspace_message",
      entityId: messageId,
      projectId,
      at: Date.now(),
    });
  }

  async function toggleReaction(messageId, payload, actor) {
    const emoji = text(payload.emoji, 16);
    if (!REACTIONS.has(emoji))
      throw Object.assign(new Error("Biểu tượng cảm xúc không hợp lệ."), {
        statusCode: 400,
      });
    // Người chỉ xem vẫn được thả cảm xúc, giống các app chat thông dụng.
    const { channel } = await loadActiveMessage(messageId, actor);
    const removed = await pool.query(
      "DELETE FROM workspace_message_reactions WHERE message_id=$1 AND user_id=$2::uuid AND emoji=$3",
      [messageId, actor.id, emoji],
    );
    if (!removed.rowCount)
      await pool.query(
        "INSERT INTO workspace_message_reactions(message_id,user_id,emoji) VALUES($1,$2::uuid,$3) ON CONFLICT DO NOTHING",
        [messageId, actor.id, emoji],
      );
    broadcastMessage("reaction", messageId, channel.project_id);
    return messageView(messageId, actor);
  }

  async function setLabels(messageId, payload, actor) {
    const labels = [
      ...new Set(
        (Array.isArray(payload.labels) ? payload.labels : []).map((item) =>
          text(item, 40),
        ),
      ),
    ];
    if (labels.some((label) => !LABELS.has(label)))
      throw Object.assign(new Error("Nhãn tin nhắn không hợp lệ."), {
        statusCode: 400,
      });
    const { channel } = await loadActiveMessage(messageId, actor, {
      write: true,
    });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "DELETE FROM workspace_message_tags WHERE message_id=$1 AND kind='label' AND NOT (tag = ANY($2::text[]))",
        [messageId, labels],
      );
      for (const label of labels)
        await client.query(
          "INSERT INTO workspace_message_tags(message_id,tag,kind,created_by) VALUES($1,$2,'label',$3) ON CONFLICT DO NOTHING",
          [messageId, label, actor.id],
        );
      await addActivity(
        client,
        actor,
        "message.labeled",
        "message",
        messageId,
        channel.project_id,
        { labels },
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    broadcastMessage("labeled", messageId, channel.project_id);
    return messageView(messageId, actor);
  }

  async function channelTags(channelId, actor) {
    if (!(await getChannel(channelId, actor)))
      throw Object.assign(new Error("Không tìm thấy phòng."), {
        statusCode: 404,
      });
    return (
      await pool.query(
        `SELECT t.tag,t.kind,COUNT(*)::int AS count
           FROM workspace_message_tags t JOIN workspace_messages m ON m.id=t.message_id
          WHERE m.channel_id=$1 AND m.status='active'
          GROUP BY t.tag,t.kind ORDER BY t.kind,count DESC,t.tag LIMIT 60`,
        [channelId],
      )
    ).rows;
  }

  async function createMessage(channelId, payload, actor) {
    const channel = await getChannel(channelId, actor, { write: true });
    if (!channel)
      throw Object.assign(
        new Error("Không tìm thấy kênh hoặc bạn không có quyền gửi tin."),
        { statusCode: 403 },
      );
    const body = text(payload.body, 10000);
    const attachmentIds = [
      ...new Set(
        (Array.isArray(payload.attachmentIds)
          ? payload.attachmentIds
          : []
        ).filter(uuid),
      ),
    ].slice(0, 10);
    if (!body && !attachmentIds.length)
      throw Object.assign(
        new Error("Tin nhắn phải có nội dung hoặc file đính kèm."),
        { statusCode: 400 },
      );
    const clientId = text(payload.clientId, 120) || randomUUID();
    const parentId = uuid(payload.parentMessageId)
      ? payload.parentMessageId
      : null;
    const mentions = [
      ...new Set(
        (Array.isArray(payload.mentions) ? payload.mentions : []).filter(uuid),
      ),
    ].slice(0, 50);
    // Luồng chỉ một cấp và phải cùng kênh; trước đây parentMessageId từ kênh
    // khác vẫn được chấp nhận qua POST /channels/:id/messages.
    if (parentId) {
      const parent = await pool.query(
        "SELECT 1 FROM workspace_messages WHERE id=$1 AND channel_id=$2 AND parent_message_id IS NULL",
        [parentId, channelId],
      );
      if (!parent.rowCount)
        throw Object.assign(
          new Error("Tin nhắn gốc của luồng không thuộc phòng này."),
          { statusCode: 400 },
        );
    }
    const metadata = { source: "workspace" };
    if (uuid(payload.quoteMessageId)) {
      const quoted = await pool.query(
        "SELECT id,actor_name,body FROM workspace_messages WHERE id=$1 AND channel_id=$2 AND status='active'",
        [payload.quoteMessageId, channelId],
      );
      if (!quoted.rowCount)
        throw Object.assign(
          new Error("Tin nhắn được trích dẫn không còn trong phòng này."),
          { statusCode: 400 },
        );
      metadata.quote = {
        messageId: quoted.rows[0].id,
        actorName: quoted.rows[0].actor_name,
        excerpt: quoted.rows[0].body.slice(0, 280),
      };
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const id = randomUUID();
      const inserted = await client.query(
        `INSERT INTO workspace_messages(id,client_id,channel_id,parent_message_id,actor_id,actor_name,body,metadata)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT(channel_id,actor_id,client_id) DO UPDATE SET client_id=EXCLUDED.client_id
         RETURNING *`,
        [
          id,
          clientId,
          channelId,
          parentId,
          actor.id,
          actor.full_name || actor.username || "",
          body,
          metadata,
        ],
      );
      const message = inserted.rows[0];
      // Gửi lại cùng clientId trả về tin đã có; không ghi đè thẻ/đính kèm.
      if (message.id !== id) {
        await client.query("COMMIT");
        return messageView(message.id, actor);
      }
      await syncHashtags(client, message.id, body, actor);
      const attachments = [];
      for (const attachmentId of attachmentIds) {
        const file = await getAttachment(attachmentId);
        const sameScope =
          file &&
          String(file.project_id || "") === String(channel.project_id || "") &&
          String(file.created_by || "") === String(actor.id);
        if (!sameScope)
          throw Object.assign(
            new Error(
              "File không thuộc phạm vi phòng hoặc không do bạn tải lên.",
            ),
            { statusCode: 403 },
          );
        await client.query(
          "INSERT INTO workspace_message_attachments(message_id,attachment_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
          [message.id, attachmentId],
        );
        await client.query(
          "UPDATE file_attachments SET lifecycle_status='attached',attached_at=COALESCE(attached_at,NOW()) WHERE id=$1",
          [attachmentId],
        );
        attachments.push({
          id: file.id,
          name: file.original_name,
          type: file.mime_type,
          size: Number(file.file_size || 0),
          url: `/api/workspace/attachments/${file.id}/download`,
        });
      }
      for (const userId of mentions)
        await client.query(
          "INSERT INTO workspace_message_mentions(message_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
          [message.id, userId],
        );
      await addActivity(
        client,
        actor,
        "message.created",
        "message",
        message.id,
        channel.project_id,
        { channelId },
      );
      await addOutbox(client, "message.created", "message", message.id, {
        channelId,
        projectId: channel.project_id,
        mentions,
      });
      await client.query("COMMIT");
      broadcastEvent?.({
        action: "created",
        entityType: "workspace_message",
        entityId: message.id,
        projectId: channel.project_id,
        at: Date.now(),
      });
      return publicMessage({
        ...message,
        mentions,
        attachments,
        read_count: 0,
        reply_count: 0,
        tags: extractHashtags(body).map((tag) => ({ tag, kind: "hashtag" })),
      });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function updateMessage(messageId, payload, actor) {
    const found = await pool.query(
      "SELECT m.*,c.project_id,c.is_read_only FROM workspace_messages m JOIN workspace_channels c ON c.id=m.channel_id WHERE m.id=$1",
      [messageId],
    );
    const message = found.rows[0];
    if (!message || !(await getChannel(message.channel_id, actor)))
      throw Object.assign(new Error("Không tìm thấy tin nhắn."), {
        statusCode: 404,
      });
    const channel = await getChannel(message.channel_id, actor);
    const canManage = message.actor_id === actor.id || channel?.canManage;
    if (!canManage)
      throw Object.assign(new Error("Bạn không có quyền sửa tin nhắn này."), {
        statusCode: 403,
      });
    const action = text(payload.action, 30);
    // Trước đây sửa/ghim tin đã thu hồi rơi vào publicMessage(undefined) → 500.
    if (message.status !== "active")
      throw Object.assign(new Error("Tin nhắn đã được thu hồi."), {
        statusCode: 409,
      });
    const body = text(payload.body, 10000);
    if (action !== "recall" && action !== "pin") {
      if (message.message_type !== "message")
        throw Object.assign(
          new Error("Không sửa được nội dung tin hệ thống."),
          { statusCode: 403 },
        );
      if (message.actor_id !== actor.id)
        throw Object.assign(
          new Error("Chỉ người gửi được sửa nội dung tin nhắn."),
          { statusCode: 403 },
        );
      if (!body)
        throw Object.assign(new Error("Nội dung tin nhắn là bắt buộc."), {
          statusCode: 400,
        });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (action === "recall") {
        await client.query(
          "INSERT INTO workspace_message_revisions(id,message_id,actor_id,action,previous_body) VALUES($1,$2,$3,'recall',$4)",
          [randomUUID(), messageId, actor.id, message.body],
        );
        await client.query(
          "UPDATE workspace_messages SET status='recalled',body='',metadata='{}',recalled_at=NOW(),updated_at=NOW() WHERE id=$1",
          [messageId],
        );
      } else if (action === "pin") {
        await client.query(
          "UPDATE workspace_messages SET pinned_at=CASE WHEN pinned_at IS NULL THEN NOW() ELSE NULL END,pinned_by=$2,updated_at=NOW() WHERE id=$1",
          [messageId, actor.id],
        );
      } else if (body !== message.body) {
        await client.query(
          "INSERT INTO workspace_message_revisions(id,message_id,actor_id,action,previous_body) VALUES($1,$2,$3,'edit',$4)",
          [randomUUID(), messageId, actor.id, message.body],
        );
        await client.query(
          "UPDATE workspace_messages SET body=$2,edited_at=NOW(),updated_at=NOW() WHERE id=$1",
          [messageId, body],
        );
        await syncHashtags(client, messageId, body, actor);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    broadcastMessage(action || "edit", messageId, message.project_id);
    if (action === "recall" || (action !== "pin" && body !== message.body))
      await progressBot?.onMessageChanged(messageId, action === "recall" ? "recall" : "edit", actor);
    return messageView(messageId, actor);
  }

  async function messageHistory(messageId, actor) {
    const found = await pool.query(
      "SELECT channel_id FROM workspace_messages WHERE id=$1",
      [messageId],
    );
    if (!found.rowCount || !(await getChannel(found.rows[0].channel_id, actor)))
      throw Object.assign(new Error("Không tìm thấy tin nhắn."), {
        statusCode: 404,
      });
    return (
      await pool.query(
        "SELECT action,actor_id,previous_body,created_at FROM workspace_message_revisions WHERE message_id=$1 ORDER BY created_at DESC",
        [messageId],
      )
    ).rows;
  }

  // Người trong phòng kèm vai trò hiệu lực. Phòng "restricted" = đúng danh
  // sách thành viên; phòng "open" = mọi người xem được dự án/phòng ban, dòng
  // thành viên (nếu có) chỉ để gán vai trò quản lý/chỉ xem.
  async function channelPeople(channel) {
    const rows = (
      await pool.query(
        "SELECT cm.user_id,cm.role,cm.created_at FROM workspace_channel_members cm WHERE cm.channel_id=$1",
        [channel.id],
      )
    ).rows;
    const explicit = new Map(rows.map((row) => [String(row.user_id), row]));
    const users = await pool.query(
      "SELECT id,username,full_name,role_key,employee_code FROM identity_users WHERE status='active' ORDER BY full_name,username",
    );
    const people = [];
    for (const user of users.rows) {
      const member = explicit.get(String(user.id));
      let access = null;
      if (channel.membership_mode === "restricted") {
        if (!member) continue;
      } else {
        access = await projectAccess(user, channel.project_id);
        if (!access.view) continue;
      }
      if (isLeadershipRoom(channel)) {
        access ||= await projectAccess(user, channel.project_id);
        if (!canSeeLeadership(user, access)) continue;
      }
      const derived =
        ADMIN_ROLES.has(user.role_key) ||
        (access || (await projectAccess(user, channel.project_id))).role === "manager"
          ? "manager"
          : "member";
      people.push({
        id: user.id,
        username: user.username,
        name: user.full_name || user.username,
        orgRole: user.role_key,
        employeeCode: user.employee_code || "",
        channelRole: member?.role === "viewer" ? "viewer" : member?.role === "manager" || derived === "manager" ? "manager" : "member",
        explicit: Boolean(member),
        joinedAt: member?.created_at || null,
      });
    }
    return people;
  }

  async function channelParticipants(channelId, actor) {
    const channel = await getChannel(channelId, actor);
    if (!channel)
      throw Object.assign(new Error("Không tìm thấy phòng."), {
        statusCode: 404,
      });
    return channelPeople(channel);
  }

  async function uploadChannelAttachment(channelId, payload, actor) {
    const channel = await getChannel(channelId, actor, { write: true });
    if (!channel)
      throw Object.assign(
        new Error("Bạn không có quyền tải file lên phòng này."),
        { statusCode: 403 },
      );
    return saveAttachment(
      { ...payload, projectId: channel.project_id, kind: "workspace-chat" },
      actor,
    );
  }

  async function downloadChannelAttachment(attachmentId, actor, res) {
    const linked = await pool.query(
      "SELECT m.channel_id FROM workspace_message_attachments a JOIN workspace_messages m ON m.id=a.message_id WHERE a.attachment_id=$1 LIMIT 1",
      [attachmentId],
    );
    if (
      !linked.rowCount ||
      !(await getChannel(linked.rows[0].channel_id, actor))
    )
      throw Object.assign(
        new Error("Không tìm thấy file hoặc bạn không có quyền xem."),
        { statusCode: 404 },
      );
    const file = await getAttachment(attachmentId);
    if (!file)
      throw Object.assign(new Error("Không tìm thấy file."), {
        statusCode: 404,
      });
    await sendAttachment(res, file, { inline: false });
  }

  async function markRead(messageId, actor) {
    const found = await pool.query(
      "SELECT channel_id FROM workspace_messages WHERE id=$1",
      [messageId],
    );
    const channel =
      found.rowCount && (await getChannel(found.rows[0].channel_id, actor));
    if (!channel)
      throw Object.assign(new Error("Không tìm thấy tin nhắn."), {
        statusCode: 404,
      });
    // Đánh dấu đã đọc mọi tin trong phòng tới thời điểm tin này. Trước đây chỉ
    // ghi receipt cho đúng một tin, trong khi số chưa đọc đếm từng tin thiếu
    // receipt → badge chưa đọc không bao giờ về 0.
    const marked = await pool.query(
      `INSERT INTO workspace_message_receipts(message_id,user_id,read_at)
       SELECT m.id,$2::uuid,NOW()
         FROM workspace_messages m
         JOIN workspace_messages target ON target.id=$1
        WHERE m.channel_id=target.channel_id AND m.created_at<=target.created_at
       ON CONFLICT(message_id,user_id) DO NOTHING`,
      [messageId, actor.id],
    );
    // Người gửi thấy "Đã xem" ngay: chỉ báo cho người trong phòng, không
    // phát cho toàn hệ thống.
    if (marked.rowCount)
      presence?.sendTo?.(await channelAudience(channel), "change", {
        action: "read",
        entityType: "workspace_message",
        entityId: messageId,
        projectId: channel.project_id,
        at: Date.now(),
      });
    return { status: "read", messageId, marked: marked.rowCount };
  }

  async function convertMessageToWorkItem(messageId, payload, actor) {
    const { channel } = await loadActiveMessage(messageId, actor, {
      write: true,
    });
    const message = (
      await pool.query("SELECT * FROM workspace_messages WHERE id=$1", [
        messageId,
      ])
    ).rows[0];
    if (message.message_type !== "message")
      throw Object.assign(
        new Error("Chỉ tin nhắn thường mới chuyển thành đầu việc được."),
        { statusCode: 400 },
      );
    if (message.metadata?.workItemIds?.length)
      throw Object.assign(
        new Error("Tin nhắn này đã được giao việc; mở thẻ đầu việc để theo dõi."),
        { statusCode: 409 },
      );
    const recipientType = payload.recipient?.type === "user" ? "user" : "project";
    const recipientId =
      recipientType === "project" ? channel.project_id : text(payload.recipient?.id, 60);
    if (recipientType === "project" && !recipientId)
      throw Object.assign(
        new Error("Phòng chung không gắn dự án; hãy chọn một PM hoặc Leader cụ thể."),
        { statusCode: 400 },
      );
    if (recipientType === "user" && !uuid(recipientId))
      throw Object.assign(new Error("Vui lòng chọn người nhận."), {
        statusCode: 400,
      });
    const dueAt = new Date(
      payload.dueAt || Date.now() + 24 * 60 * 60 * 1000,
    );
    if (Number.isNaN(dueAt.getTime()) || dueAt <= new Date())
      throw Object.assign(new Error("Hạn đầu việc phải ở tương lai."), {
        statusCode: 400,
      });
    const attachmentIds = payload.includeAttachments === false
      ? []
      : (
          await pool.query(
            "SELECT attachment_id FROM workspace_message_attachments WHERE message_id=$1 ORDER BY created_at",
            [messageId],
          )
        ).rows.map((row) => row.attachment_id);
    const body = message.body || "(tin nhắn chỉ có file đính kèm)";
    const created = await operationalWork.createWorkItem(
      {
        title: text(payload.title, 240) || text(body.split("\n")[0], 240),
        description: text(payload.description, 4000) || body,
        expectedOutput:
          text(payload.expectedOutput, 2000) ||
          "Cập nhật kết quả xử lý trên Hộp việc và phản hồi trong luồng trao đổi.",
        startAt: new Date().toISOString(),
        dueAt: dueAt.toISOString(),
        priority: ["low", "normal", "high", "urgent"].includes(payload.priority)
          ? payload.priority
          : "normal",
        sourceType: "other",
        sourceReference: `Workspace message ${messageId}`,
        recipient: { type: recipientType, id: recipientId },
        projectId: channel.project_id || null,
        sourceAttachmentIds: attachmentIds,
      },
      actor,
    );
    const workItemIds = created.items.map((item) => item.id);
    await pool.query(
      "UPDATE workspace_messages SET metadata=metadata||$2::jsonb,updated_at=NOW() WHERE id=$1",
      [messageId, JSON.stringify({ workItemIds })],
    );
    const who = created.items
      .map((item) => item.assignees.map((a) => a.name).join(", "))
      .join(", ");
    const first = created.items[0];
    await postWorkUpdate(
      message,
      channel.project_id,
      actor,
      `📋 Đã giao việc ${created.items.map((i) => i.code).join(", ")} cho ${who} · hạn ${formatDue(first.dueAt)}`,
      { event: "created", workItemIds },
    );
    return {
      items: created.items,
      message: await messageView(messageId, actor),
    };
  }

  function formatDue(value) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(new Date(value))
        .map((part) => [part.type, part.value]),
    );
    return `${parts.hour}:${parts.minute} ngày ${parts.day}/${parts.month}`;
  }

  // Cập nhật về đầu việc được đăng như một phản hồi hệ thống trong luồng của
  // tin gốc, để cả phòng thấy tiến độ mà không phải mở Hộp việc.
  async function postWorkUpdate(source, projectId, actor, body, metadata) {
    await insertSystemMessage(
      { id: source.channel_id, project_id: projectId },
      actor,
      body,
      { kind: "work_item", ...metadata },
      source.parent_message_id || source.id,
    );
  }

  const WORK_EVENT_TEXT = {
    acknowledge: "đã tiếp nhận",
    start: "đã bắt đầu thực hiện",
    block: "báo vướng",
    submit: "đã nộp kết quả",
    cancel: "đã hủy",
  };

  // Nghe mọi lần đổi trạng thái, kể cả thao tác trong Hộp việc của web QLDA.
  async function onWorkItemEvent({ action, item, actor, note }) {
    const match = /^Workspace message ([0-9a-f-]{36})$/i.exec(
      item.sourceReference || "",
    );
    if (!match || !WORK_EVENT_TEXT[action]) return;
    const source = (
      await pool.query(
        "SELECT m.*,c.project_id FROM workspace_messages m JOIN workspace_channels c ON c.id=m.channel_id WHERE m.id=$1",
        [match[1]],
      )
    ).rows[0];
    if (!source) return;
    const who = actor?.full_name || actor?.username || "Hệ thống";
    const detail = note ? `: ${note.slice(0, 280)}` : "";
    await postWorkUpdate(
      source,
      source.project_id,
      actor,
      `${action === "block" ? "⚠️" : action === "submit" ? "✅" : action === "cancel" ? "✖️" : "🔄"} ${who} ${WORK_EVENT_TEXT[action]} ${item.code}${detail}`,
      { event: action, workItemIds: [item.id] },
    );
  }
  operationalWork?.subscribe?.((event) => onWorkItemEvent(event));

  // Thẻ đầu việc hiển thị dưới tin gốc. Ai xem được phòng đều thấy tiêu đề,
  // trạng thái, người nhận và hạn; nút thao tác chỉ có khi Hộp việc cho phép.
  async function messageWorkItems(messageId, actor) {
    const found = await pool.query(
      "SELECT channel_id,metadata FROM workspace_messages WHERE id=$1",
      [messageId],
    );
    const message = found.rows[0];
    if (!message || !(await getChannel(message.channel_id, actor)))
      throw Object.assign(new Error("Không tìm thấy tin nhắn."), {
        statusCode: 404,
      });
    const ids = (message.metadata?.workItemIds || []).filter(uuid);
    if (!ids.length) return [];
    const rows = (
      await pool.query(
        `SELECT wi.id,wi.code,wi.title,wi.status,wi.priority,wi.due_at,wi.resubmit_due_at,wi.blocker_reason,
                COALESCE((SELECT jsonb_agg(jsonb_build_object('id',u.id,'name',COALESCE(NULLIF(u.full_name,''),u.username)) ORDER BY u.full_name)
                   FROM operational_work_assignees a JOIN identity_users u ON u.id=a.user_id WHERE a.work_item_id=wi.id),'[]'::jsonb) AS assignees
           FROM operational_work_items wi WHERE wi.id = ANY($1::uuid[])`,
        [ids],
      )
    ).rows;
    const cards = [];
    for (const row of rows) {
      let allowedActions = [];
      try {
        allowedActions = (await operationalWork.getWorkItem(row.id, actor))
          .allowedActions;
      } catch {
        allowedActions = [];
      }
      const dueAt = row.resubmit_due_at || row.due_at;
      cards.push({
        id: row.id,
        code: row.code,
        title: row.title,
        status: row.status,
        priority: row.priority,
        dueAt,
        overdue:
          !["completed", "approved", "cancelled"].includes(row.status) &&
          new Date(dueAt) < new Date(),
        blockerReason: row.blocker_reason || "",
        assignees: row.assignees,
        allowedActions: allowedActions.filter((action) =>
          ["acknowledge", "start", "block", "submit", "cancel"].includes(action),
        ),
      });
    }
    return ids.map((id) => cards.find((card) => card.id === id)).filter(Boolean);
  }

  // PM/Leader đang hoạt động; đánh dấu người đang phụ trách dự án của phòng.
  async function workAssignees(actor, url) {
    const channelId = url.searchParams.get("channelId");
    const channel = uuid(channelId) ? await getChannel(channelId, actor) : null;
    const project = channel?.project_id
      ? (
          await pool.query(
            "SELECT manager,manager_user_id,leader FROM projects WHERE id=$1",
            [channel.project_id],
          )
        ).rows[0]
      : null;
    // projects.manager/leader lưu dạng "Tên (Mã NV)"; khớp như Hộp việc
    // (resolveAssignmentUser): không dấu, theo tên hoặc mã nhân viên.
    const fold = (value) =>
      String(value || "")
        .trim()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "D")
        .toLowerCase();
    const matches = (assignment, user) => {
      const lookup = fold(assignment);
      return Boolean(lookup) &&
        [user.full_name, user.employee_code]
          .map(fold)
          .filter(Boolean)
          .some((value) => lookup === value || lookup.includes(value));
    };
    const users = await pool.query(
      "SELECT id,username,full_name,employee_code,role_key FROM identity_users WHERE status='active' AND role_key IN ('project-manager','project-leader') ORDER BY full_name,username",
    );
    return users.rows
      .map((user) => {
        const name = user.full_name || user.username;
        const projectRole = !project
          ? ""
          : String(project.manager_user_id || "") === String(user.id) ||
              matches(project.manager, user)
            ? "PM dự án"
            : user.role_key === "project-leader" && matches(project.leader, user)
              ? "Leader dự án"
              : "";
        return {
          id: user.id,
          username: user.username,
          name,
          role: user.role_key,
          projectRole,
        };
      })
      .sort((a, b) => Number(Boolean(b.projectRole)) - Number(Boolean(a.projectRole)));
  }

  async function activityFeed(actor, url) {
    const projectId = text(url.searchParams.get("projectId"), 50);
    if (projectId && !(await projectAccess(actor, projectId)).view)
      throw Object.assign(
        new Error("Bạn không có quyền xem hoạt động dự án."),
        { statusCode: 403 },
      );
    const result = await pool.query(
      "SELECT * FROM workspace_activity_events WHERE ($1='' OR project_id::text=$1) ORDER BY created_at DESC LIMIT 200",
      [projectId],
    );
    const visible = [];
    for (const row of result.rows)
      if (!row.project_id || (await projectAccess(actor, row.project_id)).view)
        visible.push(row);
    return visible;
  }

  async function inboxData(actor, limit = 100) {
    const mentions = await pool.query(
      `SELECT m.id,m.channel_id,m.actor_name,m.body,m.created_at,c.name AS channel_name,c.project_id
         FROM workspace_message_mentions mm JOIN workspace_messages m ON m.id=mm.message_id JOIN workspace_channels c ON c.id=m.channel_id
         LEFT JOIN workspace_message_receipts r ON r.message_id=m.id AND r.user_id=$1::uuid
        WHERE mm.user_id=$1::uuid AND r.message_id IS NULL AND m.status='active' ORDER BY m.created_at DESC LIMIT $2`,
      [actor.id, limit],
    );
    const visibleMentions = [];
    for (const row of mentions.rows)
      if (await getChannel(row.channel_id, actor)) visibleMentions.push(row);
    return { mentions: visibleMentions };
  }

  async function operationsFor(actor, options = {}) {
    if (!listOperationsToday) return null;
    try {
      return await listOperationsToday(actor, options);
    } catch (error) {
      console.warn(`[workspace-pilot] operations today skipped: ${error.message}`);
      return null;
    }
  }

  function publicOperation(item) {
    return {
      id: item.id,
      type: item.type,
      severity: item.severity,
      queue: item.queue,
      category: item.category || "general",
      projectId: item.projectId || null,
      projectName: item.projectName || "",
      title: item.title,
      message: item.message || "",
      evidence: item.evidence || "",
      actionLabel: item.primaryAction?.label || item.actionLabel || "Mở xử lý",
      link: item.primaryAction?.href || item.link || "",
      dueAt: item.dueAt || null,
    };
  }

  // Màn "Hôm nay": việc gấp + cảnh báo dự án (đã lọc theo phạm vi vai trò ở
  // listOperationsToday), tin nhắc tên chưa đọc, báo cáo chờ duyệt và nhắc nộp báo cáo.
  async function today(actor) {
    const date = vietnamDate();
    const [operations, inbox, meetings, reported, costRequests] = await Promise.all([
      operationsFor(actor),
      inboxData(actor, 20),
      myMeetings(actor, null),
      pool.query(
        `SELECT 1 FROM workspace_progress_imports i JOIN workspace_messages m ON m.id=i.message_id
          WHERE m.actor_id=$1 AND i.work_date=$2::date AND i.status<>'undone' LIMIT 1`,
        [actor.id, date],
      ).catch(() => ({ rowCount: 0 })),
      pendingCostRequests(actor).catch(() => []),
    ]);
    return {
      generatedAt: new Date().toISOString(),
      date,
      meetings,
      progressReport: { reportedToday: reported.rowCount > 0 },
      costApprovals: costRequests.length,
      role: actor.role_key,
      scopeMode: ADMIN_ROLES.has(actor.role_key) ? "all" : "assigned",
      operations: operations
        ? {
            available: true,
            totals: operations.totals,
            items: operations.items.slice(0, 40).map(publicOperation),
            limited: operations.items.length > 40 || operations.limited,
          }
        : { available: false, totals: null, items: [], limited: false },
      mentions: inbox.mentions.slice(0, 10).map((row) => ({
        id: row.id,
        channelId: row.channel_id,
        channelName: row.channel_name,
        projectId: row.project_id,
        actorName: row.actor_name,
        body: String(row.body || "").slice(0, 200),
        createdAt: row.created_at,
      })),
    };
  }

  // Màn "Phê duyệt": báo cáo nhanh duyệt ngay tại Workspace; các mục chờ duyệt của
  // QLDA (sản lượng, CR, chấm công, nghiệm thu, thiết bị) mở đúng tab xử lý.
  // Màn "Phê duyệt": các mục chờ duyệt của QLDA (sản lượng, CR, chấm công, nghiệm thu,
  // thiết bị) lấy từ Phòng điều hành; mở đúng màn xử lý.
  async function approvals(actor) {
    const [operations, costRequests] = await Promise.all([
      operationsFor(actor, { queue: "awaitingApproval" }),
      // Lỗi đọc hồ sơ chi phí không được làm hỏng cả hàng chờ: báo riêng cho giao diện.
      pendingCostRequests(actor).catch((error) => {
        console.warn(`[workspace] cost request queue unavailable: ${error.message}`);
        return null;
      }),
    ]);
    const items = (operations?.items || []).filter((item) => item.queue === "awaitingApproval");
    return {
      generatedAt: new Date().toISOString(),
      operations: items.map(publicOperation),
      operationsAvailable: Boolean(operations),
      costRequests: costRequests || [],
      costRequestsAvailable: Boolean(costRequests),
      totals: { operations: items.length, costRequests: costRequests?.length || 0 },
    };
  }

  // Đề nghị thanh toán / công tác phí đang chờ chính người này duyệt, trên mọi dự án.
  // Cùng quy tắc với tab Chi phí của QLDA: Admin/BLĐ duyệt bước cuối (pending_admin);
  // PM phụ trách duyệt bước PM (pending/pending_pm) và hồ sơ Admin trả về cho PM.
  // Thao tác duyệt gọi thẳng API QLDA /projects/:id/{payment|travel-cost}-requests/:rid/*.
  const COST_REQUEST_SOURCE_KIND = { payment_request: "payments", travel_cost_request: "leader" };
  async function pendingCostRequests(actor) {
    const isAdmin = ["project-admin", "department-leadership"].includes(actor.role_key);
    const result = await pool.query(
      `SELECT r.id, r.project_id, r.cost_type, r.status, r.amount, r.month, r.title, r.payload, r.updated_at,
              p.name AS project_name, p.project_code
         FROM project_cost_records r
         JOIN projects p ON p.id = r.project_id
        WHERE r.payload->>'source' = ANY($1::text[])
          AND (r.status IN ('pending', 'pending_pm', 'pending_admin')
               OR (r.status = 'rejected' AND r.payload->>'rejectStage' = 'admin'))
        ORDER BY r.updated_at ASC
        LIMIT 500`,
      [Object.keys(COST_REQUEST_SOURCE_KIND)],
    );
    const accessByProject = new Map();
    const items = [];
    for (const row of result.rows) {
      const stage = row.status === "pending_admin" ? "admin" : "pm";
      if (stage === "admin" && !isAdmin) continue;
      if (stage === "pm") {
        if (!accessByProject.has(row.project_id)) accessByProject.set(row.project_id, await projectAccess(actor, row.project_id).catch(() => ({})));
        if (accessByProject.get(row.project_id)?.role !== "manager") continue;
      }
      const payload = row.payload || {};
      items.push({
        ...payload,
        id: row.id,
        projectId: row.project_id,
        projectName: row.project_name,
        projectCode: row.project_code || "",
        kind: COST_REQUEST_SOURCE_KIND[payload.source] || row.cost_type,
        stage,
        status: row.status,
        amount: Number(row.amount || 0),
        month: row.month || payload.month || "",
        updatedAt: row.updated_at,
      });
    }
    return items;
  }


  function publicBot(row, canManage) {
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      runtime: row.runtime,
      runtimeVersion: row.runtime_version,
      status: row.status,
      providerConfigured: Boolean(row.provider_configured),
      projectId: row.project_id,
      projectCode: row.project_code,
      projectName: row.project_name,
      channelId: row.channel_id,
      channelName: row.channel_name,
      triggerMode: row.trigger_mode,
      wakeWords: Array.isArray(row.wake_words) ? row.wake_words : [],
      historyEnabled: Boolean(row.history_enabled),
      historyLimit: Number(row.history_limit || 30),
      basicInstructions: row.basic_instructions || "",
      basicContext: row.basic_context || "",
      canManage: Boolean(canManage),
      updatedAt: row.updated_at,
    };
  }

  async function botRow(botId) {
    return (
      await pool.query(
        `SELECT b.*,bp.project_id,bp.project_code,p.name AS project_name,
                bc.channel_id,bc.trigger_mode,bc.wake_words,bc.history_enabled,bc.history_limit,c.name AS channel_name
           FROM workspace_agent_bots b
           JOIN workspace_agent_bot_projects bp ON bp.bot_id=b.id
           JOIN projects p ON p.id=bp.project_id
           JOIN workspace_agent_bot_channels bc ON bc.bot_id=b.id
           JOIN workspace_channels c ON c.id=bc.channel_id AND c.project_id=p.id
          WHERE b.id=$1`,
        [botId],
      )
    ).rows[0];
  }

  async function listBots(actor) {
    const rows = (
      await pool.query(
        `SELECT b.*,bp.project_id,bp.project_code,p.name AS project_name,
                bc.channel_id,bc.trigger_mode,bc.wake_words,bc.history_enabled,bc.history_limit,c.name AS channel_name
           FROM workspace_agent_bots b
           JOIN workspace_agent_bot_projects bp ON bp.bot_id=b.id
           JOIN projects p ON p.id=bp.project_id
           JOIN workspace_agent_bot_channels bc ON bc.bot_id=b.id
           JOIN workspace_channels c ON c.id=bc.channel_id AND c.project_id=p.id
          ORDER BY p.name,b.name`,
      )
    ).rows;
    const visible = [];
    for (const row of rows) {
      const access = await projectAccess(actor, row.project_id);
      if (!access.view) continue;
      visible.push(publicBot(row, ADMIN_ROLES.has(actor.role_key) || access.role === "manager"));
    }
    return visible;
  }

  async function updateBot(botId, payload, actor) {
    const current = await botRow(botId);
    if (!current)
      throw Object.assign(new Error("Không tìm thấy bot trong workspace."), { statusCode: 404 });
    const access = await projectAccess(actor, current.project_id);
    if (!ADMIN_ROLES.has(actor.role_key) && access.role !== "manager")
      throw Object.assign(new Error("Chỉ Admin, BLĐ hoặc PM dự án được cấu hình bot."), { statusCode: 403 });
    const name = text(payload.name, 80);
    if (!name)
      throw Object.assign(new Error("Tên hiển thị của bot là bắt buộc."), { statusCode: 400 });
    const basicInstructions = text(payload.basicInstructions, 4000);
    const basicContext = text(payload.basicContext, 8000);
    const enabled = payload.enabled === true;
    const historyEnabled = payload.historyEnabled === true;
    const historyLimit = Math.min(Math.max(Number(payload.historyLimit || 30), 5), 100);
    if (enabled && !current.provider_configured)
      throw Object.assign(new Error("Bot chưa được cấu hình nhà cung cấp AI."), { statusCode: 400 });
    const wakeWords = [name, ...(Array.isArray(current.wake_words) ? current.wake_words.slice(1) : [])]
      .map((value) => text(value, 80)).filter(Boolean).slice(0, 5);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE workspace_agent_bots SET name=$2,basic_instructions=$3,basic_context=$4,
                status=$5,updated_by=$6,updated_at=NOW() WHERE id=$1`,
        [botId, name, basicInstructions, basicContext, enabled ? "active" : "disabled", actor.id],
      );
      await client.query(
        `UPDATE workspace_agent_bot_projects SET status=$2,updated_at=NOW() WHERE bot_id=$1 AND project_id=$3`,
        [botId, enabled ? "active" : "disabled", current.project_id],
      );
      await client.query(
        `UPDATE workspace_agent_bot_channels SET status=$2,wake_words=$3::jsonb,history_enabled=$5,history_limit=$6,updated_at=NOW() WHERE bot_id=$1 AND channel_id=$4`,
        [botId, enabled ? "active" : "disabled", JSON.stringify(wakeWords), current.channel_id, historyEnabled, historyLimit],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
    await logAudit({
      actor, action: "update", entityType: "workspace_agent_bot", entityId: botId,
      projectId: current.project_id,
      details: { name, enabled, channelId: current.channel_id, historyEnabled, historyLimit, instructionLength: basicInstructions.length, contextLength: basicContext.length },
    });
    return publicBot(await botRow(botId), true);
  }

  // ---- Cuộc họp & biên bản ----
  function meetingUrl(value) {
    const raw = text(value, 500);
    if (!raw) return "";
    let url;
    try {
      url = new URL(raw);
    } catch {
      throw httpError("Link họp không hợp lệ.", 400);
    }
    if (url.protocol !== "https:") throw httpError("Link họp phải bắt đầu bằng https://", 400);
    return url.toString();
  }

  function meetingTime(value, label) {
    const date = new Date(value || "");
    if (Number.isNaN(date.getTime())) throw httpError(`${label} không hợp lệ.`, 400);
    return date;
  }

  function vnTime(date) {
    const shifted = new Date(new Date(date).getTime() + 7 * 3600 * 1000).toISOString();
    return `${shifted.slice(11, 16)} ${shifted.slice(8, 10)}/${shifted.slice(5, 7)}`;
  }

  async function meetingRow(meetingId) {
    return (await pool.query("SELECT * FROM workspace_meetings WHERE id=$1", [meetingId])).rows[0];
  }

  // Xem được cuộc họp khi xem được kênh của nó; sửa/ghi biên bản: người tạo hoặc quản lý kênh.
  async function meetingAccess(meetingId, actor, { manage = false } = {}) {
    const meeting = uuid(meetingId) ? await meetingRow(meetingId) : null;
    const channel = meeting && (await getChannel(meeting.channel_id, actor));
    if (!channel) throw httpError("Không tìm thấy cuộc họp.", 404);
    const canManage = meeting.created_by === actor.id || channel.canManage;
    if (manage && !canManage) throw httpError("Chỉ người tạo cuộc họp hoặc quản lý phòng được thao tác.", 403);
    return { meeting, channel, canManage };
  }

  async function meetingView(meeting, actor, canManage) {
    const attendees = (
      await pool.query(
        `SELECT u.id,COALESCE(NULLIF(u.full_name,''),u.username) AS name FROM workspace_meeting_attendees a
           JOIN identity_users u ON u.id=a.user_id WHERE a.meeting_id=$1 ORDER BY name`,
        [meeting.id],
      )
    ).rows;
    const actions = (
      await pool.query(
        "SELECT * FROM workspace_meeting_actions WHERE meeting_id=$1 ORDER BY position,created_at",
        [meeting.id],
      )
    ).rows;
    return {
      id: meeting.id,
      channelId: meeting.channel_id,
      projectId: meeting.project_id,
      messageId: meeting.message_id,
      title: meeting.title,
      agenda: meeting.agenda,
      meetingUrl: meeting.meeting_url,
      startsAt: meeting.starts_at,
      endsAt: meeting.ends_at,
      status: meeting.status,
      summary: meeting.summary,
      decisions: meeting.decisions,
      minutesAt: meeting.minutes_at,
      createdBy: meeting.created_by,
      createdByName: meeting.created_by_name,
      attendees,
      isAttendee: attendees.some((a) => String(a.id) === String(actor.id)),
      actions: actions.map((a) => ({
        id: a.id,
        title: a.title,
        assigneeId: a.assignee_id,
        assigneeName: a.assignee_name,
        dueAt: a.due_at,
        workItemId: a.work_item_id,
        workItemCode: a.work_item_code,
      })),
      canManage,
    };
  }

  async function createMeeting(channelId, payload, actor) {
    const channel = await getChannel(channelId, actor, { write: true });
    if (!channel) throw httpError("Bạn không có quyền đặt lịch họp trong phòng này.", 403);
    const title = text(payload.title, 200);
    if (!title) throw httpError("Tiêu đề cuộc họp là bắt buộc.", 400);
    const startsAt = meetingTime(payload.startsAt, "Giờ bắt đầu");
    if (startsAt.getTime() < Date.now() - 5 * 60 * 1000) throw httpError("Giờ bắt đầu phải ở tương lai.", 400);
    const endsAt = payload.endsAt ? meetingTime(payload.endsAt, "Giờ kết thúc") : null;
    if (endsAt && endsAt <= startsAt) throw httpError("Giờ kết thúc phải sau giờ bắt đầu.", 400);
    const url = meetingUrl(payload.meetingUrl);
    // Người dự phải là người trong phòng: không mời được người không đọc được kênh.
    const people = new Map((await channelPeople(channel)).map((p) => [String(p.id), p]));
    const attendeeIds = [...new Set([actor.id, ...(Array.isArray(payload.attendeeIds) ? payload.attendeeIds : [])].map(String))]
      .filter((id) => uuid(id)).slice(0, 100);
    const outside = attendeeIds.filter((id) => !people.has(id));
    if (outside.length) throw httpError("Có người được mời không thuộc phòng này.", 400);
    const id = randomUUID();
    const messageId = randomUUID();
    const when = `${vnTime(startsAt)}${endsAt ? `–${vnTime(endsAt).slice(0, 5)}` : ""}`;
    const body = `📅 Cuộc họp: ${title} · ${when}${attendeeIds.length > 1 ? `\nNgười dự: ${attendeeIds.map((uid) => `@${people.get(uid).name}`).join(", ")}` : ""}`;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO workspace_messages(id,client_id,channel_id,actor_id,actor_name,body,message_type,metadata)
         VALUES($1,$2,$3,$4,$5,$6,'message',$7)`,
        [messageId, `meeting-${id}`, channel.id, actor.id, actorName(actor), body, { kind: "meeting", meetingId: id }],
      );
      await client.query(
        `INSERT INTO workspace_meetings(id,workspace_id,channel_id,project_id,message_id,title,agenda,meeting_url,starts_at,ends_at,created_by,created_by_name)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [id, WORKSPACE_ID, channel.id, channel.project_id, messageId, title, text(payload.agenda, 4000), url, startsAt, endsAt, actor.id, actorName(actor)],
      );
      for (const userId of attendeeIds) {
        await client.query("INSERT INTO workspace_meeting_attendees(meeting_id,user_id) VALUES($1,$2::uuid) ON CONFLICT DO NOTHING", [id, userId]);
        if (userId !== String(actor.id))
          await client.query("INSERT INTO workspace_message_mentions(message_id,user_id) VALUES($1,$2::uuid) ON CONFLICT DO NOTHING", [messageId, userId]);
      }
      await addActivity(client, actor, "meeting.created", "meeting", id, channel.project_id, { title, startsAt });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    broadcastMessage("created", messageId, channel.project_id);
    return meetingView(await meetingRow(id), actor, true);
  }

  async function getMeeting(meetingId, actor) {
    const { meeting, canManage } = await meetingAccess(meetingId, actor);
    return meetingView(meeting, actor, canManage);
  }

  async function cancelMeeting(meetingId, payload, actor) {
    const { meeting, channel } = await meetingAccess(meetingId, actor, { manage: true });
    if (meeting.status !== "scheduled") throw httpError("Chỉ hủy được cuộc họp chưa diễn ra.", 409);
    await pool.query("UPDATE workspace_meetings SET status='cancelled',updated_at=NOW() WHERE id=$1", [meeting.id]);
    const reason = text(payload.reason, 500);
    if (meeting.message_id)
      await insertSystemMessage(channel, actor, `✖️ ${actorName(actor)} đã hủy cuộc họp «${meeting.title}»${reason ? `: ${reason}` : ""}`,
        { kind: "meeting", event: "cancelled", meetingId: meeting.id }, meeting.message_id);
    return getMeeting(meeting.id, actor);
  }

  // Biên bản: kết luận + việc cần làm. Việc có người nhận thành đầu việc Hộp việc qua đúng
  // operationalWork.createWorkItem (kiểm quyền giao việc, audit) và gắn vào luồng cuộc họp.
  async function saveMinutes(meetingId, payload, actor) {
    const { meeting, channel } = await meetingAccess(meetingId, actor, { manage: true });
    if (meeting.status === "cancelled") throw httpError("Cuộc họp đã hủy.", 409);
    if (meeting.minutes_at) throw httpError("Cuộc họp đã có biên bản.", 409);
    const summary = text(payload.summary, 8000);
    const decisions = text(payload.decisions, 8000);
    const actions = (Array.isArray(payload.actions) ? payload.actions : []).slice(0, 30).map((a, index) => ({
      position: index,
      title: text(a.title, 240),
      assigneeId: uuid(a.assigneeId) ? a.assigneeId : null,
      dueAt: a.dueAt ? meetingTime(a.dueAt, "Hạn việc") : null,
    })).filter((a) => a.title);
    if (!summary && !decisions && !actions.length) throw httpError("Biên bản cần có nội dung hoặc việc cần làm.", 400);
    for (const action of actions) {
      if (action.assigneeId && !action.dueAt) throw httpError(`Việc «${action.title}» cần có hạn.`, 400);
      if (action.dueAt && action.dueAt <= new Date()) throw httpError(`Hạn việc «${action.title}» phải ở tương lai.`, 400);
    }
    // Hộp việc chỉ giao cho PM/Leader: kiểm tra hết trước để không tạo dở một nửa số việc.
    const assigneeIds = [...new Set(actions.filter((a) => a.assigneeId).map((a) => a.assigneeId))];
    if (assigneeIds.length) {
      const valid = new Set(
        (
          await pool.query(
            "SELECT id FROM identity_users WHERE id=ANY($1::uuid[]) AND status='active' AND role_key IN ('project-manager','project-leader')",
            [assigneeIds],
          )
        ).rows.map((row) => String(row.id)),
      );
      const invalid = actions.find((a) => a.assigneeId && !valid.has(String(a.assigneeId)));
      if (invalid) throw httpError(`Việc «${invalid.title}»: chỉ giao được cho PM hoặc Leader. Để trống người nhận nếu chỉ ghi nhận.`, 400);
    }
    // Tạo đầu việc trước; lỗi quyền giao việc thì chưa ghi gì vào biên bản.
    const created = [];
    for (const action of actions.filter((a) => a.assigneeId)) {
      const result = await operationalWork.createWorkItem(
        {
          title: action.title,
          description: `Việc từ biên bản họp «${meeting.title}» (${vnTime(meeting.starts_at)}).${decisions ? `\n\nKết luận:\n${decisions}` : ""}`,
          expectedOutput: "Cập nhật kết quả trên Hộp việc và phản hồi trong luồng cuộc họp.",
          startAt: new Date().toISOString(),
          dueAt: action.dueAt.toISOString(),
          priority: "normal",
          sourceType: "meeting",
          sourceReference: `Workspace message ${meeting.message_id}`,
          recipient: { type: "user", id: action.assigneeId },
          projectId: channel.project_id || null,
        },
        actor,
      );
      const item = result.items[0];
      action.workItemId = item.id;
      action.workItemCode = item.code;
      action.assigneeName = item.assignees.map((a) => a.name).join(", ");
      created.push(item);
    }
    const names = await userNames(actions.filter((a) => a.assigneeId && !a.assigneeName).map((a) => a.assigneeId));
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "UPDATE workspace_meetings SET status='done',summary=$2,decisions=$3,minutes_by=$4,minutes_at=NOW(),updated_at=NOW() WHERE id=$1",
        [meeting.id, summary, decisions, actor.id],
      );
      for (const a of actions)
        await client.query(
          `INSERT INTO workspace_meeting_actions(id,meeting_id,position,title,assignee_id,assignee_name,due_at,work_item_id,work_item_code)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [randomUUID(), meeting.id, a.position, a.title, a.assigneeId, a.assigneeName || names.get?.(a.assigneeId) || "", a.dueAt, a.workItemId || null, a.workItemCode || ""],
        );
      if (created.length && meeting.message_id)
        await client.query(
          "UPDATE workspace_messages SET metadata=jsonb_set(metadata,'{workItemIds}',COALESCE(metadata->'workItemIds','[]'::jsonb)||$2::jsonb),updated_at=NOW() WHERE id=$1",
          [meeting.message_id, JSON.stringify(created.map((i) => i.id))],
        );
      await addActivity(client, actor, "meeting.minutes", "meeting", meeting.id, channel.project_id, { actions: actions.length, workItems: created.length });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await logAudit({
      actor, action: "minutes", entityType: "workspace_meeting", entityId: meeting.id, projectId: channel.project_id,
      details: { title: meeting.title, actions: actions.length, workItems: created.map((i) => i.code) },
    });
    if (meeting.message_id) {
      const lines = [
        `📝 Biên bản «${meeting.title}» (${actorName(actor)})`,
        decisions && `Kết luận: ${decisions.replace(/\s+/g, " ").slice(0, 400)}`,
        actions.length && `Việc cần làm: ${actions.map((a) => `${a.title}${a.workItemCode ? ` (${a.workItemCode})` : ""}`).join("; ").slice(0, 600)}`,
      ].filter(Boolean);
      await insertSystemMessage(channel, actor, lines.join("\n"), { kind: "meeting", event: "minutes", meetingId: meeting.id }, meeting.message_id);
    }
    return getMeeting(meeting.id, actor);
  }

  // Lịch họp của người này trong khoảng ngày (mặc định hôm nay theo giờ VN).
  async function myMeetings(actor, url) {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(url?.searchParams?.get("date") || "") ? url.searchParams.get("date") : vietnamDate();
    const from = new Date(`${day}T00:00:00+07:00`);
    const days = Math.min(Math.max(Number(url?.searchParams?.get("days") || 1), 1), 31);
    const to = new Date(from.getTime() + days * 86400000);
    const rows = (
      await pool.query(
        `SELECT m.* FROM workspace_meetings m
          WHERE m.status<>'cancelled' AND m.starts_at>=$2 AND m.starts_at<$3
            AND (m.created_by=$1::text OR EXISTS(SELECT 1 FROM workspace_meeting_attendees a WHERE a.meeting_id=m.id AND a.user_id=$1::uuid))
          ORDER BY m.starts_at LIMIT 50`,
        [actor.id, from, to],
      )
    ).rows;
    const out = [];
    for (const row of rows) {
      const channel = await getChannel(row.channel_id, actor);
      if (channel) out.push({ ...(await meetingView(row, actor, row.created_by === actor.id || channel.canManage)), channelName: channel.channel_type === "direct" ? "Tin nhắn trực tiếp" : channel.name });
    }
    return out;
  }

  // ---- Tin nhắn trực tiếp 1-1 ----
  // Danh bạ phòng TKDA để mở tin nhắn riêng (chỉ tên và vai trò).
  async function directPeople(actor) {
    if (!PROJECT_ROLES.has(actor.role_key)) throw httpError("Bạn không dùng được tin nhắn trực tiếp.", 403);
    const result = await pool.query(
      `SELECT id,username,full_name,role_key FROM identity_users
        WHERE status='active' AND role_key=ANY($1::text[]) AND id<>$2::uuid ORDER BY full_name,username`,
      [[...PROJECT_ROLES], actor.id],
    );
    return result.rows.map((u) => ({ id: u.id, username: u.username, name: u.full_name || u.username, role: u.role_key }));
  }

  // Mở (hoặc tạo nếu chưa có) kênh 1-1 với một người. Gọi lại nhiều lần vẫn ra cùng kênh.
  async function openDirect(payload, actor) {
    if (!PROJECT_ROLES.has(actor.role_key)) throw httpError("Bạn không dùng được tin nhắn trực tiếp.", 403);
    const peerId = text(payload.userId, 50);
    if (!uuid(peerId) || peerId === actor.id) throw httpError("Chọn một người khác để nhắn.", 400);
    const peer = (
      await pool.query("SELECT id,username,full_name,role_key,status FROM identity_users WHERE id=$1::uuid", [peerId])
    ).rows[0];
    if (!peer || peer.status !== "active" || !PROJECT_ROLES.has(peer.role_key))
      throw httpError("Không tìm thấy người nhận trong phòng TKDA.", 404);
    const pair = [String(actor.id), String(peer.id)].sort();
    const key = `dm:${pair[0]}:${pair[1]}`;
    const client = await pool.connect();
    let channelId;
    try {
      await client.query("BEGIN");
      const inserted = await client.query(
        `INSERT INTO workspace_channels(id,workspace_id,project_id,channel_type,name,work_group_key,description,membership_mode,created_by)
         VALUES($1,$2,NULL,'direct','Tin nhắn trực tiếp',$3,'','restricted',$4)
         ON CONFLICT (workspace_id,work_group_key) WHERE channel_type='direct' DO NOTHING RETURNING id`,
        [randomUUID(), WORKSPACE_ID, key, actor.id],
      );
      channelId = inserted.rows[0]?.id || (
        await client.query("SELECT id FROM workspace_channels WHERE workspace_id=$1 AND channel_type='direct' AND work_group_key=$2", [WORKSPACE_ID, key])
      ).rows[0].id;
      for (const userId of pair)
        await client.query(
          "INSERT INTO workspace_channel_members(channel_id,user_id,role) VALUES($1,$2::uuid,'member') ON CONFLICT DO NOTHING",
          [channelId, userId],
        );
      // Mở lại kênh đã ẩn hoặc đã lưu trữ.
      await client.query("UPDATE workspace_channels SET status='active',updated_at=NOW() WHERE id=$1 AND status<>'active'", [channelId]);
      await client.query("UPDATE workspace_channel_prefs SET hidden=FALSE WHERE channel_id=$1 AND user_id=$2::uuid", [channelId, actor.id]);
      if (inserted.rowCount) await addActivity(client, actor, "channel.created", "channel", channelId, null, { type: "direct" });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    const channel = (await listVisibleChannels(actor)).find((c) => c.id === channelId);
    if (!channel) throw httpError("Không mở được tin nhắn trực tiếp.", 500);
    return channel;
  }

  // ---- Bot nghiệp vụ (workspace-ops-bots.js) ----
  const OPS_BOT = { id: "workspace-ops-bot", full_name: "Trợ lý vận hành", role_key: "system" };

  async function postOpsCard({ channel, parentId = null, body, card, mentionIds = [] }) {
    const client = await pool.connect();
    const id = randomUUID();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO workspace_messages(id,client_id,channel_id,parent_message_id,actor_id,actor_name,body,message_type,metadata)
         VALUES($1,$2,$3,$4,$5,$6,$7,'message',$8)`,
        [id, `ops-${id}`, channel.id, parentId, OPS_BOT.id, OPS_BOT.full_name, body,
          { source: "workspace-ops", kind: "ops_card", card }],
      );
      for (const userId of mentionIds.filter(uuid))
        await client.query(
          "INSERT INTO workspace_message_mentions(message_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
          [id, userId],
        );
      await addActivity(client, OPS_BOT, "ops_bot.posted", "message", id, channel.project_id, { bot: card.bot });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    broadcastMessage("created", id, channel.project_id);
    return id;
  }

  // ---- Kênh "Nhận thiết bị": thẻ phiếu chuyển tự đăng (xuất kho, nhận, hủy) ----
  // Gọi từ server.js sau khi phiếu đổi trạng thái. Phiếu DRAFT (kho đang soạn) không đăng.
  const CONDITION_LABEL = { GOOD: "Tốt", DAMAGED: "Hư hỏng", BROKEN: "Hỏng" };
  async function notifyShipment(shipment, action) {
    if (!shipment || !["dispatch", "receive", "cancel"].includes(action)) return 0;
    if (action === "cancel" && !shipment.dispatchedAt) return 0;
    const projectIds = [
      ...new Set(
        [
          shipment.projectId,
          String(shipment.toHolderType).toUpperCase() === "PROJECT" && shipment.toHolderRef,
          String(shipment.fromHolderType).toUpperCase() === "PROJECT" && shipment.fromHolderRef,
        ].filter(uuid),
      ),
    ];
    if (!projectIds.length) return 0;
    const rooms = (
      await pool.query(
        `SELECT c.* FROM workspace_channels c
          WHERE c.workspace_id=$1 AND c.channel_type='work_group' AND c.work_group_key='equipment'
            AND c.status='active' AND c.project_id=ANY($2::uuid[])`,
        [WORKSPACE_ID, projectIds],
      )
    ).rows;
    const items = shipment.items || [];
    const total = items.length;
    const received = items.filter((i) => i.receivedFlag).length;
    const problems = items.filter((i) => i.exceptionType || ["DAMAGED", "BROKEN"].includes(i.inCondition));
    const code = shipment.shipmentCode || "Phiếu chuyển";
    const toProject = String(shipment.toHolderType).toUpperCase() === "PROJECT";
    const fromProject = String(shipment.fromHolderType).toUpperCase() === "PROJECT";
    // Tiêu đề theo chiều phiếu nhìn từ dự án của kênh: nhận vào hay chuyển đi (về kho / sang dự án khác).
    const titleFor = (projectId) => {
      const incoming = toProject && String(shipment.toHolderRef) === String(projectId);
      const target = toProject ? shipment.toProjectName || "dự án khác" : "kho TKDA";
      if (action === "cancel") return `✖ ${code}: phiếu chuyển đã hủy`;
      if (action === "dispatch")
        return incoming
          ? `📦 ${code}: ${total} thiết bị đang chuyển tới dự án${fromProject ? ` (từ ${shipment.fromProjectName || "dự án khác"})` : ""}`
          : `🚚 ${code}: ${total} thiết bị đang chuyển đi ${target}`;
      if (problems.length || received < total)
        return `⚠ ${code}: ${incoming ? "đã nhận" : `${target} đã nhận`} ${received}/${total} thiết bị, ${problems.length} thiếu/hỏng`;
      return `✅ ${code}: ${incoming ? "đã nhận đủ" : `${target} đã nhận đủ`} ${received}/${total} thiết bị`;
    };
    const who = shipment.assignedReceiverName ? `Người nhận: ${shipment.assignedReceiverName}` : "";
    const cardItems = items.slice(0, 8).map((i) => {
      const bad = i.exceptionType || ["DAMAGED", "BROKEN"].includes(i.inCondition);
      return {
        title: [i.assetCode, i.assetName].filter(Boolean).join(" · ") || "Thiết bị",
        detail: action === "receive"
          ? i.receivedFlag
            ? `Đã nhận · ${CONDITION_LABEL[i.inCondition] || i.inCondition || "Tốt"}${i.exceptionNote ? ` · ${i.exceptionNote}` : ""}`
            : `Chưa nhận${i.exceptionType ? ` · ${i.exceptionType === "MISSING" ? "Thiếu" : i.exceptionType}` : ""}`
          : `Xuất: ${CONDITION_LABEL[i.outCondition] || i.outCondition || "Tốt"}`,
        severity: bad ? "HIGH" : action === "receive" && i.receivedFlag ? "LOW" : "MEDIUM",
      };
    });
    if (total > cardItems.length) cardItems.push({ title: `… và ${total - cardItems.length} thiết bị khác`, detail: "", severity: "LOW" });
    let posted = 0;
    for (const channel of rooms) {
      const link = `#/qlda/${channel.project_id}?tab=equipment`;
      const title = titleFor(channel.project_id);
      const incoming = toProject && String(shipment.toHolderRef) === String(channel.project_id);
      await postOpsCard({
        channel,
        body: [title, who, shipment.note].filter(Boolean).join(" · "),
        card: {
          bot: "equipment",
          title: [title, who].filter(Boolean).join(" — "),
          items: cardItems,
          actions: [{ label: action === "dispatch" && incoming ? "Mở để nhận thiết bị" : "Xem thiết bị dự án", link }],
        },
      });
      posted += 1;
    }
    return posted;
  }

  // ---- Bot "Nhập tiến độ" (workspace-progress-bot.js) ----
  // Tin còn hiệu lực + quyền ghi trong phòng; trả cả nội dung để bot đọc.
  async function loadReportMessage(messageId, actor, options = {}) {
    const message = uuid(messageId)
      ? (await pool.query("SELECT * FROM workspace_messages WHERE id=$1", [messageId])).rows[0]
      : null;
    const channel = message && (await getChannel(message.channel_id, actor, { write: true }));
    if (!message || !channel) throw httpError("Không tìm thấy tin nhắn hoặc bạn không có quyền thao tác.", 403);
    // Hoàn tác vẫn chạy được trên tin đã thu hồi (thu hồi = báo cáo không còn giá trị).
    if (message.status !== "active" && !options.allowRecalled) throw httpError("Tin nhắn đã được thu hồi.", 409);
    return { message, channel };
  }

  const progressBot = production
    ? createProgressBot({
        pool,
        production,
        projectAccess,
        loadMessage: loadReportMessage,
        logAudit,
        postThread: (channel, actor, body, metadata, parentId) => insertSystemMessage(channel, actor, body, metadata, parentId),
      })
    : null;

  function requireProgressBot() {
    if (!progressBot) throw httpError("Bot nhập tiến độ chưa được bật.", 503);
    return progressBot;
  }

  const opsBots = createOpsBots({
    pool,
    workspaceId: WORKSPACE_ID,
    postCard: postOpsCard,
    projectPeople: (channel) => channelPeople(channel),
    nonWorkingDays: async () => (getNonWorkingDaySet ? getNonWorkingDaySet() : new Set()),
    // Ai đã có báo cáo tiến độ (tin chat) được nhập trong ngày — đọc thẳng sổ ghi nhận.
    reportersOn: async (projectId, date) =>
      new Set(
        (
          await pool.query(
            `SELECT DISTINCT m.actor_id FROM workspace_progress_imports i JOIN workspace_messages m ON m.id=i.message_id
              WHERE i.project_id=$1 AND i.work_date=$2 AND i.status<>'undone'`,
            [projectId, date],
          )
        ).rows.map((r) => String(r.actor_id)),
      ),
  });

  // Kênh dự án mà người này quản lý được (PM dự án, Admin/BLĐ, quản lý phòng).
  async function listOpsBotSettings(actor) {
    const out = [];
    for (const channel of await opsBots.projectChannels()) {
      const allowed = await getChannel(channel.id, actor);
      if (!allowed?.canManage) continue;
      out.push({
        channelId: channel.id,
        channelName: channel.name,
        projectId: channel.project_id,
        projectName: channel.project_name,
        bots: BOT_KEYS.map((key) => ({ key, label: BOT_LABELS[key], enabled: isBotEnabled(channel.bot_settings, key) })),
      });
    }
    return out;
  }

  async function updateOpsBotSetting(channelId, payload, actor) {
    const channel = await manageableChannel(channelId, actor);
    if (channel.channel_type !== "work_group" || channel.work_group_key !== "report")
      throw httpError("Bot nghiệp vụ chỉ gắn với kênh Báo cáo của dự án.", 400);
    if (!BOT_KEYS.includes(payload.botKey)) throw httpError("Bot không hợp lệ.", 400);
    const enabled = Boolean(payload.enabled);
    await pool.query(
      `INSERT INTO workspace_ops_bot_settings(channel_id,bot_key,enabled,updated_by,updated_at) VALUES($1,$2,$3,$4,NOW())
       ON CONFLICT(channel_id,bot_key) DO UPDATE SET enabled=EXCLUDED.enabled,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
      [channelId, payload.botKey, enabled, actor.id],
    );
    await logAudit({
      actor, action: "update", entityType: "workspace_ops_bot", entityId: `${channelId}:${payload.botKey}`,
      projectId: channel.project_id, details: { botKey: payload.botKey, enabled },
    });
    return { channelId, botKey: payload.botKey, enabled };
  }

  async function handle(req, res, context) {
    const { url, actor } = context;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "workspace") return false;
    try {
      if (req.method === "GET" && parts[1] === "events")
        handleEventStream(req, res, actor);
      else if (req.method === "GET" && parts[1] === "bootstrap")
        sendJson(res, 200, await bootstrap(actor));
      else if (req.method === "GET" && parts[1] === "channels" && !parts[2])
        sendJson(res, 200, await listVisibleChannels(actor));
      else if (req.method === "POST" && parts[1] === "channels" && !parts[2])
        sendJson(res, 201, await createChannel(await readJson(req), actor));
      else if (req.method === "GET" && parts[1] === "users")
        sendJson(res, 200, await eligibleUsers(actor, url));
      else if (
        req.method === "GET" &&
        parts[1] === "channels" &&
        uuid(parts[2]) &&
        parts[3] === "members"
      )
        sendJson(res, 200, await listChannelMembers(parts[2], actor));
      else if (
        req.method === "PUT" &&
        parts[1] === "channels" &&
        uuid(parts[2]) &&
        parts[3] === "members"
      )
        sendJson(
          res,
          200,
          await replaceChannelMembers(parts[2], await readJson(req), actor),
        );
      else if (
        req.method === "PATCH" &&
        parts[1] === "channels" &&
        uuid(parts[2]) &&
        !parts[3]
      )
        sendJson(
          res,
          200,
          await updateChannel(parts[2], await readJson(req), actor),
        );
      else if (
        req.method === "GET" &&
        parts[1] === "channels" &&
        uuid(parts[2]) &&
        parts[3] === "participants"
      )
        sendJson(res, 200, await channelParticipants(parts[2], actor));
      else if (
        req.method === "POST" &&
        parts[1] === "channels" &&
        uuid(parts[2]) &&
        parts[3] === "attachments"
      )
        sendJson(
          res,
          201,
          await uploadChannelAttachment(parts[2], await readJson(req), actor),
        );
      else if (
        req.method === "GET" &&
        parts[1] === "attachments" &&
        uuid(parts[2]) &&
        parts[3] === "download"
      )
        await downloadChannelAttachment(parts[2], actor, res);
      else if (
        req.method === "GET" &&
        parts[1] === "channels" &&
        uuid(parts[2]) &&
        parts[3] === "messages"
      )
        sendJson(res, 200, await listMessages(parts[2], actor, url));
      else if (
        req.method === "POST" &&
        parts[1] === "channels" &&
        uuid(parts[2]) &&
        parts[3] === "messages"
      )
        sendJson(
          res,
          201,
          await createMessage(parts[2], await readJson(req), actor),
        );
      else if (
        req.method === "POST" &&
        parts[1] === "messages" &&
        uuid(parts[2]) &&
        parts[3] === "replies"
      ) {
        const parent = (
          await pool.query(
            "SELECT channel_id FROM workspace_messages WHERE id=$1",
            [parts[2]],
          )
        ).rows[0];
        if (!parent)
          throw Object.assign(new Error("Không tìm thấy tin nhắn gốc."), {
            statusCode: 404,
          });
        sendJson(
          res,
          201,
          await createMessage(
            parent.channel_id,
            { ...(await readJson(req)), parentMessageId: parts[2] },
            actor,
          ),
        );
      } else if (
        req.method === "GET" &&
        parts[1] === "messages" &&
        uuid(parts[2]) &&
        parts[3] === "history"
      )
        sendJson(res, 200, await messageHistory(parts[2], actor));
      else if (
        req.method === "POST" &&
        parts[1] === "messages" &&
        uuid(parts[2]) &&
        parts[3] === "pin"
      )
        sendJson(
          res,
          200,
          await updateMessage(parts[2], { action: "pin" }, actor),
        );
      else if (
        req.method === "POST" &&
        parts[1] === "messages" &&
        uuid(parts[2]) &&
        parts[3] === "convert-to-work-item"
      )
      {
        const result = await convertMessageToWorkItem(
          parts[2],
          await readJson(req),
          actor,
        );
        for (const item of result.items)
          await logAudit({
            actor,
            action: "create",
            entityType: "operational_work_item",
            entityId: item.id,
            projectId: item.projectId,
            details: {
              code: item.code,
              title: item.title,
              assignees: item.assignees,
              dueAt: item.dueAt,
              sourceMessageId: parts[2],
            },
            req,
          });
        sendJson(res, 201, result);
      }
      else if (
        req.method === "PATCH" &&
        parts[1] === "messages" &&
        uuid(parts[2])
      )
        sendJson(
          res,
          200,
          await updateMessage(parts[2], await readJson(req), actor),
        );
      else if (
        req.method === "POST" &&
        parts[1] === "messages" &&
        uuid(parts[2]) &&
        parts[3] === "read"
      )
        sendJson(res, 200, await markRead(parts[2], actor));
      else if (
        req.method === "POST" &&
        parts[1] === "messages" &&
        uuid(parts[2]) &&
        parts[3] === "reactions"
      )
        sendJson(
          res,
          200,
          await toggleReaction(parts[2], await readJson(req), actor),
        );
      else if (
        req.method === "PUT" &&
        parts[1] === "messages" &&
        uuid(parts[2]) &&
        parts[3] === "labels"
      )
        sendJson(res, 200, await setLabels(parts[2], await readJson(req), actor));
      else if (
        req.method === "GET" &&
        parts[1] === "channels" &&
        uuid(parts[2]) &&
        parts[3] === "tags"
      )
        sendJson(res, 200, await channelTags(parts[2], actor));
      else if (
        req.method === "GET" &&
        parts[1] === "messages" &&
        uuid(parts[2]) &&
        parts[3] === "work-items"
      )
        sendJson(res, 200, await messageWorkItems(parts[2], actor));
      else if (req.method === "GET" && parts[1] === "channels" && uuid(parts[2]) && parts[3] === "info")
        sendJson(res, 200, await channelInfo(parts[2], actor));
      else if (req.method === "GET" && parts[1] === "channels" && uuid(parts[2]) && parts[3] === "files")
        sendJson(res, 200, await channelFiles(parts[2], actor, url));
      else if (req.method === "GET" && parts[1] === "channels" && uuid(parts[2]) && parts[3] === "links")
        sendJson(res, 200, await channelLinks(parts[2], actor));
      else if (req.method === "PUT" && parts[1] === "channels" && uuid(parts[2]) && parts[3] === "prefs")
        sendJson(res, 200, await setPrefs(parts[2], await readJson(req), actor));
      else if (req.method === "POST" && parts[1] === "channels" && uuid(parts[2]) && parts[3] === "leave")
        sendJson(res, 200, await leaveChannel(parts[2], actor));
      else if (req.method === "POST" && parts[1] === "channels" && uuid(parts[2]) && parts[3] === "members" && !parts[4])
        sendJson(res, 200, await addMembers(parts[2], await readJson(req), actor));
      else if (req.method === "PATCH" && parts[1] === "channels" && uuid(parts[2]) && parts[3] === "members" && uuid(parts[4]))
        sendJson(res, 200, await updateMember(parts[2], parts[4], await readJson(req), actor));
      else if (req.method === "DELETE" && parts[1] === "channels" && uuid(parts[2]) && parts[3] === "members" && uuid(parts[4]))
        sendJson(res, 200, await removeMember(parts[2], parts[4], actor));
      else if (req.method === "GET" && parts[1] === "messages" && uuid(parts[2]) && parts[3] === "locate")
        sendJson(res, 200, await locateMessage(parts[2], actor));
      else if (req.method === "GET" && parts[1] === "presence")
        sendJson(res, 200, presenceSnapshot());
      else if (req.method === "POST" && parts[1] === "channels" && uuid(parts[2]) && parts[3] === "typing")
        sendJson(res, 200, await typing(parts[2], await readJson(req), actor));
      else if (req.method === "GET" && parts[1] === "messages" && uuid(parts[2]) && parts[3] === "readers")
        sendJson(res, 200, await messageReaders(parts[2], actor));
      else if (req.method === "POST" && parts[1] === "messages" && uuid(parts[2]) && parts[3] === "hide")
        sendJson(res, 200, await hideMessage(parts[2], actor));
      else if (req.method === "GET" && parts[1] === "work-assignees")
        sendJson(res, 200, await workAssignees(actor, url));
      else if (req.method === "GET" && parts[1] === "bots" && !parts[2])
        sendJson(res, 200, await listBots(actor));
      else if (req.method === "PATCH" && parts[1] === "bots" && uuid(parts[2]))
        sendJson(res, 200, await updateBot(parts[2], await readJson(req), actor));
      else if (req.method === "GET" && parts[1] === "messages" && uuid(parts[2]) && parts[3] === "progress" && !parts[4])
        sendJson(res, 200, await requireProgressBot().status(parts[2], actor));
      else if (req.method === "POST" && parts[1] === "messages" && uuid(parts[2]) && parts[3] === "progress" && !parts[4])
        sendJson(res, 200, await requireProgressBot().importMessage(parts[2], await readJson(req), actor, req));
      else if (req.method === "POST" && parts[1] === "messages" && uuid(parts[2]) && parts[3] === "progress" && parts[4] === "undo")
        sendJson(res, 200, await requireProgressBot().undoMessage(parts[2], actor, req));
      else if (req.method === "GET" && parts[1] === "today" && !parts[2])
        sendJson(res, 200, await today(actor));
      else if (req.method === "GET" && parts[1] === "approvals" && !parts[2])
        sendJson(res, 200, await approvals(actor));
      else if (req.method === "POST" && parts[1] === "channels" && uuid(parts[2]) && parts[3] === "meetings")
        sendJson(res, 201, await createMeeting(parts[2], await readJson(req), actor));
      else if (req.method === "GET" && parts[1] === "meetings" && !parts[2])
        sendJson(res, 200, await myMeetings(actor, url));
      else if (req.method === "GET" && parts[1] === "meetings" && uuid(parts[2]) && !parts[3])
        sendJson(res, 200, await getMeeting(parts[2], actor));
      else if (req.method === "POST" && parts[1] === "meetings" && uuid(parts[2]) && parts[3] === "cancel")
        sendJson(res, 200, await cancelMeeting(parts[2], await readJson(req), actor));
      else if (req.method === "POST" && parts[1] === "meetings" && uuid(parts[2]) && parts[3] === "minutes")
        sendJson(res, 200, await saveMinutes(parts[2], await readJson(req), actor));
      else if (req.method === "GET" && parts[1] === "direct" && parts[2] === "people")
        sendJson(res, 200, await directPeople(actor));
      else if (req.method === "POST" && parts[1] === "direct" && !parts[2])
        sendJson(res, 200, await openDirect(await readJson(req), actor));
      else if (req.method === "GET" && parts[1] === "ops-bots" && !parts[2])
        sendJson(res, 200, await listOpsBotSettings(actor));
      else if (req.method === "PUT" && parts[1] === "ops-bots" && uuid(parts[2]))
        sendJson(res, 200, await updateOpsBotSetting(parts[2], await readJson(req), actor));
      else if (req.method === "GET" && parts[1] === "inbox")
        sendJson(res, 200, await inboxData(actor));
      else if (req.method === "GET" && parts[1] === "activity")
        sendJson(res, 200, await activityFeed(actor, url));
      else sendJson(res, 404, { error: "Không tìm thấy API workspace." });
    } catch (error) {
      sendJson(res, error.statusCode || (error.code === "23505" ? 409 : 500), {
        error:
          error.statusCode || error.code === "23505"
            ? error.message
            : "Không thể xử lý yêu cầu workspace.",
      });
      if (!error.statusCode && error.code !== "23505")
        console.error(`[workspace-pilot] ${error.stack || error.message}`);
    }
    return true;
  }

  return {
    handle,
    scanOpsBots: (options) => opsBots.scan(options),
    notifyShipment,
    bootstrap,
    listVisibleChannels,
    createMessage,
  };
}

module.exports = { createWorkspacePilot, WORKSPACE_ID, extractHashtags, vietnamDate };
