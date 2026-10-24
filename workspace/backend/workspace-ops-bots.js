// Bot nghiệp vụ của Workspace (không dùng AI).
//
// Chạy trong lượt quét định kỳ /internal/operations/scan (notification-worker),
// dùng lại kết quả Phòng điều hành vừa tính, nên không có bộ tính toán song song.
// Bot chỉ NHẮC hoặc ĐẨY THẺ có nút; nút mở màn nghiệp vụ hiện có, nơi backend
// kiểm quyền lại mỗi lần bấm. Mỗi lần đăng có khóa chống lặp.

const BOT_KEYS = ["health_digest", "work_due", "report_reminder"];
const BOT_LABELS = {
  health_digest: "Cảnh báo dự án",
  work_due: "Hạn việc giao từ chat",
  report_reminder: "Nhắc báo cáo tiến độ",
};
// Bot mặc định BẬT, trừ nhắc báo cáo tiến độ: phải bật rõ ràng theo từng kênh.
const DEFAULT_ENABLED = { health_digest: true, work_due: true, report_reminder: false };
const OPEN_WORK_STATUSES = ["assigned", "acknowledged", "in_progress", "blocked"];
const REPORTER_ROLES = new Set(["project-leader", "project-support"]);

function readOpsConfig(env = process.env) {
  const [from = "07:00", to = "19:00"] = String(env.WORKSPACE_BOT_HOURS || "07:00-19:00").split("-");
  return {
    enabled: env.WORKSPACE_OPS_BOTS_ENABLED !== "false",
    // "silent": vẫn ghi khóa chống lặp nhưng không đăng — chạy khi mới chuyển nền để
    // các cảnh báo đang tồn tại không đổ dồn vào kênh; "on" mới đăng thật.
    mode: String(env.WORKSPACE_OPS_BOTS_MODE || "silent").toLowerCase() === "on" ? "on" : "silent",
    hoursFrom: from.trim(),
    hoursTo: to.trim(),
    reminderAt: String(env.WORKSPACE_REPORT_REMINDER_AT || "16:00").trim(),
    dueSoonHours: Math.max(Number(env.WORKSPACE_WORK_DUE_SOON_HOURS || 24), 1),
  };
}

// Giờ Việt Nam (UTC+7) độc lập với múi giờ máy chủ.
function vietnamClock(now = new Date()) {
  const shifted = new Date(now.getTime() + 7 * 3600 * 1000);
  const iso = shifted.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16), weekday: shifted.getUTCDay() };
}

function isWorkingDay(clock, nonWorkingDays) {
  return clock.weekday !== 0 && !nonWorkingDays.has(clock.date);
}

function shortDate(date) {
  const [, m, d] = date.split("-");
  return `${d}/${m}`;
}

function hoursText(ms) {
  const hours = Math.abs(ms) / 3600000;
  return hours < 24 ? `${Math.max(1, Math.round(hours))} giờ` : `${Math.round(hours / 24)} ngày`;
}

function createOpsBots({ pool, workspaceId, postCard, projectPeople, nonWorkingDays = async () => new Set(), reportersOn = async () => new Set(), config = readOpsConfig(), log = console }) {
  // Kênh "Báo cáo" của các dự án còn chạy (chưa hoàn thành/lưu trữ), kèm trạng thái từng bot.
  // Thẻ bot tách khỏi Trao đổi chung để phòng chung chỉ còn người trao đổi.
  async function projectChannels(projectIds = null) {
    const result = await pool.query(
      `SELECT c.*,p.name AS project_name,
              COALESCE((SELECT jsonb_object_agg(s.bot_key,s.enabled) FROM workspace_ops_bot_settings s WHERE s.channel_id=c.id),'{}'::jsonb) AS bot_settings
         FROM workspace_channels c JOIN projects p ON p.id=c.project_id
        WHERE c.workspace_id=$1 AND c.channel_type='work_group' AND c.work_group_key='report' AND c.status='active'
          AND COALESCE(p.status,'') NOT IN ('archived','completed') AND NOT COALESCE((to_jsonb(p)->>'completed')::boolean,FALSE)
          AND ($2::uuid[] IS NULL OR c.project_id=ANY($2::uuid[]))`,
      [workspaceId, projectIds],
    );
    return result.rows;
  }

  const botEnabled = (channel, key) => isBotEnabled(channel.bot_settings, key);

  // Giữ chỗ các khóa chưa đăng; trả về khóa nào thật sự mới.
  async function claim(botKey, channelId, keys) {
    if (!keys.length) return [];
    const result = await pool.query(
      `INSERT INTO workspace_ops_bot_posts(bot_key,dedupe_key,channel_id)
       SELECT $1,k,$2 FROM unnest($3::text[]) AS k
       ON CONFLICT (bot_key,dedupe_key) DO NOTHING RETURNING dedupe_key`,
      [botKey, channelId, keys],
    );
    return result.rows.map((row) => row.dedupe_key);
  }

  async function post(botKey, keys, message) {
    if (config.mode === "silent") return null;
    try {
      const messageId = await postCard(message);
      await pool.query(
        "UPDATE workspace_ops_bot_posts SET message_id=$3 WHERE bot_key=$1 AND dedupe_key=ANY($2::text[])",
        [botKey, keys, messageId],
      );
      return messageId;
    } catch (error) {
      // Đăng lỗi thì nhả khóa để lượt quét sau thử lại.
      await pool.query("DELETE FROM workspace_ops_bot_posts WHERE bot_key=$1 AND dedupe_key=ANY($2::text[])", [botKey, keys]);
      throw error;
    }
  }

  // A. Cảnh báo mức cao của dự án (gồm sản lượng, thiết bị, chấm công, CR…).
  // Mỗi loại cảnh báo đăng tối đa một lần mỗi ngày; cảnh báo mới trong ngày đăng bổ sung.
  async function healthDigest(operations, clock) {
    const byProject = new Map();
    for (const item of operations?.items || []) {
      if (item.severity !== "HIGH" || !item.projectId || item.category === "work-items") continue;
      if (!byProject.has(item.projectId)) byProject.set(item.projectId, []);
      byProject.get(item.projectId).push(item);
    }
    if (!byProject.size) return 0;
    let posted = 0;
    for (const channel of await projectChannels([...byProject.keys()])) {
      if (!botEnabled(channel, "health_digest")) continue;
      const alerts = byProject.get(channel.project_id) || [];
      const keyOf = (item) => `${channel.project_id}:${item.type}:${clock.date}`;
      const fresh = new Set(await claim("health_digest", channel.id, alerts.map(keyOf)));
      const items = alerts.filter((item) => fresh.has(keyOf(item)));
      if (!items.length) continue;
      await post("health_digest", [...fresh], {
        channel,
        body: `⚠ ${items.length} cảnh báo mức cao của ${channel.project_name}: ${items.map((i) => i.title).join("; ")}`,
        card: {
          bot: "health_digest",
          title: `${items.length} cảnh báo mức cao cần xử lý`,
          items: items.map((item) => ({
            title: item.title,
            detail: item.message || item.evidence || "",
            severity: item.severity,
            actionLabel: item.primaryAction?.label || item.actionLabel || "Mở xử lý",
            link: item.primaryAction?.href || item.link || "",
          })),
        },
      });
      posted += 1;
    }
    return posted;
  }

  // B. Việc giao từ tin nhắn sắp đến hạn / quá hạn: nhắc ngay trong luồng gốc, gọi tên người nhận.
  async function workDue(now) {
    const soon = new Date(now.getTime() + config.dueSoonHours * 3600 * 1000);
    const rows = (
      await pool.query(
        `SELECT wi.id,wi.code,wi.title,wi.status,COALESCE(wi.resubmit_due_at,wi.due_at) AS due,
                m.id AS message_id,COALESCE(m.parent_message_id,m.id) AS thread_id,
                c.id AS channel_id,c.project_id,c.status AS channel_status,c.channel_type,
                -- Công tắc bot nằm ở kênh Báo cáo của dự án (màn Cấu hình bot), dù tin giao việc ở kênh nào.
                COALESCE((SELECT jsonb_object_agg(s.bot_key,s.enabled) FROM workspace_ops_bot_settings s
                           JOIN workspace_channels rc ON rc.id=s.channel_id AND rc.work_group_key='report' AND rc.channel_type='work_group'
                          WHERE rc.project_id=c.project_id),'{}'::jsonb) AS bot_settings,
                COALESCE((SELECT jsonb_agg(jsonb_build_object('id',u.id,'name',COALESCE(NULLIF(u.full_name,''),u.username)))
                            FROM operational_work_assignees a JOIN identity_users u ON u.id=a.user_id
                           WHERE a.work_item_id=wi.id),'[]'::jsonb) AS assignees
           FROM operational_work_items wi
           JOIN workspace_messages m ON wi.source_reference='Workspace message '||m.id::text
           JOIN workspace_channels c ON c.id=m.channel_id
          WHERE wi.status=ANY($1::text[]) AND COALESCE(wi.resubmit_due_at,wi.due_at)<=$2
            AND c.status='active'`,
        [OPEN_WORK_STATUSES, soon],
      )
    ).rows;
    let posted = 0;
    for (const row of rows) {
      if (!botEnabled(row, "work_due")) continue;
      const late = new Date(row.due) < now;
      const phase = late ? "overdue" : "due_soon";
      const key = `${row.id}:${phase}`;
      if (!(await claim("work_due", row.channel_id, [key])).length) continue;
      const names = row.assignees.map((a) => `@${a.name}`).join(", ");
      const left = new Date(row.due).getTime() - now.getTime();
      const status = late ? `đã quá hạn ${hoursText(left)}` : `còn ${hoursText(left)} đến hạn`;
      await post("work_due", [key], {
        channel: { id: row.channel_id, project_id: row.project_id },
        parentId: row.thread_id,
        mentionIds: row.assignees.map((a) => a.id),
        body: `${late ? "⏰" : "⌛"} ${row.code} «${row.title}» ${status}.${names ? ` ${names}` : ""}`,
        card: {
          bot: "work_due",
          title: late ? "Việc quá hạn" : "Việc sắp đến hạn",
          items: [{
            title: `${row.code} · ${row.title}`,
            detail: status,
            severity: late ? "HIGH" : "MEDIUM",
            actionLabel: "Mở việc",
            link: `#/work-items/${row.id}`,
          }],
        },
      });
      posted += 1;
    }
    return posted;
  }

  // C. Nhắc Leader/Support chưa có báo cáo tiến độ (tin chat đã được bot nhập) trong ngày,
  // sau giờ nhắc của ngày làm việc.
  async function reportReminder(clock, holidays) {
    if (clock.time < config.reminderAt || !isWorkingDay(clock, holidays)) return 0;
    let posted = 0;
    for (const channel of await projectChannels()) {
      if (!botEnabled(channel, "report_reminder")) continue;
      const key = `${channel.project_id}:${clock.date}`;
      const already = await pool.query(
        "SELECT 1 FROM workspace_ops_bot_posts WHERE bot_key='report_reminder' AND dedupe_key=$1",
        [key],
      );
      if (already.rowCount) continue;
      const reporters = (await projectPeople(channel)).filter((p) => REPORTER_ROLES.has(p.orgRole));
      // Không có ai phải báo cáo: vẫn đánh dấu đã xét để lượt quét sau không tính lại.
      if (!reporters.length) {
        await claim("report_reminder", channel.id, [key]);
        continue;
      }
      const submitted = await reportersOn(channel.project_id, clock.date);
      const missing = reporters.filter((p) => !submitted.has(String(p.id)));
      if (!(await claim("report_reminder", channel.id, [key])).length || !missing.length) continue;
      await post("report_reminder", [key], {
        channel,
        mentionIds: missing.map((p) => p.id),
        body: `📝 Báo cáo tiến độ ngày ${shortDate(clock.date)}: ${missing.map((p) => `@${p.name}`).join(", ")} chưa báo cáo. Gửi báo cáo trong phòng này (ví dụ: “Báo cáo: scan A4 1.200 trang, check scan 800 trang”).`,
        card: {
          bot: "report_reminder",
          title: `${missing.length}/${reporters.length} người chưa báo cáo tiến độ hôm nay`,
          items: [],
          actions: [],
        },
      });
      posted += 1;
    }
    return posted;
  }

  // D. Nhắc cuộc họp 15 phút trước giờ bắt đầu, trong luồng của tin thông báo họp.
  async function meetingReminder(now) {
    const rows = (
      await pool.query(
        `UPDATE workspace_meetings m SET reminder_sent_at=NOW()
          FROM workspace_channels c
         WHERE c.id=m.channel_id AND c.status='active' AND m.status='scheduled' AND m.reminder_sent_at IS NULL
           AND m.starts_at>$1 AND m.starts_at<=$1::timestamptz+INTERVAL '15 minutes'
         RETURNING m.id,m.title,m.starts_at,m.meeting_url,m.message_id,m.channel_id,c.project_id`,
        [now],
      )
    ).rows;
    for (const row of rows) {
      const attendees = (
        await pool.query(
          `SELECT u.id,COALESCE(NULLIF(u.full_name,''),u.username) AS name FROM workspace_meeting_attendees a
             JOIN identity_users u ON u.id=a.user_id WHERE a.meeting_id=$1`,
          [row.id],
        )
      ).rows;
      const minutes = Math.max(1, Math.round((new Date(row.starts_at).getTime() - now.getTime()) / 60000));
      try {
        await postCard({
          channel: { id: row.channel_id, project_id: row.project_id },
          parentId: row.message_id,
          mentionIds: attendees.map((a) => a.id),
          body: `⏰ «${row.title}» bắt đầu sau ${minutes} phút. ${attendees.map((a) => `@${a.name}`).join(", ")}`,
          card: {
            bot: "meeting_reminder",
            title: `Cuộc họp bắt đầu sau ${minutes} phút`,
            items: [],
            actions: row.meeting_url ? [{ label: "Vào họp", link: row.meeting_url }] : [],
          },
        });
      } catch (error) {
        // Đăng lỗi thì bỏ đánh dấu để lượt sau nhắc lại (nếu vẫn còn trước giờ họp).
        await pool.query("UPDATE workspace_meetings SET reminder_sent_at=NULL WHERE id=$1", [row.id]);
        throw error;
      }
    }
    return rows.length;
  }

  async function run(name, fn) {
    try {
      return await fn();
    } catch (error) {
      log.warn(`[workspace-ops-bots] ${name}: ${error.message}`);
      return 0;
    }
  }

  async function scan({ operations = null, now = new Date() } = {}) {
    const clock = vietnamClock(now);
    if (!config.enabled) return { skipped: "disabled" };
    // Lịch họp do người dùng đặt nên nhắc cả ngoài giờ hành chính.
    const meetingReminders = await run("meeting_reminder", () => meetingReminder(now));
    if (clock.time < config.hoursFrom || clock.time >= config.hoursTo) return { skipped: "outside_hours", time: clock.time, meetingReminders };
    const holidays = await nonWorkingDays();
    return {
      healthDigest: await run("health_digest", () => healthDigest(operations, clock)),
      workDue: await run("work_due", () => workDue(now)),
      reportReminder: await run("report_reminder", () => reportReminder(clock, holidays)),
      meetingReminders,
      mode: config.mode,
    };
  }

  return { scan, projectChannels };
}

function isBotEnabled(settings, key) {
  const value = settings?.[key];
  return typeof value === "boolean" ? value : DEFAULT_ENABLED[key] !== false;
}

module.exports = { createOpsBots, readOpsConfig, vietnamClock, isBotEnabled, BOT_KEYS, BOT_LABELS, DEFAULT_ENABLED };
