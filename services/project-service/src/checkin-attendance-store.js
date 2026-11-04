"use strict";

/**
 * Lưu chấm công check-in/out theo từng ngày vào PostgreSQL.
 *
 * Nguyên tắc:
 * - Mọi ngày xử lý dạng chuỗi 'YYYY-MM-DD', tính theo UTC+7 cố định (không phụ thuộc TZ máy).
 * - Mỗi ngày: lấy đủ trang trước, rồi mới mở transaction ghi (upsert + xóa dòng cũ + sync_days).
 * - Ngày lỗi chỉ ghi sync_days='failed', KHÔNG xóa dữ liệu cũ của ngày đó.
 * - Không log/không đưa apiKey vào thông điệp lỗi.
 */

const CHECKIN_SYNC_LOCK_KEY = 736241095;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const UPSERT_CHUNK_SIZE = 200;
const MAX_DELETE_KEYS = 5000;
const ERROR_MAX_LENGTH = 2000;

function pad2(value) {
  return String(value).padStart(2, "0");
}

function isoFromMs(ms) {
  const date = new Date(ms);
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function parseIsoDate(isoDate) {
  const text = String(isoDate == null ? "" : isoDate).trim();
  const match = ISO_DATE_RE.exec(text);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return ms;
}

function vnToday(now = new Date()) {
  const ms = now instanceof Date ? now.getTime() : Number(now);
  if (!Number.isFinite(ms)) throw new Error("Mốc thời gian không hợp lệ để tính ngày Việt Nam.");
  return isoFromMs(ms + VN_OFFSET_MS);
}

function addDays(isoDate, n) {
  const base = parseIsoDate(isoDate);
  if (base === null) throw new Error(`Ngày không hợp lệ: ${isoDate}`);
  const days = Math.trunc(Number(n) || 0);
  return isoFromMs(base + days * DAY_MS);
}

function dateRange(from, to) {
  const start = parseIsoDate(from);
  const end = parseIsoDate(to);
  if (start === null || end === null || start > end) return [];
  const dates = [];
  for (let ms = start; ms <= end; ms += DAY_MS) dates.push(isoFromMs(ms));
  return dates;
}

function parseTimeOfDay(value) {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(value == null ? "" : value).trim());
  if (!match) return null;
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

// Mốc kế tiếp (epoch ms) trong danh sách giờ VN, tính chặt sau `nowMs`.
function nextVietnamSlot(nowMs, slots) {
  const vnNow = nowMs + VN_OFFSET_MS;
  const vnDayStart = Math.floor(vnNow / DAY_MS) * DAY_MS;
  let best = Infinity;
  for (const slot of slots) {
    let candidate = vnDayStart + slot.hours * 60 * 60 * 1000 + slot.minutes * 60 * 1000;
    if (candidate <= vnNow) candidate += DAY_MS;
    if (candidate < best) best = candidate;
  }
  return best - VN_OFFSET_MS;
}

function scheduleCheckinSync({
  times = ["12:00", "23:30"],
  run,
  logger = console,
  now = () => new Date(),
  setTimer = setTimeout,
} = {}) {
  if (typeof run !== "function") throw new Error("Thiếu hàm run để lên lịch đồng bộ chấm công.");
  const slots = (Array.isArray(times) ? times : [times])
    .map(parseTimeOfDay)
    .filter(Boolean)
    .sort((a, b) => a.hours * 60 + a.minutes - (b.hours * 60 + b.minutes));
  if (!slots.length) throw new Error("Danh sách giờ đồng bộ chấm công không hợp lệ (định dạng HH:MM).");

  let timer = null;
  let stopped = false;

  function reportError(error) {
    try {
      const message = error && error.message ? error.message : String(error);
      if (typeof logger?.error === "function") logger.error("Đồng bộ chấm công theo lịch thất bại:", message);
      else if (typeof logger?.warn === "function") logger.warn("Đồng bộ chấm công theo lịch thất bại:", message);
    } catch (_) {
      /* logger lỗi không được làm chết bộ lên lịch */
    }
  }

  function arm() {
    if (stopped) return;
    const current = now();
    const nowMs = current instanceof Date ? current.getTime() : Number(current);
    const target = nextVietnamSlot(nowMs, slots);
    timer = setTimer(() => {
      if (stopped) return;
      // Đặt mốc kế tiếp TRƯỚC khi chạy để lần chạy dài không làm trễ nhịp sau.
      arm();
      try {
        const result = run();
        if (result && typeof result.then === "function") result.catch(reportError);
      } catch (error) {
        reportError(error);
      }
    }, Math.max(0, target - nowMs));
  }

  arm();
  return {
    stop() {
      stopped = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}

const UPSERT_COLUMNS = [
  "attendance_code",
  "employee_code",
  "full_name",
  "department",
  "employee_type",
  "project_code",
  "project_name",
  "work_date",
  "check_in",
  "check_out",
  "resolved_address",
  "site",
  "site_address",
  "hours_worked",
  "status",
  "is_ot",
];

const UPSERT_SET = `${UPSERT_COLUMNS.map((column) => `${column} = EXCLUDED.${column}`).join(", ")}, synced_at = NOW()`;

// date_from/date_to trả chuỗi để pg không đổi DATE thành Date (lệch múi giờ khi JSON hóa).
const RUN_COLUMNS = "id, trigger, status, started_at, finished_at, rows_upserted, rows_deleted, error, to_char(date_from, 'YYYY-MM-DD') AS date_from, to_char(date_to, 'YYYY-MM-DD') AS date_to";

function toText(value) {
  return String(value == null ? "" : value);
}

function toNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function truncateError(message) {
  const text = toText(message).trim() || "Lỗi không xác định";
  return text.length > ERROR_MAX_LENGTH ? `${text.slice(0, ERROR_MAX_LENGTH)}…` : text;
}

function naturalKey(row) {
  return [row.employeeCode, row.workDate, row.projectCode, row.checkIn].join("\u0001");
}

function createCheckinStore({
  pool,
  apiUrl,
  apiKey,
  normalizeRow = (row) => row,
  fetchImpl = globalThis.fetch,
  pageSize = 500,
  maxPages = 200,
  timeoutMs = 30000,
  retryDelaysMs = [5000, 15000],
  logger = console,
  now = () => new Date(),
} = {}) {
  if (!pool || typeof pool.connect !== "function") throw new Error("Thiếu pool PostgreSQL cho kho chấm công.");
  const safePageSize = Math.max(1, Math.trunc(Number(pageSize) || 500));
  const safeMaxPages = Math.max(1, Math.trunc(Number(maxPages) || 200));
  const safeTimeoutMs = Math.max(1, Math.trunc(Number(timeoutMs) || 30000));
  const delays = (Array.isArray(retryDelaysMs) ? retryDelaysMs : [])
    .map((value) => Math.max(0, Math.trunc(Number(value) || 0)));

  let running = false;

  function sanitize(message) {
    const text = toText(message);
    const key = toText(apiKey);
    return key ? text.split(key).join("***") : text;
  }

  function vnNow() {
    return vnToday(typeof now === "function" ? now() : now);
  }

  function sleep(ms) {
    if (!(ms > 0)) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function buildPageUrl(date, page) {
    const base = toText(apiUrl).trim();
    if (!base) throw new Error("Chưa cấu hình CHECKIN_API_URL cho project-service nên không lấy được dữ liệu chấm công.");
    const query = new URLSearchParams({ date, page: String(page), limit: String(safePageSize) });
    return `${base}${base.includes("?") ? "&" : "?"}${query.toString()}`;
  }

  async function requestPage(date, page) {
    const url = buildPageUrl(date, page);
    const attempts = 1 + delays.length;
    let lastError = null;

    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (attempt > 0) await sleep(delays[attempt - 1]);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), safeTimeoutMs);
      try {
        let response;
        try {
          response = await fetchImpl(url, {
            headers: { "X-API-Key": toText(apiKey), Accept: "application/json" },
            signal: controller.signal,
          });
        } catch (error) {
          const timedOut = error?.name === "AbortError";
          const reason = timedOut ? `quá thời gian chờ ${Math.round(safeTimeoutMs / 1000)} giây` : "không kết nối được";
          lastError = new Error(`Không lấy được dữ liệu chấm công ngày ${date} (${reason}).`);
          lastError.retryable = true;
          continue;
        }

        let body = {};
        try {
          body = await response.json();
        } catch (_) {
          body = {};
        }

        if (!response.ok) {
          const status = Number(response.status) || 0;
          const retryable = status >= 500 || status === 408 || status === 429;
          const detail = sanitize(body?.error || body?.message || "").trim();
          lastError = new Error(
            `API chấm công trả lỗi ${status} cho ngày ${date}${detail ? `: ${detail}` : "."}`,
          );
          lastError.httpStatus = status;
          lastError.retryable = retryable;
          if (!retryable) throw lastError;
          continue;
        }

        if (!body || typeof body !== "object") body = {};
        return body;
      } finally {
        clearTimeout(timer);
      }
    }

    throw lastError || new Error(`Không lấy được dữ liệu chấm công ngày ${date}.`);
  }

  async function fetchDayRows(date) {
    const collected = [];
    let knownTotal = 0;
    for (let page = 1; page <= safeMaxPages; page += 1) {
      const body = await requestPage(date, page);
      const data = Array.isArray(body.data) ? body.data
        : Array.isArray(body.rows) ? body.rows
          : Array.isArray(body.items) ? body.items
            : null;
      if (!data) throw new Error(`API chấm công trả danh sách không hợp lệ cho ngày ${date}.`);
      collected.push(...data);

      const pagination = body.pagination || body.paging || {};
      const totalPages = toNumber(pagination.totalPages ?? pagination.total_pages ?? 0);
      const total = toNumber(pagination.total ?? body.total ?? 0);
      if (total > 0) knownTotal = total;

      if (totalPages > 0) {
        if (page >= totalPages) return collected;
        continue;
      }
      if (knownTotal > 0) {
        if (collected.length >= knownTotal) return collected;
        continue;
      }
      if (pagination.hasMore === false) return collected;
      if (pagination.hasMore !== true && data.length < safePageSize) return collected;
    }
    throw new Error(`Dữ liệu chấm công ngày ${date} vượt ${safeMaxPages} trang; chưa thực hiện đồng bộ.`);
  }

  function normalizeDailyRow(date, raw) {
    const normalized = normalizeRow(raw) || {};
    const project = normalized.project && typeof normalized.project === "object" ? normalized.project : {};
    const workDate = toText(normalized.date).trim();
    const employeeCode = toText(normalized.employeeCode).trim();
    if (!employeeCode || !workDate) return null;
    if (parseIsoDate(workDate) === null) return null;
    return {
      attendanceCode: toText(normalized.attendanceCode),
      employeeCode,
      fullName: toText(normalized.fullName),
      department: toText(normalized.department),
      employeeType: toText(normalized.employeeType),
      projectCode: toText(project.code),
      projectName: toText(project.name),
      workDate,
      checkIn: toText(normalized.checkIn),
      checkOut: toText(normalized.checkOut),
      resolvedAddress: toText(normalized.resolvedAddress),
      site: toText(normalized.site),
      siteAddress: toText(normalized.siteAddress),
      hoursWorked: toNumber(normalized.hoursWorked, 0),
      status: toText(normalized.status),
      isOt: Boolean(normalized.isOt),
    };
  }

  function rowValues(row) {
    return [
      row.attendanceCode,
      row.employeeCode,
      row.fullName,
      row.department,
      row.employeeType,
      row.projectCode,
      row.projectName,
      row.workDate,
      row.checkIn,
      row.checkOut,
      row.resolvedAddress,
      row.site,
      row.siteAddress,
      row.hoursWorked,
      row.status,
      row.isOt,
    ];
  }

  async function insertRows(client, rows) {
    for (let offset = 0; offset < rows.length; offset += UPSERT_CHUNK_SIZE) {
      const chunk = rows.slice(offset, offset + UPSERT_CHUNK_SIZE);
      const params = [];
      const tuples = chunk.map((row) => {
        const placeholders = rowValues(row).map((value) => {
          params.push(value);
          return `$${params.length}`;
        });
        return `(${placeholders.join(",")})`;
      });
      await client.query(
        `INSERT INTO attendance_checkin_daily (${UPSERT_COLUMNS.join(", ")})
         VALUES ${tuples.join(", ")}
         ON CONFLICT (employee_code, work_date, project_code, check_in)
         DO UPDATE SET ${UPSERT_SET}`,
        params,
      );
    }
  }

  // Xóa các dòng của ngày D không còn trong kết quả; dòng mang ngày khác D không bị đụng.
  async function deleteStaleRows(client, date, rows) {
    const keys = rows.filter((row) => row.workDate === date);
    if (!keys.length) {
      const result = await client.query("DELETE FROM attendance_checkin_daily WHERE work_date = $1", [date]);
      return Number(result?.rowCount) || 0;
    }
    if (keys.length > MAX_DELETE_KEYS) {
      // Quá nhiều khóa cho một câu NOT IN: xóa sạch ngày rồi ghi lại (hiếm, dữ liệu ngày vẫn đúng).
      const result = await client.query("DELETE FROM attendance_checkin_daily WHERE work_date = $1", [date]);
      return Number(result?.rowCount) || 0;
    }
    const params = [date];
    const tuples = keys.map((row) => {
      params.push(row.employeeCode, row.projectCode, row.checkIn);
      return `($${params.length - 2},$${params.length - 1},$${params.length})`;
    });
    const result = await client.query(
      `DELETE FROM attendance_checkin_daily
        WHERE work_date = $1
          AND (employee_code, project_code, check_in) NOT IN (${tuples.join(", ")})`,
      params,
    );
    return Number(result?.rowCount) || 0;
  }

  async function markDay(client, { date, status, rowCount, runId, error = "" }) {
    await client.query(
      `INSERT INTO attendance_checkin_sync_days (work_date, status, row_count, synced_at, run_id, error)
       VALUES ($1, $2, $3, NOW(), $4, $5)
       ON CONFLICT (work_date) DO UPDATE
         SET status = EXCLUDED.status,
             row_count = EXCLUDED.row_count,
             synced_at = NOW(),
             run_id = EXCLUDED.run_id,
             error = EXCLUDED.error`,
      [date, status, rowCount, runId, error],
    );
  }

  async function syncDates(dates, { trigger = "manual", actorId = "" } = {}) {
    if (running) return { runId: null, status: "skipped", reason: "running", days: [], rowsUpserted: 0, rowsDeleted: 0, skipped: 0 };

    const normalizedDates = [];
    const seenDates = new Set();
    for (const value of Array.isArray(dates) ? dates : []) {
      const text = toText(value).trim();
      if (parseIsoDate(text) === null || seenDates.has(text)) continue;
      seenDates.add(text);
      normalizedDates.push(text);
    }
    normalizedDates.sort();

    if (!normalizedDates.length) {
      return { runId: null, status: "skipped", reason: "no-dates", days: [], rowsUpserted: 0, rowsDeleted: 0, skipped: 0 };
    }

    running = true;
    let client = null;
    let locked = false;
    let runId = null;
    let rowsUpserted = 0;
    let rowsDeleted = 0;
    let skipped = 0;
    const days = [];

    try {
      client = await pool.connect();
      const lockResult = await client.query("SELECT pg_try_advisory_lock($1) AS locked", [CHECKIN_SYNC_LOCK_KEY]);
      locked = Boolean(lockResult?.rows?.[0]?.locked);
      if (!locked) {
        return { runId: null, status: "skipped", reason: "running", days: [], rowsUpserted: 0, rowsDeleted: 0, skipped: 0 };
      }

      const dateFrom = normalizedDates[0];
      const dateTo = normalizedDates[normalizedDates.length - 1];
      const inserted = await client.query(
        `INSERT INTO attendance_checkin_sync_runs (trigger, actor_id, date_from, date_to, status)
         VALUES ($1, $2, $3, $4, 'running') RETURNING id`,
        [trigger, toText(actorId), dateFrom, dateTo],
      );
      runId = inserted?.rows?.[0]?.id ?? null;

      if (!toText(apiKey)) {
        const error = "Chưa cấu hình CHECKIN_API_KEY cho project-service nên không đồng bộ được chấm công.";
        if (runId !== null) {
          await client.query(
            `UPDATE attendance_checkin_sync_runs
                SET status = 'failed', finished_at = NOW(), error = $2
              WHERE id = $1`,
            [runId, error],
          );
        }
        return { runId, status: "failed", days: [], rowsUpserted: 0, rowsDeleted: 0, skipped: 0, error };
      }

      for (const date of normalizedDates) {
        let dayRows = null;
        let daySkipped = 0;
        try {
          const rawRows = await fetchDayRows(date);
          const unique = new Map();
          for (const raw of rawRows) {
            const row = normalizeDailyRow(date, raw);
            if (!row) {
              daySkipped += 1;
              continue;
            }
            // Trùng natural key trong cùng một ngày: dòng sau thắng.
            unique.set(naturalKey(row), row);
          }
          dayRows = [...unique.values()];

          // An toàn dữ liệu: API trả 0 dòng cho ngày mà DB đang có dữ liệu thì nhiều khả
          // năng là lỗi tạm của nguồn (vẫn HTTP 200). Giữ nguyên dữ liệu cũ, đánh dấu
          // ngày lỗi để màn xuất cảnh báo và có thể đồng bộ lại sau.
          if (!dayRows.some((row) => row.workDate === date)) {
            const existing = await client.query(
              "SELECT count(*)::int AS n FROM attendance_checkin_daily WHERE work_date = $1",
              [date],
            );
            const existingCount = Number(existing?.rows?.[0]?.n) || 0;
            if (existingCount > 0) {
              throw new Error(`API chấm công trả 0 dòng cho ngày ${date} trong khi đã lưu ${existingCount} dòng; giữ dữ liệu cũ, cần đồng bộ lại.`);
            }
          }

          let deleted = 0;
          await client.query("BEGIN");
          try {
            deleted = await deleteStaleRows(client, date, dayRows);
            await insertRows(client, dayRows);
            await markDay(client, { date, status: "ok", rowCount: dayRows.length, runId });
            await client.query("COMMIT");
          } catch (error) {
            await client.query("ROLLBACK");
            throw error;
          }
          rowsDeleted += deleted;
          rowsUpserted += dayRows.length;
          skipped += daySkipped;
          days.push({ date, status: "ok", rowCount: dayRows.length, error: "" });
        } catch (error) {
          const message = truncateError(sanitize(error?.message || error));
          try {
            await markDay(client, { date, status: "failed", rowCount: 0, runId, error: message });
          } catch (markError) {
            reportLog("warn", `Không ghi được trạng thái lỗi đồng bộ ngày ${date}: ${markError?.message || markError}`);
          }
          days.push({ date, status: "failed", rowCount: 0, error: message });
        }
      }

      const okCount = days.filter((day) => day.status === "ok").length;
      const status = okCount === days.length ? "ok" : okCount > 0 ? "partial" : "failed";
      const failedDays = days.filter((day) => day.status === "failed");
      const errorText = failedDays.length ? truncateError(failedDays.map((day) => `${day.date}: ${day.error}`).join(" | ")) : "";
      if (runId !== null) {
        await client.query(
          `UPDATE attendance_checkin_sync_runs
              SET status = $2, finished_at = NOW(), rows_upserted = $3, rows_deleted = $4, error = $5
            WHERE id = $1`,
          [runId, status, rowsUpserted, rowsDeleted, errorText],
        );
      }
      return { runId, status, days, rowsUpserted, rowsDeleted, skipped };
    } finally {
      if (locked && client) {
        try {
          await client.query("SELECT pg_advisory_unlock($1)", [CHECKIN_SYNC_LOCK_KEY]);
        } catch (_) {
          /* phiên sẽ được trả về pool, khóa tự nhả khi đóng kết nối */
        }
      }
      if (client && typeof client.release === "function") client.release();
      running = false;
    }
  }

  function reportLog(level, message) {
    try {
      const fn = logger?.[level] || logger?.log;
      if (typeof fn === "function") fn.call(logger, message);
    } catch (_) {
      /* bỏ qua lỗi logger */
    }
  }

  async function markInterruptedRuns() {
    const result = await pool.query(
      `UPDATE attendance_checkin_sync_runs
          SET status = 'failed', error = 'interrupted', finished_at = NOW()
        WHERE status = 'running'`,
    );
    return Number(result?.rowCount) || 0;
  }

  async function missingDates({ from, to } = {}) {
    const start = parseIsoDate(from);
    const end = parseIsoDate(to);
    if (start === null || end === null) return [];
    const today = vnToday(typeof now === "function" ? now() : now);
    const cappedTo = isoFromMs(Math.min(end, parseIsoDate(today)));
    if (start > parseIsoDate(cappedTo)) return [];
    const result = await pool.query(
      `SELECT to_char(work_date, 'YYYY-MM-DD') AS work_date
         FROM attendance_checkin_sync_days
        WHERE status = 'ok' AND work_date BETWEEN $1 AND $2`,
      [isoFromMs(start), cappedTo],
    );
    const synced = new Set((result?.rows || []).map((row) => row.work_date));
    return dateRange(isoFromMs(start), cappedTo).filter((date) => !synced.has(date));
  }

  async function getStatus({ from, to } = {}) {
    const runningResult = await pool.query(
      `SELECT 1 FROM attendance_checkin_sync_runs
        WHERE status = 'running' AND started_at > NOW() - INTERVAL '2 hours'
        LIMIT 1`,
    );
    const lastRunResult = await pool.query(
      `SELECT ${RUN_COLUMNS} FROM attendance_checkin_sync_runs
        ORDER BY started_at DESC, id DESC LIMIT 1`,
    );
    const syncedResult = await pool.query(
      `SELECT to_char(MAX(work_date), 'YYYY-MM-DD') AS synced_through
         FROM attendance_checkin_sync_days WHERE status = 'ok'`,
    );
    const lastRow = lastRunResult?.rows?.[0] || null;
    const lastRun = lastRow ? {
      id: lastRow.id,
      trigger: lastRow.trigger,
      status: lastRow.status,
      startedAt: lastRow.started_at,
      finishedAt: lastRow.finished_at,
      rowsUpserted: Number(lastRow.rows_upserted) || 0,
      rowsDeleted: Number(lastRow.rows_deleted) || 0,
      error: toText(lastRow.error),
      dateFrom: lastRow.date_from,
      dateTo: lastRow.date_to,
    } : null;
    return {
      running: running || Number(runningResult?.rowCount) > 0,
      lastRun,
      syncedThrough: syncedResult?.rows?.[0]?.synced_through || null,
      missingDates: from && to ? await missingDates({ from, to }) : [],
    };
  }

  async function listRows({ from, to, projectCode = "" } = {}) {
    const params = [from, to];
    let sql = `SELECT employee_code, full_name, department, project_code, project_name,
                      to_char(work_date, 'YYYY-MM-DD') AS work_date,
                      check_in, check_out, resolved_address, site, site_address,
                      hours_worked, is_ot, status
                 FROM attendance_checkin_daily
                WHERE work_date BETWEEN $1 AND $2`;
    if (toText(projectCode).trim()) {
      params.push(toText(projectCode).trim());
      sql += ` AND project_code = $${params.length}`;
    }
    sql += " ORDER BY work_date, full_name, check_in";
    const result = await pool.query(sql, params);
    return (result?.rows || []).map((row) => ({
      employeeCode: toText(row.employee_code),
      fullName: toText(row.full_name),
      department: toText(row.department),
      project: { code: toText(row.project_code), name: toText(row.project_name) },
      date: toText(row.work_date),
      checkIn: toText(row.check_in),
      checkOut: toText(row.check_out),
      resolvedAddress: toText(row.resolved_address),
      site: toText(row.site),
      siteAddress: toText(row.site_address),
      hoursWorked: toNumber(row.hours_worked, 0),
      isOt: Boolean(row.is_ot),
      status: toText(row.status),
    }));
  }

  async function catchUp({ backfillFrom, maxDays = 120 } = {}) {
    const today = vnToday(typeof now === "function" ? now() : now);
    const limit = Math.max(1, Math.trunc(Number(maxDays) || 120));
    let backfillMissing = [];
    if (parseIsoDate(backfillFrom) !== null) {
      backfillMissing = await missingDates({ from: backfillFrom, to: today });
    }
    const recent = dateRange(addDays(today, -3), today);
    const dates = [...new Set([...backfillMissing.slice(-limit), ...recent])].sort();
    if (!dates.length) {
      return { runId: null, status: "skipped", reason: "no-dates", days: [], rowsUpserted: 0, rowsDeleted: 0, skipped: 0 };
    }
    return syncDates(dates, { trigger: "startup" });
  }

  return {
    isRunning() {
      return running;
    },
    syncDates,
    markInterruptedRuns,
    missingDates,
    getStatus,
    listRows,
    catchUp,
  };
}

module.exports = {
  CHECKIN_SYNC_LOCK_KEY,
  vnToday,
  addDays,
  dateRange,
  scheduleCheckinSync,
  createCheckinStore,
};