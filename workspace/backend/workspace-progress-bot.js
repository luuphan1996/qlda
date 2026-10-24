// Bot "Nhập tiến độ": người có quyền ghi sản lượng bấm nút trên một tin báo cáo của Leader,
// bot đọc tin (progress-report-parser.js) và cộng sản lượng vào tiến độ dự án.
//
// Quy tắc dữ liệu (khớp syncAttendanceToProgress của QLDA):
// - Số từ CHẤM CÔNG là số chính thức. Ngày/công việc đã có sản lượng tự sinh từ chấm công
//   (source=daily_progress) thì bot không ghi, chỉ báo lại.
// - Bot ghi một dòng riêng cho mỗi (ngày, công việc): source=chat_report,
//   source_key=chat-report:<ngày>:<công việc>; nhiều báo cáo cùng ngày thì cộng dồn.
//   Khi Leader nhập công sau đó, QLDA tự thay dòng này bằng số chấm công.
// - Mỗi phần đã cộng nằm trong workspace_progress_imports để hoàn tác đúng phần đó.
const { randomUUID } = require("crypto");
const { parseProgressReport, quantityForTask } = require("./progress-report-parser");

const SOURCE = "chat_report";
const ADMIN_ROLES = new Set(["project-admin", "department-leadership"]);

function httpError(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function vnDate(value) {
  return new Date(new Date(value).getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

const fmt = (n) => Number(n || 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 });
const dmy = (iso) => iso.split("-").reverse().slice(0, 2).join("/");

function createProgressBot({ pool, production, projectAccess, loadMessage, logAudit, postThread, log = console }) {
  async function context(messageId, actor, options = {}) {
    const { message, channel } = await loadMessage(messageId, actor, options);
    if (!channel.project_id) throw httpError("Tin nhắn không thuộc phòng của dự án nào.", 400);
    const access = await projectAccess(actor, channel.project_id);
    const canImport = ADMIN_ROLES.has(actor.role_key) || Boolean(access?.manage || access?.attendance);
    const author = (
      await pool.query("SELECT id,username,full_name,employee_code FROM identity_users WHERE id::text=$1", [message.actor_id])
    ).rows[0];
    const tasks = (
      await pool.query(
        `SELECT id,work_type,work_content,volume_unit,task_kind,status FROM project_tasks WHERE project_id=$1 ORDER BY work_type,work_content`,
        [channel.project_id],
      )
    ).rows;
    const aliases = new Map(
      (
        await pool.query("SELECT phrase_key,task_id FROM workspace_progress_aliases WHERE project_id=$1", [channel.project_id])
      ).rows.map((r) => [r.phrase_key, r.task_id]),
    );
    return { message, channel, canImport, author, tasks, aliases, projectId: channel.project_id };
  }

  function parse(ctx, dateOverride) {
    const parsed = parseProgressReport(ctx.message.body, ctx.tasks, { today: vnDate(ctx.message.created_at), aliases: ctx.aliases });
    if (dateOverride && /^\d{4}-\d{2}-\d{2}$/.test(dateOverride)) parsed.date = dateOverride;
    return parsed;
  }

  async function ledger(messageId) {
    return (
      await pool.query("SELECT * FROM workspace_progress_imports WHERE message_id=$1 ORDER BY line_index,created_at", [messageId])
    ).rows;
  }

  const taskLabel = (tasks, id) => {
    const t = tasks.find((x) => x.id === id);
    if (!t) return "Công việc";
    return t.work_content && t.work_content !== t.work_type ? `${t.work_type} – ${t.work_content}` : t.work_type || t.work_content;
  };

  async function status(messageId, actor) {
    const ctx = await context(messageId, actor);
    const parsed = parse(ctx);
    const rows = await ledger(messageId);
    const active = new Map(rows.filter((r) => r.status === "active").map((r) => [r.line_index, r]));
    const done = new Map(rows.filter((r) => r.status === "superseded").map((r) => [r.line_index, r]));
    return {
      canImport: ctx.canImport,
      date: rows.find((r) => r.status === "active")?.work_date ? vnDate(rows.find((r) => r.status === "active").work_date) : parsed.date,
      future: parsed.future,
      lines: parsed.lines.map((line) => {
        const imported = active.get(line.index) || done.get(line.index);
        return {
          ...line,
          imported: imported
            ? { taskId: imported.task_id, label: taskLabel(ctx.tasks, imported.task_id), quantity: Number(imported.quantity), status: imported.status, by: imported.created_by_name }
            : null,
        };
      }),
      tasks: ctx.tasks
        .filter((t) => (t.task_kind || "normal") !== "external" && t.status !== "cancelled")
        .map((t) => ({ id: t.id, label: taskLabel(ctx.tasks, t.id), unit: t.volume_unit || "" })),
      hasActive: active.size > 0,
    };
  }

  // Khóa theo (dự án, công việc, ngày) để hai báo cáo cộng cùng lúc không mất phần nào.
  async function withLock(key, fn) {
    const client = await pool.connect();
    try {
      await client.query("SELECT pg_advisory_lock(hashtext($1))", [key]);
      return await fn();
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtext($1))", [key]).catch(() => undefined);
      client.release();
    }
  }

  async function addToProgress(ctx, line, taskId, date, actor, req) {
    const task = ctx.tasks.find((t) => t.id === taskId);
    const unit = task?.volume_unit || "";
    // Số theo đúng đơn vị của công việc ("50 hộp/50.996 trang" → Scan A4 lấy 50.996 trang).
    const picked = task && quantityForTask(line, task);
    if (!picked) return { result: "unit_mismatch" };
    line = { ...line, quantity: picked.quantity };
    const fromAttendance = await pool.query(
      `SELECT quantity FROM task_production_entries
        WHERE project_id=$1 AND task_id=$2 AND work_date=$3 AND source='daily_progress' AND quantity>0 LIMIT 1`,
      [ctx.projectId, taskId, date],
    );
    if (fromAttendance.rowCount) return { result: "attendance", attendanceQuantity: Number(fromAttendance.rows[0].quantity) };

    // Giữ chỗ trước: bấm hai lần chỉ một lần được ghi.
    const ledgerId = randomUUID();
    try {
      await pool.query(
        `INSERT INTO workspace_progress_imports(id,message_id,project_id,line_index,line_text,task_id,work_date,quantity,unit,created_by,created_by_name)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [ledgerId, ctx.message.id, ctx.projectId, line.index, line.raw.slice(0, 500), taskId, date, line.quantity, unit, actor.id, actor.full_name || actor.username || ""],
      );
    } catch (error) {
      if (error.code === "23505") return { result: "already" };
      throw error;
    }
    try {
      const sourceKey = `chat-report:${date}:${taskId}`;
      const entry = await withLock(`${ctx.projectId}:${sourceKey}`, async () => {
        const before = await production.progress(ctx.projectId);
        const existing = (
          await pool.query("SELECT * FROM task_production_entries WHERE project_id=$1 AND source_key=$2", [ctx.projectId, sourceKey])
        ).rows[0];
        const note = `Từ báo cáo chat của ${ctx.author?.full_name || ctx.author?.username || "Leader"}: “${line.raw.slice(0, 160)}”`;
        let saved;
        if (existing) {
          saved = await production.update(ctx.projectId, existing.id, {
            quantity: Number(existing.quantity) + line.quantity,
            reason: `Cộng báo cáo chat ngày ${date}`,
            adjustmentReason: `Cộng báo cáo chat ngày ${date}`,
            note,
          }, actor);
        } else {
          saved = await production.create(ctx.projectId, {
            taskId,
            workDate: date,
            shiftCode: "HC",
            performerType: "person",
            performerId: ctx.author?.employee_code || ctx.author?.username || "",
            performerName: ctx.author?.full_name || ctx.author?.username || "",
            quantity: line.quantity,
            unit,
            source: SOURCE,
            sourceKey,
            status: "confirmed",
            note,
          }, actor);
        }
        const after = await production.progress(ctx.projectId);
        await logAudit({
          actor,
          action: existing ? "update" : "create",
          entityType: "task_production_entry",
          entityId: saved.id,
          projectId: ctx.projectId,
          details: {
            source: "workspace-chat-report",
            messageId: ctx.message.id,
            line: line.raw.slice(0, 300),
            added: line.quantity,
            quantity: saved.quantity,
            workDate: date,
            progressBefore: before,
            progressAfter: after,
          },
          req,
        });
        return saved;
      });
      await pool.query("UPDATE workspace_progress_imports SET production_entry_id=$2 WHERE id=$1", [ledgerId, entry.id]);
      return { result: "imported" };
    } catch (error) {
      await pool.query("DELETE FROM workspace_progress_imports WHERE id=$1", [ledgerId]);
      throw error;
    }
  }

  // Bấm "Nhập tiến độ". choices: { [lineIndex]: taskId | "" } cho các dòng bot chưa chắc.
  async function importMessage(messageId, payload, actor, req) {
    const ctx = await context(messageId, actor);
    if (!ctx.canImport) throw httpError("Bạn không có quyền nhập sản lượng của dự án này.", 403);
    if (!["message"].includes(ctx.message.message_type)) throw httpError("Chỉ nhập tiến độ từ tin nhắn thường.", 400);
    const parsed = parse(ctx, payload?.date);
    if (!parsed.lines.length) throw httpError("Không tìm thấy dòng sản lượng nào (việc + con số) trong tin này.", 400);
    if (parsed.date > vnDate(Date.now())) throw httpError("Ngày báo cáo ở tương lai.", 400);
    const choices = payload?.choices && typeof payload.choices === "object" ? payload.choices : {};
    const validTask = new Set(ctx.tasks.filter((t) => (t.task_kind || "normal") !== "external" && t.status !== "cancelled").map((t) => t.id));
    const results = [];
    for (const line of parsed.lines) {
      // Dòng lũy kế ("tổng") và dòng chi tiết sau "trong đó" không bao giờ được cộng.
      if (line.status === "cumulative" || line.status === "detail") {
        results.push({ index: line.index, result: line.status });
        continue;
      }
      const chosen = Object.prototype.hasOwnProperty.call(choices, line.index) ? String(choices[line.index] || "") : "";
      const taskId = chosen && validTask.has(chosen) ? chosen : line.taskId;
      if (!taskId) {
        results.push({ index: line.index, result: line.status });
        continue;
      }
      const outcome = await addToProgress(ctx, line, taskId, parsed.date, actor, req);
      // Người dùng đã chọn công việc cho cụm từ này → nhớ cho các báo cáo sau của dự án.
      if (chosen && line.key && outcome.result !== "unit_mismatch")
        await pool.query(
          `INSERT INTO workspace_progress_aliases(project_id,phrase_key,task_id,updated_by,updated_at) VALUES($1,$2,$3,$4,NOW())
           ON CONFLICT(project_id,phrase_key) DO UPDATE SET task_id=EXCLUDED.task_id,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
          [ctx.projectId, line.key, taskId, actor.id],
        );
      const task = ctx.tasks.find((t) => t.id === taskId);
      results.push({ index: line.index, taskId, quantity: (task && quantityForTask(line, task)?.quantity) || line.quantity, unit: task?.volume_unit || line.unit, ...outcome });
    }
    // Hiện thẻ tiến độ dưới tin báo cáo.
    await pool.query(
      "UPDATE workspace_messages SET metadata=metadata||'{\"progressImport\":true}'::jsonb,updated_at=NOW() WHERE id=$1",
      [messageId],
    );
    const imported = results.filter((r) => r.result === "imported");
    const skipped = results.filter((r) => r.result === "attendance");
    const pending = results.filter((r) => r.result === "ambiguous" || r.result === "unmatched");
    const mismatch = results.filter((r) => r.result === "unit_mismatch");
    if (imported.length || skipped.length || mismatch.length) {
      const parts = [
        imported.length && `Đã nhập tiến độ ngày ${dmy(parsed.date)}: ${imported.map((r) => `${taskLabel(ctx.tasks, r.taskId)} +${fmt(r.quantity)}`).join("; ")}`,
        skipped.length && `Bỏ qua (đã có số từ chấm công): ${skipped.map((r) => taskLabel(ctx.tasks, r.taskId)).join(", ")}`,
        pending.length && `${pending.length} dòng cần chọn công việc`,
        mismatch.length && `${mismatch.length} dòng không có số đúng đơn vị của công việc đã chọn`,
      ].filter(Boolean);
      await postThread(ctx.channel, actor, `📈 ${parts.join(" · ")}`, { kind: "progress_import", event: "imported" }, messageId);
    }
    return { date: parsed.date, results, status: await status(messageId, actor) };
  }

  async function undoMessage(messageId, actor, req, { reason = "Hoàn tác nhập tiến độ từ báo cáo chat", quiet = false, allowRecalled = false } = {}) {
    const ctx = await context(messageId, actor, { allowRecalled });
    if (!ctx.canImport) throw httpError("Bạn không có quyền sửa sản lượng của dự án này.", 403);
    const rows = (await ledger(messageId)).filter((r) => r.status === "active");
    let undone = 0;
    let superseded = 0;
    for (const row of rows) {
      const sourceKey = `chat-report:${vnDate(row.work_date)}:${row.task_id}`;
      await withLock(`${ctx.projectId}:${sourceKey}`, async () => {
        const entry = row.production_entry_id
          ? (await pool.query("SELECT * FROM task_production_entries WHERE id=$1", [row.production_entry_id])).rows[0]
          : null;
        if (entry && entry.source !== SOURCE) {
          // QLDA đã thay bằng số chấm công: không trừ vào số chính thức.
          await pool.query("UPDATE workspace_progress_imports SET status='superseded',undone_by=$2,undone_at=NOW() WHERE id=$1", [row.id, actor.id]);
          superseded += 1;
          return;
        }
        if (entry) {
          const before = await production.progress(ctx.projectId);
          const left = Number((Number(entry.quantity) - Number(row.quantity)).toFixed(4));
          if (left <= 0) await production.remove(ctx.projectId, entry.id);
          else await production.update(ctx.projectId, entry.id, { quantity: left, reason, adjustmentReason: reason }, actor);
          await logAudit({
            actor,
            action: left <= 0 ? "delete" : "update",
            entityType: "task_production_entry",
            entityId: entry.id,
            projectId: ctx.projectId,
            details: { source: "workspace-chat-report", messageId, undo: Number(row.quantity), quantity: Math.max(left, 0), reason, progressBefore: before, progressAfter: await production.progress(ctx.projectId) },
            req,
          });
        }
        await pool.query("UPDATE workspace_progress_imports SET status='undone',undone_by=$2,undone_at=NOW() WHERE id=$1", [row.id, actor.id]);
        undone += 1;
      });
    }
    if (!quiet && (undone || superseded))
      await postThread(
        ctx.channel,
        actor,
        `↩ Đã hoàn tác ${undone} dòng tiến độ${superseded ? `; ${superseded} dòng đã được thay bằng số chấm công nên giữ nguyên` : ""}`,
        { kind: "progress_import", event: "undone" },
        messageId,
      );
    return { undone, superseded };
  }

  // Tin bị thu hồi: hoàn tác phần đã nhập. Tin bị sửa: nhập lại theo nội dung mới.
  async function onMessageChanged(messageId, action, actor) {
    const active = (await ledger(messageId)).some((r) => r.status === "active");
    if (!active) return;
    try {
      if (action === "recall") {
        await undoMessage(messageId, actor, null, { reason: "Tin báo cáo đã bị thu hồi", quiet: true, allowRecalled: true });
        return;
      }
      await undoMessage(messageId, actor, null, { reason: "Tin báo cáo đã được sửa", quiet: true });
      await importMessage(messageId, {}, actor, null);
    } catch (error) {
      log.warn(`[workspace-progress-bot] ${messageId} ${action}: ${error.message}`);
      const message = (await pool.query("SELECT channel_id FROM workspace_messages WHERE id=$1", [messageId])).rows[0];
      if (message)
        await postThread(
          { id: message.channel_id },
          actor,
          `⚠️ Tin báo cáo đã ${action === "recall" ? "thu hồi" : "sửa"} nhưng chưa điều chỉnh được tiến độ (${error.message}). PM/Leader kiểm tra lại tab Sản lượng.`,
          { kind: "progress_import", event: "error" },
          messageId,
        ).catch(() => undefined);
    }
  }

  return { status, importMessage, undoMessage, onMessageChanged };
}

module.exports = { createProgressBot, SOURCE };
