const { createTaskFromPlan } = require("./plan-task-create");
const { accountStartupStep } = require("../../identity-service/src/account-startup");
const { createProjectMembership, isAssignedManager } = require("./project-membership");
const { isCompanyEmployee } = require("./hcns-accounts");
const { getProjectStartup, setupResourceAllowed } = require("./project-startup");
const { createHcnsProjectSync, fetchAllPages } = require("./hcns-project-sync");
const { scheduleDailyHcnsSync } = require("./hcns-project-schedule");
const projectNotificationPolicy = require("./project-notification-policy");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { createHash, randomUUID, timingSafeEqual } = require("crypto");
const { execFile, execFileSync, spawn } = require("child_process");
const { promisify } = require("util");
const { Pool } = require("pg");
const XLSX = require("xlsx");
const ExcelJS = require("exceljs");
const PDFDocument = require("pdfkit");
const { readJson, sendJson } = require("../../../platforms/shared-libraries/node/http");
const {
  actorMatchesAssignment: actorMatchesText,
  actorAssignmentPatterns,
} = require("./access-scope");
const { createOperationalWorkService } = require("./operational-work");
const {
  PAUSED_CODE: OPERATIONAL_PAUSED_CODE,
  PAUSED_WORK_ERROR: OPERATIONAL_PAUSED_WORK_ERROR,
  PAUSED_NOTIFICATION_ERROR: OPERATIONAL_PAUSED_NOTIFICATION_ERROR,
  getRuntimeFeatures,
  isOperationalCenterPaused,
} = require("./operational-feature-policy");
const { buildExecutiveActions } = require("./executive-actions");
const { progress: buildDetailedSCurve } = require("../../../platforms/shared-libraries/node/project-scurve");
const { isCompanyAttendance } = require("../../../platforms/shared-libraries/node/attendance-personnel");
const { scopedAttendanceRows, staffSyncCandidates, selectStaffForSync } = require("./project-staff-sync");
const { createProjectRegisterService } = require("./project-register");
const { createProjectReviewSnapshotService } = require("./project-review-snapshot");
const {
  buildChangeImpact,
  buildExecutiveDraft,
  buildForecastScenarios,
  buildPortfolioCapacity,
  buildProductIntelligence,
} = require("./product-intelligence");
const {
  computeMilestoneWeightedProgress,
  forecastByStage,
  getDeliveryMetrics,
} = require("./delivery-metrics");
const { buildConstructionPlanPdf } = require("./construction-plan-export");
const planBuilder = require("./plan-builder");
const { buildPlanWorkbook } = require("./plan-builder-export");
const { normalizeItemNo, isAncestorNo } = require("./plan-cpm");
const { buildTaskIdsByNormalizedName } = require("./task-name-index");
const {
  HR_SALARY_COLUMNS,
  HR_ATTENDANCE_COLUMNS,
  HR_PROFILE_COLUMNS,
  buildSalaryRows: buildHrSalaryRows,
  buildAttendanceRows: buildHrAttendanceRows,
  buildProfileRows: buildHrProfileRows,
  rowsToSheet: hrRowsToSheet,
  columnWidths: hrColumnWidths,
} = require("./hr-payroll-export");

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "0.0.0.0";
const eventLogPath = process.env.EVENT_LOG_PATH || "/tmp/project-events.log";
const storageRoot = process.env.FILE_STORAGE_ROOT || path.resolve(__dirname, "../../..", "storage");
const exportDir = process.env.EXPORT_DIR || path.join(storageRoot, "exports");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const projectMembership = createProjectMembership({ pool });

// Bản ghi từ máy chủ cũ lưu đường dẫn tuyệt đối. Khi chuyển/khôi phục CSDL sang
// máy mới, lấy lại phần tương đối từ `uploads/` để file tiếp tục được phục vụ từ
// FILE_STORAGE_ROOT hiện tại. Chỉ chấp nhận đường dẫn nằm trong thư mục uploads.
function resolveAttachmentStoragePath(row = {}) {
  const storedPath = String(row.storage_path || "");
  if (storedPath && fs.existsSync(storedPath)) return storedPath;
  const normalized = storedPath.replace(/\\/g, "/");
  const marker = "/uploads/";
  const markerIndex = normalized.indexOf(marker);
  if (markerIndex < 0) return storedPath;
  const candidate = path.resolve(storageRoot, normalized.slice(markerIndex + 1));
  const uploadsRoot = path.resolve(storageRoot, "uploads");
  return candidate.startsWith(`${uploadsRoot}${path.sep}`) ? candidate : storedPath;
}
const {
  listProjectRegister,
  upsertProjectRegisterItem,
} = createProjectRegisterService({ pool, randomUUID, dateText });
const {
  getProjectReviewSnapshot,
  getProjectReviewSnapshots,
} = createProjectReviewSnapshotService({ pool, getDeliveryMetrics });
const databaseRetryLimit = Number(process.env.DATABASE_RETRY_LIMIT || 30);
const databaseRetryDelayMs = Number(process.env.DATABASE_RETRY_DELAY_MS || 1000);
const slowRequestMs = Number(process.env.SLOW_REQUEST_MS || 750);
const checkinApiUrl = process.env.CHECKIN_API_URL || "https://fsi-checkin-api.onrender.com/api/v1/integration/attendance";
const checkinApiKey = process.env.CHECKIN_API_KEY || "";
const inferredHcnsProjectRequestApiUrl = checkinApiUrl.includes("/attendance")
  ? checkinApiUrl.replace(/\/attendance(?:\?.*)?$/, "/project-requests")
  : "";
const hcnsProjectRequestApiUrl = process.env.HCNS_PROJECT_REQUEST_API_URL || inferredHcnsProjectRequestApiUrl;
const hcnsProjectRequestApiKey = process.env.HCNS_PROJECT_REQUEST_API_KEY || checkinApiKey;
const hrPayrollApiKey = String(process.env.HR_PAYROLL_API_KEY || "");
const hrPayrollRequireHttps = String(process.env.HR_PAYROLL_REQUIRE_HTTPS || "true").toLowerCase() !== "false";
const internalWorkerToken = String(process.env.INTERNAL_WORKER_TOKEN || "");
if (!internalWorkerToken) throw new Error("INTERNAL_WORKER_TOKEN là bắt buộc.");
const projectSetupGateEnabled = String(process.env.PROJECT_SETUP_GATE || "").trim().toLowerCase() === "on";
const execFileAsync = promisify(execFile);
const applicationRoot = process.env.APP_ROOT || path.resolve(__dirname, "../../..");
const backupDataRoot = process.env.QLDA_DATA_ROOT || storageRoot;
const dailyBackupRoot = process.env.DAILY_BACKUP_ROOT || path.join(backupDataRoot, "backups", "daily");
const backupScriptPath = process.env.BACKUP_SCRIPT_PATH || path.join(applicationRoot, "scripts", "backup-daily.sh");
const restoreScriptPath = process.env.RESTORE_SCRIPT_PATH || path.join(applicationRoot, "scripts", "restore-production.sh");
const restoreStatusPath = path.join(applicationRoot, ".native", "restore-status.json");
const restoreJobDir = path.join(applicationRoot, ".native", "restore-jobs");
const localBackupReplicaRoot = process.env.LOCAL_BACKUP_REPLICA_ROOT || path.join(applicationRoot, ".native", "backups", "daily");
const backupSchedule = process.env.BACKUP_SCHEDULE || "0 21 * * *";
const backupTimezone = process.env.BACKUP_TIMEZONE || "Asia/Ho_Chi_Minh";
const backupMaximumAgeSeconds = Number(process.env.BACKUP_MAXIMUM_AGE_SECONDS || 93600);
let backupRunChild = null;
let backupRunState = { status: "idle", startedAt: null, finishedAt: null, exitCode: null, requestedBy: "" };

const operationalWork = createOperationalWorkService({
  pool,
  createNotification,
  resolveRecipients,
  getProjectAccess,
  getNonWorkingDaySet,
  getProjectControlRoom,
});

function assertStorageAvailable() {
  if (String(process.env.QLDA_REQUIRE_NETWORK_STORAGE || "false").toLowerCase() !== "true") return;
  const networkFsTypes = new Set([0x6969, 0xff534d42, 0xfe534d42]); // NFS, CIFS/SMB1/SMB2
  let stat;
  try {
    stat = fs.statfsSync(storageRoot);
  } catch (_) {
    const error = new Error("Kho chứng từ NAS không khả dụng. Hệ thống đã chặn ghi để bảo vệ dữ liệu.");
    error.statusCode = 503;
    throw error;
  }
  if (!networkFsTypes.has(Number(stat.type))) {
    const error = new Error("Kho chứng từ không còn nằm trên NAS. Hệ thống đã chặn ghi để tránh thất lạc file.");
    error.statusCode = 503;
    throw error;
  }
}

fs.mkdirSync(storageRoot, { recursive: true });
fs.mkdirSync(exportDir, { recursive: true });

function readBackupJson(filename) {
  try {
    const stat = fs.statSync(filename);
    if (!stat.isFile() || stat.size > 1_000_000) return null;
    return JSON.parse(fs.readFileSync(filename, "utf8"));
  } catch (_) {
    return null;
  }
}

function isBackupSnapshotName(value = "") {
  return /^\d{8}_\d{6}$/.test(String(value || ""));
}

function listBackupSnapshots() {
  try {
    return fs.readdirSync(dailyBackupRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && isBackupSnapshotName(entry.name))
      .map((entry) => {
        const metadata = readBackupJson(path.join(dailyBackupRoot, entry.name, "metadata.json"));
        if (!metadata || !fs.existsSync(path.join(dailyBackupRoot, entry.name, "manifest.sha256"))) return null;
        return {
          snapshot: entry.name,
          createdAt: metadata.created_at || null,
          createdAtEpoch: Number(metadata.created_at_epoch || 0),
          databaseBytes: Number(metadata.database?.bytes || 0),
          files: metadata.files || {},
          checksum: metadata.checksums?.verification || "unknown",
          permissionStatus: metadata.security?.permissions || "unknown",
          copyMode: metadata.files?.copy_mode || "unknown",
        };
      })
      .filter(Boolean)
      .sort((left, right) => right.snapshot.localeCompare(left.snapshot))
      .slice(0, 7);
  } catch (_) {
    return [];
  }
}

function backupAvailableBytes() {
  try {
    const stat = fs.statfsSync(backupDataRoot);
    return Number(BigInt(stat.bavail) * BigInt(stat.bsize));
  } catch (_) {
    return null;
  }
}

function backupCronIsConfigured() {
  try {
    const output = execFileSync("crontab", ["-l"], { encoding: "utf8", timeout: 2000, maxBuffer: 200_000 });
    return output.split(/\r?\n/).some((line) => /^0\s+21\s+\*\s+\*\s+\*.*scripts\/backup-daily\.sh(?:\s|$)/.test(line.trim()));
  } catch (_) {
    return false;
  }
}

function getBackupSystemStatus() {
  const success = readBackupJson(path.join(dailyBackupRoot, "status", "last-success.json"));
  const failure = readBackupJson(path.join(dailyBackupRoot, "status", "last-failure.json"));
  const snapshots = listBackupSnapshots();
  let latestName = "";
  try {
    latestName = fs.readFileSync(path.join(dailyBackupRoot, "LATEST"), "utf8").trim();
  } catch (_) {}
  if (!isBackupSnapshotName(latestName)) latestName = snapshots[0]?.snapshot || "";
  const latest = snapshots.find((item) => item.snapshot === latestName) || snapshots[0] || null;
  const successEpoch = Number(success?.timestamp_epoch || latest?.createdAtEpoch || 0);
  const failureEpoch = Number(failure?.timestamp_epoch || 0);
  const ageSeconds = successEpoch ? Math.max(0, Math.floor(Date.now() / 1000) - successEpoch) : null;
  const status = failureEpoch > successEpoch
    ? "failed"
    : !successEpoch
      ? "missing"
      : ageSeconds > backupMaximumAgeSeconds
        ? "stale"
        : "healthy";

  const restore = readBackupJson(restoreStatusPath) || { status: "idle" };
  let localReplicaLatest = "";
  try {
    localReplicaLatest = fs.readFileSync(path.join(localBackupReplicaRoot, "LATEST"), "utf8").trim();
  } catch (_) {}
  return {
    status,
    automatic: {
      enabled: backupCronIsConfigured(),
      schedule: backupSchedule,
      localTime: "21:00",
      timezone: backupTimezone,
      catchUpAfterShutdown: false,
    },
    retention: { keepSuccessful: 7, minimumSuccessful: 5 },
    latest,
    lastSuccess: success,
    lastFailure: failure,
    ageSeconds,
    maximumAgeSeconds: backupMaximumAgeSeconds,
    snapshotCount: snapshots.length,
    snapshots,
    storage: {
      root: backupDataRoot,
      availableBytes: backupAvailableBytes(),
      sameNasAsSource: true,
      permissionStatus: latest?.permissionStatus || "unknown",
      copyMode: latest?.copyMode || "unknown",
      localReplicaRoot: localBackupReplicaRoot,
      localReplicaLatest: isBackupSnapshotName(localReplicaLatest) ? localReplicaLatest : "",
    },
    controlsAvailable: fs.existsSync(backupScriptPath),
    restoreControlsAvailable: fs.existsSync(restoreScriptPath),
    run: backupRunState,
    restore,
  };
}

function startBackupFromUi(actor = {}) {
  // Lớp thứ hai sau authorizeRequest: hàm này spawn tiến trình backup thật, nên
  // tự kiểm vai trò để không phụ thuộc duy nhất vào guard phía route.
  if (!isSystemAdmin(actor) && actor?.role_key !== "department-leadership") {
    const error = new Error("Chỉ Admin hệ thống hoặc Ban lãnh đạo phòng được chạy backup.");
    error.statusCode = 403;
    throw error;
  }
  if (!fs.existsSync(backupScriptPath)) {
    const error = new Error("Máy chủ API không có script backup để chạy trực tiếp.");
    error.statusCode = 503;
    throw error;
  }
  if (backupRunChild && backupRunState.status === "running") {
    const error = new Error("Một yêu cầu backup từ UI đang chạy.");
    error.statusCode = 409;
    throw error;
  }

  const startedAt = new Date().toISOString();
  backupRunState = {
    status: "running",
    startedAt,
    finishedAt: null,
    exitCode: null,
    requestedBy: actor.full_name || actor.username || "",
  };
  const child = spawn("/usr/bin/bash", [backupScriptPath], {
    cwd: applicationRoot,
    detached: true,
    stdio: "ignore",
    env: {
      ...process.env,
      QLDA_DATA_ROOT: backupDataRoot,
      BACKUP_QUIET: "1",
    },
  });
  backupRunChild = child;
  child.once("error", () => {
    backupRunState = { ...backupRunState, status: "failed", finishedAt: new Date().toISOString(), exitCode: -1 };
    backupRunChild = null;
  });
  child.once("exit", (code) => {
    backupRunState = {
      ...backupRunState,
      status: code === 0 ? "success" : code === 75 ? "locked" : "failed",
      finishedAt: new Date().toISOString(),
      exitCode: Number(code ?? -1),
    };
    backupRunChild = null;
  });
  child.unref();
  return backupRunState;
}

async function verifyBackupFromUi(target = "latest") {
  if (!fs.existsSync(backupScriptPath)) {
    const error = new Error("Máy chủ API không có script backup để kiểm tra.");
    error.statusCode = 503;
    throw error;
  }
  if (target !== "latest" && !isBackupSnapshotName(target)) {
    const error = new Error("Tên snapshot không hợp lệ.");
    error.statusCode = 400;
    throw error;
  }
  try {
    const result = await execFileAsync("/usr/bin/bash", [backupScriptPath, "--verify", target], {
      cwd: applicationRoot,
      timeout: 30 * 60 * 1000,
      maxBuffer: 1_000_000,
      env: { ...process.env, QLDA_DATA_ROOT: backupDataRoot },
    });
    return { status: "valid", target, output: String(result.stdout || "").trim() };
  } catch (cause) {
    const error = new Error("Snapshot không vượt qua kiểm tra archive/checksum.");
    error.statusCode = 422;
    throw error;
  }
}

function validateRestoreRequest(payload = {}) {
  const snapshot = String(payload.snapshot || "").trim();
  if (!isBackupSnapshotName(snapshot)) {
    const error = new Error("Tên snapshot khôi phục không hợp lệ.");
    error.statusCode = 400;
    throw error;
  }
  if (!fs.existsSync(path.join(dailyBackupRoot, snapshot, "database.dump"))) {
    const error = new Error("Snapshot khôi phục không tồn tại hoặc không đầy đủ.");
    error.statusCode = 404;
    throw error;
  }
  const expectedConfirmation = `KHOI PHUC ${snapshot}`;
  if (String(payload.confirmation || "").trim() !== expectedConfirmation) {
    const error = new Error(`Nhập chính xác “${expectedConfirmation}” để xác nhận.`);
    error.statusCode = 400;
    throw error;
  }
  return { snapshot, reason: requireReason(payload, "khôi phục dữ liệu production") };
}

function startRestoreFromUi({ actor = {}, snapshot, reason, req }) {
  // Restore ghi đè production: bắt buộc là Admin hệ thống, kiểm lại tại đây
  // ngoài guard route (project-admin trước đây được phép — đã thu hồi).
  if (!isSystemAdmin(actor)) {
    const error = new Error("Chỉ Admin hệ thống được khôi phục dữ liệu production.");
    error.statusCode = 403;
    throw error;
  }
  if (!fs.existsSync(restoreScriptPath)) {
    const error = new Error("Máy chủ API chưa có script restore production.");
    error.statusCode = 503;
    throw error;
  }
  const current = readBackupJson(restoreStatusPath);
  if (current?.status === "running" || current?.status === "rolling_back") {
    const error = new Error("Một tiến trình khôi phục khác đang chạy.");
    error.statusCode = 409;
    throw error;
  }
  if (backupRunChild && backupRunState.status === "running") {
    const error = new Error("Đang chạy backup; vui lòng chờ hoàn tất trước khi restore.");
    error.statusCode = 409;
    throw error;
  }

  fs.mkdirSync(restoreJobDir, { recursive: true, mode: 0o700 });
  const jobId = randomUUID();
  const jobPath = path.join(restoreJobDir, `${jobId}.json`);
  const ipAddress = String(req?.headers?.["x-forwarded-for"] || req?.socket?.remoteAddress || "")
    .split(",")[0].trim();
  fs.writeFileSync(jobPath, `${JSON.stringify({
    jobId,
    snapshot,
    reason,
    actorId: actor.id || "",
    actorName: actor.full_name || actor.username || "",
    actorRole: actor.role_key || "",
    ipAddress,
    requestedAt: new Date().toISOString(),
  })}\n`, { mode: 0o600 });
  fs.writeFileSync(restoreStatusPath, `${JSON.stringify({
    status: "running",
    stage: "queued",
    message: "Yêu cầu restore đã được xếp hàng",
    snapshot,
    requestedBy: actor.full_name || actor.username || "",
    updatedAt: new Date().toISOString(),
  })}\n`, { mode: 0o600 });

  const child = spawn("/usr/bin/bash", [restoreScriptPath, jobId], {
    cwd: applicationRoot,
    detached: true,
    stdio: "ignore",
    env: { ...process.env, QLDA_DATA_ROOT: backupDataRoot },
  });
  child.unref();
  return { jobId, snapshot, status: "accepted" };
}

function sendTimedJson(res, status, body, startedAt, meta = {}) {
  const elapsedMs = Date.now() - startedAt;
  res.setHeader("x-response-time-ms", String(elapsedMs));
  if (elapsedMs >= slowRequestMs) {
    console.warn(`[project-service] slow-api ${meta.method || ""} ${meta.path || ""} ${elapsedMs}ms`);
  }
  sendJson(res, status, body);
}

function parsePositiveInt(value, fallback, max = 1000) {
  const parsed = Number.parseInt(String(value || ""), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
}

function monthRange(monthValue = "") {
  const match = String(monthValue || "").match(/^(\d{4})-(\d{2})$/);
  if (!match) return { fromDate: "", toDate: "" };
  const year = Number(match[1]);
  const month = Number(match[2]);
  const fromDate = `${match[1]}-${match[2]}-01`;
  const toDate = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { fromDate, toDate };
}

function dispositionFilename(filename = "export.xlsx") {
  const rawName = String(filename || "export.xlsx");
  const fallback = rawName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "_")
    .replace(/["\\]/g, "_")
    .slice(0, 160) || "export.xlsx";
  return `filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(rawName)}`;
}

function attachmentDisposition(filename = "export.xlsx") {
  return `attachment; ${dispositionFilename(filename)}`;
}

function inlineDisposition(filename = "export.xlsx") {
  return `inline; ${dispositionFilename(filename)}`;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readBuffer(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let length = 0;
    req.on("data", (chunk) => {
      chunks.push(chunk);
      length += chunk.length;
      if (length > 10_000_000) {
        req.destroy();
        reject(new Error("File upload qua lon"));
      }
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendXlsx(res, filename, rows, sheetName) {
  const workbook = XLSX.utils.book_new();
  const sheets = Array.isArray(rows) && rows.length && rows.every((item) => item && typeof item === "object" && Array.isArray(item.rows))
    ? rows
    : [{ name: sheetName, rows }];
  sheets.forEach((sheet, index) => {
    const worksheet = XLSX.utils.aoa_to_sheet(sheet.rows || []);
    XLSX.utils.book_append_sheet(workbook, worksheet, sheet.name || `Sheet${index + 1}`);
  });
  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  try {
    const safeName = filename.replace(/[^\w.\-() ]+/g, "_");
    fs.writeFileSync(path.join(exportDir, `${new Date().toISOString().replace(/[:.]/g, "-")}-${safeName}`), buffer);
  } catch (error) {
    console.warn(`[project-service] cannot archive export: ${error.message}`);
  }
  res.writeHead(200, {
    "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "content-disposition": attachmentDisposition(filename),
    "content-length": buffer.length,
  });
  res.end(buffer);
}

function columnLetter(index) {
  let value = Number(index || 0);
  let letter = "";
  while (value > 0) {
    const mod = (value - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    value = Math.floor((value - mod) / 26);
  }
  return letter || "A";
}

function salarySectionFill(colNumber) {
  if (colNumber >= 1 && colNumber <= 3) return "FFD9EAD3";
  if (colNumber >= 4 && colNumber <= 7) return "FFE2F0D9";
  if (colNumber >= 8 && colNumber <= 12) return "FFDDEBF7";
  if (colNumber >= 13 && colNumber <= 15) return "FFFFF2CC";
  if (colNumber >= 16 && colNumber <= 17) return "FFFCE4D6";
  if (colNumber === 18) return "FFEADCF8";
  return "FFF8FAFC";
}

function applyWorkbookSheetStyle(worksheet, sheetName = "", options = {}) {
  const lastColumn = Math.max(worksheet.columnCount, 1);
  const thinBorder = { style: "thin", color: { argb: "FFCBD5E1" } };
  worksheet.eachRow((row) => {
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { name: "Times New Roman", size: 13, color: { argb: "FF0F172A" } };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      cell.border = { top: thinBorder, left: thinBorder, bottom: thinBorder, right: thinBorder };
    });
  });

  if (options.layout === "table") {
    worksheet.views = [{ state: "frozen", ySplit: 1, xSplit: Number(options.freezeColumns || 0) }];
    if (worksheet.rowCount > 0 && lastColumn > 0) {
      worksheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: worksheet.rowCount, column: lastColumn } };
      const header = worksheet.getRow(1);
      header.height = 34;
      header.eachCell({ includeEmpty: true }, (cell) => {
        cell.font = { name: "Times New Roman", size: 12, bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
        cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      });
      for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber += 1) {
        if (rowNumber % 2 === 0) {
          worksheet.getRow(rowNumber).eachCell({ includeEmpty: true }, (cell) => {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF0FDFA" } };
          });
        }
      }
    }
    return;
  }

  if (sheetName.toLowerCase().includes("tracklist")) {
    worksheet.views = [{ state: "frozen", ySplit: 3, xSplit: 3 }];
    worksheet.mergeCells(`A1:${columnLetter(lastColumn)}1`);
    const titleCell = worksheet.getCell("A1");
    titleCell.font = { name: "Times New Roman", size: 16, bold: true, color: { argb: "FF0F172A" } };
    titleCell.alignment = { vertical: "middle", horizontal: "left" };
    titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
    worksheet.getRow(1).height = 24;

    ["A2:A3", "B2:B3", "C2:C3"].forEach((range) => worksheet.mergeCells(range));
    for (let col = 4; col <= lastColumn; col += 4) {
      const endCol = Math.min(col + 3, lastColumn);
      if (endCol > col) worksheet.mergeCells(2, col, 2, endCol);
      const dayCell = worksheet.getCell(2, col);
      dayCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDFFCF8" } };
      dayCell.font = { name: "Times New Roman", size: 13, bold: true, color: { argb: "FF0F766E" } };
      for (let c = col; c <= endCol; c += 1) {
        worksheet.getCell(2, c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDFFCF8" } };
      }
    }
    [2, 3].forEach((rowNumber) => {
      const row = worksheet.getRow(rowNumber);
      row.height = rowNumber === 2 ? 24 : 34;
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = { name: "Times New Roman", size: 13, bold: true, color: { argb: colNumber >= 4 && rowNumber === 2 ? "FF0F766E" : "FF334155" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: colNumber >= 4 && rowNumber === 2 ? "FFDFFCF8" : "FFF8FAFC" } };
      });
    });
    for (let rowNumber = 4; rowNumber <= worksheet.rowCount; rowNumber += 1) {
      const row = worksheet.getRow(rowNumber);
      if ((rowNumber - 4) % 4 === 0) {
        row.eachCell({ includeEmpty: true }, (cell) => {
          cell.border = {
            top: { style: "medium", color: { argb: "FF99F6E4" } },
            left: thinBorder,
            bottom: thinBorder,
            right: thinBorder,
          };
        });
      }
      [1, 2, 3].forEach((col) => {
        const cell = row.getCell(col);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
        cell.font = { name: "Times New Roman", size: 13, bold: col <= 2, color: { argb: "FF0F172A" } };
      });
      for (let col = 4; col <= lastColumn; col += 4) {
        row.getCell(col).border = { ...row.getCell(col).border, left: { style: "medium", color: { argb: "FFCBD5E1" } } };
      }
    }
    return;
  }

  if (sheetName.toLowerCase().includes("lương") || sheetName.toLowerCase().includes("luong")) {
    worksheet.views = [{ state: "frozen", ySplit: 5 }];
    worksheet.mergeCells(`A1:${columnLetter(lastColumn)}1`);
    worksheet.mergeCells(`A2:${columnLetter(lastColumn)}2`);
    [
      "A3:A5", "B3:B5", "C3:C5",
      "D3:G3", "H3:L3", "M3:O3", "P3:Q3", "R3:R5",
      "D4:D5", "E4:F4", "G4:G5", "H4:H5", "I4:J4", "K4:L4",
      "M4:M5", "N4:N5", "O4:O5", "P4:P5", "Q4:Q5",
      "A6:E6",
    ].forEach((range) => {
      try {
        worksheet.mergeCells(range);
      } catch (_) {}
    });
    [1, 2].forEach((rowNumber) => {
      const row = worksheet.getRow(rowNumber);
      row.height = rowNumber === 1 ? 26 : 22;
      row.getCell(1).font = { name: "Times New Roman", size: rowNumber === 1 ? 16 : 13, bold: true, color: { argb: "FF0F172A" } };
      row.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
      row.getCell(1).alignment = { vertical: "middle", horizontal: "center" };
    });
    [3, 4, 5].forEach((rowNumber) => {
      const row = worksheet.getRow(rowNumber);
      row.height = rowNumber === 3 ? 24 : 34;
      for (let colNumber = 1; colNumber <= lastColumn; colNumber += 1) {
        const cell = row.getCell(colNumber);
        cell.font = { name: "Times New Roman", size: 13, bold: true, color: { argb: "FF0F172A" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: salarySectionFill(colNumber) } };
        cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      }
    });
    const firstDataRow = 7;
    const lastDataRow = worksheet.rowCount;
    if (lastDataRow >= firstDataRow) {
      [6, 7, 9, 10, 11, 12, 15, 17, 18].forEach((colNumber) => {
        const letter = columnLetter(colNumber);
        worksheet.getCell(6, colNumber).value = { formula: `SUM(${letter}${firstDataRow}:${letter}${lastDataRow})` };
      });
      for (let rowNumber = firstDataRow; rowNumber <= lastDataRow; rowNumber += 1) {
        worksheet.getCell(rowNumber, 18).value = { formula: `SUM(F${rowNumber}:G${rowNumber},I${rowNumber}:L${rowNumber},O${rowNumber},Q${rowNumber})` };
      }
    }
    const totalRow = worksheet.getRow(6);
    for (let colNumber = 1; colNumber <= lastColumn; colNumber += 1) {
      const cell = totalRow.getCell(colNumber);
      cell.font = { name: "Times New Roman", size: 13, bold: true, color: { argb: "FFC00000" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFCE4D6" } };
    }
    for (let rowNumber = 6; rowNumber <= worksheet.rowCount; rowNumber += 1) {
      const row = worksheet.getRow(rowNumber);
      row.getCell(2).alignment = { vertical: "middle", horizontal: "left", wrapText: true };
      for (let colNumber = 1; colNumber <= lastColumn; colNumber += 1) {
        const cell = row.getCell(colNumber);
        if (typeof cell.value === "number" || cell.value?.formula) cell.numFmt = "#,##0";
        if (rowNumber >= 7 && colNumber >= 1 && colNumber <= lastColumn) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: salarySectionFill(colNumber) } };
        }
      }
    }
    for (let rowNumber = 1; rowNumber <= worksheet.rowCount; rowNumber += 1) {
      const row = worksheet.getRow(rowNumber);
      for (let colNumber = 1; colNumber <= lastColumn; colNumber += 1) {
        const cell = row.getCell(colNumber);
        cell.border = { top: thinBorder, left: thinBorder, bottom: thinBorder, right: thinBorder };
      }
    }
  }
}

async function buildWorkbookBuffer(sheets = []) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "QLDA TKDA";
  workbook.created = new Date();
  const safeSheets = Array.isArray(sheets) ? sheets : [];
  safeSheets.forEach((sheet, index) => {
    const rows = Array.isArray(sheet?.rows) ? sheet.rows : [];
    const rawName = String(sheet?.name || `Sheet${index + 1}`).trim() || `Sheet${index + 1}`;
    const safeName = rawName.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || `Sheet${index + 1}`;
    const worksheet = workbook.addWorksheet(safeName);
    worksheet.addRows(rows);
    if (Array.isArray(sheet?.cols)) {
      worksheet.columns = sheet.cols.map((col) => ({ width: Number(col?.wch || col?.width || 12) }));
    }
    applyWorkbookSheetStyle(worksheet, safeName, sheet || {});
  });
  if (!workbook.worksheets.length) {
    const worksheet = workbook.addWorksheet("Sheet1");
    worksheet.addRow(["Không có dữ liệu"]);
    applyWorkbookSheetStyle(worksheet, "Sheet1");
  }
  return workbook.xlsx.writeBuffer();
}

async function archiveExportBuffer(filename, buffer) {
  const safeName = filename.replace(/[^\w.\-() ]+/g, "_");
  const archiveName = `${new Date().toISOString().replace(/[:.]/g, "-")}-${safeName}`;
  const filePath = path.join(exportDir, archiveName);
  await fs.promises.writeFile(filePath, buffer);
  return filePath;
}

async function sendWorkbookXlsx(res, filename, sheets = []) {
  const buffer = await buildWorkbookBuffer(sheets);
  try {
    await archiveExportBuffer(filename, buffer);
  } catch (error) {
    console.warn(`[project-service] cannot archive export: ${error.message}`);
  }
  res.writeHead(200, {
    "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "content-disposition": attachmentDisposition(filename),
    "content-length": buffer.length,
  });
  res.end(buffer);
}

function toApiExportJob(row = {}) {
  return {
    id: row.id,
    projectId: row.project_id,
    type: row.export_type,
    status: row.status,
    filename: row.filename,
    error: row.error_message || "",
    createdBy: row.created_by || "",
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    ready: row.status === "completed" && Boolean(row.storage_path),
  };
}

async function createExportJob(projectId, payload = {}, actor = null) {
  const filename = String(payload.filename || `export-${Date.now()}.xlsx`).trim();
  const exportType = String(payload.type || "workbook").trim() || "workbook";
  const result = await pool.query(
    `INSERT INTO export_jobs (id, project_id, export_type, status, filename, payload, created_by)
     VALUES ($1, $2, $3, 'queued', $4, $5, $6)
     RETURNING *`,
    [randomUUID(), projectId, exportType, filename, payload, actor?.id || ""],
  );
  const job = result.rows[0];
  setImmediate(() => processExportJob(job.id).catch((error) => {
    console.warn(`[project-service] export job failed ${job.id}: ${error.message}`);
  }));
  return toApiExportJob(job);
}

async function processExportJob(jobId) {
  const locked = await pool.query(
    `UPDATE export_jobs
        SET status = 'processing', started_at = NOW(), error_message = ''
      WHERE id = $1 AND status = 'queued'
      RETURNING *`,
    [jobId],
  );
  const job = locked.rows[0];
  if (!job) return;
  try {
    const payload = job.payload || {};
    if (job.export_type !== "workbook" || !Array.isArray(payload.sheets)) {
      throw new Error("Export job chỉ hỗ trợ workbook trong phiên bản hiện tại.");
    }
    const buffer = await buildWorkbookBuffer(payload.sheets);
    const filePath = await archiveExportBuffer(job.filename, buffer);
    await pool.query(
      `UPDATE export_jobs
          SET status = 'completed', storage_path = $2, finished_at = NOW()
        WHERE id = $1`,
      [jobId, filePath],
    );
  } catch (error) {
    await pool.query(
      `UPDATE export_jobs
          SET status = 'failed', error_message = $2, finished_at = NOW()
        WHERE id = $1`,
      [jobId, error.message],
    );
  }
}

async function getExportJob(projectId, jobId) {
  const result = await pool.query(
    "SELECT * FROM export_jobs WHERE project_id = $1 AND id = $2",
    [projectId, jobId],
  );
  return result.rows[0] || null;
}

async function sendExportJobDownload(res, projectId, jobId) {
  const job = await getExportJob(projectId, jobId);
  if (!job) {
    sendJson(res, 404, { error: "Không tìm thấy export job" });
    return;
  }
  if (job.status !== "completed" || !job.storage_path) {
    sendJson(res, 409, { error: "File export chưa sẵn sàng" });
    return;
  }
  const stat = await fs.promises.stat(job.storage_path);
  res.writeHead(200, {
    "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "content-disposition": attachmentDisposition(job.filename),
    "content-length": stat.size,
  });
  fs.createReadStream(job.storage_path).pipe(res);
}

function readXlsxRows(buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return [];
  return XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: "" });
}

function excelDate(value) {
  if (!value) return "";
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }
  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed) return `${parsed.y}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
  }
  const text = String(value).trim();
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(text)) {
    const [year, month, day] = text.split("-");
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  const slashDate = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (slashDate) {
    // File nghiệp vụ Việt Nam dùng dd/mm/yyyy. Không dùng cách hiểu mặc định
    // mm/dd vì các ngày như 16/07 sẽ tạo tháng 16 và lỗi khi ghi PostgreSQL.
    const [, day, month, rawYear] = slashDate;
    const year = rawYear.length === 2 ? `20${rawYear}` : rawYear;
    const candidate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const parsed = new Date(`${candidate}T00:00:00Z`);
    return parsed.getUTCFullYear() === Number(year) && parsed.getUTCMonth() + 1 === Number(month) && parsed.getUTCDate() === Number(day) ? candidate : "";
  }
  return text;
}

function parseExcelNumber(value, fallback = 0) {
  if (value === "" || value === null || value === undefined) return fallback;
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  let normalized = String(value).replace(/[\s\u00a0]/g, "").replace(/%/g, "");
  if (!normalized) return fallback;
  const comma = normalized.lastIndexOf(","), dot = normalized.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) {
    const decimal = comma > dot ? "," : ".", thousands = decimal === "," ? /\./g : /,/g;
    normalized = normalized.replace(thousands, "").replace(decimal, ".");
  } else if (comma >= 0) {
    const tail = normalized.length - comma - 1;
    normalized = tail === 3 && comma > 0 && !normalized.startsWith("0,") ? normalized.replace(/,/g, "") : normalized.replace(",", ".");
  } else if (dot >= 0) {
    const tail = normalized.length - dot - 1;
    if (tail === 3 && dot > 0 && !normalized.startsWith("0.")) normalized = normalized.replace(/\./g, "");
  }
  const number = Number(normalized);
  return Number.isFinite(number) ? number : fallback;
}

function parseTaskWeightFromExcel(value) {
  const weight = parseExcelNumber(value, 0);
  // Chuỗi có ký hiệu % đã là điểm phần trăm: "1%" phải là 1, không phải 100.
  // Giá trị số do Excel lưu theo định dạng Percentage vẫn ở dạng 0.01 và cần ×100.
  const percent = typeof value === "string" && value.includes("%") ? weight : weight > 1 ? weight : weight * 100;
  return Number(percent.toFixed(2));
}

function taskWeightToExcel(weight) {
  return Number((Number(weight || 0) / 100).toFixed(9));
}

function normalizeLookup(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/\u0111/g, "d")
    .replace(/\u0110/g, "D")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^@/, "")
    .trim()
    .toLowerCase();
}

function getRowValue(row, names) {
  for (const name of names) {
    if (Object.prototype.hasOwnProperty.call(row, name) && row[name] !== "") return row[name];
  }
  return "";
}

async function getUsersForAssigneeLookup() {
  try {
    const result = await pool.query(
      "SELECT username, employee_code, full_name, email, role_key, status FROM identity_users WHERE status = 'active'",
    );
    return result.rows;
  } catch {
    return [];
  }
}

function userMatchesText(user, lookup) {
  const tokens = [
    user.username,
    String(user.email || "").split("@")[0],
    user.full_name,
    user.employee_code,
  ].map(normalizeLookup).filter(Boolean);
  return tokens.some((token) => token === lookup || lookup.includes(token));
}

function formatTaskAssigneeForExcel(assignee, users = []) {
  const normalizedAssignee = normalizeLookup(assignee);
  const user = users.find((item) => {
    const fullName = normalizeLookup(item.full_name);
    const employeeCode = normalizeLookup(item.employee_code);
    return normalizedAssignee.includes(fullName) || normalizedAssignee.includes(employeeCode);
  });
  return user?.username || "";
}

function resolveProjectTaskAssignee(project, rawAssignee, users = []) {
  const value = String(rawAssignee || "").trim();
  if (!value) return "";
  const allowed = [project?.manager || "", project?.leader || ""].filter(Boolean);
  if (allowed.includes(value)) return value;

  const lookup = normalizeLookup(value);
  for (const assignee of allowed) {
    const normalizedAssignee = normalizeLookup(assignee);
    if (normalizedAssignee === lookup || normalizedAssignee.includes(lookup)) return assignee;

    const user = users.find((item) => {
      const fullName = normalizeLookup(item.full_name);
      const employeeCode = normalizeLookup(item.employee_code);
      return normalizedAssignee.includes(fullName) || normalizedAssignee.includes(employeeCode);
    });
    if (user && userMatchesText(user, lookup)) return assignee;
  }

  return value;
}

function normalizeTaskStatus(value) {
  const status = normalizeLookup(value);
  return ({
    todo: "planned",
    planned: "planned",
    "chua lam": "planned",
    "chua thuc hien": "planned",
    // Nhãn do taskStatusLabel sinh ra khi xuất Excel, để file xuất nhập ngược lại được.
    "da lap ke hoach": "planned",
    ready: "ready",
    "san sang": "ready",
    doing: "in_progress",
    active: "in_progress",
    in_progress: "in_progress",
    "dang lam": "in_progress",
    "dang thuc hien": "in_progress",
    paused: "paused",
    "tam dung": "paused",
    done: "completed",
    completed: "completed",
    "hoan thanh": "completed",
    "hoan thanh san xuat": "completed",
    accepted: "accepted",
    "nghiem thu": "accepted",
    "da nghiem thu": "accepted",
    cancelled: "cancelled",
    canceled: "cancelled",
    "huy": "cancelled",
    "da huy": "cancelled",
  })[status] || "planned";
}

function taskStatusLabel(status) {
  return ({
    todo: "Đã lập kế hoạch",
    doing: "Đang thực hiện",
    done: "Hoàn thành",
    planned: "Đã lập kế hoạch",
    ready: "Sẵn sàng",
    in_progress: "Đang thực hiện",
    completed: "Hoàn thành sản xuất",
    accepted: "Đã nghiệm thu",
    paused: "Tạm dừng",
    cancelled: "Đã hủy",
  })[status] || status || "Đã lập kế hoạch";
}

const TASK_STATUSES = ["planned", "ready", "in_progress", "completed", "accepted", "paused", "cancelled"];
const TASK_DONE_STATUSES = ["completed", "accepted", "done"];
const TASK_ACTIVE_STATUSES = ["in_progress", "doing"];
const MILESTONE_STATUSES = ["upcoming", "at_risk", "due", "completed", "overdue", "todo", "doing", "done", "blocked"];
const PRODUCTION_STATUSES = ["draft", "confirmed"];
const REGISTER_TYPES = ["risk", "assumption", "issue", "decision"];
const CHANGE_STATUSES = ["draft", "submitted", "approved", "rejected"];
const DELIVERABLE_STATUSES = ["preparing", "sent", "partially_accepted", "completed"];
const ACCEPTANCE_STATUSES = ["draft", "sent", "partially_accepted", "completed"];
const DEFAULT_PROJECT_PIPELINE_STAGES = [
  { code: "TIEP_NHAN", name: "Tiếp nhận", sortOrder: 10 },
  { code: "CHUAN_BI", name: "Chuẩn bị", sortOrder: 20 },
  { code: "SCAN", name: "Scan", sortOrder: 30 },
  { code: "OCR", name: "OCR", sortOrder: 40 },
  { code: "NHAP_LIEU", name: "Nhập liệu", sortOrder: 50 },
  { code: "XU_LY_DU_LIEU", name: "Xử lý dữ liệu", sortOrder: 60 },
  { code: "DONG_GOI", name: "Đóng gói", sortOrder: 70 },
  { code: "BAN_GIAO", name: "Bàn giao", sortOrder: 80 },
];

/**
 * Mốc vòng đời dự án — cột "Mốc" của mẫu kế hoạch, và cũng là danh mục mốc của
 * dự án. Một danh sách duy nhất cho cả hai phía: kế hoạch gán mốc cho từng dòng,
 * đầu việc WBS ăn mốc theo dòng kế hoạch gắn nó, bảng tiến độ theo mốc đọc lại
 * chính các mã này. Trước đây WBS có danh mục mốc riêng 9 mã, nhập tay lần hai
 * và luôn lệch với kế hoạch.
 *
 * `required` quyết định kế hoạch có được gửi duyệt hay không. Pilot để tuỳ chọn
 * vì nhiều dự án triển khai thẳng đồng loạt. MILESTONE là chỗ chứa các mốc rời
 * do PM tự đưa vào (ký kết, tạm ứng...).
 */
const PLAN_MILESTONE_STAGES = [
  { code: "SETUP", label: "Setup dự án", required: true, sortOrder: 10 },
  { code: "PILOT", label: "Triển khai pilot", required: false, sortOrder: 20 },
  { code: "ROLLOUT", label: "Triển khai đồng loạt", required: true, sortOrder: 30 },
  { code: "ACCEPTANCE", label: "Nghiệm thu dự án", required: true, sortOrder: 40 },
  { code: "MILESTONE", label: "Milestone", required: false, sortOrder: 50 },
];

const PLAN_MILESTONE_BY_KEY = new Map();
PLAN_MILESTONE_STAGES.forEach((stage) => {
  PLAN_MILESTONE_BY_KEY.set(normalizeLookup(stage.code), stage.code);
  PLAN_MILESTONE_BY_KEY.set(normalizeLookup(stage.label), stage.code);
});
// Vài cách viết tắt hay gặp khi PM gõ tay vào Excel.
[["setup", "SETUP"], ["pilot", "PILOT"], ["thi diem", "PILOT"], ["trien khai thi diem", "PILOT"],
 ["dong loat", "ROLLOUT"], ["trien khai", "ROLLOUT"], ["nghiem thu", "ACCEPTANCE"],
 ["ban giao - nghiem thu", "ACCEPTANCE"], ["moc", "MILESTONE"]].forEach(([key, code]) => {
  if (!PLAN_MILESTONE_BY_KEY.has(key)) PLAN_MILESTONE_BY_KEY.set(key, code);
});

function planMilestoneStage(value) {
  const key = normalizeLookup(value);
  if (!key) return "";
  return PLAN_MILESTONE_BY_KEY.get(key) || "";
}

function planMilestoneLabel(code) {
  return PLAN_MILESTONE_STAGES.find((stage) => stage.code === code)?.label || "";
}

// Trọng số mốc là giá trị DẪN XUẤT = tổng tỉ trọng các đầu việc gắn mốc đó
// (xem `recomputeMilestoneWeightsFromTasks`). Seed 0 để không có con số bịa nào
// tồn tại trước khi WBS được lập.
const DEFAULT_PROJECT_MILESTONES = PLAN_MILESTONE_STAGES.map((stage) => ({
  code: stage.code, name: stage.label, weight: 0, sortOrder: stage.sortOrder,
}));

const DEFAULT_PROJECT_MILESTONE_CODES = new Set(DEFAULT_PROJECT_MILESTONES.map((item) => item.code));
const DEFAULT_PROJECT_CHECKLIST = [
  { code: "PROJECT_CONFIG", title: "Cấu hình dự án", description: "Kiểm tra mã dự án. PM và Leader có thể bổ sung sau khi phân công.", actionTab: "config", severity: "HIGH", sortOrder: 10 },
  { code: "STAFF", title: "Thêm nhân sự", description: "Bổ sung nhân sự đang tham gia dự án.", actionTab: "staff", severity: "HIGH", sortOrder: 20 },
  { code: "TASKS", title: "Lập đầu mục công việc (WBS)", description: "Tạo đủ đầu mục theo mốc và chia tỉ trọng tiến độ đủ 100%.", actionTab: "tasks", severity: "HIGH", sortOrder: 30 },
  { code: "VOLUME", title: "Khai báo sản lượng kế hoạch", description: "Mỗi đầu mục phải có khối lượng và đơn vị tính để tính năng suất, giá thành.", actionTab: "tasks", severity: "HIGH", sortOrder: 35 },
  { code: "PRODUCTION", title: "Ghi nhận sản lượng thực hiện", description: "Có sản lượng đã xác nhận và không còn dòng sản lượng nháp chờ duyệt.", actionTab: "tasks", severity: "MEDIUM", sortOrder: 55 },
  { code: "EQUIPMENT", title: "Cấp thiết bị", description: "Điều chuyển, nhận hoặc khai báo thiết bị thuê/mượn.", actionTab: "equipment", severity: "MEDIUM", sortOrder: 40 },
  { code: "ATTENDANCE_PLAN", title: "Lập kế hoạch chấm công", description: "Đồng bộ nhân sự và chuẩn bị kỳ chấm công.", actionTab: "attendance", severity: "MEDIUM", sortOrder: 50 },
  { code: "ESTIMATE", title: "Nhập dự toán", description: "Nhập ngân sách/dự toán để dashboard kiểm soát vượt chi.", actionTab: "cost", severity: "MEDIUM", sortOrder: 60 },
];

// Kho tài liệu phòng TKDA chia làm 4 phân vùng. `handbook` là Sổ tay dùng chung
// (dữ liệu cũ mặc định rơi vào đây); 3 phân vùng còn lại là Tài liệu công việc.
const HANDBOOK_SCOPES = ["handbook", "department", "survey", "project"];
const HANDBOOK_SCOPE_CATEGORIES = {
  handbook: ["forms", "processes", "rules", "tools"],
  department: ["dept-internal", "dept-hr", "dept-finance", "dept-other"],
  survey: ["survey-report", "survey-field", "survey-other"],
  project: ["project-report", "project-doc", "project-letter", "project-drawing", "project-other"],
};
const HANDBOOK_CATEGORIES = HANDBOOK_SCOPE_CATEGORIES.handbook;
const REQUIRED_HANDBOOK_CATEGORIES = ["forms", "processes", "rules"];
const ATTENDANCE_DAILY_APPROVAL_STATUSES = ["draft", "pm_approved", "rejected"];

async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS projects (
      id UUID PRIMARY KEY,
      name TEXT NOT NULL,
      manager TEXT NOT NULL,
      investor TEXT NOT NULL,
      project_code TEXT DEFAULT '',
      leader TEXT DEFAULT '',
      leader_start_date DATE,
      leader_end_date DATE,
      leader_locked BOOLEAN NOT NULL DEFAULT FALSE,
      daily_rate NUMERIC(12, 2) NOT NULL DEFAULT 200000,
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      note TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      completed BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE projects ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS project_code TEXT DEFAULT '';
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS leader TEXT DEFAULT '';
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS leader_start_date DATE;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS leader_end_date DATE;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS leader_locked BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS daily_rate NUMERIC(12, 2) NOT NULL DEFAULT 200000;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS site_location TEXT DEFAULT '';
    UPDATE projects SET status = 'completed' WHERE completed = TRUE AND status <> 'completed';

    CREATE INDEX IF NOT EXISTS idx_projects_manager ON projects(manager);
    CREATE INDEX IF NOT EXISTS idx_projects_end_date ON projects(end_date);
    CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);

    CREATE TABLE IF NOT EXISTS project_tasks (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      assignee TEXT NOT NULL,
      work_type TEXT NOT NULL,
      work_content TEXT NOT NULL,
      productivity_hours NUMERIC(12, 2) NOT NULL DEFAULT 8,
      work_volume NUMERIC(14, 2) NOT NULL DEFAULT 0,
      volume_unit TEXT DEFAULT '',
      weight NUMERIC(5, 2) NOT NULL DEFAULT 0,
      milestone_code TEXT,
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      status TEXT NOT NULL DEFAULT 'todo',
      note TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE projects ADD COLUMN IF NOT EXISTS startup_staff_confirmed BOOLEAN NOT NULL DEFAULT FALSE;
    CREATE INDEX IF NOT EXISTS idx_project_tasks_project_id ON project_tasks(project_id);
    CREATE INDEX IF NOT EXISTS idx_project_tasks_assignee ON project_tasks(assignee);
    CREATE INDEX IF NOT EXISTS idx_project_tasks_status ON project_tasks(status);
    ALTER TABLE project_tasks ALTER COLUMN productivity_hours TYPE NUMERIC(12, 2);
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS work_volume NUMERIC(14, 2) NOT NULL DEFAULT 0;
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS volume_unit TEXT DEFAULT '';
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS weight NUMERIC(5, 2) NOT NULL DEFAULT 0;
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS milestone_code TEXT;
    -- Mốc của đầu việc giờ là giá trị DẪN XUẤT: lấy từ dòng kế hoạch đang gắn nó
    -- (cột Mốc của kế hoạch). Vì vậy bỏ NOT NULL/DEFAULT — đầu việc chưa có kế
    -- hoạch, hoặc việc ngoài không gắn dòng nào, thì để trống là đúng.
    ALTER TABLE project_tasks ALTER COLUMN milestone_code DROP NOT NULL;
    ALTER TABLE project_tasks ALTER COLUMN milestone_code DROP DEFAULT;
    CREATE INDEX IF NOT EXISTS idx_project_tasks_milestone ON project_tasks(project_id, milestone_code);

    -- Các cột dưới đây trước chỉ nằm trong platforms/migrations/*.sql trong khi
    -- INSERT/UPDATE của service lại tham chiếu tới — DB dựng mới bằng đúng DDL
    -- này sẽ gãy ngay lần tạo đầu việc đầu tiên. Khai báo lại cho khép kín.
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS pipeline_stage_code TEXT;
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS task_kind TEXT NOT NULL DEFAULT 'normal';
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS parent_task_id UUID REFERENCES project_tasks(id) ON DELETE SET NULL;
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS baseline_volume NUMERIC(14, 2);
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS target_productivity NUMERIC(12, 2);
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS dependency_note TEXT DEFAULT '';
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS delivery_output_factor NUMERIC(12, 4);
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS planned_capacity_fte NUMERIC(10, 2);
    -- Chốt hoàn thành thủ công: người quyết định đè lên trạng thái suy ra từ ngày +
    -- sản lượng. Có mốc thời gian ở đây thì derivedTaskStatus không tính lại nữa,
    -- tới khi bấm "Hoàn trả công việc" để gỡ ghim.
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS status_locked_at TIMESTAMPTZ;
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS status_locked_by TEXT;
    -- Ngày của việc dự án ăn theo kế hoạch nên có lúc chưa có; chỉ việc ngoài mới bắt buộc.
    ALTER TABLE project_tasks ALTER COLUMN start_date DROP NOT NULL;
    ALTER TABLE project_tasks ALTER COLUMN end_date DROP NOT NULL;

    CREATE TABLE IF NOT EXISTS project_milestones (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      weight NUMERIC(5, 2) NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'todo',
      start_date DATE,
      end_date DATE,
      completed_at TIMESTAMPTZ,
      note TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (project_id, code)
    );
    CREATE INDEX IF NOT EXISTS idx_project_milestones_project ON project_milestones(project_id, sort_order);

    CREATE TABLE IF NOT EXISTS project_checklist_items (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      severity TEXT NOT NULL DEFAULT 'MEDIUM',
      action_tab TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      completed_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (project_id, code)
    );
    ALTER TABLE project_checklist_items ADD COLUMN IF NOT EXISTS manual_override BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE project_checklist_items ADD COLUMN IF NOT EXISTS override_reason TEXT DEFAULT '';
    ALTER TABLE project_checklist_items ADD COLUMN IF NOT EXISTS override_by TEXT DEFAULT '';
    ALTER TABLE project_checklist_items ADD COLUMN IF NOT EXISTS override_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS idx_project_checklist_project ON project_checklist_items(project_id, status, sort_order);

    CREATE TABLE IF NOT EXISTS project_staff (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      employee_code TEXT NOT NULL,
      full_name TEXT NOT NULL,
      employee_type TEXT DEFAULT '',
      role TEXT DEFAULT 'member',
      base_salary_day NUMERIC(14, 2) NOT NULL DEFAULT 0,
      project_salary_day NUMERIC(14, 2) NOT NULL DEFAULT 0,
      ot_rate_weekday NUMERIC(6, 2) NOT NULL DEFAULT 1.5,
      ot_rate_sunday NUMERIC(6, 2) NOT NULL DEFAULT 2,
      start_date DATE NOT NULL,
      end_date DATE,
      status TEXT NOT NULL DEFAULT 'active',
      note TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (project_id, employee_code)
    );

    CREATE INDEX IF NOT EXISTS idx_project_staff_project_id ON project_staff(project_id);
    CREATE INDEX IF NOT EXISTS idx_project_staff_status ON project_staff(status);
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS email TEXT DEFAULT '';
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS phone TEXT DEFAULT '';
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS department TEXT DEFAULT '';
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS external_employee_code TEXT DEFAULT '';
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS legacy_employee_code TEXT DEFAULT '';
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS external_role TEXT DEFAULT '';
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS api_project_code TEXT DEFAULT '';
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS api_project_name TEXT DEFAULT '';
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS resign_date DATE;
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS site TEXT DEFAULT '';
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS site_address TEXT DEFAULT '';
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS resolved_address TEXT DEFAULT '';
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS checkin_synced_at TIMESTAMPTZ;
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS checkin_raw JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE project_staff ADD COLUMN IF NOT EXISTS hr_profile JSONB NOT NULL DEFAULT '{}'::jsonb;
    CREATE INDEX IF NOT EXISTS idx_project_staff_external_code ON project_staff(project_id, external_employee_code);

    CREATE TABLE IF NOT EXISTS attendance_entries (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      employee_code TEXT NOT NULL,
      full_name TEXT NOT NULL,
      work_date DATE NOT NULL,
      task_slot INTEGER NOT NULL DEFAULT 1,
      work_hours NUMERIC(8, 2) NOT NULL DEFAULT 0,
      attendance_type TEXT NOT NULL DEFAULT 'CC',
      work_task_id UUID REFERENCES project_tasks(id) ON DELETE SET NULL,
      work_name TEXT DEFAULT '',
      quantity NUMERIC(14, 2) NOT NULL DEFAULT 0,
      check_result TEXT DEFAULT '',
      is_valid BOOLEAN NOT NULL DEFAULT TRUE,
      source TEXT NOT NULL DEFAULT 'attendance',
      note TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_attendance_project_date ON attendance_entries(project_id, work_date);
    CREATE INDEX IF NOT EXISTS idx_attendance_employee ON attendance_entries(project_id, employee_code);
    CREATE INDEX IF NOT EXISTS idx_attendance_project_date_employee ON attendance_entries(project_id, work_date, employee_code);
    CREATE INDEX IF NOT EXISTS idx_attendance_project_employee_date ON attendance_entries(project_id, employee_code, work_date);
    ALTER TABLE attendance_entries ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'attendance';
    CREATE INDEX IF NOT EXISTS idx_attendance_project_source_date ON attendance_entries(project_id, source, work_date);
    ALTER TABLE attendance_entries ADD COLUMN IF NOT EXISTS api_hours NUMERIC(8, 2);
    ALTER TABLE attendance_entries ADD COLUMN IF NOT EXISTS leader_hours NUMERIC(8, 2);
    ALTER TABLE attendance_entries ADD COLUMN IF NOT EXISTS approved_hours NUMERIC(8, 2);
    ALTER TABLE attendance_entries ADD COLUMN IF NOT EXISTS api_check_status TEXT DEFAULT '';
    ALTER TABLE attendance_entries ADD COLUMN IF NOT EXISTS approval_reason TEXT DEFAULT '';
    ALTER TABLE attendance_entries ADD COLUMN IF NOT EXISTS attendance_compare JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE attendance_entries ADD COLUMN IF NOT EXISTS pm_approval_status TEXT NOT NULL DEFAULT 'draft';
    ALTER TABLE attendance_entries ADD COLUMN IF NOT EXISTS pm_approved_by TEXT DEFAULT '';
    ALTER TABLE attendance_entries ADD COLUMN IF NOT EXISTS pm_approved_by_name TEXT DEFAULT '';
    ALTER TABLE attendance_entries ADD COLUMN IF NOT EXISTS pm_approved_at TIMESTAMPTZ;
    ALTER TABLE attendance_entries ADD COLUMN IF NOT EXISTS pm_approval_reason TEXT DEFAULT '';
    CREATE INDEX IF NOT EXISTS idx_attendance_project_date_pm_approval
      ON attendance_entries(project_id, work_date, pm_approval_status)
      WHERE COALESCE(source, 'attendance') <> 'progress_update';
    CREATE TABLE IF NOT EXISTS attendance_edit_requests (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      work_date DATE NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      request_reason TEXT NOT NULL,
      requested_by TEXT NOT NULL,
      requested_by_name TEXT DEFAULT '',
      requested_by_role TEXT DEFAULT '',
      reviewed_by TEXT DEFAULT '',
      reviewed_by_name TEXT DEFAULT '',
      reviewed_at TIMESTAMPTZ,
      review_reason TEXT DEFAULT '',
      closed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_attendance_edit_requests_project_date
      ON attendance_edit_requests(project_id, work_date, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_attendance_edit_requests_pending
      ON attendance_edit_requests(status, created_at DESC)
      WHERE status IN ('pending', 'approved');
    CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_edit_requests_active_day
      ON attendance_edit_requests(project_id, work_date)
      WHERE status IN ('pending', 'approved');
    UPDATE attendance_entries
       SET source = 'progress_update'
     WHERE source = 'attendance'
       AND note = 'Nạp tiến độ hiện tại';

    CREATE TABLE IF NOT EXISTS attendance_qr_sessions (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      batch_id TEXT NOT NULL,
      project_code TEXT DEFAULT '',
      work_date DATE NOT NULL,
      leader TEXT DEFAULT '',
      part_total INTEGER NOT NULL DEFAULT 1,
      parts JSONB NOT NULL DEFAULT '{}'::jsonb,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'collecting',
      created_by TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (project_id, batch_id)
    );
    CREATE INDEX IF NOT EXISTS idx_attendance_qr_project_date ON attendance_qr_sessions(project_id, work_date, updated_at DESC);
    CREATE TABLE IF NOT EXISTS salary_periods (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      from_date DATE NOT NULL,
      to_date DATE NOT NULL,
      status TEXT NOT NULL DEFAULT 'calculated',
      source TEXT NOT NULL DEFAULT 'manual',
      review_id UUID,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (project_id, from_date, to_date)
    );
    ALTER TABLE salary_periods ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
    ALTER TABLE salary_periods ADD COLUMN IF NOT EXISTS review_id UUID;

    CREATE TABLE IF NOT EXISTS salary_employee_results (
      id UUID PRIMARY KEY,
      salary_period_id UUID NOT NULL REFERENCES salary_periods(id) ON DELETE CASCADE,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      employee_code TEXT NOT NULL,
      full_name TEXT NOT NULL,
      employee_type TEXT DEFAULT '',
      base_salary_day NUMERIC(14, 2) NOT NULL DEFAULT 0,
      project_salary_day NUMERIC(14, 2) NOT NULL DEFAULT 0,
      normal_hours NUMERIC(10, 2) NOT NULL DEFAULT 0,
      ot_hours NUMERIC(10, 2) NOT NULL DEFAULT 0,
      total_quantity NUMERIC(14, 2) NOT NULL DEFAULT 0,
      base_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      project_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      ot_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      attendance_salary NUMERIC(14, 2) NOT NULL DEFAULT 0,
      total_salary NUMERIC(14, 2) NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (salary_period_id, employee_code)
    );

    CREATE INDEX IF NOT EXISTS idx_salary_results_project ON salary_employee_results(project_id);
    CREATE INDEX IF NOT EXISTS idx_salary_results_period_employee ON salary_employee_results(project_id, salary_period_id, employee_code);

    CREATE TABLE IF NOT EXISTS project_cost_state (
      project_id UUID PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      state JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS project_salary_settings (
      project_id UUID PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      attendance_bonus_day NUMERIC(14, 2) NOT NULL DEFAULT 10000,
      attendance_bonus_min_hours NUMERIC(10, 2) NOT NULL DEFAULT 160,
      updated_by TEXT DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS project_salary_profiles (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL DEFAULT '',
      project_salary_day NUMERIC(14, 2) NOT NULL DEFAULT 0,
      ot_rate_weekday NUMERIC(6, 2) NOT NULL DEFAULT 1.5,
      ot_rate_sunday NUMERIC(6, 2) NOT NULL DEFAULT 2,
      start_date DATE NOT NULL,
      end_date DATE,
      note TEXT DEFAULT '',
      created_by TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (end_date IS NULL OR end_date >= start_date)
    );
    CREATE INDEX IF NOT EXISTS idx_project_salary_profiles_project_dates ON project_salary_profiles(project_id, start_date, end_date);
    ALTER TABLE salary_employee_results ADD COLUMN IF NOT EXISTS salary_profile_names TEXT DEFAULT '';
    ALTER TABLE salary_employee_results ADD COLUMN IF NOT EXISTS salary_profile_breakdown JSONB NOT NULL DEFAULT '[]'::jsonb;

    CREATE TABLE IF NOT EXISTS project_cost_records (
      id TEXT PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      cost_type TEXT NOT NULL,
      month TEXT DEFAULT '',
      title TEXT DEFAULT '',
      description TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      amount NUMERIC(16, 2) NOT NULL DEFAULT 0,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_by TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_project_cost_records_project ON project_cost_records(project_id, cost_type, month);
    CREATE INDEX IF NOT EXISTS idx_project_cost_records_status ON project_cost_records(status);
    CREATE INDEX IF NOT EXISTS idx_project_cost_records_creator ON project_cost_records(project_id, cost_type, created_by);

    CREATE TABLE IF NOT EXISTS project_estimate_rows (
      id TEXT PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      item_code TEXT DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      unit TEXT DEFAULT '',
      quantity NUMERIC(16, 4) NOT NULL DEFAULT 0,
      unit_price NUMERIC(16, 2) NOT NULL DEFAULT 0,
      duration_days NUMERIC(12, 2) NOT NULL DEFAULT 0,
      amount NUMERIC(16, 2) NOT NULL DEFAULT 0,
      note TEXT DEFAULT '',
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_project_estimate_rows_project ON project_estimate_rows(project_id, sort_order);

    CREATE TABLE IF NOT EXISTS file_attachments (
      id UUID PRIMARY KEY,
      project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
      file_kind TEXT NOT NULL DEFAULT 'general',
      original_name TEXT NOT NULL,
      mime_type TEXT DEFAULT 'application/octet-stream',
      file_size BIGINT NOT NULL DEFAULT 0,
      storage_path TEXT NOT NULL,
      public_path TEXT NOT NULL,
      created_by TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE file_attachments ADD COLUMN IF NOT EXISTS sha256 TEXT NOT NULL DEFAULT '';
    ALTER TABLE file_attachments ADD COLUMN IF NOT EXISTS lifecycle_status TEXT NOT NULL DEFAULT 'staged';
    ALTER TABLE file_attachments ADD COLUMN IF NOT EXISTS attached_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS idx_file_attachments_project ON file_attachments(project_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_file_attachments_sha256 ON file_attachments(project_id, sha256) WHERE sha256 <> '';
    CREATE INDEX IF NOT EXISTS idx_file_attachments_lifecycle ON file_attachments(lifecycle_status, created_at);

    CREATE TABLE IF NOT EXISTS payment_evidence (
      payment_record_id TEXT NOT NULL REFERENCES project_cost_records(id) ON DELETE CASCADE,
      attachment_id UUID NOT NULL REFERENCES file_attachments(id) ON DELETE RESTRICT,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      line_index INTEGER NOT NULL DEFAULT 0,
      evidence_index INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (payment_record_id, attachment_id, line_index)
    );
    CREATE INDEX IF NOT EXISTS idx_payment_evidence_attachment ON payment_evidence(attachment_id);
    CREATE INDEX IF NOT EXISTS idx_payment_evidence_project ON payment_evidence(project_id, payment_record_id);
    INSERT INTO payment_evidence (payment_record_id, attachment_id, project_id, line_index, evidence_index)
    SELECT r.id, (evidence.item->>'id')::uuid, r.project_id,
           (line.ordinality - 1)::integer, (evidence.ordinality - 1)::integer
      FROM project_cost_records r
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(r.payload->'lines')='array' THEN r.payload->'lines' ELSE '[]'::jsonb END
      ) WITH ORDINALITY AS line(item, ordinality)
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(line.item->'evidence')='array' THEN line.item->'evidence' ELSE '[]'::jsonb END
      ) WITH ORDINALITY AS evidence(item, ordinality)
      JOIN file_attachments f ON f.id = CASE
        WHEN COALESCE(evidence.item->>'id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        THEN (evidence.item->>'id')::uuid ELSE NULL END
     WHERE r.cost_type='payments'
       AND COALESCE(evidence.item->>'id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    ON CONFLICT (payment_record_id, attachment_id, line_index)
    DO UPDATE SET evidence_index=EXCLUDED.evidence_index;
    UPDATE file_attachments f
       SET lifecycle_status='attached', attached_at=COALESCE(attached_at, NOW())
     WHERE f.lifecycle_status <> 'missing'
       AND EXISTS (SELECT 1 FROM payment_evidence pe WHERE pe.attachment_id=f.id);

    CREATE TABLE IF NOT EXISTS handbook_documents (
      id UUID PRIMARY KEY,
      category TEXT NOT NULL DEFAULT 'forms',
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      url TEXT DEFAULT '',
      attachment_id UUID REFERENCES file_attachments(id) ON DELETE SET NULL,
      version TEXT DEFAULT 'v1',
      effective_date DATE,
      status TEXT NOT NULL DEFAULT 'active',
      milestone_code TEXT DEFAULT '',
      updated_by TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_handbook_documents_category ON handbook_documents(category, status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_handbook_documents_milestone ON handbook_documents(milestone_code, status);
    ALTER TABLE handbook_documents ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'handbook';
    ALTER TABLE handbook_documents ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES projects(id) ON DELETE CASCADE;
    CREATE INDEX IF NOT EXISTS idx_handbook_documents_scope ON handbook_documents(scope, project_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS export_jobs (
      id UUID PRIMARY KEY,
      project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
      export_type TEXT NOT NULL DEFAULT 'workbook',
      status TEXT NOT NULL DEFAULT 'queued',
      filename TEXT NOT NULL,
      storage_path TEXT DEFAULT '',
      error_message TEXT DEFAULT '',
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_by TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      started_at TIMESTAMPTZ,
      finished_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_export_jobs_project ON export_jobs(project_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_export_jobs_status ON export_jobs(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id UUID PRIMARY KEY,
      actor_id TEXT DEFAULT '',
      actor_name TEXT DEFAULT '',
      actor_role TEXT DEFAULT '',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      project_id UUID,
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      ip_address TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_project ON audit_logs(project_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS asset_vendors (
      id UUID PRIMARY KEY,
      name TEXT NOT NULL,
      contact TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS asset_locations (
      id UUID PRIMARY KEY,
      name TEXT NOT NULL,
      location_type TEXT NOT NULL DEFAULT 'WAREHOUSE',
      note TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS assets (
      id UUID PRIMARY KEY,
      device_qr TEXT NOT NULL UNIQUE,
      asset_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      device_type TEXT NOT NULL DEFAULT '',
      serial TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'AVAILABLE',
      current_holder_type TEXT NOT NULL DEFAULT 'WAREHOUSE',
      current_project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
      location TEXT DEFAULT '',
      purchase_date DATE,
      warranty_until DATE,
      vendor_id UUID REFERENCES asset_vendors(id) ON DELETE SET NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      note TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(status);
    CREATE INDEX IF NOT EXISTS idx_assets_project ON assets(current_project_id);
    CREATE INDEX IF NOT EXISTS idx_assets_holder ON assets(current_holder_type);

    CREATE TABLE IF NOT EXISTS project_external_equipment (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      batch_id UUID,
      batch_name TEXT NOT NULL DEFAULT '',
      temporary_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      broken_quantity INTEGER NOT NULL DEFAULT 0,
      equipment_type TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT 'THUE_NGOAI',
      provider_name TEXT DEFAULT '',
      provider_contact TEXT DEFAULT '',
      responsible_user_id TEXT DEFAULT '',
      start_date DATE NOT NULL,
      expected_return_date DATE,
      actual_return_date DATE,
      billing_start_date DATE,
      daily_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
      rental_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
      cost_unit TEXT DEFAULT 'month',
      status TEXT NOT NULL DEFAULT 'IN_USE',
      condition_on_receive TEXT DEFAULT '',
      condition_on_return TEXT DEFAULT '',
      document_url TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_by TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE project_external_equipment ADD COLUMN IF NOT EXISTS batch_id UUID;
    ALTER TABLE project_external_equipment ADD COLUMN IF NOT EXISTS batch_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE project_external_equipment ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE project_external_equipment ADD COLUMN IF NOT EXISTS billing_start_date DATE;
    ALTER TABLE project_external_equipment ADD COLUMN IF NOT EXISTS daily_cost NUMERIC(14, 2) NOT NULL DEFAULT 0;
    ALTER TABLE project_external_equipment ADD COLUMN IF NOT EXISTS broken_quantity INTEGER NOT NULL DEFAULT 0;

    CREATE TABLE IF NOT EXISTS non_working_days (
      day DATE PRIMARY KEY,
      name TEXT NOT NULL,
      source TEXT DEFAULT 'SYSTEM'
    );

    INSERT INTO non_working_days (day, name, source) VALUES
      ('2026-01-01', 'Tết Dương lịch', 'SYSTEM_2026'),
      ('2026-02-16', 'Nghỉ Tết Nguyên đán', 'SYSTEM_2026'),
      ('2026-02-17', 'Tết Nguyên đán', 'SYSTEM_2026'),
      ('2026-02-18', 'Nghỉ Tết Nguyên đán', 'SYSTEM_2026'),
      ('2026-02-19', 'Nghỉ Tết Nguyên đán', 'SYSTEM_2026'),
      ('2026-02-20', 'Nghỉ Tết Nguyên đán', 'SYSTEM_2026'),
      ('2026-04-26', 'Giỗ Tổ Hùng Vương', 'SYSTEM_2026'),
      ('2026-04-27', 'Nghỉ bù Giỗ Tổ Hùng Vương', 'SYSTEM_2026'),
      ('2026-04-30', 'Ngày Giải phóng miền Nam', 'SYSTEM_2026'),
      ('2026-05-01', 'Ngày Quốc tế Lao động', 'SYSTEM_2026'),
      ('2026-09-01', 'Nghỉ Quốc khánh', 'SYSTEM_2026'),
      ('2026-09-02', 'Quốc khánh', 'SYSTEM_2026')
    ON CONFLICT (day) DO NOTHING;

    CREATE INDEX IF NOT EXISTS idx_external_equipment_project ON project_external_equipment(project_id);
    CREATE INDEX IF NOT EXISTS idx_external_equipment_status ON project_external_equipment(status);
    CREATE INDEX IF NOT EXISTS idx_external_equipment_return_date ON project_external_equipment(expected_return_date);

    CREATE TABLE IF NOT EXISTS asset_shipments (
      id UUID PRIMARY KEY,
      shipment_code TEXT NOT NULL UNIQUE,
      project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
      from_holder_type TEXT NOT NULL DEFAULT 'WAREHOUSE',
      from_holder_ref TEXT DEFAULT '',
      to_holder_type TEXT NOT NULL DEFAULT 'PROJECT',
      to_holder_ref TEXT DEFAULT '',
      created_by_user_id TEXT DEFAULT '',
      created_by_email TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      dispatched_at TIMESTAMPTZ,
      received_at TIMESTAMPTZ,
      received_by_user_id TEXT DEFAULT '',
      received_by_role TEXT DEFAULT '',
      assigned_receiver_name TEXT DEFAULT '',
      assigned_receiver_role TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'DRAFT',
      note TEXT DEFAULT ''
    );

    ALTER TABLE asset_shipments ADD COLUMN IF NOT EXISTS assigned_receiver_name TEXT DEFAULT '';
    ALTER TABLE asset_shipments ADD COLUMN IF NOT EXISTS assigned_receiver_role TEXT DEFAULT '';

    CREATE INDEX IF NOT EXISTS idx_asset_shipments_project ON asset_shipments(project_id);
    CREATE INDEX IF NOT EXISTS idx_asset_shipments_status ON asset_shipments(status);

    CREATE TABLE IF NOT EXISTS asset_shipment_items (
      id UUID PRIMARY KEY,
      shipment_id UUID NOT NULL REFERENCES asset_shipments(id) ON DELETE CASCADE,
      asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      scanned_out_at TIMESTAMPTZ,
      scanned_out_by_user_id TEXT DEFAULT '',
      out_condition TEXT DEFAULT 'GOOD',
      received_flag BOOLEAN NOT NULL DEFAULT FALSE,
      scanned_in_at TIMESTAMPTZ,
      scanned_in_by_user_id TEXT DEFAULT '',
      in_condition TEXT DEFAULT '',
      exception_type TEXT DEFAULT '',
      exception_note TEXT DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_asset_shipment_items_shipment ON asset_shipment_items(shipment_id);
    CREATE INDEX IF NOT EXISTS idx_asset_shipment_items_asset ON asset_shipment_items(asset_id);

    CREATE TABLE IF NOT EXISTS asset_status_logs (
      id UUID PRIMARY KEY,
      asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      old_status TEXT DEFAULT '',
      new_status TEXT NOT NULL,
      changed_by_email TEXT DEFAULT '',
      changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      reason TEXT DEFAULT '',
      ref_type TEXT DEFAULT 'MANUAL',
      ref_id TEXT DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_asset_status_logs_asset ON asset_status_logs(asset_id);

    CREATE TABLE IF NOT EXISTS asset_maintenance_tickets (
      id UUID PRIMARY KEY,
      asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      opened_from TEXT DEFAULT 'MANUAL',
      opened_by_user_id TEXT DEFAULT '',
      opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      problem_type TEXT DEFAULT '',
      severity TEXT NOT NULL DEFAULT 'MEDIUM',
      symptom_note TEXT DEFAULT '',
      vendor_id UUID REFERENCES asset_vendors(id) ON DELETE SET NULL,
      warranty_applicable BOOLEAN NOT NULL DEFAULT FALSE,
      status TEXT NOT NULL DEFAULT 'OPEN',
      sent_at TIMESTAMPTZ,
      expected_return_at TIMESTAMPTZ,
      returned_at TIMESTAMPTZ,
      repair_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
      resolution_note TEXT DEFAULT '',
      attachment_url TEXT DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_asset_maintenance_asset ON asset_maintenance_tickets(asset_id);
    CREATE INDEX IF NOT EXISTS idx_asset_maintenance_status ON asset_maintenance_tickets(status);

    CREATE TABLE IF NOT EXISTS project_contracts (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      contract_no TEXT DEFAULT '',
      contract_name TEXT NOT NULL DEFAULT 'Hợp đồng dự án',
      customer_name TEXT DEFAULT '',
      signed_date DATE,
      effective_date DATE,
      end_date DATE,
      contract_value NUMERIC(16, 2) NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'VND',
      status TEXT NOT NULL DEFAULT 'active',
      file_url TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_by TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_project_contracts_project ON project_contracts(project_id, status);

    CREATE TABLE IF NOT EXISTS project_contract_items (
      id UUID PRIMARY KEY,
      contract_id UUID NOT NULL REFERENCES project_contracts(id) ON DELETE CASCADE,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      item_code TEXT DEFAULT '',
      item_name TEXT NOT NULL,
      unit TEXT DEFAULT '',
      contract_quantity NUMERIC(16, 2) NOT NULL DEFAULT 0,
      unit_price NUMERIC(16, 2) NOT NULL DEFAULT 0,
      contract_value NUMERIC(16, 2) NOT NULL DEFAULT 0,
      linked_task_id UUID REFERENCES project_tasks(id) ON DELETE SET NULL,
      linked_wbs_rules JSONB NOT NULL DEFAULT '[]'::jsonb,
      sort_order INTEGER NOT NULL DEFAULT 0,
      note TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE project_contract_items ADD COLUMN IF NOT EXISTS linked_wbs_rules JSONB NOT NULL DEFAULT '[]'::jsonb;
    CREATE INDEX IF NOT EXISTS idx_project_contract_items_project ON project_contract_items(project_id, contract_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_project_contract_items_task ON project_contract_items(project_id, linked_task_id);

    CREATE TABLE IF NOT EXISTS project_contract_appendices (
      id UUID PRIMARY KEY,
      contract_id UUID NOT NULL REFERENCES project_contracts(id) ON DELETE CASCADE,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      appendix_no TEXT DEFAULT '',
      appendix_name TEXT NOT NULL DEFAULT 'Phụ lục hợp đồng',
      signed_date DATE,
      effective_date DATE,
      value_delta NUMERIC(16, 2) NOT NULL DEFAULT 0,
      quantity_delta NUMERIC(16, 2) NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      note TEXT DEFAULT '',
      created_by TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_project_contract_appendices_project ON project_contract_appendices(project_id, contract_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS project_contract_weekly_reviews (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      contract_id UUID NOT NULL REFERENCES project_contracts(id) ON DELETE CASCADE,
      week_start DATE NOT NULL,
      week_end DATE NOT NULL,
      review_status TEXT NOT NULL DEFAULT 'draft',
      reviewed_by TEXT DEFAULT '',
      reviewed_at TIMESTAMPTZ,
      submitted_at TIMESTAMPTZ,
      approved_by TEXT DEFAULT '',
      approved_at TIMESTAMPTZ,
      summary_note TEXT DEFAULT '',
      risk_note TEXT DEFAULT '',
      next_action TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(project_id, contract_id, week_start)
    );
    CREATE INDEX IF NOT EXISTS idx_project_contract_reviews_project ON project_contract_weekly_reviews(project_id, week_start DESC);

    CREATE TABLE IF NOT EXISTS project_contract_weekly_review_items (
      id UUID PRIMARY KEY,
      review_id UUID NOT NULL REFERENCES project_contract_weekly_reviews(id) ON DELETE CASCADE,
      contract_item_id UUID NOT NULL REFERENCES project_contract_items(id) ON DELETE CASCADE,
      linked_task_id UUID REFERENCES project_tasks(id) ON DELETE SET NULL,
      planned_quantity NUMERIC(16, 2) NOT NULL DEFAULT 0,
      confirmed_wbs_quantity NUMERIC(16, 2) NOT NULL DEFAULT 0,
      pm_completed_quantity NUMERIC(16, 2) NOT NULL DEFAULT 0,
      pm_completed_percent NUMERIC(7, 2) NOT NULL DEFAULT 0,
      variance_quantity NUMERIC(16, 2) NOT NULL DEFAULT 0,
      variance_percent NUMERIC(7, 2) NOT NULL DEFAULT 0,
      note TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(review_id, contract_item_id)
    );
    CREATE INDEX IF NOT EXISTS idx_project_contract_review_items_review ON project_contract_weekly_review_items(review_id);

    CREATE TABLE IF NOT EXISTS notifications (
      id UUID PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      scope TEXT NOT NULL DEFAULT 'personal',
      project_id UUID,
      role_key TEXT,
      priority TEXT NOT NULL DEFAULT 'normal',
      link TEXT DEFAULT '',
      source TEXT NOT NULL DEFAULT 'manual',
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      dedupe_key TEXT,
      created_by TEXT DEFAULT '',
      created_by_name TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ
    );
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedupe_key TEXT;
    WITH ranked_notification_dedupe AS (
      SELECT id,
             ROW_NUMBER() OVER (PARTITION BY dedupe_key ORDER BY created_at DESC, id DESC) AS duplicate_rank
        FROM notifications
       WHERE dedupe_key IS NOT NULL
    )
    UPDATE notifications AS notification
       SET dedupe_key = NULL
      FROM ranked_notification_dedupe AS ranked
     WHERE notification.id = ranked.id
       AND ranked.duplicate_rank > 1;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications(dedupe_key) WHERE dedupe_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at DESC);

    CREATE TABLE IF NOT EXISTS notification_recipients (
      id UUID PRIMARY KEY,
      notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
      user_id UUID NOT NULL,
      read_at TIMESTAMPTZ,
      archived_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (notification_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_notif_recipients_user ON notification_recipients(user_id, read_at);
  `);
}

async function initDatabaseWithRetry() {
  for (let attempt = 1; attempt <= databaseRetryLimit; attempt += 1) {
    try {
      await initDatabase();
      await runMigrations();
      await projectMembership.init();
      await ensureAllProjectOperationalDefaults();
      await reconcileAssetShipments();
      return;
    } catch (error) {
      if (attempt === databaseRetryLimit) throw error;
      console.warn(
        `database is not ready, retrying ${attempt}/${databaseRetryLimit}: ${error.message}`,
      );
      await wait(databaseRetryDelayMs);
    }
  }
}

async function runMigrations() {
  const migrationsDir = path.resolve(__dirname, "../../..", "platforms", "migrations");
  if (!fs.existsSync(migrationsDir)) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query("SELECT pg_advisory_lock(76432026)");
  try {
    const files = fs.readdirSync(migrationsDir).filter((file) => file.endsWith(".sql")).sort();
    for (const file of files) {
      const version = file.replace(/\.sql$/, "");
      const applied = await pool.query("SELECT 1 FROM schema_migrations WHERE version = $1", [version]);
      if (applied.rowCount) continue;
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      await pool.query("BEGIN");
      try {
        await pool.query(sql);
        await pool.query("INSERT INTO schema_migrations (version) VALUES ($1)", [version]);
        await pool.query("COMMIT");
      } catch (error) {
        await pool.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    await pool.query("SELECT pg_advisory_unlock(76432026)");
  }
}

const PROJECT_PROGRESS_CTE = `
  WITH attendance_daily AS (
    SELECT
      project_id,
      work_task_id AS task_id,
      work_date,
      COALESCE(SUM(quantity), 0)::numeric AS quantity
    FROM attendance_entries
    WHERE is_valid = TRUE
      AND work_task_id IS NOT NULL
      AND quantity > 0
      AND COALESCE(source, 'attendance') <> 'progress_update'
    GROUP BY project_id, work_task_id, work_date
  ),
  production_daily AS (
    SELECT
      project_id,
      task_id,
      work_date,
      COALESCE(SUM(quantity), 0)::numeric AS quantity,
      BOOL_OR(source = 'daily_progress' OR source_key LIKE 'daily-progress:%') AS has_daily_saved
    FROM task_production_entries
    WHERE status = 'confirmed'
    GROUP BY project_id, task_id, work_date
  ),
  effective_daily AS (
    SELECT
      COALESCE(a.project_id, p.project_id) AS project_id,
      COALESCE(a.task_id, p.task_id) AS task_id,
      COALESCE(a.work_date, p.work_date) AS work_date,
      CASE
        WHEN COALESCE(p.has_daily_saved, FALSE) THEN COALESCE(p.quantity, 0)
        WHEN COALESCE(a.quantity, 0) > 0 THEN a.quantity
        ELSE COALESCE(p.quantity, 0)
      END::numeric AS quantity
    FROM attendance_daily a
    FULL JOIN production_daily p
      ON p.project_id = a.project_id
     AND p.task_id = a.task_id
     AND p.work_date = a.work_date
  ),
  production_totals AS (
    SELECT
      project_id,
      task_id,
      COALESCE(SUM(quantity), 0)::numeric AS done_quantity
    FROM effective_daily
    GROUP BY project_id, task_id
  ),
  accepted_totals AS (
    SELECT
      pai.project_id,
      CASE WHEN rework.parent_task_id IS NOT NULL THEN rework.parent_task_id ELSE pai.task_id END AS task_id,
      COALESCE(SUM(accepted_volume), 0)::numeric AS accepted_quantity
    FROM project_acceptance_items pai
    LEFT JOIN project_tasks rework ON rework.id = pai.task_id AND rework.task_kind = 'rework'
    GROUP BY pai.project_id, CASE WHEN rework.parent_task_id IS NOT NULL THEN rework.parent_task_id ELSE pai.task_id END
  ),
  task_progress AS (
    SELECT
      t.project_id,
      NULLIF(t.milestone_code, '') AS milestone_code,
      CASE WHEN COALESCE(t.task_kind, 'normal') = 'rework' THEN 0 ELSE t.weight END AS weight,
      CASE
        WHEN t.status IN ('accepted', 'completed', 'done') THEN 100::numeric
        WHEN COALESCE(t.baseline_volume, t.work_volume, 0) > 0
          THEN LEAST(COALESCE(p.done_quantity, 0) / NULLIF(COALESCE(t.baseline_volume, t.work_volume, 0), 0) * 100, 100)
        ELSE 0::numeric
      END AS task_progress
    FROM project_tasks t
    LEFT JOIN production_totals p ON p.project_id = t.project_id AND p.task_id = t.id
    LEFT JOIN accepted_totals a ON a.project_id = t.project_id AND a.task_id = t.id
  ),
  task_milestone_progress AS (
    SELECT
      project_id,
      milestone_code,
      ROUND(
        CASE
          WHEN COALESCE(SUM(weight), 0) > 0 THEN SUM(task_progress * weight) / NULLIF(SUM(weight), 0)
          ELSE AVG(task_progress)
        END,
        2
      ) AS progress
    FROM task_progress
    GROUP BY project_id, milestone_code
  ),
  milestone_rollup AS (
    SELECT
      m.project_id,
      ROUND(
        LEAST(
          GREATEST(
            COALESCE(SUM(
              (m.weight / 100) *
              CASE
                WHEN m.status = 'done' THEN 100
                ELSE COALESCE(tmp.progress, 0)
              END
            ), 0),
            0
          ),
          100
        ),
        2
      ) AS progress
    FROM project_milestones m
    LEFT JOIN task_milestone_progress tmp ON tmp.project_id = m.project_id AND tmp.milestone_code = m.code
    WHERE COALESCE(m.milestone_type, 'phase') = 'phase'
    GROUP BY m.project_id
  ),
  legacy_project_progress AS (
    SELECT
      project_id,
      ROUND(
        LEAST(
          GREATEST(
            COALESCE(SUM(task_progress * weight / 100), 0),
            0
          ),
          100
        ),
        2
      ) AS progress
    FROM task_progress
    GROUP BY project_id
  ),
  project_progress AS (
    SELECT
      p.id AS project_id,
      -- Tiến độ dự án tính THẲNG theo tỉ trọng đầu việc, không đi vòng qua
      -- trọng số mốc nữa. Trọng số mốc giờ chính là tổng tỉ trọng các đầu việc
      -- gắn mốc đó, nên hai cách cho cùng kết quả KHI mọi đầu việc đều đã gắn
      -- dòng kế hoạch. Khác nhau ở chỗ đường vòng qua mốc làm rơi mất những đầu
      -- việc chưa gắn kế hoạch (milestone_code NULL) — dự án đang chạy thật mà
      -- báo 0% và hiện "Chưa có WBS/sản lượng". Giữ milestone_rollup làm phương
      -- án dự phòng cho dự án chưa chia tỉ trọng đầu việc.
      CASE
        WHEN p.completed = TRUE OR p.status = 'completed' THEN 100
        ELSE COALESCE(legacy_project_progress.progress, milestone_rollup.progress, 0)
      END AS progress
    FROM projects p
    LEFT JOIN milestone_rollup ON milestone_rollup.project_id = p.id
    LEFT JOIN legacy_project_progress ON legacy_project_progress.project_id = p.id
  )
`;

function clampProgress(value, fallback = 0) {
  const number = Number(value);
  const safe = Number.isFinite(number) ? number : fallback;
  return Number(Math.min(Math.max(safe, 0), 100).toFixed(2));
}

function toApiProject(row) {
  const status = row.completed ? "completed" : row.status || "active";
  const progress = status === "completed" ? 100 : clampProgress(row.progress, 0);
  return {
    id: row.id,
    name: row.name,
    manager: row.manager,
    managerUserId: row.manager_user_id || null,
    investor: row.investor,
    projectCode: row.project_code || "",
    siteLocation: row.site_location || "",
    leader: row.leader || "",
    leaderStartDate: dateText(row.leader_start_date),
    leaderEndDate: dateText(row.leader_end_date),
    leaderLocked: Boolean(row.leader_locked),
    dailyRate: Number(row.daily_rate || 200000),
    deliveryOutputUnit: row.delivery_output_unit || "",
    startDate: dateText(row.start_date),
    endDate: dateText(row.end_date),
    note: row.note || "",
    status,
    completed: status === "completed",
    progress,
    healthLevel: row.health_level || "",
    missingCount: Number(row.missing_count || 0),
    todayActionCount: Number(row.today_action_count || 0),
    milestoneProgress: Number(row.milestone_progress ?? progress ?? 0),
    equipmentCounts: row.equipment_counts || {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateRequiredFields(payload = {}, fields = []) {
  for (const [field, message] of fields) {
    if (!payload[field] || String(payload[field]).trim() === "") return message;
  }
  return "";
}

function validateProject(payload) {
  const requiredError = validateRequiredFields(payload, [
    ["name", "Vui lòng nhập tên dự án."],
    ["investor", "Vui lòng nhập tên chủ đầu tư."],
    ["startDate", "Vui lòng nhập ngày bắt đầu dự án."],
    ["endDate", "Vui lòng nhập ngày kết thúc dự án."],
  ]);
  if (requiredError) return requiredError;

  if (new Date(payload.startDate) > new Date(payload.endDate)) {
    return "Ngày kết thúc phải sau hoặc bằng ngày bắt đầu";
  }

  const dailyRate = payload.dailyRate == null ? null : Number(payload.dailyRate);
  if (dailyRate != null && (!Number.isFinite(dailyRate) || dailyRate < 0)) {
    return "Mức lương ngày công không hợp lệ";
  }

  const leaderStartDate = payload.leaderStartDate || "";
  const leaderEndDate = payload.leaderEndDate || "";
  if (leaderStartDate && leaderEndDate && new Date(leaderStartDate) > new Date(leaderEndDate)) {
    return "Ngày kết thúc tham gia của Leader phải sau hoặc bằng ngày bắt đầu";
  }

  if (
    leaderStartDate &&
    leaderEndDate &&
    (new Date(leaderStartDate) < new Date(payload.startDate) || new Date(leaderEndDate) > new Date(payload.endDate))
  ) {
    return "Thời gian Leader tham gia phải nằm trong thời gian dự án";
  }

  const allowedStatuses = ["planned", "active", "paused", "completed"];
  if (payload.status && !allowedStatuses.includes(payload.status)) {
    return "Trạng thái dự án không hợp lệ";
  }

  return "";
}

function toApiTask(row) {
  const baselineVolume = Number(row.baseline_volume ?? row.work_volume ?? 0);
  const confirmedProducedQuantity = Number(row.confirmed_produced_quantity || 0);
  const acceptedVolume = Number(row.accepted_volume || 0);
  const progress = baselineVolume > 0 ? clampProgress((confirmedProducedQuantity / baselineVolume) * 100, 0) : (TASK_DONE_STATUSES.includes(row.status) ? 100 : 0);
  return {
    id: row.id,
    projectId: row.project_id,
    assignee: row.assignee,
    workType: row.work_type,
    workContent: row.work_content,
    productivityHours: Number(row.productivity_hours),
    workVolume: Number(row.work_volume || 0),
    volumeUnit: row.volume_unit || "",
    weight: Number(row.weight || 0),
    // Mốc là giá trị dẫn xuất từ kế hoạch — chưa có kế hoạch thì rỗng, không bịa
    // mặc định TRIEN_KHAI như trước.
    milestoneCode: row.milestone_code || "",
    milestoneLabel: planMilestoneLabel(row.milestone_code || ""),
    pipelineStageCode: row.pipeline_stage_code || "",
    deliveryOutputFactor: Number(row.delivery_output_factor || 0),
    taskKind: row.task_kind || "normal",
    parentTaskId: row.parent_task_id || "",
    baselineVolume,
    targetProductivity: Number(row.target_productivity || row.productivity_hours || 0),
    // Nhân sự tối thiểu: tự tính, không nhập tay. `plannedCapacityFte` giữ lại
    // đúng tên cũ để project-review-snapshot.js dùng làm tốc độ dự báo mà không
    // phải sửa gì — nay nó lấy số tính được thay vì số PM gõ đại.
    requiredHeadcount: requiredHeadcount(row),
    plannedCapacityFte: requiredHeadcount(row) || 0,
    dependencyNote: row.dependency_note || "",
    confirmedProducedQuantity,
    acceptedVolume,
    rejectedVolume: Number(row.rejected_volume || 0),
    pendingAcceptanceVolume: Math.max(confirmedProducedQuantity - acceptedVolume, 0),
    progress,
    startDate: dateText(row.start_date),
    endDate: dateText(row.end_date),
    // Việc ngoài thiếu ngày (thường do import từ mẫu 8 cột) — UI phải chỉ mặt
    // để người dùng điền nốt; việc dự án thiếu ngày là bình thường, đang chờ kế hoạch.
    needsDates: (row.task_kind || "normal") === "external" && (!dateText(row.start_date) || !dateText(row.end_date)),
    status: normalizeTaskStatus(row.status),
    // Đầu việc đã dính dữ liệu lương/sản lượng: xóa nó là mất số liệu không lấy lại
    // được (bản ghi sản lượng bị CASCADE xóa sạch) và làm lệch lương của kỳ đang
    // tính (chấm công mất liên kết -> lương chuyển sang tính theo giờ công).
    attendanceRows: Number(row.attendance_rows || 0),
    hasPayrollData: Number(row.attendance_rows || 0) > 0 || confirmedProducedQuantity > 0,
    // Trạng thái đang bị chốt tay (bấm "Hoàn thành") hay đang do công thức quyết định.
    statusLocked: Boolean(row.status_locked_at),
    statusLockedAt: row.status_locked_at || null,
    note: row.note || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Trạng thái đầu việc giờ SUY RA từ ngày kế hoạch + sản lượng thực tế
 * (`derivedTaskStatus`), không còn bấm tay Bắt đầu/Hoàn thành/Mở lại nữa —
 * những nút đó chỉ tạo ra trạng thái nói một đằng, số liệu một nẻo.
 *
 * Chỉ còn hai chuyển trạng thái do người quyết định, vì không suy được từ dữ
 * liệu nào: tạm dừng (và mở lại) và huỷ. Cả ba đều bắt buộc nêu lý do.
 */
const TASK_TRANSITIONS = {
  pause: { from: ["planned", "ready", "in_progress"], to: "paused", reasonRequired: true },
  // Tiếp tục = quay lại dòng chảy bình thường, nên phải GỠ ghim. Không gỡ thì ghim
  // của lần "Hoàn trả" trước đó còn sót qua pause→resume, và đầu việc đứng chết ở
  // 'planned' dù đã tới ngày bắt đầu hoặc đã có sản lượng.
  resume: { from: ["paused"], to: "planned", reasonRequired: true, unlock: true },
  cancel: { from: ["planned", "ready", "in_progress", "paused"], to: "cancelled", reasonRequired: true },
  // Chốt hoàn thành thủ công. Trạng thái suy ra vẫn là mặc định, nhưng có những
  // đầu việc không bao giờ "đủ sản lượng" theo công thức (làm xong sớm, khối lượng
  // thực khác kế hoạch) — người phụ trách phải chốt được. `lock` ghim trạng thái
  // để refreshProjectTaskStatuses không tính đè ở lần đọc danh sách kế tiếp.
  complete: { from: ["planned", "ready", "in_progress"], to: "completed", reasonRequired: false, lock: true },
  // Hoàn trả = "việc này CHƯA xong, có phát sinh phải làm tiếp". Đây cũng là một
  // quyết định của người, nên phải GHIM chứ không phải gỡ ghim: nếu trả về cho công
  // thức quyết định thì đầu việc đã đủ sản lượng sẽ bị tính lại thành completed ngay
  // ở lần đọc danh sách kế tiếp — mất luôn nút "Hoàn thành", bấm Hoàn trả bao nhiêu
  // lần cũng kẹt ở đó. Ghim vào in_progress thì "Hoàn thành" khả dụng trở lại.
  reopen: { from: ["completed"], to: "in_progress", reasonRequired: true, lock: true },
  // Huỷ nhầm thì phải khôi phục được. Trước đây 'cancelled' là ngõ cụt: không còn
  // thao tác trạng thái nào, chỉ còn cách xoá hẳn đầu việc rồi tạo lại từ đầu.
  restore: { from: ["cancelled"], to: "planned", reasonRequired: true, unlock: true },
};

// Chỉ Ban lãnh đạo phòng (Trưởng phòng / Phó phòng) mới được xóa đầu việc đã dính
// dữ liệu lương. PM và Admin dự án KHÔNG được — xóa nhầm là mất sạch bản ghi sản
// lượng và làm lệch lương đã/đang tính, không có đường phục hồi.
const PAYROLL_TASK_DELETE_ROLE = "department-leadership";

function canDeleteTaskWithPayrollData(actor = {}) {
  return actor?.role_key === PAYROLL_TASK_DELETE_ROLE;
}

const PAYROLL_TASK_DELETE_DENIED = "Công việc này đã có chấm công/sản lượng nên không xóa được: xóa sẽ mất sạch số liệu sản lượng và làm lệch lương. Hãy dùng \"Hủy công việc\" để dừng, hoặc nhờ Trưởng phòng/Phó phòng xóa nếu buộc phải xóa.";

function taskActorScope(task = {}, actor = {}, access = {}) {
  const privileged = isCostAdmin(actor);
  const manager = access.manage === true || ["manager", "leader", "privileged"].includes(access.role);
  const assignedSupport = actor?.role_key === "project-support" && actorMatchesText(actor, task.assignee || "");
  return { privileged, manager, assignedSupport, canManage: privileged || manager };
}

function taskAllowedActions(task = {}, actor = {}, access = {}) {
  if (!actor?.id) return [];
  const status = normalizeTaskStatus(task.status);
  const scope = taskActorScope(task, actor, access);
  if (!scope.canManage && !scope.assignedSupport) return [];
  const actions = [];
  if (scope.canManage) actions.push("edit");
  Object.entries(TASK_TRANSITIONS).forEach(([action, transition]) => {
    if (!transition.from.includes(status)) return;
    // Support làm việc thì chốt xong được, nhưng huỷ việc và gỡ chốt hoàn thành
    // là quyết định điều hành — chỉ người quản lý dự án.
    if (scope.assignedSupport && !scope.canManage && ["cancel", "reopen", "restore"].includes(action)) return;
    actions.push(action);
  });
  // Xóa: chặn khi đầu việc đã có chấm công/sản lượng, trừ Ban lãnh đạo phòng.
  const payrollLocked = task.hasPayrollData === true && !canDeleteTaskWithPayrollData(actor);
  if (scope.canManage && !["accepted"].includes(status) && !payrollLocked) actions.push("delete");
  return actions;
}

function withTaskAllowedActions(task = {}, actor = {}, access = {}) {
  return { ...task, allowedActions: taskAllowedActions(task, actor, access) };
}

function toApiStaff(row) {
  return {
    id: row.id,
    projectId: row.project_id,
    employeeCode: row.employee_code,
    externalEmployeeCode: row.external_employee_code || "",
    legacyEmployeeCode: row.legacy_employee_code || "",
    fullName: row.full_name,
    employeeType: row.employee_type || "",
    role: row.role || "member",
    externalRole: row.external_role || "",
    email: row.email || "",
    phone: row.phone || "",
    department: row.department || "",
    apiProjectCode: row.api_project_code || "",
    apiProjectName: row.api_project_name || "",
    resignDate: dateText(row.resign_date),
    isActive: row.is_active !== false,
    site: row.site || "",
    siteAddress: row.site_address || "",
    resolvedAddress: row.resolved_address || "",
    checkinSyncedAt: row.checkin_synced_at || null,
    checkinRaw: row.checkin_raw || {},
    hrProfile: row.hr_profile || {},
    baseSalaryDay: Number(row.base_salary_day || 0),
    projectSalaryDay: Number(row.project_salary_day || 0),
    otRateWeekday: Number(row.ot_rate_weekday || 1.5),
    otRateSunday: Number(row.ot_rate_sunday || 2),
    startDate: dateText(row.start_date),
    endDate: dateText(row.end_date),
    status: row.status || "active",
    note: row.note || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toApiAttendance(row) {
  return {
    id: row.id,
    projectId: row.project_id,
    employeeCode: row.employee_code,
    fullName: row.full_name,
    workDate: dateText(row.work_date),
    taskSlot: Number(row.task_slot || 1),
    workHours: Number(row.work_hours || 0),
    attendanceType: row.attendance_type,
    workTaskId: row.work_task_id || "",
    workName: row.work_name || "",
    quantity: Number(row.quantity || 0),
    checkResult: row.check_result || "",
    isValid: Boolean(row.is_valid),
    source: row.source || "attendance",
    apiHours: row.api_hours === null || row.api_hours === undefined ? null : Number(row.api_hours || 0),
    leaderHours: row.leader_hours === null || row.leader_hours === undefined ? null : Number(row.leader_hours || 0),
    approvedHours: row.approved_hours === null || row.approved_hours === undefined ? null : Number(row.approved_hours || 0),
    apiCheckStatus: row.api_check_status || "",
    approvalReason: row.approval_reason || "",
    attendanceCompare: row.attendance_compare || {},
    pmApprovalStatus: row.pm_approval_status || "draft",
    pmApprovedBy: row.pm_approved_by || "",
    pmApprovedByName: row.pm_approved_by_name || "",
    pmApprovedAt: row.pm_approved_at || null,
    pmApprovalReason: row.pm_approval_reason || "",
    note: row.note || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toApiSalaryPeriod(row, results = [], equipment = { total: 0, details: [] }) {
  const personnelCost = results.reduce((sum, item) => sum + Number(item.totalSalary || 0), 0);
  return {
    id: row.id,
    projectId: row.project_id,
    fromDate: dateText(row.from_date),
    toDate: dateText(row.to_date),
    status: row.status,
    source: row.source || "manual",
    reviewId: row.review_id || "",
    results,
    personnelCost,
    equipmentCost: Number(equipment.total || 0),
    equipmentCostDetails: equipment.details || [],
    totalProjectCost: personnelCost + Number(equipment.total || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toApiSalaryResult(row) {
  return {
    id: row.id,
    salaryPeriodId: row.salary_period_id,
    projectId: row.project_id,
    employeeCode: row.employee_code,
    fullName: row.full_name,
    employeeType: row.employee_type || "",
    baseSalaryDay: Number(row.base_salary_day || 0),
    projectSalaryDay: Number(row.project_salary_day || 0),
    salaryProfileNames: row.salary_profile_names || "",
    salaryProfileBreakdown: Array.isArray(row.salary_profile_breakdown) ? row.salary_profile_breakdown : [],
    normalHours: Number(row.normal_hours || 0),
    otHours: Number(row.ot_hours || 0),
    totalQuantity: Number(row.total_quantity || 0),
    baseAmount: Number(row.base_amount || 0),
    projectAmount: Number(row.project_amount || 0),
    otAmount: Number(row.ot_amount || 0),
    attendanceSalary: Number(row.attendance_salary || 0),
    totalSalary: Number(row.total_salary || 0),
  };
}

const TASK_KINDS = ["normal", "rework", "external"];
const EXTERNAL_TASK_DEFAULT_WORK_TYPE = "Công việc ngoài";

// normal = công việc sản xuất tính tiến độ; rework = làm lại; support = công việc ngoài
// hệ thống (setup, gửi kế hoạch...) chỉ theo dõi tên + mốc thời gian, tỉ trọng luôn 0.
function normalizeTaskKind(payload = {}) {
  const kind = String(payload.taskKind ?? payload.task_kind ?? "normal").trim().toLowerCase();
  return TASK_KINDS.includes(kind) ? kind : "normal";
}

function isExternalTask(payload = {}) {
  return normalizeTaskKind(payload) === "external";
}

// Làm lại không mang tỉ trọng (không sinh thêm giá trị, chỉ sửa lại thứ đã tính).
// Công việc ngoài THÌ CÓ: setup, giao nhận, leader/support cũng ngốn ngày công
// nên phải nằm trong 100% tỉ trọng dự án, không thì phần trăm không bao giờ khớp
// với công sức thật.
function resolveTaskWeight(payload = {}) {
  if (normalizeTaskKind(payload) === "rework") return 0;
  return Number(payload.weight || 0);
}

/**
 * Nhân sự tối thiểu để chạy kịp kế hoạch — số TỰ TÍNH, không nhập tay.
 *
 * = khối lượng kế hoạch ÷ (năng suất định mức × số ngày theo kế hoạch), làm tròn
 * lên. Thiếu bất kỳ đầu vào nào thì trả null: thà không hiện còn hơn hiện số bịa.
 */
function requiredHeadcount(task = {}) {
  const volume = Number(task.baselineVolume ?? task.baseline_volume ?? task.workVolume ?? task.work_volume ?? 0);
  const productivity = Number(task.targetProductivity ?? task.target_productivity ?? task.productivityHours ?? task.productivity_hours ?? 0);
  const startDate = dateText(task.startDate ?? task.start_date);
  const endDate = dateText(task.endDate ?? task.end_date);
  if (!(volume > 0) || !(productivity > 0) || !startDate || !endDate) return null;
  const days = workingDaysMonSat(startDate, endDate);
  if (!(days > 0)) return null;
  return Math.ceil(volume / (productivity * days));
}

/**
 * Số ngày làm việc Thứ 2–Thứ 7 trong [startDate, endDate] — cùng lịch với chấm
 * công và trình lập kế hoạch. Trước đây đếm ngày lịch (cả Chủ nhật) nên "Nhân
 * sự tối thiểu" của WBS ra thấp hơn số trạm của kế hoạch (BRD T16).
 */
function workingDaysMonSat(startDate, endDate) {
  const start = Math.round(Date.parse(`${startDate}T00:00:00Z`) / 86400000);
  const end = Math.round(Date.parse(`${endDate}T00:00:00Z`) / 86400000);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  let days = 0;
  for (let d = start; d <= end; d += 1) if (new Date(d * 86400000).getUTCDay() !== 0) days += 1;
  return days;
}

/**
 * @param {object} options
 * @param {boolean} options.requireExternalDates Bắt buộc việc ngoài có ngày.
 *   Bật khi người dùng submit form/API (họ đang nhìn thấy ô ngày), tắt khi
 *   import Excel — mẫu 8 cột không có cột ngày, nên thay vì đánh trượt cả file
 *   thì cứ nạp vào rồi gắn cờ `needsDates` để họ điền nốt trên web.
 */
function validateTask(payload = {}, options = {}) {
  const requireExternalDates = options.requireExternalDates !== false;
  payload.workContent = String(payload.workContent || payload.workType || "").trim();

  if (isExternalTask(payload)) {
    payload.workType = String(payload.workType || "").trim() || EXTERNAL_TASK_DEFAULT_WORK_TYPE;
    payload.assignee = String(payload.assignee || "").trim();
    const externalWeight = Number(payload.weight || 0);
    if (!Number.isFinite(externalWeight) || externalWeight < 0 || externalWeight > 100) {
      return "Tỉ trọng công việc phải từ 0 đến 100";
    }
    // Việc ngoài không gắn dòng kế hoạch nào nên không ăn ngày theo kế hoạch được
    // — ngày phải do người nhập, đây là chỗ duy nhất còn bắt buộc nhập ngày.
    const supportError = validateRequiredFields(payload, [
      ["workContent", "Vui lòng nhập tên công việc ngoài."],
      ...(requireExternalDates ? [
        ["startDate", "Vui lòng nhập ngày bắt đầu công việc."],
        ["endDate", "Vui lòng nhập ngày kết thúc công việc."],
      ] : []),
    ]);
    if (supportError) return supportError;
    if (payload.startDate && payload.endDate && new Date(payload.startDate) > new Date(payload.endDate)) {
      return "Ngày kết thúc công việc phải sau hoặc bằng ngày bắt đầu";
    }
    return "";
  }

  const requiredError = validateRequiredFields(payload, [
    ["workType", "Vui lòng nhập loại công việc."],
    ["workContent", "Vui lòng nhập nội dung công việc."],
  ]);
  if (requiredError) return requiredError;

  // Việc dự án lập TRƯỚC kế hoạch nên lúc tạo chưa có ngày — ngày sẽ tự ăn theo
  // dòng kế hoạch gắn nó khi kế hoạch được duyệt (`applyPlanToWbs`). Chỉ kiểm
  // tra thứ tự khi cả hai ngày đã có.
  if (payload.startDate && payload.endDate && new Date(payload.startDate) > new Date(payload.endDate)) {
    return "Ngày kết thúc công việc phải sau hoặc bằng ngày bắt đầu";
  }

  const productivityHours = Number(payload.productivityHours || 0);
  if (!Number.isFinite(productivityHours) || productivityHours < 0) {
    return "Năng suất chuẩn không hợp lệ";
  }

  const workVolume = Number(payload.workVolume || 0);
  if (!Number.isFinite(workVolume) || workVolume < 0) {
    return "Khối lượng công việc không hợp lệ";
  }

  const weight = Number(payload.weight || 0);
  if (!Number.isFinite(weight) || weight < 0 || weight > 100) {
    return "Tỉ trọng công việc phải từ 0 đến 100";
  }

  const deliveryOutputFactor = Number(payload.deliveryOutputFactor ?? payload.delivery_output_factor ?? 0);
  if (!Number.isFinite(deliveryOutputFactor) || deliveryOutputFactor < 0) {
    return "Hệ số quy đổi sản lượng giao hàng không hợp lệ";
  }

  // Trạng thái và mốc không còn nhận từ payload: trạng thái suy ra từ ngày/sản
  // lượng (`derivedTaskStatus`), mốc ăn theo dòng kế hoạch (`applyPlanToWbs`).
  return "";
}

const projectNavigationSummaryCache = new Map();
const PROJECT_NAVIGATION_SUMMARY_TTL_MS = 30_000;

function invalidateProjectNavigationSummary(projectId) {
  if (projectId) projectNavigationSummaryCache.delete(String(projectId));
}

function appendEvent(type, projectId) {
  invalidateProjectNavigationSummary(projectId);
  const event = {
    type,
    projectId,
    occurredAt: new Date().toISOString(),
  };
  fs.appendFile(eventLogPath, `${JSON.stringify(event)}\n`, () => {});
}

// ============ NOTIFICATIONS ============
// Chỉ vai trò NGHIỆP VỤ. "system-admin" là vai trò KỸ THUẬT nên tuyệt đối
// không thêm vào đây, cũng không thêm vào các helper cost/asset/operator hay
// bất kỳ nhánh nào cấp toàn bộ dữ liệu dự án (xem isSystemAdmin + guard route).
const PRIVILEGED_ROLES = ["project-admin", "department-leadership"];

const SYSTEM_ADMIN_ROLE = "system-admin";

function getBearerToken(req) {
  const header = req.headers["authorization"] || "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : "";
}

function isInternalWorkerRequest(req) {
  // So khớp thời gian hằng: băm hai phía về cùng độ dài rồi timingSafeEqual.
  const provided = createHash("sha256").update(String(req.headers["x-worker-token"] || "")).digest();
  const expected = createHash("sha256").update(internalWorkerToken).digest();
  return timingSafeEqual(provided, expected);
}

// Xác thực token qua bảng session dùng chung (identity-service ghi vào cùng DB).
async function getSessionUser(token) {
  if (!token) return null;
  const result = await pool.query(
    `SELECT u.id, u.username, u.employee_code, u.full_name, u.email, u.role_key, u.department, u.status,
            u.must_change_password, u.account_setup_required, u.recovery_verified_email, u.profile_completed_at, u.phone
       FROM identity_sessions s
       JOIN identity_users u ON u.id = s.user_id
      WHERE s.token = $1 AND s.expires_at > NOW() AND u.status = 'active'`,
    [token],
  );
  return result.rows[0] || null;
}

function isCostAdmin(actor) {
  return ["project-admin", "department-leadership"].includes(actor?.role_key);
}

// Admin hệ thống: vai trò kỹ thuật, CHỈ dùng API vận hành (nhật ký, backup/
// restore). Đây là contract interface duy nhất cho phần kỹ thuật — mọi helper
// nghiệp vụ (cost/asset/operator) giữ nguyên project-admin | BLĐ, không suy ra
// từ isSystemAdmin.
function isSystemAdmin(actor) {
  return actor?.role_key === SYSTEM_ADMIN_ROLE;
}

function isAssetAdmin(actor) {
  return actor?.role_key === "project-admin";
}

function isProjectOperator(actor) {
  return ["project-admin", "department-leadership", "project-manager", "project-leader", "project-support"].includes(actor?.role_key);
}

function canUpdateSalarySettings(actor) {
  return ["project-admin", "department-leadership", "project-manager"].includes(actor?.role_key);
}

function canViewProjectSalary(actor, access = {}) {
  return isCostAdmin(actor) || access.role === "manager";
}

function redactStaffSalary(staff = {}) {
  return {
    ...staff,
    baseSalaryDay: 0,
    projectSalaryDay: 0,
    otRateWeekday: 0,
    otRateSunday: 0,
  };
}

// Công tác phí/thanh toán là hồ sơ cá nhân: ngoài PM của dự án và Admin/BLĐ,
// người xem dự án chỉ nhận hồ sơ do chính mình lập (UAT 14/10: Leader nhận được
// toàn bộ hồ sơ, số tiền và mã chứng từ của người khác qua cost-store).
function actorOwnsCostItem(item = {}, actor = {}) {
  const actorValues = actorLookupValues(actor);
  return [item.createdByCode, item.createdByUsername]
    .some((value) => value && actorValues.includes(String(value).trim().toLowerCase()));
}

function redactCostStateToOwnRequests(store = {}, actor = {}) {
  const state = store.state && typeof store.state === "object" ? { ...store.state } : {};
  for (const group of ["leader", "payments"]) {
    if (Array.isArray(state[group])) state[group] = state[group].filter((item) => actorOwnsCostItem(item, actor));
  }
  return { ...store, state };
}

function redactCostStateSalary(store = {}) {
  const state = store.state && typeof store.state === "object" ? { ...store.state } : {};
  state.salary = [];
  delete state.salaryConfig;
  return { ...store, state };
}

async function listProjectLeaders(projectId) {
  const result = await pool.query(
    "SELECT id, employee_code, full_name, is_active, note FROM project_leaders WHERE project_id = $1 ORDER BY created_at",
    [projectId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    employeeCode: row.employee_code,
    fullName: row.full_name,
    isActive: row.is_active,
    note: row.note,
  }));
}

async function addProjectLeader(projectId, payload = {}) {
  const employeeCode = String(payload.employeeCode || "").trim();
  const fullName = String(payload.fullName || "").trim();
  if (!employeeCode || !fullName) throw costStatusError("Thiếu mã nhân viên hoặc họ tên Leader.");
  const result = await pool.query(
    `INSERT INTO project_leaders (project_id, employee_code, full_name, note)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (project_id, employee_code)
       DO UPDATE SET full_name = EXCLUDED.full_name, is_active = TRUE, note = EXCLUDED.note, updated_at = NOW()
     RETURNING id, employee_code, full_name, is_active, note`,
    [projectId, employeeCode, fullName, String(payload.note || "")],
  );
  const row = result.rows[0];
  return { id: row.id, employeeCode: row.employee_code, fullName: row.full_name, isActive: row.is_active, note: row.note };
}

async function syncHcnsProjectLeaders(projectId, leaders = []) {
  if (!Array.isArray(leaders)) return [];
  const synced = [];
  for (const candidate of leaders) {
    if (!isCompanyEmployee(candidate)) continue;
    const employeeCode = cleanText(candidate.employeeCode);
    const fullName = cleanText(candidate.fullName);
    const identity = await pool.query(
      `SELECT employee_code, full_name
         FROM identity_users
        WHERE status = 'active'
          AND $1 <> '' AND lower(trim(employee_code)) = lower($1)`,
      [employeeCode],
    );
    if (identity.rowCount !== 1) continue;
    synced.push(await addProjectLeader(projectId, {
      employeeCode: identity.rows[0].employee_code,
      fullName: identity.rows[0].full_name,
      note: "Đồng bộ HCNS (nhân sự công ty)",
    }));
  }
  if (synced.length) {
    const primary = synced[0];
    const displayName = `${primary.fullName}${primary.employeeCode ? ` (${primary.employeeCode})` : ""}`;
    await pool.query(
      `UPDATE projects
          SET leader = CASE WHEN trim(coalesce(leader, '')) = '' THEN $2 ELSE leader END,
              leader_start_date = COALESCE(leader_start_date, start_date),
              leader_end_date = COALESCE(leader_end_date, end_date),
              updated_at = NOW()
        WHERE id = $1`,
      [projectId, displayName],
    );
  }
  return synced;
}

async function removeProjectLeader(projectId, leaderId) {
  const result = await pool.query(
    "UPDATE project_leaders SET is_active = FALSE, updated_at = NOW() WHERE project_id = $1 AND id = $2 RETURNING id",
    [projectId, leaderId],
  );
  return Boolean(result.rowCount);
}

// Memo quyền dự án TRONG PHẠM VI MỘT REQUEST.
//
// authorizeRequest kiểm quyền ở đầu request, rồi handler lại gọi
// getProjectAccess cho đúng dự án đó (mở dự án, /intelligence, /startup, staff…)
// → 2 lần × 5 truy vấn cho mỗi request của user thường. Khoá là chính đối tượng
// actor do getSessionUser tạo ra (mỗi request một object mới), nên entry sống
// đúng vòng đời request và bị GC cùng actor: KHÔNG có TTL liên request, thu hồi
// quyền vẫn có hiệu lực ngay ở request kế tiếp.
//
// Chỉ bật cho GET (xem enableProjectAccessMemo): request ghi có thể thay đổi
// thành viên/quyền (thêm–xóa staff, leader, PM) nên không được dùng lại kết quả
// đã tính trước thao tác ghi.
const requestProjectAccessMemo = new WeakMap();

function enableProjectAccessMemo(actor) {
  if (!actor || typeof actor !== "object") return;
  if (!requestProjectAccessMemo.has(actor)) requestProjectAccessMemo.set(actor, new Map());
}

async function getProjectAccess(projectId, actor = {}) {
  const memo = actor && typeof actor === "object" ? requestProjectAccessMemo.get(actor) : null;
  if (!memo) return computeProjectAccess(projectId, actor);
  const key = String(projectId);
  if (memo.has(key)) return memo.get(key);
  const pending = computeProjectAccess(projectId, actor);
  memo.set(key, pending);
  try {
    return await pending;
  } catch (error) {
    // Không giữ lại lần tính lỗi, để lần gọi sau trong cùng request thử lại.
    memo.delete(key);
    throw error;
  }
}

async function computeProjectAccess(projectId, actor = {}) {
  if (!isUuid(projectId)) return { exists: false, view: false, manage: false, attendance: false, cost: false, role: "" };
  // Admin hệ thống không có quyền nghiệp vụ dự án — kể cả khi trùng tên PM/
  // Leader hoặc có dòng project_staff. Chặn TRƯỚC mọi nhánh suy quyền để một
  // dòng dữ liệu thành viên không thể biến vai trò kỹ thuật thành người xem.
  if (isSystemAdmin(actor)) {
    const exists = await pool.query("SELECT 1 FROM projects WHERE id = $1", [projectId]);
    return { exists: Boolean(exists.rowCount), view: false, manage: false, attendance: false, cost: false, role: "" };
  }
  if (isCostAdmin(actor)) {
    const exists = await pool.query("SELECT 1 FROM projects WHERE id = $1", [projectId]);
    return { exists: Boolean(exists.rowCount), view: Boolean(exists.rowCount), manage: Boolean(exists.rowCount), attendance: Boolean(exists.rowCount), cost: Boolean(exists.rowCount), role: "privileged" };
  }
  const project = await pool.query("SELECT id, manager, manager_user_id, leader FROM projects WHERE id = $1", [projectId]);
  if (!project.rowCount) return { exists: false, view: false, manage: false, attendance: false, cost: false, role: "" };
  const row = project.rows[0];
  const isManager = isAssignedManager(row, actor, actorMatchesText(actor, row.manager));
  const hcnsMember = await projectMembership.hasHcnsAccess(projectId, actor);
  // Một dự án có thể có nhiều Leader (project_leaders), không chỉ 1 chuỗi text
  // projects.leader — người nào có trong danh sách đều được coi là Leader hợp lệ.
  const leaderRoster = await pool.query(
    "SELECT 1 FROM project_leaders WHERE project_id = $1 AND is_active = TRUE AND lower(trim(employee_code)) = ANY($2::text[]) LIMIT 1",
    [projectId, actorLookupValues(actor)],
  );
  const isLeader = actor.role_key === "project-leader"
    ? (actorMatchesText(actor, row.leader) || Boolean(leaderRoster.rowCount) || hcnsMember)
    : Boolean(leaderRoster.rowCount) || hcnsMember;
  const staff = await pool.query(
    `SELECT 1 FROM project_staff
      WHERE project_id = $1
        AND status = 'active'
        AND lower(trim(employee_code)) = $2 AND $2 <> ''
        AND COALESCE(hr_profile->'projectMembership'->>'status','') <> 'excluded'
      LIMIT 1`,
    [projectId, String(actor.employee_code || '').trim().toLowerCase()],
  );
  // DISTINCT, không phải mọi dòng. Hàm này chạy trước gần như mọi request có
  // phạm vi dự án (27 chỗ gọi), nên kéo cả bảng đầu việc về là chi phí tăng
  // tuyến tính theo quy mô WBS ở MỌI màn hình, không riêng màn hình công việc.
  // Một dự án nghìn đầu việc thường chỉ có vài chục người phụ trách khác nhau.
  //
  // Phép khớp vẫn nằm ở JS: actorMatchesText khớp theo ranh giới từ sau khi bỏ
  // dấu, nên nhận cả "Nguyễn Đức Long (NV037)", "NV037" trần lẫn ô liệt kê nhiều
  // người. Đẩy xuống SQL bằng ILIKE ANY thì hẹp hơn hẳn và sẽ âm thầm cắt quyền
  // — xem test/project-access-assignee-match.test.js.
  const task = await pool.query(
    `SELECT DISTINCT assignee FROM project_tasks
      WHERE project_id = $1 AND assignee IS NOT NULL AND btrim(assignee) <> ''`,
    [projectId],
  );
  const isTaskAssignee = task.rows.some((item) => actorMatchesText(actor, item.assignee));
  const inProject = isManager || isLeader || hcnsMember || Boolean(staff.rowCount) || isTaskAssignee;
  return {
    exists: true,
    view: inProject,
    manage: isManager || isLeader,
    attendance: inProject,
    cost: isManager || inProject,
    role: isManager ? "manager" : isLeader ? "leader" : inProject ? "member" : "",
  };
}

async function assertNotificationComposePermission(actor = {}, payload = {}) {
  const scope = String(payload.scope || "personal");
  if (PRIVILEGED_ROLES.includes(actor.role_key)) return "";

  if (scope !== "project") {
    return "Bạn không có quyền gửi thông báo phạm vi này.";
  }
  if (!payload.projectId || !isUuid(payload.projectId)) {
    return "PM chỉ được gửi thông báo trong phạm vi dự án phụ trách.";
  }
  const access = await getProjectAccess(payload.projectId, actor);
  if (!access.exists) return "Không tìm thấy dự án.";
  return access.role === "manager"
    ? ""
    : "Bạn chỉ được gửi thông báo cho dự án mình phụ trách.";
}

function importPermissionError(type = "", actor = {}, access = {}) {
  if (isCostAdmin(actor)) return "";
  if (type === "staff") {
    return access.role === "manager" ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được import nhân sự dự án.";
  }
  if (type === "tasks") {
    return access.manage ? "" : "Chỉ Admin/BLĐ, PM hoặc Leader dự án được import công việc.";
  }
  if (type === "attendance") {
    return access.attendance ? "" : "Bạn không có quyền import chấm công dự án này.";
  }
  if (type === "estimate") {
    return access.role === "manager" ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được import dự toán.";
  }
  return "Loại import không được hỗ trợ.";
}

function costWritePermissionError(scope = "", actor = {}, access = {}) {
  if (isCostAdmin(actor)) return "";
  if (access.role !== "manager") {
    if (scope === "salary-settings") return "Chỉ Admin/BLĐ hoặc PM phụ trách được chỉnh cấu hình lương dự án.";
    if (scope === "payroll") return "Chỉ Admin/BLĐ hoặc PM phụ trách được tính và chốt kỳ lương dự án.";
    return "Chỉ Admin/BLĐ hoặc PM phụ trách được cập nhật chi phí/dự toán dự án.";
  }
  return "";
}

async function externalEquipmentWritePermissionError(actor = {}, projectId = "", action = "cập nhật thiết bị thuê/mượn") {
  if (isCostAdmin(actor)) return "";
  if (!projectId || !isUuid(projectId)) return "Không tìm thấy dự án của thiết bị thuê/mượn.";
  const access = await getProjectAccess(projectId, actor);
  if (!access.exists) return "Không tìm thấy dự án.";
  return access.role === "manager"
    ? ""
    : `Chỉ Admin/BLĐ hoặc PM phụ trách được ${action}.`;
}

// Quyền ghi tài liệu phòng TKDA phụ thuộc phân vùng, mà phân vùng nằm trong body
// chứ không nằm trên đường dẫn — nên kiểm tra tại handler thay vì authorizeRequest.
async function handbookWritePermissionError(actor = {}, doc = {}) {
  const scope = String(doc.scope || "handbook");
  if (scope === "handbook" || scope === "department") {
    return isCostAdmin(actor) ? "" : "Chỉ Admin dự án hoặc Ban lãnh đạo phòng được cập nhật mục này.";
  }
  if (isCostAdmin(actor)) return "";
  if (scope === "survey" && !doc.projectId) {
    return ["project-manager", "project-leader"].includes(actor?.role_key)
      ? ""
      : "Chỉ Admin/BLĐ, PM hoặc Leader được cập nhật Báo cáo khảo sát.";
  }
  const access = await getProjectAccess(doc.projectId, actor);
  if (!access.exists) return "Không tìm thấy dự án của tài liệu.";
  return access.manage
    ? ""
    : "Chỉ Admin/BLĐ, PM hoặc Leader của dự án được cập nhật tài liệu dự án.";
}

async function getExternalEquipmentProjectId(externalId = "") {
  const result = await pool.query("SELECT project_id FROM project_external_equipment WHERE id = $1", [externalId]);
  return result.rows[0]?.project_id || "";
}

function projectIdFromRoute(parts = []) {
  if (parts[0] === "projects" && isUuid(parts[1])) return parts[1];
  if (parts[0] === "assets" && parts[1] === "projects" && isUuid(parts[2])) return parts[2];
  return "";
}

// Phạm vi route của Admin hệ thống: chỉ vận hành kỹ thuật — nhật ký hệ thống và
// backup/restore. Các API settings/roles metadata KHÔNG tồn tại trong
// project-service (chúng thuộc identity-service), nên không mở thêm bề mặt nào;
// /health là route công khai đặt trước xác thực.
function isSystemAdminTechRoute(parts = []) {
  if (parts[0] === "audit-logs") return true;
  if (parts[0] === "projects" && (parts[1] === "audit-logs" || (parts[1] === "system" && parts[2] === "backup"))) return true;
  return false;
}

function systemAdminRouteError(actor, parts = []) {
  if (!isSystemAdmin(actor)) return "";
  if (isSystemAdminTechRoute(parts)) return "";
  return "Tài khoản Admin hệ thống chỉ dùng được chức năng kỹ thuật (nhật ký, backup/restore); không có quyền dữ liệu dự án.";
}

async function authorizeRequest(actor, method, parts) {
  if (parts[0] === "notifications") return "";

  // Admin hệ thống: deny guard đặt SỚM, trước mọi nhánh getProjectAccess /
  // fallback GET của route dự án, để không có đường vòng nào (kể cả khi tài
  // khoản trùng tên PM/Leader) mở dữ liệu nghiệp vụ.
  const systemAdminError = systemAdminRouteError(actor, parts);
  if (systemAdminError) return systemAdminError;

  // Nhật ký hệ thống: Admin hệ thống (vận hành) + Admin dự án | Ban lãnh đạo
  // phòng (nghiệp vụ), áp dụng như nhau cho cả /audit-logs và /projects/audit-logs.
  if (parts[0] === "audit-logs" || (parts[0] === "projects" && parts[1] === "audit-logs")) {
    return (isCostAdmin(actor) || isSystemAdmin(actor)) ? "" : "Chỉ Admin hệ thống, Admin dự án hoặc Ban lãnh đạo phòng được xem nhật ký.";
  }
  if (parts[0] === "projects" && parts[1] === "system" && parts[2] === "backup") {
    if (parts[3] === "restore") {
      return isSystemAdmin(actor) ? "" : "Chỉ Admin hệ thống được khôi phục dữ liệu production.";
    }
    // Admin hệ thống quản trị backup; BLĐ giữ quyền sao lưu/kiểm tra cũ, không có restore.
    if (method !== "GET") {
      return (isSystemAdmin(actor) || actor?.role_key === "department-leadership") ? "" : "Chỉ Admin hệ thống hoặc Ban lãnh đạo phòng được chạy hoặc kiểm tra backup.";
    }
    // Tách Admin dự án khỏi chức năng kỹ thuật; BLĐ giữ quyền đọc trạng thái cũ.
    return (isSystemAdmin(actor) || actor?.role_key === "department-leadership") ? "" : "Chỉ Admin hệ thống hoặc Ban lãnh đạo phòng được xem trạng thái backup.";
  }
  if (parts[0] === "projects" && ["work-items", "work-item-templates"].includes(parts[1] || "")) {
    return ["project-admin", "department-leadership", "project-manager", "project-leader", "project-support"].includes(actor?.role_key)
      ? ""
      : "Bạn không có quyền sử dụng Hộp việc.";
  }
  if (parts[0] === "projects" && parts[1] === "plan-builder") {
    // Lập kế hoạch khi chưa có dự án (chào giá). Ghi vào dự án thì đi route
    // construction-plans/builder-apply, ở đó xét quyền PM theo từng dự án.
    // Sửa bảng định mức / danh sách loại trừ: chỉ Phó bộ phận (department-leadership) và Admin.
    if (parts[2] === "settings" && method !== "GET") {
      return isCostAdmin(actor) ? "" : "Chỉ Phó bộ phận hoặc Admin được sửa bảng định mức.";
    }
    return ["project-admin", "department-leadership", "project-manager", "project-leader"].includes(actor?.role_key)
      ? ""
      : "Chỉ Admin/BLĐ, PM hoặc Leader được dùng trình lập kế hoạch.";
  }
  if (parts[0] === "projects" && parts[1] === "files") {
    return isProjectOperator(actor) ? "" : "Bạn không có quyền upload/xem file.";
  }
  if (parts[0] === "projects" && parts[1] === "handbook") {
    if (method === "GET") return "";
    // Cổng thô: chặn người ngoài hệ thống dự án. Quyền chi tiết theo phân vùng do
    // handbookWritePermissionError xử lý trong handler (cần đọc body mới biết scope).
    return isProjectOperator(actor) ? "" : "Bạn không có quyền cập nhật tài liệu phòng.";
  }
  if (parts[0] === "projects" && ["operations", "workbook"].includes(parts[1] || "")) {
    if (method === "GET") return "";
    return isCostAdmin(actor) ? "" : "Chỉ Admin dự án hoặc Ban lãnh đạo phòng được thao tác mục này.";
  }
  if (parts[0] === "projects" && parts[1] === "integrations" && parts[2] === "hcns") {
    if (method !== "GET") return "Tích hợp HCNS trong QLDA chỉ hỗ trợ đọc dữ liệu.";
    return ["project-admin", "department-leadership", "project-manager"].includes(actor?.role_key)
      ? ""
      : "Bạn không có quyền đọc danh sách request dự án HCNS.";
  }
  if (parts[0] === "projects" && !parts[1] && method === "POST") {
    return ["project-admin", "department-leadership", "project-manager"].includes(actor?.role_key)
      ? ""
      : "Bạn không có quyền tạo dự án.";
  }
  if (parts[0] === "assets") {
    if (parts[1] === "projects" && isUuid(parts[2]) && parts[3] === "external-equipment" && method === "POST") {
      return externalEquipmentWritePermissionError(actor, parts[2], "khai báo thiết bị thuê/mượn cho dự án");
    }
    if (parts[1] === "external-equipment" && parts[2] && method !== "GET") {
      if (parts[3] === "convert-to-asset") {
        return isAssetAdmin(actor) ? "" : "Chỉ Admin được chuyển thiết bị thuê/mượn thành tài sản công ty.";
      }
      if (!parts[3] || parts[3] === "return") {
        const projectId = await getExternalEquipmentProjectId(parts[2]);
        return externalEquipmentWritePermissionError(actor, projectId, parts[3] === "return" ? "trả thiết bị thuê/mượn" : "cập nhật thiết bị thuê/mượn");
      }
    }
    if (parts[1] === "projects" && isUuid(parts[2]) && method === "GET") {
      if (isCostAdmin(actor)) return "";
      const access = await getProjectAccess(parts[2], actor);
      if (!access.exists) return "Không tìm thấy dự án.";
      return access.view ? "" : "Bạn không có quyền xem tài sản của dự án này.";
    }
    if (parts[1] === "assets" && isUuid(parts[2]) && method === "GET") {
      if (isAssetAdmin(actor)) return "";
      const asset = await getAssetById(parts[2]);
      if (!asset) return "Không tìm thấy tài sản công ty.";
      if (!asset.currentProjectId) return "Bạn không có quyền xem tài sản ngoài dự án được phân công.";
      const access = await getProjectAccess(asset.currentProjectId, actor);
      return access.view ? "" : "Bạn không có quyền xem tài sản ngoài dự án được phân công.";
    }
    if (parts[1] === "shipments" && parts[2] && method === "GET") {
      if (isAssetAdmin(actor)) return "";
      const shipment = await pool.query("SELECT project_id FROM asset_shipments WHERE id = $1", [parts[2]]);
      if (!shipment.rowCount) return "Không tìm thấy phiếu chuyển.";
      const access = await getProjectAccess(shipment.rows[0].project_id, actor);
      return access.view ? "" : "Bạn không có quyền xem phiếu chuyển ngoài dự án được phân công.";
    }
    if (method === "GET") return isAssetAdmin(actor) ? "" : "Quản lý tài sản chỉ dành cho Admin.";
    if (parts[1] === "assets" && parts[2] && parts[3] === "maintenance" && parts[4] === "resolve") {
      return isAssetAdmin(actor) ? "" : "Chỉ Admin được xác nhận hoàn tất bảo trì tài sản.";
    }
    if (parts[1] === "assets" && parts[2] && parts[3] === "damage") {
      if (isAssetAdmin(actor)) return "";
      const asset = await getAssetById(parts[2]);
      if (!asset) return "Không tìm thấy tài sản công ty.";
      if (!asset.currentProjectId) return "Chỉ Admin được báo hỏng tài sản chưa gắn dự án.";
      const access = await getProjectAccess(asset.currentProjectId, actor);
      return ["manager", "leader"].includes(access.role)
        ? ""
        : "Chỉ Admin, PM hoặc Leader dự án đang giữ tài sản được báo hỏng thiết bị.";
    }
    if (parts[1] === "shipments" && parts[2] && parts[3] === "receive") {
      if (isAssetAdmin(actor)) return "";
      const shipment = await pool.query("SELECT project_id FROM asset_shipments WHERE id = $1", [parts[2]]);
      if (!shipment.rowCount) return "Không tìm thấy phiếu chuyển.";
      const access = await getProjectAccess(shipment.rows[0].project_id, actor);
      return ["manager", "leader"].includes(access.role) ? "" : "Chỉ PM hoặc Leader dự án được xác nhận nhận phiếu thiết bị.";
    }
    return isAssetAdmin(actor) ? "" : "Quản lý tài sản chỉ dành cho Admin.";
  }
  const routeProjectId = projectIdFromRoute(parts);
  if (routeProjectId) {
    const access = await getProjectAccess(routeProjectId, actor);
    if (!access.exists) {
      // Cho GET /projects/:id đi tới handler để trả đúng 404 Not Found cho deep-link.
      if (method === "GET" && parts[0] === "projects" && parts.length === 2) return "";
      return "Không tìm thấy dự án.";
    }
    if (method === "GET" && parts[0] === "projects") {
      const salaryRead = parts[2] === "payroll"
        || parts[2] === "salary-profiles"
        || (parts[2] === "settings" && parts[3] === "salary")
        || (parts[2] === "costs" && parts[3] === "salary")
        || (parts[2] === "exports" && parts[3] === "salary");
      if (salaryRead && !canViewProjectSalary(actor, access)) {
        return "Chỉ Admin/BLĐ hoặc PM phụ trách được xem dữ liệu lương dự án.";
      }
      // Giá trị hợp đồng là dữ liệu thương mại: chỉ PM của chính dự án và Admin/BLĐ.
      if (parts[2] === "contracts" && !(isCostAdmin(actor) || access.role === "manager")) {
        return "Chỉ Admin/BLĐ hoặc PM phụ trách được xem hợp đồng dự án.";
      }
    }
    if (parts[2] === "startup" && method === "PATCH") return canViewProjectSalary(actor,access) ? "" : "Chỉ PM phụ trách hoặc Admin/BLĐ được khởi tạo dự án.";
    if (method === "GET") return access.view ? "" : "Bạn không có quyền xem dự án này.";
    if (parts[0] === "projects" && ["staff-import", "tasks-import", "attendance-import"].includes(parts[2] || "")) {
      const type = parts[2].replace("-import", "") === "tasks" ? "tasks" : parts[2].replace("-import", "");
      return importPermissionError(type, actor, access);
    }
    if (parts[0] === "projects" && ["import-preview", "import-confirm"].includes(parts[2] || "")) {
      return importPermissionError(parts[3] || "", actor, access);
    }
    if (parts[0] === "projects" && parts.length === 2 && method === "DELETE") {
      return isCostAdmin(actor) ? "" : "Chỉ Admin dự án hoặc Ban lãnh đạo phòng được xóa dự án.";
    }
    if (parts[0] === "projects" && parts.length === 3 && parts[2] === "status" && method === "PATCH") {
      return (isCostAdmin(actor) || access.role === "manager") ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được đổi trạng thái dự án.";
    }
    if (parts[0] === "projects" && parts.length === 2 && method === "PUT") {
      return (isCostAdmin(actor) || access.role === "manager") ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được sửa dự án.";
    }
    if (parts[0] === "projects" && parts[2] === "staff") {
      if (method === "POST" && access.role === "leader") return "";
      return (isCostAdmin(actor) || access.role === "manager") ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được sửa nhân sự; Leader chỉ được thêm mới nhân sự chưa có trên API.";
    }
    if (parts[0] === "projects" && parts[2] === "plan-wbs-check") {
      return (isCostAdmin(actor) || access.role === "manager") ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được đồng bộ ngày đầu việc.";
    }
    if (parts[0] === "projects" && parts[2] === "acceptance-milestones") {
      return (isCostAdmin(actor) || access.role === "manager") ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được thêm mốc nghiệm thu.";
    }
    if (parts[0] === "projects" && parts[2] === "leader-attendance") {
      return (isCostAdmin(actor) || access.manage || access.attendance) ? "" : "Chỉ Admin/BLĐ, PM phụ trách hoặc người phụ trách chấm công được đồng bộ công Leader.";
    }
    if (parts[0] === "projects" && parts[2] === "task-dependencies") {
      return (isCostAdmin(actor) || access.role === "manager") ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được sửa ràng buộc công việc.";
    }
    if (parts[0] === "projects" && parts[2] === "tasks") {
      if (parts[3] && parts[4] === "transition") {
        if (isCostAdmin(actor) || access.manage) return "";
        if (actor.role_key === "project-support" && access.view) {
          const task = await pool.query("SELECT assignee FROM project_tasks WHERE project_id = $1 AND id = $2", [routeProjectId, parts[3]]);
          if (!task.rowCount) return "Không tìm thấy công việc.";
          return actorMatchesText(actor, task.rows[0].assignee || "")
            ? ""
            : "Support chỉ được cập nhật công việc được giao cho chính mình.";
        }
        return "Bạn không có quyền chuyển trạng thái công việc này.";
      }
      return (isCostAdmin(actor) || access.manage) ? "" : "Chỉ Admin/BLĐ, PM hoặc Leader dự án được sửa công việc.";
    }
    if (parts[0] === "projects" && parts[2] === "milestones") {
      return (isCostAdmin(actor) || access.role === "manager") ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được sửa milestone dự án.";
    }
    if (parts[0] === "projects" && parts[2] === "delivery-output-config") {
      if (method === "GET") return access.view ? "" : "Bạn không có quyền xem cấu hình đầu ra giao hàng.";
      return (isCostAdmin(actor) || access.manage) ? "" : "Chỉ Admin/BLĐ, PM hoặc Leader dự án được sửa cấu hình đầu ra giao hàng.";
    }
    if (parts[0] === "projects" && parts[2] === "construction-plans") {
      if (method === "GET") return access.view ? "" : "Bạn không có quyền xem kế hoạch thi công.";
      const action = parts[4] || parts[3] || "";
      if (["approve", "reject"].includes(action)) return isCostAdmin(actor) ? "" : "Chỉ Admin/BLĐ được duyệt kế hoạch thi công.";
      // BRD 23/10: PM hoặc Leader của dự án lập kế hoạch bằng trình lập kế hoạch và gửi duyệt.
      if (["builder-preview", "builder-apply", "submit"].includes(action)) {
        return (isCostAdmin(actor) || ["manager", "leader"].includes(access.role)) ? "" : "Chỉ Admin/BLĐ, PM hoặc Leader của dự án được lập và gửi kế hoạch.";
      }
      // Xoá: PM xoá được bản nháp của mình; ràng buộc theo trạng thái (bản đang
      // áp dụng / chờ duyệt / hết hiệu lực) kiểm tra trong deleteConstructionPlan
      // vì ở đây chưa biết trạng thái phiên bản.
      if (method === "DELETE") return (isCostAdmin(actor) || access.role === "manager") ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được xóa kế hoạch.";
      return (isCostAdmin(actor) || access.role === "manager") ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được lập và gửi kế hoạch.";
    }
    if (parts[0] === "projects" && ["daily-progress", "progress-detail", "progress-recommendations"].includes(parts[2] || "")) {
      if (method === "GET") return access.view ? "" : "Bạn không có quyền xem tiến độ dự án.";
      return (isCostAdmin(actor) || access.role === "manager") ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được cập nhật tiến độ.";
    }
    if (parts[0] === "projects" && parts[2] === "review-snapshot") {
      return access.view ? "" : "Bạn không có quyền xem bản rà soát dự án này.";
    }
    if (parts[0] === "projects" && parts[2] === "leaders") {
      if (method === "GET") return access.view ? "" : "Bạn không có quyền xem danh sách Leader dự án.";
      return (isCostAdmin(actor) || access.role === "manager") ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được thêm/xóa Leader dự án.";
    }
    if (parts[0] === "projects" && costRequestTypeFromRoute(parts[2] || "")) {
      const label = getCostRequestKind(costRequestTypeFromRoute(parts[2])).label;
      if (method === "GET") return access.view ? "" : `Bạn không có quyền xem ${label} dự án.`;
      const action = parts[4] || "";
      if (method === "DELETE") return isCostAdmin(actor) ? "" : `Chỉ Admin/BLĐ được xóa ${label} đã bị từ chối hoặc đã duyệt.`;
      if (action === "admin-review") return isCostAdmin(actor) ? "" : `Chỉ Admin/BLĐ được duyệt cuối ${label}.`;
      if (action === "pm-review") return (isCostAdmin(actor) || access.role === "manager") ? "" : `Chỉ PM phụ trách được duyệt ${label}.`;
      if (["project-manager", "project-leader"].includes(actor.role_key) && access.view) return "";
      // Nhân sự công ty trong dự án (Leader/đồng bộ HCNS) tự lập công tác phí và
      // thanh toán phí cho mình, bất kể role hệ thống — kể cả PM của dự án khác.
      if (access.view && access.role === "leader") return "";
      return (isCostAdmin(actor) || access.role === "manager") ? "" : `Bạn không có quyền cập nhật ${label} dự án.`;
    }
    if (parts[0] === "projects" && ["charter", "pipeline", "register", "changes", "deliverables", "acceptances", "contracts"].includes(parts[2] || "")) {
      if (method === "GET") return access.view ? "" : "Bạn không có quyền xem dự án này.";
      if (parts[2] === "register") {
        return (isCostAdmin(actor) || access.manage) ? "" : "Chỉ Admin/BLĐ, PM hoặc Leader dự án được cập nhật RAID.";
      }
      return (isCostAdmin(actor) || access.role === "manager") ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được thao tác mục quản trị này.";
    }
    if (parts[0] === "projects" && ["control-room", "timeline", "productivity", "reports"].includes(parts[2] || "")) {
      return access.view ? "" : "Bạn không có quyền xem dữ liệu điều hành dự án này.";
    }
    if (parts[0] === "projects" && parts[2] === "production") {
      if (method === "GET") return access.view ? "" : "Bạn không có quyền xem sản lượng dự án này.";
      if (parts[4] === "confirm") {
        return (isCostAdmin(actor) || access.manage) ? "" : "Chỉ Admin/BLĐ, PM hoặc Leader dự án được xác nhận sản lượng.";
      }
      return (isCostAdmin(actor) || access.manage || access.attendance) ? "" : "Bạn không có quyền thao tác sản lượng dự án này.";
    }
    if (parts[0] === "projects" && parts[2] === "checklist") {
      return (isCostAdmin(actor) || access.role === "manager") ? "" : "Chỉ Admin/BLĐ hoặc PM phụ trách được ghi đè checklist dự án.";
    }
    if (parts[0] === "projects" && parts[2] === "leader-lock") {
      return isCostAdmin(actor) ? "" : "Chỉ Admin dự án hoặc Ban lãnh đạo phòng được khóa/mở khóa Leader.";
    }
    if (parts[0] === "projects" && parts[2] === "attendance") {
      if (parts[3] === "review" && method !== "GET") {
        return (isCostAdmin(actor) || access.role === "manager") ? "" : "Chỉ PM phụ trách hoặc Admin/BLĐ được duyệt chấm công theo ngày.";
      }
      if (parts[3] === "edit-requests" && method !== "GET") {
        if (parts[4] && parts[5] === "review") {
          return actor?.role_key === "department-leadership"
            ? ""
            : "Chỉ PBP/Ban lãnh đạo bộ phận được duyệt yêu cầu mở sửa chấm công.";
        }
        return access.role === "leader"
          ? ""
          : "Chỉ Leader phụ trách dự án được gửi yêu cầu PBP mở sửa chấm công.";
      }
      return access.attendance ? "" : "Bạn không có quyền thao tác chấm công dự án này.";
    }
    if (parts[0] === "projects" && parts[2] === "settings") {
      if (parts[3] === "salary") return costWritePermissionError("salary-settings", actor, access);
      return isCostAdmin(actor) ? "" : "Chỉ Admin dự án hoặc Ban lãnh đạo phòng được chỉnh cấu hình.";
    }
    if (parts[0] === "projects" && ["costs", "cost-store"].includes(parts[2])) {
      return costWritePermissionError("cost", actor, access);
    }
    if (parts[0] === "projects" && parts[2] === "payroll") {
      return costWritePermissionError("payroll", actor, access);
    }
    return (isCostAdmin(actor) || access.manage || access.attendance) ? "" : "Bạn không có quyền thao tác dự án này.";
  }
  if (method === "GET") return "";
  if (parts[0] === "projects" && parts[2] === "settings") {
    if (parts[3] === "salary") return canUpdateSalarySettings(actor) ? "" : "Chỉ BLĐ phòng, Admin dự án hoặc PM được chỉnh cấu hình lương.";
    return isCostAdmin(actor) ? "" : "Chỉ Admin dự án hoặc Ban lãnh đạo phòng được chỉnh cấu hình.";
  }
  if (parts[0] === "projects" && parts[2] === "costs") {
    return isProjectOperator(actor) ? "" : "Bạn không có quyền thao tác chi phí dự án.";
  }
  if (parts[0] === "projects" && parts[1] && parts.length === 2 && method === "DELETE") {
    return isCostAdmin(actor) ? "" : "Chỉ Admin dự án hoặc Ban lãnh đạo phòng được xóa dự án.";
  }
  return isProjectOperator(actor) ? "" : "Bạn không có quyền thao tác dữ liệu dự án.";
}

// Các trường không mang thông tin nghiệp vụ — luôn đổi khi ghi nên nếu đưa vào
// diff thì bản ghi nào cũng "có thay đổi".
const AUDIT_SKIP_FIELDS = new Set(["id", "createdAt", "updatedAt", "created_at", "updated_at"]);

/**
 * So sánh hai bản ghi và trả về đúng những trường đã đổi.
 * Kết quả `{ field: { before, after } }` là dạng mà tab Nhật ký hiển thị thành
 * bảng "trước → sau".
 */
function auditChanges(before, after) {
  const changes = {};
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  keys.forEach((key) => {
    if (AUDIT_SKIP_FIELDS.has(key)) return;
    const from = before?.[key];
    const to = after?.[key];
    if (JSON.stringify(from ?? null) === JSON.stringify(to ?? null)) return;
    changes[key] = { before: from ?? null, after: to ?? null };
  });
  return changes;
}

/**
 * Chụp trạng thái một bản ghi TRƯỚC khi sửa/xóa, theo đúng hình dạng API để
 * tên trường trong nhật ký khớp với tên hiển thị trên giao diện.
 */
async function auditSnapshot(table, id, mapper) {
  if (!id) return null;
  try {
    const result = await pool.query(`SELECT * FROM ${table} WHERE id = $1`, [id]);
    return result.rows[0] ? mapper(result.rows[0]) : null;
  } catch (error) {
    console.warn(`[project-service] audit snapshot failed (${table}): ${error.message}`);
    return null;
  }
}

/** Gộp before/after vào `details` kèm diff để route chỉ cần gọi một chỗ. */
function withAuditDiff(details = {}, before = null, after = null) {
  const changes = auditChanges(before, after);
  return {
    ...details,
    ...(before ? { before } : {}),
    ...(after ? { after } : {}),
    ...(Object.keys(changes).length ? { changes } : {}),
  };
}

async function logAudit({ actor, action, entityType, entityId = "", projectId = null, details = {}, req }) {
  invalidateProjectNavigationSummary(projectId);
  try {
    await pool.query(
      `INSERT INTO audit_logs (
         id, actor_id, actor_name, actor_role, action, entity_type, entity_id, project_id, details, ip_address
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        randomUUID(),
        actor?.id || "",
        actor?.full_name || actor?.username || "",
        actor?.role_key || "",
        action,
        entityType,
        entityId || "",
        projectId || null,
        details,
        req?.headers?.["x-forwarded-for"] || req?.socket?.remoteAddress || "",
      ],
    );
  } catch (error) {
    console.warn(`[project-service] audit log failed: ${error.message}`);
  }
  // Realtime: báo cho các máy đang mở biết dữ liệu vừa thay đổi để tự tải lại.
  // Chỉ phát cho thao tác GHI (bỏ "read") và không kèm dữ liệu nhạy cảm — client
  // nhận được sẽ tự gọi API đã xác thực để lấy nội dung mới.
  if (action && action !== "read") {
    sseBroadcast({
      action,
      entityType,
      entityId: entityId || "",
      projectId: projectId || null,
      actorId: actor?.id || "",
      at: Date.now(),
    });
  }
}

// ===== Realtime change stream (SSE) =====
// Một tiến trình project-service duy nhất xử lý mọi thao tác ghi, nên event bus
// trong bộ nhớ là đủ. Client kết nối bằng fetch-stream (kèm Bearer token) tới
// GET /projects/events và nhận thông báo "có thay đổi" để tự làm mới màn hình.
const sseClients = new Set();
let sseSeq = 0;

function sseBroadcast(event) {
  if (!sseClients.size) return;
  const payload = `id: ${++sseSeq}\nevent: change\ndata: ${JSON.stringify(event)}\n\n`;
  for (const client of sseClients) {
    try {
      client.res.write(payload);
    } catch (_) {
      // Kết nối hỏng sẽ được dọn ở sự kiện "close" của chính nó.
    }
  }
}

function handleEventStream(req, res, actor) {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store, no-cache, must-revalidate",
    "connection": "keep-alive",
    // Tắt buffering ở reverse proxy (nginx/Cloudflare) để event tới ngay lập tức.
    "x-accel-buffering": "no",
  });
  // Không để idle-timeout của socket cắt kết nối dài hạn.
  req.socket?.setTimeout?.(0);
  res.write("retry: 5000\n");
  res.write('event: ready\ndata: {"ok":true}\n\n');

  const client = { res, userId: actor?.id || "" };
  sseClients.add(client);

  const heartbeat = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch (_) {
      /* dọn ở "close" */
    }
  }, 25000);

  const cleanup = () => {
    clearInterval(heartbeat);
    sseClients.delete(client);
  };
  req.on("close", cleanup);
  req.on("error", cleanup);
  res.on("error", cleanup);
}

function requireReason(payload = {}, label = "thao tác") {
  const reason = String(payload.reason || payload.approvalReason || "").trim();
  if (!reason) {
    const error = new Error(`Vui lòng nhập lý do ${label}.`);
    error.statusCode = 400;
    throw error;
  }
  return reason;
}

const AUDIT_LIST_DEFAULT_LIMIT = 200; // giữ nguyên page size mặc định cũ cho client hiện tại
const AUDIT_LIST_MAX_LIMIT = 500;
const AUDIT_LIST_MAX_OFFSET = 100000;
const AUDIT_ENTITY_NAME_FIELDS = ["title", "name", "code", "fullName", "employeeCode", "projectCode", "label"];

function auditBadRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

/**
 * Chuẩn hoá tham số ngày của bộ lọc nhật ký. Nhận `YYYY-MM-DD` hoặc chuỗi ISO
 * datetime (phần giờ bị bỏ, lọc theo NGÀY trọn vẹn ở múi giờ Việt Nam).
 */
function auditFilterDate(value, label) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/);
  if (!match) throw auditBadRequest(`Tham số ${label} phải có dạng YYYY-MM-DD.`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
    throw auditBadRequest(`Tham số ${label} không phải ngày hợp lệ.`);
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function auditLimitValue(value) {
  if (value === null || value === undefined || String(value).trim() === "") return AUDIT_LIST_DEFAULT_LIMIT;
  const parsed = Number(String(value).trim());
  if (!Number.isInteger(parsed)) throw auditBadRequest("Tham số limit phải là số nguyên.");
  return Math.min(Math.max(parsed, 1), AUDIT_LIST_MAX_LIMIT);
}

function auditOffsetValue(value) {
  if (value === null || value === undefined || String(value).trim() === "") return 0;
  const parsed = Number(String(value).trim());
  if (!Number.isInteger(parsed) || parsed < 0) throw auditBadRequest("Tham số offset phải là số nguyên không âm.");
  return Math.min(parsed, AUDIT_LIST_MAX_OFFSET);
}

/**
 * Tên đối tượng hiển thị trong nhật ký — CHỈ đọc từ `details` đã lưu tại thời
 * điểm ghi. Không truy vấn bảng nghiệp vụ để "đoán" lại tên hiện tại (dữ liệu
 * có thể đã đổi/xóa, sẽ làm sai lịch sử).
 */
function auditEntityName(details) {
  if (!details || typeof details !== "object" || Array.isArray(details)) return "";
  const pick = (source) => {
    if (!source || typeof source !== "object" || Array.isArray(source)) return "";
    for (const field of AUDIT_ENTITY_NAME_FIELDS) {
      const value = source[field];
      if (typeof value === "string" && value.trim()) return value.trim();
      if (typeof value === "number" && Number.isFinite(value)) return String(value);
    }
    return "";
  };
  return pick(details)
    || pick(details.after)
    || pick(details.before)
    || pick(details.task)
    || pick(details.item)
    || pick(details.staff)
    || pick(details.project)
    || "";
}

function buildAuditWhere(filters = {}, { skipActorId = false } = {}) {
  const params = [];
  const conditions = [];
  const add = (sql, value) => {
    params.push(value);
    conditions.push(typeof sql === "function" ? sql(params.length) : sql);
  };
  if (filters.projectId) add((index) => `project_id = $${index}`, filters.projectId);
  // Ngày lọc là ngày lịch Việt Nam (UTC+7) nên biên ngày phải quy đổi qua timezone.
  if (filters.fromDate) add((index) => `created_at >= ($${index}::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`, filters.fromDate);
  if (filters.toDate) add((index) => `created_at < ((($${index}::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh')`, filters.toDate);
  if (filters.actorId && !skipActorId) add((index) => `actor_id = $${index}`, filters.actorId);
  if (filters.action) add((index) => `action = $${index}`, filters.action);
  if (filters.entityType) add((index) => `entity_type = $${index}`, filters.entityType);
  return { where: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "", params, conditions };
}

function normalizeAuditFilters({ projectId = "", fromDate = "", toDate = "", actorId = "", action = "", entityType = "" } = {}) {
  const filters = {
    projectId: String(projectId ?? "").trim(),
    fromDate: auditFilterDate(fromDate, "fromDate"),
    toDate: auditFilterDate(toDate, "toDate"),
    actorId: String(actorId ?? "").trim(),
    action: String(action ?? "").trim(),
    entityType: String(entityType ?? "").trim(),
  };
  if (filters.projectId && !isUuid(filters.projectId)) {
    throw auditBadRequest("Tham số projectId phải là UUID hợp lệ.");
  }
  ["actorId", "action", "entityType"].forEach((field) => {
    if (filters[field].length > 120) throw auditBadRequest(`Tham số ${field} quá dài (tối đa 120 ký tự).`);
  });
  if (filters.fromDate && filters.toDate && filters.fromDate > filters.toDate) {
    throw auditBadRequest("fromDate phải nhỏ hơn hoặc bằng toDate.");
  }
  return filters;
}

/**
 * Danh sách nhật ký có lọc + phân trang server-side.
 * Trả về object đầy đủ; route quyết định shape JSON để giữ tương thích client cũ.
 */
async function listAuditLogs({
  projectId = "",
  fromDate = "",
  toDate = "",
  actorId = "",
  action = "",
  entityType = "",
  limit = null,
  offset = null,
  withActorOptions = false,
} = {}) {
  const filters = normalizeAuditFilters({ projectId, fromDate, toDate, actorId, action, entityType });
  const limitValue = auditLimitValue(limit);
  const offsetValue = auditOffsetValue(offset);
  const { where, params } = buildAuditWhere(filters);
  const countResult = await pool.query(`SELECT COUNT(*)::int AS total FROM audit_logs ${where}`, params);
  const total = Number(countResult.rows[0]?.total || 0);
  const result = await pool.query(
    `SELECT * FROM audit_logs ${where}
      ORDER BY created_at DESC, id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limitValue, offsetValue],
  );
  const items = result.rows.map((row) => ({
    id: row.id,
    actorId: row.actor_id,
    actorName: row.actor_name,
    actorRole: row.actor_role,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    entityName: auditEntityName(row.details),
    projectId: row.project_id,
    details: row.details || {},
    ipAddress: row.ip_address || "",
    createdAt: row.created_at,
  }));
  let actorOptions = [];
  if (withActorOptions) {
    const actorWhere = buildAuditWhere(filters, { skipActorId: true });
    const optionsResult = await pool.query(
      `SELECT actor_id, MAX(actor_name) AS actor_name, COUNT(*)::int AS total
         FROM audit_logs ${actorWhere.where}
        GROUP BY actor_id
        ORDER BY MAX(actor_name) ASC
        LIMIT 200`,
      actorWhere.params,
    );
    actorOptions = optionsResult.rows.map((row) => ({
      actorId: row.actor_id || "",
      actorName: row.actor_name || "",
      total: Number(row.total || 0),
    }));
  }
  return {
    items,
    total,
    limit: limitValue,
    offset: offsetValue,
    hasMore: offsetValue + items.length < total,
    filters,
    actorOptions,
  };
}

async function getProjectProgressValue(projectId) {
  const result = await pool.query(
    `${PROJECT_PROGRESS_CTE}
     SELECT COALESCE(project_progress.progress, CASE WHEN p.completed = TRUE OR p.status = 'completed' THEN 100 ELSE 0 END) AS progress
       FROM projects p
       LEFT JOIN project_progress ON project_progress.project_id = p.id
      WHERE p.id = $1`,
    [projectId],
  );
  return clampProgress(result.rows[0]?.progress || 0);
}

async function getProjectTaskCount(projectId) {
  const result = await pool.query("SELECT COUNT(*) AS total FROM project_tasks WHERE project_id = $1", [projectId]);
  return Number(result.rows[0]?.total || 0);
}

function auditNumber(value) {
  const number = Number(value || 0);
  return Number.isFinite(number) ? Number(number.toFixed(2)) : 0;
}

function progressAuditImpact(before, after) {
  const previous = auditNumber(before);
  const current = auditNumber(after);
  if (previous === current) return `Tiến độ dự án không đổi (${current}%).`;
  return `Tiến độ dự án đổi từ ${previous}% thành ${current}%.`;
}

function auditChangedFields(before = {}, after = {}, fields = []) {
  return fields.reduce((changes, field) => {
    const oldValue = before?.[field];
    const newValue = after?.[field];
    if (String(oldValue ?? "") !== String(newValue ?? "")) {
      changes[field] = { before: oldValue ?? "", after: newValue ?? "" };
    }
    return changes;
  }, {});
}

function taskAuditSummary(task = {}) {
  return {
    id: task.id || "",
    workType: task.workType ?? task.work_type ?? "",
    workContent: task.workContent ?? task.work_content ?? "",
    assignee: task.assignee || "",
    workVolume: auditNumber(task.workVolume ?? task.work_volume),
    weight: auditNumber(task.weight),
    milestoneCode: task.milestoneCode ?? task.milestone_code ?? "",
    status: task.status || "",
    startDate: dateText(task.startDate ?? task.start_date),
    endDate: dateText(task.endDate ?? task.end_date),
  };
}

function attendanceAuditSummary(entry = {}) {
  return {
    id: entry.id || "",
    employeeCode: entry.employeeCode ?? entry.employee_code ?? "",
    fullName: entry.fullName ?? entry.full_name ?? "",
    workDate: dateText(entry.workDate ?? entry.work_date),
    workName: entry.workName ?? entry.work_name ?? "",
    workTaskId: entry.workTaskId ?? entry.work_task_id ?? "",
    quantity: auditNumber(entry.quantity),
    workHours: auditNumber(entry.workHours ?? entry.work_hours),
    attendanceType: entry.attendanceType ?? entry.attendance_type ?? "",
    source: entry.source || "attendance",
    note: entry.note || "",
  };
}

function normalizeName(value) {
  return String(value || "").trim().toLowerCase();
}

// Giải phạm vi -> danh sách user_id nhận thông báo.
async function resolveRecipients({ scope, projectId, roleKey, userIds }) {
  const ids = new Set();

  if (scope === "personal") {
    (userIds || []).forEach((id) => id && ids.add(id));
    return [...ids];
  }

  if (scope === "department") {
    const rows = await pool.query("SELECT id FROM identity_users WHERE status = 'active'");
    rows.rows.forEach((r) => ids.add(r.id));
    return [...ids];
  }

  if (scope === "role") {
    const rows = await pool.query(
      "SELECT id FROM identity_users WHERE role_key = $1 AND status = 'active'",
      [roleKey],
    );
    rows.rows.forEach((r) => ids.add(r.id));
    return [...ids];
  }

  if (scope === "project" && projectId) {
    const project = await pool.query("SELECT manager, leader FROM projects WHERE id = $1", [projectId]);
    const staff = await pool.query(
      "SELECT employee_code, full_name FROM project_staff WHERE project_id = $1 AND status = 'active'",
      [projectId],
    );
    // Ghép thành viên dự án với tài khoản qua mã nhân viên hoặc họ tên.
    const users = await pool.query(
      "SELECT id, full_name, employee_code FROM identity_users WHERE status = 'active'",
    );
    const byCode = new Map();
    const byName = new Map();
    users.rows.forEach((u) => {
      if (u.employee_code) byCode.set(String(u.employee_code).trim().toLowerCase(), u.id);
      byName.set(normalizeName(u.full_name), u.id);
    });
    const wantedNames = new Set();
    if (project.rows[0]) {
      if (project.rows[0].manager) wantedNames.add(normalizeName(project.rows[0].manager));
      if (project.rows[0].leader) wantedNames.add(normalizeName(project.rows[0].leader));
    }
    staff.rows.forEach((s) => {
      const code = String(s.employee_code || "").trim().toLowerCase();
      if (code && byCode.has(code)) { ids.add(byCode.get(code)); return; }
      wantedNames.add(normalizeName(s.full_name));
    });
    wantedNames.forEach((name) => {
      if (byName.has(name)) ids.add(byName.get(name));
    });
    return [...ids];
  }

  return [...ids];
}

// Tạo thông báo + fan-out tới người nhận. Trả về số người nhận.
async function createNotification(notif, recipientIds) {
  // Kill-switch: chặn NGAY ĐẦU, trước mọi truy vấn/INSERT/fan-out. Nhờ vậy mọi
  // nguồn (manual, sự kiện dự án, cảnh báo sức khoẻ, champion, deadline, đầu việc
  // định kỳ) đều dừng phát thông báo mà không phải sửa từng luồng.
  if (isOperationalCenterPaused()) return { id: null, recipients: 0 };
  if (notif.projectId && projectNotificationPolicy.isExecutionReminder(notif)) {
    const current = await pool.query("SELECT status, completed FROM projects WHERE id=$1", [notif.projectId]);
    if (!current.rowCount || projectNotificationPolicy.isCompleted(current.rows[0])) return { id: null, recipients: 0 };
  }
  const uniqueIds = [...new Set((recipientIds || []).filter(Boolean))];
  if (!uniqueIds.length && notif.source !== "manual") return { id: null, recipients: 0 };

  const id = randomUUID();
  const inserted = await pool.query(
    `INSERT INTO notifications (id, title, body, scope, project_id, role_key, priority, link, source, metadata, dedupe_key, created_by, created_by_name, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14)
     ${notif.dedupeKey ? "ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING" : ""}
     RETURNING id`,
    [
      id,
      notif.title,
      notif.body || "",
      notif.scope || "personal",
      notif.projectId || null,
      notif.roleKey || null,
      notif.priority || "normal",
      notif.link || "",
      notif.source || "manual",
      JSON.stringify(notif.metadata || {}),
      notif.dedupeKey || null,
      notif.createdBy || "",
      notif.createdByName || "",
      notif.expiresAt || null,
    ],
  );
  if (!inserted.rowCount) return { id: null, recipients: 0 }; // trùng dedupe -> bỏ qua

  for (const uid of uniqueIds) {
    await pool.query(
      `INSERT INTO notification_recipients (id, notification_id, user_id)
       VALUES ($1, $2, $3) ON CONFLICT (notification_id, user_id) DO NOTHING`,
      [randomUUID(), id, uid],
    );
  }
  return { id, recipients: uniqueIds.length };
}

function normalizeNotificationExpiresAt(value = "") {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    const error = new Error("Thời hạn thông báo không hợp lệ.");
    error.statusCode = 400;
    throw error;
  }
  if (date.getTime() <= Date.now()) {
    const error = new Error("Thời hạn thông báo phải ở tương lai.");
    error.statusCode = 400;
    throw error;
  }
  return date.toISOString();
}

function projectNotificationLink(projectId, actionTab = "overview") {
  const tab = String(actionTab || "overview").trim() || "overview";
  return `#/qlda/${projectId}?tab=${encodeURIComponent(tab)}`;
}

// Tự động sinh thông báo từ sự kiện dự án (best-effort, không chặn luồng chính).
async function autoNotifyProjectEvent(type, project) {
  try {
    if (!project) return;
    const link = projectNotificationLink(project.id, "overview");
    if (type === "project.created") {
      const ids = await resolveRecipients({ scope: "role", roleKey: "department-leadership" });
      const admins = await resolveRecipients({ scope: "role", roleKey: "project-admin" });
      await createNotification({
        title: "Dự án mới được tạo",
        body: `Dự án "${project.name}" vừa được khởi tạo (PM: ${project.manager || "chưa gán"}).`,
        scope: "project", projectId: project.id, priority: "normal", link, source: "system",
        metadata: { eventType: type, projectId: project.id, actionTab: "overview", suggestedAction: "REVIEW_PROJECT" },
        dedupeKey: `event:project.created:${project.id}`,
      }, [...ids, ...admins]);
    } else if (type === "project.completed") {
      const leadership = await resolveRecipients({ scope: "role", roleKey: "department-leadership" });
      const members = await resolveRecipients({ scope: "project", projectId: project.id });
      await createNotification({
        title: "Dự án hoàn thành",
        body: `Dự án "${project.name}" đã được đánh dấu hoàn thành.`,
        scope: "project", projectId: project.id, priority: "important", link, source: "system",
        metadata: { eventType: type, projectId: project.id, actionTab: "overview", suggestedAction: "REVIEW_PROJECT" },
        dedupeKey: `event:project.completed:${project.id}`,
      }, [...leadership, ...members]);
    }
  } catch (error) {
    console.warn(`[project-service] autoNotify error: ${error.message}`);
  }
}

// Quét deadline: sắp hạn chỉ nhắc một lần theo ngày kết thúc; quá hạn nhắc tối đa
// một lần/tuần. Không fan-out cho toàn bộ thành viên vì chi tiết đã có ở dashboard.
async function scanDeadlines() {
  try {
    const dayKey = todayInVietnam();
    const weekStart = new Date(`${dayKey}T00:00:00Z`);
    weekStart.setUTCDate(weekStart.getUTCDate() - ((weekStart.getUTCDay() + 6) % 7));
    const weekKey = weekStart.toISOString().slice(0, 10);
    const rows = await pool.query(
      `SELECT * FROM projects
        WHERE completed = FALSE AND status <> 'completed'
          AND end_date IS NOT NULL
          AND end_date <= (CURRENT_DATE + INTERVAL '3 days')`,
    );
    const leadership = await resolveRecipients({ scope: "role", roleKey: "department-leadership" });
    const managerUsers = await pool.query(
      "SELECT id, username, employee_code, full_name, email, role_key FROM identity_users WHERE role_key IN ('project-manager','project-leader') AND status = 'active'",
    );
    for (const row of rows.rows) {
      const project = toApiProject(row);
      const projectManagers = managerUsers.rows
        .filter((user) => isAssignedManager(project, user, actorMatchesText(user, project.manager || "")))
        .map((user) => user.id);
      const overdue = new Date(project.endDate) < new Date(dayKey);
      await createNotification({
        title: overdue ? "Dự án đã quá hạn" : "Dự án sắp đến hạn",
        body: overdue
          ? `Dự án "${project.name}" đã quá hạn (kết thúc ${project.endDate}). Cần xử lý.`
          : `Dự án "${project.name}" sắp đến hạn (kết thúc ${project.endDate}).`,
        scope: "project", projectId: project.id,
        priority: overdue ? "urgent" : "important",
        link: projectNotificationLink(project.id, "overview"), source: "system",
        metadata: {
          eventType: overdue ? "deadline.overdue" : "deadline.upcoming",
          projectId: project.id,
          actionTab: "overview",
          suggestedAction: overdue ? "FIX_DEADLINE_RISK" : "CHECK_DEADLINE",
          evidence: `Ngày kết thúc: ${project.endDate}`,
        },
        dedupeKey: overdue
          ? `deadline-overdue:${project.id}:${weekKey}`
          : `deadline-upcoming:${project.id}:${project.endDate}`,
        expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      }, [...leadership, ...projectManagers]);
    }
  } catch (error) {
    console.warn(`[project-service] scanDeadlines error: ${error.message}`);
  }
}

/* ---------- Danh hiệu "Ông trùm khảo sát" ---------- */
// Người nộp nhiều báo cáo khảo sát nhất trong tháng được cấp danh hiệu và thông
// báo cho toàn phòng. Cách gom nhóm (mã nhân viên, tháng lấy theo ngày hiệu lực
// rồi mới đến ngày tạo) phải khớp với handbookSurveyGroups/handbookSurveyMonthKey
// bên web-admin, nếu không bảng xếp hạng trên màn hình sẽ lệch với thông báo.
const SURVEY_CHAMPION_UNKNOWN_KEY = "CHUA-XAC-DINH";

// Cấp bậc khảo sát: tính trên tổng số báo cáo luỹ kế (cả đời), chỉ lên không xuống.
// Khác với danh hiệu "Ông trùm khảo sát" — cái đó tranh lại mỗi tháng.
// Sửa mốc/tên ở đây là đổi toàn hệ thống (server tính, web-admin chỉ hiển thị).
const SURVEY_LEVELS = [
  { level: 1, key: "tan-binh", name: "Tân binh khảo sát", min: 1, icon: "🌱" },
  { level: 2, key: "trinh-sat", name: "Trinh sát hiện trường", min: 5, icon: "🧭" },
  { level: 3, key: "kien-tuong", name: "Kiện tướng khảo sát", min: 10, icon: "🎖️" },
  { level: 4, key: "cao-thu", name: "Cao thủ khảo sát", min: 15, icon: "🥇" },
  { level: 5, key: "huyen-thoai", name: "Huyền thoại khảo sát", min: 25, icon: "👑" },
];

function surveyLevelFor(total = 0) {
  const count = Number(total) || 0;
  let current = null;
  for (const tier of SURVEY_LEVELS) if (count >= tier.min) current = tier;
  const next = SURVEY_LEVELS.find((tier) => count < tier.min) || null;
  return {
    ...(current || { level: 0, key: "", name: "Chưa có cấp bậc", min: 0, icon: "" }),
    total: count,
    nextName: next?.name || "",
    nextMin: next?.min || 0,
    remaining: next ? next.min - count : 0,
  };
}

// Bảng cấp bậc luỹ kế của tất cả nhân sự có báo cáo khảo sát.
async function computeSurveyLevels() {
  const result = await pool.query(
    `SELECT COALESCE(NULLIF(UPPER(TRIM(owner.employee_code)), ''), $1) AS owner_key,
            MIN(COALESCE(NULLIF(owner.full_name, ''), NULLIF(h.updated_by, ''), 'Chưa xác định nhân sự')) AS owner_name,
            MIN(owner.id::text) AS owner_id,
            COUNT(*)::int AS doc_count
       FROM handbook_documents h
       LEFT JOIN file_attachments f ON f.id = h.attachment_id
       LEFT JOIN identity_users owner ON owner.id::text = f.created_by
      WHERE h.scope = 'survey'
      GROUP BY 1
      ORDER BY doc_count DESC, owner_name ASC`,
    [SURVEY_CHAMPION_UNKNOWN_KEY],
  );
  return result.rows.map((row) => {
    const tier = surveyLevelFor(row.doc_count);
    return {
      ownerKey: row.owner_key,
      employeeCode: row.owner_key === SURVEY_CHAMPION_UNKNOWN_KEY ? "" : row.owner_key,
      ownerId: row.owner_id || "",
      name: row.owner_name || "Chưa xác định nhân sự",
      total: tier.total,
      level: tier.level,
      levelKey: tier.key,
      levelName: tier.name,
      levelIcon: tier.icon,
      nextName: tier.nextName,
      nextMin: tier.nextMin,
      remaining: tier.remaining,
    };
  });
}

// Thăng cấp: mỗi người mỗi cấp chỉ chúc mừng một lần (dedupe theo người + cấp).
async function scanSurveyLevelUps() {
  try {
    const board = await computeSurveyLevels();
    const recipients = await resolveRecipients({ scope: "department" });
    for (const entry of board) {
      // Nhóm "chưa xác định nhân sự" là gộp nhiều người nên không trao huy hiệu.
      // Cấp 1 chỉ hiện huy hiệu trên màn hình, không báo toàn phòng cho đỡ ồn.
      if (!entry.employeeCode || entry.level < 2) continue;
      const nextText = entry.nextName
        ? ` Còn ${entry.remaining} báo cáo nữa để lên "${entry.nextName}".`
        : " Đây là cấp cao nhất của thang khảo sát.";
      await createNotification({
        title: `${entry.levelIcon} ${entry.name} đạt cấp ${entry.level}: ${entry.levelName}`,
        body: `Chúc mừng ${entry.name} đã nộp tổng cộng ${entry.total} báo cáo khảo sát và đạt cấp bậc "${entry.levelName}".${nextText}`,
        scope: "department",
        priority: entry.level >= 4 ? "important" : "normal",
        link: `#/handbook/work/survey/${encodeURIComponent(entry.employeeCode)}`,
        source: "system",
        metadata: {
          eventType: "survey.level.up",
          award: "survey-level",
          level: entry.level,
          levelKey: entry.levelKey,
          levelName: entry.levelName,
          employeeCode: entry.employeeCode,
          total: entry.total,
          actionTab: "survey",
          suggestedAction: "VIEW_SURVEY_REPORTS",
        },
        dedupeKey: `survey-level:${entry.ownerKey}:${entry.levelKey}`,
      }, recipients);
    }
  } catch (error) {
    console.warn(`[project-service] scanSurveyLevelUps error: ${error.message}`);
  }
}

function surveyMonthKeyOf(dayKey = "") {
  return String(dayKey).slice(0, 7);
}

function surveyMonthLabel(monthKey = "") {
  const match = String(monthKey).match(/^(\d{4})-(\d{2})$/);
  return match ? `tháng ${Number(match[2])}/${match[1]}` : "tháng chưa xác định";
}

function surveyPreviousMonthKey(monthKey = "") {
  const match = String(monthKey).match(/^(\d{4})-(\d{2})$/);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  return month === 1
    ? `${year - 1}-12`
    : `${year}-${String(month - 1).padStart(2, "0")}`;
}

function surveyChampionLink(entry, monthKey) {
  const match = String(monthKey).match(/^(\d{4})-(\d{2})$/);
  if (!entry?.employeeCode || !match) return "#/handbook/work/survey";
  return `#/handbook/work/survey/${encodeURIComponent(entry.employeeCode)}/${match[2]}-${match[1]}`;
}

// Xếp hạng nhân sự theo số file khảo sát của một tháng (YYYY-MM).
async function computeSurveyChampion(monthKey) {
  if (!/^\d{4}-\d{2}$/.test(String(monthKey || ""))) {
    return { monthKey: "", monthLabel: "", total: 0, ranking: [], champion: null, tied: [] };
  }
  const result = await pool.query(
    `SELECT COALESCE(NULLIF(UPPER(TRIM(owner.employee_code)), ''), $2) AS owner_key,
            MIN(COALESCE(NULLIF(owner.full_name, ''), NULLIF(h.updated_by, ''), 'Chưa xác định nhân sự')) AS owner_name,
            MIN(owner.id::text) AS owner_id,
            COUNT(*)::int AS doc_count
       FROM handbook_documents h
       LEFT JOIN file_attachments f ON f.id = h.attachment_id
       LEFT JOIN identity_users owner ON owner.id::text = f.created_by
      WHERE h.scope = 'survey'
        AND to_char(COALESCE(h.effective_date, (h.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date), 'YYYY-MM') = $1
      GROUP BY 1
      ORDER BY doc_count DESC, owner_name ASC`,
    [monthKey, SURVEY_CHAMPION_UNKNOWN_KEY],
  );
  const ranking = result.rows.map((row) => ({
    employeeCode: row.owner_key === SURVEY_CHAMPION_UNKNOWN_KEY ? "" : row.owner_key,
    ownerKey: row.owner_key,
    ownerId: row.owner_id || "",
    name: row.owner_name || "Chưa xác định nhân sự",
    count: Number(row.doc_count) || 0,
  }));
  // Không cấp danh hiệu cho nhóm "chưa xác định nhân sự" vì đó là gộp nhiều người.
  const eligible = ranking.filter((entry) => entry.employeeCode);
  const topCount = eligible[0]?.count || 0;
  const tied = eligible.filter((entry) => entry.count === topCount && topCount > 0);
  return {
    monthKey,
    monthLabel: surveyMonthLabel(monthKey),
    total: ranking.reduce((sum, entry) => sum + entry.count, 0),
    ranking,
    champion: tied.length === 1 ? tied[0] : null,
    tied: tied.length > 1 ? tied : [],
  };
}

function surveyChampionBody(board, { final = false } = {}) {
  const champion = board.champion;
  const runnerUp = board.ranking.find((entry) => entry.ownerKey !== champion.ownerKey && entry.count > 0);
  const runnerUpText = runnerUp ? ` Bám sát là ${runnerUp.name} với ${runnerUp.count} file.` : "";
  return final
    ? `Chốt ${board.monthLabel}: ${champion.name} giữ danh hiệu "Ông trùm khảo sát" với ${champion.count} báo cáo khảo sát.${runnerUpText} Chúc mừng và cảm ơn nỗ lực của cả nhóm khảo sát!`
    : `${champion.name} đang dẫn đầu ${board.monthLabel} với ${champion.count} báo cáo khảo sát, tạm giữ danh hiệu "Ông trùm khảo sát".${runnerUpText}`;
}

async function announceSurveyChampion(monthKey, { final = false } = {}) {
  const board = await computeSurveyChampion(monthKey);
  if (!board.champion || board.champion.count <= 0) return { announced: false, board };
  const recipients = await resolveRecipients({ scope: "department" });
  const created = await createNotification({
    title: final
      ? `🏆 Ông trùm khảo sát ${board.monthLabel}: ${board.champion.name}`
      : `🏆 Ông trùm khảo sát ${board.monthLabel} đang thuộc về ${board.champion.name}`,
    body: surveyChampionBody(board, { final }),
    scope: "department",
    priority: final ? "important" : "normal",
    link: surveyChampionLink(board.champion, monthKey),
    source: "system",
    metadata: {
      eventType: final ? "survey.champion.final" : "survey.champion.leader",
      monthKey,
      award: "survey-champion",
      championName: board.champion.name,
      championEmployeeCode: board.champion.employeeCode,
      championCount: board.champion.count,
      actionTab: "survey",
      suggestedAction: "VIEW_SURVEY_REPORTS",
    },
    // Mỗi tháng chỉ chúc mừng một lần cho mỗi người dẫn đầu: người mới vượt lên
    // sẽ có thông báo mới, còn người đang giữ ngôi nộp thêm file thì không spam.
    dedupeKey: final ? `survey-champion-final:${monthKey}` : `survey-champion:${monthKey}:${board.champion.ownerKey}`,
  }, recipients);
  return { announced: Boolean(created.id), recipients: created.recipients, board };
}

async function scanSurveyChampion() {
  try {
    const monthKey = surveyMonthKeyOf(todayInVietnam());
    // Đầu tháng mới: chốt danh hiệu chính thức của tháng trước trước khi theo dõi tháng hiện tại.
    const previousMonth = surveyPreviousMonthKey(monthKey);
    if (previousMonth) await announceSurveyChampion(previousMonth, { final: true });
    await announceSurveyChampion(monthKey);
    await scanSurveyLevelUps();
  } catch (error) {
    console.warn(`[project-service] scanSurveyChampion error: ${error.message}`);
  }
}

function notificationProjectId(row = {}) {
  const direct = row.project_id || row.projectId || row.metadata?.projectId || "";
  if (isUuid(direct)) return direct;
  const linkMatch = String(row.link || "").match(/#\/qlda\/([0-9a-f-]{36})/i);
  return isUuid(linkMatch?.[1]) ? linkMatch[1] : "";
}

async function canActorReadNotification(actor = {}, row = {}) {
  const projectId = notificationProjectId(row);
  if (!projectId) return true;
  const access = await getProjectAccess(projectId, actor);
  // Thông báo project không còn tồn tại hoặc user không còn trong phạm vi dự án
  // không được hiển thị/đếm badge nữa, tránh báo sai rồi bấm vào bị chặn.
  if (!access.exists || !access.view) return false;
  if (projectNotificationPolicy.isExecutionReminder(row)) {
    const current = await pool.query("SELECT status, completed FROM projects WHERE id=$1", [projectId]);
    if (!current.rowCount || projectNotificationPolicy.isCompleted(current.rows[0])) return false;
  }
  return true;
}

function mapNotificationRow(row) {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    scope: row.scope,
    projectId: row.project_id,
    priority: row.priority,
    link: row.link,
    metadata: row.metadata || {},
    source: row.source,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    read: Boolean(row.read_at),
  };
}

async function listNotificationsForUser(actor = {}, { limit = 30 } = {}) {
  // Lấy dư rồi filter theo quyền project để badge/list không hiện thông báo stale.
  const fetchLimit = Math.max(Number(limit) || 30, 40) * 4;
  const result = await pool.query(
    `SELECT n.id, n.title, n.body, n.scope, n.project_id, n.priority, n.link, n.metadata,
            n.source, n.created_by_name, n.created_at, n.expires_at, r.read_at
       FROM notification_recipients r
       JOIN notifications n ON n.id = r.notification_id
      WHERE r.user_id = $1 AND r.archived_at IS NULL
        AND (n.expires_at IS NULL OR n.expires_at > NOW())
      ORDER BY n.created_at DESC
      LIMIT $2`,
    [actor.id, fetchLimit],
  );
  const visible = [];
  for (const row of result.rows) {
    if (await canActorReadNotification(actor, row)) visible.push(mapNotificationRow(row));
    if (visible.length >= limit) break;
  }
  return visible;
}

async function countUnread(actor = {}) {
  const result = await pool.query(
    `SELECT n.id, n.project_id, n.link, n.metadata, n.source
       FROM notification_recipients r
       JOIN notifications n ON n.id = r.notification_id
      WHERE r.user_id = $1 AND r.read_at IS NULL AND r.archived_at IS NULL
        AND (n.expires_at IS NULL OR n.expires_at > NOW())`,
    [actor.id],
  );
  let count = 0;
  for (const row of result.rows) {
    if (await canActorReadNotification(actor, row)) count += 1;
  }
  return count;
}

function hasAllProjectViewAccess(actor) {
  // system-admin là vai trò kỹ thuật: không bao giờ nhận "xem mọi dự án".
  if (isSystemAdmin(actor)) return false;
  return !actor || PRIVILEGED_ROLES.includes(actor.role_key);
}

function actorLookupValues(actor = {}) {
  const raw = [
    actor.employee_code,
    actor.full_name,
    actor.username,
    String(actor.email || "").split("@")[0],
  ].filter(Boolean);
  return [...new Set([
    ...raw.map((item) => String(item || "").trim().toLowerCase()),
    ...raw.map(normalizeLookup),
  ].filter(Boolean))];
}

async function mapProjectRows(rows = [], options = {}) {
  const base = rows.map(toApiProject);
  if (options.actor) await Promise.all(base.map(async project => { project.access = await getProjectAccess(project.id, options.actor); }));
  if (options.skipSummary) return base;
  return Promise.all(base.map(withProjectLightSummary));
}

async function withProjectLightSummary(project) {
  if (!project?.id) return project;
  return {
    ...project,
    ...(await getProjectLightSummary(project.id).catch(() => ({}))),
  };
}

async function listProjects(actor = null, options = {}) {
  if (hasAllProjectViewAccess(actor)) {
    const result = await pool.query(`
      ${PROJECT_PROGRESS_CTE}
      SELECT p.*,
             COALESCE(project_progress.progress, CASE WHEN p.completed = TRUE OR p.status = 'completed' THEN 100 ELSE 0 END) AS progress
        FROM projects p
       LEFT JOIN project_progress ON project_progress.project_id = p.id
       ORDER BY p.created_at DESC
    `);
    return mapProjectRows(result.rows, { ...options, actor });
  }
  const lookups = actorLookupValues(actor);
  if (!lookups.length) return [];
  const exact = lookups;
  const assignmentPatterns = actorAssignmentPatterns(actor);
  const result = await pool.query(
    `${PROJECT_PROGRESS_CTE}
     SELECT DISTINCT p.*,
            COALESCE(project_progress.progress, CASE WHEN p.completed = TRUE OR p.status = 'completed' THEN 100 ELSE 0 END) AS progress
       FROM projects p
       LEFT JOIN project_progress ON project_progress.project_id = p.id
       LEFT JOIN project_staff ps ON ps.project_id = p.id AND ps.status = 'active'
       LEFT JOIN project_tasks pt ON pt.project_id = p.id
       LEFT JOIN project_leaders pl ON pl.project_id = p.id AND pl.is_active = TRUE
      WHERE (p.manager_user_id = $5::uuid OR ($3::boolean AND p.manager_user_id IS NULL AND (lower(trim(coalesce(p.manager, ''))) = ANY($1::text[]) OR lower(coalesce(p.manager, '')) LIKE ANY($2::text[]))))
         OR ($4::boolean AND (lower(trim(coalesce(p.leader, ''))) = ANY($1::text[]) OR lower(coalesce(p.leader, '')) LIKE ANY($2::text[])))
         OR ($4::boolean AND lower(trim(coalesce(pl.employee_code, ''))) = ANY($1::text[]))
         OR lower(trim(coalesce(ps.employee_code, ''))) = ANY($1::text[])
         OR lower(trim(coalesce(ps.full_name, ''))) = ANY($1::text[])
         OR lower(trim(coalesce(pt.assignee, ''))) = ANY($1::text[])
         OR lower(coalesce(pt.assignee, '')) LIKE ANY($2::text[])
         OR EXISTS (SELECT 1 FROM project_hcns_memberships h WHERE h.project_id=p.id AND h.user_id=$5::uuid AND lower(trim(h.source_project_code))=lower(trim(p.project_code)))
      ORDER BY p.created_at DESC`,
    [exact, assignmentPatterns, actor.role_key === "project-manager", actor.role_key === "project-leader", actor.id],
  );
  const mapped = await mapProjectRows(result.rows, { ...options, actor });
  return mapped.filter(project => project.access?.view);
}

async function getProjectRow(id) {
  const result = await pool.query("SELECT * FROM projects WHERE id = $1", [id]);
  return result.rows[0] || null;
}

function validateTaskAssignment(project, payload, existingTask = null) {
  if (!project) return "Không tìm thấy dự án";

  // Giữ dữ liệu phân công cũ nhưng không dùng để ràng buộc công việc.
  return "";
}

/**
 * Trần 100% cho tổng tỉ trọng đầu việc của dự án — gồm CẢ công việc ngoài.
 *
 * Cộng bằng `resolveTaskWeight` chứ không phải `payload.weight` thô: dòng làm
 * lại sẽ lưu tỉ trọng 0, cộng số thô vào là chặn oan thứ không bao giờ được ghi.
 * Thiếu 100% chỉ là cảnh báo (còn đang lập dở), nhưng sẽ chặn ở bước gửi duyệt
 * kế hoạch — xem `validatePlanForSubmit`.
 */
async function validateTaskWeightTotal(projectId, payload, taskId = null) {
  const result = await pool.query(
    `SELECT COALESCE(SUM(weight), 0) AS total_weight
       FROM project_tasks
      WHERE project_id = $1
        AND COALESCE(task_kind, 'normal') <> 'rework'
        AND ($2::uuid IS NULL OR id <> $2::uuid)`,
    [projectId, taskId],
  );
  const totalWeight = Number(result.rows[0]?.total_weight || 0) + resolveTaskWeight(payload);
  if (totalWeight > 100.01) {
    return `Tổng tỉ trọng công việc của dự án không được vượt 100% (hiện tại ${Number(totalWeight.toFixed(2))}%)`;
  }
  return "";
}

/** Tổng tỉ trọng hiện tại của dự án (gồm việc ngoài, bỏ việc làm lại). */
async function getTaskWeightTotal(projectId, db = pool) {
  const result = await db.query(
    `SELECT COALESCE(SUM(weight), 0) AS total_weight
       FROM project_tasks
      WHERE project_id = $1 AND COALESCE(task_kind, 'normal') <> 'rework'`,
    [projectId],
  );
  return Number(result.rows[0]?.total_weight || 0);
}

// validateTaskMilestoneCode đã bỏ: mốc của đầu việc không còn do người nhập mà
// ăn theo dòng kế hoạch gắn nó (`applyPlanToWbs`), nên không có gì để kiểm tra.

function isUuid(value = "") {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));
}

async function ensureProjectOperationalDefaults(projectId, db = pool) {
  if (!isUuid(projectId)) return false;
  const projectResult = await db.query("SELECT * FROM projects WHERE id = $1", [projectId]);
  const project = projectResult.rows[0];
  if (!project) return false;

  for (const milestone of DEFAULT_PROJECT_MILESTONES) {
    await db.query(
      `INSERT INTO project_milestones (
         id, project_id, code, name, weight, sort_order, status, start_date, end_date
       )
       VALUES ($1,$2,$3,$4,$5,$6,'todo',$7,$8)
       ON CONFLICT (project_id, code) DO NOTHING`,
      [
        randomUUID(),
        projectId,
        milestone.code,
        milestone.name,
        milestone.weight,
        milestone.sortOrder,
        dateText(project.start_date),
        dateText(project.end_date),
      ],
    );
  }

  for (const stage of DEFAULT_PROJECT_PIPELINE_STAGES) {
    await db.query(
      `INSERT INTO project_pipeline_stages (
         id, project_id, code, name, enabled, sort_order, locked
       )
       VALUES ($1,$2,$3,$4,TRUE,$5,FALSE)
       ON CONFLICT (project_id, code) DO NOTHING`,
      [
        randomUUID(),
        projectId,
        stage.code,
        stage.name,
        stage.sortOrder,
      ],
    );
  }

  await db.query(
    `INSERT INTO project_charters (project_id, contract_start_date, contract_end_date)
     VALUES ($1, $2, $3)
     ON CONFLICT (project_id) DO NOTHING`,
    [projectId, dateText(project.start_date), dateText(project.end_date)],
  );

  for (const item of DEFAULT_PROJECT_CHECKLIST) {
    await db.query(
      `INSERT INTO project_checklist_items (
         id, project_id, code, title, description, status, severity, action_tab, sort_order
       )
       VALUES ($1,$2,$3,$4,$5,'pending',$6,$7,$8)
       ON CONFLICT (project_id, code) DO UPDATE SET
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         severity = EXCLUDED.severity,
         action_tab = EXCLUDED.action_tab,
         sort_order = EXCLUDED.sort_order`,
      [
        randomUUID(),
        projectId,
        item.code,
        item.title,
        item.description,
        item.severity,
        item.actionTab,
        item.sortOrder,
      ],
    );
  }

  // Không backfill mốc cho đầu việc nữa: mốc đến từ kế hoạch, chưa có kế hoạch
  // thì để trống mới đúng.
  return true;
}

async function ensureAllProjectOperationalDefaults() {
  const result = await pool.query("SELECT id FROM projects ORDER BY created_at ASC");
  for (const row of result.rows) {
    await ensureProjectOperationalDefaults(row.id);
  }
}

function toApiMilestone(row = {}) {
  const milestoneType = row.milestone_type || "phase";
  return {
    id: row.id,
    projectId: row.project_id,
    code: row.code,
    name: row.name,
    weight: milestoneType === "checkpoint" ? 0 : Number(row.weight || 0),
    sortOrder: Number(row.sort_order || 0),
    status: row.status || (milestoneType === "checkpoint" ? "upcoming" : "todo"),
    milestoneType,
    checkpointType: row.checkpoint_type || "",
    plannedDate: dateText(row.planned_date) || dateText(row.end_date),
    forecastDate: dateText(row.forecast_date),
    actualDate: dateText(row.actual_date),
    targetProgress: Number(row.target_progress || 0),
    acceptanceRequired: Boolean(row.acceptance_required),
    ownerId: row.owner_id || "",
    adjustmentReason: row.adjustment_reason || "",
    changeRequestId: row.change_request_id || "",
    progress: Number(row.progress || 0),
    taskCount: Number(row.task_count || 0),
    taskWeight: Number(row.task_weight || 0),
    startDate: dateText(row.start_date),
    endDate: dateText(row.end_date),
    completedAt: row.completed_at || null,
    note: row.note || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toApiChecklistItem(row = {}) {
  return {
    id: row.id,
    projectId: row.project_id,
    code: row.code,
    title: row.title,
    description: row.description || "",
    status: row.status || "pending",
    severity: row.severity || "MEDIUM",
    actionTab: row.action_tab || "",
    sortOrder: Number(row.sort_order || 0),
    manualOverride: Boolean(row.manual_override),
    overrideReason: row.override_reason || "",
    overrideBy: row.override_by || "",
    overrideAt: row.override_at || null,
    completedAt: row.completed_at || null,
    updatedAt: row.updated_at,
    createdAt: row.created_at,
  };
}

async function getTaskMilestoneProgress(projectId) {
  const result = await pool.query(
    `WITH production_totals AS (
       SELECT
         project_id,
         task_id,
         COALESCE(SUM(quantity), 0)::numeric AS done_quantity
       FROM task_production_entries
       WHERE project_id = $1
         AND status = 'confirmed'
       GROUP BY project_id, task_id
     )
     SELECT t.id,
            NULLIF(t.milestone_code, '') AS milestone_code,
            t.status,
            CASE WHEN COALESCE(t.task_kind, 'normal') = 'rework' THEN 0 ELSE t.weight END AS weight,
            COALESCE(t.baseline_volume, t.work_volume, 0)::numeric AS work_volume,
            COALESCE(p.done_quantity, 0)::numeric AS done_quantity
       FROM project_tasks t
       LEFT JOIN production_totals p ON p.project_id = t.project_id AND p.task_id = t.id
      WHERE t.project_id = $1`,
    [projectId],
  );
  const byMilestone = new Map();
  result.rows.forEach((row) => {
    // Đầu việc chưa gắn dòng kế hoạch nào thì chưa có mốc — gom riêng thay vì
    // dồn bừa vào một mốc, để nhìn ra ngay phần WBS còn chưa vào kế hoạch.
    const key = row.milestone_code || "CHUA_GAN_MOC";
    const planned = Number(row.work_volume || 0);
    const done = Number(row.done_quantity || 0);
    const progress = TASK_DONE_STATUSES.includes(row.status) ? 100 : (planned > 0 ? Math.min((done / planned) * 100, 100) : 0);
    const weight = Number(row.weight || 0);
    const bucket = byMilestone.get(key) || { weighted: 0, weight: 0, raw: 0, count: 0 };
    bucket.weighted += progress * weight;
    bucket.weight += weight;
    bucket.raw += progress;
    bucket.count += 1;
    byMilestone.set(key, bucket);
  });
  const progressMap = new Map();
  byMilestone.forEach((bucket, code) => {
    const progress = bucket.weight > 0 ? bucket.weighted / bucket.weight : bucket.raw / Math.max(bucket.count, 1);
    progressMap.set(code, { progress: Number(progress.toFixed(2)), taskCount: bucket.count, taskWeight: Number(bucket.weight.toFixed(2)) });
  });
  return progressMap;
}

/**
 * Đưa các mốc nghiệm thu từ kế hoạch thi công vào bảng mốc.
 *
 * Kế hoạch thi công thường có một giai đoạn "Bàn giao — nghiệm thu" gồm nhiều
 * dòng, mỗi dòng là một lô hồ sơ bàn giao riêng với ngày cam kết riêng. Đó là
 * những mốc nghiệm thu thật, nhưng chúng chỉ nằm trong bản lịch nên không hiện
 * trên bảng mốc lẫn Gantt — PM phải mở kế hoạch thi công mới thấy.
 *
 * Hàm này chép chúng sang `project_milestones` dưới dạng `checkpoint`, **trọng
 * số 0** để không đụng vào 100% trọng số của các mốc giai đoạn, và bật cờ
 * `acceptance_required`. Ngày cam kết lấy từ ngày kết thúc của dòng kế hoạch.
 */
async function syncAcceptanceMilestonesFromPlan(projectId, options = {}, actor = null) {
  const project = await getProjectRow(projectId);
  if (!project) return { error: "Không tìm thấy dự án" };

  const version = await pool.query(
    "SELECT id, version FROM construction_plan_versions WHERE project_id = $1 AND status = 'active' LIMIT 1",
    [projectId],
  );
  if (!version.rowCount) return { error: "Dự án chưa có kế hoạch thi công đang hiệu lực" };

  // Nhận diện dòng nghiệm thu: nằm trong giai đoạn có tên "bàn giao"/"nghiệm thu",
  // hoặc dòng con của giai đoạn đó. Cho phép truyền itemNos để chọn tay.
  const items = (await pool.query(
    `SELECT item_no, content, start_date, end_date, item_type, sort_order, milestone_stage
       FROM construction_plan_items WHERE version_id = $1 ORDER BY sort_order`,
    [version.rows[0].id],
  )).rows;

  const explicit = Array.isArray(options.itemNos) && options.itemNos.length
    ? new Set(options.itemNos.map((value) => String(value).trim()))
    : null;

  let acceptancePrefix = "";
  items.forEach((row) => {
    if (row.item_type !== "phase") return;
    if (/b[aà]n giao|nghi[eệ]m thu/i.test(String(row.content || ""))) {
      acceptancePrefix = String(row.item_no || "").trim();
    }
  });

  // Kế hoạch chuẩn hoá đã gắn sẵn cột Mốc — đọc thẳng ở đó, chính xác hơn hẳn
  // việc dò tên giai đoạn. Chỉ kế hoạch cũ (mốc trống) mới phải dò theo tên.
  const hasStages = items.some((row) => row.milestone_stage);

  const picked = items.filter((row) => {
    if (row.item_type === "phase") return false;
    if (!dateText(row.end_date)) return false;
    if (explicit) return explicit.has(String(row.item_no || "").trim());
    if (hasStages) return ["ACCEPTANCE", "MILESTONE"].includes(row.milestone_stage);
    if (!acceptancePrefix) return false;
    // Dòng con của giai đoạn bàn giao: "III" → "3.x", hoặc trùng tiền tố số.
    const romanToArabic = { I: "1", II: "2", III: "3", IV: "4", V: "5" };
    const head = romanToArabic[acceptancePrefix] || acceptancePrefix;
    return String(row.item_no || "").trim().startsWith(`${head}.`);
  });

  if (!picked.length) {
    return { error: 'Không tìm thấy dòng nghiệm thu nào. Kế hoạch cần có giai đoạn tên chứa "Bàn giao" hoặc "Nghiệm thu", hoặc truyền danh sách itemNos.' };
  }

  const existing = (await pool.query(
    "SELECT code, name, planned_date FROM project_milestones WHERE project_id = $1",
    [projectId],
  )).rows;
  const existingByCode = new Map(existing.map((row) => [row.code, row]));
  const maxSort = (await pool.query(
    "SELECT COALESCE(MAX(sort_order), 0) AS m FROM project_milestones WHERE project_id = $1",
    [projectId],
  )).rows[0].m;

  const created = [];
  const updated = [];
  let sort = Number(maxSort) + 10;
  for (const row of picked) {
    const itemNo = String(row.item_no || "").trim();
    const code = `NT_${itemNo.replace(/\./g, "_")}`.toUpperCase();
    const plannedDate = dateText(row.end_date);
    const name = String(row.content || "").replace(/^\s*[\d.]+\s*/, "").trim() || `Nghiệm thu ${itemNo}`;
    const prior = existingByCode.get(code);
    if (prior) {
      if (dateText(prior.planned_date) === plannedDate && prior.name === name) continue;
      await pool.query(
        `UPDATE project_milestones SET name = $3, planned_date = $4, start_date = $5, updated_at = NOW()
          WHERE project_id = $1 AND code = $2`,
        [projectId, code, name, plannedDate, dateText(row.start_date) || null],
      );
      updated.push({ code, name, plannedDate });
      continue;
    }
    await pool.query(
      `INSERT INTO project_milestones (
         id, project_id, code, name, weight, sort_order, status,
         start_date, end_date, planned_date, milestone_type, checkpoint_type, acceptance_required, note
       ) VALUES ($1,$2,$3,$4,0,$5,'todo',$6,$7,$7,'checkpoint','acceptance',TRUE,$8)`,
      [randomUUID(), projectId, code, name, sort,
       dateText(row.start_date) || null, plannedDate,
       `Lấy từ kế hoạch thi công V${version.rows[0].version}, dòng ${itemNo}`],
    );
    created.push({ code, name, plannedDate, itemNo });
    sort += 10;
  }

  await logAudit({
    actor,
    action: "project.acceptance-milestones.sync",
    entityType: "project_milestones",
    entityId: projectId,
    projectId,
    details: { planVersion: version.rows[0].version, created: created.length, updated: updated.length, codes: created.map((c) => c.code) },
  });

  return {
    planVersion: version.rows[0].version,
    acceptancePhase: acceptancePrefix,
    candidateCount: picked.length,
    created,
    updated,
    milestones: await listProjectMilestones(projectId),
  };
}

async function listProjectMilestones(projectId) {
  const [milestones, progressMap] = await Promise.all([
    pool.query("SELECT * FROM project_milestones WHERE project_id = $1 ORDER BY sort_order, created_at", [projectId]),
    getTaskMilestoneProgress(projectId),
  ]);
  return milestones.rows.map((row) => {
    const progress = progressMap.get(row.code) || { progress: row.status === "done" ? 100 : 0, taskCount: 0, taskWeight: 0 };
    const persistedStatus = String(row.status || "todo");
    const isCheckpoint = (row.milestone_type || "phase") === "checkpoint";
    const computedStatus = ["done", "completed", "blocked", "overdue"].includes(persistedStatus)
      ? persistedStatus
      : isCheckpoint
        ? (persistedStatus || "upcoming")
      : progress.progress > 0
        ? "doing"
        : persistedStatus === "doing" ? "doing" : "todo";
    return toApiMilestone({ ...row, status: computedStatus, progress: progress.progress, task_count: progress.taskCount, task_weight: progress.taskWeight });
  });
}

async function updateProjectMilestones(projectId, payload = {}, actor = null) {
  await ensureProjectOperationalDefaults(projectId);
  const items = Array.isArray(payload.items) ? payload.items : [];
  const existingResult = await pool.query("SELECT code, weight, milestone_type FROM project_milestones WHERE project_id = $1", [projectId]);
  const mergedWeights = new Map(existingResult.rows.map((row) => [String(row.code || ""), {
    weight: Number(row.weight || 0),
    milestoneType: row.milestone_type || "phase",
  }]));
  for (const item of items) {
    const code = String(item.code || "").trim().toUpperCase();
    if (!code) continue;
    const milestoneType = item.milestoneType || item.milestone_type || mergedWeights.get(code)?.milestoneType || "phase";
    const weight = milestoneType === "checkpoint" ? 0 : Number(item.weight ?? mergedWeights.get(code)?.weight ?? 0);
    if (!Number.isFinite(weight) || weight < 0 || weight > 100) {
      const error = new Error(`Trọng số milestone ${code} phải từ 0 đến 100`);
      error.statusCode = 400;
      throw error;
    }
    mergedWeights.set(code, { weight, milestoneType });
  }
  const totalWeight = [...mergedWeights.values()]
    .filter((value) => value.milestoneType !== "checkpoint")
    .reduce((sum, value) => sum + Number(value.weight || 0), 0);
  const hasPhaseUpdate = items.some((item) => (item.milestoneType || item.milestone_type || "phase") !== "checkpoint");
  if (items.length && hasPhaseUpdate && Math.abs(totalWeight - 100) > 0.5) {
    const error = new Error(`Tổng trọng số milestone phải bằng 100% (hiện tại ${Number(totalWeight.toFixed(2))}%)`);
    error.statusCode = 400;
    throw error;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const item of items) {
      const code = String(item.code || "").trim().toUpperCase();
      if (!code) continue;
      await client.query(
        `INSERT INTO project_milestones (
           id, project_id, code, name, weight, sort_order, status, start_date, end_date,
           milestone_type, checkpoint_type, planned_date, forecast_date, actual_date,
           target_progress, acceptance_required, owner_id, adjustment_reason, change_request_id,
           note, updated_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,NOW())
         ON CONFLICT (project_id, code) DO UPDATE
         SET name = EXCLUDED.name,
             weight = EXCLUDED.weight,
             sort_order = EXCLUDED.sort_order,
             status = EXCLUDED.status,
             start_date = EXCLUDED.start_date,
             end_date = EXCLUDED.end_date,
             milestone_type = EXCLUDED.milestone_type,
             checkpoint_type = EXCLUDED.checkpoint_type,
             planned_date = EXCLUDED.planned_date,
             forecast_date = EXCLUDED.forecast_date,
             actual_date = EXCLUDED.actual_date,
             target_progress = EXCLUDED.target_progress,
             acceptance_required = EXCLUDED.acceptance_required,
             owner_id = EXCLUDED.owner_id,
             adjustment_reason = EXCLUDED.adjustment_reason,
             change_request_id = EXCLUDED.change_request_id,
             note = EXCLUDED.note,
             completed_at = CASE
               WHEN EXCLUDED.status IN ('done','completed') AND project_milestones.completed_at IS NULL THEN NOW()
               WHEN EXCLUDED.status NOT IN ('done','completed') THEN NULL
               ELSE project_milestones.completed_at
             END,
             updated_at = NOW()`,
        [
          item.id || randomUUID(),
          projectId,
          code,
          String(item.name || code).trim(),
          (item.milestoneType || item.milestone_type) === "checkpoint" ? 0 : Number(item.weight || 0),
          Number(item.sortOrder || item.sort_order || 0),
          MILESTONE_STATUSES.includes(item.status) ? item.status : ((item.milestoneType || item.milestone_type) === "checkpoint" ? "upcoming" : "todo"),
          item.startDate || item.start_date || null,
          item.endDate || item.end_date || null,
          item.milestoneType || item.milestone_type || "phase",
          item.checkpointType || item.checkpoint_type || "",
          item.plannedDate || item.planned_date || item.endDate || item.end_date || null,
          item.forecastDate || item.forecast_date || null,
          item.actualDate || item.actual_date || null,
          Number(item.targetProgress ?? item.target_progress ?? 0),
          Boolean(item.acceptanceRequired ?? item.acceptance_required),
          item.ownerId || item.owner_id || "",
          item.adjustmentReason || item.adjustment_reason || "",
          item.changeRequestId || item.change_request_id || null,
          item.note || "",
        ],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  void actor;
  return listProjectMilestones(projectId);
}

async function getProjectOperationalFacts(projectId) {
  const [
    projectResult,
    taskResult,
    staffResult,
    estimateResult,
    costResult,
    attendanceResult,
    attendanceReviewResult,
    productionResult,
    registerResult,
    changesResult,
    acceptanceResult,
    companyAssets,
    externalEquipment,
    pendingShipments,
    progress,
    milestones,
    handbookDocuments,
  ] = await Promise.all([
    pool.query("SELECT * FROM projects WHERE id = $1", [projectId]),
    pool.query(
      `SELECT COUNT(*)::int AS task_count,
              COUNT(*) FILTER (WHERE status IN ('completed','accepted','done'))::int AS done_count,
              COUNT(*) FILTER (WHERE status = 'paused')::int AS paused_count,
              COUNT(*) FILTER (WHERE status NOT IN ('completed','accepted','done','cancelled') AND end_date < CURRENT_DATE)::int AS overdue_count,
              COUNT(*) FILTER (WHERE COALESCE(task_kind, 'normal') = 'rework' AND status NOT IN ('completed','accepted','done','cancelled'))::int AS open_rework_count,
              COALESCE(SUM(CASE WHEN COALESCE(task_kind, 'normal') = 'rework' THEN 0 ELSE weight END), 0)::numeric AS total_weight
         FROM project_tasks WHERE project_id = $1`,
      [projectId],
    ),
    pool.query(
      "SELECT COUNT(*) FILTER (WHERE status = 'active')::int AS active_count, COUNT(*)::int AS total_count FROM project_staff WHERE project_id = $1",
      [projectId],
    ),
    pool.query(
      `SELECT r.item_code, r.quantity, r.unit_price, r.amount, r.payload, r.version_id,
              (SELECT COALESCE(json_agg(json_build_object('id', v.id, 'isActive', v.is_active) ORDER BY v.sort_order, v.created_at, v.id), '[]'::json)
                 FROM project_estimate_versions v WHERE v.project_id = $1) AS versions,
              (SELECT s.state->>'activeEstimateVersionId' FROM project_cost_state s WHERE s.project_id = $1) AS active_version_id
         FROM project_estimate_rows r WHERE r.project_id = $1 ORDER BY r.sort_order, r.id`,
      [projectId],
    ),
    pool.query(
      `SELECT COALESCE(SUM(amount), 0)::numeric AS total
         FROM project_cost_records
        WHERE project_id = $1
          AND (
            status IN ('approved','admin_approved','paid','done')
            OR (cost_type = 'equipment' AND payload->>'source' = 'external_equipment' AND amount > 0)
          )`,
      [projectId],
    ),
    pool.query(
      "SELECT COUNT(*)::int AS row_count, MAX(work_date) AS latest_date FROM attendance_entries WHERE project_id = $1 AND COALESCE(source, 'attendance') <> 'progress_update'",
      [projectId],
    ),
    pool.query(
      `SELECT work_date,
              COUNT(*)::int AS attendance_rows,
              COUNT(*) FILTER (WHERE pm_approval_status = 'pm_approved')::int AS approved_rows,
              COUNT(*) FILTER (WHERE pm_approval_status = 'rejected')::int AS rejected_rows,
              COUNT(*) FILTER (
                WHERE api_check_status IN ('missing_api','missing-api','api-invalid','missing-excel')
              )::int AS missing_count,
              COUNT(*) FILTER (WHERE api_check_status = 'hour-diff')::int AS mismatch_count,
              COUNT(*) FILTER (WHERE attendance_type LIKE '%.OT')::int AS ot_count,
              COUNT(*) FILTER (WHERE api_check_status = 'api-exempt')::int AS exempt_count,
              COUNT(*) FILTER (WHERE trim(COALESCE(approval_reason, '')) <> '')::int AS compare_reason_count
         FROM attendance_entries
        WHERE project_id = $1
          AND COALESCE(source, 'attendance') <> 'progress_update'
        GROUP BY work_date
        ORDER BY work_date DESC`,
      [projectId],
    ),
    pool.query(
      `SELECT COUNT(*)::int AS row_count,
              COUNT(*) FILTER (WHERE status = 'draft')::int AS draft_count,
              MAX(work_date) AS latest_date,
              COALESCE(SUM(quantity) FILTER (WHERE status = 'confirmed'), 0)::numeric AS confirmed_quantity,
              COALESCE(SUM(quantity) FILTER (WHERE work_date = CURRENT_DATE AND status = 'confirmed'), 0)::numeric AS produced_today
         FROM task_production_entries
        WHERE project_id = $1`,
      [projectId],
    ),
    pool.query(
      `SELECT COUNT(*) FILTER (WHERE item_type IN ('risk','issue') AND status NOT IN ('closed','done','resolved'))::int AS open_count,
              COUNT(*) FILTER (WHERE item_type IN ('risk','issue') AND status NOT IN ('closed','done','resolved') AND due_date < CURRENT_DATE)::int AS overdue_count
         FROM project_register_items
        WHERE project_id = $1`,
      [projectId],
    ),
    pool.query(
      "SELECT COUNT(*) FILTER (WHERE status = 'submitted')::int AS pending_count FROM project_change_requests WHERE project_id = $1",
      [projectId],
    ),
    pool.query(
      `SELECT COALESCE(SUM(rejected_volume) FILTER (WHERE rework_task_id IS NULL), 0)::numeric AS rejected_without_rework,
              COUNT(DISTINCT acceptance_id) FILTER (WHERE accepted_volume < submitted_volume)::int AS pending_count
         FROM project_acceptance_items
        WHERE project_id = $1`,
      [projectId],
    ),
    listAssets({ projectId }),
    listExternalEquipment(projectId),
    listProjectPendingShipments(projectId),
    getProjectProgressValue(projectId),
    listProjectMilestones(projectId),
    listHandbookDocuments({ scope: "handbook", effectiveOnly: true }),
  ]);
  const project = projectResult.rows[0];
  const tasks = taskResult.rows[0] || {};
  const staff = staffResult.rows[0] || {};
  const attendance = attendanceResult.rows[0] || {};
  const production = productionResult.rows[0] || {};
  const register = registerResult.rows[0] || {};
  const changes = changesResult.rows[0] || {};
  const acceptance = acceptanceResult.rows[0] || {};
  const latestAttendanceDate = dateText(attendance.latest_date);
  const latestProductionDate = dateText(production.latest_date);
  const reviewRows = attendanceReviewResult.rows || [];
  const dailyReviews = reviewRows.map(toApiAttendanceDailyReview);
  const attendanceDailyReviewCount = dailyReviews.length;
  const attendanceApprovedDayCount = dailyReviews.filter((row) => row.status === "pm_approved").length;
  const attendancePendingApprovalDayCount = dailyReviews.filter((row) => !["pm_approved", "rejected"].includes(row.status)).length;
  const attendanceRejectedDayCount = dailyReviews.filter((row) => row.status === "rejected").length;
  const actionableDailyReviews = dailyReviews.filter((row) => row.status !== "pm_approved");
  const attendanceReviewIssueCount = actionableDailyReviews.reduce((sum, row) => sum + row.issueCount, 0);
  const attendanceReviewUnresolvedIssueCount = actionableDailyReviews.reduce((sum, row) => sum + row.unresolvedIssueCount, 0);
  const attendanceReviewOtCount = actionableDailyReviews.reduce((sum, row) => sum + row.otCount, 0);
  const attendanceReviewExemptCount = actionableDailyReviews.reduce((sum, row) => sum + row.exemptCount, 0);
  const attendanceReviewApproved = Number(attendance.row_count || 0) > 0
    && attendancePendingApprovalDayCount === 0
    && attendanceRejectedDayCount === 0;
  const today = new Date(todayInVietnam());
  const start = project?.start_date ? new Date(dateText(project.start_date)) : null;
  const daysSinceStart = start ? Math.floor((today - start) / 86400000) : 0;
  const hasPmAccount = await projectHasPmAccount(project);
  const pendingOver24h = pendingShipments.filter((shipment) => {
    const dispatched = shipment.dispatchedAt ? new Date(shipment.dispatchedAt) : null;
    return dispatched && (Date.now() - dispatched.getTime()) / 3600000 > 24;
  });
  const companyIssueCount = companyAssets.filter((asset) => ["BROKEN", "REPAIR"].includes(asset.status)).length;
  const externalIssueCount = externalEquipment.filter((item) => isOverdue(item.expectedReturnDate) && !item.actualReturnDate && !["RETURNED", "CONVERTED", "CANCELLED"].includes(item.status)).length;
  const externalReturnSoonCount = externalEquipment.filter((item) => (
    isDueSoon(item.expectedReturnDate, 7)
    && !item.actualReturnDate
    && !isOverdue(item.expectedReturnDate)
    && !["RETURNED", "CONVERTED", "CANCELLED"].includes(item.status)
  )).length;
  const pendingShipmentItemCount = pendingShipments.reduce(
    (sum, shipment) => sum + (shipment.items || []).filter((item) => !item.receivedFlag).length,
    0,
  );
  const receivedShipmentItemCount = pendingShipments.reduce(
    (sum, shipment) => sum + (shipment.items || []).filter((item) => item.receivedFlag).length,
    0,
  );
  const currentMilestone = getCurrentProjectMilestone(milestones);
  const currentMilestoneCode = currentMilestone?.code || "";
  const handbookMilestoneDocumentCount = handbookDocuments.filter((doc) => currentMilestoneCode && doc.milestoneCode === currentMilestoneCode).length;
  const handbookCommonDocumentCount = handbookDocuments.filter((doc) => !doc.milestoneCode).length;
  const handbookSuggestionCount = handbookMilestoneDocumentCount + handbookCommonDocumentCount;
  const handbookCoverage = buildHandbookCoverage(handbookDocuments, currentMilestoneCode);

  // Dữ kiện cho nhóm cảnh báo quản trị mới (công đoạn, năng suất).
  const [deliveryMetricsSource, dependenciesSource, taskRowsSource, holidaySetSource, productionTotalsSource, planWbsCheckSource] = await Promise.all([
    loadOptionalProjectSource("deliveryMetrics", () => getProjectDeliveryMetrics(projectId), null),
    loadOptionalProjectSource("dependencies", () => listTaskDependencies(projectId), []),
    loadOptionalProjectSource("tasks", () => listProjectTasks(projectId), []),
    loadOptionalProjectSource("holidays", () => getNonWorkingDaySet(), new Set()),
    loadOptionalProjectSource("production", () => getProductionDailyTotals(projectId), []),
    loadOptionalProjectSource("planWbsCheck", () => getPlanWbsReconciliation(projectId), null),
  ]);
  const deliveryMetrics = deliveryMetricsSource.value;
  const dependencies = dependenciesSource.value;
  const taskRows = taskRowsSource.value;
  const holidaySet = holidaySetSource.value;
  const productionTotals = productionTotalsSource.value;
  const planWbsCheck = planWbsCheckSource.value;
  // `today` (Date) đã được khai báo ở trên cho daysSinceStart — dùng tên khác.
  const todayText = todayInVietnam();
  const lateStartTasks = taskRows
    .filter((task) => task.taskKind === "normal"
      && ["planned", "ready"].includes(task.status)
      && task.startDate && task.startDate < todayText
      && Number(task.confirmedProducedQuantity || 0) <= 0)
    .map((task) => ({
      taskId: task.id,
      name: task.workType || task.workContent || "",
      lateDays: countBillableDays(task.startDate, todayText, holidaySet),
      weight: Number(task.weight || 0),
    }))
    .sort((a, b) => b.lateDays - a.lateDays);
  const stageForecast = forecastByStage(taskRows, productionTotals, dependencies, { today: todayText, holidaySet });
  // Sản lượng kế hoạch: chỉ tính đầu mục WBS thật (bỏ việc ngoài, việc làm lại,
  // việc đã huỷ) vì chỉ nhóm này mới cần khối lượng + đơn vị để quy đổi ngày công.
  const wbsTasks = taskRows.filter((task) => (task.taskKind || "normal") === "normal" && task.status !== "cancelled");
  const tasksMissingVolume = wbsTasks.filter((task) => !(Number(task.workVolume || 0) > 0));
  const tasksMissingUnit = wbsTasks.filter((task) => !String(task.volumeUnit || "").trim());
  const milestonesWithWeight = milestones.filter((item) => Number(item.weight || 0) > 0);
  const milestonesWithoutTasks = milestonesWithWeight.filter((item) => !Number(item.taskCount || 0));
  const leaderEndDate = dateText(project?.leader_end_date);
  const projectEndDate = dateText(project?.end_date);
  const leaderGapDays = leaderEndDate && projectEndDate && leaderEndDate < projectEndDate
    ? Math.round((utcDate(projectEndDate) - utcDate(leaderEndDate)) / 86400000)
    : 0;

  return {
    project,
    progress,
    deliveryMetrics,
    deliveryMetricsError: deliveryMetricsSource.error,
    planWbsCheck,
    lateStartTasks,
    stageBacklogs: stageForecast.backlogs || [],
    stageForecast,
    leaderGapDays,
    milestoneCoverageGap: milestonesWithoutTasks.length,
    milestoneWeightWithoutTasks: Number(milestonesWithoutTasks.reduce((sum, item) => sum + Number(item.weight || 0), 0).toFixed(2)),
    taskCount: Number(tasks.task_count || 0),
    doneTaskCount: Number(tasks.done_count || 0),
    pausedTaskCount: Number(tasks.paused_count || 0),
    overdueTaskCount: Number(tasks.overdue_count || 0),
    openReworkCount: Number(tasks.open_rework_count || 0),
    totalTaskWeight: Number(tasks.total_weight || 0),
    wbsTaskCount: wbsTasks.length,
    tasksMissingVolumeCount: tasksMissingVolume.length,
    tasksMissingUnitCount: tasksMissingUnit.length,
    plannedVolumeTaskCount: wbsTasks.length - tasksMissingVolume.length,
    activeStaffCount: Number(staff.active_count || 0),
    staffCount: Number(staff.total_count || 0),
    estimateTotal: calculateEstimateRowsTotal(selectActiveEstimateRows(
      estimateResult.rows,
      estimateResult.rows[0]?.versions || [],
      estimateResult.rows[0]?.active_version_id || "",
    )),
    approvedCostTotal: Number(costResult.rows[0]?.total || 0),
    attendanceRows: Number(attendance.row_count || 0),
    latestAttendanceDate,
    attendanceReviewApproved,
    attendanceDailyReviewCount,
    attendanceApprovedDayCount,
    attendancePendingApprovalDayCount,
    attendanceRejectedDayCount,
    attendanceReviewIssueCount,
    attendanceReviewUnresolvedIssueCount,
    attendanceReviewOtCount,
    attendanceReviewExemptCount,
    productionRows: Number(production.row_count || 0),
    productionDraftCount: Number(production.draft_count || 0),
    latestProductionDate,
    confirmedProductionQuantity: Number(production.confirmed_quantity || 0),
    producedToday: Number(production.produced_today || 0),
    openRiskIssueCount: Number(register.open_count || 0),
    overdueRiskIssueCount: Number(register.overdue_count || 0),
    pendingChangeCount: Number(changes.pending_count || 0),
    rejectedWithoutReworkVolume: Number(acceptance.rejected_without_rework || 0),
    pendingAcceptanceCount: Number(acceptance.pending_count || 0),
    daysSinceStart,
    hasPmAccount,
    companyAssetCount: companyAssets.length,
    externalEquipmentCount: externalEquipment.reduce((sum, item) => sum + Number(item.quantity || 1), 0),
    pendingShipmentCount: pendingShipments.length,
    pendingShipmentItemCount,
    receivedShipmentItemCount,
    pendingOver24hCount: pendingOver24h.length,
    companyIssueCount,
    externalIssueCount,
    externalReturnSoonCount,
    currentMilestoneCode,
    currentMilestoneName: currentMilestone?.name || "",
    handbookSuggestionCount,
    handbookMilestoneDocumentCount,
    handbookCommonDocumentCount,
    handbookMissingCategories: handbookCoverage.missingCategories,
    handbookHasMilestoneScopedDocs: handbookCoverage.hasMilestoneScopedDocs,
    handbookCoverage,
    equipmentCounts: {
      company: companyAssets.length,
      external: externalEquipment.reduce((sum, item) => sum + Number(item.quantity || 1), 0),
      pendingShipments: pendingShipments.length,
      pendingItems: pendingShipmentItemCount,
      inTransitItems: pendingShipmentItemCount,
      receivedItems: receivedShipmentItemCount,
      issues: companyIssueCount + externalIssueCount,
      returnSoon: externalReturnSoonCount,
    },
  };
}

async function refreshProjectChecklist(projectId, facts = null) {
  const data = facts || await getProjectOperationalFacts(projectId);
  const project = data.project || {};
  const statusByCode = projectChecklistStatusByFacts(data);
  for (const [code, status] of Object.entries(statusByCode)) {
    await pool.query(
      `UPDATE project_checklist_items
          SET status = $3,
              completed_at = CASE WHEN $3 = 'done' AND completed_at IS NULL THEN NOW() WHEN $3 <> 'done' THEN NULL ELSE completed_at END,
              updated_at = NOW()
        WHERE project_id = $1 AND code = $2 AND manual_override IS NOT TRUE`,
      [projectId, code, status],
    );
  }
}

function projectChecklistStatusByFacts(data = {}) {
  const project = data.project || {};
  return {
    PROJECT_CONFIG: project.project_code ? "done" : "pending",
    STAFF: data.activeStaffCount > 0 ? "done" : "pending",
    TASKS: data.taskCount > 0 && Math.abs(data.totalTaskWeight - 100) <= 0.5 ? "done" : (data.taskCount > 0 ? "doing" : "pending"),
    EQUIPMENT: data.companyAssetCount + data.externalEquipmentCount > 0 ? "done" : (data.pendingShipmentCount > 0 ? "doing" : "pending"),
    // Đủ đầu mục vẫn chưa đủ dùng: thiếu khối lượng/đơn vị thì mọi chỉ số năng
    // suất và giá thành đều bằng 0, nên tách thành mục riêng thay vì gộp vào TASKS.
    VOLUME: data.wbsTaskCount > 0 && data.tasksMissingVolumeCount === 0 && data.tasksMissingUnitCount === 0
      ? "done"
      : (data.plannedVolumeTaskCount > 0 ? "doing" : "pending"),
    ATTENDANCE_PLAN: data.attendanceApprovedDayCount > 0 ? "done" : (data.attendanceRows > 0 ? "doing" : "pending"),
    PRODUCTION: data.confirmedProductionQuantity > 0 && data.productionDraftCount === 0
      ? "done"
      : (data.productionRows > 0 ? "doing" : "pending"),
    ESTIMATE: data.estimateTotal > 0 ? "done" : "pending",
  };
}

// Chuỗi số liệu hiển thị kèm từng mục để người xem biết vì sao mục đó chưa xong,
// thay vì chỉ thấy dấu "!" mà không rõ còn thiếu bao nhiêu.
function projectChecklistEvidenceByFacts(data = {}) {
  const project = data.project || {};
  const vndText = (value) => `${Math.round(Number(value || 0)).toLocaleString("vi-VN")} đ`;
  const missingConfig = [
    project.project_code ? "" : "mã dự án",
  ].filter(Boolean);
  const volumeGaps = [
    data.tasksMissingVolumeCount > 0 ? `${data.tasksMissingVolumeCount} đầu mục chưa có khối lượng` : "",
    data.tasksMissingUnitCount > 0 ? `${data.tasksMissingUnitCount} đầu mục chưa có đơn vị tính` : "",
  ].filter(Boolean);
  return {
    PROJECT_CONFIG: missingConfig.length ? `Còn thiếu: ${missingConfig.join(", ")}.` : "Đã có mã dự án; PM và Leader là thông tin phân công tùy chọn.",
    STAFF: `${Number(data.activeStaffCount || 0)} nhân sự đang tham gia.`,
    TASKS: `${Number(data.taskCount || 0)} đầu mục · tổng tỉ trọng ${Number(Number(data.totalTaskWeight || 0).toFixed(2))}%/100%.`,
    VOLUME: data.wbsTaskCount > 0
      ? (volumeGaps.length
        ? `${volumeGaps.join(" · ")} (trên ${data.wbsTaskCount} đầu mục WBS).`
        : `Đủ khối lượng và đơn vị tính cho ${data.wbsTaskCount} đầu mục WBS.`)
      : "Chưa có đầu mục WBS để khai báo khối lượng.",
    EQUIPMENT: `${Number(data.companyAssetCount || 0)} thiết bị công ty · ${Number(data.externalEquipmentCount || 0)} thiết bị thuê/mượn · ${Number(data.pendingShipmentCount || 0)} phiếu đang chuyển.`,
    ATTENDANCE_PLAN: `${Number(data.attendanceApprovedDayCount || 0)} ngày công đã duyệt / ${Number(data.attendanceRows || 0)} dòng chấm công.`,
    PRODUCTION: `Sản lượng đã xác nhận ${Number(Number(data.confirmedProductionQuantity || 0).toFixed(2))}${
      data.productionDraftCount > 0 ? ` · còn ${data.productionDraftCount} dòng nháp chờ duyệt` : ""
    }.`,
    ESTIMATE: `Dự toán ${vndText(data.estimateTotal)} · chi phí đã duyệt ${vndText(data.approvedCostTotal)}.`,
  };
}

async function listProjectChecklist(projectId, facts = null) {
  const result = await pool.query(
    "SELECT * FROM project_checklist_items WHERE project_id = $1 ORDER BY sort_order, created_at",
    [projectId],
  );
  const statusByCode = facts ? projectChecklistStatusByFacts(facts) : null;
  const evidenceByCode = facts ? projectChecklistEvidenceByFacts(facts) : null;
  return result.rows.map((row) => {
    const evidence = evidenceByCode?.[row.code] || "";
    if (!statusByCode || row.manual_override === true || !statusByCode[row.code]) {
      return { ...toApiChecklistItem(row), evidence };
    }
    const status = statusByCode[row.code];
    return {
      ...toApiChecklistItem({
        ...row,
        status,
        completed_at: status === "done" ? (row.completed_at || null) : null,
      }),
      evidence,
    };
  });
}

async function updateProjectChecklistItem(projectId, itemId, payload = {}, actor = null) {
  await ensureProjectOperationalDefaults(projectId);
  if (payload.manualOverride === false) {
    const cleared = await pool.query(
      `UPDATE project_checklist_items
          SET manual_override = FALSE,
              override_reason = '',
              override_by = '',
              override_at = NULL,
              updated_at = NOW()
        WHERE project_id = $1 AND id = $2
        RETURNING *`,
      [projectId, itemId],
    );
    if (!cleared.rows[0]) return null;
    await refreshProjectChecklist(projectId);
    const refreshed = await pool.query("SELECT * FROM project_checklist_items WHERE project_id = $1 AND id = $2", [projectId, itemId]);
    return refreshed.rows[0] ? toApiChecklistItem(refreshed.rows[0]) : null;
  }
  if (!["pending", "doing", "done", "blocked"].includes(payload.status)) {
    const error = new Error("Trạng thái checklist không hợp lệ.");
    error.statusCode = 400;
    throw error;
  }
  const status = payload.status;
  const reason = requireReason(payload, "ghi đè checklist thủ công");
  const actorName = actor?.full_name || actor?.username || "";
  const result = await pool.query(
    `UPDATE project_checklist_items
        SET status = $3,
            completed_at = CASE WHEN $3 = 'done' THEN COALESCE(completed_at, NOW()) ELSE NULL END,
            manual_override = TRUE,
            override_reason = $4,
            override_by = $5,
            override_at = NOW(),
            updated_at = NOW()
      WHERE project_id = $1 AND id = $2
      RETURNING *`,
    [projectId, itemId, status, reason, actorName],
  );
  return result.rows[0] ? toApiChecklistItem(result.rows[0]) : null;
}

// Dự án "có PM có tài khoản" theo đúng quy tắc phân quyền (isAssignedManager):
// đã gắn manager_user_id, hoặc dự án cũ ghi PM bằng chữ khớp một tài khoản PM đang hoạt động.
async function projectHasPmAccount(project) {
  if (!project) return false;
  if (project.manager_user_id || project.managerUserId) return true;
  if (!String(project.manager || "").trim()) return false;
  const users = await pool.query(
    "SELECT id, username, employee_code, full_name, email, role_key, status FROM identity_users WHERE role_key = 'project-manager' AND status = 'active'",
  );
  return users.rows.some((user) => isAssignedManager(project, user, actorMatchesText(user, project.manager || "")));
}

function buildProjectHealthAlerts(facts) {
  const alerts = [];
  const project = facts.project || {};
  const add = (type, severity, title, message, actionTab = "overview") => {
    alerts.push({ type, severity, title, message, actionTab, projectId: project.id, projectName: project.name || "" });
  };
  if (!project.project_code) add("PROJECT_CONFIG_MISSING", "HIGH", "Thiếu cấu hình dự án", "Dự án cần mã dự án trước khi vận hành.", "config");
  // UAT 14/10 — VĐ5: dự án đang chạy không có PM là tài khoản thì bước duyệt PM không có người.
  const projectRunning = !["planned", "completed", "cancelled", "paused"].includes(project.status) && !project.completed;
  if (projectRunning && !(facts.hasPmAccount ?? Boolean(project.manager_user_id))) add("PROJECT_CONFIG_NO_PM", "HIGH", "Chưa có PM có tài khoản", `PM đang ghi là "${project.manager || "Chưa phân công"}" nhưng chưa gắn tài khoản. Hồ sơ chờ PM duyệt sẽ do BLĐ/Admin duyệt thay. Chọn PM trong Sửa thông tin dự án.`, "overview");
  // VĐ4: quá ngày kết thúc mà vẫn "đang thực hiện" → buộc chốt gia hạn / tạm dừng / đóng.
  const endText = dateText(project.end_date);
  if (projectRunning && endText && endText < todayInVietnam()) {
    const lateDays = Math.round((Date.parse(`${todayInVietnam()}T00:00:00Z`) - Date.parse(`${endText}T00:00:00Z`)) / 86400000);
    add("PROJECT_CONFIG_OVERDUE_UNRESOLVED", "HIGH", "Quá hạn chưa chốt", `Đã quá ngày kết thúc ${lateDays} ngày (${endText}). PM chốt gia hạn (kèm kéo dài hồ sơ lương), tạm dừng hoặc đóng dự án.`, "overview");
    alerts[alerts.length - 1].lateDays = lateDays;
  }
  if (!facts.activeStaffCount) add("STAFF_MISSING", "HIGH", "Chưa có nhân sự", "Bổ sung nhân sự trước khi giao việc hoặc chấm công.", "staff");
  if (!facts.taskCount) add("TASKS_MISSING", "HIGH", "Chưa có WBS/công việc", "Tạo công việc theo milestone để tính tiến độ tự động.", "tasks");
  if (facts.taskCount && Math.abs(facts.totalTaskWeight - 100) > 0.5) add("TASK_WEIGHT_INVALID", "MEDIUM", "Tỉ trọng chưa đủ 100%", `Tổng tỉ trọng hiện là ${Number(facts.totalTaskWeight.toFixed(2))}%.`, "tasks");
  if (!facts.companyAssetCount && !facts.externalEquipmentCount && !facts.pendingShipmentCount) add("EQUIPMENT_MISSING", "MEDIUM", "Chưa có thiết bị", "Cần cấp thiết bị công ty hoặc khai báo thuê/mượn cho dự án.", "equipment");
  if (facts.pendingOver24hCount) add("SHIPMENT_PENDING", "HIGH", "Phiếu chuyển chờ nhận quá lâu", `${facts.pendingOver24hCount} phiếu đã xuất hơn 24 giờ chưa nhận.`, "equipment");
  if (facts.companyIssueCount + facts.externalIssueCount) add("EQUIPMENT_ISSUE", "HIGH", "Thiết bị cần xử lý", `${facts.companyIssueCount + facts.externalIssueCount} thiết bị lỗi, bảo trì hoặc quá hạn trả.`, "equipment");
  if (facts.externalReturnSoonCount) add("EQUIPMENT_RETURN_SOON", "MEDIUM", "Thiết bị thuê/mượn sắp đến hạn trả", `${facts.externalReturnSoonCount} thiết bị thuê/mượn cần gia hạn hoặc trả trong 7 ngày.`, "equipment");
  if (facts.overdueTaskCount) add("TASK_OVERDUE", "HIGH", "Công việc quá hạn", `${facts.overdueTaskCount} công việc chưa hoàn thành đã quá hạn.`, "tasks");
  if (facts.progress <= 0 && facts.daysSinceStart >= 3 && !["planned", "completed"].includes(project.status)) add("PROGRESS_STALLED", "MEDIUM", "Tiến độ 0% sau khi đã chạy", "Dự án đã qua ngày bắt đầu nhưng chưa có sản lượng xác nhận.", "production");
  if (!facts.producedToday && facts.daysSinceStart >= 1 && !["planned", "completed"].includes(project.status)) add("PRODUCTION_MISSING_TODAY", "MEDIUM", "Chưa có sản lượng hôm nay", "Sổ sản lượng chưa có dòng confirmed trong ngày làm việc hiện tại.", "production");
  if (facts.productionDraftCount > 0 && !["planned", "completed"].includes(project.status)) add("PRODUCTION_CONFIRM_PENDING", "HIGH", "Sản lượng chờ Leader xác nhận", `${facts.productionDraftCount} dòng sản lượng đang ở trạng thái nháp.`, "production");
  if (facts.openReworkCount > 0) add("REWORK_OPEN", "MEDIUM", "Còn việc làm lại đang mở", `${facts.openReworkCount} việc làm lại chưa hoàn thành.`, "acceptance");
  if (facts.rejectedWithoutReworkVolume > 0) add("REJECTED_WITHOUT_REWORK", "HIGH", "Khối lượng không đạt chưa tạo làm lại", `${Number(facts.rejectedWithoutReworkVolume.toFixed?.(2) || facts.rejectedWithoutReworkVolume)} khối lượng không đạt chưa có task làm lại.`, "acceptance");
  if (facts.pendingAcceptanceCount > 0) add("ACCEPTANCE_PENDING", "MEDIUM", "Nghiệm thu còn tồn", `${facts.pendingAcceptanceCount} đợt/dòng nghiệm thu chưa hoàn tất.`, "acceptance");
  if (facts.overdueRiskIssueCount > 0) add("RAID_OVERDUE", "HIGH", "Risk/Issue quá hạn", `${facts.overdueRiskIssueCount} risk/issue quá hạn xử lý.`, "risk");
  if (facts.pendingChangeCount > 0) add("CHANGE_PENDING", "MEDIUM", "Change Request chờ duyệt", `${facts.pendingChangeCount} Change Request đang chờ BLĐ/Admin duyệt.`, "risk");
  if (!facts.attendanceRows && facts.daysSinceStart >= 1 && !["planned", "completed"].includes(project.status)) add("ATTENDANCE_MISSING", "MEDIUM", "Chưa có chấm công", "Dự án đang chạy nhưng chưa có dòng chấm công.", "attendance");
  if (facts.attendanceRejectedDayCount > 0 && !["planned", "completed"].includes(project.status)) add("ATTENDANCE_DAILY_REJECTED", "HIGH", "Ngày công bị PM từ chối", `${facts.attendanceRejectedDayCount} ngày chấm công bị từ chối, cần chỉnh lại trước khi chia sẻ HCNS.`, "attendance");
  if (facts.attendanceReviewUnresolvedIssueCount > 0 && !["planned", "completed"].includes(project.status)) add("ATTENDANCE_DAILY_UNRESOLVED", "HIGH", "Chấm công thiếu lý do xác nhận", `${facts.attendanceReviewUnresolvedIssueCount} lỗi thiếu/lệch API-Excel chưa có lý do xác nhận.`, "attendance");
  else if (facts.attendanceReviewIssueCount > 0 && !["planned", "completed"].includes(project.status)) add("ATTENDANCE_DAILY_ISSUES", "MEDIUM", "Chấm công có lệch đã giải trình", `${facts.attendanceReviewIssueCount} dòng thiếu hoặc lệch giờ đang chờ PM duyệt theo ngày.`, "attendance");
  if (facts.attendancePendingApprovalDayCount > 0 && !["planned", "completed"].includes(project.status)) add("ATTENDANCE_DAILY_PM_PENDING", "MEDIUM", "Chấm công ngày chờ PM duyệt", `${facts.attendancePendingApprovalDayCount} ngày có dữ liệu công chưa được PM duyệt để chia sẻ cho HCNS.`, "attendance");
  if (!facts.handbookSuggestionCount && !["completed"].includes(project.status)) add("HANDBOOK_MISSING", "LOW", "Chưa có biểu mẫu theo giai đoạn", `Milestone ${facts.currentMilestoneName || facts.currentMilestoneCode || "hiện tại"} chưa có tài liệu Sổ tay hiệu lực hoặc tài liệu dùng chung.`, "overview");
  else if ((facts.handbookMissingCategories || []).length && !["completed"].includes(project.status)) add("HANDBOOK_COVERAGE_GAP", "LOW", "Sổ tay thiếu nhóm tài liệu", `Milestone hiện tại còn thiếu ${facts.handbookMissingCategories.join(", ")} trong thư viện thao tác.`, "overview");
  if (!facts.estimateTotal) add("ESTIMATE_MISSING", "MEDIUM", "Chưa nhập dự toán", "Cần nhập dự toán để kiểm soát chi phí vượt ngân sách.", "cost");
  if (facts.estimateTotal > 0 && facts.approvedCostTotal > facts.estimateTotal) add("COST_OVER_ESTIMATE", "HIGH", "Chi phí vượt dự toán", `Chi phí duyệt ${facts.approvedCostTotal} đã vượt dự toán ${facts.estimateTotal}.`, "cost");

  const running = !["planned", "completed", "cancelled"].includes(project.status);

  // --- Kế hoạch thi công và danh mục đầu việc trỏ lệch nhau ---
  //
  // Đầu việc không có dòng kế hoạch, hoặc dòng kế hoạch trỏ vào một cái tên
  // không tồn tại, đều làm đầu việc đó biến mất khỏi mọi màn đọc theo kế hoạch.
  // Việc sửa nằm ở tab Kế hoạch nên alert trỏ thẳng sang đó.
  const planCheck = facts.planWbsCheck;
  if (planCheck?.hasPlan && running && planCheck.fixes?.length) {
    const missingRows = planCheck.tasksWithoutPlan || [];
    const unlinkedRows = planCheck.unlinked || [];
    const parts = [];
    if (missingRows.length) {
      const worst = [...missingRows].sort((a, b) => Number(b.weight || 0) - Number(a.weight || 0))[0];
      parts.push(`Đầu việc "${worst.taskName}" (${Number(worst.weight || 0).toLocaleString("vi-VN")}% trọng số) không có dòng nào trong kế hoạch V${planCheck.planVersion}${missingRows.length > 1 ? `, cùng ${missingRows.length - 1} đầu việc khác` : ""}`);
    }
    if (unlinkedRows.length) parts.push(`${unlinkedRows.length} dòng kế hoạch trỏ sai tên đầu việc`);
    if (planCheck.mismatches?.length) parts.push(`${planCheck.mismatches.length} đầu việc lệch ngày so với kế hoạch`);
    add("PLAN_WBS_OUT_OF_SYNC",
      missingRows.length || unlinkedRows.length ? "HIGH" : "MEDIUM",
      "Kế hoạch và danh mục đầu việc chưa khớp",
      `${parts.join("; ")}.`, "timeline");
  }

  // --- Công việc quá ngày bắt đầu mà chưa khởi động ---
  if (facts.lateStartTasks?.length && running) {
    const worst = facts.lateStartTasks[0];
    add("TASK_LATE_START", "HIGH", "Công việc quá hạn khởi động",
      `${facts.lateStartTasks.length} công việc đã qua ngày bắt đầu mà chưa chạy — chậm nhất là "${worst.name}" trễ ${worst.lateDays} ngày, chiếm ${worst.weight}% trọng số.`, "tasks");
  }

  // --- Tồn kho giữa hai công đoạn nối tiếp ---
  (facts.stageBacklogs || []).forEach((backlog) => {
    if (!running) return;
    if (!backlog.successorStarted) {
      add("STAGE_BACKLOG_BLOCKED", "HIGH", "Công đoạn sau chưa chạy, tồn kho đang tích",
        `"${backlog.fromName}" đã làm ${Math.round(backlog.waitingVolume).toLocaleString("vi-VN")} đơn vị nhưng "${backlog.toName}" chưa xử lý đơn vị nào.`, "tasks");
    }
  });

  // --- Năng suất dưới định mức ---
  const productivity = facts.deliveryMetrics?.productivity;
  if (productivity && running && productivity.targetAttainment !== null && productivity.daysMeasured >= 3) {
    if (productivity.targetAttainment < 80) {
      // ratePerManDay là null khi dự án chưa cấu hình hệ số quy đổi đầu ra giao hàng
      // (deliveryOutputFactor) — không có gì để quy đổi ra đơn vị/công. Trước đây
      // dùng `?.` trên giá trị null nên câu hiện "Đạt undefined / công..." thay vì
      // báo rõ lý do thiếu số liệu.
      const rateText = productivity.ratePerManDay != null && productivity.targetRate != null
        ? `Đạt ${productivity.ratePerManDay.toLocaleString("vi-VN")} / công so với định mức ${productivity.targetRate.toLocaleString("vi-VN")} — chỉ ${productivity.targetAttainment}%.`
        : `Hiệu suất chỉ đạt ${productivity.targetAttainment}% định mức (chưa cấu hình hệ số quy đổi đầu ra giao hàng nên không quy ra được đơn vị/công).`;
      add("PRODUCTIVITY_BELOW_TARGET", "MEDIUM", "Năng suất dưới định mức", rateText, "production");
    }
  }

  // --- Đốt quỹ ngày công nhanh hơn tiến độ ---
  const budget = facts.deliveryMetrics?.budgetVsActual;
  const progressPercent = Number(facts.progress || 0);
  if (budget?.hasEstimate && running && budget.consumedShare !== null) {
    if (budget.consumedShare >= 100) {
      add("MANDAY_BUDGET_EXCEEDED", "HIGH", "Đã tiêu hết quỹ ngày công dự toán",
        `Đã dùng ${budget.actualManDays} / ${budget.plannedManDays} công dự toán (${budget.consumedShare}%) trong khi tiến độ mới ${progressPercent}%.`, "cost");
    } else if (budget.consumedShare - progressPercent >= 25) {
      add("MANDAY_BURN_RATE", "HIGH", "Quỹ ngày công tiêu nhanh hơn tiến độ",
        `Đã dùng ${budget.consumedShare}% quỹ ngày công dự toán nhưng tiến độ mới ${progressPercent}% — lệch ${Number((budget.consumedShare - progressPercent).toFixed(1))} điểm.`, "cost");
    }
    if (budget.overspentCount > 0) {
      const worst = budget.items.filter((item) => item.overspent).sort((a, b) => (b.consumedShare || 0) - (a.consumedShare || 0))[0];
      add("MANDAY_OVERSPENT_STAGE", "MEDIUM", "Có khâu vượt ngày công dự toán",
        `${budget.overspentCount} khâu đã vượt dự toán, nặng nhất là "${worst.name}" dùng ${worst.actualManDays}/${worst.plannedManDays} công (${worst.consumedShare}%).`, "cost");
    }
  }

  // --- Ngày công chưa gắn đầu việc: không gom được giá thành theo khâu ---
  const labor = facts.deliveryMetrics?.labor;
  if (labor && running && labor.unlinkedShare >= 20) {
    add("LABOR_UNLINKED", "MEDIUM", "Ngày công chưa gắn đầu việc",
      `${labor.unlinkedManDays} công (${labor.unlinkedShare}% tổng công) chưa gắn đầu việc nào, kể cả đầu việc ngoài — không gom được chi phí theo khâu.`, "attendance");
  }

  // --- Leader nghỉ trước khi dự án kết thúc ---
  if (facts.leaderGapDays > 0 && running) {
    add("LEADER_GAP", "MEDIUM", "Thiếu Leader ở cuối dự án",
      `Leader kết thúc trước ngày đóng dự án ${facts.leaderGapDays} ngày — đúng giai đoạn bàn giao, nghiệm thu.`, "config");
  }

  // --- WBS không phủ hết mốc: tiến độ dễ bị đọc nhầm ---
  if (facts.milestoneCoverageGap > 0 && facts.taskCount && running) {
    add("MILESTONE_WITHOUT_WBS", "LOW", "Mốc chưa có công việc đo khối lượng",
      `${facts.milestoneCoverageGap} mốc (${facts.milestoneWeightWithoutTasks}% trọng số) đang được tính tiến độ theo trạng thái thủ công, không theo khối lượng.`, "tasks");
  }
  return alerts;
}

function healthLevelFromAlerts(alerts = []) {
  if (alerts.some((item) => item.severity === "HIGH")) return "risk";
  if (alerts.some((item) => item.severity === "MEDIUM")) return "watch";
  return "ok";
}

function buildProjectAdvisorRecommendations(alerts = [], facts = {}) {
  const actionByType = {
    PROJECT_CONFIG_MISSING: ["Cấu hình dự án", "SET_PROJECT_CONFIG", "Kiểm tra mã dự án, PM, Leader và thời gian phụ trách."],
    PROJECT_CONFIG_NO_PM: ["Gán PM", "SET_PROJECT_MANAGER", "Admin chọn tài khoản PM trong Sửa thông tin dự án."],
    PROJECT_CONFIG_OVERDUE_UNRESOLVED: ["Chốt gia hạn/đóng", "RESOLVE_PROJECT_END", "Gia hạn kèm lý do, tạm dừng hoặc đóng dự án."],
    STAFF_MISSING: ["Thêm nhân sự", "ADD_STAFF", "Bổ sung nhân sự đang tham gia trước khi giao việc hoặc nhập công."],
    TASKS_MISSING: ["Tạo WBS/công việc", "CREATE_WBS", "Tạo đầu việc theo milestone để hệ thống tính tiến độ tự động."],
    TASK_WEIGHT_INVALID: ["Cân lại tỉ trọng", "FIX_TASK_WEIGHT", `Tổng tỉ trọng hiện là ${Number((facts.totalTaskWeight || 0).toFixed?.(2) || facts.totalTaskWeight || 0)}%.`],
    EQUIPMENT_MISSING: ["Cấp thiết bị", "ASSIGN_EQUIPMENT", "Điều chuyển thiết bị công ty hoặc khai báo thiết bị thuê/mượn ngoài."],
    SHIPMENT_PENDING: ["Xác nhận nhận thiết bị", "RECEIVE_SHIPMENT", `${facts.pendingOver24hCount || 0} phiếu đã xuất hơn 24 giờ chưa nhận.`],
    EQUIPMENT_ISSUE: ["Xử lý thiết bị lỗi", "FIX_EQUIPMENT", `${(facts.companyIssueCount || 0) + (facts.externalIssueCount || 0)} thiết bị lỗi, bảo trì hoặc quá hạn trả.`],
    EQUIPMENT_RETURN_SOON: ["Gia hạn/trả thiết bị", "RETURN_OR_EXTEND_EQUIPMENT", `${facts.externalReturnSoonCount || 0} thiết bị thuê/mượn cần xử lý trong 7 ngày.`],
    TASK_OVERDUE: ["Xử lý công việc quá hạn", "FIX_OVERDUE_TASKS", `${facts.overdueTaskCount || 0} công việc chưa hoàn thành đã quá hạn.`],
    PROGRESS_STALLED: ["Xác nhận sản lượng", "CONFIRM_PRODUCTION", `Dự án đã chạy ${Math.max(facts.daysSinceStart || 0, 0)} ngày nhưng tiến độ vẫn 0%.`],
    PRODUCTION_MISSING_TODAY: ["Nhập sản lượng hôm nay", "ADD_TODAY_PRODUCTION", "Chưa có dòng sản lượng confirmed trong ngày."],
    PRODUCTION_CONFIRM_PENDING: ["Leader xác nhận sản lượng", "CONFIRM_DRAFT_PRODUCTION", `${facts.productionDraftCount || 0} dòng sản lượng đang chờ xác nhận.`],
    REWORK_OPEN: ["Theo dõi việc làm lại", "TRACK_REWORK", `${facts.openReworkCount || 0} việc làm lại đang mở.`],
    REJECTED_WITHOUT_REWORK: ["Tạo việc làm lại", "CREATE_REWORK_TASK", `${facts.rejectedWithoutReworkVolume || 0} khối lượng không đạt chưa tạo task làm lại.`],
    ACCEPTANCE_PENDING: ["Cập nhật nghiệm thu", "UPDATE_ACCEPTANCE", `${facts.pendingAcceptanceCount || 0} nghiệm thu còn tồn.`],
    RAID_OVERDUE: ["Xử lý RAID quá hạn", "RESOLVE_RAID", `${facts.overdueRiskIssueCount || 0} risk/issue quá hạn.`],
    CHANGE_PENDING: ["Duyệt Change Request", "REVIEW_CHANGE_REQUEST", `${facts.pendingChangeCount || 0} Change Request đang chờ duyệt.`],
    ATTENDANCE_MISSING: ["Nhập/chốt chấm công", "IMPORT_ATTENDANCE", "Dự án đang chạy nhưng chưa có dòng chấm công."],
    ATTENDANCE_DAILY_REJECTED: ["Sửa ngày công bị từ chối", "FIX_REJECTED_ATTENDANCE_REVIEW", `${facts.attendanceRejectedDayCount || 0} ngày công bị PM từ chối.`],
    ATTENDANCE_DAILY_UNRESOLVED: ["Bổ sung lý do lệch công", "RESOLVE_ATTENDANCE_REVIEW", `${facts.attendanceReviewUnresolvedIssueCount || 0} lỗi thiếu/lệch API-Excel chưa có lý do trước khi PM duyệt.`],
    ATTENDANCE_DAILY_ISSUES: ["Rà soát lệch chấm công", "REVIEW_ATTENDANCE_DIFF", `${facts.attendanceReviewIssueCount || 0} dòng thiếu API/Excel hoặc lệch giờ; ${facts.attendanceReviewOtCount || 0} dòng OT cần kiểm.`],
    ATTENDANCE_DAILY_PM_PENDING: ["PM duyệt công theo ngày", "APPROVE_ATTENDANCE_REVIEW", `${facts.attendancePendingApprovalDayCount || 0} ngày chưa được PM duyệt; HCNS chỉ nhận các dòng đã duyệt.`],
    HANDBOOK_MISSING: ["Cập nhật Sổ tay", "ADD_HANDBOOK_DOC", `Milestone ${facts.currentMilestoneName || facts.currentMilestoneCode || "hiện tại"} chưa có tài liệu hiệu lực để gợi ý trong dự án.`],
    HANDBOOK_COVERAGE_GAP: ["Bổ sung bộ tài liệu giai đoạn", "ADD_HANDBOOK_COVERAGE", `Milestone hiện tại còn thiếu ${(facts.handbookMissingCategories || []).join(", ") || "nhóm tài liệu bắt buộc"}.`],
    ESTIMATE_MISSING: ["Nhập dự toán", "ADD_ESTIMATE", "Cần có ngân sách nền để kiểm soát vượt chi."],
    COST_OVER_ESTIMATE: ["Rà soát chi phí", "REVIEW_COST", `Chi phí duyệt ${facts.approvedCostTotal || 0} đã vượt dự toán ${facts.estimateTotal || 0}.`],
  };
  const severityRank = { HIGH: 1, MEDIUM: 2, LOW: 3 };
  return alerts
    .map((alert) => {
      const [actionLabel, suggestedAction, evidence] = actionByType[alert.type] || ["Kiểm tra", "REVIEW", alert.message];
      return {
        ruleCode: alert.type,
        title: alert.title,
        message: alert.message,
        severity: alert.severity,
        priority: severityRank[alert.severity] || 9,
        actionTab: alert.actionTab,
        actionLabel,
        suggestedAction,
        evidence,
      };
    })
    .sort((a, b) => a.priority - b.priority || a.title.localeCompare(b.title, "vi"));
}

function operationCategoryForAlert(type = "") {
  if (type.startsWith("PROJECT_CONFIG")) return "project";
  if (type.startsWith("STAFF")) return "staff";
  if (type.startsWith("TASK") || type.startsWith("PROGRESS")) return "tasks";
  if (type.startsWith("PRODUCTION")) return "production";
  if (type.startsWith("REWORK") || type.startsWith("ACCEPTANCE") || type.startsWith("REJECTED")) return "acceptance";
  if (type.startsWith("RAID") || type.startsWith("CHANGE")) return "risk";
  if (type.startsWith("EQUIPMENT") || type.startsWith("SHIPMENT")) return "equipment";
  if (type.startsWith("ATTENDANCE")) return "attendance";
  if (type.startsWith("HANDBOOK")) return "handbook";
  if (type.startsWith("ESTIMATE") || type.startsWith("COST")) return "cost";
  return "general";
}

async function getProjectHealth(projectId) {
  const facts = await getProjectOperationalFacts(projectId);
  if (!facts.project) return null;
  const [milestones, checklist] = await Promise.all([
    listProjectMilestones(projectId),
    listProjectChecklist(projectId, facts),
  ]);
  const alerts = buildProjectHealthAlerts(facts);
  const missing = checklist.filter((item) => item.status !== "done");
  const recommendations = alerts.length
    ? buildProjectAdvisorRecommendations(alerts, facts)
    : [{
      ruleCode: "PROJECT_OK",
      title: "Dự án đang ổn định",
      message: "Tiếp tục cập nhật tiến độ, thiết bị, chấm công và chi phí theo chu kỳ vận hành.",
      severity: "LOW",
      priority: 9,
      actionTab: "overview",
      actionLabel: "Tiếp tục theo dõi",
      suggestedAction: "MONITOR",
      evidence: "Health engine chưa phát hiện rủi ro vận hành.",
    }];
  return {
    projectId,
    projectName: facts.project.name,
    level: healthLevelFromAlerts(alerts),
    progress: facts.progress,
    missingCount: missing.length,
    todayActionCount: alerts.length,
    milestoneProgress: facts.progress,
    equipmentCounts: facts.equipmentCounts,
    facts: {
      taskCount: facts.taskCount,
      totalTaskWeight: facts.totalTaskWeight,
      wbsTaskCount: facts.wbsTaskCount,
      tasksMissingVolumeCount: facts.tasksMissingVolumeCount,
      tasksMissingUnitCount: facts.tasksMissingUnitCount,
      activeStaffCount: facts.activeStaffCount,
      estimateTotal: facts.estimateTotal,
      approvedCostTotal: facts.approvedCostTotal,
      attendanceRows: facts.attendanceRows,
      latestAttendanceDate: facts.latestAttendanceDate,
      attendanceReviewApproved: facts.attendanceReviewApproved,
      attendanceDailyReviewCount: facts.attendanceDailyReviewCount,
      attendanceApprovedDayCount: facts.attendanceApprovedDayCount,
      attendancePendingApprovalDayCount: facts.attendancePendingApprovalDayCount,
      attendanceRejectedDayCount: facts.attendanceRejectedDayCount,
      attendanceReviewIssueCount: facts.attendanceReviewIssueCount,
      attendanceReviewUnresolvedIssueCount: facts.attendanceReviewUnresolvedIssueCount,
      attendanceReviewOtCount: facts.attendanceReviewOtCount,
      attendanceReviewExemptCount: facts.attendanceReviewExemptCount,
      productionRows: facts.productionRows,
      productionDraftCount: facts.productionDraftCount,
      latestProductionDate: facts.latestProductionDate,
      confirmedProductionQuantity: facts.confirmedProductionQuantity,
      producedToday: facts.producedToday,
      overdueTaskCount: facts.overdueTaskCount,
      openReworkCount: facts.openReworkCount,
      openRiskIssueCount: facts.openRiskIssueCount,
      overdueRiskIssueCount: facts.overdueRiskIssueCount,
      pendingChangeCount: facts.pendingChangeCount,
      rejectedWithoutReworkVolume: facts.rejectedWithoutReworkVolume,
      pendingAcceptanceCount: facts.pendingAcceptanceCount,
      externalReturnSoonCount: facts.externalReturnSoonCount,
      pendingShipmentItemCount: facts.pendingShipmentItemCount,
      receivedShipmentItemCount: facts.receivedShipmentItemCount,
      currentMilestoneCode: facts.currentMilestoneCode,
      currentMilestoneName: facts.currentMilestoneName,
      handbookSuggestionCount: facts.handbookSuggestionCount,
      handbookMilestoneDocumentCount: facts.handbookMilestoneDocumentCount,
      handbookCommonDocumentCount: facts.handbookCommonDocumentCount,
      handbookMissingCategories: facts.handbookMissingCategories,
      handbookHasMilestoneScopedDocs: facts.handbookHasMilestoneScopedDocs,
      handbookCoverage: facts.handbookCoverage,
    },
    milestones,
    checklist,
    alerts,
    recommendations,
    generatedAt: new Date().toISOString(),
  };
}

async function getProjectLightSummary(projectId) {
  const [health, controlSource] = await Promise.all([
    getProjectHealth(projectId),
    loadOptionalProjectSource("controlRoom", () => getProjectControlRoom(projectId), null),
  ]);
  const control = controlSource.value;
  if (!health) return {};
  return {
    healthLevel: health.level,
    missingCount: health.missingCount,
    todayActionCount: health.todayActionCount,
    milestoneProgress: health.milestoneProgress,
    equipmentCounts: health.equipmentCounts,
    baselineProgress: control?.baselineProgress ?? 0,
    actualProgress: control?.actualProgress ?? health.progress ?? 0,
    scheduleVariance: control?.scheduleVariance ?? 0,
    forecastDate: control?.forecastDate || "",
    producedToday: control?.producedToday || 0,
    producedThisWeek: control?.producedThisWeek || 0,
    acceptedVolume: control?.acceptedVolume || 0,
    pendingAcceptanceVolume: control?.pendingAcceptanceVolume || 0,
    openReworkCount: control?.taskCounts?.rework || 0,
    openRiskCount: control?.openRiskCount || 0,
    pendingChangeCount: control?.pendingChangeCount || 0,
    nextMilestone: control?.nextMilestone?.name || "",
    nextMilestoneTargetProgress: control?.nextMilestone?.targetProgress || 0,
    nextMilestoneVariance: control?.nextMilestone ? Number(((control.actualProgress || 0) - Number(control.nextMilestone.targetProgress || 0)).toFixed(2)) : 0,
    nextMilestoneForecastStatus: control?.forecastStatus || "",
  };
}

function operationQueue(item = {}) {
  const dueDate = item.dueAt ? dateText(item.dueAt) : "";
  if (item.overdue || String(item.type || "").includes("OVERDUE")) return "overdue";
  if (item.status === "blocked" || /BLOCK|STALLED/.test(String(item.type || ""))) return "blocked";
  if (item.status === "submitted" || /PENDING|CONFIRM|REVIEW|CHANGE/.test(String(item.type || ""))) return "awaitingApproval";
  if (dueDate && dueDate === todayInVietnam()) return "dueToday";
  return "attention";
}

function operationRolePriority(roleKey = "", category = "general") {
  const profiles = {
    "project-leader": ["work-items", "production", "attendance", "tasks", "equipment", "acceptance", "risk", "cost"],
    "project-support": ["work-items", "production", "attendance", "tasks", "equipment", "acceptance", "risk", "cost"],
    "project-manager": ["work-items", "production", "attendance", "tasks", "risk", "acceptance", "equipment", "cost"],
    "department-leadership": ["cost", "work-items", "attendance", "equipment", "risk", "acceptance", "tasks", "production"],
    "project-admin": ["cost", "work-items", "attendance", "equipment", "risk", "acceptance", "tasks", "production"],
  };
  const order = profiles[roleKey] || profiles["project-manager"];
  const index = order.indexOf(category);
  return index === -1 ? order.length + 1 : index;
}

/**
 * Chạy song song có giới hạn.
 *
 * Promise.all trần sẽ ném cả trăm truy vấn vào pool 10 kết nối khi số dự án
 * tăng; chờ lần lượt thì pool ngồi không. Giữ vài việc chạy cùng lúc là điểm
 * cân bằng. Kết quả trả về đúng thứ tự đầu vào.
 */
async function mapWithConcurrency(items = [], limit = 4, worker = async () => null) {
  const list = Array.isArray(items) ? items : [];
  const results = new Array(list.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(limit, list.length)) }, async () => {
    while (cursor < list.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(list[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

// Thời hạn duyệt (đề xuất Q2, phương án khắc phục UAT 14/10): PM 3 ngày làm việc,
// Admin/BLĐ 5 ngày. Quá gấp đôi thì hiện cho BLĐ/Admin để duyệt thay.
const APPROVAL_SLA_WORKDAYS = { pm: 3, admin: 5 };

function workdaysSince(value, today = todayInVietnam()) {
  const from = dateText(value);
  if (!from) return 0;
  let count = 0;
  const end = Date.parse(`${today}T00:00:00Z`);
  for (let d = Date.parse(`${from}T00:00:00Z`) + 86400000; d <= end; d += 86400000) {
    if (new Date(d).getUTCDay() !== 0) count += 1; // làm Thứ 2–Thứ 7
  }
  return count;
}

/**
 * Hồ sơ chi phí và chấm công đang chờ duyệt — gộp theo (dự án, bước duyệt) để
 * không thành 28 dòng rời. Trước đây hàng đợi Hôm nay không có mục nào loại này,
 * nên tồn đọng nằm im (UAT 14/10, vấn đề 3).
 */
async function listApprovalQueueItems(actor, visibleProjects) {
  const ids = visibleProjects.map((project) => project.id);
  if (!ids.length || !actor) return [];
  const admin = isCostAdmin(actor);
  const result = await pool.query(
    `SELECT project_id, 'cost' AS kind,
            CASE WHEN status = 'pending_admin' THEN 'admin' ELSE 'pm' END AS stage,
            COUNT(*)::int AS total, COALESCE(SUM(amount),0)::numeric AS amount,
            MIN(CASE WHEN status = 'pending_admin'
                     THEN COALESCE(NULLIF(payload->>'pmApprovedAt',''), NULLIF(payload->>'createdAt',''), created_at::text)
                     ELSE COALESCE(NULLIF(payload->>'rejectedAt',''), NULLIF(payload->>'createdAt',''), created_at::text) END) AS since
       FROM project_cost_records
      WHERE project_id = ANY($1::uuid[]) AND cost_type IN ('leader','payments')
        AND status IN ('pending','pending_pm','pending_admin')
      GROUP BY 1, 3
     UNION ALL
     SELECT project_id, 'attendance', 'pm', COUNT(*)::int, 0, MIN(work_date)::text
       FROM attendance_entries
      WHERE project_id = ANY($1::uuid[]) AND pm_approval_status = 'draft' AND work_date < CURRENT_DATE
      GROUP BY 1`,
    [ids],
  );
  const byId = new Map(visibleProjects.map((project) => [project.id, project]));
  const items = [];
  for (const row of result.rows) {
    const project = byId.get(row.project_id);
    if (!project) continue;
    const waitingDays = workdaysSince(row.since);
    const sla = APPROVAL_SLA_WORKDAYS[row.stage];
    const noPm = !(await projectHasPmAccount({ ...project, manager_user_id: project.managerUserId }));
    let mine = false;
    if (row.stage === "admin") mine = admin;
    else if (admin) mine = noPm || waitingDays > sla * 2;
    else mine = (await getProjectAccess(project.id, actor)).role === "manager";
    if (!mine) continue;
    const late = waitingDays > sla;
    const stageLabel = row.stage === "admin" ? "Admin/BLĐ" : "PM";
    const what = row.kind === "cost"
      ? `${row.total} hồ sơ chi phí (${Number(row.amount).toLocaleString("vi-VN")} đ)`
      : `${row.total} dòng chấm công`;
    const reason = row.stage === "pm" && admin
      ? (noPm ? " Dự án chưa có PM có tài khoản nên BLĐ/Admin duyệt thay." : ` PM đã quá gấp đôi thời hạn ${sla} ngày.`)
      : "";
    items.push({
      id: `${project.id}:APPROVAL_PENDING:${row.kind}:${row.stage}`,
      type: row.kind === "cost" ? "COST_APPROVAL_PENDING" : "ATTENDANCE_APPROVAL_PENDING",
      severity: late ? "HIGH" : "MEDIUM",
      priority: late ? 1 : 2,
      projectId: project.id,
      projectName: project.name,
      category: row.kind === "cost" ? "cost" : "attendance",
      title: `${what} chờ ${stageLabel} duyệt`,
      message: `Cũ nhất đã chờ ${waitingDays} ngày làm việc${late ? `, quá thời hạn ${sla} ngày` : ` (thời hạn ${sla} ngày)`}.${reason}`,
      actionTab: row.kind === "cost" ? "cost" : "attendance",
      actionLabel: "Mở duyệt",
      suggestedAction: "APPROVE",
      evidence: `Chờ từ ${dateText(row.since)}`,
      waitingDays,
      link: projectNotificationLink(project.id, row.kind === "cost" ? "cost" : "attendance"),
    });
  }
  return items;
}

// Năng suất thực tế theo công đoạn (sản lượng chấm công quy về 8 giờ) — đầu vào
// hiệu chỉnh định mức cho trình lập kế hoạch. Gộp (người, ngày, đầu việc) trước
// vì một người thường chia ngày cho nhiều đầu việc.
async function listActualStageProductivity() {
  const result = await pool.query(
    `WITH per_day AS (
       SELECT t.work_type, p.project_code, a.employee_code, a.work_date,
              SUM(a.quantity) AS qty, SUM(COALESCE(a.approved_hours, a.work_hours)) AS hours
         FROM attendance_entries a
         JOIN project_tasks t ON t.id = a.work_task_id
         JOIN projects p ON p.id = a.project_id
        WHERE a.quantity > 0 AND a.is_valid
        GROUP BY 1, 2, 3, 4
     )
     SELECT work_type, project_code, COUNT(*)::int AS person_days,
            ARRAY_AGG(ROUND(qty / hours * 8)) AS rates
       FROM per_day WHERE hours > 0
      GROUP BY 1, 2`,
  );
  const settings = await getPlanBuilderSettings();
  return planBuilder.aggregateActualRates(result.rows, { excludeProjects: settings.excludedProjects });
}

// ---- Cấu hình trình lập kế hoạch (Phó bộ phận quản lý) ----
async function getPlanBuilderSettings() {
  const rows = (await pool.query("SELECT key, value, updated_by, updated_at FROM plan_builder_settings").catch(() => ({ rows: [] }))).rows;
  const byKey = Object.fromEntries(rows.map((row) => [row.key, row]));
  const excluded = byKey.excluded_projects?.value || {};
  return {
    normTable: byKey.norm_table?.value?.table || null,
    excludedProjects: Array.isArray(excluded.codes) ? excluded.codes : [],
    excludedNotes: excluded.notes || {},
    updatedAt: rows.reduce((latest, row) => (!latest || row.updated_at > latest ? row.updated_at : latest), null),
    updatedBy: rows.sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))[0]?.updated_by || "",
  };
}

async function savePlanBuilderSettings(payload = {}, actor = {}) {
  const who = actor.full_name || actor.username || actor.id || "";
  const details = [];
  if (payload.normTable !== undefined) {
    // Kiểm từng ô: min ≤ mặc định ≤ max, đều > 0. Công đoạn / loại tài liệu phải có trong danh mục.
    const codes = new Set([...planBuilder.DEFAULT_STAGES.digitization, ...planBuilder.DEFAULT_STAGES.archive].map((stage) => stage.code));
    const types = new Set(["*", ...planBuilder.DOC_TYPES.map((type) => type.code)]);
    const table = {};
    Object.entries(payload.normTable || {}).forEach(([code, cells]) => {
      if (!codes.has(code)) { details.push({ field: `normTable.${code}`, message: `Không có công đoạn ${code}` }); return; }
      table[code] = {};
      Object.entries(cells || {}).forEach(([type, cell]) => {
        const min = Number(cell?.min); const max = Number(cell?.max); const def = Number(cell?.default);
        if (!types.has(type)) details.push({ field: `normTable.${code}.${type}`, message: `${code}: không có loại tài liệu ${type}` });
        else if (!(min > 0 && max >= min && def >= min && def <= max)) details.push({ field: `normTable.${code}.${type}`, message: `${code} / ${type}: cần 0 < min ≤ mặc định ≤ max` });
        else table[code][type] = { min, max, default: def };
      });
    });
    if (!details.length) {
      await pool.query(
        `INSERT INTO plan_builder_settings (key, value, updated_by, updated_at) VALUES ('norm_table', $1::jsonb, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [JSON.stringify({ table }), who],
      );
    }
  }
  if (!details.length && payload.excludedProjects !== undefined) {
    const codes = [...new Set((payload.excludedProjects || []).map((code) => String(code || "").trim().toUpperCase()).filter(Boolean))];
    const notes = Object.fromEntries(Object.entries(payload.excludedNotes || {}).filter(([code]) => codes.includes(String(code).toUpperCase())).map(([code, note]) => [String(code).toUpperCase(), String(note || "").slice(0, 300)]));
    await pool.query(
      `INSERT INTO plan_builder_settings (key, value, updated_by, updated_at) VALUES ('excluded_projects', $1::jsonb, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [JSON.stringify({ codes, notes }), who],
    );
  }
  if (details.length) { const error = new Error("Bảng định mức chưa hợp lệ."); error.statusCode = 400; error.details = details; throw error; }
  return getPlanBuilderSettings();
}

/** Đầu vào bộ tính + bảng định mức phòng + năng suất thực tế (đã loại dự án không tin cậy). */
async function preparePlanBuilderInput(payload = {}) {
  const input = { ...payload };
  const settings = await getPlanBuilderSettings();
  if (!input.normTable && settings.normTable) input.normTable = settings.normTable;
  if (input.useActualRates !== false && !input.actualRates) input.actualRates = await listActualStageProductivity();
  return input;
}

async function planBuilderDefaults(actor = {}) {
  const settings = await getPlanBuilderSettings();
  return {
    stages: planBuilder.DEFAULT_STAGES,
    prices: planBuilder.DEFAULT_PRICES,
    norms: planBuilder.resolveNormTable({ normTable: settings.normTable || undefined }),
    defaultNorms: planBuilder.DEFAULT_NORMS,
    docTypes: planBuilder.DOC_TYPES,
    leaderAllowances: planBuilder.LEADER_ALLOWANCES,
    defaultLeaderAllowance: planBuilder.DEFAULT_LEADER_ALLOWANCE,
    actualRates: await listActualStageProductivity(),
    settings: { excludedProjects: settings.excludedProjects, excludedNotes: settings.excludedNotes, updatedAt: settings.updatedAt, updatedBy: settings.updatedBy, hasNormTable: Boolean(settings.normTable) },
    canEditSettings: isCostAdmin(actor),
  };
}

/**
 * Trình lập kế hoạch — "Tạo bản nháp". Từ cùng một bộ đầu vào ghi ra ba phân
 * hệ cho khớp nhau (BRD 23/10/2026):
 * - Kế hoạch thi công: phiên bản NHÁP mới (đã có bản duyệt thì là bản điều
 *   chỉnh, bắt buộc lý do). Đang có bản nháp: thay bản nháp đó khi người dùng
 *   đồng ý (`replaceDraft`); đang chờ duyệt thì phải xử lý trước (409).
 * - WBS: dự án chưa có đầu việc thì tạo ngay. Đã có thì KHÔNG đụng lúc này —
 *   lưu kế hoạch đồng bộ vào `builder_payload`, chạy khi bản này được DUYỆT
 *   (giữ đầu việc có sản lượng, cập nhật số; thêm công đoạn mới; công đoạn bị
 *   bỏ: chưa có sản lượng thì xoá, có rồi thì tạm dừng).
 * - Dự toán: thêm phiên bản mới không áp dụng (dự án chưa có dự toán thì áp
 *   dụng luôn); khi kế hoạch được duyệt thì phiên bản này thành bản áp dụng.
 * Tính lại ở server từ `input`, không tin số client gửi.
 *
 * Ba phân hệ đều có transaction riêng nên không gộp được một transaction; bước
 * sau lỗi thì xoá ngược những gì bước trước đã ghi.
 */
async function applyPlanBuilder(projectId, payload = {}, actor = {}) {
  const fail = (statusCode, message, details, code) => {
    const error = new Error(message); error.statusCode = statusCode; if (details) error.details = details; if (code) error.code = code; return error;
  };
  const include = { plan: true, wbs: true, estimate: true, ...(payload.include || {}) };
  const reason = String(payload.reason || "").trim();
  const rawInput = payload.input || {};
  const siteList = Array.isArray(rawInput.sites) && rawInput.sites.length ? rawInput.sites : [{ name: "", location: rawInput.location }];
  const noLocation = siteList.filter((site) => !["HCM", "province"].includes(site.location));
  if (noLocation.length) throw fail(400, `Chọn địa điểm (HCM / tỉnh) cho ${siteList.length > 1 ? noLocation.map((site, i) => site.name || `địa điểm ${i + 1}`).join(", ") : "dự án"} trước khi tạo bản nháp — địa điểm quyết định có công tác phí, lưu trú hay không.`);
  const input = await preparePlanBuilderInput(rawInput);
  const result = planBuilder.buildDigitizationPlan(input);
  const noReason = result.adjustments.filter((item) => !item.reason);
  if (noReason.length) throw fail(400, "Mỗi chỉnh sửa so với đề xuất phải ghi lý do.", noReason);
  const project = await getProjectRow(projectId);
  if (!project) throw fail(404, "Không tìm thấy dự án");

  const plans = await listConstructionPlans(projectId);
  const submitted = plans.find((plan) => plan.status === "submitted");
  const draft = plans.find((plan) => plan.status === "draft");
  const baseline = plans.find((plan) => plan.status === "active") || plans.find((plan) => plan.status === "superseded");
  if (include.plan && submitted) throw fail(409, `Dự án đang có kế hoạch V${submitted.version} chờ duyệt. Phó bộ phận duyệt hoặc trả lại trước khi tạo bản mới.`, [{ code: "pending_submitted", planVersionId: submitted.id, version: submitted.version, message: "Đang chờ duyệt" }], "pending_submitted");
  if (include.plan && draft && !payload.replaceDraft) throw fail(409, `Dự án đang có kế hoạch V${draft.version} nháp. Đồng ý thay bản nháp đó bằng bản mới?`, [{ code: "pending_draft", planVersionId: draft.id, version: draft.version, message: `Bản nháp V${draft.version} sẽ bị thay` }], "pending_draft");
  if (include.plan && baseline && !reason) throw fail(400, "Dự án đã có kế hoạch được duyệt — bắt buộc nhập lý do lập lại kế hoạch.");

  const tasks = (await pool.query(
    "SELECT id, work_type, work_content, work_volume, volume_unit, target_productivity, task_kind, status, weight FROM project_tasks WHERE project_id = $1",
    [projectId],
  )).rows;
  const normalTasks = tasks.filter((task) => (task.task_kind || "normal") === "normal" && task.status !== "cancelled");
  const createWbs = include.wbs && !normalTasks.length;
  // Dự án đã có WBS: so theo mã công đoạn để PM thấy trước sẽ đổi gì, và dòng kế
  // hoạch gắn vào đúng tên đầu việc đang có để gửi duyệt không bị "unknown_wbs".
  const existingByStage = new Map();
  normalTasks.forEach((task) => {
    const code = planBuilder.stageCodeForWorkType(task.work_type || task.work_content);
    if (code && !existingByStage.has(code)) existingByStage.set(code, task);
  });
  const wbsComparison = createWbs ? [] : result.drafts.wbsTasks.map((item) => {
    const task = existingByStage.get(item.stageCode);
    return {
      stageCode: item.stageCode,
      action: task ? "update" : "create",
      draft: { workType: item.workType, workVolume: item.workVolume, volumeUnit: item.volumeUnit, targetProductivity: item.targetProductivity, plannedCapacityFte: item.plannedCapacityFte },
      existing: task ? { id: task.id, workType: task.work_type, workVolume: Number(task.work_volume || 0), volumeUnit: task.volume_unit || "", targetProductivity: Number(task.target_productivity || 0) } : null,
    };
  });
  const draftCodes = new Set(result.drafts.wbsTasks.map((item) => item.stageCode));
  [...existingByStage.entries()].filter(([code]) => !draftCodes.has(code)).forEach(([code, task]) => {
    wbsComparison.push({ stageCode: code, action: "remove", draft: null, existing: { id: task.id, workType: task.work_type, workVolume: Number(task.work_volume || 0), volumeUnit: task.volume_unit || "", targetProductivity: Number(task.target_productivity || 0) } });
  });
  const referenceByName = new Map(result.drafts.wbsTasks.map((item) => [item.workType, existingByStage.get(item.stageCode)?.work_type || item.workType]));
  const planItems = result.drafts.planItems.map((item) => (item.wbsReference ? { ...item, wbsReference: referenceByName.get(item.wbsReference) || item.wbsReference } : item));

  const created = { planVersionId: null, planFromRevision: false, taskIds: [], estimateVersionId: null, replacedDraft: null };
  const summaryNote = `Trình lập kế hoạch ${todayInVietnam()}: ${result.summary.startDate} → ${result.summary.endDate}, cao điểm ${result.summary.peakWorkers} người, ${result.summary.totalManday} manday${reason ? ` — ${reason}` : ""}`;
  let costBackup = null;
  try {
    if (include.plan && draft) {
      // Thay bản nháp: xoá bản nháp cũ và dự toán nháp mà chính trình lập kế hoạch sinh kèm nó.
      const old = (await pool.query("SELECT builder_payload FROM construction_plan_versions WHERE id = $1 AND project_id = $2 AND status = 'draft'", [draft.id, projectId])).rows[0];
      const oldEstimate = old?.builder_payload?.estimateVersionId;
      if (oldEstimate) {
        const { state } = await getProjectCostState(projectId);
        if (state.activeEstimateVersionId !== oldEstimate) {
          costBackup = state;
          await saveProjectCostState(projectId, {
            estimateVersions: (state.estimateVersions || []).filter((version) => version.id !== oldEstimate),
            estimateRows: (state.estimateRows || []).filter((row) => row.versionId !== oldEstimate),
            activeEstimateVersionId: state.activeEstimateVersionId,
          }, actor);
        }
      }
      await pool.query("DELETE FROM construction_plan_versions WHERE id = $1 AND project_id = $2 AND status = 'draft'", [draft.id, projectId]);
      created.replacedDraft = { id: draft.id, version: draft.version };
    }
    if (include.plan) {
      if (!baseline) {
        const plan = await saveConstructionPlan(projectId, "", { title: "Kế hoạch gốc (trình lập kế hoạch)", items: planItems }, actor, true);
        created.planVersionId = plan.id;
      } else {
        const revision = await createConstructionRevision(projectId, baseline.id, { reason }, actor);
        created.planVersionId = revision.id;
        created.planFromRevision = true;
        await saveConstructionPlan(projectId, revision.id, { title: `Kế hoạch điều chỉnh V${revision.version} (trình lập kế hoạch)`, revisionReason: reason, items: planItems }, actor, false);
      }
    }
    if (createWbs) {
      // Việc ngoài đã có tỉ trọng thì phần sản xuất chỉ chia phần còn lại, để tổng vẫn đúng 100%.
      const otherWeight = tasks.filter((task) => (task.task_kind || "normal") !== "rework").reduce((sum, task) => sum + Number(task.weight || 0), 0);
      for (const item of scaleBuilderWeights(result.drafts.wbsTasks, Math.max(0, 100 - otherWeight))) {
        const task = await createProjectTask(projectId, {
          workType: item.workType,
          workVolume: item.workVolume,
          volumeUnit: item.volumeUnit,
          targetProductivity: item.targetProductivity,
          weight: item.weight,
          milestoneCode: item.milestoneCode,
          startDate: item.startDate,
          endDate: item.endDate,
          note: `Trình lập kế hoạch: ${item.plannedCapacityFte} trạm × ${item.targetProductivity}/ngày`,
        });
        created.taskIds.push(task.id);
      }
    }
    if (include.estimate) {
      const { state } = await getProjectCostState(projectId);
      let versions = Array.isArray(state.estimateVersions) ? state.estimateVersions.map((version) => ({ ...version })) : [];
      let rows = Array.isArray(state.estimateRows) ? state.estimateRows.map((row) => ({ ...row })) : [];
      // Dự toán cũ chưa có phiên bản: web coi là phiên bản ảo "Dự toán gốc". Phải
      // ghi nó thành phiên bản thật trước, nếu không các dòng cũ (versionId rỗng)
      // sẽ rơi vào phiên bản đầu tiên — chính là bản nháp vừa thêm.
      if (!versions.length && rows.some((row) => Number(row.amount || 0) > 0)) {
        const legacyId = `estver-legacy-${randomUUID()}`;
        versions = [{ id: legacyId, name: "Dự toán gốc", note: "", sortOrder: 0, isActive: true, estimateType: "mass_rollout" }];
        rows = rows.map((row) => ({ ...row, versionId: row.versionId || legacyId }));
      } else if (versions.length) {
        rows = rows.map((row) => ({ ...row, versionId: row.versionId || versions[0].id }));
      } else {
        rows = [];
      }
      const activeId = state.activeEstimateVersionId || versions.find((version) => version.isActive)?.id || versions[0]?.id || "";
      const versionId = `estver-${randomUUID()}`;
      const draftVersion = { id: versionId, name: `Dự toán từ trình lập kế hoạch ${todayInVietnam().split("-").reverse().join("/")}`, note: summaryNote, sortOrder: versions.length + 1, isActive: !activeId, estimateType: "mass_rollout" };
      const draftRows = result.drafts.estimateRows.map((row, index) => ({ ...row, id: `estimate-${randomUUID()}`, versionId, sortOrder: rows.length + index + 1 }));
      await saveProjectCostState(projectId, {
        estimateVersions: [...versions, draftVersion],
        estimateRows: [...rows, ...draftRows],
        activeEstimateVersionId: activeId || versionId,
      }, actor);
      created.estimateVersionId = versionId;
    }
    if (created.planVersionId) {
      const builderPayload = {
        createdAt: new Date().toISOString(),
        estimateVersionId: created.estimateVersionId,
        wbsSync: include.wbs && !createWbs ? result.drafts.wbsTasks : null,
        summary: { startDate: result.summary.startDate, endDate: result.summary.endDate, peakWorkers: result.summary.peakWorkers, total: result.summary.total },
      };
      await pool.query("UPDATE construction_plan_versions SET builder_payload = $3::jsonb WHERE id = $1 AND project_id = $2", [created.planVersionId, projectId, JSON.stringify(builderPayload)]);
    }
  } catch (error) {
    for (const taskId of created.taskIds) await deleteProjectTask(projectId, taskId).catch(() => {});
    if (created.taskIds.length) await recomputeMilestoneWeightsFromTasks(projectId).catch(() => {});
    if (created.planVersionId) await pool.query("DELETE FROM construction_plan_versions WHERE id = $1 AND project_id = $2", [created.planVersionId, projectId]).catch(() => {});
    if (costBackup && !created.estimateVersionId) await saveProjectCostState(projectId, costBackup, actor).catch(() => {});
    throw error;
  }
  return {
    planVersion: created.planVersionId ? (await listConstructionPlans(projectId)).find((plan) => plan.id === created.planVersionId) : null,
    replacedDraft: created.replacedDraft,
    wbs: { created: created.taskIds.length, skipped: include.wbs && !createWbs, syncOnApproval: include.wbs && !createWbs, comparison: wbsComparison },
    estimateVersionId: created.estimateVersionId,
    result,
  };
}

/** Chia tỉ trọng các đầu việc sinh ra trong phần `available` (tổng đúng tới 0,01). */
function scaleBuilderWeights(items = [], available = 100) {
  const base = items.reduce((sum, item) => sum + Number(item.weight || 0), 0) || 1;
  const scaled = items.map((item) => ({ ...item, weight: Number(((Number(item.weight || 0) / base) * available).toFixed(2)) }));
  const drift = Number((available - scaled.reduce((sum, item) => sum + item.weight, 0)).toFixed(2));
  if (scaled.length) scaled[scaled.length - 1].weight = Number((scaled[scaled.length - 1].weight + drift).toFixed(2));
  return scaled;
}

/**
 * Khi một kế hoạch do trình lập kế hoạch sinh ra được DUYỆT: đồng bộ đầu việc
 * WBS theo bản đó (dự án đã có WBS) và chuyển dự toán sinh kèm sang áp dụng.
 * Chỉ đụng các đầu việc nhận ra được mã công đoạn; đầu việc khác giữ nguyên.
 */
async function applyBuilderPayloadOnApproval(projectId, versionId, actor) {
  const row = (await pool.query("SELECT builder_payload FROM construction_plan_versions WHERE id = $1 AND project_id = $2", [versionId, projectId])).rows[0];
  const payload = row?.builder_payload;
  if (!payload) return null;
  const report = { updated: 0, created: 0, removed: 0, paused: 0, estimateActivated: false };
  if (Array.isArray(payload.wbsSync) && payload.wbsSync.length) {
    const tasks = (await pool.query("SELECT * FROM project_tasks WHERE project_id = $1", [projectId])).rows;
    const produced = new Set((await pool.query(
      `SELECT task_id AS id FROM task_production_entries WHERE project_id = $1
       UNION SELECT work_task_id FROM attendance_entries WHERE project_id = $1 AND work_task_id IS NOT NULL AND quantity > 0`,
      [projectId],
    )).rows.map((item) => item.id));
    const normal = tasks.filter((task) => (task.task_kind || "normal") === "normal" && task.status !== "cancelled");
    const byStage = new Map();
    normal.forEach((task) => {
      const code = planBuilder.stageCodeForWorkType(task.work_type || task.work_content);
      if (code && !byStage.has(code)) byStage.set(code, task);
    });
    const managed = new Set([...byStage.values()].map((task) => task.id));
    const otherWeight = tasks.filter((task) => (task.task_kind || "normal") !== "rework" && !managed.has(task.id)).reduce((sum, task) => sum + Number(task.weight || 0), 0);
    const drafts = scaleBuilderWeights(payload.wbsSync, Math.max(0, 100 - otherWeight));
    const keep = new Set();
    for (const item of drafts) {
      const task = byStage.get(item.stageCode);
      if (task) {
        keep.add(task.id);
        await pool.query(
          `UPDATE project_tasks SET work_volume = $3, baseline_volume = $3, volume_unit = $4, target_productivity = $5, weight = $6,
                  note = CASE WHEN note = '' THEN $7 ELSE note END, updated_at = NOW()
            WHERE id = $1 AND project_id = $2`,
          [task.id, projectId, item.workVolume, item.volumeUnit, item.targetProductivity, item.weight, `Trình lập kế hoạch: ${item.plannedCapacityFte} trạm × ${item.targetProductivity}/ngày`],
        );
        report.updated += 1;
      } else {
        await createProjectTask(projectId, {
          workType: item.workType, workVolume: item.workVolume, volumeUnit: item.volumeUnit, targetProductivity: item.targetProductivity,
          weight: item.weight, milestoneCode: item.milestoneCode, startDate: item.startDate, endDate: item.endDate,
          note: `Trình lập kế hoạch: ${item.plannedCapacityFte} trạm × ${item.targetProductivity}/ngày`,
        });
        report.created += 1;
      }
    }
    for (const task of byStage.values()) {
      if (keep.has(task.id)) continue;
      if (produced.has(task.id)) {
        await pool.query("UPDATE project_tasks SET status = 'paused', weight = 0, note = CONCAT(note, CASE WHEN note = '' THEN '' ELSE ' · ' END, $3::text), updated_at = NOW() WHERE id = $1 AND project_id = $2", [task.id, projectId, `Tạm dừng: không còn trong kế hoạch duyệt ${todayInVietnam()}`]);
        report.paused += 1;
      } else {
        await deleteProjectTask(projectId, task.id);
        report.removed += 1;
      }
    }
    await recomputeMilestoneWeightsFromTasks(projectId);
  }
  if (payload.estimateVersionId) {
    const { state } = await getProjectCostState(projectId);
    if ((state.estimateVersions || []).some((version) => version.id === payload.estimateVersionId)) {
      await saveProjectCostState(projectId, {
        estimateVersions: state.estimateVersions.map((version) => ({ ...version, isActive: version.id === payload.estimateVersionId })),
        estimateRows: state.estimateRows || [],
        activeEstimateVersionId: payload.estimateVersionId,
      }, actor);
      report.estimateActivated = true;
    }
  }
  await logAudit({ actor, action: "builder_approval_sync", entityType: "construction_plan", entityId: versionId, projectId, details: report }).catch(() => {});
  return report;
}

// Dự án đã hoàn thành (đóng) thì không còn việc vận hành hằng ngày.
// Row ở đây là dự án đã qua toApiProject nên `status` đã được chuẩn hoá
// (row.completed ? "completed" : row.status || "active") và `completed` là boolean.
// Dự án tạm dừng/kế hoạch vẫn tính là đang mở — chỉ loại đúng "completed".
function isCompletedProjectRow(project) {
  if (!project) return false;
  return project.status === "completed" || project.completed === true;
}

// ===== Kill-switch trung tâm điều hành =====
// 423 Locked: giữ đúng contract JSON đã thoả thuận (error + code) để frontend
// nhận diện được trạng thái tạm ngưng thay vì hiểu nhầm là lỗi quyền.
function sendOperationalPaused(res, message) {
  sendJson(res, 423, { error: message, code: OPERATIONAL_PAUSED_CODE });
}

function emptyOperationsToday(actor = null) {
  // Cùng bộ khoá với listOperationsToday() để UI đọc không lỗi khi tạm ngưng;
  // mọi số đếm = 0, không đưa tồn đọng cũ vào hàng đợi.
  return {
    generatedAt: new Date().toISOString(),
    roleKey: actor?.role_key || "",
    paused: true,
    totals: {
      all: 0,
      high: 0,
      medium: 0,
      byCategory: {},
      queues: { overdue: 0, dueToday: 0, blocked: 0, awaitingApproval: 0, attention: 0 },
    },
    selectedCategory: "all",
    selectedQueue: "all",
    filteredTotal: 0,
    limit: 80,
    returned: 0,
    limited: false,
    notificationStats: { created: 0, skipped: 0, recipients: 0, urgentAlerts: 0, mediumAlerts: 0, notifiableAlerts: 0 },
    items: [],
    closedProjectPendingApprovals: { total: 0, projects: [] },
  };
}

function emptyWorkScanResult() {
  // Không tạo đầu việc định kỳ, không gửi nhắc việc; giữ nguyên dữ liệu cũ.
  return {
    materialized: { created: 0, skipped: 0, configurationErrors: 0 },
    reminders: { created: 0, skipped: 0, recipients: 0 },
  };
}

async function listOperationsToday(actor = null, options = {}) {
  const shouldNotify = Boolean(options.notify);
  const requestedCategory = String(options.category || "").trim();
  const requestedQueue = String(options.queue || "").trim();
  const visibleProjects = await listProjects(actor, { skipSummary: true });
  // Dự án đã hoàn thành bị loại khỏi khối việc "Hôm nay" (không tính sức khoẻ,
  // không sinh cảnh báo) nhưng vẫn được thống kê riêng ở closedProjectPendingApprovals.
  const openProjects = visibleProjects.filter((project) => !isCompletedProjectRow(project));
  const completedProjects = visibleProjects.filter((project) => isCompletedProjectRow(project));
  const items = [];
  const notificationStats = { created: 0, skipped: 0, recipients: 0, urgentAlerts: 0, mediumAlerts: 0, notifiableAlerts: 0 };
  // Tính sức khoẻ các dự án SONG SONG thay vì chờ lần lượt.
  //
  // Mỗi `getProjectHealth` bắn ~25 truy vấn nhỏ; các bảng ở đây chỉ vài chục đến
  // vài trăm dòng nên chi phí thật là số lượt khứ hồi chứ không phải quét bảng
  // (đo được: planning 1,2ms > execution 0,15ms). Chờ lần lượt n dự án thì cộng
  // dồn n lần độ trễ đó, mà giữa các lần thì cả pool 10 kết nối ngồi không.
  // Giới hạn 4 dự án một lượt để không dồn ứ pool khi số dự án tăng.
  const healthByProject = await mapWithConcurrency(
    openProjects, 4,
    (project) => getProjectHealth(project.id).catch(() => null),
  );
  for (const [index, project] of openProjects.entries()) {
    const health = healthByProject[index];
    if (!health) continue;
    const recommendationByType = new Map((health.recommendations || []).map((item) => [item.ruleCode, item]));
    health.alerts.forEach((alert) => {
      const recommendation = recommendationByType.get(alert.type) || {};
      items.push({
        id: `${project.id}:${alert.type}`,
        type: alert.type,
        severity: alert.severity,
        priority: recommendation.priority || (alert.severity === "HIGH" ? 1 : alert.severity === "MEDIUM" ? 2 : 3),
        projectId: project.id,
        projectName: project.name,
        category: operationCategoryForAlert(alert.type),
        title: alert.title,
        message: alert.message,
        actionTab: alert.actionTab,
        actionLabel: recommendation.actionLabel || "Kiểm tra",
        suggestedAction: recommendation.suggestedAction || "REVIEW",
        evidence: recommendation.evidence || alert.message,
        link: projectNotificationLink(project.id, alert.actionTab || recommendation.actionTab || "overview"),
      });
    });
    if (shouldNotify) {
      const stats = await notifyProjectHealthAlerts(project, health).catch((error) => {
        console.warn(`[project-service] health notification skipped: ${error.message}`);
        return { created: 0, skipped: 0, recipients: 0, urgentAlerts: 0, mediumAlerts: 0, notifiableAlerts: 0 };
      });
      notificationStats.created += stats.created || 0;
      notificationStats.skipped += stats.skipped || 0;
      notificationStats.recipients += stats.recipients || 0;
      notificationStats.urgentAlerts += stats.urgentAlerts || 0;
      notificationStats.mediumAlerts += stats.mediumAlerts || 0;
      notificationStats.notifiableAlerts += stats.notifiableAlerts || 0;
    }
  }
  const workAlerts = await operationalWork.listOperationAlerts(actor).catch((error) => {
    console.warn(`[project-service] operational work alerts skipped: ${error.message}`);
    return [];
  });
  items.push(...workAlerts);
  const approvalItems = await listApprovalQueueItems(actor, openProjects).catch((error) => {
    console.warn(`[project-service] approval queue skipped: ${error.message}`);
    return [];
  });
  items.push(...approvalItems);
  // Mục chờ duyệt mới có số ngày chờ và thời hạn — bỏ cảnh báo cũ cùng nội dung để không hiện 2 dòng.
  const attendanceApprovalProjects = new Set(approvalItems.filter((item) => item.category === "attendance").map((item) => item.projectId));
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (items[index].type === "ATTENDANCE_DAILY_PM_PENDING" && attendanceApprovalProjects.has(items[index].projectId)) items.splice(index, 1);
  }
  items.forEach((item) => {
    item.queue = operationQueue(item);
    item.rolePriority = operationRolePriority(actor?.role_key || "", item.category || "general");
    item.primaryAction = {
      code: item.suggestedAction || "OPEN",
      label: item.actionLabel || "Mở xử lý",
      href: item.link || "#/summary",
    };
  });
  const order = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  items.sort((a, b) => (
    (order[a.severity] ?? 9) - (order[b.severity] ?? 9)
    || Number(a.rolePriority || 99) - Number(b.rolePriority || 99)
    || Number(a.priority || 9) - Number(b.priority || 9)
    || Number(b.waitingDays || 0) - Number(a.waitingDays || 0)
    || a.projectName.localeCompare(b.projectName, "vi")
  ));
  const limit = 80;
  const byCategory = items.reduce((totals, item) => {
    const category = item.category || "general";
    totals[category] = (totals[category] || 0) + 1;
    return totals;
  }, {});
  const queues = ["overdue", "dueToday", "blocked", "awaitingApproval", "attention"].reduce((totals, queue) => {
    totals[queue] = items.filter((item) => item.queue === queue).length;
    return totals;
  }, {});
  const categoryItems = requestedCategory && requestedCategory !== "all" && Object.prototype.hasOwnProperty.call(byCategory, requestedCategory)
    ? items.filter((item) => item.category === requestedCategory)
    : items;
  const selectedCategory = categoryItems === items ? "all" : requestedCategory;
  const filteredItems = requestedQueue && requestedQueue !== "all" && Object.prototype.hasOwnProperty.call(queues, requestedQueue)
    ? categoryItems.filter((item) => item.queue === requestedQueue)
    : categoryItems;
  const selectedQueue = filteredItems === categoryItems ? "all" : requestedQueue;
  const returnedItems = filteredItems.slice(0, limit);
  // Hồ sơ chờ duyệt còn treo ở dự án ĐÃ HOÀN THÀNH: không đưa vào hàng đợi hôm nay
  // (không vào items/totals, không sinh thông báo) mà chỉ tóm tắt để người duyệt
  // biết còn tồn đọng sau khi dự án đóng. Chỉ xét dự án actor nhìn thấy.
  let closedProjectPendingApprovals = { total: 0, projects: [] };
  if (completedProjects.length) {
    try {
      const closedApprovalItems = await listApprovalQueueItems(actor, completedProjects);
      const byProjectId = new Map();
      for (const item of closedApprovalItems) {
        const projectId = item.projectId || "";
        if (!byProjectId.has(projectId)) {
          byProjectId.set(projectId, {
            projectId,
            projectName: item.projectName || "",
            count: 0,
            categories: {},
            link: item.link || `#/qlda/${projectId}`,
          });
        }
        const entry = byProjectId.get(projectId);
        const category = item.category || "general";
        entry.count += 1;
        entry.categories[category] = (entry.categories[category] || 0) + 1;
      }
      const projects = [...byProjectId.values()].sort((a, b) => (
        b.count - a.count || a.projectName.localeCompare(b.projectName, "vi")
      ));
      closedProjectPendingApprovals = { total: closedApprovalItems.length, projects };
    } catch (error) {
      console.warn(`[project-service] closed project approvals skipped: ${error.message}`);
      closedProjectPendingApprovals = { total: 0, projects: [] };
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    roleKey: actor?.role_key || "",
    totals: {
      all: items.length,
      high: items.filter((item) => item.severity === "HIGH").length,
      medium: items.filter((item) => item.severity === "MEDIUM").length,
      byCategory,
      queues,
    },
    selectedCategory,
    selectedQueue,
    filteredTotal: filteredItems.length,
    limit,
    returned: returnedItems.length,
    limited: filteredItems.length > returnedItems.length,
    notificationStats,
    items: returnedItems,
    closedProjectPendingApprovals,
  };
}

async function notifyProjectHealthAlerts(project, health) {
  const dayKey = todayInVietnam();
  // MEDIUM vẫn hiện đầy đủ trong Phòng điều hành. Chuông chỉ nhận cảnh báo HIGH
  // và gom theo dự án/nhóm xử lý để một dự án không phát 5-10 tin cùng lúc.
  const allAlerts = (health.alerts || []).filter(alert => !projectNotificationPolicy.suppressAlert(project, alert));
  const notifiableAlerts = allAlerts.filter((alert) => alert.severity === "HIGH");
  const mediumAlerts = allAlerts.filter((alert) => alert.severity === "MEDIUM");
  if (!notifiableAlerts.length) return { created: 0, skipped: 0, recipients: 0, urgentAlerts: 0, mediumAlerts: mediumAlerts.length, notifiableAlerts: 0 };
  const leadership = await resolveRecipients({ scope: "role", roleKey: "department-leadership" });
  const admins = await resolveRecipients({ scope: "role", roleKey: "project-admin" });
  const managerUsers = await pool.query(
    "SELECT id, username, employee_code, full_name, email, role_key FROM identity_users WHERE role_key IN ('project-manager','project-leader') AND status = 'active'",
  );
  const projectManagers = managerUsers.rows
    .filter((user) => isAssignedManager(project, user, actorMatchesText(user, project.manager || "")))
    .map((user) => user.id);
  const recommendationByType = new Map((health.recommendations || []).map((item) => [item.ruleCode, item]));
  const attendanceAlerts = notifiableAlerts.filter((alert) => String(alert.type || "").startsWith("ATTENDANCE"));
  const operationalAlerts = notifiableAlerts.filter((alert) => !String(alert.type || "").startsWith("ATTENDANCE"));
  const leadershipEscalationTypes = new Set([
    "MANDAY_BUDGET_EXCEEDED", "COST_OVER_ESTIMATE", "PLAN_WBS_OUT_OF_SYNC",
    "TASK_OVERDUE", "SHIPMENT_PENDING", "RAID_OVERDUE", "REJECTED_WITHOUT_REWORK",
  ]);
  const stats = {
    created: 0,
    skipped: 0,
    recipients: 0,
    urgentAlerts: notifiableAlerts.filter((alert) => alert.severity === "HIGH").length,
    mediumAlerts: mediumAlerts.length,
    notifiableAlerts: notifiableAlerts.length,
  };
  const groups = [
    {
      key: "operations",
      alerts: operationalAlerts,
      // Quá hạn chưa chốt: nhắc PM mỗi ngày, quá 7 ngày thì báo cả BLĐ (VĐ4).
      recipients: [...projectManagers, ...admins, ...(operationalAlerts.some((alert) => leadershipEscalationTypes.has(alert.type) || (alert.type === "PROJECT_CONFIG_OVERDUE_UNRESOLVED" && alert.lateDays > 7)) ? leadership : [])],
    },
    {
      key: "attendance",
      alerts: attendanceAlerts,
      recipients: [...projectManagers, ...(attendanceAlerts.some((alert) => ["ATTENDANCE_DAILY_REJECTED", "ATTENDANCE_DAILY_UNRESOLVED"].includes(alert.type)) ? leadership : [])],
    },
  ];
  for (const group of groups) {
    if (!group.alerts.length) continue;
    const primaryAlert = group.alerts[0];
    const recommendation = recommendationByType.get(primaryAlert.type) || {};
    const titles = group.alerts.slice(0, 3).map((alert) => alert.title);
    const remaining = group.alerts.length - titles.length;
    const result = await createNotification({
      title: group.key === "attendance" ? `Chấm công cần xử lý: ${project.name}` : `Dự án cần xử lý: ${project.name}`,
      body: `${group.alerts.length} cảnh báo mức cao: ${titles.join("; ")}${remaining > 0 ? `; và ${remaining} cảnh báo khác` : ""}.`,
      scope: "project",
      projectId: project.id,
      priority: "urgent",
      link: projectNotificationLink(project.id, primaryAlert.actionTab || recommendation.actionTab || "overview"),
      source: "system",
      metadata: {
        projectId: project.id,
        projectName: project.name,
        eventType: "project.health.digest",
        audience: group.key,
        ruleCodes: group.alerts.map((alert) => alert.type),
        alertCount: group.alerts.length,
        severity: "HIGH",
        actionTab: primaryAlert.actionTab || recommendation.actionTab || "overview",
        actionLabel: recommendation.actionLabel || "Kiểm tra",
        suggestedAction: recommendation.suggestedAction || "REVIEW",
        evidence: recommendation.evidence || primaryAlert.message,
      },
      dedupeKey: `health-digest:${project.id}:${group.key}:${dayKey}`,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    }, group.recipients);
    if (result.id) stats.created += 1;
    else stats.skipped += 1;
    stats.recipients += result.recipients || 0;
  }
  return stats;
}

async function createProject(payload, actor) {
  Object.assign(payload, await projectMembership.prepareManager(payload, null, actor));
  const id = randomUUID();
  const status = payload.status || (payload.completed ? "completed" : "active");
  const client = await pool.connect();
  let result;
  try {
    await client.query("BEGIN");
    const code = String(payload.projectCode || "").trim().toUpperCase();
    if (code) {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [code]);
      const existing = await client.query("SELECT 1 FROM projects WHERE upper(trim(project_code))=$1", [code]);
      if (existing.rowCount) throw Object.assign(new Error("Mã dự án đã tồn tại trong QLDA."), { statusCode: 409 });
    }
    result = await client.query(
    `INSERT INTO projects (
       id, name, manager, investor, project_code, leader, leader_start_date, leader_end_date, leader_locked,
       daily_rate, delivery_output_unit, start_date, end_date, note, status, completed, site_location, manager_user_id
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     RETURNING *`,
    [
      id,
      payload.name.trim(),
      String(payload.manager || "").trim(),
      payload.investor.trim(),
      payload.projectCode?.trim() || "",
      payload.leader?.trim() || "",
      payload.leaderStartDate || null,
      payload.leaderEndDate || null,
      Boolean(payload.leaderLocked),
      Number(payload.dailyRate || 200000),
      String(payload.deliveryOutputUnit || "").trim(),
      payload.startDate,
      payload.endDate,
      payload.note || "",
      status,
      status === "completed",
      payload.siteLocation?.trim() || "",
      payload.managerUserId || null,
    ],
  );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  appendEvent("project.created", id);
  await ensureProjectOperationalDefaults(id);
  await syncHcnsProjectLeaders(id, payload.hcnsLeaders);
  const refreshed = await pool.query("SELECT * FROM projects WHERE id = $1", [id]);
  const created = toApiProject(refreshed.rows[0] || result.rows[0]);
  const withSummary = await withProjectLightSummary(created);
  autoNotifyProjectEvent("project.created", withSummary);
  return withSummary;
}

// Đóng dự án khi còn hồ sơ chờ duyệt thì hồ sơ đó "treo" vĩnh viễn (FB03_DNG, UAT 14/10):
// nhắc việc bị tắt theo trạng thái đóng, còn người lập không được trả tiền.
async function projectClosureBlockers(projectId) {
  const result = await pool.query(
    `SELECT
       (SELECT COUNT(*)::int FROM project_cost_records
         WHERE project_id = $1 AND cost_type IN ('leader','payments') AND status IN ('pending','pending_pm','pending_admin')) AS pending_costs,
       (SELECT COALESCE(SUM(amount),0)::numeric FROM project_cost_records
         WHERE project_id = $1 AND cost_type IN ('leader','payments') AND status IN ('pending','pending_pm','pending_admin')) AS pending_amount,
       (SELECT COUNT(*)::int FROM attendance_entries WHERE project_id = $1 AND pm_approval_status = 'draft') AS draft_attendance`,
    [projectId],
  );
  const row = result.rows[0] || {};
  const blockers = [];
  if (row.pending_costs > 0) blockers.push(`${row.pending_costs} hồ sơ chi phí đang chờ duyệt (${Number(row.pending_amount).toLocaleString("vi-VN")} đ)`);
  if (row.draft_attendance > 0) blockers.push(`${row.draft_attendance} dòng chấm công chưa PM duyệt`);
  return blockers;
}

async function updateProject(id, payload, actor) {
  Object.assign(payload, await projectMembership.prepareManager(payload, await getProjectRow(id), actor));
  const status = payload.status || (payload.completed ? "completed" : "active");
  const prev = await pool.query("SELECT completed FROM projects WHERE id = $1", [id]);
  const wasCompleted = prev.rows[0]?.completed === true;
  if (status === "completed" && !wasCompleted && prev.rowCount) {
    const blockers = await projectClosureBlockers(id);
    if (blockers.length) {
      const error = new Error(`Chưa thể đóng dự án: còn ${blockers.join("; ")}. Duyệt hoặc trả lại hết rồi đóng.`);
      error.statusCode = 409;
      throw error;
    }
  }
  const result = await pool.query(
    `UPDATE projects
     SET name = $2,
         manager = CASE WHEN $19::boolean THEN $3 ELSE manager END,
         investor = $4,
         project_code = $5,
         leader = $6,
         leader_start_date = $7,
         leader_end_date = $8,
         leader_locked = $9,
         daily_rate = COALESCE($10, daily_rate),
         delivery_output_unit = COALESCE($11, delivery_output_unit),
         start_date = $12,
         end_date = $13,
         note = $14,
         status = $15,
         completed = $16,
         site_location = $17,
         manager_user_id = CASE WHEN $19::boolean THEN $18::uuid ELSE manager_user_id END,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      id,
      payload.name.trim(),
      String(payload.manager || "").trim(),
      payload.investor.trim(),
      payload.projectCode?.trim() || "",
      payload.leader?.trim() || "",
      payload.leaderStartDate || null,
      payload.leaderEndDate || null,
      Boolean(payload.leaderLocked),
      payload.dailyRate == null ? null : Number(payload.dailyRate),
      payload.deliveryOutputUnit == null ? null : String(payload.deliveryOutputUnit).trim(),
      payload.startDate,
      payload.endDate,
      payload.note || "",
      status,
      status === "completed",
      payload.siteLocation?.trim() || "",
      payload.managerUserId || null,
      isCostAdmin(actor),
    ],
  );

  if (!result.rowCount) return null;
  await syncHcnsProjectLeaders(id, payload.hcnsLeaders);
  const justCompleted = status === "completed" && !wasCompleted;
  appendEvent(status === "completed" ? "project.completed" : "project.updated", id);
  const refreshed = await pool.query("SELECT * FROM projects WHERE id = $1", [id]);
  const updated = toApiProject(refreshed.rows[0] || result.rows[0]);
  const withSummary = await withProjectLightSummary(updated);
  if (justCompleted) autoNotifyProjectEvent("project.completed", withSummary);
  return withSummary;
}

async function deleteProject(id) {
  const result = await pool.query("DELETE FROM projects WHERE id = $1 RETURNING *", [id]);
  return result.rows[0] ? toApiProject(result.rows[0]) : null;
}

async function updateProjectLeaderLock(id, locked) {
  const result = await pool.query(
    `UPDATE projects
     SET leader_locked = $2,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, Boolean(locked)],
  );

  if (!result.rowCount) return null;
  appendEvent(locked ? "project.leader.locked" : "project.leader.unlocked", id);
  return withProjectLightSummary(toApiProject(result.rows[0]));
}

async function listProjectTasks(projectId, actor = null) {
  const result = await pool.query(
    `WITH production_totals AS (
       SELECT task_id, COALESCE(SUM(quantity), 0)::numeric AS confirmed_produced_quantity
         FROM task_production_entries
        WHERE project_id = $1
          AND status = 'confirmed'
        GROUP BY task_id
     ),
     attendance_totals AS (
       -- Đếm chấm công gắn vào đầu việc: đây là thứ trực tiếp sinh ra lương, và là
       -- thứ mất liên kết khi xóa đầu việc (FK ON DELETE SET NULL) khiến lương bị
       -- tính lại theo giờ công thay vì theo sản lượng.
       SELECT work_task_id AS task_id, COUNT(*)::int AS attendance_rows
         FROM attendance_entries
        WHERE project_id = $1 AND work_task_id IS NOT NULL
        GROUP BY work_task_id
     ),
     acceptance_totals AS (
       SELECT
         CASE WHEN rework.parent_task_id IS NOT NULL THEN rework.parent_task_id ELSE pai.task_id END AS task_id,
         COALESCE(SUM(pai.accepted_volume), 0)::numeric AS accepted_volume,
         COALESCE(SUM(pai.rejected_volume), 0)::numeric AS rejected_volume
       FROM project_acceptance_items pai
       LEFT JOIN project_tasks rework ON rework.id = pai.task_id AND rework.task_kind = 'rework'
       WHERE pai.project_id = $1
       GROUP BY CASE WHEN rework.parent_task_id IS NOT NULL THEN rework.parent_task_id ELSE pai.task_id END
     )
     SELECT t.*,
            COALESCE(pt.confirmed_produced_quantity, 0)::numeric AS confirmed_produced_quantity,
            COALESCE(att.attendance_rows, 0)::int AS attendance_rows,
            COALESCE(acc.accepted_volume, 0)::numeric AS accepted_volume,
            COALESCE(acc.rejected_volume, 0)::numeric AS rejected_volume
       FROM project_tasks t
       LEFT JOIN production_totals pt ON pt.task_id = t.id
       LEFT JOIN attendance_totals att ON att.task_id = t.id
       LEFT JOIN acceptance_totals acc ON acc.task_id = t.id
      WHERE t.project_id = $1
      ORDER BY t.start_date ASC, t.created_at ASC`,
    [projectId],
  );
  const tasks = result.rows.map(toApiTask);
  if (!actor?.id) return tasks;
  const access = await getProjectAccess(projectId, actor);
  return tasks.map((task) => withTaskAllowedActions(task, actor, access));
}

async function createProjectTask(projectId, payload) {
  await ensureProjectOperationalDefaults(projectId);
  const id = randomUUID();
  const result = await pool.query(
    `INSERT INTO project_tasks (
       id, project_id, assignee, work_type, work_content, productivity_hours, work_volume, volume_unit, weight,
       milestone_code, pipeline_stage_code, delivery_output_factor, task_kind, parent_task_id, baseline_volume, target_productivity,
       dependency_note, start_date, end_date, status, note, planned_capacity_fte
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
     RETURNING *`,
    [
      id,
      projectId,
      String(payload.assignee || "").trim(),
      String(payload.workType || "").trim() || (isExternalTask(payload) ? EXTERNAL_TASK_DEFAULT_WORK_TYPE : ""),
      String(payload.workContent || "").trim(),
      Number(payload.productivityHours || 0),
      Number(payload.workVolume || 0),
      payload.volumeUnit?.trim() || "",
      resolveTaskWeight(payload),
      payload.milestoneCode || null,
      String(payload.pipelineStageCode || payload.pipeline_stage_code || "").trim().toUpperCase(),
      Math.max(Number(payload.deliveryOutputFactor ?? payload.delivery_output_factor ?? 0), 0),
      normalizeTaskKind(payload),
      payload.parentTaskId || payload.parent_task_id || null,
      Number(payload.baselineVolume ?? payload.baseline_volume ?? payload.workVolume ?? 0),
      Number(payload.targetProductivity ?? payload.target_productivity ?? payload.productivityHours ?? 0),
      payload.dependencyNote || payload.dependency_note || "",
      payload.startDate || null,
      payload.endDate || null,
      // Trạng thái không nhận từ payload nữa — tạo xong là suy ra ngay.
      derivedTaskStatus({ status: "planned", start_date: payload.startDate || "" }),
      payload.note || "",
      // Nhân sự tối thiểu là số tự tính; cột cũ giữ lại để các báo cáo đang đọc
      // nó vẫn thấy đúng con số, nhưng nguồn là công thức chứ không phải ô nhập.
      //
      // Phải quy null về 0: cột là NOT NULL DEFAULT 0, mà việc dự án lúc mới tạo
      // chưa có ngày (ngày ăn theo kế hoạch) nên công thức chưa tính ra được.
      requiredHeadcount(payload) ?? 0,
    ],
  );
  appendEvent("project.task.created", projectId);
  await refreshTaskStatusFromProduction(projectId, id);
  await recomputeMilestoneWeightsFromTasks(projectId);
  return toApiTask((await pool.query("SELECT * FROM project_tasks WHERE id = $1", [id])).rows[0]);
}

async function updateProjectTask(projectId, taskId, payload) {
  const result = await pool.query(
    `UPDATE project_tasks
     SET assignee = $3,
         work_type = $4,
         work_content = $5,
         productivity_hours = $6,
         work_volume = $7,
         volume_unit = $8,
         weight = $9,
         milestone_code = COALESCE($10, milestone_code),
         pipeline_stage_code = $11,
         delivery_output_factor = COALESCE($12, delivery_output_factor),
         task_kind = $13,
         parent_task_id = $14,
         baseline_volume = $15,
         target_productivity = $16,
         dependency_note = $17,
         start_date = $18,
         end_date = $19,
         -- Không đụng vào cột status: trạng thái suy ra từ ngày + sản lượng
         -- (refreshTaskStatusFromProduction), sửa đầu việc không được đá nó về planned.
         note = $20,
         planned_capacity_fte = $21,
         updated_at = NOW()
     WHERE project_id = $1 AND id = $2
     RETURNING *`,
    [
      projectId,
      taskId,
      String(payload.assignee || "").trim(),
      String(payload.workType || "").trim() || (isExternalTask(payload) ? EXTERNAL_TASK_DEFAULT_WORK_TYPE : ""),
      String(payload.workContent || "").trim(),
      Number(payload.productivityHours || 0),
      Number(payload.workVolume || 0),
      payload.volumeUnit?.trim() || "",
      resolveTaskWeight(payload),
      payload.milestoneCode || null,
      String(payload.pipelineStageCode || payload.pipeline_stage_code || "").trim().toUpperCase(),
      payload.deliveryOutputFactor == null && payload.delivery_output_factor == null
        ? null
        : Math.max(Number(payload.deliveryOutputFactor ?? payload.delivery_output_factor), 0),
      normalizeTaskKind(payload),
      payload.parentTaskId || payload.parent_task_id || null,
      Number(payload.baselineVolume ?? payload.baseline_volume ?? payload.workVolume ?? 0),
      Number(payload.targetProductivity ?? payload.target_productivity ?? payload.productivityHours ?? 0),
      payload.dependencyNote || payload.dependency_note || "",
      payload.startDate || null,
      payload.endDate || null,
      payload.note || "",
      requiredHeadcount(payload) ?? 0,
    ],
  );

  if (!result.rowCount) return null;
  appendEvent("project.task.updated", projectId);
  await refreshTaskStatusFromProduction(projectId, taskId);
  await recomputeMilestoneWeightsFromTasks(projectId);
  return toApiTask((await pool.query("SELECT * FROM project_tasks WHERE id = $1", [taskId])).rows[0]);
}

async function transitionProjectTask(projectId, taskId, action, payload = {}, actor = {}) {
  const transition = TASK_TRANSITIONS[action];
  if (!transition) {
    const error = new Error("Hành động chuyển trạng thái công việc không hợp lệ.");
    error.statusCode = 400;
    throw error;
  }
  const current = await pool.query("SELECT * FROM project_tasks WHERE project_id = $1 AND id = $2", [projectId, taskId]);
  if (!current.rowCount) {
    const error = new Error("Không tìm thấy công việc.");
    error.statusCode = 404;
    throw error;
  }
  const currentTask = toApiTask(current.rows[0]);
  const access = await getProjectAccess(projectId, actor);
  const allowedActions = taskAllowedActions(currentTask, actor, access);
  if (!allowedActions.includes(action)) {
    const error = new Error("Bạn không được thực hiện hành động này ở trạng thái hiện tại.");
    error.statusCode = taskActorScope(currentTask, actor, access).canManage || taskActorScope(currentTask, actor, access).assignedSupport ? 409 : 403;
    throw error;
  }
  const reason = String(payload.reason || "").trim();
  if (transition.reasonRequired && !reason) {
    const error = new Error("Vui lòng nhập lý do cho thao tác này.");
    error.statusCode = 400;
    throw error;
  }
  const note = String(payload.note || payload.result || "").trim();
  const updated = await pool.query(
    `UPDATE project_tasks
        SET status = $4,
            note = CASE WHEN $5::text <> '' THEN $5 ELSE note END,
            status_locked_at = CASE WHEN $6::boolean THEN NOW() WHEN $7::boolean THEN NULL ELSE status_locked_at END,
            status_locked_by = CASE WHEN $6::boolean THEN $8 WHEN $7::boolean THEN NULL ELSE status_locked_by END,
            updated_at = NOW()
      WHERE project_id = $1 AND id = $2 AND status = $3
      RETURNING *`,
    [
      projectId, taskId, current.rows[0].status, transition.to, note,
      Boolean(transition.lock), Boolean(transition.unlock),
      String(actor.id || actor.username || ""),
    ],
  );
  if (!updated.rowCount) {
    const error = new Error("Công việc vừa được cập nhật ở nơi khác. Vui lòng tải lại dữ liệu.");
    error.statusCode = 409;
    throw error;
  }
  appendEvent(`project.task.${action}`, projectId);
  // Mở lại thì trả về 'planned' rồi để công thức quyết định: đã qua ngày bắt đầu
  // hoặc đã có sản lượng thì phải nhảy thẳng sang 'đang thực hiện'.
  // Chỉ những chuyển trạng thái GỠ ghim mới cần tính lại theo dữ liệu; hành động
  // có ghim (complete/reopen) đã tự quyết định trạng thái, tính lại là đá đổ nó.
  if (["resume", "restore"].includes(action)) await refreshTaskStatusFromProduction(projectId, taskId);
  return {
    before: currentTask,
    after: withTaskAllowedActions(toApiTask(updated.rows[0]), actor, access),
    reason,
  };
}

/**
 * Đầu việc nào đang dính dữ liệu lương/sản lượng.
 *
 * Luôn hỏi lại DB ngay trước khi xóa: `allowedActions` gửi kèm danh sách có thể
 * đã cũ (người khác vừa chấm công xong), mà đây là thao tác không hoàn tác được.
 */
async function findTasksWithPayrollData(projectId, taskIds = []) {
  if (!taskIds.length) return new Map();
  const result = await pool.query(
    `SELECT t.id,
            COALESCE(t.work_content, t.work_type) AS name,
            (SELECT COUNT(*) FROM attendance_entries a WHERE a.work_task_id = t.id)::int AS attendance_rows,
            (SELECT COUNT(*) FROM task_production_entries p WHERE p.task_id = t.id)::int AS production_rows
       FROM project_tasks t
      WHERE t.project_id = $1 AND t.id = ANY($2::uuid[])`,
    [projectId, taskIds],
  );
  return new Map(result.rows
    .filter((row) => row.attendance_rows > 0 || row.production_rows > 0)
    .map((row) => [row.id, row]));
}

/** Ném 403 nếu người này không được xóa những đầu việc đã có dữ liệu lương. */
async function assertTasksDeletable(projectId, taskIds, actor) {
  if (canDeleteTaskWithPayrollData(actor)) return;
  const locked = await findTasksWithPayrollData(projectId, taskIds);
  if (!locked.size) return;
  const names = [...locked.values()].map((row) => row.name).filter(Boolean);
  const error = new Error(`${PAYROLL_TASK_DELETE_DENIED}${names.length ? ` (${names.slice(0, 5).join(", ")})` : ""}`);
  error.statusCode = 403;
  throw error;
}

async function deleteProjectTask(projectId, taskId) {
  const result = await pool.query("DELETE FROM project_tasks WHERE project_id = $1 AND id = $2", [
    projectId,
    taskId,
  ]);
  return result.rowCount > 0;
}

function toApiProductionEntry(row = {}) {
  return {
    id: row.id,
    projectId: row.project_id,
    taskId: row.task_id,
    workDate: dateText(row.work_date),
    shiftCode: row.shift_code || "HC",
    performerType: row.performer_type || "person",
    performerId: row.performer_id || "",
    performerName: row.performer_name || "",
    quantity: Number(row.quantity || 0),
    unit: row.unit || "",
    source: row.source || "manual",
    sourceKey: row.source_key || "",
    status: row.status || "draft",
    createdBy: row.created_by || "",
    confirmedBy: row.confirmed_by || "",
    confirmedAt: row.confirmed_at || null,
    adjustmentReason: row.adjustment_reason || "",
    note: row.note || "",
    taskName: row.task_name || "",
    taskWorkType: row.task_work_type || "",
    taskWorkContent: row.task_work_content || "",
    milestoneCode: row.milestone_code || "",
    pipelineStageCode: row.pipeline_stage_code || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function productionAuditSummary(entry = {}) {
  return {
    id: entry.id || "",
    taskId: entry.taskId ?? entry.task_id ?? "",
    workDate: dateText(entry.workDate ?? entry.work_date),
    shiftCode: entry.shiftCode ?? entry.shift_code ?? "",
    performer: entry.performerName ?? entry.performer_name ?? "",
    quantity: auditNumber(entry.quantity),
    unit: entry.unit || "",
    status: entry.status || "",
    source: entry.source || "manual",
  };
}

function validateProductionEntry(payload = {}) {
  if (!payload.taskId && !payload.task_id) return "Thiếu WBS/công việc sản lượng";
  if (!payload.workDate && !payload.work_date) return "Thiếu ngày sản lượng";
  if (!payload.performerName && !payload.performer_name && !payload.performerId && !payload.performer_id) return "Thiếu người hoặc nhóm thực hiện";
  const quantity = Number(payload.quantity || 0);
  if (!Number.isFinite(quantity) || quantity <= 0) return "Số lượng sản lượng phải lớn hơn 0";
  const status = payload.status || "draft";
  if (!PRODUCTION_STATUSES.includes(status)) return "Trạng thái sản lượng không hợp lệ";
  return "";
}

/**
 * Trạng thái đầu việc suy ra từ dữ liệu, theo đúng thứ tự ưu tiên này:
 *
 *  1. `paused` / `cancelled` — do người quyết định, không đè lên;
 *  2. `accepted` — đã nghiệm thu;
 *  3. `completed` — sản lượng xác nhận đã đủ khối lượng kế hoạch;
 *  4. `in_progress` — có sản lượng/chấm công, HOẶC đã tới ngày bắt đầu;
 *  5. `planned` — còn lại.
 *
 * Luật số 4 là thứ người dùng yêu cầu: tới ngày bắt đầu thì mặc nhiên là đang
 * thực hiện, không phải chờ ai bấm nút.
 */
function derivedTaskStatus(row = {}, today = todayInVietnam()) {
  const current = normalizeTaskStatus(row.status);
  if (["paused", "cancelled", "accepted"].includes(current)) return current;
  // Đã chốt tay ("Hoàn thành") thì giữ nguyên — công thức không được đá về
  // đang thực hiện chỉ vì sản lượng chưa đủ khối lượng kế hoạch. Gỡ bằng "Hoàn trả".
  if (row.status_locked_at ?? row.statusLockedAt) return current;
  const baseline = Number(row.baseline_volume ?? row.baselineVolume ?? 0);
  const confirmed = Number(row.confirmed_quantity ?? row.confirmedQuantity ?? 0);
  if (baseline > 0 && confirmed >= baseline) return "completed";
  if (confirmed > 0) return "in_progress";
  const startDate = dateText(row.start_date ?? row.startDate);
  if (startDate && startDate <= today) return "in_progress";
  return "planned";
}

async function refreshTaskStatusFromProduction(projectId, taskId) {
  if (!projectId || !taskId) return;
  const result = await pool.query(
    `SELECT t.status, t.start_date, t.status_locked_at,
            COALESCE(t.baseline_volume, t.work_volume, 0)::numeric AS baseline_volume,
            COALESCE(SUM(pe.quantity) FILTER (WHERE pe.status = 'confirmed'), 0)::numeric AS confirmed_quantity
       FROM project_tasks t
       LEFT JOIN task_production_entries pe ON pe.task_id = t.id
      WHERE t.project_id = $1 AND t.id = $2
      GROUP BY t.id`,
    [projectId, taskId],
  );
  const row = result.rows[0];
  if (!row) return;
  const status = derivedTaskStatus(row);
  await pool.query("UPDATE project_tasks SET status = $3, updated_at = NOW() WHERE project_id = $1 AND id = $2 AND status <> $3", [projectId, taskId, status]);
}

/**
 * Chạy lại trạng thái suy ra cho toàn dự án.
 *
 * Cần thiết vì luật "tới ngày bắt đầu là đang thực hiện" phụ thuộc ngày hôm nay
 * chứ không phụ thuộc thao tác nào — không quét lại thì đầu việc đứng mãi ở
 * "Chưa thực hiện" cho tới lúc có người ghi sản lượng. Gọi khi mở danh sách
 * công việc và sau khi đổ ngày từ kế hoạch xuống.
 */
async function refreshProjectTaskStatuses(projectId) {
  if (!isUuid(projectId)) return;
  const tasks = await pool.query(
    `SELECT t.id, t.status, t.start_date, t.status_locked_at,
            COALESCE(t.baseline_volume, t.work_volume, 0)::numeric AS baseline_volume,
            COALESCE(SUM(pe.quantity) FILTER (WHERE pe.status = 'confirmed'), 0)::numeric AS confirmed_quantity
       FROM project_tasks t
       LEFT JOIN task_production_entries pe ON pe.task_id = t.id
      WHERE t.project_id = $1
      GROUP BY t.id`,
    [projectId],
  );
  const today = todayInVietnam();
  for (const row of tasks.rows) {
    const status = derivedTaskStatus(row, today);
    if (status === normalizeTaskStatus(row.status)) continue;
    await pool.query("UPDATE project_tasks SET status = $2, updated_at = NOW() WHERE id = $1", [row.id, status]);
  }
}

function productionFiltersFromSearch(searchParams = new URLSearchParams()) {
  return {
    fromDate: searchParams.get("fromDate") || searchParams.get("from") || "",
    toDate: searchParams.get("toDate") || searchParams.get("to") || "",
    status: searchParams.get("status") || "",
    taskId: searchParams.get("taskId") || "",
  };
}

async function listProductionEntries(projectId, filters = {}) {
  const params = [projectId];
  const clauses = ["pe.project_id = $1"];
  if (filters.fromDate) { params.push(filters.fromDate); clauses.push(`pe.work_date >= $${params.length}`); }
  if (filters.toDate) { params.push(filters.toDate); clauses.push(`pe.work_date <= $${params.length}`); }
  if (filters.status && PRODUCTION_STATUSES.includes(filters.status)) { params.push(filters.status); clauses.push(`pe.status = $${params.length}`); }
  if (filters.taskId && isUuid(filters.taskId)) { params.push(filters.taskId); clauses.push(`pe.task_id = $${params.length}`); }
  const result = await pool.query(
    `SELECT pe.*,
            CONCAT_WS(' - ', NULLIF(t.work_type, ''), NULLIF(t.work_content, '')) AS task_name,
            t.work_type AS task_work_type,
            t.work_content AS task_work_content,
            t.milestone_code,
            t.pipeline_stage_code
       FROM task_production_entries pe
       JOIN project_tasks t ON t.id = pe.task_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY pe.work_date DESC, pe.created_at DESC`,
    params,
  );
  return result.rows.map(toApiProductionEntry);
}

async function getProductionEntry(projectId, entryId) {
  const result = await pool.query(
    `SELECT pe.*,
            CONCAT_WS(' - ', NULLIF(t.work_type, ''), NULLIF(t.work_content, '')) AS task_name,
            t.work_type AS task_work_type,
            t.work_content AS task_work_content,
            t.milestone_code,
            t.pipeline_stage_code
       FROM task_production_entries pe
       JOIN project_tasks t ON t.id = pe.task_id
      WHERE pe.project_id = $1 AND pe.id = $2`,
    [projectId, entryId],
  );
  return result.rows[0] || null;
}

async function normalizeProductionPayload(projectId, payload = {}, actor = null) {
  const taskId = payload.taskId || payload.task_id || "";
  const task = await pool.query("SELECT id, volume_unit FROM project_tasks WHERE project_id = $1 AND id = $2", [projectId, taskId]);
  if (!task.rowCount) {
    const error = new Error("Không tìm thấy WBS/công việc sản lượng trong dự án.");
    error.statusCode = 400;
    throw error;
  }
  const status = PRODUCTION_STATUSES.includes(payload.status) ? payload.status : "draft";
  return {
    taskId,
    workDate: payload.workDate || payload.work_date,
    shiftCode: String(payload.shiftCode || payload.shift_code || "HC").trim() || "HC",
    performerType: ["person", "team"].includes(payload.performerType || payload.performer_type) ? (payload.performerType || payload.performer_type) : "person",
    performerId: String(payload.performerId || payload.performer_id || "").trim(),
    performerName: String(payload.performerName || payload.performer_name || "").trim(),
    quantity: Number(payload.quantity || 0),
    unit: String(payload.unit || task.rows[0].volume_unit || "").trim(),
    source: String(payload.source || "manual").trim() || "manual",
    sourceKey: payload.sourceKey || payload.source_key || null,
    status,
    createdBy: actor?.id || actor?.username || "",
    confirmedBy: status === "confirmed" ? (actor?.id || actor?.username || "") : "",
    confirmedAt: status === "confirmed" ? new Date().toISOString() : null,
    adjustmentReason: String(payload.adjustmentReason || payload.adjustment_reason || payload.reason || "").trim(),
    note: String(payload.note || "").trim(),
  };
}

async function createProductionEntry(projectId, payload, actor = null) {
  const data = await normalizeProductionPayload(projectId, payload, actor);
  const result = await pool.query(
    `INSERT INTO task_production_entries (
       id, project_id, task_id, work_date, shift_code, performer_type, performer_id, performer_name,
       quantity, unit, source, source_key, status, created_by, confirmed_by, confirmed_at,
       adjustment_reason, note, after_snapshot
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
     RETURNING *`,
    [
      randomUUID(),
      projectId,
      data.taskId,
      data.workDate,
      data.shiftCode,
      data.performerType,
      data.performerId,
      data.performerName,
      data.quantity,
      data.unit,
      data.source,
      data.sourceKey,
      data.status,
      data.createdBy,
      data.confirmedBy,
      data.confirmedAt,
      data.adjustmentReason,
      data.note,
      data,
    ],
  );
  if (data.status === "confirmed") await refreshTaskStatusFromProduction(projectId, data.taskId);
  return toApiProductionEntry(result.rows[0]);
}

async function updateProductionEntry(projectId, entryId, payload, actor = null) {
  const current = await getProductionEntry(projectId, entryId);
  if (!current) return null;
  const merged = { ...toApiProductionEntry(current), ...payload, taskId: payload.taskId || payload.task_id || current.task_id };
  if (current.status === "confirmed") requireReason(payload, "điều chỉnh sản lượng đã xác nhận");
  const data = await normalizeProductionPayload(projectId, merged, actor);
  const result = await pool.query(
    `UPDATE task_production_entries
        SET task_id = $3,
            work_date = $4,
            shift_code = $5,
            performer_type = $6,
            performer_id = $7,
            performer_name = $8,
            quantity = $9,
            unit = $10,
            source = $11,
            source_key = $12,
            status = $13,
            confirmed_by = CASE WHEN $13 = 'confirmed' THEN COALESCE(NULLIF(confirmed_by, ''), $14) ELSE '' END,
            confirmed_at = CASE WHEN $13 = 'confirmed' THEN COALESCE(confirmed_at, NOW()) ELSE NULL END,
            adjustment_reason = $15,
            note = $16,
            before_snapshot = $17,
            after_snapshot = $18,
            updated_at = NOW()
      WHERE project_id = $1 AND id = $2
      RETURNING *`,
    [
      projectId,
      entryId,
      data.taskId,
      data.workDate,
      data.shiftCode,
      data.performerType,
      data.performerId,
      data.performerName,
      data.quantity,
      data.unit,
      data.source,
      data.sourceKey,
      data.status,
      actor?.id || actor?.username || "",
      data.adjustmentReason,
      data.note,
      toApiProductionEntry(current),
      data,
    ],
  );
  await refreshTaskStatusFromProduction(projectId, current.task_id);
  await refreshTaskStatusFromProduction(projectId, data.taskId);
  return toApiProductionEntry(result.rows[0]);
}

async function confirmProductionEntry(projectId, entryId, actor = null) {
  const current = await getProductionEntry(projectId, entryId);
  if (!current) return null;
  const result = await pool.query(
    `UPDATE task_production_entries
        SET status = 'confirmed',
            confirmed_by = $3,
            confirmed_at = NOW(),
            updated_at = NOW()
      WHERE project_id = $1 AND id = $2
      RETURNING *`,
    [projectId, entryId, actor?.id || actor?.username || ""],
  );
  await refreshTaskStatusFromProduction(projectId, result.rows[0]?.task_id || current.task_id);
  return result.rows[0] ? toApiProductionEntry(result.rows[0]) : null;
}

// ============ CONSTRUCTION PLAN + DAILY WBS PROGRESS ============
// PLAN_MILESTONE_STAGES / planMilestoneStage / planMilestoneLabel khai báo cùng
// chỗ với danh mục mốc dự án (đầu file) — một danh sách dùng chung cho cả kế
// hoạch lẫn WBS.

/** Loại công việc của dòng kế hoạch: 'wbs' (có sản lượng) hoặc 'external' (việc ngoài). */
function planWorkKind(value) {
  const key = normalizeLookup(value);
  if (!key) return "wbs";
  if (["external", "viec ngoai", "cong viec ngoai", "ngoai", "ngoai wbs"].includes(key)) return "external";
  return "wbs";
}

function planWorkKindLabel(kind) {
  return kind === "external" ? "Việc ngoài" : "WBS";
}

function constructionItemType(itemNo = "") {
  const value = String(itemNo).trim();
  if (/^[IVXLCDM]+$/i.test(value)) return { itemType: "phase", level: 0 };
  if (/^\d+$/.test(value)) return { itemType: "group", level: 1 };
  return { itemType: "task", level: 2 };
}

function normalizeConstructionItems(input = []) {
  const items = [];
  let phaseKey = "";
  let groupKey = "";
  (Array.isArray(input) ? input : []).forEach((raw, index) => {
    const itemNo = String(raw.itemNo || raw.item_no || raw.tt || "").trim();
    const content = String(raw.content || raw.name || raw["Nội dung công việc"] || "").trim();
    const startDate = dateText(raw.startDate || raw.start_date || raw["Ngày bắt đầu"]);
    const endDate = dateText(raw.endDate || raw.end_date || raw["Ngày hoàn thành"]);
    const type = constructionItemType(itemNo);
    const clientKey = String(raw.clientKey || raw.id || `row-${index + 1}`);
    const predecessorKey = String(raw.predecessorKey || raw.predecessorClientKey || raw.predecessorId || raw.predecessor_id || "");
    const rawDependencyType = String(raw.dependencyType || raw.dependency_type || "FS").trim().toUpperCase();
    const dependencyToken = rawDependencyType.split(/\s+/)[0] || "FS";
    const dependencyType = ["FS","SS","FF","SF"].includes(dependencyToken) ? dependencyToken : rawDependencyType;
    const lagDays = Math.trunc(Number(raw.lagDays ?? raw.lag_days ?? 0));
    const wbsReference = String(raw.wbsReference || raw.wbs_reference || raw["WBS tham chiếu"] || "Không gắn WBS").trim() || "Không gắn WBS";
    const milestoneInput = String(raw.milestoneStage ?? raw.milestone_stage ?? raw["Mốc"] ?? raw.milestone ?? "").trim();
    const milestoneStage = planMilestoneStage(milestoneInput);
    const workKind = planWorkKind(raw.workKind ?? raw.work_kind ?? raw["Loại công việc"]);
    if (type.level === 0) { phaseKey = clientKey; groupKey = ""; }
    if (type.level === 1) groupKey = clientKey;
    const parentKey = type.level === 0 ? "" : type.level === 1 ? phaseKey : (groupKey || phaseKey);
    items.push({ clientKey, parentKey, predecessorKey, dependencyType, lagDays, wbsReference, milestoneInput, milestoneStage, workKind, itemNo, content, startDate, endDate, ...type, sortOrder: index + 1 });
  });
  // Mốc kế thừa xuống: PM chỉ cần ghi mốc ở dòng giai đoạn/nhóm, dòng con tự
  // nhận theo cha — đúng như bảng mẫu (cột Mốc lặp lại cho mọi dòng con).
  const byClientKey = new Map(items.map((item) => [item.clientKey, item]));
  items.forEach((item) => {
    if (item.milestoneStage) return;
    let cursor = byClientKey.get(item.parentKey);
    const seen = new Set();
    while (cursor && !seen.has(cursor.clientKey)) {
      if (cursor.milestoneStage) { item.milestoneStage = cursor.milestoneStage; return; }
      seen.add(cursor.clientKey);
      cursor = byClientKey.get(cursor.parentKey);
    }
  });
  const keyByItemNo = new Map(items.map((item) => [String(item.itemNo || "").trim().toLowerCase(), item.clientKey]));
  const keySet = new Set(items.map((item) => item.clientKey));
  items.forEach((item) => {
    const predecessor = String(item.predecessorKey || "").trim();
    // Khoá tiền nhiệm chết (dòng bị xoá / bảng bị import lại re-key) không được
    // giữ nguyên chuỗi rác: giữ lại thì hoặc lọt xuống DB thành FK sai, hoặc
    // biến mất im lặng. Trả null để validate báo đúng "không tìm thấy tiền nhiệm".
    if (predecessor && !keySet.has(predecessor)) item.predecessorKey = keyByItemNo.get(predecessor.toLowerCase()) || null;
  });
  return items;
}

function validateConstructionItems(input = []) {
  const items = normalizeConstructionItems(input);
  const errors = [];
  if (!items.length) errors.push({ row: 0, field: "items", message: "Kế hoạch phải có ít nhất một dòng." });
  const byKey = new Map(items.map((item) => [item.clientKey, item]));
  const siblingNos = new Set();
  items.forEach((item, index) => {
    const row = index + 1;
    if (!item.itemNo) errors.push({ row, field: "itemNo", message: "Thiếu TT." });
    if (!item.content) errors.push({ row, field: "content", message: "Thiếu nội dung công việc." });
    if (!item.startDate) errors.push({ row, field: "startDate", message: "Ngày bắt đầu không hợp lệ." });
    if (!item.endDate) errors.push({ row, field: "endDate", message: "Ngày hoàn thành không hợp lệ." });
    if (item.startDate && item.endDate && item.endDate < item.startDate) errors.push({ row, field: "endDate", message: "Ngày hoàn thành phải từ ngày bắt đầu trở đi." });
    if (item.level > 0 && !item.parentKey) errors.push({ row, field: "itemNo", message: "Dòng chưa nằm trong giai đoạn/nhóm cha." });
    const parent = byKey.get(item.parentKey);
    if (parent && item.startDate && item.endDate && (item.startDate < parent.startDate || item.endDate > parent.endDate)) {
      errors.push({ row, field: "dates", message: `Thời gian phải nằm trong dòng cha ${parent.itemNo}.` });
    }
    const siblingKey = `${item.parentKey}:${item.itemNo.toLowerCase()}`;
    if (siblingNos.has(siblingKey)) errors.push({ row, field: "itemNo", message: "TT bị trùng trong cùng một nhóm." });
    siblingNos.add(siblingKey);
    // Mốc sai chính tả phải báo ngay lúc nhập, đừng để lọt tới lúc gửi duyệt
    // rồi mới bảo "chưa có nội dung cho mốc Nghiệm thu dự án".
    if (item.milestoneInput && !item.milestoneStage) errors.push({ row, field: "milestoneStage", message: `Mốc "${item.milestoneInput}" không hợp lệ. Chọn: ${PLAN_MILESTONE_STAGES.map((stage) => stage.label).join(" · ")}.` });
    if (!["FS","SS","FF","SF"].includes(item.dependencyType)) errors.push({ row, field: "dependencyType", message: "Quan hệ phải là FS, SS, FF hoặc SF." });
    if (!Number.isInteger(item.lagDays) || item.lagDays < -365 || item.lagDays > 365) errors.push({ row, field: "lagDays", message: "Độ trễ phải từ -365 đến 365 ngày." });
    if (!item.predecessorKey) return;
    const predecessor = byKey.get(item.predecessorKey);
    if (!predecessor) { errors.push({ row, field: "predecessor", message: "Không tìm thấy công việc tiền nhiệm." }); return; }
    if (predecessor.clientKey === item.clientKey) { errors.push({ row, field: "predecessor", message: "Công việc không thể phụ thuộc chính nó." }); return; }
    if (!item.startDate || !item.endDate || !predecessor.startDate || !predecessor.endDate) return;
    const addLag = (value) => addDaysText(value, item.lagDays);
    const invalid = item.dependencyType === "FS" ? item.startDate < addLag(predecessor.endDate)
      : item.dependencyType === "SS" ? item.startDate < addLag(predecessor.startDate)
        : item.dependencyType === "FF" ? item.endDate < addLag(predecessor.endDate)
          : item.endDate < addLag(predecessor.startDate);
    if (invalid) errors.push({ row, field: "dependency", message: `Ngày chưa thỏa quan hệ ${item.dependencyType}${item.lagDays ? ` ${item.lagDays > 0 ? "+" : ""}${item.lagDays} ngày` : ""} với dòng ${predecessor.itemNo}.` });
  });
  items.forEach((item, index) => {
    const visited = new Set([item.clientKey]); let cursor = item;
    while (cursor.predecessorKey) {
      if (visited.has(cursor.predecessorKey)) { errors.push({ row: index + 1, field: "predecessor", message: "Quan hệ công việc tạo thành vòng lặp." }); break; }
      visited.add(cursor.predecessorKey); cursor = byKey.get(cursor.predecessorKey); if (!cursor) break;
    }
  });
  return { items, errors };
}

function parseQuotedTabularText(input = "") {
  const rows = []; let row = []; let cell = ""; let quoted = false;
  const text = String(input || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { cell += '"'; index += 1; }
      else quoted = !quoted;
    } else if (char === "\t" && !quoted) { row.push(cell); cell = ""; }
    else if (char === "\n" && !quoted) { row.push(cell); if (row.some((value) => String(value).trim())) rows.push(row); row = []; cell = ""; }
    else cell += char;
  }
  row.push(cell); if (row.some((value) => String(value).trim())) rows.push(row);
  return rows;
}

function isConstructionHeaderRow(row = []) {
  const first = normalizeLookup(row[0] || "");
  const second = normalizeLookup(row[1] || "");
  return ["tt", "stt"].includes(first) || second.includes("noi dung cong viec");
}

function fitConstructionParentDates(input = []) {
  const items = normalizeConstructionItems(input).map((item) => ({ ...item }));
  const byKey = new Map(items.map((item) => [item.clientKey, item]));
  const adjustments = [];
  [...items].reverse().forEach((item) => {
    if (!item.parentKey || !item.startDate || !item.endDate) return;
    const parent = byKey.get(item.parentKey);
    if (!parent) return;
    const beforeStart = parent.startDate, beforeEnd = parent.endDate;
    if (!parent.startDate || item.startDate < parent.startDate) parent.startDate = item.startDate;
    if (!parent.endDate || item.endDate > parent.endDate) parent.endDate = item.endDate;
    if (parent.startDate !== beforeStart || parent.endDate !== beforeEnd) adjustments.push({ itemNo: parent.itemNo, content: parent.content, beforeStart, beforeEnd, afterStart: parent.startDate, afterEnd: parent.endDate, reason: `Mở rộng theo dòng con ${item.itemNo}` });
  });
  return { items, adjustments: adjustments.reverse() };
}

function constructionVersionApi(row, items = []) {
  return {
    id: row.id, projectId: row.project_id, version: Number(row.version), status: row.status,
    title: row.title || `Kế hoạch V${row.version}`, revisionReason: row.revision_reason || "",
    createdBy: row.created_by || "", submittedBy: row.submitted_by || "", submittedAt: row.submitted_at,
    reviewedBy: row.reviewed_by || "", reviewedAt: row.reviewed_at, reviewReason: row.review_reason || "",
    sourceVersionId: row.source_version_id || null, createdAt: row.created_at, updatedAt: row.updated_at,
    fromPlanBuilder: Boolean(row.builder_payload), builderSyncOnApproval: Boolean(row.builder_payload?.wbsSync?.length),
    items: items.map((item) => ({ id: item.id, parentId: item.parent_id, predecessorId: item.predecessor_id || null, dependencyType: item.dependency_type || "FS", lagDays: Number(item.lag_days || 0), wbsReference: item.wbs_reference || "Không gắn WBS", milestoneStage: item.milestone_stage || "", milestoneLabel: planMilestoneLabel(item.milestone_stage || ""), workKind: item.work_kind || "wbs", itemNo: item.item_no, content: item.content, itemType: item.item_type, level: Number(item.level), sortOrder: Number(item.sort_order), startDate: dateText(item.start_date), endDate: dateText(item.end_date) })),
  };
}

async function listConstructionPlans(projectId) {
  await pool.query("ALTER TABLE construction_plan_items ADD COLUMN IF NOT EXISTS wbs_reference TEXT NOT NULL DEFAULT 'Không gắn WBS'");
  await pool.query("ALTER TABLE construction_plan_items ADD COLUMN IF NOT EXISTS milestone_stage TEXT");
  await pool.query("ALTER TABLE construction_plan_items ADD COLUMN IF NOT EXISTS work_kind TEXT NOT NULL DEFAULT 'wbs'");
  const versions = await pool.query("SELECT * FROM construction_plan_versions WHERE project_id=$1 ORDER BY version DESC", [projectId]);
  const items = await pool.query("SELECT * FROM construction_plan_items WHERE project_id=$1 ORDER BY version_id, sort_order", [projectId]);
  return versions.rows.map((row) => constructionVersionApi(row, items.rows.filter((item) => item.version_id === row.id)));
}

async function saveConstructionPlan(projectId, versionId, payload, actor, create = false) {
  const checked = validateConstructionItems(payload.items || []);
  if (checked.errors.length) { const error = new Error("Kế hoạch còn dữ liệu không hợp lệ."); error.statusCode = 400; error.details = checked.errors; throw error; }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let versionRow;
    if (create) {
      const existing = await client.query("SELECT COALESCE(MAX(version),0) max_version FROM construction_plan_versions WHERE project_id=$1", [projectId]);
      if (Number(existing.rows[0].max_version) > 0) { const error = new Error("Dự án đã có kế hoạch gốc; hãy tạo phiên bản điều chỉnh."); error.statusCode = 409; throw error; }
      versionId = randomUUID();
      const inserted = await client.query(`INSERT INTO construction_plan_versions(id,project_id,version,status,title,created_by) VALUES($1,$2,1,'draft',$3,$4) RETURNING *`, [versionId, projectId, String(payload.title || "Kế hoạch gốc V1"), actor.id || actor.username]);
      versionRow = inserted.rows[0];
    } else {
      const current = await client.query("SELECT * FROM construction_plan_versions WHERE id=$1 AND project_id=$2 FOR UPDATE", [versionId, projectId]);
      if (!current.rowCount) { const error = new Error("Không tìm thấy phiên bản kế hoạch."); error.statusCode = 404; throw error; }
      // Kế hoạch đã duyệt là bất biến: đó là mốc cam kết để đối chiếu tiến độ.
      // Muốn đổi thì phải đi qua "Tạo yêu cầu điều chỉnh" (clone sang bản nháp
      // mới rồi gửi duyệt lại), chứ không sửa đè lên bản đang áp dụng.
      if (current.rows[0].status !== "draft") { const error = new Error("Kế hoạch đã duyệt không được sửa. Hãy dùng \"Tạo yêu cầu điều chỉnh\" để lập phiên bản mới."); error.statusCode = 409; throw error; }
      const directReason = String(payload.revisionReason || "").trim();
      const updated = await client.query("UPDATE construction_plan_versions SET title=$3,revision_reason=$4,updated_at=NOW() WHERE id=$1 AND project_id=$2 RETURNING *", [versionId, projectId, String(payload.title || current.rows[0].title), directReason || String(current.rows[0].revision_reason || "")]);
      versionRow = updated.rows[0];
      await client.query("DELETE FROM construction_plan_items WHERE version_id=$1", [versionId]);
    }
    const idByClient = new Map(checked.items.map((item) => [item.clientKey, randomUUID()]));
    // Hai pha, giống đường clone bên dưới. `parent_id`/`predecessor_id` là FK tự
    // trỏ và KHÔNG deferrable, nên chèn theo thứ tự danh sách sẽ vỡ ngay khi một
    // dòng nhận tiền nhiệm là dòng đứng SAU nó (rất thường gặp: bấm "↑ Lên", hay
    // quan hệ SS/FF/SF). Chèn rỗng trước, nối quan hệ sau thì thứ tự không còn ý nghĩa.
    for (const item of checked.items) {
      await client.query(`INSERT INTO construction_plan_items(id,version_id,project_id,parent_id,predecessor_id,dependency_type,lag_days,wbs_reference,milestone_stage,work_kind,item_no,content,item_type,level,sort_order,start_date,end_date) VALUES($1,$2,$3,NULL,NULL,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`, [idByClient.get(item.clientKey), versionId, projectId, item.dependencyType, item.lagDays, item.wbsReference || "Không gắn WBS", item.milestoneStage || null, item.workKind || "wbs", item.itemNo, item.content, item.itemType, item.level, item.sortOrder, item.startDate, item.endDate]);
    }
    for (const item of checked.items) {
      const parentId = item.parentKey ? idByClient.get(item.parentKey) || null : null;
      const predecessorId = item.predecessorKey ? idByClient.get(item.predecessorKey) || null : null;
      if (!parentId && !predecessorId) continue;
      await client.query("UPDATE construction_plan_items SET parent_id=$2, predecessor_id=$3 WHERE id=$1", [idByClient.get(item.clientKey), parentId, predecessorId]);
    }
    await client.query("COMMIT");
    return (await listConstructionPlans(projectId)).find((item) => item.id === versionId);
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

/**
 * Hàng rào gửi duyệt.
 *
 * `validateConstructionItems` chỉ soi tính nhất quán nội bộ của bảng (ngày, cây,
 * vòng lặp phụ thuộc). Hàm này soi thứ khác: kế hoạch có đủ tư cách để chốt hay
 * chưa — phủ hết mốc vòng đời, và mọi dòng làm ra sản lượng đều nối được về một
 * đầu việc WBS thật. Chỉ chạy lúc `draft → submitted`, vì đây là ràng buộc
 * nghiệp vụ chứ không phải lỗi nhập liệu; PM vẫn lưu nháp dở dang được.
 */
async function validatePlanForSubmit(projectId, versionId) {
  const rows = (await pool.query(
    `SELECT id, parent_id, item_no, content, item_type, milestone_stage, work_kind, wbs_reference
       FROM construction_plan_items WHERE version_id = $1 AND project_id = $2 ORDER BY sort_order`,
    [versionId, projectId],
  )).rows;
  const errors = [];
  if (!rows.length) return [{ code: "empty", message: "Kế hoạch chưa có dòng nào." }];

  // 1) Phủ đủ mốc vòng đời bắt buộc.
  const stages = new Set(rows.map((row) => row.milestone_stage).filter(Boolean));
  PLAN_MILESTONE_STAGES.filter((stage) => stage.required).forEach((stage) => {
    if (!stages.has(stage.code)) {
      errors.push({ code: "missing_stage", stage: stage.code, message: `Kế hoạch chưa có nội dung nào cho mốc "${stage.label}".` });
    }
  });

  // 2) Dòng lá phải có mốc + (nếu là việc WBS) phải gắn được đầu việc có sản lượng.
  //
  // Không dùng parent_id: `constructionItemType` xếp cả "2.1" lẫn "2.1.1" là
  // level 2 nên cha của cả hai đều là giai đoạn, dòng nhóm "2.1" sẽ bị coi là lá
  // và đòi gắn WBS oan. TT mới là cây thật.
  const nos = rows.map((row) => normalizeItemNo(row.item_no)).filter(Boolean);
  const leaves = rows.filter((row) => {
    const no = normalizeItemNo(row.item_no);
    return !no || !nos.some((candidate) => isAncestorNo(no, candidate));
  });

  const tasks = await listProjectTasks(projectId);
  const norm = (value) => String(value || "").trim().toLowerCase();
  const taskIdsByName = buildTaskIdsByNormalizedName(
    tasks.filter((task) => task.taskKind === "normal" && task.status !== "cancelled"),
    norm,
  );

  leaves.forEach((row) => {
    const where = `Dòng ${row.item_no || "?"} (${row.content || "chưa nhập"})`;
    if (!row.milestone_stage) {
      errors.push({ code: "missing_milestone", itemNo: row.item_no, message: `${where}: chưa gán Mốc.` });
    }
    if ((row.work_kind || "wbs") !== "wbs") return;
    const ref = String(row.wbs_reference || "").trim();
    if (!ref || /^kh[oô]ng g[aắ]n/i.test(ref)) {
      errors.push({ code: "missing_wbs", itemNo: row.item_no, message: `${where}: công việc WBS bắt buộc phải gắn đầu việc có sản lượng. Nếu đây là việc ngoài, đổi cột "Loại công việc" thành "Việc ngoài".` });
      return;
    }
    const matches = taskIdsByName.get(norm(ref))?.size || 0;
    if (!matches) errors.push({ code: "unknown_wbs", itemNo: row.item_no, message: `${where}: không tìm thấy đầu việc WBS "${ref}" trong danh mục công việc của dự án.` });
    else if (matches > 1) errors.push({ code: "ambiguous_wbs", itemNo: row.item_no, message: `${where}: tên "${ref}" trùng nhiều đầu việc WBS, không xác định được gắn vào đâu.` });
  });

  // 3) Tỉ trọng WBS phải đủ 100% (gồm cả việc ngoài) — duyệt kế hoạch xong là
  // chốt cách đo tiến độ, thiếu hay thừa phần trăm thì mọi báo cáo sau đó lệch.
  const totalWeight = await getTaskWeightTotal(projectId);
  if (Math.abs(totalWeight - 100) > 0.5) {
    errors.push({
      code: "weight_total",
      message: `Tổng tỉ trọng đầu việc (gồm công việc ngoài) phải bằng 100%, hiện tại ${Number(totalWeight.toFixed(2))}%.`,
    });
  }

  return errors;
}

async function transitionConstructionPlan(projectId, versionId, action, payload, actor) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query("SELECT * FROM construction_plan_versions WHERE id=$1 AND project_id=$2 FOR UPDATE", [versionId, projectId]);
    if (!current.rowCount) return null;
    const row = current.rows[0];
    if (action === "submit" && row.status === "draft") {
      const blockers = await validatePlanForSubmit(projectId, versionId);
      if (blockers.length) { const error = new Error("Kế hoạch chưa đủ điều kiện gửi duyệt."); error.statusCode = 422; error.details = blockers; throw error; }
      await client.query("UPDATE construction_plan_versions SET status='submitted',submitted_by=$3,submitted_at=NOW(),updated_at=NOW() WHERE id=$1 AND project_id=$2", [versionId, projectId, actor.id || actor.username]);
    } else if (action === "approve" && row.status === "submitted") {
      await client.query("UPDATE construction_plan_versions SET status='superseded',updated_at=NOW() WHERE project_id=$1 AND status='active'", [projectId]);
      await client.query("UPDATE construction_plan_versions SET status='active',reviewed_by=$3,reviewed_at=NOW(),review_reason=$4,updated_at=NOW() WHERE id=$1 AND project_id=$2", [versionId, projectId, actor.id || actor.username, String(payload.reason || "Đã duyệt")]);
    } else if (action === "reject" && row.status === "submitted") {
      const reason = String(payload.reason || "").trim();
      if (!reason) { const error = new Error("Bắt buộc nhập lý do từ chối."); error.statusCode = 400; throw error; }
      await client.query("UPDATE construction_plan_versions SET status='draft',reviewed_by=$3,reviewed_at=NOW(),review_reason=$4,updated_at=NOW() WHERE id=$1 AND project_id=$2", [versionId, projectId, actor.id || actor.username, reason]);
    }
    else { const error = new Error("Trạng thái kế hoạch không phù hợp với thao tác."); error.statusCode = 409; throw error; }
    await client.query("COMMIT");
    // Kế hoạch vừa duyệt là nguồn ngày + mốc của đầu việc WBS — đổ xuống ngay,
    // đừng bắt PM nhớ bấm đồng bộ. Lỗi ở đây không được kéo đổ việc duyệt.
    if (action === "approve") {
      // Kế hoạch từ trình lập kế hoạch: cập nhật/thêm đầu việc TRƯỚC, để bước đổ
      // ngày bên dưới tìm thấy đầu việc mới theo tên.
      await applyBuilderPayloadOnApproval(projectId, versionId, actor).catch((error) => {
        console.error("apply plan builder payload failed", error);
      });
      await applyPlanToWbs(projectId, {}, actor).catch((error) => {
        console.error("apply plan to wbs failed", error);
      });
    }
    return (await listConstructionPlans(projectId)).find((item) => item.id === versionId);
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

/**
 * Xoá một phiên bản kế hoạch.
 *
 * Bản NHÁP và bản BỊ TỪ CHỐI xoá thoải mái — chúng chưa ràng buộc gì. Bản HẾT
 * HIỆU LỰC là hồ sơ lịch sử nên chỉ Admin/BLĐ được dọn.
 *
 * Bản ĐANG ÁP DỤNG và bản CHỜ DUYỆT thì chặn ở đây và bắt đi đường chính thức:
 * bản đang áp dụng là nguồn ngày + mốc của toàn bộ đầu việc WBS, xoá thẳng sẽ
 * để lại một đống đầu việc mang ngày của một kế hoạch không còn tồn tại. Muốn
 * đổi thì "Tạo yêu cầu điều chỉnh"; muốn bỏ bản chờ duyệt thì "Từ chối" trước.
 * Admin/BLĐ vẫn xoá được bản đang áp dụng khi thực sự cần (nhập nhầm cả kế
 * hoạch), nhưng phải nêu lý do và biết trước hệ quả.
 */
async function deleteConstructionPlan(projectId, versionId, payload = {}, actor = {}) {
  const reason = String(payload.reason || "").trim();
  if (!reason) { const error = new Error("Bắt buộc nhập lý do xóa kế hoạch."); error.statusCode = 400; throw error; }

  const current = await pool.query(
    "SELECT * FROM construction_plan_versions WHERE id = $1 AND project_id = $2",
    [versionId, projectId],
  );
  if (!current.rowCount) return null;
  const row = current.rows[0];
  const admin = isCostAdmin(actor);

  if (row.status === "submitted") {
    const error = new Error('Kế hoạch đang chờ duyệt. Hãy "Từ chối" trước rồi mới xóa bản nháp.');
    error.statusCode = 409; throw error;
  }
  if (row.status === "active" && !admin) {
    const error = new Error('Kế hoạch đang áp dụng không xóa được. Hãy dùng "Tạo yêu cầu điều chỉnh" để lập phiên bản mới.');
    error.statusCode = 409; throw error;
  }
  if (row.status === "superseded" && !admin) {
    const error = new Error("Chỉ Admin/BLĐ được xóa phiên bản kế hoạch đã hết hiệu lực.");
    error.statusCode = 403; throw error;
  }

  const items = await pool.query(
    "SELECT COUNT(*)::int AS total FROM construction_plan_items WHERE version_id = $1",
    [versionId],
  );
  // construction_plan_items xoá theo (ON DELETE CASCADE); source_version_id của
  // các bản điều chỉnh sinh ra từ bản này chuyển về NULL, không kéo theo gì.
  await pool.query("DELETE FROM construction_plan_versions WHERE id = $1 AND project_id = $2", [versionId, projectId]);

  await logAudit({
    actor, action: "delete", entityType: "construction_plan", entityId: versionId, projectId,
    details: {
      reason,
      version: Number(row.version),
      status: row.status,
      rows: items.rows[0]?.total || 0,
      impact: `Xóa kế hoạch V${row.version} (${row.status}) cùng ${items.rows[0]?.total || 0} dòng nội dung.`,
    },
  });
  return { id: versionId, version: Number(row.version), status: row.status, rows: items.rows[0]?.total || 0 };
}

async function createConstructionRevision(projectId, versionId, payload, actor) {
  const reason = String(payload.reason || "").trim();
  if (!reason) { const error = new Error("Bắt buộc nhập lý do điều chỉnh."); error.statusCode = 400; throw error; }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const source = await client.query("SELECT * FROM construction_plan_versions WHERE id=$1 AND project_id=$2 AND status IN ('active','superseded')", [versionId, projectId]);
    if (!source.rowCount) { const error = new Error("Chỉ tạo điều chỉnh từ phiên bản đã duyệt."); error.statusCode = 409; throw error; }
    const pending = await client.query("SELECT 1 FROM construction_plan_versions WHERE project_id=$1 AND status IN ('draft','submitted')", [projectId]);
    if (pending.rowCount) { const error = new Error("Đang có phiên bản Nháp/chờ duyệt chưa xử lý."); error.statusCode = 409; throw error; }
    const max = await client.query("SELECT COALESCE(MAX(version),0)+1 version FROM construction_plan_versions WHERE project_id=$1", [projectId]);
    const newId = randomUUID();
    await client.query(`INSERT INTO construction_plan_versions(id,project_id,version,status,title,revision_reason,created_by,source_version_id) VALUES($1,$2,$3,'draft',$4,$5,$6,$7)`, [newId, projectId, max.rows[0].version, `Kế hoạch điều chỉnh V${max.rows[0].version}`, reason, actor.id || actor.username, versionId]);
    await client.query(`INSERT INTO construction_plan_items(id,version_id,project_id,parent_id,predecessor_id,dependency_type,lag_days,wbs_reference,milestone_stage,work_kind,item_no,content,item_type,level,sort_order,start_date,end_date)
      SELECT gen_random_uuid(),$1,project_id,NULL,NULL,dependency_type,lag_days,COALESCE(wbs_reference,'Không gắn WBS'),milestone_stage,COALESCE(work_kind,'wbs'),item_no,content,item_type,level,sort_order,start_date,end_date FROM construction_plan_items WHERE version_id=$2 ORDER BY sort_order`, [newId, versionId]);
    // Restore hierarchy after cloning by matching parent sort position.
    await client.query(`UPDATE construction_plan_items child SET parent_id=parent_new.id FROM construction_plan_items old_child JOIN construction_plan_items old_parent ON old_parent.id=old_child.parent_id JOIN construction_plan_items parent_new ON parent_new.version_id=$1 AND parent_new.sort_order=old_parent.sort_order WHERE child.version_id=$1 AND old_child.version_id=$2 AND child.sort_order=old_child.sort_order`, [newId, versionId]);
    await client.query(`UPDATE construction_plan_items child SET predecessor_id=pred_new.id FROM construction_plan_items old_child JOIN construction_plan_items old_pred ON old_pred.id=old_child.predecessor_id JOIN construction_plan_items pred_new ON pred_new.version_id=$1 AND pred_new.sort_order=old_pred.sort_order WHERE child.version_id=$1 AND old_child.version_id=$2 AND child.sort_order=old_child.sort_order`, [newId, versionId]);
    await client.query("COMMIT");
    return (await listConstructionPlans(projectId)).find((item) => item.id === newId);
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

// ===== File mẫu kế hoạch tiến độ =====
// Mẫu có 6 cột: TT · Nội dung công việc · Ngày bắt đầu · Ngày hoàn thành · Mốc ·
// Loại công việc. Cột Mốc neo kế hoạch vào vòng đời dự án, cột Loại công việc
// quyết định dòng đó có bắt buộc gắn WBS hay không. Quan hệ tiền nhiệm, lag ngày
// và chọn đúng đầu việc WBS làm trên web sau khi dán/import.
const CONSTRUCTION_TEMPLATE_ROWS = [
  { itemNo: "I", content: "Chuẩn bị", startDate: "13/07/2026", endDate: "15/07/2026", milestone: "Setup dự án" },
  { itemNo: "1.1", content: "Khảo sát hiện trạng", startDate: "13/07/2026", endDate: "13/07/2026", milestone: "Setup dự án", workKind: "Việc ngoài" },
  { itemNo: "1.2", content: "Chuẩn bị thiết bị", startDate: "14/07/2026", endDate: "15/07/2026", milestone: "Setup dự án", workKind: "Việc ngoài" },
  { itemNo: "1.3", content: "Chốt nhân sự/quy chế", startDate: "15/07/2026", endDate: "15/07/2026", milestone: "Setup dự án", workKind: "Việc ngoài" },
  { itemNo: "II", content: "Triển khai", startDate: "16/07/2026", endDate: "25/08/2026", milestone: "Triển khai đồng loạt" },
  { itemNo: "2.1", content: "Chuẩn bị tài liệu", startDate: "16/07/2026", endDate: "18/07/2026", milestone: "Triển khai đồng loạt" },
  { itemNo: "2.1.1", content: "Gỡ ghim / phân loại", startDate: "16/07/2026", endDate: "17/07/2026", milestone: "Triển khai đồng loạt", workKind: "WBS" },
  { itemNo: "2.1.2", content: "Giao nhận tài liệu theo lô", startDate: "18/07/2026", endDate: "18/07/2026", milestone: "Triển khai đồng loạt", workKind: "Việc ngoài" },
  { itemNo: "2.2", content: "Scan", startDate: "18/07/2026", endDate: "28/07/2026", milestone: "Triển khai đồng loạt" },
  { itemNo: "2.2.1", content: "Scan A4", startDate: "18/07/2026", endDate: "26/07/2026", milestone: "Triển khai đồng loạt", workKind: "WBS" },
  { itemNo: "2.2.2", content: "Scan A3", startDate: "18/07/2026", endDate: "26/07/2026", milestone: "Triển khai đồng loạt", workKind: "WBS" },
  { itemNo: "2.2.3", content: "Check scan", startDate: "19/07/2026", endDate: "28/07/2026", milestone: "Triển khai đồng loạt", workKind: "WBS" },
  { itemNo: "2.3", content: "Nhập liệu", startDate: "23/07/2026", endDate: "18/08/2026", milestone: "Triển khai đồng loạt" },
  { itemNo: "2.3.1", content: "Nhập liệu hồ sơ", startDate: "23/07/2026", endDate: "16/08/2026", milestone: "Triển khai đồng loạt", workKind: "WBS" },
  { itemNo: "2.3.2", content: "Kiểm tra nhập liệu lần 1", startDate: "24/07/2026", endDate: "17/08/2026", milestone: "Triển khai đồng loạt", workKind: "WBS" },
  { itemNo: "2.3.3", content: "Kiểm tra nhập liệu final", startDate: "26/07/2026", endDate: "18/08/2026", milestone: "Triển khai đồng loạt", workKind: "WBS" },
  { itemNo: "2.4", content: "Xử lý sau nhập liệu", startDate: "01/08/2026", endDate: "25/08/2026", milestone: "Triển khai đồng loạt" },
  { itemNo: "2.4.1", content: "OCR", startDate: "01/08/2026", endDate: "15/08/2026", milestone: "Triển khai đồng loạt", workKind: "WBS" },
  { itemNo: "2.4.2", content: "Ký số", startDate: "19/08/2026", endDate: "22/08/2026", milestone: "Triển khai đồng loạt", workKind: "WBS" },
  { itemNo: "2.4.3", content: "Tích hợp", startDate: "23/08/2026", endDate: "25/08/2026", milestone: "Triển khai đồng loạt", workKind: "WBS" },
  { itemNo: "III", content: "Bàn giao - nghiệm thu", startDate: "26/08/2026", endDate: "29/10/2026", milestone: "Nghiệm thu dự án" },
  { itemNo: "3.1", content: "Đóng gói dữ liệu", startDate: "26/08/2026", endDate: "30/08/2026", milestone: "Nghiệm thu dự án", workKind: "Việc ngoài" },
  { itemNo: "3.2", content: "Bàn giao đợt 1", startDate: "31/08/2026", endDate: "31/08/2026", milestone: "Nghiệm thu dự án", workKind: "Việc ngoài" },
  { itemNo: "3.3", content: "Nghiệm thu đợt 1", startDate: "01/09/2026", endDate: "05/09/2026", milestone: "Nghiệm thu dự án", workKind: "Việc ngoài" },
  { itemNo: "3.4", content: "Bàn giao cuối", startDate: "20/10/2026", endDate: "20/10/2026", milestone: "Nghiệm thu dự án", workKind: "Việc ngoài" },
  { itemNo: "3.5", content: "Nghiệm thu cuối", startDate: "21/10/2026", endDate: "29/10/2026", milestone: "Milestone", workKind: "Việc ngoài" },
];

const CONSTRUCTION_TEMPLATE_HEADERS = ["TT", "Nội dung công việc", "Ngày bắt đầu", "Ngày hoàn thành", "Mốc", "Loại công việc"];
const CONSTRUCTION_TEMPLATE_BLANK_ROWS = 15;
const CONSTRUCTION_TEMPLATE_BORDER = { style: "thin", color: { argb: "FF7F9A5B" } };

// Cấp 1 = I/II/III (giai đoạn), cấp 3 = x.y.z (việc chi tiết, in nghiêng như bảng
// nghiệp vụ), còn lại là nhóm công việc cấp 2.
function constructionTemplateLevel(itemNo) {
  const text = String(itemNo || "").trim();
  if (!text) return 2;
  if (!text.includes(".")) return 1;
  return text.split(".").length >= 3 ? 3 : 2;
}

function buildConstructionTemplateBuffer() {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "QLDA TKDA";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Ke hoach tien do");
  sheet.columns = [{ width: 10 }, { width: 44 }, { width: 20 }, { width: 22 }, { width: 24 }, { width: 18 }];
  sheet.addRow(CONSTRUCTION_TEMPLATE_HEADERS);
  CONSTRUCTION_TEMPLATE_ROWS.forEach((row) => sheet.addRow([row.itemNo, row.content, row.startDate, row.endDate, row.milestone || "", row.workKind || ""]));
  for (let index = 0; index < CONSTRUCTION_TEMPLATE_BLANK_ROWS; index += 1) sheet.addRow([]);

  // Chọn từ danh sách để khỏi gõ sai — sai một chữ là import báo lỗi cả dòng.
  const totalDataRows = CONSTRUCTION_TEMPLATE_ROWS.length + CONSTRUCTION_TEMPLATE_BLANK_ROWS + 1;
  for (let rowNumber = 2; rowNumber <= totalDataRows; rowNumber += 1) {
    sheet.getCell(rowNumber, 5).dataValidation = {
      type: "list", allowBlank: true,
      formulae: [`"${PLAN_MILESTONE_STAGES.map((stage) => stage.label).join(",")}"`],
    };
    sheet.getCell(rowNumber, 6).dataValidation = {
      type: "list", allowBlank: true, formulae: ['"WBS,Việc ngoài"'],
    };
  }

  const totalRows = CONSTRUCTION_TEMPLATE_ROWS.length + CONSTRUCTION_TEMPLATE_BLANK_ROWS + 1;
  for (let rowNumber = 1; rowNumber <= totalRows; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    const source = CONSTRUCTION_TEMPLATE_ROWS[rowNumber - 2];
    const level = rowNumber === 1 ? 0 : constructionTemplateLevel(source?.itemNo);
    row.height = 22;
    for (let colNumber = 1; colNumber <= CONSTRUCTION_TEMPLATE_HEADERS.length; colNumber += 1) {
      const cell = row.getCell(colNumber);
      cell.font = {
        name: "Times New Roman",
        size: 13,
        bold: rowNumber === 1 || level === 1,
        italic: level === 3,
        color: { argb: "FF1F2A17" },
      };
      cell.alignment = { vertical: "middle", horizontal: colNumber === 2 ? "left" : "center", wrapText: colNumber === 2 };
      cell.border = {
        top: CONSTRUCTION_TEMPLATE_BORDER,
        left: CONSTRUCTION_TEMPLATE_BORDER,
        bottom: CONSTRUCTION_TEMPLATE_BORDER,
        right: CONSTRUCTION_TEMPLATE_BORDER,
      };
      // Header và dòng giai đoạn tô xanh đậm hơn; dòng cấp 3 tô nhạt để nhìn ra cây.
      const fill = rowNumber === 1 || level === 1 ? "FFC9D8A5" : level === 3 ? "FFEEF2E3" : "FFFFFFFF";
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
    }
  }

  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.pageSetup = {
    orientation: "portrait",
    paperSize: 9,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: "1:1",
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
  };

  const guideRows = [
    ["HƯỚNG DẪN LẬP KẾ HOẠCH TIẾN ĐỘ", ""],
    ["", ""],
    ["1", "File mẫu có 6 cột: TT, Nội dung công việc, Ngày bắt đầu, Ngày hoàn thành, Mốc, Loại công việc. Giữ nguyên dòng tiêu đề ở dòng 1."],
    ["2", "TT quyết định cấp: I/II/III là giai đoạn, x.y là nhóm công việc, x.y.z là công việc chi tiết."],
    ["3", "Ngày ghi theo dd/mm/yyyy. Ngày hoàn thành không được sớm hơn ngày bắt đầu."],
    ["4", `Cột Mốc chỉ nhận đúng 5 giá trị: ${PLAN_MILESTONE_STAGES.map((stage) => stage.label).join(" · ")}. Để trống thì dòng đó tự lấy mốc của dòng cha.`],
    ["5", `Kế hoạch phải phủ đủ các mốc bắt buộc (${PLAN_MILESTONE_STAGES.filter((stage) => stage.required).map((stage) => stage.label).join(", ")}) mới gửi duyệt được. "Triển khai pilot" và "Milestone" là tuỳ chọn.`],
    ["6", 'Cột Loại công việc: "WBS" (mặc định — công việc có sản lượng) hoặc "Việc ngoài". Mọi dòng chi tiết loại WBS bắt buộc phải gắn được một đầu việc WBS của dự án thì mới gửi duyệt được; dòng Việc ngoài thì gắn hay không tuỳ ý.'],
    ["7", "Có thể copy các cột này rồi bấm “Dán từ Excel” trên web, hoặc dùng “Import Excel” để tải thẳng file này lên."],
    ["8", "Quan hệ tiền nhiệm (FS/SS/FF/SF), lag ngày và chọn đúng đầu việc WBS làm trên web sau khi đã dán/import kế hoạch."],
    ["9", "Ngày của dòng cha được tự mở rộng theo các dòng con nếu bật tùy chọn “Tự mở rộng ngày dòng cha” lúc dán."],
    ["10", "26 dòng mẫu bên sheet Ke hoach tien do là ví dụ — sửa đè hoặc xoá rồi điền kế hoạch thật của dự án."],
    ["11", "Kế hoạch đã duyệt không sửa được nữa. Muốn đổi thì bấm “Tạo yêu cầu điều chỉnh” để sinh phiên bản mới rồi gửi duyệt lại."],
  ];
  const guideSheet = workbook.addWorksheet("HuongDan");
  guideRows.forEach((row) => guideSheet.addRow(row));
  guideSheet.columns = [{ width: 10 }, { width: 108 }];
  guideRows.forEach((row, index) => {
    const sheetRow = guideSheet.getRow(index + 1);
    sheetRow.height = index === 0 ? 30 : 22;
    for (let colNumber = 1; colNumber <= 2; colNumber += 1) {
      const cell = sheetRow.getCell(colNumber);
      cell.font = { name: "Times New Roman", size: index === 0 ? 15 : 12, bold: index === 0, color: { argb: index === 0 ? "FFFFFFFF" : "FF1F2A17" } };
      cell.alignment = { vertical: "middle", horizontal: index === 0 ? "center" : colNumber === 1 ? "center" : "left", wrapText: true };
      if (index === 0) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF6B8E3E" } };
    }
  });
  guideSheet.mergeCells("A1:B1");

  const stageSheet = workbook.addWorksheet("DanhMucMoc");
  stageSheet.columns = [{ width: 28 }, { width: 18 }, { width: 62 }];
  stageSheet.addRow(["Mốc", "Bắt buộc", "Ý nghĩa"]);
  const stageNote = {
    SETUP: "Chuẩn bị mặt bằng, thiết bị, nhân sự, quy chế trước khi chạy thật.",
    PILOT: "Chạy thử một lô nhỏ để chốt quy trình. Không có pilot thì bỏ trống mốc này.",
    ROLLOUT: "Sản xuất đại trà — phần lớn công việc có sản lượng nằm ở đây.",
    ACCEPTANCE: "Đóng gói, bàn giao và nghiệm thu từng đợt cho tới nghiệm thu cuối.",
    MILESTONE: "Mốc rời do PM tự đưa vào (ký kết, tạm ứng, mốc cam kết riêng...).",
  };
  PLAN_MILESTONE_STAGES.forEach((stage) => stageSheet.addRow([stage.label, stage.required ? "Bắt buộc" : "Tuỳ chọn", stageNote[stage.code] || ""]));
  stageSheet.getRow(1).font = { name: "Times New Roman", size: 13, bold: true };
  for (let rowNumber = 1; rowNumber <= PLAN_MILESTONE_STAGES.length + 1; rowNumber += 1) {
    const sheetRow = stageSheet.getRow(rowNumber);
    sheetRow.height = 22;
    for (let colNumber = 1; colNumber <= 3; colNumber += 1) {
      const cell = sheetRow.getCell(colNumber);
      if (rowNumber > 1) cell.font = { name: "Times New Roman", size: 12 };
      cell.alignment = { vertical: "middle", horizontal: colNumber === 3 ? "left" : "center", wrapText: true };
      if (rowNumber === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFC9D8A5" } };
    }
  }

  return workbook.xlsx.writeBuffer();
}

/**
 * Ánh xạ cột theo dòng tiêu đề thật của file, không đếm cứng vị trí.
 *
 * Mẫu đã đổi (thêm Mốc + Loại công việc) nhưng file cũ 4 cột vẫn phải import
 * được — đọc theo tên cột là cách duy nhất phục vụ cả hai mà không đoán mò.
 * Không có dòng tiêu đề thì rơi về đúng thứ tự của mẫu hiện hành.
 */
const CONSTRUCTION_COLUMN_ALIASES = {
  itemNo: ["tt", "stt"],
  content: ["noi dung cong viec", "noi dung", "ten cong viec"],
  startDate: ["ngay bat dau", "bat dau"],
  endDate: ["ngay hoan thanh", "hoan thanh", "ngay ket thuc", "ket thuc"],
  milestoneStage: ["moc", "milestone", "moc du an"],
  workKind: ["loai cong viec", "loai"],
  predecessorKey: ["tien nhiem", "ma tien nhiem", "cong viec tien nhiem"],
  dependencyType: ["quan he", "loai quan he"],
  lagDays: ["lag", "lag ngay", "do tre", "lag (ngay)"],
  wbsReference: ["wbs tham chieu", "gan wbs", "wbs"],
};
const CONSTRUCTION_DEFAULT_COLUMN_ORDER = ["itemNo", "content", "startDate", "endDate", "milestoneStage", "workKind", "predecessorKey", "dependencyType", "lagDays", "wbsReference"];

function resolveConstructionColumns(headerRow = []) {
  const map = {};
  (headerRow || []).forEach((cell, index) => {
    const key = normalizeLookup(cell);
    if (!key) return;
    const field = Object.keys(CONSTRUCTION_COLUMN_ALIASES).find((name) => CONSTRUCTION_COLUMN_ALIASES[name].includes(key));
    if (field && map[field] === undefined) map[field] = index;
  });
  if (map.itemNo === undefined && map.content === undefined) {
    CONSTRUCTION_DEFAULT_COLUMN_ORDER.forEach((field, index) => { map[field] = index; });
  }
  return map;
}

function constructionRowFromColumns(row = [], columns = {}, importDate) {
  const cell = (field) => (columns[field] === undefined ? "" : row[columns[field]]);
  const text = (field) => String(cell(field) ?? "").trim();
  return {
    itemNo: text("itemNo"),
    content: text("content"),
    startDate: importDate(cell("startDate")),
    endDate: importDate(cell("endDate")),
    milestoneStage: text("milestoneStage"),
    workKind: text("workKind"),
    predecessorKey: text("predecessorKey"),
    dependencyType: (text("dependencyType") || "FS").toUpperCase(),
    lagDays: Number(text("lagDays") || 0),
    wbsReference: text("wbsReference") || "Không gắn WBS",
  };
}

function parseConstructionImport(payload = {}) {
  const importDate = (value) => {
    if (typeof value === "number") return XLSX.SSF.parse_date_code(value) ? `${XLSX.SSF.parse_date_code(value).y}-${String(XLSX.SSF.parse_date_code(value).m).padStart(2,"0")}-${String(XLSX.SSF.parse_date_code(value).d).padStart(2,"0")}` : "";
    const text = String(value || "").trim();
    const match = /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/.exec(text);
    return match ? `${match[3]}-${match[2].padStart(2,"0")}-${match[1].padStart(2,"0")}` : dateText(text);
  };
  if (Array.isArray(payload.rows)) return payload.rows.map((row) => ({ ...row, startDate: importDate(row.startDate || row.start_date), endDate: importDate(row.endDate || row.end_date) }));
  if (payload.pastedText) {
    const rows = parseQuotedTabularText(payload.pastedText);
    const hasHeader = rows.length > 0 && isConstructionHeaderRow(rows[0]);
    const columns = resolveConstructionColumns(hasHeader ? rows[0] : []);
    return rows.slice(hasHeader ? 1 : 0)
      .map((row) => constructionRowFromColumns(row, columns, importDate))
      .filter((row) => row.itemNo || row.content);
  }
  if (payload.fileBase64) {
    const workbook = XLSX.read(Buffer.from(payload.fileBase64, "base64"), { type: "buffer", cellDates: false });
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: "" });
    const hasHeader = rows.length > 0 && isConstructionHeaderRow(rows[0]);
    const columns = resolveConstructionColumns(hasHeader ? rows[0] : []);
    return rows.slice(hasHeader ? 1 : 0)
      .map((row) => constructionRowFromColumns(row, columns, importDate))
      .filter((row) => row.itemNo || row.content);
  }
  return [];
}

async function getDailyProgress(projectId, workDate) {
  const tasks = await listProjectTasks(projectId);
  const attendance = await pool.query(`SELECT work_task_id,SUM(quantity)::numeric quantity FROM attendance_entries WHERE project_id=$1 AND work_date=$2 AND is_valid=TRUE AND work_task_id IS NOT NULL GROUP BY work_task_id`, [projectId, workDate]);
  const production = await pool.query(`SELECT task_id,SUM(quantity)::numeric quantity,array_agg(id) ids,
      BOOL_OR(source='daily_progress' OR source_key LIKE 'daily-progress:%') AS has_daily_saved
    FROM task_production_entries WHERE project_id=$1 AND work_date=$2 AND status='confirmed' GROUP BY task_id`, [projectId, workDate]);
  const before = await pool.query(`WITH attendance_daily AS (
      SELECT work_task_id AS task_id,work_date,SUM(quantity)::numeric attendance_qty
      FROM attendance_entries WHERE project_id=$1 AND work_date<$2 AND is_valid=TRUE AND work_task_id IS NOT NULL
      GROUP BY work_task_id,work_date
    ), production_daily AS (
      SELECT task_id,work_date,SUM(quantity)::numeric saved_qty,
        BOOL_OR(source='daily_progress' OR source_key LIKE 'daily-progress:%') has_daily_saved
      FROM task_production_entries WHERE project_id=$1 AND work_date<$2 AND status='confirmed'
      GROUP BY task_id,work_date
    ), effective AS (
      SELECT COALESCE(a.task_id,p.task_id) task_id,COALESCE(a.work_date,p.work_date) work_date,
        CASE WHEN COALESCE(p.has_daily_saved,FALSE) THEN COALESCE(p.saved_qty,0)
             WHEN COALESCE(a.attendance_qty,0)>0 THEN a.attendance_qty
             ELSE COALESCE(p.saved_qty,0) END quantity
      FROM attendance_daily a FULL JOIN production_daily p ON p.task_id=a.task_id AND p.work_date=a.work_date
    ) SELECT task_id,SUM(quantity)::numeric quantity FROM effective GROUP BY task_id`, [projectId, workDate]);
  const map = (rows) => new Map(rows.map((row) => [row.task_id || row.work_task_id, row]));
  const attendanceMap = map(attendance.rows), productionMap = map(production.rows), beforeMap = map(before.rows);
  return tasks.filter((task) => task.taskKind !== "external" && task.taskKind !== "rework" && task.status !== "cancelled").map((task) => {
    const attendanceQuantity = Number(attendanceMap.get(task.id)?.quantity || 0);
    const savedQuantity = Number(productionMap.get(task.id)?.quantity || 0);
    const hasSaved = productionMap.has(task.id);
    const hasDailySaved = productionMap.get(task.id)?.has_daily_saved === true;
    const cumulativeBefore = Number(beforeMap.get(task.id)?.quantity || 0);
    const planQuantity = Number(task.baselineVolume || task.workVolume || 0);
    // Chấm công hợp lệ là nguồn tiến độ mặc định. Khi PM đã lưu daily-progress,
    // số PM chốt trở thành giá trị có hiệu lực và không bị cộng đôi với chấm công.
    const suggestedQuantity = hasDailySaved ? savedQuantity : (attendanceQuantity > 0 ? attendanceQuantity : savedQuantity);
    return { taskId: task.id, name: task.workType || task.workContent, assignee: task.assignee, startDate: task.startDate, endDate: task.endDate, unit: task.volumeUnit, planQuantity, weight: Number(task.weight || 0), cumulativeBefore, attendanceQuantity, savedQuantity, hasSaved, hasDailySaved, suggestedQuantity, actualQuantity: suggestedQuantity, cumulativeAfter: cumulativeBefore + suggestedQuantity, progress: planQuantity > 0 ? Math.min((cumulativeBefore + suggestedQuantity) / planQuantity * 100, 100) : 0 };
  });
}

async function saveDailyProgress(projectId, payload, actor) {
  const workDate = dateText(payload.date);
  if (!workDate) { const error = new Error("Ngày cập nhật không hợp lệ."); error.statusCode = 400; throw error; }
  const suggestions = new Map((await getDailyProgress(projectId, workDate)).map((row) => [row.taskId, row]));
  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const row of rows) {
      const source = suggestions.get(row.taskId);
      if (!source) continue;
      const quantity = Number(row.actualQuantity || 0);
      const reason = String(row.reason || "").trim();
      if (Math.abs(quantity - source.suggestedQuantity) > 0.005 && !reason) { const error = new Error(`Bắt buộc nhập lý do khi sửa số đề xuất của “${source.name}”.`); error.statusCode = 400; throw error; }
      if (!source.hasSaved && source.attendanceQuantity <= 0 && quantity <= 0) continue;
      // Confirm the cumulative history shown to PM: backfill valid prior attendance dates
      // that have not yet been saved through daily-progress.
      const priorAttendance = await client.query(`SELECT work_date,SUM(quantity)::numeric quantity
        FROM attendance_entries WHERE project_id=$1 AND work_task_id=$2 AND work_date<$3
          AND is_valid=TRUE AND quantity>0 GROUP BY work_date ORDER BY work_date`, [projectId, row.taskId, workDate]);
      for (const prior of priorAttendance.rows) {
        const priorDate = dateText(prior.work_date), priorKey = `daily-progress:${priorDate}:${row.taskId}`;
        const alreadyDaily = await client.query("SELECT 1 FROM task_production_entries WHERE project_id=$1 AND source_key=$2", [projectId, priorKey]);
        if (alreadyDaily.rowCount) continue;
        const legacyPrior = await client.query("SELECT * FROM task_production_entries WHERE project_id=$1 AND task_id=$2 AND work_date=$3 AND status='confirmed' ORDER BY created_at,id FOR UPDATE", [projectId, row.taskId, priorDate]);
        const priorSnapshot = { quantity: Number(prior.quantity || 0), attendanceBackfill: true, confirmedWithDate: workDate };
        if (legacyPrior.rowCount) {
          await client.query(`UPDATE task_production_entries SET quantity=$3,source='daily_progress',source_key=$4,status='confirmed',note=$5,before_snapshot=$6,after_snapshot=$7,confirmed_by=$8,confirmed_at=NOW(),updated_at=NOW() WHERE id=$1 AND project_id=$2`, [legacyPrior.rows[0].id, projectId, Number(prior.quantity || 0), priorKey, `Hợp nhất chấm công lũy kế khi xác nhận ngày ${workDate}`, legacyPrior.rows[0], priorSnapshot, actor.id || actor.username]);
          const duplicateIds = legacyPrior.rows.slice(1).map((item) => item.id);
          if (duplicateIds.length) await client.query("UPDATE task_production_entries SET status='draft',adjustment_reason='Hợp nhất vào tiến độ lũy kế',updated_at=NOW() WHERE project_id=$1 AND id=ANY($2::uuid[])", [projectId, duplicateIds]);
        } else await client.query(`INSERT INTO task_production_entries(id,project_id,task_id,work_date,shift_code,performer_type,performer_id,performer_name,quantity,unit,source,source_key,status,created_by,confirmed_by,confirmed_at,note,after_snapshot)
          VALUES($1,$2,$3,$4,'HC','team',$5,$6,$7,$8,'daily_progress',$9,'confirmed',$5,$5,NOW(),$10,$11)`, [randomUUID(), projectId, row.taskId, priorDate, actor.id || actor.username, actor.full_name || actor.username, Number(prior.quantity || 0), source.unit || "", priorKey, `Backfill chấm công lũy kế khi xác nhận ngày ${workDate}`, priorSnapshot]);
      }
      const sourceKey = `daily-progress:${workDate}:${row.taskId}`;
      const existing = await client.query("SELECT * FROM task_production_entries WHERE project_id=$1 AND source_key=$2 FOR UPDATE", [projectId, sourceKey]);
      const snapshot = { quantity, suggestedQuantity: source.suggestedQuantity, attendanceQuantity: source.attendanceQuantity, previousSavedQuantity: source.savedQuantity, reason };
      if (existing.rowCount) await client.query(`UPDATE task_production_entries SET quantity=$3,status='confirmed',adjustment_reason=$4,note=$5,before_snapshot=$6,after_snapshot=$7,confirmed_by=$8,confirmed_at=NOW(),updated_at=NOW() WHERE project_id=$1 AND source_key=$2`, [projectId, sourceKey, quantity, reason, `Cập nhật tiến độ WBS ngày ${workDate}`, existing.rows[0], snapshot, actor.id || actor.username]);
      else {
        // Reuse one legacy row and retain other rows as non-counting history; never delete operational history.
        const legacy = await client.query("SELECT * FROM task_production_entries WHERE project_id=$1 AND task_id=$2 AND work_date=$3 AND status='confirmed' ORDER BY created_at,id FOR UPDATE", [projectId, row.taskId, workDate]);
        if (legacy.rowCount) {
          const keep = legacy.rows[0];
          await client.query(`UPDATE task_production_entries SET quantity=$3,source='daily_progress',source_key=$4,status='confirmed',adjustment_reason=$5,note=$6,before_snapshot=$7,after_snapshot=$8,confirmed_by=$9,confirmed_at=NOW(),updated_at=NOW() WHERE id=$1 AND project_id=$2`, [keep.id, projectId, quantity, sourceKey, reason, `Hợp nhất và cập nhật tiến độ WBS ngày ${workDate}`, keep, snapshot, actor.id || actor.username]);
          const retiredIds = legacy.rows.slice(1).map((item) => item.id);
          if (retiredIds.length) await client.query("UPDATE task_production_entries SET status='draft',adjustment_reason='Hợp nhất vào bản cập nhật tiến độ hằng ngày',updated_at=NOW() WHERE project_id=$1 AND id=ANY($2::uuid[])", [projectId, retiredIds]);
        } else await client.query(`INSERT INTO task_production_entries(id,project_id,task_id,work_date,shift_code,performer_type,performer_id,performer_name,quantity,unit,source,source_key,status,created_by,confirmed_by,confirmed_at,adjustment_reason,note,after_snapshot) VALUES($1,$2,$3,$4,'HC','team',$5,$6,$7,$8,'daily_progress',$9,'confirmed',$5,$5,NOW(),$10,$11,$12)`, [randomUUID(), projectId, row.taskId, workDate, actor.id || actor.username, actor.full_name || actor.username, quantity, source.unit || "", sourceKey, reason, `Cập nhật tiến độ WBS ngày ${workDate}`, snapshot]);
      }
    }
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  return getDailyProgress(projectId, workDate);
}

// Tự động cộng dồn chấm công hợp lệ vào tiến độ (sản lượng confirmed nguồn daily_progress).
// Idempotent: bản ghi tạo tự động sẽ tự cập nhật khi chấm công đổi; KHÔNG đè giá trị PM đã chỉnh tay.
// onlyDate rỗng = quét toàn bộ ngày của dự án (dùng cho backfill tồn đọng).
async function syncAttendanceToProgress(projectId, actor = null, onlyDate = "") {
  const who = actor || { id: "system", username: "system", full_name: "Hệ thống (tự cộng dồn)" };
  const params = [projectId];
  let dateFilter = "";
  const day = dateText(onlyDate);
  if (day) { params.push(day); dateFilter = " AND work_date = $2"; }
  const attendance = await pool.query(
    `SELECT work_task_id AS task_id, work_date, SUM(quantity)::numeric AS quantity
       FROM attendance_entries
      WHERE project_id = $1 AND is_valid = TRUE AND work_task_id IS NOT NULL AND quantity > 0${dateFilter}
      GROUP BY work_task_id, work_date
      ORDER BY work_date`,
    params,
  );
  const client = await pool.connect();
  let synced = 0;
  const dates = new Set();
  try {
    await client.query("BEGIN");
    for (const row of attendance.rows) {
      const workDate = dateText(row.work_date);
      const taskId = row.task_id;
      const quantity = Number(row.quantity || 0);
      const sourceKey = `daily-progress:${workDate}:${taskId}`;
      const snapshot = { quantity, attendanceAutoSync: true };
      const existing = await client.query("SELECT * FROM task_production_entries WHERE project_id=$1 AND source_key=$2 FOR UPDATE", [projectId, sourceKey]);
      if (existing.rowCount) {
        const current = existing.rows[0];
        const wasAuto = current.after_snapshot && current.after_snapshot.attendanceAutoSync === true;
        // Chỉ tự cập nhật bản ghi do hệ thống tạo; bản PM chỉnh tay thì giữ nguyên.
        if (wasAuto && Math.abs(Number(current.quantity || 0) - quantity) > 0.005) {
          await client.query(
            `UPDATE task_production_entries SET quantity=$3,status='confirmed',note=$4,before_snapshot=$5,after_snapshot=$6,confirmed_at=NOW(),updated_at=NOW() WHERE project_id=$1 AND source_key=$2`,
            [projectId, sourceKey, quantity, `Tự động cập nhật theo chấm công ngày ${workDate}`, current, snapshot],
          );
          synced++; dates.add(workDate);
        }
        continue;
      }
      // Chưa có bản daily-progress: tái dùng một bản confirmed cũ cùng task/ngày nếu có, tránh trùng; nếu không thì tạo mới.
      const legacy = await client.query("SELECT * FROM task_production_entries WHERE project_id=$1 AND task_id=$2 AND work_date=$3 AND status='confirmed' ORDER BY created_at,id FOR UPDATE", [projectId, taskId, workDate]);
      if (legacy.rowCount) {
        const keep = legacy.rows[0];
        await client.query(
          `UPDATE task_production_entries SET quantity=$3,source='daily_progress',source_key=$4,status='confirmed',note=$5,before_snapshot=$6,after_snapshot=$7,confirmed_by=$8,confirmed_at=NOW(),updated_at=NOW() WHERE id=$1 AND project_id=$2`,
          [keep.id, projectId, quantity, sourceKey, `Tự động cộng dồn từ chấm công ngày ${workDate}`, keep, snapshot, who.id || who.username],
        );
        const dup = legacy.rows.slice(1).map((r) => r.id);
        if (dup.length) await client.query("UPDATE task_production_entries SET status='draft',adjustment_reason='Hợp nhất vào tiến độ tự động từ chấm công',updated_at=NOW() WHERE project_id=$1 AND id=ANY($2::uuid[])", [projectId, dup]);
      } else {
        const unitRow = await client.query("SELECT volume_unit FROM project_tasks WHERE id=$1", [taskId]);
        await client.query(
          `INSERT INTO task_production_entries(id,project_id,task_id,work_date,shift_code,performer_type,performer_id,performer_name,quantity,unit,source,source_key,status,created_by,confirmed_by,confirmed_at,note,after_snapshot)
           VALUES($1,$2,$3,$4,'HC','team',$5,$6,$7,$8,'daily_progress',$9,'confirmed',$5,$5,NOW(),$10,$11)`,
          [randomUUID(), projectId, taskId, workDate, who.id || who.username, who.full_name || who.username, quantity, unitRow.rows[0]?.volume_unit || "", sourceKey, `Tự động cộng dồn từ chấm công ngày ${workDate}`, snapshot],
        );
      }
      synced++; dates.add(workDate);
    }
    // Đối soát ngược: chấm công bị SỬA giảm hoặc XÓA thì bản ghi tự động tương
    // ứng không còn nguồn. Trước đây vòng lặp trên không bao giờ ghé qua nên
    // tiến độ giữ nguyên số cũ vĩnh viễn. Đưa về 0 thay vì xóa để giữ lịch sử.
    const orphanParams = [projectId];
    let orphanDateFilter = "";
    if (day) { orphanParams.push(day); orphanDateFilter = " AND p.work_date = $2"; }
    const orphans = await client.query(
      `SELECT p.id, p.task_id, p.work_date, p.quantity
         FROM task_production_entries p
        WHERE p.project_id = $1
          AND p.status = 'confirmed'
          AND p.source = 'daily_progress'
          AND p.quantity <> 0
          AND p.after_snapshot->>'attendanceAutoSync' = 'true'${orphanDateFilter}
          AND NOT EXISTS (
            SELECT 1 FROM attendance_entries a
             WHERE a.project_id = p.project_id
               AND a.work_task_id = p.task_id
               AND a.work_date = p.work_date
               AND a.is_valid = TRUE
               AND a.quantity > 0
          )
        FOR UPDATE`,
      orphanParams,
    );
    for (const row of orphans.rows) {
      const orphanDate = dateText(row.work_date);
      await client.query(
        `UPDATE task_production_entries
            SET quantity = 0, status = 'confirmed', note = $3,
                before_snapshot = $4, after_snapshot = $5,
                confirmed_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND project_id = $2`,
        [
          row.id, projectId,
          `Chấm công ngày ${orphanDate} đã bị sửa/xóa nên tiến độ tự động về 0`,
          { quantity: Number(row.quantity || 0) },
          { quantity: 0, attendanceAutoSync: true, attendanceRemoved: true },
        ],
      );
      synced++; dates.add(orphanDate);
    }
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  return { synced, dates: [...dates] };
}

async function getProgressDetail(projectId) {
  const tasks = await listProjectTasks(projectId);
  const today = todayInVietnam();
  const rows = tasks.filter((task) => task.taskKind !== "external" && task.taskKind !== "rework" && task.status !== "cancelled").map((task) => {
    const plan = Number(task.baselineVolume || task.workVolume || 0), cumulative = Number(task.confirmedProducedQuantity || 0), weight = Number(task.weight || 0);
    const progress = plan > 0 ? Math.min(cumulative / plan * 100, 100) : 0;
    return { taskId: task.id, name: task.workType || task.workContent, assignee: task.assignee, startDate: task.startDate, endDate: task.endDate, unit: task.volumeUnit, planQuantity: plan, cumulativeQuantity: cumulative, remainingQuantity: Math.max(plan - cumulative, 0), progress, weight, contribution: progress * weight / 100, status: task.status, todayQuantity: 0, targetProductivity: Number(task.targetProductivity || 0) };
  });
  const [effectiveDailyRows, holidaySet, unsynced] = await Promise.all([
    getProductionDailyTotals(projectId),
    getNonWorkingDaySet(),
    pool.query(`WITH attendance_daily AS (
        SELECT work_date,work_task_id task_id,SUM(quantity)::numeric quantity
          FROM attendance_entries
         WHERE project_id=$1 AND is_valid=TRUE AND work_task_id IS NOT NULL AND quantity>0
         GROUP BY work_date,work_task_id
      )
      SELECT a.work_date,SUM(a.quantity)::numeric quantity,COUNT(*)::int task_count
        FROM attendance_daily a
       WHERE NOT EXISTS (
         SELECT 1 FROM task_production_entries p
          WHERE p.project_id=$1 AND p.task_id=a.task_id AND p.work_date=a.work_date
            AND p.status='confirmed' AND (p.source='daily_progress' OR p.source_key LIKE 'daily-progress:%')
       )
       GROUP BY a.work_date ORDER BY a.work_date`, [projectId]),
  ]);
  const todayMap = new Map();
  const recentMap = new Map();
  const recentFrom = addDaysText(today, -6);
  effectiveDailyRows.forEach((row) => {
    if (row.workDate === today) todayMap.set(row.taskId, (todayMap.get(row.taskId) || 0) + Number(row.quantity || 0));
    if (row.workDate >= recentFrom && row.workDate <= today) recentMap.set(row.taskId, (recentMap.get(row.taskId) || 0) + Number(row.quantity || 0));
  });
  rows.forEach((row) => {
    row.todayQuantity = todayMap.get(row.taskId) || 0;
    const avgDaily = (recentMap.get(row.taskId) || 0) / 7;
    const daysLeft = row.endDate
      ? (row.endDate < today ? -countBillableDays(addDaysText(row.endDate, 1), today, holidaySet) : Math.max(countBillableDays(today, row.endDate, holidaySet) - 1, 0))
      : 0;
    const requiredDaily = daysLeft > 0 ? row.remainingQuantity / daysLeft : row.remainingQuantity;
    const productivityBasis = Number(row.targetProductivity || 0);
    const suggestedStaff = productivityBasis > 0 && requiredDaily > 0 ? Math.max(1, Math.ceil(requiredDaily / productivityBasis)) : 0;
    const suggestedAdditionalStaff = productivityBasis > 0 && requiredDaily > avgDaily ? Math.max(1, Math.ceil((requiredDaily - avgDaily) / productivityBasis)) : 0;
    row.avgDaily = Number(avgDaily.toFixed(2));
    row.requiredDaily = Number(requiredDaily.toFixed(2));
    row.productivityBasis = Number(productivityBasis.toFixed(2));
    row.suggestedStaff = suggestedStaff;
    row.suggestedAdditionalStaff = suggestedAdditionalStaff;
    row.daysLeft = daysLeft;
    if (row.progress >= 100) {
      row.forecastDate = today;
      row.forecastStatus = row.cumulativeQuantity > row.planQuantity ? "over_plan" : (row.endDate && today > row.endDate ? "completed_late_or_over" : "completed");
      row.forecastMessage = row.cumulativeQuantity > row.planQuantity
        ? `Đã vượt kế hoạch ${Number(row.cumulativeQuantity - row.planQuantity).toFixed(2)} ${row.unit || "đơn vị"}; cần rà soát lại phạm vi làm và đối chiếu HĐ/nghiệm thu để tránh vượt HĐ.`
        : (row.endDate && today > row.endDate
          ? `Đã đạt khối lượng nhưng đã qua hạn ${Math.abs(daysLeft)} ngày; kiểm tra nghiệm thu và chốt nguyên nhân trễ.`
          : "Đã đạt khối lượng kế hoạch; kiểm tra nghiệm thu để chốt hoàn thành và tránh phát sinh ngoài phạm vi.");
      row.forecastActionMessage = row.cumulativeQuantity > row.planQuantity
        ? "Hành động: tạm dừng ghi nhận phần vượt nếu chưa có CR/phụ lục HĐ; PM rà soát phạm vi, nghiệm thu và hợp đồng trước khi tiếp tục."
        : "Hành động: chốt nghiệm thu/đóng WBS hoặc cập nhật phạm vi nếu còn phát sinh.";
    } else if (avgDaily > 0) {
      let cursor = today, left = row.remainingQuantity, guard = 0;
      while (left > 0 && guard < 730) { cursor = addDaysText(cursor,1); if (countBillableDays(cursor,cursor,holidaySet)>0) left -= avgDaily; guard += 1; }
      row.forecastDate = cursor;
      row.forecastStatus = row.endDate && cursor > row.endDate ? "late" : "on_track";
      row.forecastMessage = row.forecastStatus === "late"
        ? `Đang chậm tiến độ: nếu tiếp tục như hiện tại thì đến ${cursor} mới xong, sau hạn ${row.endDate}.`
        : `Nếu tiếp tục như hiện tại, dự báo đạt vào ${cursor}.`;
      row.forecastActionMessage = row.forecastStatus === "late"
        ? (suggestedAdditionalStaff > 0
          ? `Hành động: bổ sung tối thiểu ${suggestedAdditionalStaff} nhân sự quy đổi cho khâu này hoặc tăng năng suất để đạt ${row.requiredDaily}/${row.unit || "đơn vị"}/ngày.`
          : "Hành động: rà lại năng suất/ngày và điều phối thêm nguồn lực nếu có vướng mắc.")
        : "Hành động: tiếp tục duy trì nhịp hiện tại và theo dõi cập nhật confirmed hằng ngày.";
    } else {
      row.forecastDate = "";
      row.forecastStatus = row.remainingQuantity > 0 ? "no_recent_data" : "";
      row.forecastMessage = row.remainingQuantity > 0 ? "Chưa thấy bắt đầu/cập nhật sản lượng confirmed gần đây nên chưa đủ dữ liệu dự báo thực tế." : "";
      row.forecastActionMessage = row.remainingQuantity > 0
        ? (suggestedStaff > 0
          ? `Hành động: bắt đầu ngay với tối thiểu ${suggestedStaff} nhân sự quy đổi theo năng suất định mức ${row.productivityBasis}/${row.unit || "đơn vị"}/ngày để đảm bảo kế hoạch.`
          : "Hành động: bắt đầu ngay và bổ sung định mức năng suất/nhân sự cho WBS để hệ thống tính quy mô cần thiết.")
        : "";
    }
  });
  const totalWeight = rows.filter((row) => row.planQuantity > 0 && row.weight > 0).reduce((sum, row) => sum + row.weight, 0);
  const unsyncedDates = unsynced.rows.map((row) => ({ date: dateText(row.work_date), quantity: Number(row.quantity || 0), taskCount: Number(row.task_count || 0) }));
  return { projectId, today, totalWeight, weightValid: Math.abs(totalWeight - 100) < 0.01, overallProgress: rows.reduce((sum, row) => sum + row.contribution, 0), unsyncedAttendanceCount: unsyncedDates.length, unsyncedAttendanceQuantity: unsyncedDates.reduce((sum,row)=>sum+row.quantity,0), unsyncedDates, rows };
}

async function getProgressRecommendations(projectId) {
  const [detail, project, holidaySet] = await Promise.all([
    getProgressDetail(projectId),
    getProjectRow(projectId),
    getNonWorkingDaySet(),
  ]);
  const today = detail.today;
  const recentFrom = addDaysText(today, -6);
  const recent = await pool.query("SELECT task_id,SUM(quantity)::numeric quantity,MAX(work_date) latest FROM task_production_entries WHERE project_id=$1 AND work_date BETWEEN $2 AND $3 AND status='confirmed' GROUP BY task_id", [projectId, recentFrom, today]);
  const recentMap = new Map(recent.rows.map((row) => [row.task_id, row]));
  const recommendations = [];
  detail.rows.forEach((row) => {
    if (row.progress >= 100 || !row.endDate) return;
    const daysLeft = row.endDate < today
      ? -countBillableDays(addDaysText(row.endDate, 1), today, holidaySet)
      : Math.max(countBillableDays(today, row.endDate, holidaySet) - 1, 0);
    const recentQty = Number(recentMap.get(row.taskId)?.quantity || 0), avgDaily = recentQty / 7;
    const requiredDaily = daysLeft > 0 ? row.remainingQuantity / daysLeft : row.remainingQuantity;
    let code = "", severity = 4, message = "", action = "";
    if (daysLeft < 0) { code = "overdue"; severity = 1; message = `Quá hạn ${Math.abs(daysLeft)} ngày, còn ${row.remainingQuantity} ${row.unit || "đơn vị"}.`; action = "Ưu tiên nguồn lực và chốt kế hoạch bù ngay."; }
    else if (daysLeft <= 3 && row.remainingQuantity > 0) { code = "due_soon"; severity = 3; message = `Còn ${daysLeft} ngày và ${row.remainingQuantity} ${row.unit || "đơn vị"}.`; action = "Xác nhận năng lực hoàn thành trước hạn."; }
    else if (avgDaily > 0 && avgDaily + 0.001 < requiredDaily) { code = "at_risk"; severity = 2; message = `Tốc độ 7 ngày ${avgDaily.toFixed(2)}/ngày thấp hơn mức cần ${requiredDaily.toFixed(2)}/ngày.`; action = "Tăng năng suất hoặc điều chỉnh nguồn lực."; }
    else if (row.startDate && row.startDate < today && countBillableDays(row.startDate, today, holidaySet) > 2 && row.cumulativeQuantity <= 0) { code = "not_started"; severity = 4; message = "Đã qua ít nhất 2 ngày làm việc từ ngày bắt đầu nhưng chưa có khối lượng."; action = "Kiểm tra vướng mắc và cập nhật tiến độ."; }
    else if (row.cumulativeQuantity > 0 && !recentMap.get(row.taskId)) { code = "no_update"; severity = 4; message = "Không có cập nhật trong 7 ngày gần nhất."; action = "Yêu cầu phụ trách cập nhật hoặc xác nhận tạm dừng."; }
    if (code) recommendations.push({ taskId: row.taskId, name: row.name, endDate: row.endDate, code, severity, daysLeft, avgDaily, requiredDaily, message, action });
  });
  recommendations.sort((a,b) => a.severity-b.severity || a.daysLeft-b.daysLeft);
  const [control, registerItems, changes, acceptances, workResult] = await Promise.all([
    getProjectControlRoom(projectId),
    listProjectRegister(projectId),
    listProjectChanges(projectId),
    listProjectAcceptances(projectId),
    pool.query(
      `SELECT id, title, status, due_at
         FROM operational_work_items
        WHERE project_id = $1
          AND status NOT IN ('completed', 'approved', 'cancelled')
        ORDER BY CASE status WHEN 'blocked' THEN 0 WHEN 'assigned' THEN 1 ELSE 2 END,
                 due_at NULLS LAST
        LIMIT 20`,
      [projectId],
    ),
  ]);
  const executive = buildExecutiveActions({
    project: project ? toApiProject(project) : {},
    detail,
    control,
    recommendations,
    registerItems,
    changes,
    acceptances,
    workItems: workResult.rows,
    today,
    holidays: holidaySet,
  });
  return {
    projectId,
    generatedAt: new Date().toISOString(),
    recommendations,
    projectSnapshot: executive.projectSnapshot,
    actions: executive.actions,
  };
}

async function deleteProductionEntry(projectId, entryId) {
  const result = await pool.query("DELETE FROM task_production_entries WHERE project_id = $1 AND id = $2 RETURNING *", [projectId, entryId]);
  if (result.rows[0]) await refreshTaskStatusFromProduction(projectId, result.rows[0].task_id);
  return result.rows[0] ? toApiProductionEntry(result.rows[0]) : null;
}

async function previewProductionImport(projectId, payload = {}) {
  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  const tasks = await listProjectTasks(projectId);
  const taskByCode = new Map();
  tasks.forEach((task) => {
    [task.id, task.workType, task.workContent, `${task.workType} - ${task.workContent}`]
      .filter(Boolean)
      .forEach((key) => taskByCode.set(normalizeLookup(key), task));
  });
  const existing = await pool.query(
    `SELECT task_id, work_date, shift_code, COALESCE(performer_id, '') AS performer_id, COALESCE(performer_name, '') AS performer_name
       FROM task_production_entries
      WHERE project_id = $1`,
    [projectId],
  );
  const seen = new Set(existing.rows.map((row) => [
    row.task_id,
    dateText(row.work_date),
    row.shift_code || "HC",
    row.performer_id || "",
    normalizeLookup(row.performer_name || ""),
  ].join("|")));
  return rows.map((raw, index) => {
    const lookup = normalizeLookup(raw.taskId || raw.taskCode || raw.taskName || raw.workName || "");
    const task = taskByCode.get(lookup) || tasks.find((item) => normalizeLookup(item.workContent || "").includes(lookup) && lookup);
    const data = {
      taskId: task?.id || raw.taskId || "",
      taskName: task ? `${task.workType} - ${task.workContent}` : String(raw.taskName || raw.workName || raw.taskId || ""),
      workDate: excelDate(raw.workDate || raw.Ngay || raw["Ngày"] || ""),
      shiftCode: String(raw.shiftCode || raw.Ca || "HC").trim() || "HC",
      performerType: raw.performerType || "person",
      performerId: String(raw.performerId || raw.employeeCode || raw["Mã nhân sự"] || "").trim(),
      performerName: String(raw.performerName || raw.fullName || raw["Người thực hiện"] || raw.teamName || "").trim(),
      quantity: parseExcelNumber(raw.quantity ?? raw["Số lượng"] ?? raw.SoLuong, 0),
      unit: String(raw.unit || raw["Đơn vị"] || task?.volumeUnit || "").trim(),
      source: "excel",
      status: raw.status === "confirmed" ? "confirmed" : "draft",
      note: String(raw.note || raw["Ghi chú"] || "").trim(),
    };
    const errors = [];
    if (!task) errors.push("Không tìm thấy WBS");
    const error = validateProductionEntry(data);
    if (error) errors.push(error);
    const dedupeKey = [data.taskId, data.workDate, data.shiftCode, data.performerId, normalizeLookup(data.performerName)].join("|");
    if (seen.has(dedupeKey)) errors.push("Trùng dự án/WBS/ngày/ca/người");
    if (!errors.length) seen.add(dedupeKey);
    return {
      rowNumber: index + 1,
      valid: errors.length === 0,
      errors,
      data,
    };
  });
}

async function confirmProductionImport(projectId, payload = {}, actor = null) {
  const previewRows = await previewProductionImport(projectId, payload);
  const validRows = previewRows.filter((row) => row.valid);
  const imported = [];
  for (const row of validRows) {
    imported.push(await createProductionEntry(projectId, row.data, actor));
  }
  return {
    imported: imported.length,
    rejected: previewRows.length - validRows.length,
    rows: imported,
    errors: previewRows.filter((row) => !row.valid),
  };
}

async function getProjectProductivity(projectId, { fromDate = "", toDate = "" } = {}) {
  const params = [projectId];
  const clauses = ["pe.project_id = $1", "pe.status = 'confirmed'"];
  if (fromDate) { params.push(fromDate); clauses.push(`pe.work_date >= $${params.length}`); }
  if (toDate) { params.push(toDate); clauses.push(`pe.work_date <= $${params.length}`); }
  const production = await pool.query(
    `SELECT pe.work_date,
            pe.task_id,
            t.work_type,
            t.work_content,
            t.volume_unit,
            SUM(pe.quantity)::numeric AS quantity
       FROM task_production_entries pe
       JOIN project_tasks t ON t.id = pe.task_id
      WHERE ${clauses.join(" AND ")}
      GROUP BY pe.work_date, pe.task_id, t.work_type, t.work_content, t.volume_unit
      ORDER BY pe.work_date DESC`,
    params,
  );
  const attendance = await pool.query(
    `SELECT work_date, employee_code, full_name, SUM(work_hours)::numeric AS work_hours
       FROM attendance_entries
      WHERE project_id = $1
        AND COALESCE(source, 'attendance') <> 'progress_update'
        ${fromDate ? "AND work_date >= $2" : ""}
        ${toDate ? `AND work_date <= $${fromDate ? 3 : 2}` : ""}
      GROUP BY work_date, employee_code, full_name`,
    [projectId, ...[fromDate, toDate].filter(Boolean)],
  );
  const totalQuantity = production.rows.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const totalHours = attendance.rows.reduce((sum, row) => sum + Number(row.work_hours || 0), 0);
  return {
    projectId,
    fromDate,
    toDate,
    totalQuantity,
    totalHours,
    quantityPerHour: totalHours > 0 ? Number((totalQuantity / totalHours).toFixed(2)) : null,
    productionRows: production.rows.map((row) => ({
      workDate: dateText(row.work_date),
      taskId: row.task_id,
      taskName: `${row.work_type || ""}${row.work_content ? ` - ${row.work_content}` : ""}`.trim(),
      quantity: Number(row.quantity || 0),
      unit: row.volume_unit || "",
    })),
    attendanceRows: attendance.rows.map((row) => ({
      workDate: dateText(row.work_date),
      employeeCode: row.employee_code,
      fullName: row.full_name,
      workHours: Number(row.work_hours || 0),
    })),
  };
}

function toApiCharter(row = {}) {
  return {
    projectId: row.project_id,
    objectives: row.objectives || "",
    inScope: row.in_scope || "",
    outScope: row.out_scope || "",
    inputData: row.input_data || "",
    outputProducts: row.output_products || "",
    handoverCriteria: row.handover_criteria || "",
    acceptanceCriteria: row.acceptance_criteria || "",
    sla: row.sla || "",
    contractValue: Number(row.contract_value || 0),
    contractStartDate: dateText(row.contract_start_date),
    contractEndDate: dateText(row.contract_end_date),
    commitmentMilestones: row.commitment_milestones || [],
    pmContact: row.pm_contact || "",
    leaderContact: row.leader_contact || "",
    customerContact: row.customer_contact || "",
    stakeholders: row.stakeholders || [],
    constraints: row.constraints || "",
    assumptions: row.assumptions || "",
    notes: row.notes || "",
    updatedBy: row.updated_by || "",
    updatedAt: row.updated_at,
    createdAt: row.created_at,
  };
}

async function getProjectCharter(projectId) {
  const result = await pool.query("SELECT * FROM project_charters WHERE project_id = $1", [projectId]);
  return result.rows[0] ? toApiCharter(result.rows[0]) : null;
}

async function upsertProjectCharter(projectId, payload = {}, actor = null) {
  const result = await pool.query(
    `INSERT INTO project_charters (
       project_id, objectives, in_scope, out_scope, input_data, output_products,
       handover_criteria, acceptance_criteria, sla, contract_value,
       contract_start_date, contract_end_date, commitment_milestones,
       pm_contact, leader_contact, customer_contact, stakeholders,
       constraints, assumptions, notes, updated_by, updated_at
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,NOW())
     ON CONFLICT (project_id) DO UPDATE
       SET objectives = EXCLUDED.objectives,
           in_scope = EXCLUDED.in_scope,
           out_scope = EXCLUDED.out_scope,
           input_data = EXCLUDED.input_data,
           output_products = EXCLUDED.output_products,
           handover_criteria = EXCLUDED.handover_criteria,
           acceptance_criteria = EXCLUDED.acceptance_criteria,
           sla = EXCLUDED.sla,
           contract_value = EXCLUDED.contract_value,
           contract_start_date = EXCLUDED.contract_start_date,
           contract_end_date = EXCLUDED.contract_end_date,
           commitment_milestones = EXCLUDED.commitment_milestones,
           pm_contact = EXCLUDED.pm_contact,
           leader_contact = EXCLUDED.leader_contact,
           customer_contact = EXCLUDED.customer_contact,
           stakeholders = EXCLUDED.stakeholders,
           constraints = EXCLUDED.constraints,
           assumptions = EXCLUDED.assumptions,
           notes = EXCLUDED.notes,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()
     RETURNING *`,
    [
      projectId,
      payload.objectives || "",
      payload.inScope || payload.in_scope || "",
      payload.outScope || payload.out_scope || "",
      payload.inputData || payload.input_data || "",
      payload.outputProducts || payload.output_products || "",
      payload.handoverCriteria || payload.handover_criteria || "",
      payload.acceptanceCriteria || payload.acceptance_criteria || "",
      payload.sla || "",
      Number(payload.contractValue ?? payload.contract_value ?? 0),
      payload.contractStartDate || payload.contract_start_date || null,
      payload.contractEndDate || payload.contract_end_date || null,
      JSON.stringify(payload.commitmentMilestones || payload.commitment_milestones || []),
      payload.pmContact || payload.pm_contact || "",
      payload.leaderContact || payload.leader_contact || "",
      payload.customerContact || payload.customer_contact || "",
      JSON.stringify(payload.stakeholders || []),
      payload.constraints || "",
      payload.assumptions || "",
      payload.notes || payload.note || "",
      actor?.id || actor?.username || "",
    ],
  );
  return toApiCharter(result.rows[0]);
}

function toApiPipelineStage(row = {}) {
  return {
    id: row.id,
    projectId: row.project_id,
    code: row.code,
    name: row.name,
    enabled: row.enabled !== false,
    sortOrder: Number(row.sort_order || 0),
    locked: Boolean(row.locked),
    note: row.note || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listProjectPipeline(projectId) {
  const result = await pool.query("SELECT * FROM project_pipeline_stages WHERE project_id = $1 ORDER BY sort_order, created_at", [projectId]);
  return result.rows.map(toApiPipelineStage);
}

async function updateProjectPipeline(projectId, payload = {}) {
  await ensureProjectOperationalDefaults(projectId);
  const items = Array.isArray(payload.items) ? payload.items : [];
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const item of items) {
      const code = String(item.code || "").trim().toUpperCase();
      if (!code) continue;
      await client.query(
        `INSERT INTO project_pipeline_stages (id, project_id, code, name, enabled, sort_order, locked, note, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
         ON CONFLICT (project_id, code) DO UPDATE
           SET name = EXCLUDED.name,
               enabled = EXCLUDED.enabled,
               sort_order = EXCLUDED.sort_order,
               locked = EXCLUDED.locked,
               note = EXCLUDED.note,
               updated_at = NOW()`,
        [
          item.id || randomUUID(),
          projectId,
          code,
          String(item.name || code).trim(),
          item.enabled !== false,
          Number(item.sortOrder ?? item.sort_order ?? 0),
          Boolean(item.locked),
          item.note || "",
        ],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return listProjectPipeline(projectId);
}

/**
 * Đối chiếu kế hoạch thi công với danh mục đầu việc.
 *
 * Hai tài liệu này mô tả cùng một công việc nhưng sống tách nhau: kế hoạch thi
 * công là bản lịch, còn đầu việc là thứ dùng để tính tiến độ và chi phí. Khi PM
 * sửa ngày trong kế hoạch mà không sửa đầu việc, hệ thống đo tiến độ theo mốc
 * cũ trong khi hiện trường chạy theo mốc mới — không ai biết cho tới lúc lệch
 * quá xa.
 *
 * Hàm này tìm các dòng kế hoạch có trỏ tới đầu việc rồi so ngày. Một đầu việc
 * có thể được nhiều dòng kế hoạch trỏ vào (ví dụ Tích hợp hồ sơ chia thành 5 lô
 * bàn giao) — khi đó ngày đề xuất là khoảng bao trọn: sớm nhất tới muộn nhất.
 */
/**
 * Gợi ý tên đầu việc đúng cho một dòng kế hoạch đang trỏ sai.
 *
 * Chỉ gợi ý trong đúng tập tên mà ô "WBS tham chiếu" ở tab Kế hoạch cho chọn
 * (đầu việc không phải việc ngoài, lấy theo `workType || workContent`) — gợi ý
 * một cái tên không bấm chọn được thì PM vẫn phải tự mò. Ngưỡng để cao và bắt
 * buộc có người thắng duy nhất: đoán sai còn tệ hơn không đoán.
 */
function suggestWbsReferenceName(reference, tasks) {
  const tokens = (value) => new Set(String(value || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  const target = tokens(reference);
  if (!target.size) return "";
  const scored = tasks
    .filter((task) => (task.taskKind || "normal") !== "external")
    .map((task) => String(task.workType || task.workContent || "").trim())
    .filter(Boolean)
    .map((name) => {
      const candidate = tokens(name);
      const shared = [...target].filter((word) => candidate.has(word)).length;
      return { name, score: shared / new Set([...target, ...candidate]).size };
    })
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best || best.score < 0.6) return "";
  return scored[1] && scored[1].score === best.score ? "" : best.name;
}

async function getPlanWbsReconciliation(projectId) {
  const version = await pool.query(
    "SELECT id, version FROM construction_plan_versions WHERE project_id = $1 AND status = 'active' LIMIT 1",
    [projectId],
  );
  if (!version.rowCount) {
    return { hasPlan: false, planVersion: null, activeVersionId: null, mismatches: [], unlinked: [], tasksWithoutPlan: [], fixes: [] };
  }

  const [items, tasks] = await Promise.all([
    pool.query(
      `SELECT item_no, content, start_date, end_date, wbs_reference, item_type, sort_order
         FROM construction_plan_items WHERE version_id = $1 AND item_type <> 'phase' ORDER BY sort_order`,
      [version.rows[0].id],
    ),
    listProjectTasks(projectId),
  ]);

  const norm = (value) => String(value || "").trim().toLowerCase();
  const taskByName = new Map();
  tasks.forEach((task) => {
    [task.workContent, task.workType].filter(Boolean).forEach((name) => {
      if (!taskByName.has(norm(name))) taskByName.set(norm(name), task);
    });
  });

  // Gom các dòng kế hoạch theo đầu việc mà chúng trỏ tới.
  const byTask = new Map();
  const unlinked = [];
  items.rows.forEach((row) => {
    const ref = String(row.wbs_reference || "").trim();
    const task = ref ? taskByName.get(norm(ref)) : null;
    if (!task) {
      // Bỏ qua dòng cố ý không gắn — đó là dòng lịch thuần.
      if (!ref || /^kh[oô]ng g[aắ]n/i.test(ref)) return;
      unlinked.push({
        itemNo: row.item_no, content: row.content,
        wbsReference: ref, startDate: dateText(row.start_date), endDate: dateText(row.end_date),
      });
      return;
    }
    const bucket = byTask.get(task.id) || { task, rows: [] };
    bucket.rows.push(row);
    byTask.set(task.id, bucket);
  });

  const mismatches = [];
  byTask.forEach(({ task, rows }) => {
    const starts = rows.map((r) => dateText(r.start_date)).filter(Boolean).sort();
    const ends = rows.map((r) => dateText(r.end_date)).filter(Boolean).sort();
    const planStart = starts[0] || "";
    const planEnd = ends[ends.length - 1] || "";
    const startDiff = planStart && task.startDate && planStart !== task.startDate;
    const endDiff = planEnd && task.endDate && planEnd !== task.endDate;
    if (!startDiff && !endDiff) return;
    mismatches.push({
      taskId: task.id,
      taskName: task.workType || task.workContent,
      planRows: rows.map((r) => ({ itemNo: r.item_no, content: r.content, startDate: dateText(r.start_date), endDate: dateText(r.end_date) })),
      planStartDate: planStart,
      planEndDate: planEnd,
      wbsStartDate: task.startDate,
      wbsEndDate: task.endDate,
      startDiff: Boolean(startDiff),
      endDiff: Boolean(endDiff),
      spansMultipleRows: rows.length > 1,
    });
  });

  const linkedTaskIds = new Set([...byTask.keys()]);
  const tasksWithoutPlan = tasks
    .filter((task) => task.taskKind === "normal" && !linkedTaskIds.has(task.id))
    .map((task) => ({ taskId: task.id, taskName: task.workType || task.workContent, startDate: task.startDate, endDate: task.endDate, weight: Number(task.weight || 0) }));

  return {
    hasPlan: true,
    planVersion: version.rows[0].version,
    activeVersionId: version.rows[0].id,
    mismatches,
    unlinked,
    tasksWithoutPlan,
    fixes: buildPlanWbsFixes({ mismatches, unlinked, tasksWithoutPlan }, tasks),
    inSync: mismatches.length === 0 && unlinked.length === 0 && tasksWithoutPlan.length === 0,
  };
}

/**
 * Ba loại lệch ở trên, quy về một danh sách phẳng để tab Kế hoạch chỉ thẳng ra
 * dòng nào - thông số nào - đang là gì - nên là gì. Mỗi phần tử là một ô cần
 * sửa, nên `date_mismatch` bị tách đôi theo ngày bắt đầu / ngày kết thúc.
 */
function buildPlanWbsFixes({ mismatches, unlinked, tasksWithoutPlan }, tasks) {
  const fixes = [];
  // Message đi thẳng ra màn điều hành nên viết theo cách đọc của người dùng.
  const vnDate = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? String(value).split("-").reverse().join("/") : String(value || "—"));
  const vnNumber = (value) => Number(value || 0).toLocaleString("vi-VN");

  tasksWithoutPlan.forEach((task) => {
    fixes.push({
      kind: "task_without_plan_row",
      severity: "high",
      itemNo: "",
      taskId: task.taskId,
      taskName: task.taskName,
      field: "row",
      current: "",
      suggested: { content: task.taskName, startDate: task.startDate, endDate: task.endDate, wbsReference: task.taskName },
      message: `Đầu việc "${task.taskName}" (${vnNumber(task.weight)}% trọng số, ${vnDate(task.startDate)} → ${vnDate(task.endDate)}) chưa có dòng nào trong kế hoạch.`,
    });
  });

  unlinked.forEach((row) => {
    const suggested = suggestWbsReferenceName(row.wbsReference, tasks);
    fixes.push({
      kind: "unlinked_wbs_reference",
      severity: "high",
      itemNo: row.itemNo,
      taskId: "",
      taskName: "",
      field: "wbsReference",
      current: row.wbsReference,
      suggested,
      message: suggested
        ? `Dòng ${row.itemNo} trỏ tới "${row.wbsReference}" — không có đầu việc nào tên vậy, gần nhất là "${suggested}".`
        : `Dòng ${row.itemNo} trỏ tới "${row.wbsReference}" — không có đầu việc nào tên vậy. Chọn đúng đầu việc, hoặc đổi thành "Không gắn WBS" nếu đây là dòng lịch thuần.`,
    });
  });

  mismatches.forEach((item) => {
    const where = item.spansMultipleRows ? `${item.planRows.length} dòng (${item.planRows.map((r) => r.itemNo).join(", ")})` : `Dòng ${item.planRows[0]?.itemNo || "—"}`;
    if (item.startDiff) {
      fixes.push({
        kind: "date_mismatch", severity: "medium", itemNo: item.planRows[0]?.itemNo || "",
        taskId: item.taskId, taskName: item.taskName, field: "startDate",
        current: item.planStartDate, suggested: item.wbsStartDate,
        message: `${where} ghi ngày bắt đầu ${vnDate(item.planStartDate)}, còn đầu việc "${item.taskName}" ghi ${vnDate(item.wbsStartDate)}.`,
      });
    }
    if (item.endDiff) {
      fixes.push({
        kind: "date_mismatch", severity: "medium", itemNo: item.planRows[item.planRows.length - 1]?.itemNo || "",
        taskId: item.taskId, taskName: item.taskName, field: "endDate",
        current: item.planEndDate, suggested: item.wbsEndDate,
        message: `${where} ghi ngày kết thúc ${vnDate(item.planEndDate)}, còn đầu việc "${item.taskName}" ghi ${vnDate(item.wbsEndDate)}.`,
      });
    }
  });

  return fixes;
}

/** Đưa ngày của đầu việc về khớp kế hoạch thi công. */
/**
 * Trọng số mốc = tổng tỉ trọng các đầu việc gắn mốc đó.
 *
 * Trước đây trọng số mốc là con số cứng nhập tay (5/10/30/...) và luôn chỏi với
 * tỉ trọng WBS. Giờ tỉ trọng đầu việc đã phải đủ 100% cho cả dự án, nên cộng
 * ngược lên là ra trọng số mốc — bất biến "tổng mốc = 100%" tự đúng, không phải
 * canh tay. Mốc checkpoint (các đợt nghiệm thu sinh từ kế hoạch) giữ trọng số 0.
 */
async function recomputeMilestoneWeightsFromTasks(projectId, db = pool) {
  if (!isUuid(projectId)) return;
  await db.query(
    `UPDATE project_milestones m
        SET weight = COALESCE((
              SELECT SUM(t.weight)
                FROM project_tasks t
               WHERE t.project_id = m.project_id
                 AND t.milestone_code = m.code
                 AND COALESCE(t.task_kind, 'normal') <> 'rework'
            ), 0),
            updated_at = NOW()
      WHERE m.project_id = $1
        AND COALESCE(m.milestone_type, 'phase') <> 'checkpoint'`,
    [projectId],
  );
}

/**
 * Đổ ngày + mốc từ kế hoạch đang áp dụng xuống đầu việc WBS.
 *
 * Ngày và mốc của việc dự án là giá trị dẫn xuất, chảy MỘT CHIỀU kế hoạch → WBS:
 * WBS lập trước (khi chưa có kế hoạch thì để trống), kế hoạch duyệt xong thì đầu
 * việc tự ăn theo khoảng ngày của các dòng gắn nó. Chạy tự động lúc duyệt kế
 * hoạch, và chạy lại được bằng tay từ tab Công việc.
 *
 * Việc ngoài (`task_kind='external'`) không đụng tới — ngày của nó do người nhập.
 */
async function applyPlanToWbs(projectId, options = {}, actor = null) {
  const version = await pool.query(
    "SELECT id, version FROM construction_plan_versions WHERE project_id = $1 AND status = 'active' LIMIT 1",
    [projectId],
  );
  if (!version.rowCount) return { error: "Dự án chưa có kế hoạch thi công đang hiệu lực" };

  const [items, tasks] = await Promise.all([
    pool.query(
      `SELECT wbs_reference, milestone_stage, start_date, end_date
         FROM construction_plan_items
        WHERE version_id = $1 AND wbs_reference IS NOT NULL AND btrim(wbs_reference) <> ''`,
      [version.rows[0].id],
    ),
    pool.query(
      `SELECT id, work_type, work_content, start_date, end_date, milestone_code
         FROM project_tasks
        WHERE project_id = $1 AND COALESCE(task_kind, 'normal') = 'normal'`,
      [projectId],
    ),
  ]);

  // Gom các dòng kế hoạch theo tên đầu việc chúng trỏ tới: ngày sớm nhất →
  // muộn nhất, mốc lấy dòng đầu tiên có gán.
  const norm = (value) => String(value || "").trim().toLowerCase();
  const byRef = new Map();
  items.rows.forEach((row) => {
    const ref = String(row.wbs_reference || "").trim();
    if (!ref || /^kh[oô]ng g[aắ]n/i.test(ref)) return;
    const bucket = byRef.get(norm(ref)) || { startDate: "", endDate: "", milestoneStage: "" };
    const start = dateText(row.start_date);
    const end = dateText(row.end_date);
    if (start && (!bucket.startDate || start < bucket.startDate)) bucket.startDate = start;
    if (end && (!bucket.endDate || end > bucket.endDate)) bucket.endDate = end;
    if (!bucket.milestoneStage && row.milestone_stage) bucket.milestoneStage = row.milestone_stage;
    byRef.set(norm(ref), bucket);
  });

  const only = Array.isArray(options.taskIds) && options.taskIds.length ? new Set(options.taskIds) : null;
  const applied = [];
  for (const task of tasks.rows) {
    if (only && !only.has(task.id)) continue;
    const target = byRef.get(norm(task.work_content)) || byRef.get(norm(task.work_type));
    if (!target) continue;
    const before = { startDate: dateText(task.start_date), endDate: dateText(task.end_date), milestoneCode: task.milestone_code || "" };
    const after = { startDate: target.startDate || before.startDate, endDate: target.endDate || before.endDate, milestoneCode: target.milestoneStage || before.milestoneCode };
    if (before.startDate === after.startDate && before.endDate === after.endDate && before.milestoneCode === after.milestoneCode) continue;
    await pool.query(
      `UPDATE project_tasks
          SET start_date = $2::date, end_date = $3::date,
              milestone_code = NULLIF($4, ''), updated_at = NOW()
        WHERE project_id = $1 AND id = $5`,
      [projectId, after.startDate || null, after.endDate || null, after.milestoneCode, task.id],
    );
    applied.push({ taskId: task.id, taskName: task.work_type || task.work_content, from: before, to: after });
  }

  await recomputeMilestoneWeightsFromTasks(projectId);
  if (!applied.length) return { planVersion: version.rows[0].version, applied: [], reconciliation: await getPlanWbsReconciliation(projectId) };

  await logAudit({
    actor, action: "project.plan-wbs.sync-dates", entityType: "project_tasks",
    entityId: projectId, projectId,
    details: { planVersion: version.rows[0].version, applied },
  });
  return { planVersion: version.rows[0].version, applied, reconciliation: await getPlanWbsReconciliation(projectId) };
}

function toApiChangeRequest(row = {}) {
  return {
    id: row.id,
    projectId: row.project_id,
    code: row.code || "",
    title: row.title,
    description: row.description || "",
    scopeImpact: row.scope_impact || "",
    volumeImpact: Number(row.volume_impact || 0),
    scheduleImpactDays: Number(row.schedule_impact_days || 0),
    costImpact: Number(row.cost_impact || 0),
    payload: row.payload || {},
    status: row.status || "draft",
    submittedBy: row.submitted_by || "",
    submittedAt: row.submitted_at || null,
    reviewedBy: row.reviewed_by || "",
    reviewedAt: row.reviewed_at || null,
    reviewReason: row.review_reason || "",
    version: Number(row.version || 1),
    createdBy: row.created_by || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listProjectChanges(projectId) {
  const result = await pool.query("SELECT * FROM project_change_requests WHERE project_id = $1 ORDER BY created_at DESC", [projectId]);
  return result.rows.map(toApiChangeRequest);
}

async function upsertProjectChange(projectId, payload = {}, actor = null) {
  if (!String(payload.title || "").trim()) {
    const error = new Error("Thiếu tiêu đề Change Request.");
    error.statusCode = 400;
    throw error;
  }
  const values = [
    payload.title.trim(),
    payload.description || "",
    payload.scopeImpact || payload.scope_impact || "",
    Number(payload.volumeImpact ?? payload.volume_impact ?? 0),
    Number(payload.scheduleImpactDays ?? payload.schedule_impact_days ?? 0),
    Number(payload.costImpact ?? payload.cost_impact ?? 0),
    JSON.stringify(payload.payload || {}),
  ];
  let result;
  if (payload.id) {
    const version = Number(payload.version);
    if (!Number.isInteger(version) || version < 1) {
      const error = new Error("Thiếu version hợp lệ khi cập nhật Change Request.");
      error.statusCode = 400;
      throw error;
    }
    result = await pool.query(
      `UPDATE project_change_requests
          SET title = $3, description = $4, scope_impact = $5, volume_impact = $6,
              schedule_impact_days = $7, cost_impact = $8, payload = $9,
              version = version + 1, updated_at = NOW()
        WHERE project_id = $1 AND id = $2 AND version = $10 AND status = ANY($11::text[])
        RETURNING *`,
      [projectId, payload.id, ...values, version, ["draft", "rejected"]],
    );
    if (!result.rowCount) {
      const current = await pool.query("SELECT status, version FROM project_change_requests WHERE project_id = $1 AND id = $2", [projectId, payload.id]);
      const error = new Error(current.rowCount
        ? (Number(current.rows[0].version) !== version
          ? "Change Request đã được người khác cập nhật. Hãy tải lại dữ liệu."
          : `Không thể sửa Change Request ở trạng thái ${current.rows[0].status}.`)
        : "Không tìm thấy Change Request.");
      error.statusCode = current.rowCount ? 409 : 404;
      error.details = current.rowCount ? { currentVersion: Number(current.rows[0].version), submittedVersion: version } : undefined;
      throw error;
    }
  } else {
    result = await pool.query(
      `INSERT INTO project_change_requests (
         id, project_id, code, title, description, scope_impact, volume_impact,
         schedule_impact_days, cost_impact, payload, status, version, created_by, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'draft',1,$11,NOW())
       RETURNING *`,
      [randomUUID(), projectId, payload.code || `CR-${Date.now()}`, ...values, actor?.id || actor?.username || ""],
    );
  }
  return toApiChangeRequest(result.rows[0]);
}

async function transitionProjectChange(projectId, changeId, action, payload = {}, actor = null) {
  const statusByAction = { submit: "submitted", approve: "approved", reject: "rejected" };
  const status = statusByAction[action];
  if (!status) throw new Error("Thao tác Change Request không hợp lệ.");
  const version = Number(payload.version);
  if (!Number.isInteger(version) || version < 1) {
    const error = new Error("Thiếu version hợp lệ khi chuyển trạng thái Change Request.");
    error.statusCode = 400;
    throw error;
  }
  if (["approve", "reject"].includes(action)) requireReason(payload, action === "approve" ? "duyệt Change Request" : "từ chối Change Request");
  const allowedFrom = action === "submit" ? ["draft", "rejected"] : ["submitted"];
  const result = await pool.query(
    `UPDATE project_change_requests
        SET status = $3,
            submitted_by = CASE WHEN $4 = 'submit' THEN $5 ELSE submitted_by END,
            submitted_at = CASE WHEN $4 = 'submit' THEN NOW() ELSE submitted_at END,
            reviewed_by = CASE WHEN $4 IN ('approve','reject') THEN $5 ELSE reviewed_by END,
            reviewed_at = CASE WHEN $4 IN ('approve','reject') THEN NOW() ELSE reviewed_at END,
            review_reason = CASE WHEN $4 IN ('approve','reject') THEN $6 ELSE review_reason END,
            version = version + 1,
            updated_at = NOW()
      WHERE project_id = $1 AND id = $2 AND version = $7 AND status = ANY($8::text[])
      RETURNING *`,
    [projectId, changeId, status, action, actor?.id || actor?.username || "", payload.reason || payload.approvalReason || "", version, allowedFrom],
  );
  if (!result.rowCount) {
    const current = await pool.query("SELECT status, version FROM project_change_requests WHERE project_id = $1 AND id = $2", [projectId, changeId]);
    if (!current.rowCount) return null;
    const row = current.rows[0];
    const error = new Error(Number(row.version) !== version
      ? "Change Request đã được người khác xử lý. Hãy tải lại dữ liệu."
      : `Không thể ${action} Change Request ở trạng thái ${row.status}.`);
    error.statusCode = 409;
    error.details = { currentStatus: row.status, currentVersion: Number(row.version), submittedVersion: version };
    throw error;
  }
  // Duyệt phiếu thay đổi KHÔNG tự chốt mốc chuẩn nữa: mốc chuẩn của dự án là
  // phiên bản kế hoạch thi công đang áp dụng, do PM sửa và BLĐ duyệt ở tab Kế hoạch.
  return result.rows[0] ? toApiChangeRequest(result.rows[0]) : null;
}

function toApiDeliverable(row = {}) {
  return {
    id: row.id,
    projectId: row.project_id,
    code: row.code || "",
    name: row.name,
    sourceTaskIds: row.source_task_ids || [],
    requiredVolume: Number(row.required_volume || 0),
    unit: row.unit || "",
    version: row.version || "v1",
    deadline: dateText(row.deadline),
    acceptanceCriteria: row.acceptance_criteria || "",
    fileUrl: row.file_url || "",
    status: row.status || "preparing",
    note: row.note || "",
    createdBy: row.created_by || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toApiContract(row = {}, items = [], reviews = [], appendices = []) {
  return {
    id: row.id || "",
    projectId: row.project_id || row.projectId || "",
    contractNo: row.contract_no || "",
    contractName: row.contract_name || "Hợp đồng dự án",
    customerName: row.customer_name || "",
    signedDate: dateText(row.signed_date),
    effectiveDate: dateText(row.effective_date),
    endDate: dateText(row.end_date),
    contractValue: Number(row.contract_value || 0),
    currency: row.currency || "VND",
    status: row.status || "active",
    fileUrl: row.file_url || "",
    note: row.note || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
    items,
    reviews,
    appendices,
  };
}

function toApiContractItem(row = {}) {
  const contractQuantity = Number(row.contract_quantity || 0);
  const confirmedWbsQuantity = Number(row.confirmed_wbs_quantity || 0);
  return {
    id: row.id || "",
    contractId: row.contract_id || "",
    projectId: row.project_id || "",
    itemCode: row.item_code || "",
    itemName: row.item_name || "",
    unit: row.unit || "",
    contractQuantity,
    unitPrice: Number(row.unit_price || 0),
    contractValue: Number(row.contract_value || 0),
    linkedTaskId: row.linked_task_id || "",
    linkedWbsRules: Array.isArray(row.linked_wbs_rules) ? row.linked_wbs_rules : (() => { try { return JSON.parse(row.linked_wbs_rules || "[]"); } catch { return []; } })(),
    linkedTaskName: row.linked_task_name || "",
    confirmedWbsQuantity,
    suggestedPercent: contractQuantity ? Math.min(100, Math.round((confirmedWbsQuantity / contractQuantity) * 10000) / 100) : 0,
    sortOrder: Number(row.sort_order || 0),
    note: row.note || "",
  };
}

function toApiContractAppendix(row = {}) {
  return {
    id: row.id || "",
    contractId: row.contract_id || "",
    projectId: row.project_id || "",
    appendixNo: row.appendix_no || "",
    appendixName: row.appendix_name || "Phụ lục hợp đồng",
    signedDate: dateText(row.signed_date),
    effectiveDate: dateText(row.effective_date),
    valueDelta: Number(row.value_delta || 0),
    quantityDelta: Number(row.quantity_delta || 0),
    status: row.status || "active",
    note: row.note || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
  };
}

function toApiContractReview(row = {}, items = []) {
  return {
    id: row.id || "",
    projectId: row.project_id || "",
    contractId: row.contract_id || "",
    weekStart: dateText(row.week_start),
    weekEnd: dateText(row.week_end),
    reviewStatus: row.review_status || "draft",
    reviewedBy: row.reviewed_by || "",
    reviewedAt: row.reviewed_at || "",
    submittedAt: row.submitted_at || "",
    approvedBy: row.approved_by || "",
    approvedAt: row.approved_at || "",
    summaryNote: row.summary_note || "",
    riskNote: row.risk_note || "",
    nextAction: row.next_action || "",
    items,
  };
}

function toApiContractReviewItem(row = {}) {
  return {
    id: row.id || "",
    reviewId: row.review_id || "",
    contractItemId: row.contract_item_id || "",
    linkedTaskId: row.linked_task_id || "",
    plannedQuantity: Number(row.planned_quantity || 0),
    confirmedWbsQuantity: Number(row.confirmed_wbs_quantity || 0),
    pmCompletedQuantity: Number(row.pm_completed_quantity || 0),
    pmCompletedPercent: Number(row.pm_completed_percent || 0),
    varianceQuantity: Number(row.variance_quantity || 0),
    variancePercent: Number(row.variance_percent || 0),
    note: row.note || "",
  };
}

async function listProjectContracts(projectId) {
  const [contractsResult, itemsResult, appendicesResult, reviewsResult, reviewItemsResult] = await Promise.all([
    pool.query("SELECT * FROM project_contracts WHERE project_id = $1 ORDER BY created_at DESC", [projectId]),
    pool.query(
      `WITH confirmed AS (
         SELECT task_id, COALESCE(SUM(quantity), 0)::numeric AS confirmed_wbs_quantity
           FROM task_production_entries
          WHERE project_id = $1 AND status = 'confirmed'
          GROUP BY task_id
       ), rule_totals AS (
         SELECT ci.id AS item_id,
                COALESCE(SUM(COALESCE(c.confirmed_wbs_quantity, 0) * COALESCE((rule.value->>'multiplier')::numeric, 1)), 0)::numeric AS rule_confirmed_quantity
           FROM project_contract_items ci
           LEFT JOIN LATERAL jsonb_array_elements(COALESCE(ci.linked_wbs_rules, '[]'::jsonb)) AS rule(value) ON TRUE
           LEFT JOIN confirmed c ON c.task_id = NULLIF(rule.value->>'taskId', '')::uuid
          WHERE ci.project_id = $1
          GROUP BY ci.id
       )
       SELECT ci.*, t.work_type AS linked_task_name,
              CASE WHEN jsonb_array_length(COALESCE(ci.linked_wbs_rules, '[]'::jsonb)) > 0
                   THEN COALESCE(rt.rule_confirmed_quantity, 0)::numeric
                   ELSE COALESCE(c.confirmed_wbs_quantity, 0)::numeric
              END AS confirmed_wbs_quantity
         FROM project_contract_items ci
         LEFT JOIN project_tasks t ON t.id = ci.linked_task_id
         LEFT JOIN confirmed c ON c.task_id = ci.linked_task_id
         LEFT JOIN rule_totals rt ON rt.item_id = ci.id
        WHERE ci.project_id = $1
        ORDER BY ci.sort_order, ci.created_at`,
      [projectId]
    ),
    pool.query("SELECT * FROM project_contract_appendices WHERE project_id = $1 ORDER BY created_at DESC", [projectId]),
    pool.query("SELECT * FROM project_contract_weekly_reviews WHERE project_id = $1 ORDER BY week_start DESC, created_at DESC", [projectId]),
    pool.query(
      `SELECT ri.*
         FROM project_contract_weekly_review_items ri
         JOIN project_contract_weekly_reviews r ON r.id = ri.review_id
        WHERE r.project_id = $1
        ORDER BY ri.created_at`,
      [projectId]
    ),
  ]);
  const itemsByContract = new Map();
  itemsResult.rows.forEach((row) => {
    const list = itemsByContract.get(row.contract_id) || [];
    list.push(toApiContractItem(row));
    itemsByContract.set(row.contract_id, list);
  });
  const reviewItemsByReview = new Map();
  reviewItemsResult.rows.forEach((row) => {
    const list = reviewItemsByReview.get(row.review_id) || [];
    list.push(toApiContractReviewItem(row));
    reviewItemsByReview.set(row.review_id, list);
  });
  const reviewsByContract = new Map();
  reviewsResult.rows.forEach((row) => {
    const list = reviewsByContract.get(row.contract_id) || [];
    list.push(toApiContractReview(row, reviewItemsByReview.get(row.id) || []));
    reviewsByContract.set(row.contract_id, list);
  });
  const appendicesByContract = new Map();
  appendicesResult.rows.forEach((row) => {
    const list = appendicesByContract.get(row.contract_id) || [];
    list.push(toApiContractAppendix(row));
    appendicesByContract.set(row.contract_id, list);
  });
  const contracts = contractsResult.rows.map((row) => toApiContract(row, itemsByContract.get(row.id) || [], reviewsByContract.get(row.id) || [], appendicesByContract.get(row.id) || []));
  const totals = contracts.reduce((acc, contract) => {
    contract.items.forEach((item) => {
      acc.quantity += Number(item.contractQuantity || 0);
      acc.confirmed += Math.min(Number(item.confirmedWbsQuantity || 0), Number(item.contractQuantity || 0) || Number(item.confirmedWbsQuantity || 0));
      acc.value += Number(item.contractValue || 0);
    });
    return acc;
  }, { quantity: 0, confirmed: 0, value: 0 });
  const latestReview = contracts.flatMap((contract) => contract.reviews || []).sort((a, b) => String(b.weekStart).localeCompare(String(a.weekStart)))[0] || null;
  return {
    contracts,
    summary: {
      totalContracts: contracts.length,
      totalItems: contracts.reduce((sum, contract) => sum + contract.items.length, 0),
      contractQuantity: totals.quantity,
      confirmedWbsQuantity: totals.confirmed,
      contractValue: totals.value,
      wbsSuggestedPercent: totals.quantity ? Math.min(100, Math.round((totals.confirmed / totals.quantity) * 10000) / 100) : 0,
      latestReview,
    },
  };
}

async function upsertProjectContract(projectId, payload = {}, actor = null) {
  const id = isUuid(payload.id) ? payload.id : randomUUID();
  const result = await pool.query(
    `INSERT INTO project_contracts (
       id, project_id, contract_no, contract_name, customer_name, signed_date, effective_date, end_date,
       contract_value, currency, status, file_url, note, created_by, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,NOW())
     ON CONFLICT (id) DO UPDATE SET
       contract_no = EXCLUDED.contract_no, contract_name = EXCLUDED.contract_name, customer_name = EXCLUDED.customer_name,
       signed_date = EXCLUDED.signed_date, effective_date = EXCLUDED.effective_date, end_date = EXCLUDED.end_date,
       contract_value = EXCLUDED.contract_value, currency = EXCLUDED.currency, status = EXCLUDED.status,
       file_url = EXCLUDED.file_url, note = EXCLUDED.note, updated_at = NOW()
     RETURNING *`,
    [
      id, projectId, payload.contractNo || payload.contract_no || "", payload.contractName || payload.contract_name || "Hợp đồng dự án",
      payload.customerName || payload.customer_name || "", dateText(payload.signedDate || payload.signed_date) || null,
      dateText(payload.effectiveDate || payload.effective_date) || null, dateText(payload.endDate || payload.end_date) || null,
      Number(payload.contractValue ?? payload.contract_value ?? 0), payload.currency || "VND", payload.status || "active",
      payload.fileUrl || payload.file_url || "", payload.note || "", actor?.id || actor?.username || "",
    ]
  );
  if (Array.isArray(payload.items)) {
    for (const [index, item] of payload.items.entries()) {
      const itemId = isUuid(item.id) ? item.id : randomUUID();
      const rules = Array.isArray(item.linkedWbsRules || item.linked_wbs_rules) ? (item.linkedWbsRules || item.linked_wbs_rules) : [];
      await pool.query(
        `INSERT INTO project_contract_items (
           id, contract_id, project_id, item_code, item_name, unit, contract_quantity, unit_price,
           contract_value, linked_task_id, linked_wbs_rules, sort_order, note, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,NOW())
         ON CONFLICT (id) DO UPDATE SET
           item_code = EXCLUDED.item_code, item_name = EXCLUDED.item_name, unit = EXCLUDED.unit,
           contract_quantity = EXCLUDED.contract_quantity, unit_price = EXCLUDED.unit_price,
           contract_value = EXCLUDED.contract_value, linked_task_id = EXCLUDED.linked_task_id,
           linked_wbs_rules = EXCLUDED.linked_wbs_rules,
           sort_order = EXCLUDED.sort_order, note = EXCLUDED.note, updated_at = NOW()`,
        [itemId, id, projectId, item.itemCode || item.item_code || "", item.itemName || item.item_name || "Hạng mục HĐ", item.unit || "", Number(item.contractQuantity ?? item.contract_quantity ?? 0), Number(item.unitPrice ?? item.unit_price ?? 0), Number(item.contractValue ?? item.contract_value ?? 0), isUuid(item.linkedTaskId || item.linked_task_id) ? (item.linkedTaskId || item.linked_task_id) : null, JSON.stringify(rules), Number(item.sortOrder ?? item.sort_order ?? index + 1), item.note || ""]
      );
    }
  }
  return (await listProjectContracts(projectId)).contracts.find((contract) => contract.id === result.rows[0].id) || toApiContract(result.rows[0]);
}

async function upsertProjectContractAppendix(projectId, payload = {}, actor = null) {
  const contractId = payload.contractId || payload.contract_id;
  if (!isUuid(contractId)) throw Object.assign(new Error("Thiếu hợp đồng để thêm phụ lục."), { statusCode: 400 });
  const id = isUuid(payload.id) ? payload.id : randomUUID();
  const result = await pool.query(
    `INSERT INTO project_contract_appendices (
       id, contract_id, project_id, appendix_no, appendix_name, signed_date, effective_date,
       value_delta, quantity_delta, status, note, created_by, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
     ON CONFLICT (id) DO UPDATE SET
       appendix_no = EXCLUDED.appendix_no,
       appendix_name = EXCLUDED.appendix_name,
       signed_date = EXCLUDED.signed_date,
       effective_date = EXCLUDED.effective_date,
       value_delta = EXCLUDED.value_delta,
       quantity_delta = EXCLUDED.quantity_delta,
       status = EXCLUDED.status,
       note = EXCLUDED.note,
       updated_at = NOW()
     RETURNING *`,
    [
      id, contractId, projectId, payload.appendixNo || payload.appendix_no || "",
      payload.appendixName || payload.appendix_name || "Phụ lục hợp đồng",
      dateText(payload.signedDate || payload.signed_date) || null,
      dateText(payload.effectiveDate || payload.effective_date) || null,
      Number(payload.valueDelta ?? payload.value_delta ?? 0),
      Number(payload.quantityDelta ?? payload.quantity_delta ?? 0),
      payload.status || "active",
      payload.note || "",
      actor?.id || actor?.username || "",
    ]
  );
  return toApiContractAppendix(result.rows[0]);
}

async function upsertProjectContractReview(projectId, payload = {}, actor = null) {
  const contractId = payload.contractId || payload.contract_id;
  if (!isUuid(contractId)) throw Object.assign(new Error("Thiếu hợp đồng để rà soát."), { statusCode: 400 });
  const weekStart = dateText(payload.weekStart || payload.week_start) || todayInVietnam();
  const weekEnd = dateText(payload.weekEnd || payload.week_end) || weekStart;
  const reviewId = isUuid(payload.id) ? payload.id : randomUUID();
  const result = await pool.query(
    `INSERT INTO project_contract_weekly_reviews (
       id, project_id, contract_id, week_start, week_end, review_status, reviewed_by, reviewed_at,
       submitted_at, summary_note, risk_note, next_action, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),CASE WHEN $6 = 'submitted' THEN NOW() ELSE NULL END,$8,$9,$10,NOW())
     ON CONFLICT (project_id, contract_id, week_start) DO UPDATE SET
       week_end = EXCLUDED.week_end, review_status = EXCLUDED.review_status, reviewed_by = EXCLUDED.reviewed_by,
       reviewed_at = NOW(), submitted_at = COALESCE(EXCLUDED.submitted_at, project_contract_weekly_reviews.submitted_at),
       summary_note = EXCLUDED.summary_note, risk_note = EXCLUDED.risk_note, next_action = EXCLUDED.next_action, updated_at = NOW()
     RETURNING *`,
    [reviewId, projectId, contractId, weekStart, weekEnd, payload.reviewStatus || payload.review_status || "draft", actor?.full_name || actor?.username || "", payload.summaryNote || payload.summary_note || "", payload.riskNote || payload.risk_note || "", payload.nextAction || payload.next_action || ""]
  );
  await pool.query("DELETE FROM project_contract_weekly_review_items WHERE review_id = $1", [result.rows[0].id]);
  const rows = Array.isArray(payload.items) ? payload.items : [];
  for (const item of rows) {
    const planned = Number(item.plannedQuantity ?? item.planned_quantity ?? 0);
    const confirmed = Number(item.confirmedWbsQuantity ?? item.confirmed_wbs_quantity ?? 0);
    const pmQuantity = Number(item.pmCompletedQuantity ?? item.pm_completed_quantity ?? 0);
    const pmPercent = Number(item.pmCompletedPercent ?? item.pm_completed_percent ?? (planned ? (pmQuantity / planned) * 100 : 0));
    await pool.query(
      `INSERT INTO project_contract_weekly_review_items (
         id, review_id, contract_item_id, linked_task_id, planned_quantity, confirmed_wbs_quantity,
         pm_completed_quantity, pm_completed_percent, variance_quantity, variance_percent, note
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [randomUUID(), result.rows[0].id, item.contractItemId || item.contract_item_id, isUuid(item.linkedTaskId || item.linked_task_id) ? (item.linkedTaskId || item.linked_task_id) : null, planned, confirmed, pmQuantity, Math.max(0, Math.min(100, pmPercent)), pmQuantity - confirmed, planned ? ((pmQuantity - confirmed) / planned) * 100 : 0, item.note || ""]
    );
  }
  const state = await listProjectContracts(projectId);
  return state.contracts.flatMap((contract) => contract.reviews || []).find((review) => review.id === result.rows[0].id) || toApiContractReview(result.rows[0]);
}

async function listProjectDeliverables(projectId) {
  const result = await pool.query("SELECT * FROM project_deliverables WHERE project_id = $1 ORDER BY deadline NULLS LAST, created_at DESC", [projectId]);
  return result.rows.map(toApiDeliverable);
}

async function upsertProjectDeliverable(projectId, payload = {}, actor = null) {
  if (!String(payload.name || "").trim()) {
    const error = new Error("Thiếu tên deliverable.");
    error.statusCode = 400;
    throw error;
  }
  const id = payload.id || randomUUID();
  // Sửa một hạng mục đã có mà không gõ lại mã thì trước đây sinh mã mới theo
  // timestamp, nên ON CONFLICT (project_id, code) không khớp và INSERT đụng khoá
  // chính → 500 "duplicate key". Giữ nguyên mã cũ khi đang sửa; chỉ sinh mã mới
  // cho bản ghi thật sự mới.
  let code = payload.code || "";
  if (!code && payload.id) {
    const existing = await pool.query(
      "SELECT code FROM project_deliverables WHERE id = $1 AND project_id = $2",
      [payload.id, projectId],
    );
    code = existing.rows[0]?.code || "";
  }
  if (!code) code = `DLV-${Date.now()}`;
  const status = DELIVERABLE_STATUSES.includes(payload.status) ? payload.status : "preparing";
  const result = await pool.query(
    `INSERT INTO project_deliverables (
       id, project_id, code, name, source_task_ids, required_volume, unit, version, deadline,
       acceptance_criteria, file_url, status, note, created_by, updated_at
     )
     VALUES ($1,$2,$3,$4,$5::uuid[],$6,$7,$8,$9,$10,$11,$12,$13,$14,NOW())
     ON CONFLICT (project_id, code) DO UPDATE
       SET name = EXCLUDED.name,
           source_task_ids = EXCLUDED.source_task_ids,
           required_volume = EXCLUDED.required_volume,
           unit = EXCLUDED.unit,
           version = EXCLUDED.version,
           deadline = EXCLUDED.deadline,
           acceptance_criteria = EXCLUDED.acceptance_criteria,
           file_url = EXCLUDED.file_url,
           status = EXCLUDED.status,
           note = EXCLUDED.note,
           updated_at = NOW()
     RETURNING *`,
    [
      id,
      projectId,
      code,
      payload.name.trim(),
      payload.sourceTaskIds || payload.source_task_ids || [],
      Number(payload.requiredVolume ?? payload.required_volume ?? 0),
      payload.unit || "",
      payload.version || "v1",
      payload.deadline || null,
      payload.acceptanceCriteria || payload.acceptance_criteria || "",
      payload.fileUrl || payload.file_url || "",
      status,
      payload.note || "",
      actor?.id || actor?.username || "",
    ],
  );
  return toApiDeliverable(result.rows[0]);
}

function toApiAcceptanceItem(row = {}) {
  return {
    id: row.id,
    projectId: row.project_id,
    acceptanceId: row.acceptance_id,
    deliverableId: row.deliverable_id || "",
    taskId: row.task_id || "",
    submittedVolume: Number(row.submitted_volume || 0),
    acceptedVolume: Number(row.accepted_volume || 0),
    rejectedVolume: Number(row.rejected_volume || 0),
    unit: row.unit || "",
    feedback: row.feedback || "",
    evidenceUrl: row.evidence_url || "",
    reworkTaskId: row.rework_task_id || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toApiAcceptance(row = {}, items = []) {
  return {
    id: row.id,
    projectId: row.project_id,
    code: row.code || "",
    name: row.name,
    sentDate: dateText(row.sent_date),
    resultDate: dateText(row.result_date),
    status: row.status || "draft",
    feedback: row.feedback || "",
    evidenceUrl: row.evidence_url || "",
    createdBy: row.created_by || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    items,
  };
}

async function listProjectAcceptances(projectId) {
  const rounds = await pool.query("SELECT * FROM project_acceptance_rounds WHERE project_id = $1 ORDER BY sent_date DESC NULLS LAST, created_at DESC", [projectId]);
  const items = await pool.query("SELECT * FROM project_acceptance_items WHERE project_id = $1 ORDER BY created_at", [projectId]);
  const byRound = new Map();
  items.rows.forEach((row) => {
    const list = byRound.get(row.acceptance_id) || [];
    list.push(toApiAcceptanceItem(row));
    byRound.set(row.acceptance_id, list);
  });
  return rounds.rows.map((row) => toApiAcceptance(row, byRound.get(row.id) || []));
}

async function upsertProjectAcceptance(projectId, payload = {}, actor = null) {
  if (!String(payload.name || "").trim()) {
    const error = new Error("Thiếu tên đợt nghiệm thu.");
    error.statusCode = 400;
    throw error;
  }
  const id = payload.id || randomUUID();
  // Cùng lỗi như upsertProjectDeliverable: sửa đợt nghiệm thu mà không gõ lại mã
  // thì sinh mã mới, ON CONFLICT không khớp và đụng khoá chính.
  let code = payload.code || "";
  if (!code && payload.id) {
    const existing = await pool.query(
      "SELECT code FROM project_acceptance_rounds WHERE id = $1 AND project_id = $2",
      [payload.id, projectId],
    );
    code = existing.rows[0]?.code || "";
  }
  if (!code) code = `ACC-${Date.now()}`;
  const status = ACCEPTANCE_STATUSES.includes(payload.status) ? payload.status : "draft";
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const round = await client.query(
      `INSERT INTO project_acceptance_rounds (
         id, project_id, code, name, sent_date, result_date, status, feedback, evidence_url, created_by, updated_at
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())
       ON CONFLICT (project_id, code) DO UPDATE
         SET name = EXCLUDED.name,
             sent_date = EXCLUDED.sent_date,
             result_date = EXCLUDED.result_date,
             status = EXCLUDED.status,
             feedback = EXCLUDED.feedback,
             evidence_url = EXCLUDED.evidence_url,
             updated_at = NOW()
       RETURNING *`,
      [
        id,
        projectId,
        code,
        payload.name.trim(),
        payload.sentDate || payload.sent_date || null,
        payload.resultDate || payload.result_date || null,
        status,
        payload.feedback || "",
        payload.evidenceUrl || payload.evidence_url || "",
        actor?.id || actor?.username || "",
      ],
    );
    const roundId = round.rows[0].id;
    if (Array.isArray(payload.items)) {
      await client.query("DELETE FROM project_acceptance_items WHERE project_id = $1 AND acceptance_id = $2", [projectId, roundId]);
      for (const item of payload.items) {
        await client.query(
          `INSERT INTO project_acceptance_items (
             id, project_id, acceptance_id, deliverable_id, task_id, submitted_volume,
             accepted_volume, rejected_volume, unit, feedback, evidence_url, rework_task_id
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            item.id || randomUUID(),
            projectId,
            roundId,
            item.deliverableId || item.deliverable_id || null,
            item.taskId || item.task_id || null,
            Number(item.submittedVolume ?? item.submitted_volume ?? 0),
            Number(item.acceptedVolume ?? item.accepted_volume ?? 0),
            Number(item.rejectedVolume ?? item.rejected_volume ?? 0),
            item.unit || "",
            item.feedback || "",
            item.evidenceUrl || item.evidence_url || "",
            item.reworkTaskId || item.rework_task_id || null,
          ],
        );
      }
    }
    await client.query("COMMIT");
    await refreshAcceptedTaskStatuses(projectId);
    return (await listProjectAcceptances(projectId)).find((item) => item.id === roundId);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function refreshAcceptedTaskStatuses(projectId) {
  const tasks = await listProjectTasks(projectId);
  for (const task of tasks) {
    if (task.taskKind === "rework") continue;
    if (task.baselineVolume > 0 && task.acceptedVolume >= task.baselineVolume) {
      await pool.query("UPDATE project_tasks SET status = 'accepted', updated_at = NOW() WHERE project_id = $1 AND id = $2", [projectId, task.id]);
    }
  }
}

async function createAcceptanceRework(projectId, acceptanceId, payload = {}, actor = null) {
  const itemId = payload.itemId || payload.acceptanceItemId || "";
  const result = await pool.query("SELECT * FROM project_acceptance_items WHERE project_id = $1 AND acceptance_id = $2 AND id = $3", [projectId, acceptanceId, itemId]);
  const item = result.rows[0];
  if (!item) return null;
  const rejectedVolume = Number(item.rejected_volume || 0);
  if (rejectedVolume <= 0) {
    const error = new Error("Dòng nghiệm thu không có khối lượng không đạt để tạo việc làm lại.");
    error.statusCode = 400;
    throw error;
  }
  const sourceTask = item.task_id ? await pool.query("SELECT * FROM project_tasks WHERE project_id = $1 AND id = $2", [projectId, item.task_id]) : { rows: [] };
  const parent = sourceTask.rows[0];
  const task = await createProjectTask(projectId, {
    assignee: payload.assignee || parent?.assignee || "",
    workType: payload.workType || parent?.work_type || "Làm lại",
    workContent: payload.workContent || `Làm lại nghiệm thu ${rejectedVolume} ${item.unit || parent?.volume_unit || ""}`.trim(),
    productivityHours: parent?.productivity_hours || 0,
    workVolume: rejectedVolume,
    baselineVolume: rejectedVolume,
    volumeUnit: item.unit || parent?.volume_unit || "",
    weight: 0,
    milestoneCode: parent?.milestone_code || null,
    pipelineStageCode: parent?.pipeline_stage_code || "",
    taskKind: "rework",
    parentTaskId: item.task_id || null,
    startDate: payload.startDate || todayInVietnam(),
    endDate: payload.endDate || parent?.end_date || todayInVietnam(),
    status: "planned",
    note: payload.note || `Tạo từ đợt nghiệm thu ${acceptanceId}`,
  });
  await pool.query("UPDATE project_acceptance_items SET rework_task_id = $4, updated_at = NOW() WHERE project_id = $1 AND acceptance_id = $2 AND id = $3", [projectId, acceptanceId, itemId, task.id]);
  void actor;
  return task;
}

async function previewAcceptanceImport(projectId, payload = {}) {
  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  const [tasks, deliverables] = await Promise.all([
    listProjectTasks(projectId),
    listProjectDeliverables(projectId),
  ]);
  const taskByLookup = new Map();
  tasks.forEach((task) => {
    [task.id, task.workType, task.workContent, `${task.workType} - ${task.workContent}`]
      .filter(Boolean)
      .forEach((key) => taskByLookup.set(normalizeLookup(key), task));
  });
  const deliverableByLookup = new Map();
  deliverables.forEach((item) => {
    [item.id, item.code, item.name].filter(Boolean).forEach((key) => deliverableByLookup.set(normalizeLookup(key), item));
  });
  return rows.map((raw, index) => {
    const taskLookup = normalizeLookup(raw.taskId || raw.taskName || raw.workName || "");
    const deliverableLookup = normalizeLookup(raw.deliverableId || raw.deliverableCode || raw.deliverableName || "");
    const task = taskByLookup.get(taskLookup) || null;
    const deliverable = deliverableByLookup.get(deliverableLookup) || null;
    const submittedVolume = parseExcelNumber(raw.submittedVolume ?? raw["Khối lượng gửi"] ?? raw.sentVolume, 0);
    const acceptedVolume = parseExcelNumber(raw.acceptedVolume ?? raw["Khối lượng đạt"] ?? raw.accepted, 0);
    const rejectedVolume = parseExcelNumber(raw.rejectedVolume ?? raw["Khối lượng không đạt"] ?? raw.rejected, 0);
    const data = {
      taskId: task?.id || raw.taskId || "",
      deliverableId: deliverable?.id || raw.deliverableId || "",
      submittedVolume,
      acceptedVolume,
      rejectedVolume,
      unit: raw.unit || task?.volumeUnit || deliverable?.unit || "",
      feedback: raw.feedback || raw["Phản hồi"] || "",
      evidenceUrl: raw.evidenceUrl || raw["Minh chứng"] || "",
    };
    const errors = [];
    if (!task && !deliverable) errors.push("Thiếu hoặc sai WBS/deliverable");
    if (submittedVolume <= 0) errors.push("Khối lượng gửi phải lớn hơn 0");
    if (acceptedVolume < 0 || rejectedVolume < 0) errors.push("Khối lượng nghiệm thu không hợp lệ");
    if (acceptedVolume + rejectedVolume > submittedVolume + 0.0001) errors.push("Tổng đạt/không đạt vượt khối lượng gửi");
    return { rowNumber: index + 1, valid: errors.length === 0, errors, data };
  });
}

function addDaysText(dateTextValue, days) {
  const date = utcDate(dateTextValue || todayInVietnam());
  date.setUTCDate(date.getUTCDate() + Number(days || 0));
  return date.toISOString().slice(0, 10);
}

function enumerateDates(fromDate, toDate, maxDays = 420) {
  const from = utcDate(fromDate);
  const to = utcDate(toDate);
  if (!from || !to || from > to) return [];
  const dates = [];
  for (const cursor = new Date(from); cursor <= to && dates.length < maxDays; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    dates.push(cursor.toISOString().slice(0, 10));
  }
  return dates;
}

async function listTaskDependencies(projectId) {
  const result = await pool.query("SELECT * FROM project_task_dependencies WHERE project_id = $1 ORDER BY created_at", [projectId]);
  return result.rows.map((row) => ({
    id: row.id,
    projectId: row.project_id,
    predecessorTaskId: row.predecessor_task_id,
    successorTaskId: row.successor_task_id,
    dependencyType: row.dependency_type,
    lagDays: Number(row.lag_days || 0),
    quantityFactor: Number(row.quantity_factor || 1),
    note: row.note || "",
    createdAt: row.created_at,
  }));
}

const DEPENDENCY_TYPES = ["FS", "SS", "FF", "SF"];

async function createTaskDependency(projectId, payload = {}, actor = null) {
  const predecessorTaskId = String(payload.predecessorTaskId || "").trim();
  const successorTaskId = String(payload.successorTaskId || "").trim();
  if (!isUuid(predecessorTaskId) || !isUuid(successorTaskId)) {
    return { error: "Cần chọn cả công việc trước và công việc sau" };
  }
  if (predecessorTaskId === successorTaskId) {
    return { error: "Một công việc không thể phụ thuộc vào chính nó" };
  }
  const dependencyType = DEPENDENCY_TYPES.includes(String(payload.dependencyType || "").toUpperCase())
    ? String(payload.dependencyType).toUpperCase()
    : "FS";
  const lagDays = Math.trunc(Number(payload.lagDays || 0));
  if (!Number.isFinite(lagDays) || Math.abs(lagDays) > 365) {
    return { error: "Độ trễ phải nằm trong khoảng -365 đến 365 ngày" };
  }
  const quantityFactor = Number(payload.quantityFactor ?? payload.quantity_factor ?? 1);
  if (!Number.isFinite(quantityFactor) || quantityFactor <= 0) {
    return { error: "Hệ số quy đổi khối lượng giữa hai công việc phải lớn hơn 0" };
  }

  const taskCheck = await pool.query(
    "SELECT id FROM project_tasks WHERE project_id = $1 AND id = ANY($2::uuid[])",
    [projectId, [predecessorTaskId, successorTaskId]],
  );
  if (taskCheck.rowCount !== 2) return { error: "Công việc không thuộc dự án này" };

  const existing = await listTaskDependencies(projectId);
  if (existing.some((dep) => dep.predecessorTaskId === predecessorTaskId && dep.successorTaskId === successorTaskId)) {
    return { error: "Ràng buộc này đã tồn tại" };
  }
  if (wouldCreateDependencyCycle(existing, predecessorTaskId, successorTaskId)) {
    return { error: "Ràng buộc này tạo thành vòng lặp giữa các công việc" };
  }

  const inserted = await pool.query(
    // Cột id không có DEFAULT nên phải tự sinh, giống các bảng khác trong lược đồ này.
    `INSERT INTO project_task_dependencies (
       id, project_id, predecessor_task_id, successor_task_id, dependency_type, lag_days, quantity_factor, note
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [
      randomUUID(),
      projectId,
      predecessorTaskId,
      successorTaskId,
      dependencyType,
      lagDays,
      quantityFactor,
      String(payload.note || "").trim(),
    ],
  );
  const row = inserted.rows[0];
  await logAudit({
    actor,
    action: "project.task-dependency.create",
    entityType: "project_task_dependency",
    entityId: row.id,
    projectId,
    details: { after: row },
  });
  return { dependency: (await listTaskDependencies(projectId)).find((dep) => dep.id === row.id) || null };
}

async function deleteTaskDependency(projectId, dependencyId, actor = null) {
  const existing = await pool.query(
    "SELECT * FROM project_task_dependencies WHERE project_id = $1 AND id = $2",
    [projectId, dependencyId],
  );
  if (!existing.rowCount) return { error: "Không tìm thấy ràng buộc" };
  await pool.query("DELETE FROM project_task_dependencies WHERE id = $1", [dependencyId]);
  await logAudit({
    actor,
    action: "project.task-dependency.delete",
    entityType: "project_task_dependency",
    entityId: dependencyId,
    projectId,
    details: { before: existing.rows[0] },
  });
  return { ok: true };
}

function wouldCreateDependencyCycle(existing, predecessorTaskId, successorTaskId) {
  const forward = new Map();
  existing.forEach((dep) => {
    if (!forward.has(dep.predecessorTaskId)) forward.set(dep.predecessorTaskId, []);
    forward.get(dep.predecessorTaskId).push(dep.successorTaskId);
  });
  const stack = [successorTaskId];
  const seen = new Set();
  while (stack.length) {
    const current = stack.pop();
    if (current === predecessorTaskId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    (forward.get(current) || []).forEach((next) => stack.push(next));
  }
  return false;
}

async function getProductionDailyTotals(projectId) {
  const result = await pool.query(
    `WITH attendance_daily AS (
       SELECT work_date, work_task_id AS task_id, SUM(quantity)::numeric AS quantity
         FROM attendance_entries
        WHERE project_id = $1 AND is_valid = TRUE AND work_task_id IS NOT NULL AND quantity > 0
          AND COALESCE(source, 'attendance') <> 'progress_update'
        GROUP BY work_date, work_task_id
     ), production_daily AS (
       SELECT work_date, task_id, SUM(quantity)::numeric AS quantity,
              BOOL_OR(source = 'daily_progress' OR source_key LIKE 'daily-progress:%') AS has_daily_saved
         FROM task_production_entries
        WHERE project_id = $1 AND status = 'confirmed'
        GROUP BY work_date, task_id
     )
     SELECT COALESCE(a.work_date, p.work_date) AS work_date,
            COALESCE(a.task_id, p.task_id) AS task_id,
            CASE
              WHEN COALESCE(p.has_daily_saved, FALSE) THEN COALESCE(p.quantity, 0)
              WHEN COALESCE(a.quantity, 0) > 0 THEN a.quantity
              ELSE COALESCE(p.quantity, 0)
            END::numeric AS quantity
       FROM attendance_daily a
       FULL JOIN production_daily p ON p.task_id = a.task_id AND p.work_date = a.work_date
      ORDER BY work_date`,
    [projectId],
  );
  return result.rows.map((row) => ({
    workDate: dateText(row.work_date),
    taskId: row.task_id,
    quantity: Number(row.quantity || 0),
  }));
}

function computeTaskPlannedProgressAt(task, targetDate, holidaySet = new Set()) {
  const start = dateText(task.startDate);
  const end = dateText(task.endDate);
  if (!start || !end || targetDate < start) return 0;
  if (targetDate >= end) return 100;
  const total = countBillableDays(start, end, holidaySet) || 1;
  const elapsed = countBillableDays(start, targetDate, holidaySet);
  return clampProgress((elapsed / total) * 100, 0);
}

function computeWeightedProgress(tasks = [], progressResolver = () => 0) {
  const normalTasks = tasks.filter((task) => task.taskKind !== "rework" && task.status !== "cancelled");
  const totalWeight = normalTasks.reduce((sum, task) => sum + Number(task.weight || 0), 0);
  if (totalWeight > 0) {
    return clampProgress(normalTasks.reduce((sum, task) => sum + (Number(task.weight || 0) * progressResolver(task)), 0) / totalWeight, 0);
  }
  if (!normalTasks.length) return 0;
  return clampProgress(normalTasks.reduce((sum, task) => sum + progressResolver(task), 0) / normalTasks.length, 0);
}

function buildSCurve(tasks = [], productionRows = [], project = {}, holidaySet = new Set()) {
  return buildDetailedSCurve({ tasks, production: productionRows, project, holidays: [...holidaySet], asOf: todayInVietnam() }).series;
}

function forecastCompletionDate(tasks = [], productionRows = [], holidaySet = new Set()) {
  const normalTasks = tasks.filter((task) => task.taskKind !== "rework" && task.status !== "cancelled");
  const baselineTotal = normalTasks.reduce((sum, task) => sum + Number(task.baselineVolume || task.workVolume || 0), 0);
  const producedTotal = normalTasks.reduce((sum, task) => sum + Number(task.confirmedProducedQuantity || 0), 0);
  const remaining = Math.max(baselineTotal - producedTotal, 0);
  const today = todayInVietnam();
  if (!normalTasks.length || baselineTotal <= 0) {
    return { forecastDate: "", avgDaily: 0, status: "insufficient_wbs", remaining };
  }
  const recentDates = [];
  for (let cursor = today; recentDates.length < 7;) {
    const date = utcDate(cursor);
    if (date.getUTCDay() !== 0 && !holidaySet.has(cursor)) recentDates.push(cursor);
    date.setUTCDate(date.getUTCDate() - 1);
    cursor = date.toISOString().slice(0, 10);
  }
  const recentQuantity = productionRows
    .filter((row) => recentDates.includes(row.workDate))
    .reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const avgDaily = recentQuantity / Math.max(recentDates.length, 1);
  if (remaining <= 0) return { forecastDate: today, avgDaily: Number(avgDaily.toFixed(2)), status: "completed", remaining };
  if (!Number.isFinite(avgDaily) || avgDaily <= 0) return { forecastDate: "", avgDaily: 0, status: "insufficient_data", remaining };
  let cursor = utcDate(today);
  let left = remaining;
  let guard = 0;
  while (left > 0 && guard < 730) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const key = cursor.toISOString().slice(0, 10);
    if (cursor.getUTCDay() !== 0 && !holidaySet.has(key)) left -= avgDaily;
    guard += 1;
  }
  return { forecastDate: cursor.toISOString().slice(0, 10), avgDaily: Number(avgDaily.toFixed(2)), status: "ok", remaining };
}

async function getProjectTimeline(projectId, scale = "week") {
  const [project, tasks, milestones, dependencies, productionRows, holidaySet] = await Promise.all([
    getProjectRow(projectId),
    listProjectTasks(projectId),
    listProjectMilestones(projectId),
    listTaskDependencies(projectId),
    getProductionDailyTotals(projectId),
    getNonWorkingDaySet(),
  ]);
  if (!project) return null;
  const forecast = forecastCompletionDate(tasks, productionRows, holidaySet);
  return {
    projectId,
    scale: ["day", "week", "month"].includes(scale) ? scale : "week",
    today: todayInVietnam(),
    range: {
      fromDate: dateText(project.start_date),
      toDate: dateText(project.end_date),
    },
    tasks: tasks.map((task) => ({
      id: task.id,
      name: task.taskKind === "external"
        ? (task.workContent || task.workType)
        : (task.workType || task.workContent),
      workType: task.workType,
      assignee: task.assignee,
      milestoneCode: task.milestoneCode,
      pipelineStageCode: task.pipelineStageCode,
      taskKind: task.taskKind,
      startDate: task.startDate,
      endDate: task.endDate,
      progress: task.progress,
      status: task.status,
      forecastDate: forecast.forecastDate && task.status !== "completed" && task.status !== "accepted" ? forecast.forecastDate : "",
      baselineVolume: task.baselineVolume,
      confirmedProducedQuantity: task.confirmedProducedQuantity,
      weight: task.weight,
    })),
    milestones: milestones.map((milestone) => ({
      id: milestone.id,
      code: milestone.code,
      name: milestone.name,
      milestoneType: milestone.milestoneType,
      checkpointType: milestone.checkpointType,
      // Gantt cần cờ này để vẽ mốc nghiệm thu khác mốc giai đoạn.
      acceptanceRequired: milestone.acceptanceRequired,
      plannedDate: milestone.plannedDate,
      forecastDate: milestone.forecastDate,
      actualDate: milestone.actualDate,
      targetProgress: milestone.targetProgress,
      progress: milestone.progress,
      weight: milestone.weight,
      status: milestone.status,
    })),
    dependencies,
  };
}

async function loadOptionalProjectSource(name, loader, fallback) {
  try {
    return { name, status: "ok", value: await loader(), error: "" };
  } catch (error) {
    console.error(`[project-source:${name}] ${error.stack || error.message}`);
    return { name, status: "error", value: fallback, error: error.message || String(error) };
  }
}

async function getProjectDeliveryMetrics(projectId, filters = {}) {
  return getDeliveryMetrics(pool, projectId, filters);
}

async function getProjectControlRoom(projectId) {
  const [
    project,
    tasks,
    milestones,
    productionRows,
    registerSource,
    changesSource,
    acceptancesSource,
    healthSource,
    holidaySet,
    dependencies,
    deliveryMetricsSource,
    planWbsCheckSource,
  ] = await Promise.all([
    getProjectRow(projectId),
    listProjectTasks(projectId),
    listProjectMilestones(projectId),
    getProductionDailyTotals(projectId),
    loadOptionalProjectSource("register", () => listProjectRegister(projectId), []),
    loadOptionalProjectSource("changes", () => listProjectChanges(projectId), []),
    loadOptionalProjectSource("acceptances", () => listProjectAcceptances(projectId), []),
    loadOptionalProjectSource("health", () => getProjectHealth(projectId), null),
    getNonWorkingDaySet(),
    listTaskDependencies(projectId),
    loadOptionalProjectSource("deliveryMetrics", () => getProjectDeliveryMetrics(projectId), null),
    loadOptionalProjectSource("planWbsCheck", () => getPlanWbsReconciliation(projectId), null),
  ]);
  if (!project) return null;
  const registerItems = registerSource.value;
  const changes = changesSource.value;
  const acceptances = acceptancesSource.value;
  const health = healthSource.value;
  const deliveryMetrics = deliveryMetricsSource.value;
  const planWbsCheck = planWbsCheckSource.value;
  const sourceStatus = Object.fromEntries([
    registerSource,
    changesSource,
    acceptancesSource,
    healthSource,
    deliveryMetricsSource,
    planWbsCheckSource,
  ].map((source) => [source.name, {
    status: source.status,
    error: source.error,
  }]));
  const today = todayInVietnam();
  const sCurve = buildSCurve(tasks, productionRows, project, holidaySet);
  const todayPoint = sCurve.find((point) => point.date === today) || sCurve.filter((point) => point.date <= today).pop() || { plannedProgress: 0, actualProgress: 0 };
  const forecast = forecastCompletionDate(tasks, productionRows, holidaySet);
  // Tiến độ có nhân trọng số mốc: khi WBS chỉ phủ một giai đoạn (mô hình hợp lệ
  // với dự án scan thuần), `actualProgress` là % của riêng giai đoạn đó.
  const milestoneProgress = computeMilestoneWeightedProgress(milestones);
  // Dự báo tách theo công đoạn nối tiếp thay vì gộp chung khối lượng.
  const stageForecast = forecastByStage(tasks, productionRows, dependencies, { today, holidaySet });
  const normalTasks = tasks.filter((task) => task.taskKind !== "rework");
  const baselineVolume = normalTasks.reduce((sum, task) => sum + Number(task.baselineVolume || task.workVolume || 0), 0);
  const producedTotal = normalTasks.reduce((sum, task) => sum + Number(task.confirmedProducedQuantity || 0), 0);
  const acceptedVolume = normalTasks.reduce((sum, task) => sum + Number(task.acceptedVolume || 0), 0);
  const rejectedVolume = normalTasks.reduce((sum, task) => sum + Number(task.rejectedVolume || 0), 0);
  const weekStart = addDaysText(today, -6);
  const producedToday = productionRows.filter((row) => row.workDate === today).reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const producedThisWeek = productionRows.filter((row) => row.workDate >= weekStart && row.workDate <= today).reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const remainingWorkDays = countBillableDays(today, dateText(project.end_date), holidaySet);
  const remainingVolume = Math.max(baselineVolume - producedTotal, 0);
  const requiredDailyProductivity = remainingWorkDays > 0 ? Number((remainingVolume / remainingWorkDays).toFixed(2)) : null;
  const nextMilestone = milestones
    .filter((milestone) => milestone.plannedDate && !["completed", "done"].includes(milestone.status))
    .sort((a, b) => String(a.plannedDate).localeCompare(String(b.plannedDate)))[0] || null;
  return {
    projectId,
    generatedAt: new Date().toISOString(),
    baselineVolume,
    producedTotal,
    producedToday,
    producedThisWeek,
    acceptedVolume,
    pendingAcceptanceVolume: Math.max(producedTotal - acceptedVolume, 0),
    rejectedVolume,
    baselineProgress: todayPoint.plannedProgress,
    actualProgress: todayPoint.actualProgress,
    // Tiến độ toàn dự án (đã nhân trọng số mốc). `actualProgress` ở trên chỉ là
    // tiến độ khối lượng của phần WBS đang phủ.
    projectProgress: milestoneProgress ? milestoneProgress.progress : todayPoint.actualProgress,
    milestoneProgress,
    wbsCoversAllMilestones: milestoneProgress
      ? milestoneProgress.coveredByTasks >= milestoneProgress.milestoneCount
      : true,
    scheduleVariance: todayPoint.actualProgress === null || todayPoint.plannedProgress === null ? null : Number((todayPoint.actualProgress - todayPoint.plannedProgress).toFixed(2)),
    scheduleVarianceDays: forecast.forecastDate ? Math.ceil((utcDate(dateText(project.end_date)) - utcDate(forecast.forecastDate)) / 86400000) : null,
    avgDailyProductivity: forecast.avgDaily,
    requiredDailyProductivity,
    forecastDate: forecast.forecastDate,
    forecastStatus: forecast.status,
    // Dự báo gộp (giữ lại để tương thích) và dự báo tách theo công đoạn.
    stageForecast,
    stageForecastDate: stageForecast.forecastDate,
    deliveryMetrics,
    planWbsCheck,
    sourceStatus,
    dependencies,
    sCurve,
    sCurveDetail: { tasks, production: productionRows, holidays: [...holidaySet],
      project: { startDate: dateText(project.start_date), endDate: dateText(project.end_date) },
      asOf: today,
      sourceNote: "Kế hoạch WBS hiện hành; thực tế dùng nguồn tổng hợp sản lượng theo ngày (ưu tiên sản lượng ngày đã lưu, kế tiếp chấm công hợp lệ, sau đó sản lượng xác nhận). Không phải lịch sử các phiên bản kế hoạch." },
    taskCounts: {
      total: tasks.length,
      notStarted: tasks.filter((task) => ["planned", "ready"].includes(task.status)).length,
      overdue: tasks.filter((task) => !TASK_DONE_STATUSES.includes(task.status) && task.endDate && task.endDate < today).length,
      paused: tasks.filter((task) => task.status === "paused").length,
      rework: tasks.filter((task) => task.taskKind === "rework").length,
    },
    openRiskCount: registerItems.filter((item) => ["risk", "issue"].includes(item.itemType) && !["closed", "done", "resolved"].includes(item.status)).length,
    pendingChangeCount: changes.filter((item) => item.status === "submitted").length,
    acceptanceCount: acceptances.length,
    pendingAcceptanceCount: acceptances.filter((item) => !["completed"].includes(item.status)).length,
    nextMilestone,
    alerts: health?.alerts || [],
    recommendations: health?.recommendations || [],
  };
}

function navigationIndicator(count = 0, severity = "none", label = "") {
  const safeCount = Math.max(0, Number(count || 0));
  return {
    count: safeCount,
    severity: safeCount > 0 && ["warning", "danger"].includes(severity) ? severity : "none",
    label,
  };
}

/**
 * Snapshot nhỏ dành riêng cho menu dự án.
 *
 * Không tái sử dụng toàn bộ Control Room vì menu chỉ cần năm bộ đếm hành động.
 * Mỗi truy vấn đều trả aggregate; riêng task dùng một điều kiện OR trên chính
 * hàng task nên một việc vừa quá hạn vừa paused/rework vẫn chỉ được tính 1 lần.
 */
async function getProjectNavigationSummary(projectId, { force = false } = {}) {
  const cacheKey = String(projectId || "");
  const cached = projectNavigationSummaryCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.cachedAt < PROJECT_NAVIGATION_SUMMARY_TTL_MS) {
    return cached.value;
  }

  const [projectResult, taskResult, riskResult, changeResult, acceptanceResult, attendanceResult, planWbsCheckSource] = await Promise.all([
    pool.query("SELECT id FROM projects WHERE id = $1", [projectId]),
    pool.query(
      `SELECT
          COUNT(*) FILTER (
            WHERE status NOT IN ('completed','accepted','done','cancelled')
              AND (
                status IN ('paused','blocked')
                OR end_date < CURRENT_DATE
                OR COALESCE(task_kind, 'normal') = 'rework'
              )
          )::int AS attention_count,
          COUNT(*) FILTER (
            WHERE status NOT IN ('completed','accepted','done','cancelled')
              AND (status = 'blocked' OR end_date < CURRENT_DATE)
          )::int AS danger_count
         FROM project_tasks
        WHERE project_id = $1`,
      [projectId],
    ),
    pool.query(
      `SELECT
          COUNT(*) FILTER (
            WHERE item_type IN ('risk','issue')
              AND status NOT IN ('closed','done','resolved')
          )::int AS open_count,
          COUNT(*) FILTER (
            WHERE item_type IN ('risk','issue')
              AND status NOT IN ('closed','done','resolved')
              AND due_date < CURRENT_DATE
          )::int AS overdue_count
         FROM project_register_items
        WHERE project_id = $1`,
      [projectId],
    ),
    pool.query(
      "SELECT COUNT(*) FILTER (WHERE status = 'submitted')::int AS pending_count FROM project_change_requests WHERE project_id = $1",
      [projectId],
    ),
    pool.query(
      `SELECT
          COUNT(DISTINCT acceptance_id) FILTER (WHERE accepted_volume < submitted_volume)::int AS pending_count,
          COALESCE(SUM(rejected_volume) FILTER (WHERE rework_task_id IS NULL), 0)::numeric AS rejected_without_rework
         FROM project_acceptance_items
        WHERE project_id = $1`,
      [projectId],
    ),
    pool.query(
      `WITH daily AS (
         SELECT work_date,
                COUNT(*)::int AS attendance_rows,
                COUNT(*) FILTER (WHERE pm_approval_status = 'pm_approved')::int AS approved_rows,
                COUNT(*) FILTER (WHERE pm_approval_status = 'rejected')::int AS rejected_rows,
                COUNT(*) FILTER (
                  WHERE api_check_status IN ('missing_api','missing-api','api-invalid','missing-excel','hour-diff')
                )::int AS issue_count,
                COUNT(*) FILTER (WHERE trim(COALESCE(approval_reason, '')) <> '')::int AS reason_count
           FROM attendance_entries
          WHERE project_id = $1
            AND COALESCE(source, 'attendance') <> 'progress_update'
          GROUP BY work_date
       )
       SELECT
         COUNT(*) FILTER (WHERE approved_rows < attendance_rows AND rejected_rows < attendance_rows)::int AS pending_days,
         COALESCE(SUM(GREATEST(issue_count - reason_count, 0))
           FILTER (WHERE approved_rows < attendance_rows), 0)::int AS unresolved_issues
       FROM daily`,
      [projectId],
    ),
    loadOptionalProjectSource("planWbsCheck", () => getPlanWbsReconciliation(projectId), null),
  ]);

  if (!projectResult.rowCount) return null;

  const tasks = taskResult.rows[0] || {};
  const risks = riskResult.rows[0] || {};
  const changes = changeResult.rows[0] || {};
  const acceptance = acceptanceResult.rows[0] || {};
  const attendance = attendanceResult.rows[0] || {};
  const planCheck = planWbsCheckSource.value;

  const taskCount = Number(tasks.attention_count || 0);
  const planCount = planCheck ? (planCheck.hasPlan ? (planCheck.fixes || []).length : 1) : 0;
  const riskCount = Number(risks.open_count || 0) + Number(changes.pending_count || 0);
  const acceptanceCount = Number(acceptance.pending_count || 0);
  const attendanceCount = Number(attendance.pending_days || 0) + Number(attendance.unresolved_issues || 0);

  const value = {
    projectId,
    generatedAt: new Date().toISOString(),
    items: {
      tasks: navigationIndicator(
        taskCount,
        Number(tasks.danger_count || 0) > 0 ? "danger" : "warning",
        `${taskCount} công việc quá hạn, bị chặn/tạm dừng hoặc còn làm lại`,
      ),
      timeline: navigationIndicator(
        planCount,
        !planCheck?.hasPlan ? "danger" : "warning",
        !planCheck?.hasPlan ? "Chưa có kế hoạch thi công đang áp dụng" : `${planCount} thông số kế hoạch cần khớp lại với WBS`,
      ),
      risk: navigationIndicator(
        riskCount,
        Number(risks.overdue_count || 0) > 0 ? "danger" : "warning",
        `${Number(risks.open_count || 0)} rủi ro/vấn đề đang mở, ${Number(changes.pending_count || 0)} thay đổi chờ xử lý`,
      ),
      acceptance: navigationIndicator(
        acceptanceCount,
        Number(acceptance.rejected_without_rework || 0) > 0 ? "danger" : "warning",
        `${acceptanceCount} hồ sơ nghiệm thu đang chờ`,
      ),
      attendance: navigationIndicator(
        attendanceCount,
        Number(attendance.unresolved_issues || 0) > 0 ? "danger" : "warning",
        `${Number(attendance.pending_days || 0)} ngày chờ duyệt, ${Number(attendance.unresolved_issues || 0)} vấn đề chưa giải quyết`,
      ),
    },
  };
  projectNavigationSummaryCache.set(cacheKey, { cachedAt: Date.now(), value });
  return value;
}

async function getProjectDailyReport(projectId, dateValue = todayInVietnam()) {
  const [control, production, registerItems, operationalWorkSummary] = await Promise.all([
    getProjectControlRoom(projectId),
    listProductionEntries(projectId, { fromDate: dateValue, toDate: dateValue }),
    listProjectRegister(projectId),
    operationalWork.projectWorkSummary(projectId, dateValue, dateValue),
  ]);
  return {
    projectId,
    reportDate: dateValue,
    generatedAt: new Date().toISOString(),
    summary: control,
    production,
    risksAndIssues: registerItems.filter((item) => ["risk", "issue"].includes(item.itemType) && !["closed", "done", "resolved"].includes(item.status)),
    slowTasks: (control?.taskCounts?.overdue || 0),
    operationalWork: operationalWorkSummary,
  };
}

async function getProjectWeeklyReport(projectId, fromDate = "", toDate = "") {
  const today = todayInVietnam();
  const rangeTo = toDate || today;
  const rangeFrom = fromDate || addDaysText(rangeTo, -6);
  const [control, production, registerItems, changes, acceptances, operationalWorkSummary] = await Promise.all([
    getProjectControlRoom(projectId),
    listProductionEntries(projectId, { fromDate: rangeFrom, toDate: rangeTo }),
    listProjectRegister(projectId),
    listProjectChanges(projectId),
    listProjectAcceptances(projectId),
    operationalWork.projectWorkSummary(projectId, rangeFrom, rangeTo),
  ]);
  return {
    projectId,
    fromDate: rangeFrom,
    toDate: rangeTo,
    generatedAt: new Date().toISOString(),
    summary: control,
    production,
    registerItems,
    changes,
    acceptances,
    operationalWork: operationalWorkSummary,
  };
}

function dateText(value) {
  if (!value) return "";
  if (value instanceof Date) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(value);
  }
  return String(value).slice(0, 10);
}

function todayInVietnam() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function utcDate(value) {
  const text = dateText(value);
  return text ? new Date(`${text}T00:00:00Z`) : null;
}

function countBillableDays(fromDate, toDate, holidaySet = new Set()) {
  const from = utcDate(fromDate);
  const to = utcDate(toDate);
  if (!from || !to || from > to) return 0;
  let count = 0;
  for (const cursor = new Date(from); cursor <= to; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const key = cursor.toISOString().slice(0, 10);
    if (cursor.getUTCDay() !== 0 && !holidaySet.has(key)) count += 1;
  }
  return count;
}

async function getNonWorkingDaySet() {
  const result = await pool.query("SELECT day FROM non_working_days");
  return new Set(result.rows.map((row) => dateText(row.day)));
}

function calculateExternalBilling(row, holidaySet = new Set(), rangeFrom = "", rangeTo = "") {
  const billingStartDate = dateText(row.billing_start_date) || dateText(row.start_date);
  let fromDate = billingStartDate;
  const projectStartDate = dateText(row.project_start_date);
  if (projectStartDate && (!fromDate || projectStartDate > fromDate)) fromDate = projectStartDate;
  if (rangeFrom && (!fromDate || rangeFrom > fromDate)) fromDate = rangeFrom;

  let toDate = rangeTo || todayInVietnam();
  const naturalEnds = [
    dateText(row.expected_return_date),
    dateText(row.actual_return_date),
    dateText(row.project_end_date),
  ].filter(Boolean);
  if (["RETURNED", "CANCELLED", "CONVERTED"].includes(row.status) && !row.actual_return_date) {
    naturalEnds.push(dateText(row.updated_at));
  }
  naturalEnds.forEach((date) => {
    if (date < toDate) toDate = date;
  });

  const billableDays = countBillableDays(fromDate, toDate, holidaySet);
  const dailyCost = Number(row.daily_cost || 0);
  const quantity = Number(row.quantity || 1);
  const brokenQuantity = Math.min(quantity, Number(row.broken_quantity || 0));
  const effectiveQuantity = Math.max(0, quantity - brokenQuantity);
  return {
    billingStartDate,
    billingEffectiveStartDate: fromDate,
    billingEndDate: toDate,
    billableDays,
    dailyCost,
    brokenQuantity,
    effectiveQuantity,
    accruedCost: dailyCost * effectiveQuantity * billableDays,
  };
}

function toApiAsset(row) {
  return {
    id: row.id,
    deviceQr: row.device_qr,
    assetCode: row.asset_code,
    name: row.name,
    deviceType: row.device_type || "",
    serial: row.serial || "",
    status: row.status,
    currentHolderType: row.current_holder_type,
    currentProjectId: row.current_project_id || "",
    currentProjectName: row.current_project_name || "",
    location: row.location || "",
    purchaseDate: dateText(row.purchase_date),
    warrantyUntil: dateText(row.warranty_until),
    vendorId: row.vendor_id || "",
    vendorName: row.vendor_name || "",
    isActive: Boolean(row.is_active),
    note: row.note || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toApiExternalEquipment(row, holidaySet = new Set()) {
  const billing = calculateExternalBilling(row, holidaySet);
  return {
    id: row.id,
    projectId: row.project_id,
    projectName: row.project_name || "",
    temporaryCode: row.temporary_code,
    batchId: row.batch_id || "",
    batchName: row.batch_name || "",
    name: row.name,
    quantity: Number(row.quantity || 1),
    brokenQuantity: billing.brokenQuantity,
    effectiveQuantity: billing.effectiveQuantity,
    equipmentType: row.equipment_type || "",
    sourceType: row.source_type,
    providerName: row.provider_name || "",
    providerContact: row.provider_contact || "",
    responsibleUserId: row.responsible_user_id || "",
    startDate: dateText(row.start_date),
    billingStartDate: billing.billingStartDate,
    billingEffectiveStartDate: billing.billingEffectiveStartDate,
    billingEndDate: billing.billingEndDate,
    expectedReturnDate: dateText(row.expected_return_date),
    actualReturnDate: dateText(row.actual_return_date),
    rentalCost: Number(row.rental_cost || 0),
    dailyCost: billing.dailyCost,
    billableDays: billing.billableDays,
    accruedCost: billing.accruedCost,
    costUnit: "day",
    status: row.status,
    conditionOnReceive: row.condition_on_receive || "",
    conditionOnReturn: row.condition_on_return || "",
    documentUrl: row.document_url || "",
    imageUrl: row.image_url || "",
    note: row.note || "",
    createdBy: row.created_by || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function externalEquipmentAuditSummary(item = {}) {
  return {
    id: item.id || "",
    projectId: item.projectId || "",
    temporaryCode: item.temporaryCode || "",
    batchId: item.batchId || "",
    batchName: item.batchName || "",
    name: item.name || "",
    quantity: Number(item.quantity || 1),
    sourceType: item.sourceType || "",
    providerName: item.providerName || "",
    startDate: item.startDate || "",
    expectedReturnDate: item.expectedReturnDate || "",
    billingStartDate: item.billingStartDate || "",
    dailyCost: Number(item.dailyCost || 0),
    status: item.status || "",
    conditionOnReceive: item.conditionOnReceive || "",
  };
}

function toApiShipment(row, items = []) {
  return {
    id: row.id,
    shipmentCode: row.shipment_code,
    projectId: row.project_id || "",
    projectName: row.project_name || "",
    fromProjectName: row.from_project_name || "",
    toProjectName: row.to_project_name || row.project_name || "",
    fromHolderType: row.from_holder_type,
    fromHolderRef: row.from_holder_ref || "",
    toHolderType: row.to_holder_type,
    toHolderRef: row.to_holder_ref || "",
    createdByUserId: row.created_by_user_id || "",
    createdByEmail: row.created_by_email || "",
    createdAt: row.created_at,
    dispatchedAt: row.dispatched_at,
    receivedAt: row.received_at,
    receivedByUserId: row.received_by_user_id || "",
    receivedByRole: row.received_by_role || "",
    assignedReceiverName: row.assigned_receiver_name || "",
    assignedReceiverRole: row.assigned_receiver_role || "",
    status: row.status,
    note: row.note || "",
    items,
  };
}

function toApiShipmentItem(row) {
  return {
    id: row.id,
    shipmentId: row.shipment_id,
    assetId: row.asset_id,
    assetCode: row.asset_code || "",
    deviceQr: row.device_qr || "",
    assetName: row.asset_name || "",
    scannedOutAt: row.scanned_out_at,
    scannedOutByUserId: row.scanned_out_by_user_id || "",
    outCondition: row.out_condition || "GOOD",
    receivedFlag: Boolean(row.received_flag),
    scannedInAt: row.scanned_in_at,
    scannedInByUserId: row.scanned_in_by_user_id || "",
    inCondition: row.in_condition || "",
    exceptionType: row.exception_type || "",
    exceptionNote: row.exception_note || "",
  };
}

function validateAsset(payload) {
  const requiredError = validateRequiredFields(payload, [
    ["deviceQr", "Vui lòng nhập Device QR."],
    ["assetCode", "Vui lòng nhập mã tài sản."],
    ["name", "Vui lòng nhập tên thiết bị."],
  ]);
  if (requiredError) return requiredError;
  const allowedStatuses = ["AVAILABLE", "IN_TRANSIT", "IN_USE", "REPAIR", "BROKEN", "RETIRED"];
  if (payload.status && !allowedStatuses.includes(payload.status)) return "Trạng thái tài sản không hợp lệ";
  return "";
}

function validateExternalEquipment(payload) {
  const requiredError = validateRequiredFields(payload, [
    ["name", "Vui lòng nhập tên thiết bị."],
    ["startDate", "Vui lòng nhập ngày bắt đầu sử dụng."],
    ["billingStartDate", "Vui lòng nhập ngày bắt đầu tính tiền."],
  ]);
  if (requiredError) return requiredError;
  if (payload.expectedReturnDate && new Date(payload.startDate) > new Date(payload.expectedReturnDate)) {
    return "Ngày dự kiến trả phải sau hoặc bằng ngày bắt đầu";
  }
  if (payload.expectedReturnDate && new Date(payload.billingStartDate) > new Date(payload.expectedReturnDate)) {
    return "Ngày bắt đầu tính tiền phải trước hoặc bằng ngày dự kiến trả";
  }
  const dailyCost = Number(payload.dailyCost || 0);
  if (!Number.isFinite(dailyCost) || dailyCost < 0) return "Chi phí theo ngày không hợp lệ";
  const quantity = Number(payload.quantity || 1);
  const brokenQuantity = Number(payload.brokenQuantity || 0);
  if (!Number.isInteger(brokenQuantity) || brokenQuantity < 0) return "Số máy hỏng/không sử dụng không hợp lệ";
  if (brokenQuantity > quantity) return "Số máy hỏng/không sử dụng không được lớn hơn số lượng thuê";
  return "";
}

function validateExternalEquipmentBatch(payload) {
  if (!payload.batchName || !String(payload.batchName).trim()) return "Vui lòng nhập tên lô thiết bị";
  if (!Array.isArray(payload.items) || !payload.items.length) return "Lô thiết bị phải có ít nhất một dòng";
  for (const [index, item] of payload.items.entries()) {
    if (!item.name || !String(item.name).trim()) return `Dòng ${index + 1} chưa có tên thiết bị`;
    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) return `Số lượng ở dòng ${index + 1} không hợp lệ`;
    const dailyCost = Number(item.dailyCost);
    if (!Number.isFinite(dailyCost) || dailyCost < 0) return `Chi phí theo ngày ở dòng ${index + 1} không hợp lệ`;
    const brokenQuantity = Number(item.brokenQuantity || 0);
    if (!Number.isInteger(brokenQuantity) || brokenQuantity < 0) return `Số máy hỏng ở dòng ${index + 1} không hợp lệ`;
    if (brokenQuantity > quantity) return `Số máy hỏng ở dòng ${index + 1} không được lớn hơn số lượng thuê`;
  }
  if (!payload.startDate || !payload.billingStartDate) return "Vui lòng nhập ngày bắt đầu và ngày bắt đầu tính tiền";
  if (payload.expectedReturnDate && new Date(payload.startDate) > new Date(payload.expectedReturnDate)) {
    return "Ngày dự kiến trả phải sau hoặc bằng ngày bắt đầu";
  }
  if (payload.expectedReturnDate && new Date(payload.billingStartDate) > new Date(payload.expectedReturnDate)) {
    return "Ngày bắt đầu tính tiền phải trước hoặc bằng ngày dự kiến trả";
  }
  if (payload.contractImageData) {
    if (!String(payload.contractImageData).startsWith("data:image/")) return "Ảnh hợp đồng không đúng định dạng";
    if (String(payload.contractImageData).length > 800_000) return "Ảnh hợp đồng quá lớn, vui lòng chụp lại hoặc chọn ảnh nhỏ hơn";
  }
  return "";
}

async function insertAssetLog(client, assetId, oldStatus, newStatus, reason, refType = "MANUAL", refId = "") {
  await client.query(
    `INSERT INTO asset_status_logs (id, asset_id, old_status, new_status, reason, ref_type, ref_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [randomUUID(), assetId, oldStatus || "", newStatus, reason || "", refType, refId || ""],
  );
}

const ASSET_ATTENTION_SQL = `(a.status IN ('BROKEN', 'REPAIR', 'IN_TRANSIT')
    OR a.warranty_until < CURRENT_DATE
    OR (a.warranty_until >= CURRENT_DATE AND a.warranty_until <= CURRENT_DATE + INTERVAL '30 days'))`;

async function getAssetListFacets() {
  const [typeResult, statusResult, projectResult, locationResult] = await Promise.all([
    pool.query(
      `SELECT DISTINCT COALESCE(NULLIF(device_type, ''), '') AS device_type
         FROM assets
        ORDER BY device_type
        LIMIT 500`,
    ),
    pool.query(
      `SELECT DISTINCT status
         FROM assets
        WHERE COALESCE(status, '') <> ''
        ORDER BY status
        LIMIT 50`,
    ),
    pool.query(
      `SELECT DISTINCT a.current_project_id, p.name AS current_project_name
         FROM assets a
         LEFT JOIN projects p ON p.id = a.current_project_id
        WHERE a.current_project_id IS NOT NULL
        ORDER BY p.name NULLS LAST
        LIMIT 500`,
    ),
    pool.query(
      `SELECT DISTINCT location
         FROM assets
        WHERE COALESCE(location, '') <> ''
        ORDER BY location
        LIMIT 500`,
    ),
  ]);
  return {
    deviceTypes: typeResult.rows.map((row) => row.device_type || "__unclassified"),
    statuses: statusResult.rows.map((row) => row.status),
    projects: projectResult.rows.map((row) => ({
      id: row.current_project_id,
      name: row.current_project_name || "Dự án chưa rõ",
    })),
    locations: locationResult.rows.map((row) => row.location),
  };
}

async function listAssets(filters = {}) {
  const params = [];
  const where = [];
  if (filters.status) {
    params.push(filters.status);
    where.push(`a.status = $${params.length}`);
  }
  if (filters.projectId) {
    params.push(filters.projectId);
    where.push(`a.current_project_id = $${params.length}`);
  }
  if (filters.holderType) {
    params.push(filters.holderType);
    where.push(`a.current_holder_type = $${params.length}`);
  }
  if (filters.deviceType) {
    if (filters.deviceType === "__unclassified") {
      where.push(`COALESCE(NULLIF(a.device_type, ''), '') = ''`);
    } else {
      params.push(filters.deviceType);
      where.push(`a.device_type = $${params.length}`);
    }
  }
  if (filters.location) {
    params.push(filters.location);
    where.push(`a.location = $${params.length}`);
  }
  if (filters.warranty === "valid") {
    where.push(`a.warranty_until >= CURRENT_DATE`);
  }
  if (filters.warranty === "expiring") {
    where.push(`a.warranty_until >= CURRENT_DATE AND a.warranty_until <= CURRENT_DATE + INTERVAL '30 days'`);
  }
  if (filters.warranty === "expired") {
    where.push(`a.warranty_until < CURRENT_DATE`);
  }
  if (filters.warranty === "missing") {
    where.push(`a.warranty_until IS NULL`);
  }
  if (filters.q) {
    params.push(`%${filters.q.toLowerCase()}%`);
    where.push(`LOWER(CONCAT_WS(' ', a.device_qr, a.asset_code, a.name, a.device_type, a.serial, a.location, p.name)) LIKE $${params.length}`);
  }
  if (filters.attention) {
    where.push(ASSET_ATTENTION_SQL);
  }
  const page = Math.max(Number(filters.page || 1), 1);
  const pageSize = Math.min(Math.max(Number(filters.pageSize || 0), 0), 200);
  const paginated = pageSize > 0;
  const summaryResult = paginated
    ? await pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE a.status = 'AVAILABLE' AND a.current_project_id IS NULL)::int AS available,
              COUNT(*) FILTER (WHERE a.current_project_id IS NOT NULL)::int AS allocated,
              COUNT(*) FILTER (WHERE a.status = 'IN_TRANSIT')::int AS in_transit,
              COUNT(*) FILTER (WHERE a.status IN ('BROKEN', 'REPAIR'))::int AS issue,
              COUNT(*) FILTER (WHERE a.warranty_until < CURRENT_DATE)::int AS warranty_expired,
              COUNT(*) FILTER (WHERE a.warranty_until >= CURRENT_DATE AND a.warranty_until <= CURRENT_DATE + INTERVAL '30 days')::int AS warranty_expiring,
              COUNT(*) FILTER (WHERE ${ASSET_ATTENTION_SQL})::int AS attention
         FROM assets a
         LEFT JOIN projects p ON p.id = a.current_project_id
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`,
      params,
    )
    : null;
  const facets = paginated ? await getAssetListFacets() : null;
  const queryParams = [...params];
  const pageClause = paginated ? ` LIMIT $${queryParams.push(pageSize)} OFFSET $${queryParams.push((page - 1) * pageSize)}` : "";
  const result = await pool.query(
    `SELECT a.*, p.name AS current_project_name, v.name AS vendor_name
     FROM assets a
     LEFT JOIN projects p ON p.id = a.current_project_id
     LEFT JOIN asset_vendors v ON v.id = a.vendor_id
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY a.updated_at DESC, a.created_at DESC
     ${pageClause}`,
    queryParams,
  );
  const rows = result.rows.map(toApiAsset);
  const summaryRow = summaryResult?.rows[0] || {};
  return paginated ? {
    rows,
    total: Number(summaryRow.total || 0),
    page,
    pageSize,
    summary: {
      available: Number(summaryRow.available || 0),
      allocated: Number(summaryRow.allocated || 0),
      inTransit: Number(summaryRow.in_transit || 0),
      issue: Number(summaryRow.issue || 0),
      warrantyExpired: Number(summaryRow.warranty_expired || 0),
      warrantyExpiring: Number(summaryRow.warranty_expiring || 0),
      attention: Number(summaryRow.attention || 0),
    },
    facets,
  } : rows;
}

async function createAsset(payload) {
  const id = randomUUID();
  const result = await pool.query(
    `INSERT INTO assets (
       id, device_qr, asset_code, name, device_type, serial, status, current_holder_type,
       current_project_id, location, purchase_date, warranty_until, is_active, note
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     RETURNING *`,
    [
      id,
      payload.deviceQr.trim(),
      payload.assetCode.trim(),
      payload.name.trim(),
      payload.deviceType?.trim() || "",
      payload.serial?.trim() || "",
      payload.status || "AVAILABLE",
      payload.currentHolderType || "WAREHOUSE",
      payload.currentProjectId || null,
      payload.location || "",
      payload.purchaseDate || null,
      payload.warrantyUntil || null,
      payload.isActive !== false,
      payload.note || "",
    ],
  );
  await insertAssetLog(pool, id, "", result.rows[0].status, "Tạo tài sản công ty");
  return toApiAsset(result.rows[0]);
}

async function updateAsset(id, payload) {
  const current = await pool.query("SELECT * FROM assets WHERE id = $1", [id]);
  if (!current.rowCount) return null;
  const old = current.rows[0];
  const nextStatus = payload.status || "AVAILABLE";
  const nextHolderType = payload.currentHolderType || "WAREHOUSE";
  const nextProjectId = payload.currentProjectId || null;
  const sensitiveChange = old.status !== nextStatus
    || String(old.current_holder_type || "") !== String(nextHolderType || "")
    || String(old.current_project_id || "") !== String(nextProjectId || "");
  const reason = sensitiveChange ? requireReason(payload, "cập nhật trạng thái/nơi giữ tài sản") : "";
  const result = await pool.query(
    `UPDATE assets
     SET device_qr = $2,
         asset_code = $3,
         name = $4,
         device_type = $5,
         serial = $6,
         status = $7,
         current_holder_type = $8,
         current_project_id = $9,
         location = $10,
         purchase_date = $11,
         warranty_until = $12,
         is_active = $13,
         note = $14,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      id,
      payload.deviceQr.trim(),
      payload.assetCode.trim(),
      payload.name.trim(),
      payload.deviceType?.trim() || "",
      payload.serial?.trim() || "",
      nextStatus,
      nextHolderType,
      nextProjectId,
      payload.location || "",
      payload.purchaseDate || null,
      payload.warrantyUntil || null,
      payload.isActive !== false,
      payload.note || "",
    ],
  );
  if (old.status !== result.rows[0].status) {
    await insertAssetLog(pool, id, old.status, result.rows[0].status, reason);
  }
  return toApiAsset(result.rows[0]);
}

async function generateTemporaryCode(projectId, db = pool) {
  const projectResult = await db.query("SELECT project_code, name FROM projects WHERE id = $1", [projectId]);
  const project = projectResult.rows[0];
  const code = String(project?.project_code || project?.name || projectId.slice(0, 8))
    .normalize("NFD")
    .replace(/đ/gi, "d")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 12)
    .toUpperCase() || "PROJECT";
  const prefix = `EXT-TB-${code}`;
  // Dùng số lớn nhất thay vì COUNT để không tái sử dụng mã còn tồn tại sau
  // khi một dòng cũ bị xóa. Truy vấn theo prefix toàn cục cũng tránh va chạm
  // với dữ liệu lịch sử của dự án từng có mã rút gọn giống nhau.
  const sequence = await db.query(
    `SELECT COALESCE(MAX(NULLIF(substring(temporary_code FROM '([0-9]+)$'), '')::int), 0)::int + 1 AS next_number
       FROM project_external_equipment
      WHERE temporary_code LIKE $1`,
    [`${prefix}-%`],
  );
  return `${prefix}-${String(Number(sequence.rows[0]?.next_number || 1)).padStart(4, "0")}`;
}

async function listExternalEquipment(projectId = "", filters = {}) {
  const params = [];
  const where = [];
  if (projectId) {
    params.push(projectId);
    where.push(`e.project_id = $${params.length}`);
  }
  if (Array.isArray(filters.scopeProjectIds)) {
    if (!filters.scopeProjectIds.length) {
      where.push("FALSE");
    } else {
      params.push(filters.scopeProjectIds);
      where.push(`e.project_id = ANY($${params.length}::uuid[])`);
    }
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`e.status = $${params.length}`);
  }
  if (filters.q) {
    params.push(`%${filters.q.toLowerCase()}%`);
    where.push(`LOWER(CONCAT_WS(' ', e.temporary_code, e.batch_name, e.name, e.equipment_type, e.source_type, e.provider_name, p.name)) LIKE $${params.length}`);
  }
  const result = await pool.query(
    `SELECT e.*, p.name AS project_name, p.start_date AS project_start_date, p.end_date AS project_end_date
     FROM project_external_equipment e
     JOIN projects p ON p.id = e.project_id
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY e.updated_at DESC, e.created_at DESC`,
    params,
  );
  const holidaySet = await getNonWorkingDaySet();
  const rows = result.rows.map((row) => toApiExternalEquipment(row, holidaySet));
  if (!filters.includeSummary) return rows;
  const activeRows = rows.filter((item) => !["RETURNED", "CANCELLED", "CONVERTED"].includes(item.status));
  const dueSoonRows = activeRows.filter((item) => isDueSoon(item.expectedReturnDate, 7));
  const overdueRows = activeRows.filter((item) => isOverdue(item.expectedReturnDate));
  return {
    rows,
    summary: {
      total: rows.reduce((sum, item) => sum + Number(item.quantity || 1), 0),
      active: activeRows.reduce((sum, item) => sum + Number(item.quantity || 1), 0),
      activeCost: activeRows.reduce((sum, item) => sum + Number(item.accruedCost || 0), 0),
      dueSoon: dueSoonRows.reduce((sum, item) => sum + Number(item.quantity || 1), 0),
      overdue: overdueRows.reduce((sum, item) => sum + Number(item.quantity || 1), 0),
    },
  };
}

async function createExternalEquipment(projectId, payload, db = pool) {
  const requestedCode = String(payload.temporaryCode || "").trim();
  const maxAttempts = requestedCode ? 1 : 20;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const temporaryCode = requestedCode || await generateTemporaryCode(projectId, db);
    const result = await db.query(
      `INSERT INTO project_external_equipment (
       id, project_id, batch_id, batch_name, temporary_code, name, quantity, broken_quantity, equipment_type, source_type, provider_name,
       provider_contact, responsible_user_id, start_date, expected_return_date, billing_start_date, daily_cost, rental_cost,
       cost_unit, status, condition_on_receive, document_url, image_url, note, created_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25)
     ON CONFLICT (temporary_code) DO NOTHING
     RETURNING *`,
      [
        randomUUID(),
        projectId,
        payload.batchId || null,
        payload.batchName?.trim() || "",
        temporaryCode,
        payload.name.trim(),
        Number(payload.quantity || 1),
        Number(payload.brokenQuantity || 0),
        payload.equipmentType?.trim() || "",
        payload.sourceType || "THUE_NGOAI",
        payload.providerName || "",
        payload.providerContact || "",
        payload.responsibleUserId || "",
        payload.startDate,
        payload.expectedReturnDate || null,
        payload.billingStartDate,
        Number(payload.dailyCost || 0),
        Number(payload.dailyCost || 0),
        "day",
        payload.status || "IN_USE",
        payload.conditionOnReceive || "",
        payload.documentUrl || "",
        payload.imageUrl || "",
        payload.note || "",
        payload.createdBy || "",
      ],
    );
    if (result.rowCount) return toApiExternalEquipment(result.rows[0]);
    if (requestedCode) {
      const error = new Error(`Mã thiết bị tạm ${requestedCode} đã tồn tại.`);
      error.statusCode = 409;
      throw error;
    }
  }
  const error = new Error("Không thể cấp mã thiết bị tạm duy nhất. Vui lòng thử lại.");
  error.statusCode = 409;
  throw error;
}

async function createExternalEquipmentBatch(projectId, payload) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const batchId = randomUUID();
    const items = payload.items.map((item) => ({
      name: String(item.name).trim(),
      quantity: Number(item.quantity),
      brokenQuantity: Number(item.brokenQuantity || 0),
      dailyCost: Number(item.dailyCost || 0),
    }));
    const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
    const created = [];
    for (const item of items) {
      created.push(await createExternalEquipment(projectId, {
        ...payload,
        ...item,
        batchId,
        imageUrl: payload.contractImageData || "",
      }, client));
    }
    await client.query("COMMIT");
    return {
      batchId,
      batchName: String(payload.batchName).trim(),
      totalQuantity,
      items: created,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function updateExternalEquipment(id, payload) {
  const result = await pool.query(
    `UPDATE project_external_equipment
     SET name = $2,
         equipment_type = $3,
         source_type = $4,
         provider_name = $5,
         provider_contact = $6,
         responsible_user_id = $7,
         start_date = $8,
         expected_return_date = $9,
         actual_return_date = $10,
         rental_cost = $20,
         cost_unit = 'day',
         status = $11,
         condition_on_receive = $12,
         condition_on_return = $13,
         document_url = $14,
         image_url = $15,
         note = $16,
         batch_name = COALESCE(NULLIF($17, ''), batch_name),
         quantity = $18,
         billing_start_date = $19,
         daily_cost = $20,
         broken_quantity = $21,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      id,
      payload.name.trim(),
      payload.equipmentType?.trim() || "",
      payload.sourceType || "THUE_NGOAI",
      payload.providerName || "",
      payload.providerContact || "",
      payload.responsibleUserId || "",
      payload.startDate,
      payload.expectedReturnDate || null,
      payload.actualReturnDate || null,
      payload.status || "IN_USE",
      payload.conditionOnReceive || "",
      payload.conditionOnReturn || "",
      payload.documentUrl || "",
      payload.imageUrl || "",
      payload.note || "",
      payload.batchName || "",
      Number(payload.quantity || 1),
      payload.billingStartDate,
      Number(payload.dailyCost || 0),
      Number(payload.brokenQuantity || 0),
    ],
  );
  return result.rowCount ? toApiExternalEquipment(result.rows[0]) : null;
}

async function returnExternalEquipment(id, payload) {
  const reason = requireReason(payload, "trả thiết bị thuê/mượn");
  const result = await pool.query(
    `UPDATE project_external_equipment
     SET actual_return_date = $2,
         condition_on_return = $3,
         status = $4,
         document_url = COALESCE(NULLIF($5, ''), document_url),
         note = COALESCE(NULLIF($6, ''), note),
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      id,
      payload.actualReturnDate || new Date().toISOString().slice(0, 10),
      payload.conditionOnReturn || "",
      payload.status || "RETURNED",
      payload.documentUrl || "",
      payload.note || `Trả thiết bị: ${reason}`,
    ],
  );
  return result.rowCount ? { ...toApiExternalEquipment(result.rows[0]), reason } : null;
}

async function convertExternalToAsset(id, payload) {
  const reason = requireReason(payload, "chuyển thiết bị thuê/mượn thành tài sản");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const external = await client.query("SELECT * FROM project_external_equipment WHERE id = $1 FOR UPDATE", [id]);
    if (!external.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    const row = external.rows[0];
    const asset = await client.query(
      `INSERT INTO assets (
         id, device_qr, asset_code, name, device_type, serial, status, current_holder_type,
         current_project_id, location, purchase_date, warranty_until, is_active, note
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'IN_USE', 'PROJECT', $7, $8, $9, $10, TRUE, $11)
       RETURNING *`,
      [
        randomUUID(),
        payload.deviceQr?.trim(),
        payload.assetCode?.trim(),
        row.name,
        row.equipment_type || "",
        payload.serial || "",
        row.project_id,
        payload.location || "",
        payload.purchaseDate || null,
        payload.warrantyUntil || null,
        `Chuyển đổi từ thiết bị thuê/mượn ${row.temporary_code}. ${reason}. ${row.note || ""}`.trim(),
      ],
    );
    await client.query(
      "UPDATE project_external_equipment SET status = 'CONVERTED', updated_at = NOW() WHERE id = $1",
      [id],
    );
    await insertAssetLog(client, asset.rows[0].id, "", "IN_USE", reason, "EXTERNAL", id);
    await client.query("COMMIT");
    return { ...toApiAsset(asset.rows[0]), reason };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function listProjectEquipment(projectId) {
  const [companyAssets, externalEquipment] = await Promise.all([
    listAssets({ projectId }),
    listExternalEquipment(projectId),
  ]);
  const rows = [
    ...companyAssets.map((item) => ({
      equipmentId: item.id,
      projectId,
      equipmentSource: "COMPANY_ASSET",
      displayCode: item.assetCode || item.deviceQr,
      name: item.name,
      type: item.deviceType,
      status: item.status,
      holder: item.currentProjectName || (item.currentHolderType === "WAREHOUSE" ? "Kho tài sản" : (item.location || item.currentHolderType || "Chưa rõ vị trí")),
      startDate: "",
      endDate: item.warrantyUntil,
      cost: 0,
      riskLevel: ["BROKEN", "REPAIR"].includes(item.status) ? "HIGH" : item.status === "IN_TRANSIT" ? "MEDIUM" : "LOW",
      raw: item,
    })),
    ...externalEquipment.map((item) => ({
      equipmentId: item.id,
      projectId,
      equipmentSource: "EXTERNAL",
      displayCode: item.temporaryCode,
      name: item.name,
      type: item.equipmentType,
      status: item.status,
      holder: item.providerName || item.sourceType,
      startDate: item.startDate,
      endDate: item.expectedReturnDate,
      cost: item.accruedCost,
      riskLevel: ["LOST", "DAMAGED", "OVERDUE"].includes(item.status) ? "HIGH" : isDueSoon(item.expectedReturnDate) ? "MEDIUM" : "LOW",
      raw: item,
    })),
  ];
  return rows;
}

function isDueSoon(dateValue, days = 7) {
  if (!dateValue) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const date = new Date(dateValue);
  const diff = (date - today) / 86400000;
  return diff >= 0 && diff <= days;
}

function isOverdue(dateValue) {
  if (!dateValue) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(dateValue) < today;
}

function assetStatusLabel(status) {
  return ({
    AVAILABLE: "Sẵn sàng",
    IN_TRANSIT: "Đang vận chuyển",
    IN_USE: "Đang sử dụng",
    REPAIR: "Bảo trì",
    BROKEN: "Hư hỏng",
    RETIRED: "Ngừng sử dụng",
  })[status] || status || "Chưa xác định";
}

async function createShipment(payload) {
  const assetIds = Array.isArray(payload.assetIds) ? payload.assetIds.filter(Boolean) : [];
  if (!assetIds.length) throw new Error("Cần chọn ít nhất một tài sản công ty");
  if ((payload.fromHolderType || "WAREHOUSE") === "PROJECT" && payload.fromHolderRef === (payload.toHolderRef || payload.projectId)) {
    throw new Error("Dự án chuyển đi không được trùng dự án nhận");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const id = randomUUID();
    const targetProjectId = payload.projectId || payload.toHolderRef || null;
    const projectResult = await client.query(
      "SELECT project_code FROM projects WHERE id = $1 FOR UPDATE",
      [targetProjectId],
    );
    if (!projectResult.rows.length) throw new Error("Không tìm thấy dự án nhận");
    const targetProjectCode = String(projectResult.rows[0].project_code || "").trim();
    if (!targetProjectCode) throw new Error("Dự án nhận chưa có mã dự án");
    const codeResult = await client.query(
      "SELECT COUNT(*)::int AS count FROM asset_shipments WHERE project_id = $1",
      [targetProjectId],
    );
    const shipmentSequence = Number(codeResult.rows[0]?.count || 0) + 1;
    const shipmentCode = `Chuyến ${String(shipmentSequence).padStart(2, "0")}-${targetProjectCode}`;
    const shipment = await client.query(
      `INSERT INTO asset_shipments (
         id, shipment_code, project_id, from_holder_type, from_holder_ref, to_holder_type,
         to_holder_ref, created_by_user_id, created_by_email, assigned_receiver_name,
         assigned_receiver_role, status, note
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'DRAFT', $12)
       RETURNING *`,
      [
        id,
        shipmentCode,
        targetProjectId,
        payload.fromHolderType || "WAREHOUSE",
        payload.fromHolderRef || "",
        payload.toHolderType || "PROJECT",
        payload.toHolderRef || payload.projectId || "",
        payload.createdByUserId || "",
        payload.createdByEmail || "",
        payload.assignedReceiverName || "",
        payload.assignedReceiverRole || "",
        payload.note || "",
      ],
    );
    const assetCheck = await client.query("SELECT * FROM assets WHERE id = ANY($1::uuid[]) FOR UPDATE", [assetIds]);
    if (assetCheck.rows.length !== assetIds.length) throw new Error("Có tài sản không tồn tại trong phiếu chuyển");
    for (const asset of assetCheck.rows) {
      const error = validateAssetForShipment(shipment.rows[0], asset);
      if (error) throw new Error(`${error}: ${asset.device_qr}`);
    }
    for (const assetId of assetIds) {
      await client.query(
        `INSERT INTO asset_shipment_items (id, shipment_id, asset_id, out_condition)
         VALUES ($1, $2, $3, $4)`,
        [randomUUID(), id, assetId, payload.outCondition || "GOOD"],
      );
    }
    await client.query("COMMIT");
    return toApiShipment(shipment.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function listShipments(filters = {}) {
  const params = [];
  const where = [];
  if (Array.isArray(filters.scopeProjectIds)) {
    if (!filters.scopeProjectIds.length) {
      where.push("FALSE");
    } else {
      params.push(filters.scopeProjectIds);
      const uuidParam = params.length;
      params.push(filters.scopeProjectIds.map(String));
      const textParam = params.length;
      where.push(`(
        s.project_id = ANY($${uuidParam}::uuid[])
        OR (s.from_holder_type = 'PROJECT' AND s.from_holder_ref = ANY($${textParam}::text[]))
        OR (s.to_holder_type = 'PROJECT' AND s.to_holder_ref = ANY($${textParam}::text[]))
      )`);
    }
  }
  if (filters.projectId) {
    params.push(filters.projectId);
    where.push(`s.project_id = $${params.length}`);
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`s.status = $${params.length}`);
  }
  if (filters.fromProjectId) {
    params.push(filters.fromProjectId);
    where.push(`s.from_holder_type = 'PROJECT' AND s.from_holder_ref = $${params.length}`);
  }
  if (filters.shipmentId) {
    params.push(filters.shipmentId);
    where.push(`s.id = $${params.length}`);
  }
  if (filters.q) {
    params.push(`%${String(filters.q).toLowerCase()}%`);
    where.push(`(
      LOWER(COALESCE(s.shipment_code, '')) LIKE $${params.length}
      OR LOWER(COALESCE(s.note, '')) LIKE $${params.length}
      OR LOWER(COALESCE(p.name, '')) LIKE $${params.length}
      OR LOWER(COALESCE(fp.name, '')) LIKE $${params.length}
      OR LOWER(COALESCE(tp.name, '')) LIKE $${params.length}
      OR EXISTS (
        SELECT 1
          FROM asset_shipment_items si
          JOIN assets sa ON sa.id = si.asset_id
         WHERE si.shipment_id = s.id
           AND (
             LOWER(COALESCE(sa.device_qr, '')) LIKE $${params.length}
             OR LOWER(COALESCE(sa.asset_code, '')) LIKE $${params.length}
             OR LOWER(COALESCE(sa.name, '')) LIKE $${params.length}
           )
      )
    )`);
  }
  const page = Math.max(Number(filters.page || 1), 1);
  const pageSize = Math.min(Math.max(Number(filters.pageSize || 0), 0), 200);
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const countParams = [...params];
  const countResult = pageSize
    ? await pool.query(
      `SELECT COUNT(*)::int AS total
         FROM asset_shipments s
         LEFT JOIN projects p ON p.id = s.project_id
         LEFT JOIN projects fp ON fp.id::text = s.from_holder_ref
         LEFT JOIN projects tp ON tp.id::text = s.to_holder_ref
         ${whereSql}`,
      countParams,
    )
    : null;
  const summaryResult = pageSize
    ? await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE s.status = 'DRAFT')::int AS draft,
         COUNT(*) FILTER (WHERE s.status = 'DISPATCHED')::int AS dispatched,
         COUNT(*) FILTER (WHERE s.status = 'RECEIVED_PARTIAL')::int AS received_partial,
         COUNT(*) FILTER (WHERE s.status = 'RECEIVED_FULL')::int AS received_full,
         COUNT(*) FILTER (WHERE s.status = 'CANCELLED')::int AS cancelled,
         COUNT(*) FILTER (WHERE s.status IN ('DISPATCHED','RECEIVED_PARTIAL'))::int AS pending_shipments,
         COALESCE(SUM((
           SELECT COUNT(*)::int
             FROM asset_shipment_items si
            WHERE si.shipment_id = s.id
              AND COALESCE(si.received_flag, FALSE) IS NOT TRUE
         )) FILTER (WHERE s.status IN ('DISPATCHED','RECEIVED_PARTIAL')), 0)::int AS pending_items
       FROM asset_shipments s
       LEFT JOIN projects p ON p.id = s.project_id
       LEFT JOIN projects fp ON fp.id::text = s.from_holder_ref
       LEFT JOIN projects tp ON tp.id::text = s.to_holder_ref
       ${whereSql}`,
      countParams,
    )
    : null;
  const summaryRow = summaryResult?.rows[0] || {};
  const summary = pageSize ? {
    draft: Number(summaryRow.draft || 0),
    dispatched: Number(summaryRow.dispatched || 0),
    receivedPartial: Number(summaryRow.received_partial || 0),
    receivedFull: Number(summaryRow.received_full || 0),
    received: Number(summaryRow.received_full || 0),
    cancelled: Number(summaryRow.cancelled || 0),
    pendingShipments: Number(summaryRow.pending_shipments || 0),
    pendingItems: Number(summaryRow.pending_items || 0),
  } : null;
  const pageParams = [...params];
  const limitSql = pageSize ? `LIMIT $${pageParams.push(pageSize)} OFFSET $${pageParams.push((page - 1) * pageSize)}` : "";
  const shipments = await pool.query(
    `SELECT s.*,
            p.name AS project_name,
            fp.name AS from_project_name,
            tp.name AS to_project_name
     FROM asset_shipments s
     LEFT JOIN projects p ON p.id = s.project_id
     LEFT JOIN projects fp ON fp.id::text = s.from_holder_ref
     LEFT JOIN projects tp ON tp.id::text = s.to_holder_ref
     ${whereSql}
     ORDER BY s.created_at DESC
     ${limitSql}`,
    pageParams,
  );
  if (!shipments.rows.length) {
    return pageSize ? { rows: [], total: Number(countResult?.rows[0]?.total || 0), page, pageSize, summary } : [];
  }
  const ids = shipments.rows.map((row) => row.id);
  const items = await pool.query(
    `SELECT i.*, a.asset_code, a.device_qr, a.name AS asset_name
     FROM asset_shipment_items i
     JOIN assets a ON a.id = i.asset_id
     WHERE i.shipment_id = ANY($1::uuid[])
     ORDER BY i.scanned_out_at DESC NULLS LAST`,
    [ids],
  );
  const byShipment = new Map();
  items.rows.forEach((row) => {
    if (!byShipment.has(row.shipment_id)) byShipment.set(row.shipment_id, []);
    byShipment.get(row.shipment_id).push(toApiShipmentItem(row));
  });
  const rows = shipments.rows.map((row) => toApiShipment(row, byShipment.get(row.id) || []));
  return pageSize ? { rows, total: Number(countResult?.rows[0]?.total || rows.length), page, pageSize, summary } : rows;
}

async function getShipment(shipmentId) {
  const rows = await listShipments({ shipmentId });
  const items = Array.isArray(rows) ? rows : (rows.rows || []);
  return items[0] || null;
}

async function getShipmentById(shipmentId) {
  const shipment = await pool.query(
    `SELECT s.*,
            p.name AS project_name,
            fp.name AS from_project_name,
            tp.name AS to_project_name
     FROM asset_shipments s
     LEFT JOIN projects p ON p.id = s.project_id
     LEFT JOIN projects fp ON fp.id::text = s.from_holder_ref
     LEFT JOIN projects tp ON tp.id::text = s.to_holder_ref
     WHERE s.id = $1`,
    [shipmentId],
  );
  if (!shipment.rowCount) return null;
  const items = await pool.query(
    `SELECT i.*, a.asset_code, a.device_qr, a.name AS asset_name
     FROM asset_shipment_items i
     JOIN assets a ON a.id = i.asset_id
     WHERE i.shipment_id = $1
     ORDER BY a.asset_code`,
    [shipmentId],
  );
  return toApiShipment(shipment.rows[0], items.rows.map(toApiShipmentItem));
}

async function canViewShipment(actor = null, shipment = null) {
  if (!shipment) return false;
  if (isCostAdmin(actor)) return true;
  const projectIds = [
    shipment.projectId,
    shipment.fromHolderType === "PROJECT" ? shipment.fromHolderRef : "",
    shipment.toHolderType === "PROJECT" ? shipment.toHolderRef : "",
  ].filter(Boolean);
  for (const projectId of projectIds) {
    const access = await getProjectAccess(projectId, actor || {});
    if (access.view) return true;
  }
  return false;
}

async function listProjectPendingShipments(projectId) {
  const shipments = await listShipments({ projectId });
  const rows = Array.isArray(shipments) ? shipments : (shipments.rows || []);
  return rows.filter((shipment) => ["DISPATCHED", "RECEIVED_PARTIAL"].includes(shipment.status));
}

async function lookupAssetByQr(deviceQr) {
  const result = await pool.query(
    `SELECT a.*, p.name AS current_project_name, v.name AS vendor_name
     FROM assets a
     LEFT JOIN projects p ON p.id = a.current_project_id
     LEFT JOIN asset_vendors v ON v.id = a.vendor_id
     WHERE LOWER(a.device_qr) = LOWER($1)`,
    [deviceQr],
  );
  return result.rowCount ? toApiAsset(result.rows[0]) : null;
}

async function getAssetById(assetId) {
  const result = await pool.query(
    `SELECT a.*, p.name AS current_project_name, v.name AS vendor_name
     FROM assets a
     LEFT JOIN projects p ON p.id = a.current_project_id
     LEFT JOIN asset_vendors v ON v.id = a.vendor_id
     WHERE a.id = $1`,
    [assetId],
  );
  return result.rowCount ? toApiAsset(result.rows[0]) : null;
}

function validateAssetForShipment(shipment, asset) {
  if (shipment.from_holder_type === "PROJECT") {
    if (String(asset.current_project_id || "") !== String(shipment.from_holder_ref || "")) {
      return "Tài sản không thuộc dự án chuyển đi";
    }
    if (asset.status !== "IN_USE") return "Tài sản trong dự án phải ở trạng thái IN_USE mới được chuyển";
    return "";
  }
  if (asset.current_project_id) return "Tài sản trong kho không được đang thuộc dự án";
  if (asset.status !== "AVAILABLE") return "Tài sản trong kho phải ở trạng thái AVAILABLE mới được chuyển";
  return "";
}

function buildReceiveAssetLogReason(shipment = {}, inCondition = "GOOD", exceptionType = "", exceptionNote = "") {
  const parts = [`Nhận tài sản từ phiếu ${shipment.shipment_code || shipment.id || ""}`.trim()];
  if (inCondition) parts.push(`tình trạng ${inCondition}`);
  if (exceptionType) parts.push(`ngoại lệ ${exceptionType}`);
  if (exceptionNote) parts.push(exceptionNote);
  return parts.filter(Boolean).join(" | ");
}

function buildDispatchAssetLogReason(shipment = {}) {
  const source = shipment.from_holder_type === "PROJECT"
    ? `dự án ${shipment.from_holder_ref || "không rõ"}`
    : (shipment.from_holder_type || "WAREHOUSE");
  const target = shipment.to_holder_type === "PROJECT"
    ? `dự án ${shipment.to_holder_ref || shipment.project_id || "không rõ"}`
    : (shipment.to_holder_type || "PROJECT");
  return [
    `Xuất/chuyển tài sản từ phiếu ${shipment.shipment_code || shipment.id || ""}`.trim(),
    `${source} -> ${target}`,
    shipment.note || "",
  ].filter(Boolean).join(" | ");
}

async function updateShipmentStatus(shipmentId, action, payload = {}) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const shipmentResult = await client.query("SELECT * FROM asset_shipments WHERE id = $1 FOR UPDATE", [shipmentId]);
    if (!shipmentResult.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    const shipment = shipmentResult.rows[0];
    const itemRows = await client.query(
      `SELECT i.*, a.status AS asset_status, a.current_project_id, a.device_qr
       FROM asset_shipment_items i
       JOIN assets a ON a.id = i.asset_id
       WHERE i.shipment_id = $1`,
      [shipmentId],
    );
    if (action === "dispatch") {
      if (shipment.status !== "DRAFT") throw new Error("Chỉ phiếu DRAFT mới được xuất/chuyển");
      for (const item of itemRows.rows) {
        const error = validateAssetForShipment(shipment, {
          status: item.asset_status,
          current_project_id: item.current_project_id,
          device_qr: item.device_qr,
        });
        if (error) throw new Error(`${error}: ${item.device_qr}`);
      }
      await client.query("UPDATE asset_shipments SET status = 'DISPATCHED', dispatched_at = NOW() WHERE id = $1", [shipmentId]);
      for (const item of itemRows.rows) {
        await client.query(
          "UPDATE asset_shipment_items SET scanned_out_at = NOW(), scanned_out_by_user_id = $2 WHERE id = $1",
          [item.id, payload.userId || ""],
        );
        await client.query(
          "UPDATE assets SET status = 'IN_TRANSIT', current_holder_type = 'IN_TRANSIT', updated_at = NOW() WHERE id = $1",
          [item.asset_id],
        );
        await insertAssetLog(client, item.asset_id, item.asset_status, "IN_TRANSIT", buildDispatchAssetLogReason(shipment), "SHIPMENT", shipmentId);
      }
    }
    if (action === "receive") {
      if (!["DISPATCHED", "RECEIVED_PARTIAL"].includes(shipment.status)) throw new Error("Chỉ phiếu DISPATCHED hoặc RECEIVED_PARTIAL mới được nhận");
      const newStatus = shipment.to_holder_type === "PROJECT" ? "IN_USE" : "AVAILABLE";
      const payloadItems = Array.isArray(payload.items) ? payload.items : [];
      const payloadByItemId = new Map(payloadItems.map((item) => [item.shipmentItemId || item.id, item]));
      const payloadByAssetId = new Map(payloadItems.map((item) => [item.assetId, item]));
      const payloadByQr = new Map(payloadItems.map((item) => [String(item.deviceQr || "").toLowerCase(), item]));
      let receivedCount = 0;
      for (const item of itemRows.rows) {
        if (item.received_flag) {
          receivedCount += 1;
          continue;
        }
        const itemPayload = payloadByItemId.get(item.id) || payloadByAssetId.get(item.asset_id) || payloadByQr.get(String(item.device_qr || "").toLowerCase());
        const explicitMissing = itemPayload?.exceptionType === "MISSING" || itemPayload?.inCondition === "MISSING";
        const isReceived = Boolean(itemPayload) && !explicitMissing;
        const inCondition = explicitMissing ? "" : (itemPayload?.inCondition || payload.inCondition || "GOOD");
        const exceptionType = explicitMissing
          ? "MISSING"
          : (itemPayload?.exceptionType || (inCondition === "DAMAGED" ? "DAMAGED_ON_ARRIVAL" : ""));
        const exceptionNote = itemPayload?.exceptionNote || payload.exceptionNote || "";
        if (isReceived) receivedCount += 1;
        await client.query(
          `UPDATE asset_shipment_items
           SET received_flag = $2, scanned_in_at = CASE WHEN $2 THEN NOW() ELSE scanned_in_at END, scanned_in_by_user_id = $3,
               in_condition = $4, exception_type = $5, exception_note = $6
           WHERE id = $1`,
          [item.id, isReceived, payload.userId || "", inCondition, exceptionType, exceptionNote],
        );
        if (isReceived) {
          const assetStatus = ["DAMAGED", "BROKEN"].includes(inCondition) ? "BROKEN" : newStatus;
          await client.query(
            `UPDATE assets
             SET status = $2, current_holder_type = $3, current_project_id = $4, updated_at = NOW()
             WHERE id = $1`,
            [item.asset_id, assetStatus, shipment.to_holder_type, shipment.to_holder_type === "PROJECT" ? shipment.to_holder_ref || null : null],
          );
          await insertAssetLog(client, item.asset_id, item.asset_status, assetStatus, buildReceiveAssetLogReason(shipment, inCondition, exceptionType, exceptionNote), "SHIPMENT", shipmentId);
          if (["DAMAGED", "BROKEN"].includes(inCondition) || exceptionType === "DAMAGED_ON_ARRIVAL") {
            await client.query(
              `INSERT INTO asset_maintenance_tickets (
                 id, asset_id, opened_from, opened_by_user_id, problem_type, severity, symptom_note, status
               )
               VALUES ($1, $2, 'RECEIVE', $3, 'DAMAGED_ON_RECEIVE', 'HIGH', $4, 'OPEN')`,
              [randomUUID(), item.asset_id, payload.userId || "", exceptionNote || "Hư hỏng khi nhận tài sản"],
            );
          }
        }
      }
      const finalStatus = receivedCount === itemRows.rows.length ? "RECEIVED_FULL" : "RECEIVED_PARTIAL";
      await client.query(
        `UPDATE asset_shipments
         SET status = $4, received_at = NOW(), received_by_user_id = $2, received_by_role = $3
         WHERE id = $1`,
        [shipmentId, payload.userId || "", payload.role || "", finalStatus],
      );
    }
    const updated = await client.query("SELECT * FROM asset_shipments WHERE id = $1", [shipmentId]);
    await client.query("COMMIT");
    return toApiShipment(updated.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function cancelShipment(shipmentId, payload = {}) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const shipmentResult = await client.query("SELECT * FROM asset_shipments WHERE id = $1 FOR UPDATE", [shipmentId]);
    if (!shipmentResult.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    const shipment = shipmentResult.rows[0];
    if (!["DRAFT", "DISPATCHED"].includes(shipment.status)) {
      throw new Error("Chỉ được hủy phiếu chưa nhận");
    }
    const items = await client.query(
      `SELECT i.*, a.status AS asset_status
       FROM asset_shipment_items i
       JOIN assets a ON a.id = i.asset_id
       WHERE i.shipment_id = $1`,
      [shipmentId],
    );
    if (shipment.status === "DISPATCHED") {
      for (const item of items.rows) {
        const restoredStatus = shipment.from_holder_type === "PROJECT" ? "IN_USE" : "AVAILABLE";
        const restoredProjectId = shipment.from_holder_type === "PROJECT" ? shipment.from_holder_ref || null : null;
        await client.query(
          `UPDATE assets
           SET status = $2, current_holder_type = $3, current_project_id = $4, updated_at = NOW()
           WHERE id = $1`,
          [item.asset_id, restoredStatus, shipment.from_holder_type, restoredProjectId],
        );
        await insertAssetLog(client, item.asset_id, item.asset_status, restoredStatus, payload.reason || "Hủy phiếu chuyển", "SHIPMENT", shipmentId);
      }
    }
    const updated = await client.query(
      "UPDATE asset_shipments SET status = 'CANCELLED', note = CONCAT(COALESCE(note, ''), $2::text) WHERE id = $1 RETURNING *",
      [shipmentId, payload.reason ? ` | Hủy: ${payload.reason}` : " | Hủy phiếu"],
    );
    await client.query("COMMIT");
    return toApiShipment(updated.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function reportAssetDamage(assetId, payload) {
  const reason = requireReason(payload, "báo hỏng tài sản");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const asset = await client.query("SELECT * FROM assets WHERE id = $1 FOR UPDATE", [assetId]);
    if (!asset.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    const oldStatus = asset.rows[0].status;
    await client.query("UPDATE assets SET status = 'BROKEN', updated_at = NOW() WHERE id = $1", [assetId]);
    const ticket = await client.query(
      `INSERT INTO asset_maintenance_tickets (
         id, asset_id, opened_from, opened_by_user_id, problem_type, severity, symptom_note, status, repair_cost, attachment_url
       )
       VALUES ($1, $2, 'DAMAGE_REPORT', $3, $4, $5, $6, 'OPEN', $7, $8)
       RETURNING *`,
      [
        randomUUID(),
        assetId,
        payload.userId || "",
        payload.problemType || "DAMAGE",
        payload.severity || "MEDIUM",
        payload.symptomNote || reason,
        Number(payload.repairCost || 0),
        payload.attachmentUrl || "",
      ],
    );
    await insertAssetLog(client, assetId, oldStatus, "BROKEN", reason, "MAINTENANCE", ticket.rows[0].id);
    await client.query("COMMIT");
    return { ticketId: ticket.rows[0].id, assetId, status: "BROKEN", reason };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function resolveAssetMaintenance(assetId, payload = {}) {
  const reason = requireReason(payload, "xác nhận hoàn tất bảo trì tài sản");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const assetResult = await client.query("SELECT * FROM assets WHERE id = $1 FOR UPDATE", [assetId]);
    if (!assetResult.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    const asset = assetResult.rows[0];
    const defaultStatus = asset.current_project_id ? "IN_USE" : "AVAILABLE";
    const nextStatus = String(payload.nextStatus || defaultStatus).toUpperCase();
    if (!["AVAILABLE", "IN_USE", "RETIRED"].includes(nextStatus)) {
      const error = new Error("Trạng thái tài sản sau bảo trì không hợp lệ.");
      error.statusCode = 400;
      throw error;
    }
    if (nextStatus === "IN_USE" && !asset.current_project_id) {
      const error = new Error("Tài sản chưa gắn dự án nên không thể chuyển sang trạng thái đang sử dụng.");
      error.statusCode = 400;
      throw error;
    }
    const repairCost = payload.repairCost === undefined || payload.repairCost === ""
      ? null
      : Number(payload.repairCost);
    if (repairCost !== null && (!Number.isFinite(repairCost) || repairCost < 0)) {
      const error = new Error("Chi phí sửa chữa không hợp lệ.");
      error.statusCode = 400;
      throw error;
    }
    const tickets = await client.query(
      `UPDATE asset_maintenance_tickets
          SET status = 'RESOLVED',
              returned_at = NOW(),
              repair_cost = COALESCE($2::numeric, repair_cost),
              resolution_note = $3
        WHERE asset_id = $1
          AND status IN ('OPEN', 'IN_PROGRESS')
        RETURNING id`,
      [assetId, repairCost, reason],
    );
    const nextHolderType = nextStatus === "IN_USE" ? "PROJECT" : "WAREHOUSE";
    const nextProjectId = nextStatus === "IN_USE" ? asset.current_project_id : null;
    const nextLocation = String(payload.location || "").trim()
      || (nextHolderType === "WAREHOUSE" ? "Kho tài sản phòng" : asset.location || "");
    const updated = await client.query(
      `UPDATE assets
          SET status = $2,
              current_holder_type = $3,
              current_project_id = $4,
              location = $5,
              updated_at = NOW()
        WHERE id = $1
        RETURNING *`,
      [assetId, nextStatus, nextHolderType, nextProjectId, nextLocation],
    );
    await insertAssetLog(client, assetId, asset.status, nextStatus, reason, "MAINTENANCE_RESOLVED", tickets.rows[0]?.id || "");
    await client.query("COMMIT");
    return {
      asset: toApiAsset(updated.rows[0]),
      resolvedTicketCount: tickets.rowCount,
      status: nextStatus,
      reason,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function getAssetDashboard() {
  const [assetCounts, externalCounts, pendingShipments, externalCostRows, holidaySet] = await Promise.all([
    pool.query("SELECT status, COUNT(*)::int AS count FROM assets GROUP BY status"),
    pool.query("SELECT status, SUM(quantity)::int AS count FROM project_external_equipment GROUP BY status"),
    pool.query("SELECT COUNT(*)::int AS count FROM asset_shipments WHERE status IN ('DRAFT', 'DISPATCHED')"),
    pool.query("SELECT * FROM project_external_equipment"),
    getNonWorkingDaySet(),
  ]);
  const assetsByStatus = Object.fromEntries(assetCounts.rows.map((row) => [row.status, Number(row.count)]));
  const externalByStatus = Object.fromEntries(externalCounts.rows.map((row) => [row.status, Number(row.count)]));
  return {
    totalAssets: Object.values(assetsByStatus).reduce((sum, value) => sum + value, 0),
    assetsByStatus,
    externalByStatus,
    pendingShipments: Number(pendingShipments.rows[0]?.count || 0),
    activeExternalCost: externalCostRows.rows.reduce((sum, row) => sum + calculateExternalBilling(row, holidaySet).accruedCost, 0),
  };
}

async function buildAssetRecommendations(projectId = "") {
  const [assets, externalEquipment, shipments] = await Promise.all([
    listAssets(projectId ? { projectId } : {}),
    listExternalEquipment(projectId),
    pool.query(
      `SELECT s.*, p.name AS project_name
       FROM asset_shipments s
       LEFT JOIN projects p ON p.id = s.project_id
       WHERE ($1::uuid IS NULL OR s.project_id = $1::uuid)
       ORDER BY s.created_at DESC`,
      [projectId || null],
    ),
  ]);
  const recommendations = [];
  assets.forEach((asset) => {
    if (asset.status === "BROKEN" || asset.status === "REPAIR") {
      recommendations.push({
        severity: "HIGH",
        category: "COMPANY_ASSET_DAMAGE",
        projectId: asset.currentProjectId,
        equipmentSource: "COMPANY_ASSET",
        equipmentId: asset.id,
        evidence: `${asset.assetCode} - ${asset.name} đang ở trạng thái ${assetStatusLabel(asset.status)}.`,
        recommendation: "Cần xử lý bảo trì hoặc điều chuyển thiết bị thay thế để không ảnh hưởng tiến độ.",
        suggestedAction: "OPEN_MAINTENANCE",
        createdAt: new Date().toISOString(),
      });
    }
    if (isDueSoon(asset.warrantyUntil, 30)) {
      recommendations.push({
        severity: "MEDIUM",
        category: "COMPANY_ASSET_WARRANTY",
        projectId: asset.currentProjectId,
        equipmentSource: "COMPANY_ASSET",
        equipmentId: asset.id,
        evidence: `${asset.assetCode} hết bảo hành vào ${asset.warrantyUntil}.`,
        recommendation: "Nên kiểm tra tình trạng và chốt phương án bảo trì trước khi hết bảo hành.",
        suggestedAction: "CHECK_WARRANTY",
        createdAt: new Date().toISOString(),
      });
    }
  });
  externalEquipment.forEach((item) => {
    if (isOverdue(item.expectedReturnDate) && !item.actualReturnDate && !["RETURNED", "CONVERTED", "CANCELLED"].includes(item.status)) {
      recommendations.push({
        severity: "HIGH",
        category: "EXTERNAL_OVERDUE",
        projectId: item.projectId,
        equipmentSource: "EXTERNAL",
        equipmentId: item.id,
        evidence: `${item.temporaryCode} đã quá hạn trả từ ${item.expectedReturnDate}.`,
        recommendation: "Cần liên hệ đơn vị cung cấp để gia hạn hoặc lập biên bản trả thiết bị.",
        suggestedAction: "RETURN_OR_EXTEND",
        createdAt: new Date().toISOString(),
      });
    } else if (isDueSoon(item.expectedReturnDate, 7) && !item.actualReturnDate) {
      recommendations.push({
        severity: "MEDIUM",
        category: "EXTERNAL_RETURN_SOON",
        projectId: item.projectId,
        equipmentSource: "EXTERNAL",
        equipmentId: item.id,
        evidence: `${item.temporaryCode} sắp đến hạn trả ${item.expectedReturnDate}.`,
        recommendation: "Nên xác nhận nhu cầu tiếp tục sử dụng, gia hạn hoặc thay bằng tài sản công ty đang sẵn sàng.",
        suggestedAction: "REVIEW_EXTERNAL",
        createdAt: new Date().toISOString(),
      });
    }
    if (!item.documentUrl && !item.imageUrl) {
      recommendations.push({
        severity: "LOW",
        category: "EXTERNAL_MISSING_DOCUMENT",
        projectId: item.projectId,
        equipmentSource: "EXTERNAL",
        equipmentId: item.id,
        evidence: `${item.temporaryCode} chưa có hồ sơ/biên bản đính kèm.`,
        recommendation: "Cần bổ sung hợp đồng, biên bản bàn giao hoặc ảnh hiện trạng.",
        suggestedAction: "UPLOAD_DOCUMENT",
        createdAt: new Date().toISOString(),
      });
    }
  });
  shipments.rows.forEach((shipment) => {
    const pendingItems = (shipment.items || []).filter((item) => !item.receivedFlag).length;
    if (["DISPATCHED", "RECEIVED_PARTIAL"].includes(shipment.status) && pendingItems > 0 && shipment.dispatched_at) {
      const hours = (Date.now() - new Date(shipment.dispatched_at).getTime()) / 3600000;
      if (hours > 24) {
        recommendations.push({
          severity: "HIGH",
          category: "SHIPMENT_PENDING_RECEIVE",
          projectId: shipment.project_id,
          equipmentSource: "COMPANY_ASSET",
          equipmentId: shipment.id,
          evidence: `${shipment.shipment_code} đã xuất hơn 24 giờ, còn ${pendingItems} thiết bị chưa xác nhận nhận.`,
          recommendation: "PM/Leader cần xác nhận nhận thiết bị hoặc Admin kiểm tra lại luồng điều chuyển.",
          suggestedAction: "CONFIRM_RECEIVE",
          createdAt: new Date().toISOString(),
        });
      }
    }
  });
  return recommendations;
}

function validateStaff(payload) {
  const requiredError = validateRequiredFields(payload, [
    ["employeeCode", "Vui lòng nhập mã nhân viên."],
    ["fullName", "Vui lòng nhập họ và tên nhân sự."],
    ["startDate", "Vui lòng nhập ngày bắt đầu tham gia."],
  ]);
  if (requiredError) return requiredError;
  if (payload.endDate && new Date(payload.startDate) > new Date(payload.endDate)) {
    return "Ngày kết thúc nhân sự phải sau hoặc bằng ngày bắt đầu";
  }
  return "";
}

function validateAttendance(payload) {
  const requiredError = validateRequiredFields(payload, [
    ["employeeCode", "Vui lòng chọn hoặc nhập mã nhân viên."],
    ["fullName", "Vui lòng nhập họ và tên nhân sự."],
    ["workDate", "Vui lòng nhập ngày chấm công."],
    ["attendanceType", "Vui lòng chọn loại chấm công."],
  ]);
  if (requiredError) return requiredError;
  const allowedTypes = ["NS", "CC", "NS.OT", "CC.OT"];
  if (!allowedTypes.includes(payload.attendanceType)) return "Loại chấm công không hợp lệ";
  const hours = Number(payload.workHours || 0);
  if (!Number.isFinite(hours) || hours <= 0) return "Số giờ chấm công phải lớn hơn 0";
  const quantity = Number(payload.quantity || 0);
  if (!Number.isFinite(quantity) || quantity < 0) return "Khối lượng hoàn thành không hợp lệ";
  if (payload.attendanceType.startsWith("NS") && quantity <= 0) {
    return "Loại NS/NS.OT cần nhập khối lượng hoàn thành. Nếu chỉ chấm 8 giờ, chọn CC";
  }
  return "";
}

function attendanceTaskMatchScore(workName, task = {}) {
  const lookup = normalizeLookup(workName).replace(/[^a-z0-9]+/g, " ").trim();
  if (!lookup) return 0;
  const lookupTokens = new Set(lookup.split(/\s+/).filter(Boolean));
  const candidateValues = [task.work_type, task.work_content]
    .map((value) => normalizeLookup(value).replace(/[^a-z0-9]+/g, " ").trim())
    .filter(Boolean);
  let best = 0;
  for (const candidate of candidateValues) {
    if (candidate === lookup) best = Math.max(best, 100);
    const distinctLookupTokens = [...lookupTokens];
    const candidateTokens = new Set(candidate.split(/\s+/).filter(Boolean));
    if (distinctLookupTokens.length >= 2 && distinctLookupTokens.every((token) => candidateTokens.has(token))) {
      best = Math.max(best, 80 + distinctLookupTokens.length);
    }
    // Tracklist cũ thường lưu "Scan A4 - Scan tài liệu A4", còn WBS mới chỉ
    // có "Scan A4". Nếu toàn bộ token của tên WBS nằm trong tên chấm công thì
    // vẫn là một khớp hợp lệ; kết quả đồng điểm giữa hai WBS vẫn bị loại ở dưới.
    const distinctCandidateTokens = [...candidateTokens];
    if (distinctCandidateTokens.length >= 2 && distinctCandidateTokens.every((token) => lookupTokens.has(token))) {
      best = Math.max(best, 80 + distinctCandidateTokens.length);
    }
  }
  return best;
}

async function resolveAttendanceTask(projectId, payload = {}) {
  if (payload.workTaskId || payload.work_task_id || !String(payload.workName || payload.work_name || "").trim()) return payload;
  // Cho phép khớp cả đầu việc NGOÀI.
  //
  // Trước đây chỉ khớp đầu việc tính điểm, nên công gỡ ghim / giao nhận /
  // hỗ trợ nhập vào luôn để trống đầu việc — không gom được giá thành theo
  // khâu, và cứ mỗi lần dán Excel là lại phát sinh dòng treo. Đầu việc ngoài
  // có trọng số 0 nên gắn vào KHÔNG ảnh hưởng tiến độ.
  // Vẫn loại 'rework' vì việc làm lại do hệ thống tự sinh, không nên hút công
  // theo tên.
  const result = await pool.query(
    `SELECT id, work_type, work_content
       FROM project_tasks
      WHERE project_id = $1
        AND COALESCE(task_kind, 'normal') <> 'rework'
        AND status <> 'cancelled'`,
    [projectId],
  );
  const ranked = result.rows
    .map((task) => ({ task, score: attendanceTaskMatchScore(payload.workName || payload.work_name, task) }))
    .filter((item) => item.score >= 80)
    .sort((a, b) => b.score - a.score);
  if (!ranked.length || (ranked[1] && ranked[1].score === ranked[0].score)) return payload;
  return { ...payload, workTaskId: ranked[0].task.id };
}

/**
 * Gắn lại các dòng chấm công được nhập trước khi WBS tồn tại.
 *
 * Chỉ cập nhật khi một tên chấm công có đúng một WBS đạt điểm cao nhất. Tên
 * không khớp hoặc đồng điểm được giữ nguyên để người dùng xử lý, tuyệt đối
 * không đoán bừa sang một đầu việc khác.
 */
async function backfillAttendanceTaskLinks(projectId) {
  const [taskResult, nameResult] = await Promise.all([
    pool.query(
      `SELECT id, work_type, work_content, task_kind
         FROM project_tasks
        WHERE project_id = $1
          AND COALESCE(task_kind, 'normal') <> 'rework'
          AND status <> 'cancelled'`,
      [projectId],
    ),
    pool.query(
      `SELECT work_name, COUNT(*)::int AS rows
         FROM attendance_entries
        WHERE project_id = $1
          AND work_task_id IS NULL
          AND trim(COALESCE(work_name, '')) <> ''
        GROUP BY work_name
        ORDER BY work_name`,
      [projectId],
    ),
  ]);
  const linked = [];
  const unmatched = [];
  const taskIds = new Set();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const group of nameResult.rows) {
      const ranked = taskResult.rows
        .map((task) => ({ task, score: attendanceTaskMatchScore(group.work_name, task) }))
        .filter((item) => item.score >= 80)
        .sort((a, b) => b.score - a.score);
      if (!ranked.length || (ranked[1] && ranked[1].score === ranked[0].score)) {
        unmatched.push({ workName: group.work_name, rows: Number(group.rows || 0) });
        continue;
      }
      const result = await client.query(
        `UPDATE attendance_entries
            SET work_task_id = $3, updated_at = NOW()
          WHERE project_id = $1
            AND work_task_id IS NULL
            AND lower(trim(COALESCE(work_name, ''))) = lower(trim($2))
          RETURNING id`,
        [projectId, group.work_name, ranked[0].task.id],
      );
      if (!result.rowCount) continue;
      taskIds.add(ranked[0].task.id);
      linked.push({
        workName: group.work_name,
        taskId: ranked[0].task.id,
        taskName: ranked[0].task.work_content || ranked[0].task.work_type,
        rows: result.rowCount,
      });
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return {
    linkedRows: linked.reduce((sum, item) => sum + item.rows, 0),
    linked,
    unmatched,
    taskIds: [...taskIds],
  };
}

async function listProjectStaff(projectId) {
  const result = await pool.query("SELECT * FROM project_staff WHERE project_id = $1 ORDER BY status, full_name", [
    projectId,
  ]);
  return result.rows.map(toApiStaff);
}

function cleanText(value = "") {
  return String(value || "").trim();
}

function firstPresent(source = {}, keys = []) {
  for (const key of keys) {
    const value = source?.[key];
    if (value != null && String(value).trim() !== "") return value;
  }
  return "";
}

function normalizeHcnsPerson(row = {}) {
  return {
    employeeCode: cleanText(firstPresent(row, ["employeeCode", "employee_code", "code", "staffCode", "staff_code", "maNhanVien", "ma_nv"])),
    fullName: cleanText(firstPresent(row, ["fullName", "full_name", "name", "employeeName", "employee_name", "hoTen", "ho_ten"])),
    role: cleanText(firstPresent(row, ["role", "roleName", "role_name", "title", "position", "chucVu", "vaiTro"])),
    employeeType: cleanText(firstPresent(row, ["employeeType", "employee_type", "type", "loaiNhanSu"])),
    department: cleanText(firstPresent(row, ["department", "departmentName", "department_name", "boPhan", "phongBan"])),
    email: cleanText(firstPresent(row, ["email", "mail"])),
    phone: cleanText(firstPresent(row, ["phone", "mobile", "phoneNumber", "soDienThoai"])),
    startDate: dateText(firstPresent(row, ["startDate", "start_date", "fromDate", "from_date", "ngayBatDau"])),
    endDate: dateText(firstPresent(row, ["endDate", "end_date", "toDate", "to_date", "ngayKetThuc"])),
    isActive: row.isActive !== false && row.active !== false,
    resignDate: dateText(row.resignDate || row.resign_date),
  };
}

function normalizeAttendanceProjectRequest(row = {}) {
  const project = row.project && typeof row.project === "object" ? row.project : {};
  return normalizeHcnsProjectRequest({
    requestId: row.project?.code || row.projectCode || row.apiProjectCode || "",
    projectCode: row.project?.code || row.projectCode || row.apiProjectCode || "",
    projectName: row.project?.name || row.projectName || row.apiProjectName || "",
    siteLocation: row.siteAddress || row.resolvedAddress || row.site || "",
    operationStatus: "active",
    staff: [row],
    note: "Suy luận từ dữ liệu API chấm công/nhân sự HCNS",
  });
}

function normalizeHcnsProjectRequest(row = {}) {
  const investor = row.investor && typeof row.investor === "object" ? row.investor : {};
  const location = row.location && typeof row.location === "object" ? row.location : {};
  const rawLeaders = Array.isArray(row.leaders) ? row.leaders
    : Array.isArray(row.projectLeaders) ? row.projectLeaders
    : Array.isArray(row.leaderList) ? row.leaderList
    : [];
  const rawPersonnel = Array.isArray(row.personnel) ? row.personnel
    : Array.isArray(row.staff) ? row.staff
    : Array.isArray(row.members) ? row.members
    : Array.isArray(row.participants) ? row.participants
    : Array.isArray(row.projectStaff) ? row.projectStaff
    : [];
  const leaders = rawLeaders.map(normalizeHcnsPerson).filter((item) => item.employeeCode || item.fullName);
  const personnel = rawPersonnel.map(normalizeHcnsPerson).filter((item) => item.employeeCode || item.fullName);
  return {
    requestId: cleanText(firstPresent(row, ["requestId", "request_id", "id", "code", "requestCode", "request_code"])),
    projectCode: cleanText(firstPresent(row, ["projectCode", "project_code", "code", "maDuAn", "ma_du_an"])),
    projectName: cleanText(firstPresent(row, ["projectName", "project_name", "name", "tenDuAn", "ten_du_an"])),
    investorName: cleanText(firstPresent(row, ["investorName", "investor_name", "customerName", "customer_name", "clientName", "client_name", "cdt", "chuDauTu"])) || cleanText(firstPresent(investor, ["name", "fullName", "ten"])),
    siteLocation: cleanText(firstPresent(row, ["siteLocation", "site_location", "location", "address", "projectLocation", "project_location", "viTri", "diaDiem"])) || cleanText(firstPresent(location, ["address", "name", "fullAddress"])),
    operationStatus: cleanText(firstPresent(row, ["operationStatus", "operation_status", "status", "projectStatus", "project_status", "trangThai"])),
    startDate: dateText(firstPresent(row, ["startDate", "start_date", "fromDate", "from_date", "plannedStartDate", "planned_start_date", "ngayBatDau"])),
    endDate: dateText(firstPresent(row, ["endDate", "end_date", "toDate", "to_date", "plannedEndDate", "planned_end_date", "ngayKetThuc"])),
    note: cleanText(firstPresent(row, ["note", "notes", "description", "ghiChu", "ghi_chu"])),
    requestedAt: firstPresent(row, ["requestedAt", "requested_at", "createdAt", "created_at"]),
    approvedAt: firstPresent(row, ["approvedAt", "approved_at"]),
    updatedAt: firstPresent(row, ["updatedAt", "updated_at"]),
    leaders,
    personnel,
    raw: row,
  };
}

async function enrichHcnsProjectRequestLeaders(rows = []) {
  const leaderUsers = await pool.query(
    `SELECT employee_code, full_name
       FROM identity_users
      WHERE status = 'active'`,
  );
  const byCode = new Map(leaderUsers.rows
    .filter((user) => cleanText(user.employee_code))
    .map((user) => [cleanText(user.employee_code).toLowerCase(), user]));
  return rows.map((row) => {
    const matched = [];
    const seen = new Set();
    for (const person of [...(row.leaders || []), ...(row.personnel || [])]) {
      if (!isCompanyEmployee(person)) continue;
      const user = byCode.get(cleanText(person.employeeCode).toLowerCase());
      if (!user) continue;
      const key = cleanText(user.employee_code).toLowerCase() || normalizeLookup(user.full_name);
      if (seen.has(key)) continue;
      seen.add(key);
      matched.push({
        ...person,
        employeeCode: cleanText(user.employee_code),
        fullName: cleanText(user.full_name),
        role: person.role,
        matchedProjectRole: "project-leader",
      });
    }
    return { ...row, leaders: matched };
  });
}

function normalizeApiAttendanceRow(row = {}) {
  const project = row.project && typeof row.project === "object" ? row.project : {};
  return {
    attendanceCode: cleanText(row.attendanceCode),
    employeeCode: cleanText(row.employeeCode),
    fullName: cleanText(row.fullName),
    project: {
      code: cleanText(project.code),
      name: cleanText(project.name),
    },
    date: dateText(row.date),
    checkIn: cleanText(row.checkIn),
    checkOut: cleanText(row.checkOut),
    status: cleanText(row.status),
    email: cleanText(row.email),
    phone: cleanText(row.phone),
    role: cleanText(row.role),
    employeeType: cleanText(row.employeeType),
    department: cleanText(row.department),
    resignDate: dateText(row.resignDate),
    startDate: dateText(row.startDate),
    isActive: row.isActive !== false,
    hoursWorked: Number(row.hoursWorked || 0),
    resolvedAddress: cleanText(row.resolvedAddress),
    isOt: Boolean(row.isOt),
    site: cleanText(row.site),
    siteAddress: cleanText(row.siteAddress),
  };
}

/**
 * Lấy công của Leader từ API chấm công và gán vào đầu việc "Leader".
 *
 * Leader thường không được chấm công vào dự án như cộng tác viên: người ta chấm
 * cho anh em làm sản lượng, còn Leader thì "coi như đương nhiên có mặt". Hệ quả
 * là dòng Leader trong dự toán luôn hiện 0 công, trông như chưa chạy, trong khi
 * anh ấy vẫn đi làm đủ và tiền lương vẫn phải trả.
 *
 * Hàm này đọc chính dữ liệu chấm công API (nguồn mà hệ thống vẫn dùng để đồng bộ
 * nhân sự), lọc đúng người đang giữ vai Leader, rồi tạo dòng công gắn vào đầu
 * việc ngoài "Leader" — trọng số 0 nên không ảnh hưởng tiến độ, chỉ để gom đủ
 * chi phí và biết Leader đã dùng bao nhiêu ngày công so với dự toán.
 */
async function syncLeaderAttendanceFromCheckin(projectId, options = {}, actor = null) {
  const project = await getProjectRow(projectId);
  if (!project) return { error: "Không tìm thấy dự án" };

  const leaderName = String(project.leader || "").trim();
  if (!leaderName) return { error: "Dự án chưa khai Leader nên không xác định được lấy công của ai" };

  // Mã nhân viên nằm trong ngoặc của trường leader, ví dụ "Bùi Hải Đăng (NV039)".
  const codeMatch = leaderName.match(/\(([^)]+)\)\s*$/);
  const leaderCode = String(options.employeeCode || codeMatch?.[1] || "").trim();
  const leaderPlainName = leaderName.replace(/\s*\([^)]*\)\s*$/, "").trim();
  if (!leaderCode) return { error: `Không đọc được mã nhân viên từ "${leaderName}". Ghi dạng "Họ tên (MÃ)" hoặc truyền employeeCode.` };

  const leaderTask = await pool.query(
    `SELECT id FROM project_tasks
      WHERE project_id = $1 AND COALESCE(task_kind,'normal') = 'external'
        AND (work_content ILIKE 'leader' OR work_type ILIKE 'leader')
      LIMIT 1`,
    [projectId],
  );
  if (!leaderTask.rowCount) {
    return { error: 'Chưa có đầu việc ngoài tên "Leader" để gắn công. Tạo đầu việc đó trước (trọng số 0).' };
  }
  const leaderTaskId = leaderTask.rows[0].id;

  const fromDate = dateText(options.fromDate) || dateText(project.leader_start_date) || dateText(project.start_date);
  const toDate = dateText(options.toDate) || todayInVietnam();
  if (!fromDate || !toDate || fromDate > toDate) return { error: "Khoảng ngày không hợp lệ" };

  const search = new URLSearchParams({ from: fromDate, to: toDate, limit: "500" });
  let apiResult;
  try {
    apiResult = await fetchCheckinAttendance(project, search);
  } catch (error) {
    return { error: error.message, statusCode: error.statusCode || 502 };
  }

  const matches = (apiResult.rows || []).filter((row) => {
    if (leaderCode && row.employeeCode) return String(row.employeeCode).trim().toUpperCase() === leaderCode.toUpperCase();
    return normalizeLookup(row.fullName) === normalizeLookup(leaderPlainName);
  });

  const holidaySet = await getNonWorkingDaySet();
  const existing = await pool.query(
    "SELECT work_date, id, work_hours FROM attendance_entries WHERE project_id = $1 AND employee_code = $2",
    [projectId, leaderCode],
  );
  const existingByDate = new Map(existing.rows.map((row) => [dateText(row.work_date), row]));

  const created = [];
  const updated = [];
  const skipped = [];
  for (const row of matches) {
    const workDate = dateText(row.date);
    if (!workDate) continue;
    // Bỏ ngày nghỉ và Chủ nhật trừ khi API ghi nhận có giờ làm thật.
    const hours = Number(row.hoursWorked || 0);
    const isRestDay = holidaySet.has(workDate) || utcDate(workDate).getUTCDay() === 0;
    if (hours <= 0) { skipped.push({ workDate, reason: "API chưa có giờ làm (chưa check-out)" }); continue; }
    if (isRestDay && hours <= 0) { skipped.push({ workDate, reason: "ngày nghỉ" }); continue; }

    const prior = existingByDate.get(workDate);
    if (prior) {
      if (Math.abs(Number(prior.work_hours || 0) - hours) < 0.01) { skipped.push({ workDate, reason: "đã có, không đổi" }); continue; }
      await pool.query(
        "UPDATE attendance_entries SET work_hours = $2, api_hours = $2, updated_at = NOW() WHERE id = $1",
        [prior.id, hours],
      );
      updated.push({ workDate, hours });
      continue;
    }
    await pool.query(
      `INSERT INTO attendance_entries (
         id, project_id, employee_code, full_name, work_date, task_slot, work_hours, attendance_type,
         work_task_id, work_name, quantity, check_result, is_valid, source, note, api_hours, api_check_status
       ) VALUES ($1,$2,$3,$4,$5,1,$6,'CC',$7,'Leader',0,'OK',TRUE,'attendance',$8,$6,'')`,
      [randomUUID(), projectId, leaderCode, leaderPlainName || leaderName, workDate, hours, leaderTaskId,
       "Tự lấy từ API chấm công theo vai Leader"],
    );
    created.push({ workDate, hours });
  }

  const totalHours = [...created, ...updated].reduce((sum, item) => sum + item.hours, 0);
  await logAudit({
    actor,
    action: "project.leader-attendance.sync",
    entityType: "attendance_entries",
    entityId: leaderTaskId,
    projectId,
    details: {
      leader: leaderName, employeeCode: leaderCode, fromDate, toDate,
      created: created.length, updated: updated.length, skipped: skipped.length,
      manDays: Number((totalHours / 8).toFixed(2)),
    },
  });

  return {
    leader: leaderName,
    employeeCode: leaderCode,
    fromDate,
    toDate,
    apiRowCount: (apiResult.rows || []).length,
    matchedRowCount: matches.length,
    created,
    updated,
    skipped,
    manDaysAdded: Number((totalHours / 8).toFixed(2)),
  };
}

/** Bảng công Leader để xuất Excel — gộp cả nguồn API lẫn nguồn nhập tay. */
async function getLeaderAttendanceReport(projectId, { fromDate = "", toDate = "" } = {}) {
  const project = await getProjectRow(projectId);
  if (!project) return null;
  const leaderName = String(project.leader || "").trim();
  const codeMatch = leaderName.match(/\(([^)]+)\)\s*$/);
  const leaderCode = codeMatch?.[1] || "";

  const params = [projectId, leaderCode];
  const clauses = ["a.project_id = $1", "a.employee_code = $2"];
  if (fromDate) { params.push(fromDate); clauses.push(`a.work_date >= $${params.length}`); }
  if (toDate) { params.push(toDate); clauses.push(`a.work_date <= $${params.length}`); }

  const rows = (await pool.query(
    `SELECT a.work_date, a.work_hours, a.attendance_type, a.api_hours, a.note,
            a.pm_approval_status, COALESCE(t.work_content, t.work_type, '') AS task_name
       FROM attendance_entries a
       LEFT JOIN project_tasks t ON t.id = a.work_task_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY a.work_date`,
    params,
  )).rows;

  const totalHours = rows.reduce((sum, row) => sum + Number(row.work_hours || 0), 0);
  const manDays = totalHours / 8;
  const rate = Number(project.daily_rate || 0);

  // Dự toán cho riêng dòng Leader, nếu có khai trong bảng chi phí.
  const estimate = (await pool.query(
    `SELECT payload FROM project_estimate_rows
      WHERE project_id = $1 AND payload->>'level' = 'item'
        AND LOWER(content) LIKE '%leader%'
      LIMIT 1`,
    [projectId],
  ).catch(() => ({ rows: [] }))).rows[0];
  let plannedManDays = 0;
  let unitPrice = rate;
  if (estimate?.payload) {
    plannedManDays = Number(estimate.payload.quantity || 0) * Number(estimate.payload.days || 0);
    unitPrice = Number(estimate.payload.unitPrice || rate) || rate;
  }

  return {
    projectId,
    projectCode: project.project_code || "",
    projectName: project.name || "",
    leader: leaderName,
    employeeCode: leaderCode,
    leaderStartDate: dateText(project.leader_start_date),
    leaderEndDate: dateText(project.leader_end_date),
    fromDate, toDate,
    rows: rows.map((row) => ({
      workDate: dateText(row.work_date),
      workHours: Number(row.work_hours || 0),
      manDays: Number((Number(row.work_hours || 0) / 8).toFixed(4)),
      attendanceType: row.attendance_type || "",
      apiHours: row.api_hours === null ? null : Number(row.api_hours),
      taskName: row.task_name || "",
      approvalStatus: row.pm_approval_status || "",
      note: row.note || "",
    })),
    totalHours: Number(totalHours.toFixed(2)),
    manDays: Number(manDays.toFixed(2)),
    unitPrice,
    amount: Math.round(manDays * unitPrice),
    plannedManDays: Number(plannedManDays.toFixed(2)),
    plannedAmount: Math.round(plannedManDays * unitPrice),
    consumedShare: plannedManDays > 0 ? Number((manDays / plannedManDays * 100).toFixed(1)) : null,
  };
}

async function sendLeaderAttendanceExport(res, projectId, searchParams = new URLSearchParams()) {
  const report = await getLeaderAttendanceReport(projectId, {
    fromDate: searchParams.get("from") || searchParams.get("fromDate") || "",
    toDate: searchParams.get("to") || searchParams.get("toDate") || "",
  });
  if (!report) { sendJson(res, 404, { error: "Không tìm thấy dự án" }); return; }

  const info = [
    ["BẢNG CÔNG LEADER"],
    [],
    ["Dự án", `${report.projectCode} — ${report.projectName}`],
    ["Leader", report.leader],
    ["Mã nhân viên", report.employeeCode],
    ["Thời gian tham gia", `${report.leaderStartDate || "—"} → ${report.leaderEndDate || "—"}`],
    ["Kỳ xuất", `${report.fromDate || "từ đầu"} → ${report.toDate || "đến nay"}`],
    [],
    ["Tổng giờ làm", report.totalHours],
    ["Tổng ngày công", report.manDays],
    ["Đơn giá ngày công", report.unitPrice],
    ["Thành tiền", report.amount],
    ["Ngày công theo dự toán", report.plannedManDays || "chưa khai"],
    ["Đã dùng", report.consumedShare === null ? "chưa đối chiếu được" : `${report.consumedShare}%`],
  ];
  const detail = [
    ["Ngày", "Giờ làm", "Ngày công", "Loại công", "Giờ theo API", "Gắn đầu việc", "Duyệt", "Ghi chú"],
    ...report.rows.map((row) => [
      row.workDate, row.workHours, row.manDays, row.attendanceType,
      row.apiHours === null ? "" : row.apiHours, row.taskName,
      row.approvalStatus === "pm_approved" ? "Đã duyệt" : row.approvalStatus === "rejected" ? "Bị từ chối" : "Chờ duyệt",
      row.note,
    ]),
    [],
    ["TỔNG", report.totalHours, report.manDays, "", "", "", "", ""],
  ];
  sendXlsx(res, `cong-leader-${report.projectCode || projectId}.xlsx`, [
    { name: "Tổng hợp", rows: info },
    { name: "Chi tiết theo ngày", rows: detail },
  ]);
}

function checkinDateWindow(searchParams) {
  const today = todayInVietnam();
  const date = searchParams.get("date") || "";
  const from = searchParams.get("from") || "";
  const to = searchParams.get("to") || "";
  if (from && to) return { from, to };
  if (date) return { date };
  return { date: today };
}

async function fetchProjectsFromCheckinAttendance(searchParams = new URLSearchParams()) {
  if (!checkinApiKey) throw new Error("Chưa cấu hình CHECKIN_API_KEY cho project-service");
  const query = new URLSearchParams();
  const window = checkinDateWindow(searchParams);
  Object.entries(window).forEach(([key, value]) => { if (value) query.set(key, value); });
  const keyword = normalizeLookup(searchParams.get("keyword") || "");
  query.set("page", searchParams.get("page") || "1");
  query.set("limit", String(Math.min(parsePositiveInt(searchParams.get("limit"), 500, 500), 500)));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    let response;
    try {
      response = await fetch(`${checkinApiUrl}?${query.toString()}`, {
        headers: { "X-API-Key": checkinApiKey },
        signal: controller.signal,
      });
    } catch (error) {
      const detail = error?.name === "AbortError" ? "quá thời gian chờ 15 giây" : (error?.cause?.code || error?.message || "không kết nối được");
      const upstreamError = new Error(`Không kết nối được API chấm công/nhân sự HCNS (${detail}).`);
      upstreamError.statusCode = 502;
      throw upstreamError;
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const upstreamError = new Error(body.error || body.message || `API chấm công/nhân sự HCNS trả lỗi ${response.status}`);
      upstreamError.statusCode = response.status >= 500 ? 502 : response.status;
      throw upstreamError;
    }
    const sourceRows = Array.isArray(body.data) ? body.data.map(normalizeApiAttendanceRow) : [];
    const byProject = new Map();
    sourceRows.forEach((row) => {
      const code = cleanText(row.project?.code || row.apiProjectCode || "");
      const name = cleanText(row.project?.name || row.apiProjectName || "");
      if (!code && !name) return;
      const haystack = normalizeLookup(`${code} ${name}`);
      if (keyword && !haystack.includes(keyword)) return;
      const key = code || normalizeLookup(name);
      const current = byProject.get(key) || {
        requestId: code || key,
        projectCode: code,
        projectName: name,
        investorName: "",
        siteLocation: cleanText(row.siteAddress || row.resolvedAddress || row.site || ""),
        operationStatus: "active",
        startDate: row.date || "",
        endDate: row.date || "",
        note: "Suy luận từ dữ liệu API chấm công/nhân sự HCNS",
        requestedAt: "",
        approvedAt: "",
        updatedAt: body.generatedAt || new Date().toISOString(),
        leaders: [],
        personnel: [],
        raw: { source: "checkin-attendance", sample: row },
      };
      current.projectCode ||= code;
      current.projectName ||= name;
      current.siteLocation ||= cleanText(row.siteAddress || row.resolvedAddress || row.site || "");
      if (row.date && (!current.startDate || row.date < current.startDate)) current.startDate = row.date;
      if (row.date && (!current.endDate || row.date > current.endDate)) current.endDate = row.date;
      const person = normalizeHcnsPerson(row);
      if ((person.employeeCode || person.fullName) && !current.personnel.some((p) => (p.employeeCode && p.employeeCode === person.employeeCode) || (!p.employeeCode && normalizeLookup(p.fullName) === normalizeLookup(person.fullName)))) {
        current.personnel.push(person);
      }
      byProject.set(key, current);
    });
    const rows = await enrichHcnsProjectRequestLeaders(
      [...byProject.values()].sort((a, b) => String(a.projectCode || a.projectName).localeCompare(String(b.projectCode || b.projectName), "vi")),
    );
    return {
      source: "checkin-attendance",
      query: Object.fromEntries(query.entries()),
      rows,
      pagination: body.pagination || { page: Number(query.get("page")), limit: Number(query.get("limit")), total: rows.length },
      generatedAt: body.generatedAt || new Date().toISOString(),
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchHcnsProjectRequests(searchParams = new URLSearchParams()) {
  if (String(searchParams.get("source") || "").toLowerCase() === "checkin") {
    return fetchProjectsFromCheckinAttendance(searchParams);
  }
  if (!hcnsProjectRequestApiUrl) return fetchProjectsFromCheckinAttendance(searchParams);
  if (!hcnsProjectRequestApiKey) throw new Error("Chưa cấu hình HCNS_PROJECT_REQUEST_API_KEY cho project-service");
  const query = new URLSearchParams();
  ["status", "from", "to", "keyword", "projectCode", "projectName", "requestId"].forEach((key) => {
    const value = String(searchParams.get(key) || "").trim();
    if (value) query.set(key, value);
  });
  query.set("page", searchParams.get("page") || "1");
  query.set("limit", String(Math.min(parsePositiveInt(searchParams.get("limit"), 100, 500), 500)));

  const separator = hcnsProjectRequestApiUrl.includes("?") ? "&" : "?";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    let response;
    try {
      response = await fetch(`${hcnsProjectRequestApiUrl}${separator}${query.toString()}`, {
        headers: { "X-API-Key": hcnsProjectRequestApiKey },
        signal: controller.signal,
      });
    } catch (error) {
      const detail = error?.name === "AbortError" ? "quá thời gian chờ 15 giây" : (error?.cause?.code || error?.message || "không kết nối được");
      const upstreamError = new Error(`Không kết nối được API request dự án HCNS (${detail}). Vui lòng kiểm tra HCNS_PROJECT_REQUEST_API_URL.`);
      upstreamError.statusCode = 502;
      throw upstreamError;
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      if ([404, 405].includes(response.status)) {
        return fetchProjectsFromCheckinAttendance(searchParams);
      }
      const upstreamError = new Error(body.error || body.message || `API request dự án HCNS trả lỗi ${response.status}`);
      upstreamError.statusCode = response.status >= 500 ? 502 : response.status;
      throw upstreamError;
    }
    const sourceRows = Array.isArray(body.data) ? body.data
      : Array.isArray(body.rows) ? body.rows
      : Array.isArray(body.items) ? body.items
      : [];
    const rows = await enrichHcnsProjectRequestLeaders(
      sourceRows.map(normalizeHcnsProjectRequest).filter((row) => row.projectCode || row.projectName || row.requestId),
    );
    return {
      query: Object.fromEntries(query.entries()),
      rows,
      pagination: body.pagination || body.paging || { page: Number(query.get("page")), limit: Number(query.get("limit")), total: rows.length },
      generatedAt: body.generatedAt || body.generated_at || new Date().toISOString(),
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchCheckinAttendance(project, searchParams = new URLSearchParams()) {
  if (!checkinApiKey) throw new Error("Chưa cấu hình CHECKIN_API_KEY cho project-service");
  const query = new URLSearchParams();
  const window = checkinDateWindow(searchParams);
  Object.entries(window).forEach(([key, value]) => { if (value) query.set(key, value); });
  const allProjects = searchParams.get("scope") === "all";
  if (!allProjects) scopedAttendanceRows(project, []);
  const projectCode = allProjects ? "" : project.project_code;
  if (projectCode) query.set("projectCode", projectCode);
  query.set("page", searchParams.get("page") || "1");
  query.set("limit", String(Math.min(parsePositiveInt(searchParams.get("limit"), 500, 500), 500)));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    let response;
    try {
      response = await fetch(`${checkinApiUrl}?${query.toString()}`, {
        headers: { "X-API-Key": checkinApiKey },
        signal: controller.signal,
      });
    } catch (error) {
      const detail = error?.name === "AbortError" ? "quá thời gian chờ 15 giây" : (error?.cause?.code || error?.message || "không kết nối được");
      const upstreamError = new Error(`Không kết nối được API chấm công (${detail}). Vui lòng thử lại hoặc báo quản trị kiểm tra CHECKIN_API_URL.`);
      upstreamError.statusCode = 502;
      throw upstreamError;
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || body.message || `API chấm công trả lỗi ${response.status}`);
    const sourceRows = Array.isArray(body.data) ? body.data.map(normalizeApiAttendanceRow) : [];
    const rows = allProjects ? sourceRows : scopedAttendanceRows(project, sourceRows);
    return {
      projectId: project.id,
      projectCode: project.project_code || "",
      query: Object.fromEntries(query.entries()),
      rows,
      rejectedProjectRows: sourceRows.length - rows.length,
      staff: summarizeCheckinStaff(rows),
      pagination: body.pagination || { page: Number(query.get("page")), limit: Number(query.get("limit")), total: rows.length },
      generatedAt: body.generatedAt || new Date().toISOString(),
    };
  } finally {
    clearTimeout(timeout);
  }
}

function summarizeCheckinStaff(rows = []) {
  const byCode = new Map();
  rows.forEach((row) => {
    const key = row.employeeCode || normalizeLookup(row.fullName);
    if (!key) return;
    const current = byCode.get(key) || {
      employeeCode: row.employeeCode,
      fullName: row.fullName,
      email: row.email,
      phone: row.phone,
      role: row.role,
      employeeType: row.employeeType,
      department: row.department,
      resignDate: row.resignDate,
      startDate: row.startDate,
      isActive: row.isActive,
      site: row.site,
      siteAddress: row.siteAddress,
      resolvedAddress: row.resolvedAddress,
      apiProjectCode: row.project?.code || "",
      apiProjectName: row.project?.name || "",
      rows: 0,
      totalHours: 0,
      dates: [],
      raw: row,
    };
    current.rows += 1;
    current.totalHours += Number(row.hoursWorked || 0);
    if (row.date && !current.dates.includes(row.date)) current.dates.push(row.date);
    current.email ||= row.email;
    current.phone ||= row.phone;
    current.site ||= row.site;
    current.siteAddress ||= row.siteAddress;
    current.resolvedAddress ||= row.resolvedAddress;
    current.raw = { ...current.raw, ...row };
    byCode.set(key, current);
  });
  return [...byCode.values()].map((staff) => ({
    ...staff,
    totalHours: Number(staff.totalHours.toFixed(2)),
    dates: staff.dates.sort(),
  })).sort((a, b) => String(a.fullName || "").localeCompare(String(b.fullName || ""), "vi"));
}

function checkinStaffPayload(project, apiStaff, existingStaff = []) {
  const sameName = existingStaff.find((staff) => cleanText(staff.employee_code).toUpperCase() === cleanText(apiStaff.employeeCode).toUpperCase())
    || existingStaff.find((staff) => normalizeLookup(staff.full_name) === normalizeLookup(apiStaff.fullName));
  const legacyEmployeeCode = sameName && sameName.employee_code !== apiStaff.employeeCode ? sameName.employee_code : "";
  const noteParts = ["Đồng bộ từ API chấm công"];
  if (legacyEmployeeCode) noteParts.push(`Mã cũ: ${legacyEmployeeCode}`);
  return {
    id: legacyEmployeeCode ? randomUUID() : (sameName?.id || randomUUID()),
    employeeCode: apiStaff.employeeCode,
    externalEmployeeCode: apiStaff.employeeCode,
    legacyEmployeeCode,
    fullName: apiStaff.fullName,
    employeeType: apiStaff.employeeType || "",
    role: apiStaff.role || "member",
    externalRole: apiStaff.role || "",
    email: apiStaff.email || "",
    phone: apiStaff.phone || "",
    department: apiStaff.department || "",
    apiProjectCode: apiStaff.apiProjectCode || project.project_code || "",
    apiProjectName: apiStaff.apiProjectName || "",
    resignDate: apiStaff.resignDate || null,
    isActive: apiStaff.isActive !== false,
    site: apiStaff.site || "",
    siteAddress: apiStaff.siteAddress || "",
    resolvedAddress: apiStaff.resolvedAddress || "",
    checkinSyncedAt: new Date().toISOString(),
    checkinRaw: apiStaff.raw || {},
    hrProfile: sameName?.hr_profile || {},
    baseSalaryDay: Number(sameName?.base_salary_day || 0),
    startDate: apiStaff.startDate || dateText(project.start_date) || todayInVietnam(),
    endDate: apiStaff.resignDate || "",
    status: apiStaff.isActive === false ? "locked" : "active",
    note: noteParts.join(". "),
  };
}

async function syncCheckinStaff(projectId, searchParams = new URLSearchParams(), options = {}) {
  const project = await getProjectRow(projectId);
  if (!project) throw new Error("Không tìm thấy dự án");
  const scopedParams = new URLSearchParams(searchParams);
  scopedParams.delete("scope");
  scopedParams.delete("projectCode");
  scopedParams.set("limit", "500");
  const rows = [];
  let data;
  // Review every page before writing: page one alone is not a complete roster.
  for (let page = 1; page <= 100; page += 1) {
    scopedParams.set("page", String(page));
    data = await fetchCheckinAttendance(project, scopedParams);
    rows.push(...data.rows);
    const paging = data.pagination || {};
    const hasMore = paging.hasMore === true || Number(paging.totalPages || 0) > page || Number(paging.total || 0) > page * 500;
    if (!hasMore) break;
    if (page === 100) throw Object.assign(new Error("Nguồn nhân sự quá lớn; hãy thu hẹp khoảng ngày trước khi đồng bộ."), { statusCode: 400 });
  }
  const existing = await pool.query("SELECT * FROM project_staff WHERE project_id = $1", [projectId]);
  const candidates = staffSyncCandidates(project, summarizeCheckinStaff(rows), existing.rows);
  const result = { ...data, rows, staff: candidates, pagination: { total: rows.length, complete: true } };
  if (options.preview === true) return { ...result, preview: true, synced: [] };
  const selected = selectStaffForSync(candidates, options.employeeCodes);
  const synced = [];
  for (const staff of selected) {
    synced.push(await upsertProjectStaff(projectId, checkinStaffPayload(project, staff, existing.rows)));
  }
  const projectAccessSync = await projectMembership.syncHcns(project, rows);
  return { ...result, synced, projectAccessSync };
}

async function upsertProjectStaff(projectId, payload) {
  const id = payload.id || randomUUID();
  const existingResult = await pool.query(
    "SELECT project_salary_day, ot_rate_weekday, ot_rate_sunday FROM project_staff WHERE project_id = $1 AND employee_code = $2",
    [projectId, payload.employeeCode.trim()],
  );
  const existing = existingResult.rows[0];
  const legacyProjectSalaryDay = payload.projectSalaryDay === undefined
    ? Number(existing?.project_salary_day || 0)
    : Number(payload.projectSalaryDay || 0);
  const legacyOtRateWeekday = payload.otRateWeekday === undefined
    ? Number(existing?.ot_rate_weekday || 1.5)
    : Number(payload.otRateWeekday || 1.5);
  const legacyOtRateSunday = payload.otRateSunday === undefined
    ? Number(existing?.ot_rate_sunday || 2)
    : Number(payload.otRateSunday || 2);
  const result = await pool.query(
    `INSERT INTO project_staff (
       id, project_id, employee_code, full_name, employee_type, role, base_salary_day, project_salary_day,
       ot_rate_weekday, ot_rate_sunday, start_date, end_date, status, note,
       email, phone, department, external_employee_code, legacy_employee_code, external_role,
       api_project_code, api_project_name, resign_date, is_active, site, site_address,
       resolved_address, checkin_synced_at, checkin_raw, hr_profile
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
             $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30)
     ON CONFLICT (project_id, employee_code) DO UPDATE
     SET full_name = EXCLUDED.full_name,
         employee_type = EXCLUDED.employee_type,
         role = EXCLUDED.role,
         email = EXCLUDED.email,
         phone = EXCLUDED.phone,
         department = EXCLUDED.department,
         external_employee_code = EXCLUDED.external_employee_code,
         legacy_employee_code = COALESCE(NULLIF(EXCLUDED.legacy_employee_code, ''), project_staff.legacy_employee_code),
         external_role = EXCLUDED.external_role,
         api_project_code = EXCLUDED.api_project_code,
         api_project_name = EXCLUDED.api_project_name,
         resign_date = EXCLUDED.resign_date,
         is_active = EXCLUDED.is_active,
         site = EXCLUDED.site,
         site_address = EXCLUDED.site_address,
         resolved_address = EXCLUDED.resolved_address,
         checkin_synced_at = EXCLUDED.checkin_synced_at,
         checkin_raw = EXCLUDED.checkin_raw,
         hr_profile = EXCLUDED.hr_profile,
         base_salary_day = EXCLUDED.base_salary_day,
         project_salary_day = EXCLUDED.project_salary_day,
         ot_rate_weekday = EXCLUDED.ot_rate_weekday,
         ot_rate_sunday = EXCLUDED.ot_rate_sunday,
         start_date = EXCLUDED.start_date,
         end_date = EXCLUDED.end_date,
         status = EXCLUDED.status,
         note = EXCLUDED.note,
         updated_at = NOW()
     RETURNING *`,
    [
      id,
      projectId,
      payload.employeeCode.trim(),
      payload.fullName.trim(),
      payload.employeeType?.trim() || "",
      payload.role?.trim() || "member",
      Number(payload.baseSalaryDay || 0),
      legacyProjectSalaryDay,
      legacyOtRateWeekday,
      legacyOtRateSunday,
      payload.startDate,
      payload.endDate || null,
      payload.status || "active",
      payload.note || "",
      payload.email?.trim() || "",
      payload.phone?.trim() || "",
      payload.department?.trim() || "",
      payload.externalEmployeeCode?.trim() || "",
      payload.legacyEmployeeCode?.trim() || "",
      payload.externalRole?.trim() || "",
      payload.apiProjectCode?.trim() || "",
      payload.apiProjectName?.trim() || "",
      payload.resignDate || null,
      payload.isActive !== false,
      payload.site?.trim() || "",
      payload.siteAddress?.trim() || "",
      payload.resolvedAddress?.trim() || "",
      payload.checkinSyncedAt || null,
      JSON.stringify(payload.checkinRaw || {}),
      JSON.stringify(payload.hrProfile || {}),
    ],
  );
  await invalidateAllAttendanceDraftPayroll(projectId);
  return toApiStaff(result.rows[0]);
}

async function deleteProjectStaff(projectId, staffId) {
  const result = await pool.query("DELETE FROM project_staff WHERE project_id = $1 AND id = $2", [projectId, staffId]);
  if (result.rowCount) await invalidateAllAttendanceDraftPayroll(projectId);
  return result.rowCount > 0;
}

async function getProjectCostState(projectId) {
  const result = await pool.query("SELECT state, updated_at FROM project_cost_state WHERE project_id = $1", [projectId]);
  const state = result.rows[0]?.state || {};
  await hydrateCostStateFromTables(projectId, state);
  const settings = await getProjectSalarySettings(projectId);
  if (!state.salaryConfig) {
    state.salaryConfig = {
      attendanceBonusDay: settings.attendanceBonusDay,
      attendanceBonusMinHours: settings.attendanceBonusMinHours,
    };
  }
  return {
    state,
    updatedAt: result.rows[0]?.updated_at || null,
  };
}

async function hydrateCostStateFromTables(projectId, state) {
  const records = await pool.query(
    "SELECT * FROM project_cost_records WHERE project_id = $1 ORDER BY updated_at DESC",
    [projectId],
  );
  const groups = ["salary", "equipment", "leader", "payments"];
  groups.forEach((group) => {
    const tableItems = records.rows
      .filter((row) => row.cost_type === group)
      .map((row) => costRecordRowToStateItem(row));
    if (!Array.isArray(state[group]) || !state[group].length) {
      state[group] = tableItems;
    } else {
      const protectedItems = tableItems.filter((item) => isStoreImmutableCostSource(item.source));
      const protectedIds = new Set(protectedItems.map((item) => String(item.id || "")));
      if (protectedItems.length) {
        state[group] = [
          ...protectedItems,
          ...state[group].filter((item) => !protectedIds.has(String(item.id || ""))),
        ];
      }
    }
  });
  if (!Array.isArray(state.estimateVersions) || !state.estimateVersions.length) {
    const versions = await pool.query(
      "SELECT * FROM project_estimate_versions WHERE project_id = $1 ORDER BY sort_order, created_at, id",
      [projectId],
    );
    state.estimateVersions = versions.rows.map((row) => ({
      id: row.id,
      name: row.name || "Dự toán gốc",
      note: row.note || "",
      sortOrder: Number(row.sort_order || 0),
      isActive: row.is_active === true,
      estimateType: row.estimate_type === "pilot" ? "pilot" : "mass_rollout",
      createdAt: row.created_at,
    }));
    const active = state.estimateVersions.find((item) => item.isActive) || state.estimateVersions[0];
    if (!state.activeEstimateVersionId && active) state.activeEstimateVersionId = active.id;
  }
  if (!Array.isArray(state.estimateRows) || !state.estimateRows.length) {
    const estimateRows = await pool.query(
      "SELECT * FROM project_estimate_rows WHERE project_id = $1 ORDER BY sort_order, id",
      [projectId],
    );
    state.estimateRows = estimateRows.rows.map((row) => {
      const payload = row.payload && typeof row.payload === "object" ? row.payload : {};
      return {
        ...payload,
        id: row.id,
        versionId: row.version_id || payload.versionId || "",
        stt: payload.stt || row.item_code || "",
        content: payload.content || row.content || "",
        unit: payload.unit || row.unit || "",
        quantity: Number(row.quantity || 0),
        unitPrice: Number(row.unit_price || 0),
        days: Number(row.duration_days || 0),
        amount: Number(row.amount || 0),
        note: row.note || payload.note || "",
      };
    });
  }
}

function normalizeSalarySettings(payload = {}) {
  const attendanceBonusDay = Number(payload.attendanceBonusDay ?? payload.attendance_bonus_day ?? 10000);
  const attendanceBonusMinHours = Number(payload.attendanceBonusMinHours ?? payload.attendance_bonus_min_hours ?? 160);
  return {
    attendanceBonusDay: Number.isFinite(attendanceBonusDay) && attendanceBonusDay >= 0 ? attendanceBonusDay : 10000,
    attendanceBonusMinHours: Number.isFinite(attendanceBonusMinHours) && attendanceBonusMinHours >= 0 ? attendanceBonusMinHours : 160,
  };
}

async function getProjectSalarySettings(projectId) {
  const result = await pool.query(
    `INSERT INTO project_salary_settings (project_id)
     VALUES ($1)
     ON CONFLICT (project_id) DO NOTHING`,
    [projectId],
  );
  void result;
  const row = await pool.query("SELECT * FROM project_salary_settings WHERE project_id = $1", [projectId]);
  return normalizeSalarySettings(row.rows[0] || {});
}

async function updateProjectSalarySettings(projectId, payload = {}, actor = null) {
  const settings = normalizeSalarySettings(payload);
  const result = await pool.query(
    `INSERT INTO project_salary_settings (
       project_id, attendance_bonus_day, attendance_bonus_min_hours, updated_by, updated_at
     )
     VALUES ($1,$2,$3,$4,NOW())
     ON CONFLICT (project_id) DO UPDATE
     SET attendance_bonus_day = EXCLUDED.attendance_bonus_day,
         attendance_bonus_min_hours = EXCLUDED.attendance_bonus_min_hours,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()
     RETURNING *`,
    [projectId, settings.attendanceBonusDay, settings.attendanceBonusMinHours, actor?.id || ""],
  );
  await invalidateAllAttendanceDraftPayroll(projectId);
  return normalizeSalarySettings(result.rows[0] || settings);
}

function toApiSalaryProfile(row = {}) {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name || "",
    projectSalaryDay: Number(row.project_salary_day || 0),
    otRateWeekday: Number(row.ot_rate_weekday || 1.5),
    otRateSunday: Number(row.ot_rate_sunday || 2),
    startDate: dateText(row.start_date),
    endDate: dateText(row.end_date),
    note: row.note || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeSalaryProfile(payload = {}) {
  const startDate = dateText(payload.startDate || payload.start_date);
  const endDate = dateText(payload.endDate || payload.end_date) || null;
  const projectSalaryDay = Number(payload.projectSalaryDay ?? payload.project_salary_day ?? 0);
  const otRateWeekday = Number(payload.otRateWeekday ?? payload.ot_rate_weekday ?? 1.5);
  const otRateSunday = Number(payload.otRateSunday ?? payload.ot_rate_sunday ?? 2);
  return {
    id: payload.id || randomUUID(),
    name: String(payload.name || "Profile lương CTV").trim() || "Profile lương CTV",
    projectSalaryDay: Number.isFinite(projectSalaryDay) && projectSalaryDay >= 0 ? projectSalaryDay : 0,
    otRateWeekday: Number.isFinite(otRateWeekday) && otRateWeekday >= 0 ? otRateWeekday : 1.5,
    otRateSunday: Number.isFinite(otRateSunday) && otRateSunday >= 0 ? otRateSunday : 2,
    startDate,
    endDate,
    note: String(payload.note || "").trim(),
  };
}

function validateSalaryProfile(profile = {}) {
  if (!profile.name) return "Thiếu tên profile lương";
  if (!profile.startDate) return "Thiếu ngày bắt đầu profile lương";
  if (profile.endDate && new Date(profile.endDate) < new Date(profile.startDate)) return "Ngày kết thúc profile lương phải sau ngày bắt đầu";
  if (!Number.isFinite(profile.projectSalaryDay) || profile.projectSalaryDay < 0) return "Lương dự án/ngày không hợp lệ";
  if (!Number.isFinite(profile.otRateWeekday) || profile.otRateWeekday < 0) return "Hệ số OT thường không hợp lệ";
  if (!Number.isFinite(profile.otRateSunday) || profile.otRateSunday < 0) return "Hệ số OT Chủ nhật không hợp lệ";
  return "";
}

async function listProjectSalaryProfiles(projectId) {
  const result = await pool.query(
    "SELECT * FROM project_salary_profiles WHERE project_id = $1 ORDER BY start_date DESC, created_at DESC",
    [projectId],
  );
  return result.rows.map(toApiSalaryProfile);
}

async function findOverlappingProjectSalaryProfile(projectId, profile = {}) {
  const result = await pool.query(
    `SELECT id, name, start_date, end_date
       FROM project_salary_profiles
      WHERE project_id = $1
        AND id <> $2
        AND start_date <= COALESCE($4::date, DATE '9999-12-31')
        AND COALESCE(end_date, DATE '9999-12-31') >= $3::date
      ORDER BY start_date ASC
      LIMIT 1`,
    [projectId, profile.id, profile.startDate, profile.endDate || null],
  );
  return result.rows[0] || null;
}

async function upsertProjectSalaryProfile(projectId, payload = {}, actor = null) {
  const profile = normalizeSalaryProfile(payload);
  const error = validateSalaryProfile(profile);
  if (error) {
    const err = new Error(error);
    err.statusCode = 400;
    throw err;
  }
  const overlapping = await findOverlappingProjectSalaryProfile(projectId, profile);
  if (overlapping) {
    const endLabel = dateText(overlapping.end_date) || "không giới hạn";
    const err = new Error(`Khoảng ngày bị trùng với profile “${overlapping.name}” (${dateText(overlapping.start_date)} - ${endLabel}).`);
    err.statusCode = 409;
    throw err;
  }
  const result = await pool.query(
    `INSERT INTO project_salary_profiles (
       id, project_id, name, project_salary_day, ot_rate_weekday, ot_rate_sunday,
       start_date, end_date, note, created_by, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())
     ON CONFLICT (id) DO UPDATE
     SET name = EXCLUDED.name,
         project_salary_day = EXCLUDED.project_salary_day,
         ot_rate_weekday = EXCLUDED.ot_rate_weekday,
         ot_rate_sunday = EXCLUDED.ot_rate_sunday,
         start_date = EXCLUDED.start_date,
         end_date = EXCLUDED.end_date,
         note = EXCLUDED.note,
         updated_at = NOW()
     RETURNING *`,
    [profile.id, projectId, profile.name, profile.projectSalaryDay, profile.otRateWeekday, profile.otRateSunday, profile.startDate, profile.endDate, profile.note, actor?.id || ""],
  );
  await invalidateAllAttendanceDraftPayroll(projectId);
  return toApiSalaryProfile(result.rows[0]);
}

async function deleteProjectSalaryProfile(projectId, profileId) {
  const result = await pool.query(
    "DELETE FROM project_salary_profiles WHERE project_id = $1 AND id = $2 RETURNING *",
    [projectId, profileId],
  );
  if (result.rows[0]) await invalidateAllAttendanceDraftPayroll(projectId);
  return result.rows[0] ? toApiSalaryProfile(result.rows[0]) : null;
}

function isLeaderStaff(staff = {}) {
  // API chấm công đồng bộ vai trò nguyên văn từ HR ngoài — "TEAM_LEAD" là nhãn
  // team lead/PM bên đó, không khớp chuỗi "leader"/"pm" cũ nên bị lọt lưới, khiến
  // PM/Team Lead bị coi như CTV thường và bị đòi bổ sung profile lương/Excel.
  const role = String(staff.role || staff.external_role || "").trim().toLowerCase().replace(/[_\s]+/g, "-");
  return ["leader", "project-leader", "pm", "project-manager", "manager", "team-lead"].includes(role)
    || role.includes("leader") || role.includes("pm") || role.includes("team-lead");
}

function isCtvStaff(staff = {}) {
  const values = [staff.employee_type, staff.role, staff.external_role]
    .map((value) => String(value || "").trim().toUpperCase());
  const employeeCode = String(staff.employee_code || "").trim().toUpperCase();
  return employeeCode.startsWith("CTV") || values.some((value) => value === "CTV" || value.includes("CONG TAC VIEN"));
}

function findSalaryProfileForDate(profiles = [], workDate = "") {
  const d = dateText(workDate);
  if (!d) return null;
  return profiles.find((profile) => {
    const start = dateText(profile.start_date || profile.startDate);
    const end = dateText(profile.end_date || profile.endDate);
    return start && d >= start && (!end || d <= end);
  }) || null;
}

function getCostRecordAmount(item = {}) {
  if (Array.isArray(item.lines)) {
    return item.lines.reduce((sum, line) => {
      const fallback = Number(line.quantity || 0) * Number(line.unitPrice || 0);
      return sum + Number(line.amount ?? fallback ?? 0);
    }, 0);
  }
  const fallback = Number(item.quantity || 0) * Number(item.unitPrice || 0);
  return Number(item.amount ?? fallback ?? 0);
}

function getEstimateRowAmount(row = {}) {
  const quantity = Number(row.quantity || 0);
  const unitPrice = Number(row.unitPrice ?? row.unit_price ?? row.payload?.unitPrice ?? 0);
  const amount = Number(row.amount ?? row.payload?.amount ?? (quantity * unitPrice));
  return Number.isFinite(amount) ? amount : 0;
}

function romanNumeralToInteger(value = "") {
  const text = String(value).trim().toUpperCase();
  if (!/^(?=[MDCLXVI]+$)M{0,4}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/i.test(text)) return 0;
  const values = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0;
  let previous = 0;
  for (let index = text.length - 1; index >= 0; index -= 1) {
    const current = values[text[index]] || 0;
    total += current < previous ? -current : current;
    previous = Math.max(previous, current);
  }
  return total;
}

function getEstimateRowPath(row = {}) {
  const code = String(row.stt || row.itemCode || row.item_code || row.payload?.stt || "").trim();
  if (!code) return [];
  const parts = code.split(".").map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return [];
  const first = /^\d+$/.test(parts[0]) ? Number(parts[0]) : romanNumeralToInteger(parts[0]);
  if (!first || parts.slice(1).some((part) => !/^\d+$/.test(part))) return [];
  return [first, ...parts.slice(1).map(Number)];
}

/**
 * Dòng dự toán của phiên bản đang áp dụng. Mọi phiên bản nằm chung một bảng và
 * cùng đánh số "1", "1.1"…, nên cộng cả bảng là cộng dồn Pilot + Đồng loạt + bản
 * nháp (Đăk Lăk: 363 triệu thay vì 315 triệu của bản đang áp dụng). Cách chọn
 * khớp `materializeEstimateVersions` bên web: dòng chưa gắn phiên bản thuộc
 * phiên bản đầu tiên; phiên bản áp dụng lấy theo activeEstimateVersionId, rồi
 * cờ isActive, rồi phiên bản đầu tiên.
 */
function selectActiveEstimateRows(rows = [], versions = [], activeVersionId = "") {
  if (!versions.length) return rows;
  const ids = new Set(versions.map((version) => String(version.id || "")));
  const defaultId = String(versions[0].id || "");
  const activeId = (activeVersionId && ids.has(String(activeVersionId)) ? String(activeVersionId) : "")
    || String(versions.find((version) => version.isActive === true || version.is_active === true)?.id || "")
    || defaultId;
  return rows.filter((row) => {
    const versionId = String(row.versionId || row.version_id || row.payload?.versionId || "") || defaultId;
    return versionId === activeId;
  });
}

function calculateEstimateRowsTotal(rows = []) {
  const root = { ownAmount: 0, hasOwnRow: false, children: new Map() };
  let standaloneTotal = 0;
  rows.forEach((row) => {
    const path = getEstimateRowPath(row);
    if (!path.length) {
      standaloneTotal += getEstimateRowAmount(row);
      return;
    }
    let node = root;
    path.forEach((part) => {
      if (!node.children.has(part)) {
        node.children.set(part, { ownAmount: 0, hasOwnRow: false, children: new Map() });
      }
      node = node.children.get(part);
    });
    node.hasOwnRow = true;
    node.ownAmount += getEstimateRowAmount(row);
  });
  const calculateNode = (node) => {
    if (node.hasOwnRow && node.ownAmount > 0) return node.ownAmount;
    return [...node.children.values()].reduce((sum, child) => sum + calculateNode(child), 0);
  };
  return standaloneTotal + [...root.children.values()].reduce((sum, child) => sum + calculateNode(child), 0);
}

// Nhóm nào có cơ chế "lý do xoá" (tombstone) đi kèm khi người dùng xoá 1 dòng,
// dùng để phân biệt "xoá có chủ đích tới hết" với "client gửi thiếu dữ liệu".
const PROTECTED_GROUP_DELETE_KIND = { payments: "payment", leader: "leader", salary: "salary" };

// Nhóm không hỏi lý do khi xoá thì báo bằng danh sách id đã xoá. Thiếu cơ chế này,
// dự toán rơi vào nhánh "phục hồi existingRows" nên KHÔNG THỂ xoá phiên bản cuối
// cùng (và dòng dự toán cuối cùng): API trả 200 nhưng dữ liệu bị dựng lại y cũ.
const PROTECTED_GROUP_DELETE_ID_LIST = {
  salary: "deletedSalaryIds",
  estimateVersions: "deletedEstimateVersionIds",
  estimateRows: "deletedEstimateRowIds",
};

// Toàn bộ dòng bị mất khỏi incoming (so với existing) có lý do xoá tương ứng
// trong deletedCostReasons/deleted*Ids hay không. Nếu đúng, đây là xoá
// có chủ đích (kể cả khi xoá tới dòng cuối cùng) chứ không phải dữ liệu client
// bị thiếu/cũ — an toàn để chấp nhận mảng rỗng.
function allRemovedRowsAccountedFor(group, existingRows, incomingRows, incoming) {
  const kind = PROTECTED_GROUP_DELETE_KIND[group];
  const idListKey = PROTECTED_GROUP_DELETE_ID_LIST[group];
  if (!kind && !idListKey) return false;
  const incomingIds = new Set(incomingRows.map((row) => String(row?.id || "")).filter(Boolean));
  const removedIds = existingRows
    .map((row) => String(row?.id || ""))
    .filter((id) => id && !incomingIds.has(id));
  if (!removedIds.length) return true;
  const reasonIds = new Set(
    kind
      ? (Array.isArray(incoming.deletedCostReasons) ? incoming.deletedCostReasons : [])
        .filter((entry) => entry?.kind === kind)
        .map((entry) => String(entry.itemId || ""))
      : [],
  );
  if (idListKey) {
    (Array.isArray(incoming[idListKey]) ? incoming[idListKey] : []).forEach((id) => reasonIds.add(String(id)));
  }
  return removedIds.every((id) => reasonIds.has(id));
}

// Dòng dự toán trỏ tới phiên bản đã bị xoá sẽ vô hình trên UI (lọc theo versionId)
// nhưng vẫn được cộng vào tổng dự toán ở audit/summary. Loại bỏ ngay khi lưu để
// dữ liệu tự lành dần thay vì tích tụ dòng mồ côi.
function dropOrphanEstimateRows(state = {}) {
  if (!Array.isArray(state.estimateRows) || !Array.isArray(state.estimateVersions)) return state;
  if (!state.estimateVersions.length) return state;
  const knownIds = new Set(state.estimateVersions.map((version) => String(version?.id || "")).filter(Boolean));
  const kept = state.estimateRows.filter((row) => {
    const versionId = String(row?.versionId || row?.version_id || "");
    // Dòng cũ chưa gắn phiên bản vẫn giữ: UI gán chúng vào phiên bản mặc định.
    return !versionId || knownIds.has(versionId);
  });
  return kept.length === state.estimateRows.length ? state : { ...state, estimateRows: kept };
}

function mergeCostStateForSave(existingState = {}, incomingState = {}) {
  const existing = existingState && typeof existingState === "object" && !Array.isArray(existingState) ? existingState : {};
  const incoming = incomingState && typeof incomingState === "object" && !Array.isArray(incomingState) ? incomingState : {};
  const merged = { ...existing, ...incoming };
  const protectedGroups = ["salary", "equipment", "leader", "payments", "estimateRows", "estimateVersions"];
  protectedGroups.forEach((group) => {
    const incomingRows = incoming[group];
    const existingRows = existing[group];
    if (Array.isArray(incomingRows) && incomingRows.length) {
      merged[group] = incomingRows;
    } else if (
      Array.isArray(incomingRows)
      && Array.isArray(existingRows)
      && allRemovedRowsAccountedFor(group, existingRows, incomingRows, incoming)
    ) {
      // Mảng rỗng nhưng mọi dòng biến mất đều có lý do xoá đi kèm -> xoá thật,
      // không phải client thiếu dữ liệu. Trước đây luôn rơi vào nhánh dưới
      // (phục hồi existingRows), khiến KHÔNG THỂ xoá dòng cuối cùng của một
      // nhóm (vd: xoá thanh toán duy nhất còn lại) dù UI báo đã xoá thành công.
      merged[group] = incomingRows;
    } else if (Array.isArray(existingRows) && existingRows.length) {
      merged[group] = existingRows;
    } else if (Array.isArray(incomingRows)) {
      merged[group] = incomingRows;
    }
  });
  if (existing.estimate && typeof existing.estimate === "object") {
    merged.estimate = { ...existing.estimate, ...(incoming.estimate || {}) };
  }
  return merged;
}

const FINAL_COST_STATUSES = ["approved", "admin_approved", "paid", "done"];

function costStatusError(message) {
  const error = new Error(message);
  error.statusCode = 403;
  return error;
}

function assertCostStatusPermission(status, actor = null, access = {}) {
  if (FINAL_COST_STATUSES.includes(status) && !isCostAdmin(actor)) {
    throw costStatusError("Chỉ Admin dự án hoặc Ban lãnh đạo phòng được duyệt cuối chi phí.");
  }
  if (status === "pending_admin" && !(isCostAdmin(actor) || access.role === "manager")) {
    throw costStatusError("Chỉ PM phụ trách, Admin dự án hoặc Ban lãnh đạo phòng được chuyển chi phí sang bước Admin duyệt.");
  }
}

function costRecordRowToStateItem(row = {}) {
  return {
    ...(row.payload || {}),
    id: row.id,
    projectId: row.project_id,
    costType: row.cost_type,
    month: row.month || "",
    title: row.title || "",
    description: row.description || "",
    status: row.status || "pending",
    amount: Number(row.amount || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Snapshot nhân sự dự án cho nhật ký. CHỈ whitelist trường nghiệp vụ — tuyệt đối
 * không đưa lương/OT, email, số điện thoại hay checkinRaw vào details.
 */
const PROJECT_STAFF_AUDIT_FIELDS = [
  "employeeCode",
  "fullName",
  "employeeType",
  "role",
  "department",
  "status",
  "isActive",
  "startDate",
  "endDate",
  "site",
  "note",
];

function projectStaffAuditSummary(staff = {}) {
  const summary = {};
  PROJECT_STAFF_AUDIT_FIELDS.forEach((field) => {
    const value = staff?.[field];
    summary[field] = value === undefined ? "" : value;
  });
  return summary;
}

function projectCostRecordAuditSummary(record = {}) {
  const payload = record.payload || {};
  const effective = Object.keys(payload).length ? payload : record;
  const evidenceIds = paymentEvidenceEntries(effective).map((entry) => entry.attachmentId);
  return {
    title: record.title || payload.title || "",
    amount: Number(record.amount || 0),
    status: record.status || payload.status || "",
    source: payload.source || record.source || "manual",
    sourceId: payload.sourceId || "",
    reviewId: payload.reviewId || "",
    periodId: payload.periodId || "",
    externalEquipmentId: payload.externalEquipmentId || "",
    month: record.month || payload.month || "",
    lineCount: Array.isArray(effective.lines) ? effective.lines.length : 0,
    evidenceIds: [...new Set(evidenceIds)],
  };
}

function getExternalEquipmentCostRecordId(item = {}) {
  return `equipment-${item.id || item.externalEquipmentId || item.temporaryCode || item.name || randomUUID()}`;
}

function buildExternalEquipmentCostRecord(item = {}, existing = null) {
  const amount = Number(item.accruedCost || 0);
  const quantity = Number(item.quantity || 1);
  const brokenQuantity = Number(item.brokenQuantity || 0);
  const effectiveQuantity = Number.isFinite(item.effectiveQuantity)
    ? Number(item.effectiveQuantity)
    : Math.max(0, quantity - brokenQuantity);
  const dailyCost = Number(item.dailyCost || 0);
  const days = Number(item.billableDays || 0);
  const fromDate = item.billingStartDate || item.startDate || "";
  const toDate = item.expectedReturnDate || item.actualReturnDate || "";
  const title = item.batchName || item.name || "Chi phí thuê thiết bị";
  const month = (dateText(fromDate) || todayInVietnam()).slice(0, 7);
  const status = existing?.status || "pending";
  const existingLine = Array.isArray(existing?.payload?.lines) ? existing.payload.lines[0] || {} : {};
  const payload = {
    ...(existing?.payload || {}),
    id: getExternalEquipmentCostRecordId(item),
    source: "external_equipment",
    sourceId: item.id || "",
    externalEquipmentId: item.id || "",
    batchId: item.batchId || "",
    providerName: item.providerName || "",
    month,
    title,
    fromDate,
    toDate,
    equipmentName: item.name || "",
    temporaryCode: item.temporaryCode || "",
    quantity,
    brokenQuantity,
    effectiveQuantity,
    dailyCost,
    billableDays: days,
    amount,
    lines: [{
      ...existingLine,
      description: `${item.name || "Thiết bị thuê/mượn"}${item.temporaryCode ? ` (${item.temporaryCode})` : ""}`,
      quantity: Math.max(effectiveQuantity * days, 0),
      unitPrice: dailyCost,
      amount,
      note: `Từ ${dateText(item.billingEffectiveStartDate || fromDate) || "-"} đến ${dateText(item.billingEndDate || toDate) || "-"} · ${item.providerName || "Chưa có nhà cung cấp"}${brokenQuantity ? ` · ${brokenQuantity}/${quantity} máy hỏng/không sử dụng` : ""}`,
    }],
    status,
  };
  return {
    id: payload.id,
    month,
    title,
    description: title,
    status,
    amount,
    payload,
  };
}

function getScheduledCostApprovalWindow(monthValue = "") {
  const match = /^(\d{4})-(\d{2})$/.exec(String(monthValue || ""));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const prefix = `${nextYear}-${String(nextMonth).padStart(2, "0")}`;
  return { fromDate: `${prefix}-01`, toDate: `${prefix}-05` };
}

function isInScheduledCostApprovalWindow(monthValue = "", currentDate = todayInVietnam()) {
  const window = getScheduledCostApprovalWindow(monthValue);
  return Boolean(window && currentDate >= window.fromDate && currentDate <= window.toDate);
}

/**
 * Duyệt / từ chối chi phí LƯƠNG qua đường chuyên dụng.
 *
 * Bản ghi lương do hệ thống tự sinh từ chấm công mang source "attendance_draft"
 * hoặc "attendance_review" — nằm trong STORE_IMMUTABLE_COST_SOURCES, nên bulk PUT
 * /cost-store CHỦ ĐỘNG BỎ QUA chúng (chống client ghi đè nguồn dẫn xuất bằng dữ
 * liệu cũ). Trước đây UI đổi status rồi PUT nguyên khối: API trả 200, Toast báo
 * "Đã duyệt kỳ lương", nhưng trạng thái thật không đổi — tải lại là về "Chờ duyệt".
 * Đây là đường ghi hợp lệ duy nhất cho nhóm lương.
 */
async function reviewSalaryCostRecord(projectId, recordId, payload = {}, actor = null) {
  if (!isCostAdmin(actor)) throw costStatusError("Chỉ Admin dự án hoặc Ban lãnh đạo phòng được duyệt chi phí lương.");
  const decision = payload.decision === "reject" ? "reject" : "approve";
  const reason = requireReason(payload, decision === "reject" ? "từ chối chi phí lương" : "duyệt chi phí lương");
  let current = await pool.query(
    "SELECT * FROM project_cost_records WHERE project_id = $1 AND cost_type = 'salary' AND id = $2",
    [projectId, recordId],
  );
  // Dữ liệu từ các bản cũ có thể chỉ tồn tại trong JSON cost-store. Bulk PUT cố
  // ý không ghi nguồn attendance_draft/attendance_review vào bảng chuẩn, vì vậy
  // vật hóa đúng bản ghi legacy trước khi thực hiện duyệt chuyên dụng.
  if (!current.rows[0]) {
    const legacy = await pool.query(
      `SELECT item
         FROM project_cost_state state
         CROSS JOIN LATERAL jsonb_array_elements(
           CASE WHEN jsonb_typeof(state.state->'salary') = 'array'
             THEN state.state->'salary' ELSE '[]'::jsonb END
         ) item
        WHERE state.project_id = $1 AND item->>'id' = $2
        LIMIT 1`,
      [projectId, recordId],
    );
    const legacyItem = legacy.rows[0]?.item;
    if (legacyItem) {
      await upsertProjectCostRecord(projectId, "salary", legacyItem, actor, { allowProtectedSource: true });
      current = await pool.query(
        "SELECT * FROM project_cost_records WHERE project_id = $1 AND cost_type = 'salary' AND id = $2",
        [projectId, recordId],
      );
    }
  }
  const row = current.rows[0];
  if (!row) {
    const error = new Error("Không tìm thấy chi phí lương.");
    error.statusCode = 404;
    throw error;
  }
  if (row.status === "approved") {
    const error = new Error("Chi phí lương này đã được duyệt.");
    error.statusCode = 409;
    throw error;
  }
  const window = getScheduledCostApprovalWindow(row.month);
  if (!isInScheduledCostApprovalWindow(row.month)) {
    const error = new Error(window
      ? `Chi phí lương tháng ${row.month} chỉ được duyệt từ ${window.fromDate} đến ${window.toDate}.`
      : "Tháng chi phí lương không hợp lệ.");
    error.statusCode = 409;
    throw error;
  }
  const now = new Date().toISOString();
  const status = decision === "reject" ? "rejected" : "approved";
  const nextPayload = {
    ...(row.payload || {}),
    // Giữ nguyên các dòng đã có; nếu người duyệt gửi kèm mục dự toán thì ghi đè theo.
    lines: Array.isArray(payload.lines) && payload.lines.length
      ? payload.lines
      : (Array.isArray(row.payload?.lines) ? row.payload.lines : []),
    status,
    approvedById: decision === "approve" ? (actor?.id || "") : "",
    approvedByName: decision === "approve" ? (actor?.full_name || actor?.username || "") : "",
    approvedAt: decision === "approve" ? now : "",
    approvalReason: decision === "approve" ? reason : "",
    rejectReason: decision === "reject" ? reason : "",
    rejectStage: decision === "reject" ? "admin" : "",
    rejectedByName: decision === "reject" ? (actor?.full_name || actor?.username || "") : "",
    rejectedAt: decision === "reject" ? now : "",
  };
  const updated = await pool.query(
    `UPDATE project_cost_records
        SET status = $3, payload = $4::jsonb, updated_at = NOW()
      WHERE project_id = $1 AND cost_type = 'salary' AND id = $2
      RETURNING *`,
    [projectId, recordId, status, JSON.stringify(nextPayload)],
  );
  return costRecordRowToStateItem(updated.rows[0]);
}

async function approveExternalEquipmentCostRecord(projectId, recordId, payload = {}, actor = null) {
  if (!isCostAdmin(actor)) throw costStatusError("Chỉ Admin dự án hoặc Ban lãnh đạo phòng được duyệt chi phí thuê thiết bị.");
  const reason = requireReason(payload, "duyệt chi phí thuê thiết bị");
  await syncExternalEquipmentCostRecords(projectId, actor);
  const current = await pool.query(
    "SELECT * FROM project_cost_records WHERE project_id = $1 AND cost_type = 'equipment' AND id = $2",
    [projectId, recordId],
  );
  const row = current.rows[0];
  if (!row) {
    const error = new Error("Không tìm thấy chi phí thuê thiết bị.");
    error.statusCode = 404;
    throw error;
  }
  if (row.payload?.source !== "external_equipment") {
    const error = new Error("Action này chỉ duyệt chi phí sinh từ thiết bị thuê/mượn.");
    error.statusCode = 409;
    throw error;
  }
  const window = getScheduledCostApprovalWindow(row.month);
  if (!isInScheduledCostApprovalWindow(row.month)) {
    const error = new Error(window
      ? `Chi phí thuê thiết bị tháng ${row.month} chỉ được duyệt từ ${window.fromDate} đến ${window.toDate}.`
      : "Tháng chi phí thuê thiết bị không hợp lệ.");
    error.statusCode = 409;
    throw error;
  }
  const sourceLines = Array.isArray(row.payload?.lines) ? row.payload.lines : [];
  const approvalLines = Array.isArray(payload.lines) ? payload.lines : [];
  const lines = sourceLines.map((line, index) => {
    const approval = approvalLines[index] || {};
    const estimateRowId = String(approval.estimateRowId || line.estimateRowId || "").trim();
    if (!estimateRowId) {
      const error = new Error(`Vui lòng chọn mục dự toán cho dòng ${index + 1}.`);
      error.statusCode = 400;
      throw error;
    }
    return {
      ...line,
      estimateRowId,
      estimateRowLabel: String(approval.estimateRowLabel || line.estimateRowLabel || ""),
      approvalExplanation: String(approval.approvalExplanation || line.approvalExplanation || ""),
      remainingAfterApproval: Number(approval.remainingAfterApproval ?? line.remainingAfterApproval ?? 0),
    };
  });
  if (!lines.length) {
    const error = new Error("Chi phí thuê thiết bị chưa có dòng chi tiết để duyệt.");
    error.statusCode = 400;
    throw error;
  }
  const approvedAt = new Date().toISOString();
  const nextPayload = {
    ...(row.payload || {}),
    lines,
    status: "approved",
    approvedById: actor?.id || "",
    approvedByName: actor?.full_name || actor?.username || "",
    approvedAt,
    approvalReason: reason,
  };
  const updated = await pool.query(
    `UPDATE project_cost_records
        SET status = 'approved', payload = $3::jsonb, updated_at = NOW()
      WHERE project_id = $1 AND cost_type = 'equipment' AND id = $2
      RETURNING *`,
    [projectId, recordId, JSON.stringify(nextPayload)],
  );
  return costRecordRowToStateItem(updated.rows[0]);
}

async function syncExternalEquipmentCostRecords(projectId, actor = null) {
  const equipment = await listExternalEquipment(projectId);
  if (!equipment.length) return [];
  const existingRows = await pool.query(
    "SELECT * FROM project_cost_records WHERE project_id = $1 AND cost_type = 'equipment' AND payload->>'source' = 'external_equipment'",
    [projectId],
  );
  const existingByExternalId = new Map(existingRows.rows.map((row) => [String(row.payload?.externalEquipmentId || row.payload?.sourceId || ""), row]));
  const synced = [];
  for (const item of equipment) {
    const record = buildExternalEquipmentCostRecord(item, existingByExternalId.get(String(item.id || "")));
    const result = await pool.query(
      `INSERT INTO project_cost_records (
         id, project_id, cost_type, month, title, description, status, amount, payload, created_by, updated_at
       )
       VALUES ($1,$2,'equipment',$3,$4,$5,$6,$7,$8::jsonb,$9,NOW())
       ON CONFLICT (id) DO UPDATE
       SET month = EXCLUDED.month,
           title = EXCLUDED.title,
           description = EXCLUDED.description,
           status = EXCLUDED.status,
           amount = EXCLUDED.amount,
           payload = EXCLUDED.payload,
           updated_at = NOW()
       RETURNING *`,
      [
        record.id,
        projectId,
        record.month,
        record.title,
        record.description,
        record.status,
        record.amount,
        JSON.stringify(record.payload),
        actor?.id || "",
      ],
    );
    synced.push(result.rows[0]);
  }
  return synced.map(costRecordRowToStateItem);
}

async function sanitizeCostStateForActor(projectId, state = {}, actor = null) {
  if (isCostAdmin(actor)) return state;
  const [access, existingRows] = await Promise.all([
    getProjectAccess(projectId, actor || {}),
    pool.query("SELECT * FROM project_cost_records WHERE project_id = $1", [projectId]),
  ]);
  const existingById = new Map(existingRows.rows.map((row) => [String(row.id), row]));
  const sanitized = { ...state };
  for (const group of ["salary", "equipment", "leader", "payments"]) {
    if (!Array.isArray(state[group])) continue;
    sanitized[group] = state[group].map((item) => {
      const id = String(item.id || "");
      const status = String(item.status || "pending");
      const existing = existingById.get(id);
      const existingStatus = String(existing?.status || "");
      // Bản ghi do luồng khác quản lý (đối soát chấm công, thiết bị thuê, hồ sơ
      // đề nghị duyệt) luôn trả về nguyên trạng: cost-store không được đổi trạng
      // thái của chúng, kể cả khi bản trên máy người gửi đã cũ.
      if (existing && isStoreImmutableCostSource(existing.payload?.source)) {
        return costRecordRowToStateItem(existing);
      }
      if (existing && FINAL_COST_STATUSES.includes(existingStatus)) {
        return costRecordRowToStateItem(existing);
      }
      if (existing && existingStatus === "pending_admin" && access.role !== "manager") {
        return costRecordRowToStateItem(existing);
      }
      assertCostStatusPermission(status, actor, access);
      return item;
    });
  }
  return sanitized;
}

const PROTECTED_DERIVED_COST_SOURCES = ["attendance_review", "attendance_draft", "external_equipment"];

// Hồ sơ do luồng đề nghị quản lý cũng bất biến với cost-store: nếu PM/Admin PUT
// toàn bộ store bằng dữ liệu cũ trên máy mình thì hồ sơ Leader vừa gửi sẽ bị xoá,
// hoặc trạng thái bị nhảy bậc không qua đúng bước duyệt.
const COST_REQUEST_KINDS = {
  leader: {
    route: "travel-cost-requests",
    source: "travel_cost_request",
    label: "công tác phí",
    entityType: "travel_cost_request",
  },
  payments: {
    route: "payment-requests",
    source: "payment_request",
    label: "đề nghị thanh toán",
    entityType: "payment_request",
  },
};
const COST_REQUEST_SOURCES = Object.values(COST_REQUEST_KINDS).map((kind) => kind.source);
const STORE_IMMUTABLE_COST_SOURCES = [...PROTECTED_DERIVED_COST_SOURCES, ...COST_REQUEST_SOURCES];

function isProtectedDerivedCostSource(source = "") {
  return PROTECTED_DERIVED_COST_SOURCES.includes(String(source || ""));
}

function isStoreImmutableCostSource(source = "") {
  return STORE_IMMUTABLE_COST_SOURCES.includes(String(source || ""));
}

async function preserveProtectedDerivedCostRecords(projectId, state = {}) {
  const result = await pool.query(
    "SELECT * FROM project_cost_records WHERE project_id = $1 AND payload->>'source' = ANY($2::text[])",
    [projectId, STORE_IMMUTABLE_COST_SOURCES],
  );
  const nextState = { ...state };
  const protectedRowsByGroup = new Map();
  for (const row of result.rows) {
    const group = row.cost_type;
    if (!["salary", "equipment", "leader", "payments"].includes(group)) continue;
    if (!protectedRowsByGroup.has(group)) protectedRowsByGroup.set(group, []);
    protectedRowsByGroup.get(group).push(costRecordRowToStateItem(row));
  }
  for (const group of ["salary", "equipment", "leader", "payments"]) {
    if (!Array.isArray(nextState[group])) continue;
    const protectedItems = protectedRowsByGroup.get(group) || [];
    const protectedIds = new Set(protectedItems.map((item) => String(item.id || "")));
    nextState[group] = [
      ...protectedItems,
      ...nextState[group].filter((item) => !isStoreImmutableCostSource(item.source) && !protectedIds.has(String(item.id || ""))),
    ];
  }
  return nextState;
}

async function syncCostStateTables(projectId, state = {}, actor = null, db = pool) {
  if (state.salaryConfig && (isCostAdmin(actor) || (await getProjectAccess(projectId, actor)).role === "manager")) await updateProjectSalarySettings(projectId, state.salaryConfig, actor);
  const groups = ["salary", "equipment", "leader", "payments"];
  for (const costType of groups) {
    if (!Array.isArray(state[costType])) continue;
    await db.query(
      "DELETE FROM project_cost_records WHERE project_id = $1 AND cost_type = $2 AND NOT (COALESCE(payload->>'source', 'manual') = ANY($3::text[]))",
      [projectId, costType, STORE_IMMUTABLE_COST_SOURCES],
    );
    for (const item of state[costType]) {
      if (isStoreImmutableCostSource(item.source)) continue;
      const id = String(item.id || `${costType}-${randomUUID()}`);
      await db.query(
        `INSERT INTO project_cost_records (
           id, project_id, cost_type, month, title, description, status, amount, payload, created_by, updated_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,NOW())
         ON CONFLICT (id) DO UPDATE
         SET month = EXCLUDED.month,
             title = EXCLUDED.title,
             description = EXCLUDED.description,
             status = EXCLUDED.status,
             amount = EXCLUDED.amount,
             payload = EXCLUDED.payload,
             updated_at = NOW()`,
        [
          id,
          projectId,
          costType,
          String(item.month || ""),
          String(item.title || item.description || ""),
          String(item.description || item.title || ""),
          String(item.status || "pending"),
          getCostRecordAmount(item),
          JSON.stringify({ ...item, id }),
          actor?.id || "",
        ],
      );
    }
  }
  // Phiên bản dự toán phải ghi TRƯỚC các dòng, vì project_estimate_rows.version_id
  // tham chiếu khoá ngoại sang bảng này.
  if (Array.isArray(state.estimateVersions)) {
    const keepIds = state.estimateVersions.map((version) => String(version.id || "")).filter(Boolean);
    if (keepIds.length) {
      await db.query(
        "DELETE FROM project_estimate_versions WHERE project_id = $1 AND NOT (id = ANY($2::text[]))",
        [projectId, keepIds],
      );
    } else {
      await db.query("DELETE FROM project_estimate_versions WHERE project_id = $1", [projectId]);
    }
    const activeId = String(state.activeEstimateVersionId || "");
    let versionIndex = 0;
    for (const version of state.estimateVersions) {
      versionIndex += 1;
      const id = String(version.id || `estver-${randomUUID()}`);
      await db.query(
        `INSERT INTO project_estimate_versions (id, project_id, name, note, sort_order, is_active, estimate_type, created_by, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
         ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name,
             note = EXCLUDED.note,
             sort_order = EXCLUDED.sort_order,
             is_active = EXCLUDED.is_active,
             estimate_type = EXCLUDED.estimate_type,
             updated_at = NOW()`,
        [
          id,
          projectId,
          String(version.name || `Phiên bản ${versionIndex}`),
          String(version.note || ""),
          Number(version.sortOrder || versionIndex),
          activeId ? id === activeId : version.isActive === true,
          version.estimateType === "pilot" ? "pilot" : "mass_rollout",
          actor?.id || "",
        ],
      );
    }
  }
  if (Array.isArray(state.estimateRows)) {
    const knownVersionIds = new Set(
      (Array.isArray(state.estimateVersions) ? state.estimateVersions : [])
        .map((version) => String(version.id || ""))
        .filter(Boolean),
    );
    await db.query("DELETE FROM project_estimate_rows WHERE project_id = $1", [projectId]);
    let index = 0;
    // project_estimate_rows.id là khoá chính phẳng (không kèm version_id), nên hai
    // dòng trùng id — kể cả ở hai phiên bản khác nhau, do luồng "gộp phiên bản"
    // sinh ra — sẽ ném duplicate key và làm hỏng cả lượt lưu. Cấp id mới cho bản
    // trùng thay vì để cả thao tác thất bại.
    const usedRowIds = new Set();
    for (const row of state.estimateRows) {
      index += 1;
      let id = String(row.id || `estimate-${randomUUID()}`);
      if (usedRowIds.has(id)) id = `estimate-${randomUUID()}`;
      usedRowIds.add(id);
      const quantity = Number(row.quantity || 0);
      const unitPrice = Number(row.unitPrice || row.unit_price || 0);
      const amount = Number(row.amount ?? quantity * unitPrice);
      const rawVersionId = String(row.versionId || row.version_id || "");
      // Dòng trỏ tới phiên bản đã bị xoá sẽ vi phạm khoá ngoại, nên hạ về NULL.
      const versionId = rawVersionId && knownVersionIds.has(rawVersionId) ? rawVersionId : null;
      await db.query(
        `INSERT INTO project_estimate_rows (
           id, project_id, version_id, sort_order, item_code, content, unit, quantity, unit_price, duration_days, amount, note, payload, updated_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,NOW())
         ON CONFLICT (id) DO UPDATE
         SET project_id = EXCLUDED.project_id,
             version_id = EXCLUDED.version_id,
             sort_order = EXCLUDED.sort_order,
             item_code = EXCLUDED.item_code,
             content = EXCLUDED.content,
             unit = EXCLUDED.unit,
             quantity = EXCLUDED.quantity,
             unit_price = EXCLUDED.unit_price,
             duration_days = EXCLUDED.duration_days,
             amount = EXCLUDED.amount,
             note = EXCLUDED.note,
             payload = EXCLUDED.payload,
             updated_at = NOW()`,
        [
          id,
          projectId,
          versionId,
          Number(row.sortOrder || row.sort_order || index),
          String(row.itemCode || row.code || ""),
          String(row.content || row.description || row.title || ""),
          String(row.unit || ""),
          quantity,
          unitPrice,
          Number(row.durationDays || row.duration_days || 0),
          amount,
          String(row.note || ""),
          JSON.stringify({ ...row, id, versionId }),
        ],
      );
    }
  }
}

async function saveProjectCostState(projectId, state = {}, actor = null) {
  const incomingState = state && typeof state === "object" && !Array.isArray(state) ? state : {};
  const existing = await getProjectCostState(projectId);
  if (incomingState.salaryConfig && !(isCostAdmin(actor) || (await getProjectAccess(projectId, actor)).role === "manager")) {
    incomingState.salaryConfig = existing.state?.salaryConfig;
  }
  const mergedState = dropOrphanEstimateRows(mergeCostStateForSave(existing.state || {}, incomingState));
  const safeState = await preserveProtectedDerivedCostRecords(
    projectId,
    await sanitizeCostStateForActor(projectId, mergedState, actor),
  );
  // Các bảng dẫn xuất và JSONB tổng phải cùng thành công hoặc cùng thất bại. Trước
  // đây chúng ghi rời nhau: một lỗi giữa chừng (vd duplicate key ở dòng dự toán)
  // để lại bảng phiên bản đã xoá nhưng JSONB còn nguyên — người dùng thấy phiên
  // bản "sống lại" và không tài nào xoá được.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await syncCostStateTables(projectId, safeState, actor, client);
    const result = await client.query(
      `INSERT INTO project_cost_state (project_id, state, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (project_id) DO UPDATE
       SET state = EXCLUDED.state,
           updated_at = NOW()
       RETURNING state, updated_at`,
      [projectId, JSON.stringify(safeState)],
    );
    await client.query("COMMIT");
    return {
      state: result.rows[0]?.state || {},
      updatedAt: result.rows[0]?.updated_at || null,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function summarizeProjectCostState(state = {}) {
  const estimateRows = selectActiveEstimateRows(
    Array.isArray(state.estimateRows) ? state.estimateRows : [],
    Array.isArray(state.estimateVersions) ? state.estimateVersions : [],
    state.activeEstimateVersionId || "",
  );
  const estimateTotal = calculateEstimateRowsTotal(estimateRows);
  const finalStatuses = new Set(FINAL_COST_STATUSES);
  const approvedCostTypes = ["salary", "equipment", "leader", "payments"];
  let approvedCostTotal = 0;
  let approvedCostCount = 0;
  approvedCostTypes.forEach((group) => {
    (Array.isArray(state[group]) ? state[group] : []).forEach((item) => {
      const isAccruedEquipment = group === "equipment"
        && item.source === "external_equipment"
        && getCostRecordAmount(item) > 0;
      if (!finalStatuses.has(String(item.status || "")) && !isAccruedEquipment) return;
      approvedCostTotal += getCostRecordAmount(item);
      approvedCostCount += 1;
    });
  });
  return {
    estimateTotal,
    estimateRowCount: estimateRows.length,
    approvedCostTotal,
    approvedCostCount,
    overEstimate: estimateTotal > 0 && approvedCostTotal > estimateTotal,
  };
}

async function listProjectCostRecords(projectId, costType = "") {
  const params = [projectId];
  const where = costType ? "AND cost_type = $2" : "";
  if (costType) params.push(costType);
  const result = await pool.query(
    `SELECT * FROM project_cost_records WHERE project_id = $1 ${where} ORDER BY month DESC, updated_at DESC`,
    params,
  );
  return result.rows.map((row) => ({
    id: row.id,
    projectId: row.project_id,
    costType: row.cost_type,
    month: row.month || "",
    title: row.title || "",
    description: row.description || "",
    status: row.status,
    amount: Number(row.amount || 0),
    source: row.payload?.source || "manual",
    sourceId: row.payload?.sourceId || "",
    reviewId: row.payload?.reviewId || "",
    periodId: row.payload?.periodId || "",
    externalEquipmentId: row.payload?.externalEquipmentId || "",
    payload: row.payload || {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

async function upsertProjectCostRecord(projectId, costType, payload = {}, actor = null, options = {}) {
  const id = String(payload.id || `${costType}-${randomUUID()}`);
  const amount = getCostRecordAmount(payload);
  const status = String(payload.status || "pending");
  const access = await getProjectAccess(projectId, actor || {});
  assertCostStatusPermission(status, actor, access);
  if (isProtectedDerivedCostSource(payload.source) && options.allowProtectedSource !== true) {
    throw costStatusError("Nguồn chi phí dẫn xuất chỉ được ghi từ luồng đối soát chấm công hoặc thiết bị thuê/mượn nguồn.");
  }
  const result = await pool.query(
    `INSERT INTO project_cost_records (
       id, project_id, cost_type, month, title, description, status, amount, payload, created_by, updated_at
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,NOW())
     ON CONFLICT (id) DO UPDATE
     SET month = EXCLUDED.month,
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         status = EXCLUDED.status,
         amount = EXCLUDED.amount,
         payload = EXCLUDED.payload,
         updated_at = NOW()
     RETURNING *`,
    [
      id,
      projectId,
      costType,
      String(payload.month || ""),
      String(payload.title || payload.description || ""),
      String(payload.description || payload.title || ""),
      status,
      amount,
      JSON.stringify({ ...payload, id }),
      actor?.id || "",
    ],
  );
  return (await listProjectCostRecords(projectId, costType)).find((item) => item.id === result.rows[0].id);
}

function actorOwnsCostRecord(row = {}, actor = {}) {
  const payload = row.payload || {};
  const actorValues = actorLookupValues(actor);
  return row.created_by === actor.id
    || actorValues.includes(String(payload.createdByCode || "").trim().toLowerCase())
    || actorValues.includes(String(payload.createdByUsername || "").trim().toLowerCase());
}

// Chi phí có luồng đề nghị riêng: người thực hiện (Leader/Support/PM) lập hồ sơ →
// PM phụ trách duyệt → Admin/BLĐ duyệt cuối. Công tác phí và đề nghị thanh toán
// dùng chung một máy trạng thái để người lập không cần quyền ghi toàn bộ
// cost-store (quyền đó chỉ PM/Admin có).
function getCostRequestKind(costType = "") {
  return COST_REQUEST_KINDS[costType] || COST_REQUEST_KINDS.leader;
}

function costRequestTypeFromRoute(segment = "") {
  return Object.keys(COST_REQUEST_KINDS).find((key) => COST_REQUEST_KINDS[key].route === segment) || "";
}

// Bước duyệt gửi kèm dòng chi tiết đã gán mục dự toán/giải trình. Payload thiếu
// hoặc sai kiểu thì giữ nguyên dòng đang lưu, không được xoá trắng hồ sơ.
function normalizeCostRequestLines(incoming, existing) {
  if (Array.isArray(incoming)) return incoming;
  return Array.isArray(existing) ? existing : [];
}

// Duyệt một dòng phải được ghi ngay vào bản ghi chuẩn. Trạng thái hồ sơ chỉ
// chuyển bước khi mọi dòng đã được người duyệt của bước hiện tại xác nhận.
function approveCostRequestLine(existingLines, payload = {}, stage = "pm", actor = {}, now = new Date().toISOString()) {
  const lines = normalizeCostRequestLines(payload.lines, existingLines).map((line) => ({ ...line }));
  const lineIndex = Number(payload.lineIndex);
  if (!Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= lines.length) {
    const error = new Error("Dòng chi phí cần duyệt không hợp lệ.");
    error.statusCode = 422;
    throw error;
  }
  const incomingLine = payload.line && typeof payload.line === "object" ? payload.line : lines[lineIndex];
  const actorName = actor.full_name || actor.username || "";
  lines[lineIndex] = {
    ...lines[lineIndex],
    ...incomingLine,
    [`${stage}Approved`]: true,
    [`${stage}ApprovedByName`]: actorName,
    [`${stage}ApprovedAt`]: now,
  };
  return {
    lines,
    complete: lines.length > 0 && lines.every((line) => line[`${stage}Approved`] === true),
  };
}

async function getCostRequestRecord(projectId, costType, requestId, client = pool) {
  const result = await client.query(
    "SELECT * FROM project_cost_records WHERE project_id=$1 AND cost_type=$2 AND id=$3",
    [projectId, costType, requestId],
  );
  return result.rows[0] || null;
}

function paymentEvidenceEntries(payload = {}) {
  const lines = Array.isArray(payload.lines) ? payload.lines : [];
  const entries = [];
  lines.forEach((line, lineIndex) => {
    (Array.isArray(line?.evidence) ? line.evidence : []).forEach((file, evidenceIndex) => {
      if (file?.id) entries.push({ attachmentId: String(file.id), lineIndex, evidenceIndex });
    });
  });
  return entries;
}

async function assertPaymentEvidenceAvailable(projectId, payload = {}, client = pool) {
  const lines = Array.isArray(payload.lines) ? payload.lines : [];
  if (!lines.length) {
    const error = new Error("Đề nghị thanh toán chưa có dòng chi tiết.");
    error.statusCode = 422;
    throw error;
  }
  const missingLineNumbers = lines
    .map((line, index) => ({ index, evidence: Array.isArray(line?.evidence) ? line.evidence : [] }))
    .filter((entry) => !entry.evidence.some((file) => file?.id))
    .map((entry) => entry.index + 1);
  if (missingLineNumbers.length) {
    const error = new Error(`Thiếu chứng từ hợp lệ ở dòng: ${missingLineNumbers.join(", ")}.`);
    error.statusCode = 422;
    throw error;
  }
  const entries = paymentEvidenceEntries(payload);
  const ids = [...new Set(entries.map((entry) => entry.attachmentId))];
  const result = await client.query(
    "SELECT id, project_id, storage_path FROM file_attachments WHERE id = ANY($1::uuid[])",
    [ids],
  );
  const byId = new Map(result.rows.map((row) => [String(row.id), row]));
  const unavailable = ids.filter((id) => {
    const row = byId.get(id);
    return !row || String(row.project_id || "") !== String(projectId) || !fs.existsSync(resolveAttachmentStoragePath(row));
  });
  if (unavailable.length) {
    const error = new Error(`Có ${unavailable.length} chứng từ không còn khả dụng. Vui lòng phục hồi hoặc tải lại trước khi gửi/duyệt.`);
    error.statusCode = 409;
    error.details = { unavailableEvidenceIds: unavailable };
    throw error;
  }
  return entries;
}

async function syncPaymentEvidenceLinks(projectId, paymentRecordId, payload = {}, client = pool) {
  const entries = paymentEvidenceEntries(payload);
  await client.query("DELETE FROM payment_evidence WHERE payment_record_id=$1", [paymentRecordId]);
  for (const entry of entries) {
    await client.query(
      `INSERT INTO payment_evidence (payment_record_id, attachment_id, project_id, line_index, evidence_index)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (payment_record_id, attachment_id, line_index)
       DO UPDATE SET evidence_index=EXCLUDED.evidence_index`,
      [paymentRecordId, entry.attachmentId, projectId, entry.lineIndex, entry.evidenceIndex],
    );
  }
  if (entries.length) {
    await client.query(
      "UPDATE file_attachments SET lifecycle_status='attached', attached_at=COALESCE(attached_at,NOW()) WHERE id = ANY($1::uuid[])",
      [[...new Set(entries.map((entry) => entry.attachmentId))]],
    );
  }
}

async function saveCostRequest(projectId, costType, payload = {}, actor = {}, requestId = "") {
  const kind = getCostRequestKind(costType);
  const access = await getProjectAccess(projectId, actor);
  const current = requestId ? await getCostRequestRecord(projectId, costType, requestId) : null;
  if (requestId && !current) { const error = new Error(`Không tìm thấy ${kind.label}.`); error.statusCode = 404; throw error; }
  if (current?.status === "approved") {
    const error = new Error(`${kind.label} đã duyệt là bất biến. Hãy lập hồ sơ điều chỉnh/thay thế.`);
    error.statusCode = 409;
    throw error;
  }
  const privileged = isCostAdmin(actor) || access.role === "manager";
  if (current && !privileged && !actorOwnsCostRecord(current, actor)) throw costStatusError(`Bạn chỉ được sửa ${kind.label} do mình tạo.`);
  if (current && !["draft", "rejected"].includes(current.status) && !privileged) throw costStatusError(`Chỉ ${kind.label} Nháp hoặc bị trả lại mới được sửa.`);
  const next = { ...(current?.payload || {}), ...payload };
  next.id = requestId || String(payload.id || `${costType}-${randomUUID()}`);
  next.status = current?.status || "draft";
  next.source = kind.source;
  next.createdByName ||= actor.full_name || actor.username || "";
  next.createdByCode ||= actor.employee_code || actor.username || "";
  next.createdByUsername ||= actor.username || "";
  next.createdByRole ||= actor.role_key || "";
  next.createdAt ||= new Date().toISOString();
  next.updatedByName = actor.full_name || actor.username || "";
  next.updatedAt = new Date().toISOString();
  const saved = await upsertProjectCostRecord(projectId, costType, next, actor);
  if (costType === "payments") {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await syncPaymentEvidenceLinks(projectId, saved.id, next, client);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  return saved;
}

async function transitionCostRequest(projectId, costType, requestId, action, payload = {}, actor = {}) {
  const kind = getCostRequestKind(costType);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query(
      "SELECT * FROM project_cost_records WHERE project_id=$1 AND cost_type=$2 AND id=$3 FOR UPDATE",
      [projectId, costType, requestId],
    );
    if (!current.rowCount) { const error = new Error(`Không tìm thấy ${kind.label}.`); error.statusCode = 404; throw error; }
    const row = current.rows[0];
    const access = await getProjectAccess(projectId, actor);
    const data = { ...(row.payload || {}) };
    const now = new Date().toISOString();
    let status = row.status;
    if (action === "submit") {
      if (!["draft", "rejected"].includes(status)) { const error = new Error("Trạng thái không phù hợp để gửi duyệt."); error.statusCode = 409; throw error; }
      if (!isCostAdmin(actor) && access.role !== "manager" && !actorOwnsCostRecord(row, actor)) throw costStatusError(`Bạn chỉ được gửi ${kind.label} do mình tạo.`);
      if (costType === "payments") await assertPaymentEvidenceAvailable(projectId, data, client);
      status = access.role === "manager" || isCostAdmin(actor) ? "pending_admin" : "pending_pm";
      Object.assign(data, { rejectReason: "", rejectStage: "", rejectedByName: "", rejectedAt: "" });
    } else if (action === "pm-review") {
      if (!(isCostAdmin(actor) || access.role === "manager")) throw costStatusError(`Chỉ PM phụ trách được duyệt ${kind.label}.`);
      if (!["pending", "pending_pm"].includes(status) && !(status === "rejected" && data.rejectStage === "admin")) { const error = new Error("Hồ sơ chưa ở bước PM duyệt."); error.statusCode = 409; throw error; }
      if (payload.decision === "reject") {
        const reason = requireReason(payload, `từ chối ${kind.label}`);
        status = "rejected"; Object.assign(data, { rejectReason: reason, rejectStage: "pm", rejectedByName: actor.full_name || actor.username, rejectedAt: now });
      } else {
        if (costType === "payments") await assertPaymentEvidenceAvailable(projectId, data, client);
        const isLineApproval = payload.lineIndex !== undefined && payload.lineIndex !== null;
        const lineApproval = isLineApproval ? approveCostRequestLine(data.lines, payload, "pm", actor, now) : null;
        const lines = lineApproval
          ? lineApproval.lines
          : normalizeCostRequestLines(payload.lines, data.lines).map((line) => ({
              ...line,
              pmApproved: true,
              pmApprovedByName: actor.full_name || actor.username,
              pmApprovedAt: now,
            }));
        status = !isLineApproval || lineApproval.complete ? "pending_admin" : "pending_pm";
        Object.assign(data, {
          lines,
          pmApprovedByName: status === "pending_admin" ? actor.full_name || actor.username : data.pmApprovedByName || "",
          pmApprovedAt: status === "pending_admin" ? now : data.pmApprovedAt || "",
          rejectReason: "",
          rejectStage: "",
        });
      }
    } else if (action === "admin-review") {
      if (!isCostAdmin(actor)) throw costStatusError(`Chỉ Admin/BLĐ được duyệt cuối ${kind.label}.`);
      if (status !== "pending_admin") { const error = new Error("Hồ sơ chưa ở bước Admin duyệt."); error.statusCode = 409; throw error; }
      if (payload.decision === "reject") {
        const reason = requireReason(payload, `từ chối ${kind.label}`);
        status = "rejected"; Object.assign(data, { rejectReason: reason, rejectStage: "admin", rejectedByName: actor.full_name || actor.username, rejectedAt: now });
      } else {
        if (costType === "payments") await assertPaymentEvidenceAvailable(projectId, data, client);
        const isLineApproval = payload.lineIndex !== undefined && payload.lineIndex !== null;
        const lineApproval = isLineApproval ? approveCostRequestLine(data.lines, payload, "admin", actor, now) : null;
        const lines = lineApproval
          ? lineApproval.lines
          : normalizeCostRequestLines(payload.lines, data.lines).map((line) => ({
              ...line,
              adminApproved: true,
              adminApprovedByName: actor.full_name || actor.username,
              adminApprovedAt: now,
            }));
        status = !isLineApproval || lineApproval.complete ? "approved" : "pending_admin";
        Object.assign(data, {
          lines,
          approvedByName: status === "approved" ? actor.full_name || actor.username : data.approvedByName || "",
          approvedAt: status === "approved" ? now : data.approvedAt || "",
          rejectReason: "",
          rejectStage: "",
        });
      }
    }
    data.status = status;
    data.updatedByName = actor.full_name || actor.username || "";
    data.updatedAt = now;
    const amount = getCostRecordAmount(data);
    const updated = await client.query(
      "UPDATE project_cost_records SET status=$3,amount=$4,payload=$5::jsonb,updated_at=NOW() WHERE project_id=$1 AND id=$2 RETURNING *",
      [projectId, requestId, status, amount, JSON.stringify(data)],
    );
    if (costType === "payments") await syncPaymentEvidenceLinks(projectId, requestId, data, client);
    await client.query("COMMIT");
    return costRecordRowToStateItem(updated.rows[0]);
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

// Admin/BLĐ được xóa hồ sơ bị từ chối hoặc đã duyệt nhầm. Phải xóa cả bản ghi
// chuẩn lẫn bản sao trong JSONB tổng: hydrateCostStateFromTables giữ lại các
// dòng của blob không trùng id bản ghi protected, nên nếu chỉ xóa bảng thì dòng
// cũ sẽ sống lại. Route bắt buộc có lý do và ghi audit trước khi trả kết quả.
async function deleteCostRequest(projectId, costType, requestId, actor = {}) {
  const kind = getCostRequestKind(costType);
  if (!isCostAdmin(actor)) throw costStatusError(`Chỉ Admin/BLĐ được xóa ${kind.label}.`);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query(
      "SELECT * FROM project_cost_records WHERE project_id=$1 AND cost_type=$2 AND id=$3 FOR UPDATE",
      [projectId, costType, requestId],
    );
    if (!current.rowCount) { const error = new Error(`Không tìm thấy ${kind.label}.`); error.statusCode = 404; throw error; }
    const row = current.rows[0];
    if (String(row.status || "") !== "rejected") {
      const error = new Error(`Chỉ xóa được ${kind.label} đã bị từ chối. Hồ sơ đã duyệt phải lập điều chỉnh thay vì xóa.`);
      error.statusCode = 409;
      throw error;
    }
    await client.query("DELETE FROM project_cost_records WHERE project_id=$1 AND cost_type=$2 AND id=$3", [projectId, costType, requestId]);
    const stateResult = await client.query("SELECT state FROM project_cost_state WHERE project_id=$1 FOR UPDATE", [projectId]);
    const state = stateResult.rows[0]?.state;
    if (state && Array.isArray(state[costType])) {
      state[costType] = state[costType].filter((item) => String(item?.id || "") !== String(requestId));
      await client.query("UPDATE project_cost_state SET state=$2::jsonb, updated_at=NOW() WHERE project_id=$1", [projectId, JSON.stringify(state)]);
    }
    await client.query("COMMIT");
    return costRecordRowToStateItem(row);
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

async function deleteProjectCostRecord(projectId, costType, recordId) {
  const current = await pool.query(
    "SELECT * FROM project_cost_records WHERE project_id = $1 AND cost_type = $2 AND id = $3",
    [projectId, costType, recordId],
  );
  const existing = current.rows[0];
  if (existing?.payload?.source === "attendance_review") {
    const error = new Error("Chi phí lương đã sinh từ kỳ đối soát chấm công Admin, không được xóa rời rạc.");
    error.statusCode = 409;
    throw error;
  }
  if (existing?.payload?.source === "external_equipment") {
    const error = new Error("Chi phí thiết bị đã sinh từ thiết bị thuê/mượn, không được xóa rời rạc. Hãy cập nhật/trả/hủy thiết bị thuê/mượn.");
    error.statusCode = 409;
    throw error;
  }
  const result = await pool.query(
    "DELETE FROM project_cost_records WHERE project_id = $1 AND cost_type = $2 AND id = $3 RETURNING *",
    [projectId, costType, recordId],
  );
  return result.rows[0] || null;
}

function safeFileName(value = "file") {
  return String(value || "file").replace(/[^\w.\-() ]+/g, "_").slice(0, 120) || "file";
}

// Tên hiển thị là dữ liệu người dùng, không phải tên vật lý trên ổ đĩa.
// Giữ nguyên Unicode tiếng Việt (NFC), chỉ loại đường dẫn và ký tự điều khiển.
// `safeFileName` phía trên chỉ được dùng cho tên lưu trữ/kind dạng ASCII.
function attachmentDisplayName(value = "attachment.bin") {
  const rawName = String(value || "attachment.bin")
    .split(/[\\/]/)
    .pop()
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f]/g, "_")
    .trim();
  return Array.from(rawName || "attachment.bin").slice(0, 240).join("");
}

const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/zip",
]);

async function saveAttachment(payload = {}, actor = null) {
  assertStorageAvailable();
  const dataUrl = String(payload.dataUrl || "");
  const match = /^data:([^;,]+)?;base64,(.+)$/i.exec(dataUrl);
  if (!match) throw new Error("File đính kèm không hợp lệ.");
  const mimeType = String(match[1] || payload.type || "").trim().toLowerCase();
  if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(mimeType)) {
    const error = new Error("Định dạng file không được phép. Chỉ nhận PDF, ảnh raster, Office, CSV/TXT hoặc ZIP.");
    error.statusCode = 415;
    throw error;
  }
  const buffer = Buffer.from(match[2], "base64");
  const maxSize = Number(process.env.MAX_ATTACHMENT_SIZE || 10 * 1024 * 1024);
  if (buffer.length > maxSize) {
    const error = new Error(`File vượt quá ${Math.round(maxSize / 1024 / 1024)}MB.`);
    error.statusCode = 413;
    throw error;
  }
  const id = randomUUID();
  const projectId = payload.projectId || null;
  const kind = safeFileName(payload.kind || "general").toLowerCase();
  const now = new Date();
  const relativeDir = path.join("uploads", kind, String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, "0"));
  const absoluteDir = path.join(storageRoot, relativeDir);
  fs.mkdirSync(absoluteDir, { recursive: true });
  const originalName = attachmentDisplayName(payload.name || "attachment.bin");
  const storedName = `${id}-${safeFileName(originalName)}`;
  const absolutePath = path.join(absoluteDir, storedName);
  const temporaryPath = `${absolutePath}.uploading-${process.pid}`;
  let fd;
  try {
    fd = fs.openSync(temporaryPath, "wx", 0o600);
    fs.writeFileSync(fd, buffer);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temporaryPath, absolutePath);
  } catch (error) {
    if (fd !== undefined) fs.closeSync(fd);
    try { fs.unlinkSync(temporaryPath); } catch (_) { /* best effort */ }
    throw error;
  }
  const sha256 = createHash("sha256").update(buffer).digest("hex");
  const publicPath = `/api/projects/files/${id}/download`;
  if (projectId && kind === "payment") {
    const duplicate = await pool.query(
      `SELECT * FROM file_attachments
        WHERE project_id=$1 AND file_kind='payment' AND sha256=$2 AND file_size=$3
        ORDER BY created_at DESC LIMIT 1`,
      [projectId, sha256, buffer.length],
    );
    const existingFile = duplicate.rows[0];
    if (existingFile && fs.existsSync(resolveAttachmentStoragePath(existingFile))) {
      try { fs.unlinkSync(absolutePath); } catch (_) { /* best effort */ }
      return {
        id: existingFile.id,
        projectId: existingFile.project_id,
        kind: existingFile.file_kind,
        name: existingFile.original_name,
        type: existingFile.mime_type,
        size: Number(existingFile.file_size || 0),
        sha256: existingFile.sha256,
        lifecycleStatus: existingFile.lifecycle_status,
        url: existingFile.public_path,
        createdAt: existingFile.created_at,
        deduplicated: true,
      };
    }
  }
  let result;
  try {
    result = await pool.query(
      `INSERT INTO file_attachments (
         id, project_id, file_kind, original_name, mime_type, file_size, storage_path, public_path, created_by, sha256, lifecycle_status
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'staged')
       RETURNING *`,
      [id, projectId, kind, originalName, mimeType, buffer.length, absolutePath, publicPath, actor?.id || "", sha256],
    );
  } catch (error) {
    try { fs.unlinkSync(absolutePath); } catch (_) { /* best effort */ }
    throw error;
  }
  const row = result.rows[0];
  return {
    id: row.id,
    projectId: row.project_id,
    kind: row.file_kind,
    name: row.original_name,
    type: row.mime_type,
    size: Number(row.file_size || 0),
    sha256: row.sha256 || sha256,
    lifecycleStatus: row.lifecycle_status || "staged",
    url: row.public_path,
    createdAt: row.created_at,
  };
}

async function getAttachment(fileId) {
  const result = await pool.query("SELECT * FROM file_attachments WHERE id = $1", [fileId]);
  return result.rows[0] || null;
}

async function canAccessAttachment(row, actor) {
  if (!row) return false;
  const workItemAccess = await operationalWork.canAccessAttachment(row.id, actor);
  if (workItemAccess !== null) return workItemAccess;
  if (!row.project_id) return isProjectOperator(actor);
  const access = await getProjectAccess(row.project_id, actor);
  if (!access.view) return false;
  if (row.file_kind !== "payment" || isCostAdmin(actor) || access.role === "manager") return true;
  if (String(row.created_by || "") === String(actor?.id || "")) return true;
  const linked = await pool.query(
    `SELECT r.* FROM payment_evidence e JOIN project_cost_records r ON r.id = e.payment_record_id
      WHERE e.attachment_id = $1`,
    [row.id],
  );
  return linked.rows.some((record) => actorOwnsCostRecord(record, actor));
}

async function canUploadAttachment(payload = {}, actor) {
  if (payload.workItemId) return operationalWork.canAccessWorkItem(actor, payload.workItemId, { write: true });
  // Báo cáo khảo sát có thể chưa gắn dự án nào (khảo sát thường diễn ra trước khi
  // dự án được lập), nên PM/Leader vẫn phải upload được.
  if (!payload.projectId) {
    if (payload.kind !== "handbook-survey") return isCostAdmin(actor);
    return isCostAdmin(actor) || ["project-manager", "project-leader"].includes(actor?.role_key);
  }
  const access = await getProjectAccess(payload.projectId, actor);
  return Boolean(access.view);
}

// Chỉ cho xem inline các định dạng trình duyệt render an toàn. Mọi thứ khác vẫn
// ép tải về để tránh nội dung chủ động chạy trong ngữ cảnh của trang.
const INLINE_VIEWABLE_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/plain",
]);

async function sendAttachment(res, row, { inline = false } = {}) {
  const resolvedPath = resolveAttachmentStoragePath(row);
  if (!row || !resolvedPath || !fs.existsSync(resolvedPath)) {
    sendJson(res, 404, { error: "Không tìm thấy file đính kèm" });
    return;
  }
  if (row.sha256) {
    const actualHash = createHash("sha256").update(fs.readFileSync(resolvedPath)).digest("hex");
    if (!timingSafeEqual(Buffer.from(actualHash, "hex"), Buffer.from(row.sha256, "hex"))) {
      sendJson(res, 409, { error: "Chứng từ không đạt kiểm tra toàn vẹn SHA-256. Vui lòng liên hệ Admin." });
      return;
    }
  }
  const stat = fs.statSync(resolvedPath);
  const mimeType = row.mime_type || "application/octet-stream";
  const canInline = inline && INLINE_VIEWABLE_MIME_TYPES.has(String(mimeType).toLowerCase());
  res.writeHead(200, {
    "content-type": mimeType,
    "content-length": stat.size,
    "content-disposition": canInline
      ? inlineDisposition(row.original_name)
      : attachmentDisposition(row.original_name),
    "cache-control": "no-store, no-cache, must-revalidate",
    "x-content-type-options": "nosniff",
    "x-download-options": "noopen",
  });
  fs.createReadStream(resolvedPath).pipe(res);
}

function toApiHandbookDocument(row = {}) {
  return {
    id: row.id,
    category: row.category || "forms",
    title: row.title || "",
    description: row.description || "",
    url: row.url || row.public_path || "",
    attachmentId: row.attachment_id || "",
    attachmentName: row.original_name || "",
    version: row.version || "v1",
    effectiveDate: dateText(row.effective_date),
    status: row.status || "active",
    milestoneCode: row.milestone_code || "",
    scope: row.scope || "handbook",
    projectId: row.project_id || "",
    projectName: row.project_name || "",
    ownerId: row.owner_id || row.attachment_created_by || "",
    ownerName: row.owner_name || row.updated_by || "",
    ownerEmployeeCode: row.owner_employee_code || "",
    updatedBy: row.updated_by || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function handbookAuditSummary(doc = {}) {
  return {
    title: doc.title || "",
    scope: doc.scope || "handbook",
    projectId: doc.projectId || "",
    projectName: doc.projectName || "",
    category: doc.category || "",
    version: doc.version || "",
    effectiveDate: doc.effectiveDate || "",
    status: doc.status || "",
    milestoneCode: doc.milestoneCode || "",
    attachmentId: doc.attachmentId || "",
    attachmentName: doc.attachmentName || "",
    url: doc.url || "",
    updatedBy: doc.updatedBy || "",
  };
}

function validateHandbookDocument(payload = {}) {
  if (!payload.title || !String(payload.title).trim()) return "Thiếu tên tài liệu";
  const scope = String(payload.scope || "handbook");
  if (!HANDBOOK_SCOPES.includes(scope)) return "Phân vùng tài liệu không hợp lệ";
  const category = String(payload.category || HANDBOOK_SCOPE_CATEGORIES[scope][0]);
  if (!HANDBOOK_SCOPE_CATEGORIES[scope].includes(category)) return "Danh mục tài liệu không hợp lệ với phân vùng đã chọn";
  if (scope === "project" && !isUuid(payload.projectId)) return "Tài liệu dự án phải gắn với một dự án cụ thể";
  if (scope === "survey" && payload.projectId && !isUuid(payload.projectId)) return "Dự án gắn kèm báo cáo khảo sát không hợp lệ";
  if (!payload.url && !payload.attachmentId) return "Cần nhập link hoặc chọn file đã upload";
  if (payload.status && !["active", "draft", "archived"].includes(payload.status)) return "Trạng thái tài liệu không hợp lệ";
  if (payload.milestoneCode && !/^[A-Z0-9_]{2,40}$/.test(String(payload.milestoneCode))) return "Mã milestone tài liệu không hợp lệ";
  if (payload.milestoneCode && !DEFAULT_PROJECT_MILESTONE_CODES.has(String(payload.milestoneCode).trim().toUpperCase())) {
    return "Mã milestone tài liệu phải thuộc danh mục milestone mặc định";
  }
  return "";
}

const HANDBOOK_SELECT = `SELECT h.*, f.original_name, f.public_path,
                              f.created_by AS attachment_created_by,
                              owner.id AS owner_id,
                              owner.full_name AS owner_name,
                              owner.employee_code AS owner_employee_code,
                              p.name AS project_name
       FROM handbook_documents h
       LEFT JOIN file_attachments f ON f.id = h.attachment_id
       LEFT JOIN identity_users owner ON owner.id::text = f.created_by
       LEFT JOIN projects p ON p.id = h.project_id`;

async function fetchHandbookDocumentRow(id) {
  if (!isUuid(id)) return null;
  const result = await pool.query(`${HANDBOOK_SELECT} WHERE h.id = $1`, [id]);
  return result.rows[0] ? toApiHandbookDocument(result.rows[0]) : null;
}

// `actor` là tuỳ chọn: khi truyền vào và người dùng không phải Admin/BLĐ, kết quả bị
// giới hạn theo phân vùng — Tài liệu Phòng không bao giờ rời server, tài liệu dự án
// chỉ trả về cho dự án mà người dùng có quyền truy cập.
async function listHandbookDocuments(filters = {}, actor = null) {
  const params = [];
  const where = [];
  if (filters.scope) {
    params.push(filters.scope);
    where.push(`h.scope = $${params.length}`);
  }
  if (filters.projectId) {
    params.push(filters.projectId);
    where.push(`h.project_id = $${params.length}`);
  }
  if (filters.category) {
    params.push(filters.category);
    where.push(`h.category = $${params.length}`);
  }
  if (filters.milestoneCode) {
    params.push(filters.milestoneCode);
    where.push(`h.milestone_code = $${params.length}`);
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`h.status = $${params.length}`);
  }
  if (filters.effectiveOnly) {
    where.push(`h.status = 'active'`);
    where.push(`(h.effective_date IS NULL OR h.effective_date <= CURRENT_DATE)`);
  }
  if (actor && !isCostAdmin(actor)) {
    const visibleProjects = (await listProjects(actor)).map((project) => project.id);
    params.push(visibleProjects);
    where.push(`(
      (h.scope = 'handbook' AND h.status = 'active' AND (h.effective_date IS NULL OR h.effective_date <= CURRENT_DATE))
      OR (h.scope = 'survey' AND h.status = 'active')
      OR (h.scope = 'project' AND h.status = 'active' AND h.project_id = ANY($${params.length}::uuid[]))
    )`);
  }
  const result = await pool.query(
    `${HANDBOOK_SELECT}
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY h.scope, h.category, h.effective_date DESC NULLS LAST, h.updated_at DESC`,
    params,
  );
  return result.rows.map(toApiHandbookDocument);
}

function getCurrentProjectMilestone(milestones = []) {
  const ordered = [...milestones].sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
  return ordered.find((item) => item.status === "doing")
    || ordered.find((item) => item.status !== "done" && Number(item.progress || 0) > 0)
    || ordered.find((item) => item.status !== "done")
    || ordered[ordered.length - 1]
    || null;
}

function buildHandbookCoverage(documents = [], currentCode = "") {
  const relevant = documents.filter((doc) => !doc.milestoneCode || (currentCode && doc.milestoneCode === currentCode));
  const milestoneScoped = documents.filter((doc) => currentCode && doc.milestoneCode === currentCode);
  const categoryCounts = HANDBOOK_CATEGORIES.reduce((acc, category) => {
    acc[category] = relevant.filter((doc) => (doc.category || "forms") === category).length;
    return acc;
  }, {});
  const missingCategories = REQUIRED_HANDBOOK_CATEGORIES.filter((category) => !categoryCounts[category]);
  return {
    categoryCounts,
    requiredCategories: REQUIRED_HANDBOOK_CATEGORIES,
    missingCategories,
    hasMilestoneScopedDocs: milestoneScoped.length > 0,
    milestoneScopedCount: milestoneScoped.length,
  };
}

async function listProjectHandbookSuggestions(projectId, { limit = 6 } = {}) {
  const [milestones, documents] = await Promise.all([
    listProjectMilestones(projectId),
    listHandbookDocuments({ scope: "handbook", effectiveOnly: true }),
  ]);
  const currentMilestone = getCurrentProjectMilestone(milestones);
  const currentCode = currentMilestone?.code || "";
  const score = (doc) => {
    if (currentCode && doc.milestoneCode === currentCode) return 0;
    if (!doc.milestoneCode) return 1;
    return 2;
  };
  const sortDocuments = (a, b) => (
    score(a) - score(b)
    || String(b.effectiveDate || "").localeCompare(String(a.effectiveDate || ""))
    || String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))
  );
  const scoped = documents
    .filter((doc) => !doc.milestoneCode || doc.milestoneCode === currentCode)
    .sort(sortDocuments)
    .slice(0, limit);
  const fallback = documents
    .sort(sortDocuments)
    .slice(0, limit);
  return {
    projectId,
    currentMilestone,
    coverage: buildHandbookCoverage(documents, currentCode),
    documents: scoped.length ? scoped : fallback,
  };
}

async function upsertHandbookDocument(payload = {}, actor = null) {
  const id = payload.id || randomUUID();
  const scope = HANDBOOK_SCOPES.includes(payload.scope) ? payload.scope : "handbook";
  const result = await pool.query(
    `INSERT INTO handbook_documents (
       id, category, title, description, url, attachment_id, version, effective_date, status, milestone_code, updated_by, scope, project_id, updated_at
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW())
     ON CONFLICT (id) DO UPDATE
     SET category = EXCLUDED.category,
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         url = EXCLUDED.url,
         attachment_id = EXCLUDED.attachment_id,
         version = EXCLUDED.version,
         effective_date = EXCLUDED.effective_date,
         status = EXCLUDED.status,
         milestone_code = EXCLUDED.milestone_code,
         updated_by = EXCLUDED.updated_by,
         scope = EXCLUDED.scope,
         project_id = EXCLUDED.project_id,
         updated_at = NOW()
     RETURNING id`,
    [
      id,
      payload.category || HANDBOOK_SCOPE_CATEGORIES[scope][0],
      String(payload.title || "").trim(),
      payload.description || "",
      payload.url || "",
      payload.attachmentId || null,
      payload.version || "v1",
      payload.effectiveDate || null,
      payload.status || "active",
      payload.milestoneCode ? String(payload.milestoneCode).trim().toUpperCase() : "",
      actor?.full_name || actor?.username || "",
      scope,
      scope === "project" || scope === "survey" ? payload.projectId || null : null,
    ],
  );
  return fetchHandbookDocumentRow(result.rows[0].id);
}

async function deleteHandbookDocument(id) {
  const result = await pool.query("DELETE FROM handbook_documents WHERE id = $1 RETURNING *", [id]);
  return result.rows[0] ? toApiHandbookDocument(result.rows[0]) : null;
}

async function getHandbookDocument(id) {
  return fetchHandbookDocumentRow(id);
}

function dailyAttendanceApprovalStatus(row = {}) {
  const total = Number(row.attendance_rows || 0);
  const approved = Number(row.approved_rows || 0);
  const rejected = Number(row.rejected_rows || 0);
  if (total > 0 && approved === total) return "pm_approved";
  if (total > 0 && rejected === total) return "rejected";
  if (approved > 0) return "partially_approved";
  return "draft";
}

function toApiAttendanceDailyReview(row = {}) {
  const attendanceRows = Number(row.attendance_rows || 0);
  const approvedRows = Number(row.approved_rows || 0);
  const rejectedRows = Number(row.rejected_rows || 0);
  const missingCount = Number(row.missing_count || 0);
  const mismatchCount = Number(row.mismatch_count || 0);
  const compareReasonCount = Number(row.compare_reason_count || 0);
  return {
    id: dateText(row.work_date),
    projectId: row.project_id,
    workDate: dateText(row.work_date),
    status: dailyAttendanceApprovalStatus(row),
    attendanceRows,
    approvedRows,
    pendingRows: Math.max(0, attendanceRows - approvedRows - rejectedRows),
    rejectedRows,
    missingCount,
    mismatchCount,
    otCount: Number(row.ot_count || 0),
    issueCount: missingCount + mismatchCount,
    compareReasonCount,
    exemptCount: Number(row.exempt_count || 0),
    unresolvedIssueCount: Math.max(0, missingCount + mismatchCount - compareReasonCount),
    needsReasonReview: missingCount + mismatchCount > compareReasonCount,
    approvedBy: row.pm_approved_by || "",
    approvedByName: row.pm_approved_by_name || "",
    approvedAt: row.pm_approved_at || null,
    approvalReason: row.pm_approval_reason || "",
  };
}

function toApiAttendanceEditRequest(row = {}) {
  return {
    id: row.id,
    projectId: row.project_id,
    workDate: dateText(row.work_date),
    status: row.status || "pending",
    requestReason: row.request_reason || "",
    requestedBy: row.requested_by || "",
    requestedByName: row.requested_by_name || "",
    requestedByRole: row.requested_by_role || "",
    reviewedBy: row.reviewed_by || "",
    reviewedByName: row.reviewed_by_name || "",
    reviewedAt: row.reviewed_at || null,
    reviewReason: row.review_reason || "",
    closedAt: row.closed_at || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

async function listAttendanceEditRequests(projectId, fromDate = "", toDate = "", status = "") {
  const params = [projectId];
  let where = "";
  if (fromDate) {
    params.push(fromDate);
    where += ` AND work_date >= $${params.length}`;
  }
  if (toDate) {
    params.push(toDate);
    where += ` AND work_date <= $${params.length}`;
  }
  if (status) {
    params.push(status);
    where += ` AND status = $${params.length}`;
  }
  const result = await pool.query(
    `SELECT *
       FROM attendance_edit_requests
      WHERE project_id = $1${where}
      ORDER BY created_at DESC`,
    params,
  );
  return result.rows.map(toApiAttendanceEditRequest);
}

async function requestAttendanceEdit(projectId, payload = {}, actor = null) {
  const workDate = String(payload.workDate || "").trim();
  if (!validIsoCalendarDate(workDate)) {
    const error = new Error("Ngày cần mở sửa phải có định dạng YYYY-MM-DD và là ngày hợp lệ.");
    error.statusCode = 400;
    throw error;
  }
  const reason = requireReason(payload, "yêu cầu PBP mở quyền sửa chấm công");
  const approvedRows = await pool.query(
    `SELECT COUNT(*)::int AS approved_rows
       FROM attendance_entries
      WHERE project_id = $1
        AND work_date = $2
        AND pm_approval_status = 'pm_approved'
        AND COALESCE(source, 'attendance') <> 'progress_update'`,
    [projectId, workDate],
  );
  if (Number(approvedRows.rows[0]?.approved_rows || 0) === 0) {
    const error = new Error("Ngày này chưa bị khóa sau duyệt; Leader có thể sửa trực tiếp.");
    error.statusCode = 409;
    throw error;
  }
  const existing = await pool.query(
    `SELECT *
       FROM attendance_edit_requests
      WHERE project_id = $1
        AND work_date = $2
        AND status IN ('pending', 'approved')
      ORDER BY created_at DESC
      LIMIT 1`,
    [projectId, workDate],
  );
  if (existing.rowCount) {
    const current = toApiAttendanceEditRequest(existing.rows[0]);
    const error = new Error(current.status === "approved"
      ? "PBP đã mở quyền sửa cho ngày này; Leader có thể chỉnh dữ liệu."
      : "Ngày này đã có yêu cầu mở sửa đang chờ PBP duyệt.");
    error.statusCode = 409;
    error.details = { code: "attendance_edit_request_exists", request: current };
    throw error;
  }
  let result;
  try {
    result = await pool.query(
      `INSERT INTO attendance_edit_requests (
         id, project_id, work_date, status, request_reason,
         requested_by, requested_by_name, requested_by_role
       )
       VALUES ($1,$2,$3,'pending',$4,$5,$6,$7)
       RETURNING *`,
      [
        randomUUID(),
        projectId,
        workDate,
        reason,
        actor?.id || "",
        actor?.full_name || actor?.username || "",
        actor?.role_key || "",
      ],
    );
  } catch (error) {
    if (error.code !== "23505") throw error;
    const conflict = new Error("Ngày này đã có yêu cầu mở sửa đang chờ hoặc đã được PBP duyệt.");
    conflict.statusCode = 409;
    throw conflict;
  }
  const request = toApiAttendanceEditRequest(result.rows[0]);
  const project = await pool.query("SELECT name, project_code FROM projects WHERE id = $1", [projectId]);
  const recipients = await resolveRecipients({ scope: "role", roleKey: "department-leadership" });
  await createNotification({
    title: "Yêu cầu mở sửa chấm công đã duyệt",
    body: `${request.requestedByName || "Leader"} yêu cầu mở sửa ngày ${workDate} của ${project.rows[0]?.name || project.rows[0]?.project_code || "dự án"}. Lý do: ${reason}`,
    scope: "role",
    projectId,
    roleKey: "department-leadership",
    priority: "HIGH",
    link: `#/qlda/${projectId}?tab=attendance`,
    source: "attendance_edit_request",
    metadata: { requestId: request.id, workDate, reason },
    dedupeKey: `attendance-edit-request:${request.id}`,
    createdBy: actor?.id || "",
    createdByName: actor?.full_name || actor?.username || "",
  }, recipients);
  return request;
}

async function reviewAttendanceEditRequest(projectId, requestId, payload = {}, actor = null) {
  const status = String(payload.status || "").trim();
  if (!["approved", "rejected"].includes(status)) {
    const error = new Error("Trạng thái xử lý yêu cầu chỉ nhận approved hoặc rejected.");
    error.statusCode = 400;
    throw error;
  }
  const reason = requireReason(payload, status === "approved" ? "PBP duyệt mở sửa chấm công" : "PBP từ chối mở sửa chấm công");
  const result = await pool.query(
    `UPDATE attendance_edit_requests
        SET status = $3,
            reviewed_by = $4,
            reviewed_by_name = $5,
            reviewed_at = NOW(),
            review_reason = $6,
            updated_at = NOW()
      WHERE project_id = $1
        AND id = $2
        AND status = 'pending'
      RETURNING *`,
    [projectId, requestId, status, actor?.id || "", actor?.full_name || actor?.username || "", reason],
  );
  if (!result.rowCount) {
    const current = await pool.query(
      "SELECT * FROM attendance_edit_requests WHERE project_id = $1 AND id = $2",
      [projectId, requestId],
    );
    if (!current.rowCount) return null;
    const error = new Error("Yêu cầu mở sửa đã được xử lý trước đó.");
    error.statusCode = 409;
    throw error;
  }
  const request = toApiAttendanceEditRequest(result.rows[0]);
  if (request.requestedBy) {
    await createNotification({
      title: status === "approved" ? "PBP đã mở quyền sửa chấm công" : "PBP từ chối mở quyền sửa chấm công",
      body: `Ngày ${request.workDate}: ${reason}`,
      scope: "personal",
      projectId,
      priority: status === "approved" ? "HIGH" : "MEDIUM",
      link: `#/qlda/${projectId}?tab=attendance`,
      source: "attendance_edit_request_review",
      metadata: { requestId: request.id, workDate: request.workDate, status, reason },
      dedupeKey: `attendance-edit-request-review:${request.id}:${status}`,
      createdBy: actor?.id || "",
      createdByName: actor?.full_name || actor?.username || "",
    }, [request.requestedBy]);
  }
  return request;
}

async function assertAttendanceMutationAllowed(projectId, workDate, actor = null) {
  if (!["project-leader", "project-support"].includes(actor?.role_key || "")) return;
  if (!validIsoCalendarDate(dateText(workDate))) return;
  const approved = await pool.query(
    `SELECT 1
       FROM attendance_entries
      WHERE project_id = $1
        AND work_date = $2
        AND pm_approval_status = 'pm_approved'
        AND COALESCE(source, 'attendance') <> 'progress_update'
      LIMIT 1`,
    [projectId, dateText(workDate)],
  );
  if (!approved.rowCount) return;
  const unlock = await pool.query(
    `SELECT *
       FROM attendance_edit_requests
      WHERE project_id = $1
        AND work_date = $2
        AND status = 'approved'
      ORDER BY reviewed_at DESC
      LIMIT 1`,
    [projectId, dateText(workDate)],
  );
  if (unlock.rowCount) return;
  const pending = await pool.query(
    `SELECT *
       FROM attendance_edit_requests
      WHERE project_id = $1
        AND work_date = $2
        AND status = 'pending'
      ORDER BY created_at DESC
      LIMIT 1`,
    [projectId, dateText(workDate)],
  );
  const error = new Error(pending.rowCount
    ? "Chấm công đã chuyển HCNS và đang chờ PBP duyệt yêu cầu mở sửa."
    : "Chấm công đã chuyển HCNS và bị khóa với Leader. Hãy gửi yêu cầu PBP mở sửa kèm lý do.");
  error.statusCode = 423;
  error.details = {
    code: "attendance_locked_after_approval",
    workDate: dateText(workDate),
    request: pending.rowCount ? toApiAttendanceEditRequest(pending.rows[0]) : null,
  };
  throw error;
}

/*
 * Legacy monthly review implementation.
 * Kept as a source-level migration reference only; no route or runtime schema
 * uses this block after daily PM approval was introduced.
function summarizeAttendanceReviewRows(rows = [], apiRows = []) {
  const apiByKey = new Map();
  apiRows.forEach((row) => {
    const key = `${row.employeeCode || normalizeLookup(row.fullName)}:${dateText(row.date || row.workDate)}`;
    apiByKey.set(key, Number(row.hoursWorked ?? row.workHours ?? row.hours ?? 0));
  });
  let missingCount = 0;
  let mismatchCount = 0;
  let otCount = 0;
  let exemptCount = 0;
  rows.forEach((row) => {
    if (String(row.attendanceType || "").includes(".OT")) otCount += 1;
    const apiStatus = String(row.apiCheckStatus || "");
    if (apiStatus === "api-exempt") {
      exemptCount += 1;
      return;
    }
    if (["missing_api", "missing-api", "api-invalid", "missing-excel"].includes(apiStatus)) {
      missingCount += 1;
      return;
    }
    if (apiStatus === "hour-diff") {
      mismatchCount += 1;
      return;
    }
    const key = `${row.employeeCode || normalizeLookup(row.fullName)}:${row.workDate}`;
    const apiHours = row.apiHours ?? apiByKey.get(key);
    if (apiHours === undefined || apiHours === null || apiHours === "") {
      return;
    }
    if (Math.abs(Number(apiHours || 0) - Number(row.workHours || 0)) > 0.25) mismatchCount += 1;
  });
  return { missingCount, mismatchCount, otCount, exemptCount };
}

function summarizeAttendanceCompareReasons(rows = []) {
  return rows
    .filter((row) => String(row.approvalReason || "").trim())
    .slice(0, 200)
    .map((row) => ({
      employeeCode: row.employeeCode || "",
      fullName: row.fullName || "",
      workDate: row.workDate || "",
      apiCheckStatus: row.apiCheckStatus || "",
      approvalReason: row.approvalReason || "",
      apiHours: row.apiHours,
      leaderHours: row.leaderHours,
      approvedHours: row.approvedHours,
      diff: row.attendanceCompare?.diff ?? null,
    }));
}

function getAttendanceReviewUnresolvedIssueCount(review = {}) {
  const issueCount = Number(review.missing_count || 0) + Number(review.mismatch_count || 0);
  const payload = review.payload || {};
  const reasonCount = Number(payload.compareReasonCount || 0);
  return Math.max(0, issueCount - reasonCount);
}

async function listAttendanceReviews(projectId) {
  const result = await pool.query(
    "SELECT * FROM attendance_period_reviews WHERE project_id = $1 ORDER BY from_date DESC",
    [projectId],
  );
  return result.rows.map(toApiAttendanceReview);
}

async function createAttendanceReview(projectId, payload = {}, actor = null) {
  const range = normalizeReviewRange(payload);
  const attendanceResponse = await listAttendance(projectId, range.fromDate, range.toDate, { includeProgressUpdates: false });
  const rows = Array.isArray(attendanceResponse) ? attendanceResponse : (attendanceResponse?.rows || []);
  const apiRows = Array.isArray(payload.apiRows) ? payload.apiRows : [];
  const summary = summarizeAttendanceReviewRows(rows, apiRows);
  const compareReasons = summarizeAttendanceCompareReasons(rows);
  const reviewPayload = {
    generatedAt: new Date().toISOString(),
    rows: rows.slice(0, 500),
    apiRows: apiRows.slice(0, 500),
    summary,
    compareReasons,
    compareReasonCount: compareReasons.length,
  };
  const result = await pool.query(
    `INSERT INTO attendance_period_reviews (
       id, project_id, month, from_date, to_date, status, api_rows, attendance_rows,
       missing_count, mismatch_count, ot_count, payload, created_by, updated_at
     )
     VALUES ($1,$2,$3,$4,$5,'draft',$6,$7,$8,$9,$10,$11::jsonb,$12,NOW())
     ON CONFLICT (project_id, month) DO UPDATE
     SET from_date = EXCLUDED.from_date,
         to_date = EXCLUDED.to_date,
         api_rows = EXCLUDED.api_rows,
         attendance_rows = EXCLUDED.attendance_rows,
         missing_count = EXCLUDED.missing_count,
         mismatch_count = EXCLUDED.mismatch_count,
         ot_count = EXCLUDED.ot_count,
         payload = CASE
           WHEN attendance_period_reviews.status = 'admin_approved' THEN attendance_period_reviews.payload || EXCLUDED.payload
           ELSE EXCLUDED.payload
         END,
         created_by = EXCLUDED.created_by,
         status = CASE WHEN attendance_period_reviews.status = 'admin_approved' THEN attendance_period_reviews.status ELSE 'draft' END,
         updated_at = NOW()
     RETURNING *`,
    [
      randomUUID(),
      projectId,
      range.month,
      range.fromDate,
      range.toDate,
      apiRows.length,
      rows.length,
      summary.missingCount,
      summary.mismatchCount,
      summary.otCount,
      JSON.stringify(reviewPayload),
      actor?.id || "",
    ],
  );
  return toApiAttendanceReview(result.rows[0]);
}

async function approveAttendanceReview(projectId, reviewId, payload = {}, actor = null) {
  const reason = requireReason(payload, "duyệt đối soát chấm công");
  const requestedStatus = ATTENDANCE_REVIEW_STATUSES.includes(payload.status) ? payload.status : "";
  const nextStatus = requestedStatus || (isCostAdmin(actor) ? "admin_approved" : "pm_approved");
  if (nextStatus === "admin_approved" && !isCostAdmin(actor)) {
    const error = new Error("Chỉ Admin dự án hoặc Ban lãnh đạo phòng được duyệt Admin kỳ đối soát");
    error.statusCode = 403;
    throw error;
  }
  const currentResult = await pool.query("SELECT * FROM attendance_period_reviews WHERE project_id = $1 AND id = $2", [projectId, reviewId]);
  const currentReview = currentResult.rows[0];
  if (!currentReview) return null;
  const currentStatus = String(currentReview.status || "draft");
  if (currentStatus === "admin_approved") {
    const error = new Error("Kỳ đối soát đã được Admin chốt, không được đổi trạng thái rời rạc.");
    error.statusCode = 409;
    throw error;
  }
  if (currentStatus === "rejected") {
    const error = new Error("Kỳ đối soát đã bị từ chối, cần tính lại kỳ đối soát trước khi duyệt tiếp.");
    error.statusCode = 409;
    throw error;
  }
  if (nextStatus === "pm_approved" && currentStatus !== "draft") {
    const error = new Error("PM chỉ được duyệt kỳ đối soát đang ở trạng thái nháp.");
    error.statusCode = 409;
    throw error;
  }
  if (nextStatus === "admin_approved" && currentStatus !== "pm_approved") {
    const error = new Error("Admin chỉ được chốt kỳ đối soát đã được PM duyệt.");
    error.statusCode = 409;
    throw error;
  }
  if (nextStatus === "rejected" && !["draft", "pm_approved"].includes(currentStatus)) {
    const error = new Error("Chỉ được từ chối kỳ đối soát đang chờ PM/Admin xử lý.");
    error.statusCode = 409;
    throw error;
  }
  const unresolvedIssueCount = getAttendanceReviewUnresolvedIssueCount(currentReview);
  if (nextStatus === "admin_approved" && unresolvedIssueCount > 0 && payload.confirmUnresolvedIssues !== true) {
    const error = new Error(`Kỳ đối soát còn ${unresolvedIssueCount} lỗi thiếu/lệch chưa có lý do xác nhận. Vui lòng bổ sung lý do hoặc xác nhận duyệt ngoại lệ.`);
    error.statusCode = 409;
    throw error;
  }
  const result = await pool.query(
    `UPDATE attendance_period_reviews
        SET status = $3,
            approved_by = $4,
            approved_at = NOW(),
            payload = payload || $5::jsonb,
            updated_at = NOW()
      WHERE project_id = $1 AND id = $2
      RETURNING *`,
    [projectId, reviewId, nextStatus, actor?.id || "", JSON.stringify({
      approvalReason: reason,
      approvalStatus: nextStatus,
      approvalBy: actor?.id || "",
      approvalByName: actor?.full_name || actor?.username || "",
      approvalAt: new Date().toISOString(),
      unresolvedIssueCount,
      unresolvedIssueOverride: nextStatus === "admin_approved" && unresolvedIssueCount > 0,
      unresolvedIssueOverrideReason: nextStatus === "admin_approved" && unresolvedIssueCount > 0 ? reason : "",
    })],
  );
  const review = result.rows[0];
  if (!review) return null;
  let payrollPeriod = null;
  let salaryCostRecord = null;
  if (nextStatus === "admin_approved" && payload.pushToPayroll !== false) {
    payrollPeriod = await calculatePayroll(projectId, dateText(review.from_date), dateText(review.to_date), {
      source: "attendance_review",
      reviewId: review.id,
    });
    salaryCostRecord = await upsertProjectCostRecord(projectId, "salary", {
      id: `salary-review-${review.id}`,
      month: review.month,
      title: `Lương ${review.month}`,
      description: "Tạo từ kỳ đối soát chấm công đã duyệt",
      status: "approved",
      amount: payrollPeriod.personnelCost || 0,
      source: "attendance_review",
      periodId: payrollPeriod.id,
      reviewId: review.id,
    }, actor, { allowProtectedSource: true });
    await pool.query(
      `DELETE FROM project_cost_records
        WHERE project_id = $1
          AND cost_type = 'salary'
          AND id = ANY($2::text[])
          AND payload->>'source' = 'attendance_draft'`,
      [projectId, [`salary-month-${projectId}-${review.month}`, `salary-month-${review.month}`]],
    );
    await pool.query(
      `UPDATE attendance_period_reviews
          SET payload = payload || $3::jsonb,
              updated_at = NOW()
        WHERE project_id = $1 AND id = $2`,
      [projectId, reviewId, JSON.stringify({
        pushedToPayroll: true,
        payrollPeriodId: payrollPeriod.id,
        salaryCostRecordId: salaryCostRecord?.id || "",
        salaryCostAmount: salaryCostRecord?.amount || payrollPeriod.personnelCost || 0,
        unresolvedIssueOverrideCount: unresolvedIssueCount,
        unresolvedIssueOverrideReason: unresolvedIssueCount > 0 ? reason : "",
        pushedAt: new Date().toISOString(),
      })],
    );
  }
  const updated = await pool.query("SELECT * FROM attendance_period_reviews WHERE project_id = $1 AND id = $2", [projectId, reviewId]);
  return toApiAttendanceReview(updated.rows[0] || review);
}

*/
async function listAttendanceDailyReviews(projectId, fromDate = "", toDate = "") {
  const params = [projectId];
  let dateClause = "";
  if (fromDate) {
    params.push(fromDate);
    dateClause += ` AND work_date >= $${params.length}`;
  }
  if (toDate) {
    params.push(toDate);
    dateClause += ` AND work_date <= $${params.length}`;
  }
  const result = await pool.query(
    `SELECT project_id,
            work_date,
            COUNT(*)::int AS attendance_rows,
            COUNT(*) FILTER (WHERE pm_approval_status = 'pm_approved')::int AS approved_rows,
            COUNT(*) FILTER (WHERE pm_approval_status = 'rejected')::int AS rejected_rows,
            COUNT(*) FILTER (
              WHERE api_check_status IN ('missing_api','missing-api','api-invalid','missing-excel')
            )::int AS missing_count,
            COUNT(*) FILTER (WHERE api_check_status = 'hour-diff')::int AS mismatch_count,
            COUNT(*) FILTER (WHERE attendance_type LIKE '%.OT')::int AS ot_count,
            COUNT(*) FILTER (WHERE api_check_status = 'api-exempt')::int AS exempt_count,
            COUNT(*) FILTER (WHERE trim(COALESCE(approval_reason, '')) <> '')::int AS compare_reason_count,
            MAX(pm_approved_by) FILTER (WHERE pm_approval_status = 'pm_approved') AS pm_approved_by,
            MAX(pm_approved_by_name) FILTER (WHERE pm_approval_status = 'pm_approved') AS pm_approved_by_name,
            MAX(pm_approved_at) FILTER (WHERE pm_approval_status = 'pm_approved') AS pm_approved_at,
            MAX(pm_approval_reason) FILTER (WHERE pm_approval_status = 'pm_approved') AS pm_approval_reason
       FROM attendance_entries
      WHERE project_id = $1
        AND COALESCE(source, 'attendance') <> 'progress_update'
        ${dateClause}
      GROUP BY project_id, work_date
      ORDER BY work_date DESC`,
    params,
  );
  return result.rows.map(toApiAttendanceDailyReview);
}

async function approveAttendanceDay(projectId, workDate, payload = {}, actor = null) {
  if (!validIsoCalendarDate(workDate)) {
    const error = new Error("Ngày đối soát phải có định dạng YYYY-MM-DD và là ngày hợp lệ.");
    error.statusCode = 400;
    throw error;
  }
  const requestedStatus = String(payload.status || "pm_approved");
  if (!ATTENDANCE_DAILY_APPROVAL_STATUSES.includes(requestedStatus) || requestedStatus === "draft") {
    const error = new Error("Trạng thái duyệt ngày chỉ nhận pm_approved hoặc rejected.");
    error.statusCode = 400;
    throw error;
  }
  const reason = requireReason(
    payload,
    requestedStatus === "rejected" ? "từ chối chấm công ngày" : "PM duyệt chấm công ngày",
  );
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query(
      `SELECT id, api_check_status, approval_reason
         FROM attendance_entries
        WHERE project_id = $1
          AND work_date = $2
          AND COALESCE(source, 'attendance') <> 'progress_update'
        ORDER BY id
        FOR UPDATE`,
      [projectId, workDate],
    );
    if (!current.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    const issueRows = current.rows.filter((row) => (
      ["missing_api", "missing-api", "api-invalid", "missing-excel", "hour-diff"].includes(String(row.api_check_status || ""))
    ));
    const unresolvedIssueCount = issueRows.filter((row) => !String(row.approval_reason || "").trim()).length;
    if (requestedStatus === "pm_approved" && unresolvedIssueCount > 0 && payload.confirmUnresolvedIssues !== true) {
      const error = new Error(`Ngày ${workDate} còn ${unresolvedIssueCount} dòng thiếu/lệch chưa có lý do. Vui lòng bổ sung lý do hoặc xác nhận duyệt ngoại lệ.`);
      error.statusCode = 409;
      throw error;
    }
    await client.query(
      `UPDATE attendance_entries
          SET pm_approval_status = $3,
              pm_approved_by = CASE WHEN $3 = 'pm_approved' THEN $4 ELSE '' END,
              pm_approved_by_name = CASE WHEN $3 = 'pm_approved' THEN $5 ELSE '' END,
              pm_approved_at = CASE WHEN $3 = 'pm_approved' THEN NOW() ELSE NULL END,
              pm_approval_reason = $6,
              updated_at = NOW()
        WHERE project_id = $1
          AND work_date = $2
          AND COALESCE(source, 'attendance') <> 'progress_update'`,
      [
        projectId,
        workDate,
        requestedStatus,
        actor?.id || "",
        actor?.full_name || actor?.username || "",
        reason,
      ],
    );
    if (requestedStatus === "pm_approved") {
      await client.query(
        `UPDATE attendance_edit_requests
            SET status = 'closed',
                closed_at = NOW(),
                updated_at = NOW()
          WHERE project_id = $1
            AND work_date = $2
            AND status = 'approved'`,
        [projectId, workDate],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const reviews = await listAttendanceDailyReviews(projectId, workDate, workDate);
  return reviews[0] || null;
}

async function reconcileAssetShipments(projectId = "") {
  const params = [];
  let filter = "";
  if (projectId) {
    params.push(projectId);
    filter = `AND s.project_id = $${params.length}`;
  }
  const result = await pool.query(
    `SELECT s.id AS shipment_id, s.project_id, s.to_holder_type, s.to_holder_ref,
            target_project.id AS target_project_id,
            i.asset_id, i.in_condition, a.status AS asset_status, a.current_holder_type, a.current_project_id
       FROM asset_shipments s
       JOIN asset_shipment_items i ON i.shipment_id = s.id
       JOIN assets a ON a.id = i.asset_id
       LEFT JOIN LATERAL (
         SELECT p.id
           FROM projects p
          WHERE p.id = s.project_id
             OR p.id::text = trim(s.to_holder_ref)
             OR (trim(coalesce(p.project_code, '')) <> '' AND lower(trim(p.project_code)) = lower(trim(s.to_holder_ref)))
          ORDER BY CASE
            WHEN p.id = s.project_id THEN 0
            WHEN p.id::text = trim(s.to_holder_ref) THEN 1
            ELSE 2
          END
          LIMIT 1
       ) target_project ON TRUE
      WHERE s.status IN ('RECEIVED_FULL','RECEIVED_PARTIAL')
        AND i.received_flag = TRUE
        ${filter}`,
    params,
  );
  const stats = { scanned: result.rowCount, updated: 0, skipped: 0, unresolved: 0 };
  for (const row of result.rows) {
    const targetProjectId = row.to_holder_type === "PROJECT" ? (row.target_project_id || null) : null;
    if (row.to_holder_type === "PROJECT" && !targetProjectId) {
      stats.unresolved += 1;
      continue;
    }
    const targetHolder = row.to_holder_type === "PROJECT" ? "PROJECT" : "WAREHOUSE";
    const targetStatus = ["DAMAGED", "BROKEN"].includes(row.in_condition) ? "BROKEN" : (targetHolder === "PROJECT" ? "IN_USE" : "AVAILABLE");
    const changed = row.asset_status !== targetStatus
      || row.current_holder_type !== targetHolder
      || String(row.current_project_id || "") !== String(targetProjectId || "");
    if (!changed) {
      stats.skipped += 1;
      continue;
    }
    await pool.query(
      `UPDATE assets
          SET status = $2,
              current_holder_type = $3,
              current_project_id = $4,
              updated_at = NOW()
        WHERE id = $1`,
      [row.asset_id, targetStatus, targetHolder, targetProjectId],
    );
    await insertAssetLog(pool, row.asset_id, row.asset_status, targetStatus, "Reconcile phiếu chuyển đã nhận", "SHIPMENT_RECONCILE", row.shipment_id);
    stats.updated += 1;
  }
  return stats;
}

async function getProjectEquipmentState(projectId) {
  const reconcile = await reconcileAssetShipments(projectId);
  const [companyAssets, externalEquipment, pendingShipments] = await Promise.all([
    listAssets({ projectId }),
    listExternalEquipment(projectId),
    listProjectPendingShipments(projectId),
  ]);
  const currentCompanyAssets = companyAssets.filter((asset) => asset.status !== "IN_TRANSIT");
  const inTransitItems = pendingShipments.reduce(
    (sum, shipment) => sum + (shipment.items || []).filter((item) => !item.receivedFlag).length,
    0,
  );
  const receivedItems = pendingShipments.reduce(
    (sum, shipment) => sum + (shipment.items || []).filter((item) => item.receivedFlag).length,
    0,
  );
  const externalCount = externalEquipment.reduce((sum, item) => sum + Number(item.quantity || 1), 0);
  const issueCount = companyAssets.filter((asset) => ["BROKEN", "REPAIR"].includes(asset.status)).length
    + externalEquipment.filter((item) => isOverdue(item.expectedReturnDate) && !item.actualReturnDate).length;
  return {
    projectId,
    currentCompanyAssets,
    inTransitShipments: pendingShipments,
    externalEquipment,
    inProject: currentCompanyAssets,
    inTransit: pendingShipments,
    external: externalEquipment,
    reconcile,
    counts: {
      company: currentCompanyAssets.length,
      currentCompany: currentCompanyAssets.length,
      inTransitShipments: pendingShipments.length,
      pendingShipments: pendingShipments.length,
      inTransitItems,
      pendingItems: inTransitItems,
      receivedItems,
      external: externalCount,
      issues: issueCount,
    },
    generatedAt: new Date().toISOString(),
  };
}

async function listAssetHistory(assetId) {
  const [asset, logs, shipments] = await Promise.all([
    pool.query(
      `SELECT a.*, p.name AS current_project_name, v.name AS vendor_name
         FROM assets a
         LEFT JOIN projects p ON p.id = a.current_project_id
         LEFT JOIN asset_vendors v ON v.id = a.vendor_id
        WHERE a.id = $1`,
      [assetId],
    ),
    pool.query(
      `SELECT * FROM asset_status_logs WHERE asset_id = $1 ORDER BY changed_at DESC LIMIT 200`,
      [assetId],
    ),
    pool.query(
      `SELECT s.id, s.shipment_code, s.status, s.created_at, s.dispatched_at, s.received_at,
              s.from_holder_type, s.from_holder_ref, s.to_holder_type, s.to_holder_ref,
              p.name AS project_name, p_from.name AS from_project_name, p_to.name AS to_project_name,
              i.out_condition, i.in_condition, i.exception_type, i.exception_note
         FROM asset_shipment_items i
         JOIN asset_shipments s ON s.id = i.shipment_id
         LEFT JOIN projects p ON p.id = s.project_id
         LEFT JOIN projects p_from ON p_from.id::text = s.from_holder_ref
         LEFT JOIN projects p_to ON p_to.id::text = s.to_holder_ref
        WHERE i.asset_id = $1
        ORDER BY s.created_at DESC`,
      [assetId],
    ),
  ]);
  const statusLogs = logs.rows.map((row) => ({
    id: row.id,
    oldStatus: row.old_status || "",
    newStatus: row.new_status || "",
    reason: row.reason || "",
    refType: row.ref_type || "",
    refId: row.ref_id || "",
    changedByEmail: row.changed_by_email || "",
    changedAt: row.changed_at,
  }));
  return {
    assetId,
    asset: asset.rowCount ? toApiAsset(asset.rows[0]) : null,
    statusLogs,
    logs: statusLogs,
    shipments: shipments.rows.map((row) => ({
      id: row.id,
      shipmentCode: row.shipment_code,
      status: row.status,
      projectName: row.project_name || "",
      fromProjectName: row.from_project_name || "",
      toProjectName: row.to_project_name || "",
      fromHolderType: row.from_holder_type,
      fromHolderRef: row.from_holder_ref || "",
      toHolderType: row.to_holder_type,
      toHolderRef: row.to_holder_ref || "",
      outCondition: row.out_condition || "",
      inCondition: row.in_condition || "",
      exceptionType: row.exception_type || "",
      exceptionNote: row.exception_note || "",
      createdAt: row.created_at,
      dispatchedAt: row.dispatched_at,
      receivedAt: row.received_at,
    })),
  };
}

function getImportRows(payload = {}) {
  if (Array.isArray(payload.rows)) return payload.rows;
  if (Array.isArray(payload.items)) return payload.items;
  return [];
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function offlineAttendanceChecksum(payload = {}) {
  let hash = 2166136261;
  const text = stableStringify(payload);
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).toUpperCase().padStart(7, "0");
}

function normalizeAttendanceQrPart(payload = {}) {
  const raw = typeof payload.qrText === "string" ? JSON.parse(payload.qrText) : (payload.part || payload);
  const part = raw && typeof raw === "object" ? raw : {};
  if (part.type !== "attendance_offline") throw new Error("QR không phải dữ liệu chấm công offline.");
  if (Number(part.version || 0) !== 1) throw new Error("Phiên bản QR chấm công không được hỗ trợ.");
  const batchId = String(part.batchId || "").trim();
  const workDate = String(part.workDate || "").slice(0, 10);
  const partIndex = Number(part.partIndex || 0);
  const partTotal = Number(part.partTotal || 0);
  const items = Array.isArray(part.items) ? part.items : [];
  if (!batchId) throw new Error("QR thiếu mã bộ.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate)) throw new Error("QR thiếu ngày công hợp lệ.");
  if (!Number.isInteger(partIndex) || partIndex < 1) throw new Error("QR thiếu số thứ tự phần.");
  if (!Number.isInteger(partTotal) || partTotal < partIndex) throw new Error("QR thiếu tổng số phần hợp lệ.");
  if (!items.length) throw new Error("QR không có dòng chấm công.");
  const checksumPayload = {
    type: part.type,
    version: Number(part.version),
    batchId,
    projectId: part.projectId || "",
    projectCode: part.projectCode || "",
    workDate,
    leader: part.leader || "",
    partIndex,
    partTotal,
    items,
  };
  const expectedChecksum = offlineAttendanceChecksum(checksumPayload);
  if (String(part.checksum || "").toUpperCase() !== expectedChecksum) throw new Error("QR sai mã kiểm tra, vui lòng quét/in lại.");
  return {
    ...checksumPayload,
    checksum: expectedChecksum,
  };
}

function toApiAttendanceQrSession(row = {}) {
  const parts = row.parts || {};
  const partTotal = Number(row.part_total || 0);
  const scanned = Object.keys(parts)
    .map((key) => Number(key))
    .filter((value) => Number.isInteger(value) && value > 0)
    .sort((a, b) => a - b);
  const missingParts = Array.from({ length: partTotal }, (_, index) => index + 1)
    .filter((partNumber) => !parts[String(partNumber)]);
  return {
    id: row.id,
    projectId: row.project_id,
    batchId: row.batch_id,
    projectCode: row.project_code || "",
    workDate: dateText(row.work_date),
    leader: row.leader || "",
    partTotal,
    scannedParts: scanned,
    scannedCount: scanned.length,
    missingParts,
    complete: missingParts.length === 0 && partTotal > 0,
    status: row.status || "collecting",
    items: Array.isArray(row.payload?.items) ? row.payload.items : [],
    payload: row.payload || {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listAttendanceQrSessions(projectId, workDate = "") {
  const params = [projectId];
  let where = "project_id = $1";
  if (workDate) {
    params.push(workDate);
    where += ` AND work_date = $${params.length}`;
  }
  const result = await pool.query(
    `SELECT * FROM attendance_qr_sessions WHERE ${where} ORDER BY updated_at DESC LIMIT 30`,
    params,
  );
  return result.rows.map(toApiAttendanceQrSession);
}

async function upsertAttendanceQrSessionPart(projectId, payload = {}, actor = null) {
  const project = await getProjectRow(projectId);
  if (!project) throw new Error("Không tìm thấy dự án.");
  const part = normalizeAttendanceQrPart(payload);
  if (part.projectId && String(part.projectId) !== String(projectId)) throw new Error("QR không thuộc dự án đang mở.");
  if (part.projectCode && project.project_code && String(part.projectCode) !== String(project.project_code)) throw new Error("Mã dự án trong QR không khớp.");
  const existing = await pool.query(
    "SELECT * FROM attendance_qr_sessions WHERE project_id = $1 AND batch_id = $2",
    [projectId, part.batchId],
  );
  const current = existing.rows[0];
  const parts = { ...(current?.parts || {}) };
  if (current && Number(current.part_total || 0) !== part.partTotal) throw new Error("Tổng số QR của bộ này không khớp phiên đang lưu.");
  if (current && dateText(current.work_date) !== part.workDate) throw new Error("Ngày công của QR không khớp phiên đang lưu.");
  parts[String(part.partIndex)] = part;
  const scannedCount = Object.keys(parts).length;
  const complete = scannedCount >= part.partTotal && Array.from({ length: part.partTotal }, (_, index) => parts[String(index + 1)]).every(Boolean);
  const items = complete
    ? Array.from({ length: part.partTotal }, (_, index) => parts[String(index + 1)])
      .flatMap((item) => item.items || [])
    : [];
  const sessionPayload = {
    type: "attendance_offline",
    version: 1,
    batchId: part.batchId,
    projectId,
    projectCode: part.projectCode || project.project_code || "",
    workDate: part.workDate,
    leader: part.leader || "",
    items,
  };
  const result = await pool.query(
    `INSERT INTO attendance_qr_sessions (
       id, project_id, batch_id, project_code, work_date, leader, part_total, parts, payload, status, created_by, updated_at
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,NOW())
     ON CONFLICT (project_id, batch_id) DO UPDATE
     SET parts = EXCLUDED.parts,
         payload = EXCLUDED.payload,
         status = EXCLUDED.status,
         updated_at = NOW()
     RETURNING *`,
    [
      current?.id || randomUUID(),
      projectId,
      part.batchId,
      part.projectCode || project.project_code || "",
      part.workDate,
      part.leader || actor?.full_name || actor?.username || "",
      part.partTotal,
      JSON.stringify(parts),
      JSON.stringify(sessionPayload),
      complete ? "complete" : "collecting",
      actor?.id || "",
    ],
  );
  return toApiAttendanceQrSession(result.rows[0]);
}

async function deleteAttendanceQrSession(projectId, batchId) {
  const result = await pool.query(
    "DELETE FROM attendance_qr_sessions WHERE project_id = $1 AND batch_id = $2 RETURNING *",
    [projectId, batchId],
  );
  return result.rows[0] ? toApiAttendanceQrSession(result.rows[0]) : null;
}

async function previewImportRows(projectId, type, payload = {}) {
  const rows = getImportRows(payload);
  const staff = type === "attendance" ? await listProjectStaff(projectId) : [];
  return rows.map((row, index) => {
    if (type === "attendance" && isCompanyAttendance(row, staff)) return {
      index: index + 1, data: row, errors: [], valid: true, skipped: true, skipReason: "Nhân sự công ty không nhập vào chấm công ngày",
    };
    let error = "";
    if (type === "attendance") error = validateAttendance(row);
    else if (type === "staff") error = validateStaff(row);
    else if (type === "tasks") error = validateTask(row);
    else if (type === "estimate") error = String(row.content || row.description || row.title || "").trim() ? "" : "Thiếu nội dung chi phí";
    else error = "Loại import không được hỗ trợ";
    return {
      index: index + 1,
      data: row,
      errors: error ? [error] : [],
      valid: !error,
    };
  });
}

async function confirmImportRows(projectId, type, payload = {}, actor = null) {
  const preview = await previewImportRows(projectId, type, payload);
  const invalid = preview.filter((row) => row.errors.length);
  if (invalid.length) {
    return { imported: 0, rows: preview, errors: invalid };
  }
  const imported = [];
  for (const row of preview) {
    if (row.skipped) continue;
    if (type === "attendance") imported.push(await createAttendance(projectId, row.data, actor));
    if (type === "staff") imported.push(await upsertProjectStaff(projectId, row.data));
    if (type === "tasks") imported.push(await createProjectTask(projectId, row.data));
    if (type === "estimate") {
      const store = (await getProjectCostState(projectId)).state || {};
      store.estimateRows = [...(Array.isArray(store.estimateRows) ? store.estimateRows : []), { ...row.data, id: row.data.id || `estimate-${randomUUID()}` }];
      await saveProjectCostState(projectId, store, actor);
      imported.push(row.data);
    }
  }
  return { imported: imported.length, rows: imported, errors: [], skippedCompany: preview.filter((row) => row.skipped).length };
}

async function sendProjectExport(res, projectId, type, searchParams) {
  if (type === "attendance-month") {
    const fromDate = searchParams.get("fromDate") || "";
    const toDate = searchParams.get("toDate") || "";
    const rows = await listAttendance(projectId, fromDate, toDate);
    sendXlsx(res, `bang-cong-${projectId}.xlsx`, [
      ["Ngày", "Mã NV", "Họ tên", "Thời gian thực hiện", "Loại chấm công", "Nội dung công việc", "Khối lượng hoàn thành"],
      ...rows.map((row) => [
        row.workDate,
        row.employeeCode,
        row.fullName,
        row.workHours,
        row.attendanceType,
        row.workName,
        row.quantity,
      ]),
    ], "Bang cong");
    return true;
  }
  if (type === "salary") {
    const periodId = searchParams.get("periodId") || "";
    const periods = await listPayrollPeriods(projectId);
    const period = periods.find((item) => item.id === periodId) || periods[0];
    if (!period) return false;
    sendXlsx(res, `bang-luong-${projectId}.xlsx`, [
      ["STT", "Họ tên", "FSI/Thời vụ", "Mức ngày", "Giờ thường", "Giờ OT", "Lương cơ bản", "Lương dự án", "Lương OT", "Phụ cấp chuyên cần", "Tổng cộng"],
      ...period.results.map((row, index) => [
        index + 1,
        row.fullName,
        row.employeeType,
        row.projectSalaryDay,
        row.normalHours,
        row.otHours,
        row.baseAmount,
        row.projectAmount,
        row.otAmount,
        row.attendanceSalary,
        row.totalSalary,
      ]),
    ], "Luong du an");
    return true;
  }
  return false;
}

function buildAttendanceWhere(projectId, fromDate = "", toDate = "", options = {}) {
  const params = [projectId];
  let where = "project_id = $1";
  if (!options.includeProgressUpdates) {
    where += " AND COALESCE(source, 'attendance') <> 'progress_update'";
  }
  if (fromDate) {
    params.push(fromDate);
    where += ` AND work_date >= $${params.length}`;
  }
  if (toDate) {
    params.push(toDate);
    where += ` AND work_date <= $${params.length}`;
  }
  const staffSearch = String(options.staffSearch || "").trim();
  if (staffSearch) {
    params.push(`%${staffSearch.toLowerCase()}%`);
    where += ` AND (LOWER(full_name) LIKE $${params.length} OR LOWER(employee_code) LIKE $${params.length})`;
  }
  return { where, params };
}

async function listAttendance(projectId, fromDate = "", toDate = "", options = {}) {
  const { where, params } = buildAttendanceWhere(projectId, fromDate, toDate, options);
  const page = Number(options.page || 0);
  const pageSize = Number(options.pageSize || 0);
  const usePaging = page > 0 && pageSize > 0;
  const queryParams = [...params];
  let limitClause = "";
  if (usePaging) {
    queryParams.push(pageSize, (page - 1) * pageSize);
    limitClause = ` LIMIT $${queryParams.length - 1} OFFSET $${queryParams.length}`;
  }
  const result = await pool.query(
    `SELECT * FROM attendance_entries WHERE ${where} ORDER BY work_date DESC, full_name, task_slot${limitClause}`,
    queryParams,
  );
  const rows = result.rows.map(toApiAttendance);
  if (!usePaging) return rows;
  const countResult = await pool.query(`SELECT COUNT(*)::int AS total FROM attendance_entries WHERE ${where}`, params);
  return {
    rows,
    total: Number(countResult.rows[0]?.total || 0),
    page,
    pageSize,
  };
}

async function summarizeAttendance(projectId, fromDate = "", toDate = "", options = {}) {
  const { where, params } = buildAttendanceWhere(projectId, fromDate, toDate, options);
  const result = await pool.query(
    `SELECT
       COUNT(*)::int AS row_count,
       COUNT(DISTINCT employee_code)::int AS staff_count,
       COALESCE(SUM(work_hours), 0)::numeric AS total_hours,
       COALESCE(SUM(CASE WHEN attendance_type LIKE '%.OT' THEN work_hours ELSE 0 END), 0)::numeric AS ot_hours,
       COALESCE(SUM(CASE WHEN attendance_type LIKE 'NS%' THEN quantity ELSE 0 END), 0)::numeric AS productivity_quantity,
       MIN(work_date) AS from_date,
       MAX(work_date) AS to_date
     FROM attendance_entries
     WHERE ${where}`,
    params,
  );
  const row = result.rows[0] || {};
  return {
    rowCount: Number(row.row_count || 0),
    staffCount: Number(row.staff_count || 0),
    totalHours: Number(row.total_hours || 0),
    otHours: Number(row.ot_hours || 0),
    productivityQuantity: Number(row.productivity_quantity || 0),
    fromDate: dateText(row.from_date),
    toDate: dateText(row.to_date),
  };
}

async function listAttendanceTracklist(projectId, monthValue = "", options = {}) {
  const range = monthRange(monthValue);
  const fromDate = options.fromDate || range.fromDate;
  const toDate = options.toDate || range.toDate;
  return listAttendance(projectId, fromDate, toDate, {
    includeProgressUpdates: false,
    staffSearch: options.staffSearch || "",
  });
}

// ===== Hỗ trợ Bảng theo dõi công công khai =====

function normalizeTracklistText(value = "") {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .trim()
    .toLowerCase();
}

// Chống dò pass: khoá theo IP sau 8 lần sai trong 10 phút.
const publicTracklistFailures = new Map();
const PUBLIC_TRACKLIST_MAX_FAILURES = 8;
const PUBLIC_TRACKLIST_WINDOW_MS = 10 * 60 * 1000;

function publicTracklistClientKey(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return forwarded || req.socket?.remoteAddress || "unknown";
}

function checkPublicTracklistThrottle(req) {
  const entry = publicTracklistFailures.get(publicTracklistClientKey(req));
  if (!entry || entry.count < PUBLIC_TRACKLIST_MAX_FAILURES) return { allowed: true };
  const elapsed = Date.now() - entry.at;
  if (elapsed >= PUBLIC_TRACKLIST_WINDOW_MS) {
    publicTracklistFailures.delete(publicTracklistClientKey(req));
    return { allowed: true };
  }
  return { allowed: false, retryAfterSeconds: Math.ceil((PUBLIC_TRACKLIST_WINDOW_MS - elapsed) / 1000) };
}

function registerPublicTracklistFailure(req) {
  const key = publicTracklistClientKey(req);
  const entry = publicTracklistFailures.get(key);
  if (!entry || Date.now() - entry.at >= PUBLIC_TRACKLIST_WINDOW_MS) {
    publicTracklistFailures.set(key, { count: 1, at: Date.now() });
    return;
  }
  entry.count += 1;
  entry.at = Date.now();
}

function clearPublicTracklistFailures(req) {
  publicTracklistFailures.delete(publicTracklistClientKey(req));
}

// Chỉ trả thông tin đủ để dựng tiêu đề và danh sách tháng. Tuyệt đối không trả
// project_code vì đó chính là pass của bảng công.
async function getPublicTracklistProject(projectId) {
  const result = await pool.query(
    "SELECT id, name, start_date, end_date FROM projects WHERE id = $1",
    [projectId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    name: row.name || "",
    startDate: dateText(row.start_date),
    endDate: dateText(row.end_date),
  };
}

function matchesPublicTracklistPass(projectCode = "", pass = "") {
  const candidates = new Set(
    [String(projectCode || ""), String(projectCode || "").replace(/^F/i, "")]
      .filter(Boolean)
      .map(normalizeTracklistText),
  );
  return candidates.has(normalizeTracklistText(pass));
}

// Khoá cá nhân là số điện thoại: mã NV/họ tên ai cũng đoán được, còn SĐT thì
// chỉ chính chủ biết. So khớp theo 9 số cuối để không lệch giữa 0912…, +84912…
function normalizeTracklistPhone(value = "") {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length > 9 ? digits.slice(-9) : digits;
}

async function resolvePublicTracklist(projectId, payload = {}) {
  const phoneText = String(payload.phone ?? payload.employee ?? "").trim();
  const pass = String(payload.pass || "").trim();
  const monthValue = String(payload.month || "").trim();
  if (!phoneText) return { status: 400, error: "Vui lòng nhập số điện thoại của bạn." };
  const phoneKey = normalizeTracklistPhone(phoneText);
  if (phoneKey.length < 9) return { status: 400, error: "Số điện thoại không hợp lệ (cần đủ 10 số)." };

  const projectResult = await pool.query(
    "SELECT id, name, project_code, start_date, end_date FROM projects WHERE id = $1",
    [projectId],
  );
  const project = projectResult.rows[0];
  if (!project) return { status: 404, error: "Không tìm thấy dự án từ liên kết Bảng theo dõi công." };
  if (!matchesPublicTracklistPass(project.project_code, pass)) {
    return { status: 403, error: "Pass dự án không đúng." };
  }

  // Tháng sai định dạng sẽ khiến monthRange trả khoảng rỗng và lộ toàn bộ lịch
  // sử chấm công, nên chốt về tháng hiện tại thay vì để trống.
  const safeMonth = /^\d{4}-\d{2}$/.test(monthValue) ? monthValue : new Date().toISOString().slice(0, 7);
  const range = monthRange(safeMonth);
  const [staffRows, attendanceRows, taskRows, salaryProfiles] = await Promise.all([
    listProjectStaff(projectId),
    listAttendance(projectId, range.fromDate, range.toDate, { includeProgressUpdates: false }),
    listProjectTasks(projectId),
    listProjectSalaryProfiles(projectId),
  ]);

  const staff = staffRows.find((item) => normalizeTracklistPhone(item.phone) === phoneKey);
  if (!staff) {
    // Báo lỗi chung để người dò không biết SĐT nào có trong dự án.
    return { status: 403, error: "Số điện thoại không khớp nhân sự nào của dự án này. Liên hệ Leader/PM để cập nhật SĐT." };
  }
  const entries = attendanceRows
    .filter((entry) => entry.employeeCode === staff.employeeCode)
    .sort((a, b) => String(a.workDate).localeCompare(String(b.workDate)) || Number(a.taskSlot || 0) - Number(b.taskSlot || 0));

  // Chỉ trả về đúng nhân sự được tra cứu, không lộ danh sách nhân sự dự án.
  return {
    data: {
      project: {
        id: project.id,
        name: project.name || "",
        startDate: dateText(project.start_date),
        endDate: dateText(project.end_date),
      },
      month: safeMonth,
      employeeName: staff.fullName || "",
      staff,
      entries,
      tasks: taskRows,
      salaryProfiles,
    },
  };
}

async function applyProjectAttendanceExemption(projectId, payload = {}) {
  const result = await pool.query(
    `SELECT p.leader, ps.employee_code, ps.full_name
       FROM projects p
       LEFT JOIN project_staff ps
         ON ps.project_id=p.id AND ps.status='active'
        AND (lower(trim(p.leader))=lower(trim(ps.full_name)) OR lower(trim(p.leader)) LIKE lower(trim(ps.full_name)) || ' (%)')
      WHERE p.id=$1
      LIMIT 1`,
    [projectId],
  );
  const leader = result.rows[0];
  if (!leader) return payload;
  const byCode = leader.employee_code && String(payload.employeeCode || "").trim().toLowerCase() === String(leader.employee_code).trim().toLowerCase();
  const byName = (leader.full_name || leader.leader) && String(payload.fullName || "").trim().toLowerCase() === String(leader.full_name || leader.leader).trim().toLowerCase();
  if (!byCode && !byName) return payload;
  return {
    ...payload,
    apiCheckStatus: "api-exempt",
    apiHours: null,
    approvalReason: "",
    attendanceCompare: {
      ...(payload.attendanceCompare || {}),
      label: "Miễn API theo Leader dự án",
      exempt: true,
      exemptionSource: "project-leader",
      employeeCode: leader.employee_code || payload.employeeCode || "",
    },
  };
}

async function createAttendance(projectId, payload, actor = null) {
  payload = await resolveAttendanceTask(projectId, payload);
  payload = await applyProjectAttendanceExemption(projectId, payload);
  if (payload.source !== "progress_update") {
    await assertAttendanceMutationAllowed(projectId, payload.workDate, actor);
  }
  const duplicate = await pool.query(
    `SELECT * FROM attendance_entries
     WHERE project_id = $1
       AND employee_code = $2
       AND work_date = $3
       AND attendance_type = $4
       AND lower(trim(coalesce(work_name, ''))) = lower(trim($5))
       AND work_hours = $6
       AND quantity = $7
       AND COALESCE(source, 'attendance') = $8
     LIMIT 1`,
    [
      projectId,
      payload.employeeCode.trim(),
      payload.workDate,
      payload.attendanceType,
      payload.workName?.trim() || "",
      Number(payload.workHours || 0),
      Number(payload.quantity || 0),
      payload.source === "progress_update" ? "progress_update" : "attendance",
    ],
  );
  if (duplicate.rows[0]) {
    if (payload.workTaskId && !duplicate.rows[0].work_task_id) {
      const linked = await pool.query(
        `UPDATE attendance_entries
            SET work_task_id = $3,
                pm_approval_status = 'draft',
                pm_approved_by = '',
                pm_approved_by_name = '',
                pm_approved_at = NULL,
                pm_approval_reason = '',
                updated_at = NOW()
          WHERE project_id = $1 AND id = $2
          RETURNING *`,
        [projectId, duplicate.rows[0].id, payload.workTaskId],
      );
      if (linked.rows[0]?.source !== "progress_update") {
        await invalidateAttendanceDraftPayroll(projectId, [linked.rows[0].work_date]);
      }
      return toApiAttendance(linked.rows[0]);
    }
    return toApiAttendance(duplicate.rows[0]);
  }
  const result = await pool.query(
    `INSERT INTO attendance_entries (
       id, project_id, employee_code, full_name, work_date, task_slot, work_hours, attendance_type,
      work_task_id, work_name, quantity, check_result, is_valid, source, note,
      api_hours, leader_hours, approved_hours, api_check_status, approval_reason, attendance_compare
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
             $16, $17, $18, $19, $20, $21)
     RETURNING *`,
    [
      randomUUID(),
      projectId,
      payload.employeeCode.trim(),
      payload.fullName.trim(),
      payload.workDate,
      Number(payload.taskSlot || 1),
      Number(payload.workHours || 0),
      payload.attendanceType,
      payload.workTaskId || null,
      payload.workName?.trim() || "",
      Number(payload.quantity || 0),
      payload.checkResult || "OK",
      payload.isValid !== false,
      payload.source === "progress_update" ? "progress_update" : "attendance",
      payload.note || "",
      payload.apiHours === null || payload.apiHours === undefined ? null : Number(payload.apiHours || 0),
      payload.leaderHours === null || payload.leaderHours === undefined ? null : Number(payload.leaderHours || 0),
      payload.approvedHours === null || payload.approvedHours === undefined ? null : Number(payload.approvedHours || 0),
      payload.apiCheckStatus || "",
      payload.approvalReason || "",
      JSON.stringify(payload.attendanceCompare || {}),
    ],
  );
  if (result.rows[0]?.source !== "progress_update") {
    await invalidateAttendanceDraftPayroll(projectId, [result.rows[0].work_date]);
  }
  return toApiAttendance(result.rows[0]);
}

async function getAttendanceById(projectId, attendanceId) {
  const result = await pool.query(
    "SELECT * FROM attendance_entries WHERE project_id = $1 AND id = $2",
    [projectId, attendanceId],
  );
  return result.rows[0] ? toApiAttendance(result.rows[0]) : null;
}

async function updateAttendance(projectId, attendanceId, payload, actor = null) {
  payload = await resolveAttendanceTask(projectId, payload);
  payload = await applyProjectAttendanceExemption(projectId, payload);
  if (payload.source !== "progress_update") {
    await assertAttendanceMutationAllowed(projectId, payload.workDate, actor);
  }
  const result = await pool.query(
    `UPDATE attendance_entries
     SET work_hours = $3,
         attendance_type = $4,
         work_task_id = $5,
         work_name = $6,
         quantity = $7,
         check_result = $8,
         is_valid = $9,
         note = $10,
         api_hours = $11,
         leader_hours = $12,
         approved_hours = $13,
         api_check_status = $14,
         approval_reason = $15,
         attendance_compare = $16,
         pm_approval_status = 'draft',
         pm_approved_by = '',
         pm_approved_by_name = '',
         pm_approved_at = NULL,
         pm_approval_reason = '',
         updated_at = NOW()
     WHERE project_id = $1 AND id = $2
     RETURNING *`,
    [
      projectId,
      attendanceId,
      Number(payload.workHours || 0),
      payload.attendanceType,
      payload.workTaskId || null,
      payload.workName?.trim() || "",
      Number(payload.quantity || 0),
      payload.checkResult || "OK",
      payload.isValid !== false,
      payload.note || "",
      payload.apiHours === null || payload.apiHours === undefined ? null : Number(payload.apiHours || 0),
      payload.leaderHours === null || payload.leaderHours === undefined ? null : Number(payload.leaderHours || 0),
      payload.approvedHours === null || payload.approvedHours === undefined ? null : Number(payload.approvedHours || 0),
      payload.apiCheckStatus || "",
      payload.approvalReason || "",
      JSON.stringify(payload.attendanceCompare || {}),
    ],
  );
  if (result.rows[0]?.source !== "progress_update") {
    await invalidateAttendanceDraftPayroll(projectId, [result.rows[0].work_date]);
  }
  return result.rows[0] ? toApiAttendance(result.rows[0]) : null;
}

async function deleteAttendance(projectId, attendanceId, actor = null) {
  const current = await pool.query(
    "SELECT work_date, source FROM attendance_entries WHERE project_id = $1 AND id = $2",
    [projectId, attendanceId],
  );
  if (current.rows[0]?.source !== "progress_update") {
    await assertAttendanceMutationAllowed(projectId, current.rows[0]?.work_date, actor);
  }
  const result = await pool.query("DELETE FROM attendance_entries WHERE project_id = $1 AND id = $2 RETURNING work_date, source", [
    projectId,
    attendanceId,
  ]);
  if (result.rows[0] && result.rows[0].source !== "progress_update") {
    await invalidateAttendanceDraftPayroll(projectId, [result.rows[0].work_date]);
  }
  return result.rowCount > 0;
}

async function calculateProjectEquipmentCost(projectId, fromDate, toDate) {
  const [equipment, holidaySet] = await Promise.all([
    pool.query(
      `SELECT e.*, p.start_date AS project_start_date, p.end_date AS project_end_date
       FROM project_external_equipment e
       JOIN projects p ON p.id = e.project_id
       WHERE e.project_id = $1`,
      [projectId],
    ),
    getNonWorkingDaySet(),
  ]);
  const details = equipment.rows
    .map((row) => {
      const billing = calculateExternalBilling(row, holidaySet, fromDate, toDate);
      return {
        id: row.id,
        batchId: row.batch_id || "",
        batchName: row.batch_name || "",
        temporaryCode: row.temporary_code,
        name: row.name,
        quantity: Number(row.quantity || 1),
        billingStartDate: billing.billingEffectiveStartDate,
        billingEndDate: billing.billingEndDate,
        dailyCost: billing.dailyCost,
        billableDays: billing.billableDays,
        amount: billing.accruedCost,
      };
    })
    .filter((item) => item.billableDays > 0 && item.dailyCost > 0);
  return {
    total: details.reduce((sum, item) => sum + item.amount, 0),
    details,
  };
}

const payrollCalculationQueues = new Map();

async function calculatePayrollUnlocked(projectId, fromDate, toDate, options = {}) {
  if (!fromDate || !toDate || new Date(fromDate) > new Date(toDate)) {
    throw new Error("Khoảng ngày tính lương không hợp lệ");
  }
  const source = options.source || "manual";
  const reviewId = options.reviewId || null;
  const nextStatus = source === "attendance_review" ? "admin_approved" : source === "attendance_draft" ? "draft" : "calculated";
  const existingPeriod = await pool.query(
    "SELECT * FROM salary_periods WHERE project_id = $1 AND from_date = $2 AND to_date = $3",
    [projectId, fromDate, toDate],
  );
  const existing = existingPeriod.rows[0];
  if (existing?.status === "admin_approved" && String(existing.review_id || "") !== String(reviewId || "")) {
    const error = new Error("Kỳ lương đã được chốt từ đối soát chấm công Admin, không được tính lại thủ công.");
    error.statusCode = 409;
    throw error;
  }

  const staffResult = await pool.query("SELECT * FROM project_staff WHERE project_id = $1", [projectId]);
  const ctvStaffRows = staffResult.rows.filter(isCtvStaff);
  const profileResult = await pool.query(
    `SELECT * FROM project_salary_profiles
      WHERE project_id = $1
        AND start_date <= $3
        AND (end_date IS NULL OR end_date >= $2)
      ORDER BY start_date DESC, created_at DESC`,
    [projectId, fromDate, toDate],
  );
  const salaryProfiles = profileResult.rows;
  const attendanceResult = await pool.query(
    `SELECT * FROM attendance_entries
     WHERE project_id = $1
       AND work_date BETWEEN $2 AND $3
       AND is_valid = TRUE
       AND COALESCE(source, 'attendance') <> 'progress_update'`,
    [projectId, fromDate, toDate],
  );
  const attendanceEmployeeCodes = new Set(attendanceResult.rows.map((entry) => String(entry.employee_code || "").trim()));
  const salaryStaffRows = ctvStaffRows.filter((staff) => attendanceEmployeeCodes.has(String(staff.employee_code || "").trim()));
  const taskResult = await pool.query("SELECT * FROM project_tasks WHERE project_id = $1", [projectId]);
  const taskById = new Map(taskResult.rows.map((task) => [task.id, task]));
  const attendanceByEmployee = new Map();
  attendanceResult.rows.forEach((entry) => {
    const key = String(entry.employee_code || "").trim();
    if (!attendanceByEmployee.has(key)) attendanceByEmployee.set(key, []);
    attendanceByEmployee.get(key).push(entry);
  });
  const staffByEmployee = new Map(salaryStaffRows.map((staff) => [String(staff.employee_code || "").trim(), staff]));
  const missingProfileDates = new Set();
  attendanceResult.rows.forEach((entry) => {
    const staff = staffByEmployee.get(String(entry.employee_code || "").trim());
    if (!staff || isLeaderStaff(staff) || findSalaryProfileForDate(salaryProfiles, entry.work_date)) return;
    missingProfileDates.add(dateText(entry.work_date));
  });
  if (missingProfileDates.size) {
    const error = new Error(`Chưa có profile lương áp dụng cho ngày: ${[...missingProfileDates].sort().slice(0, 10).join(", ")}`);
    error.statusCode = 409;
    throw error;
  }
  const periodResult = await pool.query(
    `INSERT INTO salary_periods (id, project_id, from_date, to_date, status, source, review_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (project_id, from_date, to_date) DO UPDATE
     SET status = EXCLUDED.status,
         source = EXCLUDED.source,
         review_id = EXCLUDED.review_id,
         updated_at = NOW()
     RETURNING *`,
    [randomUUID(), projectId, fromDate, toDate, nextStatus, source, reviewId],
  );
  const period = periodResult.rows[0];
  await pool.query("DELETE FROM salary_employee_results WHERE salary_period_id = $1", [period.id]);
  const salarySettings = await getProjectSalarySettings(projectId);

  const rows = [];
  for (const staff of salaryStaffRows) {
    const entries = attendanceByEmployee.get(String(staff.employee_code || "").trim()) || [];
    let normalHours = 0;
    let otHours = 0;
    let totalQuantity = 0;
    let projectAmount = 0;
    let otAmount = 0;

    const profileBreakdown = new Map();
    entries.forEach((entry) => {
      const hours = Number(entry.work_hours || 0);
      const quantity = Number(entry.quantity || 0);
      const isOt = entry.attendance_type.endsWith(".OT");
      const isProductivity = entry.attendance_type.startsWith("NS");
      const task = taskById.get(entry.work_task_id);
      const productivity = Number(task?.productivity_hours || 0);
      const activeProfile = isLeaderStaff(staff) ? null : findSalaryProfileForDate(salaryProfiles, entry.work_date);
      const rate = Number(activeProfile?.project_salary_day ?? 0);
      const otRate = new Date(entry.work_date).getDay() === 0
        ? Number(activeProfile?.ot_rate_sunday ?? 2)
        : Number(activeProfile?.ot_rate_weekday ?? 1.5);
      const profileKey = activeProfile?.id || (isLeaderStaff(staff) ? "leader-no-project-salary" : "no-profile");
      const profileName = activeProfile?.name || (isLeaderStaff(staff) ? "Leader không áp lương dự án" : "Chưa có profile lương");
      let amount = 0;

      if (isProductivity && productivity > 0) {
        amount = (quantity / productivity) * rate;
        totalQuantity += quantity;
      } else {
        amount = (hours / 8) * rate;
      }

      const detail = profileBreakdown.get(profileKey) || {
        id: profileKey,
        name: profileName,
        projectSalaryDay: rate,
        otRateWeekday: Number(activeProfile?.ot_rate_weekday ?? 1.5),
        otRateSunday: Number(activeProfile?.ot_rate_sunday ?? 2),
        normalHours: 0,
        otHours: 0,
        projectAmount: 0,
        otAmount: 0,
      };

      if (isOt) {
        otHours += hours;
        const lineAmount = amount * otRate;
        otAmount += lineAmount;
        detail.otHours += hours;
        detail.otAmount += lineAmount;
      } else {
        normalHours += hours;
        projectAmount += amount;
        detail.normalHours += hours;
        detail.projectAmount += amount;
      }
      profileBreakdown.set(profileKey, detail);
    });

    const profileBreakdownRows = [...profileBreakdown.values()].map((item) => ({
      ...item,
      normalHours: Number(item.normalHours.toFixed(2)),
      otHours: Number(item.otHours.toFixed(2)),
      projectAmount: Number(item.projectAmount.toFixed(2)),
      otAmount: Number(item.otAmount.toFixed(2)),
    }));
    const profileNames = [...new Set(profileBreakdownRows.map((item) => item.name).filter(Boolean))].join(", ");
    const weightedHours = profileBreakdownRows.reduce((sum, item) => sum + item.normalHours + item.otHours, 0);
    const weightedRate = weightedHours > 0
      ? profileBreakdownRows.reduce((sum, item) => sum + (item.projectSalaryDay * (item.normalHours + item.otHours)), 0) / weightedHours
      : 0;

    const baseAmount = ((normalHours + otHours) / 8) * Number(staff.base_salary_day || 0);
    const attendanceSalary = normalHours > salarySettings.attendanceBonusMinHours
      ? (normalHours / 8) * salarySettings.attendanceBonusDay
      : 0;
    const totalSalary = baseAmount + projectAmount + otAmount + attendanceSalary;
    const result = await pool.query(
      `INSERT INTO salary_employee_results (
         id, salary_period_id, project_id, employee_code, full_name, employee_type, base_salary_day,
         project_salary_day, salary_profile_names, salary_profile_breakdown, normal_hours, ot_hours, total_quantity, base_amount, project_amount,
         ot_amount, attendance_salary, total_salary
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14, $15, $16, $17, $18)
       RETURNING *`,
      [
        randomUUID(),
        period.id,
        projectId,
        staff.employee_code,
        staff.full_name,
        staff.employee_type || "",
        Number(staff.base_salary_day || 0),
        Number(weightedRate.toFixed(2)),
        profileNames,
        JSON.stringify(profileBreakdownRows),
        normalHours,
        otHours,
        totalQuantity,
        baseAmount,
        projectAmount,
        otAmount,
        attendanceSalary,
        totalSalary,
      ],
    );
    rows.push(toApiSalaryResult(result.rows[0]));
  }

  const equipment = await calculateProjectEquipmentCost(projectId, fromDate, toDate);
  const payrollPeriod = toApiSalaryPeriod(period, rows, equipment);
  if (source === "attendance_draft") {
    const month = String(fromDate || "").slice(0, 7);
    await pool.query(
      `DELETE FROM project_cost_records
        WHERE project_id = $1
          AND cost_type = 'salary'
          AND id = $2
          AND status <> 'approved'`,
      [projectId, `salary-month-${month}`],
    );
    await upsertProjectCostRecord(projectId, "salary", {
      id: `salary-month-${projectId}-${month}`,
      month,
      title: `Lương CTV ${month}`,
      description: "Bản nháp tự tính từ chấm công CTV",
      status: "draft",
      amount: payrollPeriod.personnelCost || 0,
      source: "attendance_draft",
      periodId: payrollPeriod.id,
      staffCount: payrollPeriod.results.length,
      results: payrollPeriod.results,
    }, null, { allowProtectedSource: true });
  }
  return payrollPeriod;
}

async function calculatePayroll(projectId, fromDate, toDate, options = {}) {
  const key = `${projectId}:${fromDate}:${toDate}`;
  const previous = payrollCalculationQueues.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(() => calculatePayrollUnlocked(projectId, fromDate, toDate, options));
  payrollCalculationQueues.set(key, current);
  try {
    return await current;
  } finally {
    if (payrollCalculationQueues.get(key) === current) payrollCalculationQueues.delete(key);
  }
}

async function invalidateAttendanceDraftPayroll(projectId, workDates = []) {
  const months = [...new Set(workDates
    .map((value) => dateText(value).slice(0, 7))
    .filter((value) => /^\d{4}-\d{2}$/.test(value)))];
  if (!months.length) return;
  await pool.query(
    `DELETE FROM project_cost_records
      WHERE project_id = $1
        AND cost_type = 'salary'
        AND month = ANY($2::text[])
        AND payload->>'source' = 'attendance_draft'`,
    [projectId, months],
  );
  await pool.query(
    `DELETE FROM salary_periods
      WHERE project_id = $1
        AND source = 'attendance_draft'
        AND to_char(from_date, 'YYYY-MM') = ANY($2::text[])`,
    [projectId, months],
  );
}

async function invalidateAllAttendanceDraftPayroll(projectId) {
  await pool.query(
    `DELETE FROM project_cost_records
      WHERE project_id = $1
        AND cost_type = 'salary'
        AND payload->>'source' = 'attendance_draft'`,
    [projectId],
  );
  await pool.query(
    "DELETE FROM salary_periods WHERE project_id = $1 AND source = 'attendance_draft'",
    [projectId],
  );
}

async function ensureAttendanceDraftPayrollPeriods(projectId) {
  const monthResult = await pool.query(
    `SELECT DISTINCT to_char(a.work_date, 'YYYY-MM') AS month
       FROM attendance_entries a
       JOIN project_staff s
         ON s.project_id = a.project_id
        AND trim(s.employee_code) = trim(a.employee_code)
      WHERE a.project_id = $1
        AND a.is_valid = TRUE
        AND COALESCE(a.source, 'attendance') <> 'progress_update'
        AND (
          upper(trim(COALESCE(s.employee_code, ''))) LIKE 'CTV%'
          OR upper(trim(COALESCE(s.employee_type, ''))) = 'CTV'
          OR upper(trim(COALESCE(s.role, ''))) = 'CTV'
          OR upper(trim(COALESCE(s.external_role, ''))) = 'CTV'
        )
      ORDER BY month`,
    [projectId],
  );
  for (const row of monthResult.rows) {
    const range = monthRange(row.month);
    if (!range.fromDate || !range.toDate) continue;
    const existingResult = await pool.query(
      "SELECT status, source FROM salary_periods WHERE project_id = $1 AND from_date = $2 AND to_date = $3",
      [projectId, range.fromDate, range.toDate],
    );
    const existing = existingResult.rows[0];
    if (existing?.status === "admin_approved" || existing?.source === "attendance_review") continue;
    const costResult = await pool.query(
      "SELECT status FROM project_cost_records WHERE project_id = $1 AND cost_type = 'salary' AND id = $2",
      [projectId, `salary-month-${projectId}-${row.month}`],
    );
    if (costResult.rows[0]?.status === "approved") continue;
    if (!existing || existing.status !== "draft" || existing.source !== "attendance_draft" || !costResult.rows[0]) {
      await calculatePayroll(projectId, range.fromDate, range.toDate, { source: "attendance_draft" });
    }
  }
}

async function listPayrollPeriods(projectId) {
  await ensureAttendanceDraftPayrollPeriods(projectId);
  const periods = await pool.query(
    "SELECT * FROM salary_periods WHERE project_id = $1 ORDER BY from_date DESC",
    [projectId],
  );
  const results = await pool.query("SELECT * FROM salary_employee_results WHERE project_id = $1", [projectId]);
  const byPeriod = new Map();
  results.rows.forEach((row) => {
    if (!byPeriod.has(row.salary_period_id)) byPeriod.set(row.salary_period_id, []);
    byPeriod.get(row.salary_period_id).push(toApiSalaryResult(row));
  });
  return Promise.all(periods.rows.map(async (period) => {
    const fromDate = dateText(period.from_date);
    const toDate = dateText(period.to_date);
    const equipment = await calculateProjectEquipmentCost(projectId, fromDate, toDate);
    return toApiSalaryPeriod(period, byPeriod.get(period.id) || [], equipment);
  }));
}

function secureCredentialMatches(actual = "", expected = "") {
  if (!actual || !expected) return false;
  const actualHash = createHash("sha256").update(String(actual)).digest();
  const expectedHash = createHash("sha256").update(String(expected)).digest();
  return timingSafeEqual(actualHash, expectedHash);
}

function isHttpsRequest(req) {
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  return forwardedProto === "https" || Boolean(req.socket?.encrypted);
}

function validIsoCalendarDate(value = "") {
  const text = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const parsed = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text;
}

function normalizeHrFilterText(value = "") {
  return String(value || "")
    .normalize("NFD")
    .replace(/\u0111/g, "d")
    .replace(/\u0110/g, "D")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function matchesHrEmployeeFilter(row = {}, employeeCode = "", employeeName = "") {
  const rowCode = String(row.employee_code || row.employeeCode || "").trim().toLowerCase();
  const rowName = normalizeHrFilterText(row.full_name || row.fullName || "");
  return (!employeeCode || rowCode === employeeCode.trim().toLowerCase())
    && (!employeeName || rowName.includes(normalizeHrFilterText(employeeName)));
}

function validateHrPayrollRequest(req, searchParams) {
  if (hrPayrollApiKey.length < 32) {
    return { status: 503, error: "API lương HCNS chưa được cấu hình an toàn trên máy chủ." };
  }
  if (hrPayrollRequireHttps && !isHttpsRequest(req)) {
    return { status: 426, error: "API lương HCNS chỉ chấp nhận kết nối HTTPS." };
  }
  if (!secureCredentialMatches(req.headers["x-hr-api-key"] || "", hrPayrollApiKey)) {
    return { status: 401, error: "API key HCNS không hợp lệ." };
  }
  const month = String(searchParams.get("month") || "").trim();
  const workDate = String(searchParams.get("workDate") || "").trim();
  const requestedFromDate = String(searchParams.get("fromDate") || "").trim();
  const requestedToDate = String(searchParams.get("toDate") || "").trim();
  const dateModeCount = Number(Boolean(month)) + Number(Boolean(workDate)) + Number(Boolean(requestedFromDate || requestedToDate));
  if (dateModeCount !== 1) {
    return { status: 400, error: "Chọn đúng một kiểu thời gian: month, workDate hoặc cặp fromDate/toDate." };
  }
  let fromDate = "";
  let toDate = "";
  let dateMode = "";
  if (month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return { status: 400, error: "month phải có định dạng YYYY-MM." };
    }
    const range = monthRange(month);
    fromDate = range.fromDate;
    toDate = range.toDate;
    dateMode = "month";
  } else if (workDate) {
    if (!validIsoCalendarDate(workDate)) return { status: 400, error: "workDate phải có định dạng YYYY-MM-DD và là ngày hợp lệ." };
    fromDate = workDate;
    toDate = workDate;
    dateMode = "day";
  } else {
    if (!validIsoCalendarDate(requestedFromDate) || !validIsoCalendarDate(requestedToDate)) {
      return { status: 400, error: "fromDate và toDate đều bắt buộc, theo định dạng YYYY-MM-DD." };
    }
    if (requestedFromDate > requestedToDate) return { status: 400, error: "fromDate không được sau toDate." };
    const rangeDays = Math.floor((new Date(`${requestedToDate}T00:00:00Z`) - new Date(`${requestedFromDate}T00:00:00Z`)) / 86400000) + 1;
    if (rangeDays > 366) return { status: 400, error: "Khoảng thời gian API HCNS không được vượt quá 366 ngày." };
    fromDate = requestedFromDate;
    toDate = requestedToDate;
    dateMode = fromDate === toDate ? "day" : "range";
  }
  const projectId = String(searchParams.get("projectId") || "").trim();
  if (projectId && !isUuid(projectId)) {
    return { status: 400, error: "projectId không hợp lệ." };
  }
  const projectCode = String(searchParams.get("projectCode") || "").trim();
  if (projectCode.length > 100 || /[\u0000-\u001f\u007f]/.test(projectCode)) {
    return { status: 400, error: "projectCode không hợp lệ." };
  }
  const projectName = String(searchParams.get("projectName") || "").trim();
  if (projectName.length > 240 || /[\u0000-\u001f\u007f]/.test(projectName)) {
    return { status: 400, error: "projectName không hợp lệ." };
  }
  if ([projectId, projectCode, projectName].filter(Boolean).length > 1) {
    return { status: 400, error: "Chỉ truyền một trong ba tham số projectCode, projectName hoặc projectId." };
  }
  const employeeCode = String(searchParams.get("employeeCode") || "").trim();
  if (employeeCode.length > 100 || /[\u0000-\u001f\u007f]/.test(employeeCode)) {
    return { status: 400, error: "employeeCode không hợp lệ." };
  }
  const employeeName = String(searchParams.get("employeeName") || "").trim();
  if (employeeName.length > 240 || /[\u0000-\u001f\u007f]/.test(employeeName)) {
    return { status: 400, error: "employeeName không hợp lệ." };
  }
  const periodStatus = String(searchParams.get("status") || "all").trim().toLowerCase();
  if (!["all", "approved", "pm_approved"].includes(periodStatus)) {
    return { status: 400, error: "status chỉ nhận all, approved hoặc pm_approved; HCNS chỉ được đọc dữ liệu đã được PM duyệt." };
  }
  const format = String(searchParams.get("format") || "json").trim().toLowerCase();
  if (!["json", "xlsx"].includes(format)) {
    return { status: 400, error: "format chỉ nhận json hoặc xlsx." };
  }
  return {
    month,
    workDate,
    fromDate,
    toDate,
    dateMode,
    projectId,
    projectCode,
    projectName,
    employeeCode,
    employeeName,
    periodStatus: periodStatus === "approved" ? "pm_approved" : periodStatus,
    format,
  };
}

function mergeHrPayrollResults(periods = []) {
  const byEmployee = new Map();
  periods.flatMap((period) => period.results || []).forEach((row) => {
    const key = String(row.employeeCode || row.employee_code || row.fullName || row.full_name || "").trim().toUpperCase();
    if (!key) return;
    if (!byEmployee.has(key)) {
      byEmployee.set(key, { ...row });
      return;
    }
    const current = byEmployee.get(key);
    [
      "normalHours", "otHours", "totalQuantity", "baseAmount", "projectAmount",
      "otAmount", "attendanceSalary", "totalSalary",
    ].forEach((field) => {
      const snake = field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
      current[field] = Number(current[field] ?? current[snake] ?? 0) + Number(row[field] ?? row[snake] ?? 0);
    });
    current.baseSalaryDay = Number(current.baseSalaryDay ?? current.base_salary_day ?? row.baseSalaryDay ?? row.base_salary_day ?? 0);
    current.projectSalaryDay = Number(current.projectSalaryDay ?? current.project_salary_day ?? row.projectSalaryDay ?? row.project_salary_day ?? 0);
  });
  return [...byEmployee.values()];
}

function selectHrPayrollPeriod(periods = [], fromDate = "", toDate = "") {
  if (!periods.length) return null;
  const fullMonth = periods
    .filter((period) => dateText(period.from_date || period.fromDate) === fromDate && dateText(period.to_date || period.toDate) === toDate)
    .sort((left, right) => String(right.updated_at || right.updatedAt || "").localeCompare(String(left.updated_at || left.updatedAt || "")))[0];
  if (fullMonth) return fullMonth;
  const sorted = periods.slice().sort((left, right) => dateText(left.from_date || left.fromDate).localeCompare(dateText(right.from_date || right.fromDate)));
  return {
    ...sorted[0],
    id: sorted.map((period) => period.id).filter(Boolean).join(","),
    from_date: fromDate,
    to_date: toDate,
    status: sorted.every((period) => period.status === "admin_approved") ? "admin_approved" : "combined",
    source: sorted.some((period) => period.source === "attendance_review") ? "attendance_review" : "combined",
    review_id: sorted.map((period) => period.review_id || period.reviewId).filter(Boolean).join(","),
    results: mergeHrPayrollResults(sorted),
  };
}

function groupRowsByProject(rows = []) {
  const grouped = new Map();
  rows.forEach((row) => {
    const key = String(row.project_id || row.projectId || "");
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  });
  return grouped;
}

function buildHrPayrollPreviewResults(staffRows = [], attendanceRows = [], taskRows = [], profiles = [], settings = {}) {
  const taskById = new Map(taskRows.map((task) => [String(task.id || ""), task]));
  const attendanceByEmployee = new Map();
  attendanceRows
    .filter((entry) => entry.is_valid !== false)
    .forEach((entry) => {
      const key = String(entry.employee_code || "").trim().toUpperCase();
      if (!attendanceByEmployee.has(key)) attendanceByEmployee.set(key, []);
      attendanceByEmployee.get(key).push(entry);
    });
  const results = [];
  const warnings = [];
  staffRows.filter(isCtvStaff).forEach((staff) => {
    const employeeCode = String(staff.employee_code || "").trim();
    const entries = attendanceByEmployee.get(employeeCode.toUpperCase()) || [];
    if (!entries.length) return;
    let normalHours = 0;
    let otHours = 0;
    let totalQuantity = 0;
    let projectAmount = 0;
    let otAmount = 0;
    const missingProfileDates = new Set();
    const profileBreakdown = new Map();
    entries.forEach((entry) => {
      const hours = Number(entry.work_hours || 0);
      const quantity = Number(entry.quantity || 0);
      const attendanceType = String(entry.attendance_type || "").toUpperCase();
      const isOt = attendanceType.includes("OT");
      const isProductivity = attendanceType.startsWith("NS");
      const task = taskById.get(String(entry.work_task_id || ""));
      const productivity = Number(task?.productivity_hours || 0);
      const profile = isLeaderStaff(staff) ? null : findSalaryProfileForDate(profiles, entry.work_date);
      if (!profile && !isLeaderStaff(staff)) missingProfileDates.add(dateText(entry.work_date));
      const rate = Number(profile?.project_salary_day || 0);
      const sunday = new Date(`${dateText(entry.work_date)}T00:00:00Z`).getUTCDay() === 0;
      const otRate = Number(sunday ? (profile?.ot_rate_sunday ?? 2) : (profile?.ot_rate_weekday ?? 1.5));
      const amount = isProductivity && productivity > 0
        ? (quantity / productivity) * rate
        : (hours / 8) * rate;
      if (isProductivity) totalQuantity += quantity;
      const profileKey = profile?.id || "missing-profile";
      const profileDetail = profileBreakdown.get(profileKey) || {
        id: profileKey,
        name: profile?.name || "Chưa có profile lương",
        projectSalaryDay: rate,
        otRateWeekday: Number(profile?.ot_rate_weekday ?? 1.5),
        otRateSunday: Number(profile?.ot_rate_sunday ?? 2),
        normalHours: 0,
        otHours: 0,
        projectAmount: 0,
        otAmount: 0,
      };
      if (isOt) {
        otHours += hours;
        const lineAmount = amount * otRate;
        otAmount += lineAmount;
        profileDetail.otHours += hours;
        profileDetail.otAmount += lineAmount;
      } else {
        normalHours += hours;
        projectAmount += amount;
        profileDetail.normalHours += hours;
        profileDetail.projectAmount += amount;
      }
      profileBreakdown.set(profileKey, profileDetail);
    });
    const breakdownRows = [...profileBreakdown.values()].map((item) => ({
      ...item,
      normalHours: Number(item.normalHours.toFixed(2)),
      otHours: Number(item.otHours.toFixed(2)),
      projectAmount: Number(item.projectAmount.toFixed(2)),
      otAmount: Number(item.otAmount.toFixed(2)),
    }));
    const profileNames = [...new Set(breakdownRows.map((item) => item.name).filter(Boolean))].join(", ");
    const weightedHours = breakdownRows.reduce((sum, item) => sum + item.normalHours + item.otHours, 0);
    const weightedRate = weightedHours > 0
      ? breakdownRows.reduce((sum, item) => sum + item.projectSalaryDay * (item.normalHours + item.otHours), 0) / weightedHours
      : 0;
    const baseAmount = ((normalHours + otHours) / 8) * Number(staff.base_salary_day || 0);
    const attendanceBonus = normalHours > Number(settings.attendance_bonus_min_hours ?? 160)
      ? (normalHours / 8) * Number(settings.attendance_bonus_day ?? 10000)
      : 0;
    if (missingProfileDates.size) {
      warnings.push({
        code: "missing_salary_profile",
        employeeCode,
        fullName: staff.full_name || "",
        dates: [...missingProfileDates].sort(),
        message: `Nhân sự ${employeeCode} thiếu profile lương cho ${missingProfileDates.size} ngày công.`,
      });
    }
    results.push({
      employeeCode,
      fullName: staff.full_name || "",
      employeeType: staff.employee_type || "",
      baseSalaryDay: Number(staff.base_salary_day || 0),
      projectSalaryDay: Number(weightedRate.toFixed(2)),
      salaryProfileNames: profileNames,
      salaryProfileBreakdown: breakdownRows,
      missingProfileDates: [...missingProfileDates].sort(),
      normalHours: Number(normalHours.toFixed(2)),
      otHours: Number(otHours.toFixed(2)),
      totalQuantity: Number(totalQuantity.toFixed(2)),
      baseAmount: Number(baseAmount.toFixed(2)),
      projectAmount: Number(projectAmount.toFixed(2)),
      otAmount: Number(otAmount.toFixed(2)),
      attendanceSalary: Number(attendanceBonus.toFixed(2)),
      totalSalary: Number((baseAmount + projectAmount + otAmount + attendanceBonus).toFixed(2)),
    });
  });
  return { results, warnings };
}

async function buildHrPayrollIntegrationData({
  month = "",
  fromDate = "",
  toDate = "",
  dateMode = "month",
  projectId = "",
  projectCode = "",
  projectName = "",
  employeeCode = "",
  employeeName = "",
  periodStatus = "all",
} = {}) {
  const range = { fromDate, toDate };
  const projectResult = projectId
    ? await pool.query("SELECT * FROM projects WHERE id = $1", [projectId])
    : projectCode
      ? await pool.query("SELECT * FROM projects WHERE lower(trim(project_code)) = lower(trim($1))", [projectCode])
      : projectName
        ? await pool.query("SELECT * FROM projects WHERE lower(trim(name)) = lower(trim($1)) ORDER BY id", [projectName])
        : await pool.query("SELECT * FROM projects ORDER BY project_code, name, id");
  const projects = projectResult.rows;
  if ((projectId || projectCode || projectName) && !projects.length) {
    const error = new Error(projectCode
      ? `Không tìm thấy dự án có mã ${projectCode}.`
      : projectName
        ? `Không tìm thấy dự án có tên “${projectName}”.`
        : "Không tìm thấy dự án.");
    error.statusCode = 404;
    throw error;
  }
  if (projectName && projects.length > 1) {
    const error = new Error("Tên dự án trùng nhau. Vui lòng dùng projectCode để xác định duy nhất.");
    error.statusCode = 409;
    throw error;
  }
  if (!projects.length) {
    return {
      apiVersion: "1.0",
      generatedAt: new Date().toISOString(),
      month: month || null,
      dateMode,
      fromDate: range.fromDate,
      toDate: range.toDate,
      statusFilter: periodStatus,
      projectFilter: projectId || null,
      projectCodeFilter: projectCode || null,
      projectNameFilter: projectName || null,
      employeeCodeFilter: employeeCode || null,
      employeeNameFilter: employeeName || null,
      resolvedProjectId: null,
      projectCount: 0,
      salaryProjectCount: 0,
      warnings: [],
      sheets: {
        salary: { name: "Lương", columns: HR_SALARY_COLUMNS.map(([key, label]) => ({ key, label })), rows: [], totals: { staffCount: 0, totalSalary: 0 } },
        attendance: { name: "Công", columns: HR_ATTENDANCE_COLUMNS.map(([key, label]) => ({ key, label })), rows: [], totals: { rowCount: 0, staffCount: 0, totalHours: 0 } },
        profiles: { name: "Profile lương", columns: HR_PROFILE_COLUMNS.map(([key, label]) => ({ key, label })), rows: [], totals: { profileCount: 0 } },
      },
    };
  }

  const projectIds = projects.map((project) => project.id);
  const [staffResult, attendanceResult, taskResult, profileResult, settingsResult] = await Promise.all([
    pool.query("SELECT * FROM project_staff WHERE project_id = ANY($1::uuid[])", [projectIds]),
    pool.query(
      `SELECT *
         FROM attendance_entries
        WHERE project_id = ANY($1::uuid[])
          AND work_date BETWEEN $2 AND $3
          AND COALESCE(source, 'attendance') <> 'progress_update'
          AND pm_approval_status = 'pm_approved'
        ORDER BY project_id, work_date, full_name, task_slot`,
      [projectIds, range.fromDate, range.toDate],
    ),
    pool.query("SELECT * FROM project_tasks WHERE project_id = ANY($1::uuid[])", [projectIds]),
    pool.query(
      `SELECT *
         FROM project_salary_profiles
        WHERE project_id = ANY($1::uuid[])
          AND start_date <= $3
          AND (end_date IS NULL OR end_date >= $2)
        ORDER BY project_id, start_date DESC`,
      [projectIds, range.fromDate, range.toDate],
    ),
    pool.query("SELECT * FROM project_salary_settings WHERE project_id = ANY($1::uuid[])", [projectIds]),
  ]);
  const staffByProject = groupRowsByProject(staffResult.rows);
  const attendanceByProject = groupRowsByProject(attendanceResult.rows);
  const tasksByProject = groupRowsByProject(taskResult.rows);
  const profilesByProject = groupRowsByProject(profileResult.rows);
  const settingsByProject = new Map(settingsResult.rows.map((row) => [String(row.project_id), row]));
  const salaryRows = [];
  const attendanceRows = [];
  const profileRows = [];
  const warnings = [];
  let salaryProjectCount = 0;

  projects.forEach((project) => {
    const projectAttendance = (attendanceByProject.get(String(project.id)) || []).filter((entry) => (
      matchesHrEmployeeFilter(entry, employeeCode, employeeName)
    ));
    const projectStaff = (staffByProject.get(String(project.id)) || []).filter((staff) => (
      matchesHrEmployeeFilter(staff, employeeCode, employeeName)
    ));
    const projectProfiles = profilesByProject.get(String(project.id)) || [];
    const projectSettings = settingsByProject.get(String(project.id)) || { attendance_bonus_day: 10000, attendance_bonus_min_hours: 160 };
    let selectedPeriod = null;
    if (projectAttendance.length) {
      const preview = buildHrPayrollPreviewResults(
        projectStaff,
        projectAttendance,
        tasksByProject.get(String(project.id)) || [],
        projectProfiles,
        projectSettings,
      );
      selectedPeriod = {
        id: "",
        project_id: project.id,
        from_date: range.fromDate,
        to_date: range.toDate,
        status: "pm_approved",
        source: "attendance_daily_approval",
        results: preview.results,
      };
      warnings.push(...preview.warnings.map((warning) => ({ ...warning, projectCode: project.project_code || "", projectName: project.name || "" })));
    }
    if (selectedPeriod) {
      salaryProjectCount += 1;
      salaryRows.push(...buildHrSalaryRows({
        project,
        period: selectedPeriod,
        staff: projectStaff,
        attendance: projectAttendance,
        tasks: tasksByProject.get(String(project.id)) || [],
        profiles: projectProfiles,
        settings: projectSettings,
      }));
    }
    attendanceRows.push(...buildHrAttendanceRows(project, projectAttendance));
    if (projectAttendance.length) profileRows.push(...buildHrProfileRows(project, projectProfiles));
  });

  return {
    apiVersion: "1.0",
    generatedAt: new Date().toISOString(),
    month: month || null,
    dateMode,
    fromDate: range.fromDate,
    toDate: range.toDate,
    statusFilter: periodStatus,
    projectFilter: projectId || null,
    projectCodeFilter: projectCode || null,
    projectNameFilter: projectName || null,
    employeeCodeFilter: employeeCode || null,
    employeeNameFilter: employeeName || null,
    resolvedProjectId: projects.length === 1 ? projects[0].id : null,
    projectCount: projects.length,
    salaryProjectCount,
    warnings,
    sheets: {
      salary: {
        name: "Lương",
        columns: HR_SALARY_COLUMNS.map(([key, label]) => ({ key, label })),
        rows: salaryRows,
        totals: {
          staffCount: salaryRows.length,
          totalSalary: Number(salaryRows.reduce((sum, row) => sum + Number(row.totalSalary || 0), 0).toFixed(2)),
        },
      },
      attendance: {
        name: "Công",
        columns: HR_ATTENDANCE_COLUMNS.map(([key, label]) => ({ key, label })),
        rows: attendanceRows,
        totals: {
          rowCount: attendanceRows.length,
          staffCount: new Set(attendanceRows.map((row) => `${row.projectCode}\u0000${row.employeeCode}`)).size,
          totalHours: Number(attendanceRows.reduce((sum, row) => sum + Number(row.workHours || 0), 0).toFixed(2)),
        },
      },
      profiles: {
        name: "Profile lương",
        columns: HR_PROFILE_COLUMNS.map(([key, label]) => ({ key, label })),
        rows: profileRows,
        totals: { profileCount: profileRows.length },
      },
    },
  };
}

function hrPayrollWorkbookSheets(data = {}) {
  return [
    {
      name: "Lương",
      layout: "table",
      freezeColumns: 2,
      rows: hrRowsToSheet(HR_SALARY_COLUMNS, data.sheets?.salary?.rows || []),
      cols: hrColumnWidths(HR_SALARY_COLUMNS),
    },
    {
      name: "Công",
      layout: "table",
      freezeColumns: 2,
      rows: hrRowsToSheet(HR_ATTENDANCE_COLUMNS, data.sheets?.attendance?.rows || []),
      cols: hrColumnWidths(HR_ATTENDANCE_COLUMNS),
    },
  ];
}

async function sendStaffTemplate(res, projectId) {
  sendXlsx(
    res,
    "mau-nhan-su-du-an.xlsx",
    [
      [
        "MaNV",
        "HoTen",
        "LoaiNhanSu",
        "VaiTro",
        "LuongCoBanNgay",
        "TuNgay",
        "DenNgay",
        "TrangThai",
        "GhiChu",
      ],
      ["NV001", "Nguyen Van A", "FSI", "scanner", 0, "", "", "active", ""],
    ],
    "NhanSuDuAn",
  );
}

async function importStaffXlsx(projectId, buffer) {
  const rows = readXlsxRows(buffer);
  const imported = [];
  for (const row of rows) {
    if (!row.MaNV && !row.HoTen) continue;
    const payload = {
      employeeCode: String(row.MaNV || "").trim(),
      fullName: String(row.HoTen || "").trim(),
      employeeType: String(row.LoaiNhanSu || "").trim(),
      role: String(row.VaiTro || "member").trim(),
      baseSalaryDay: Number(row.LuongCoBanNgay || 0),
      startDate: excelDate(row.TuNgay),
      endDate: excelDate(row.DenNgay),
      status: String(row.TrangThai || "active").trim(),
      note: String(row.GhiChu || ""),
    };
    const error = validateStaff(payload);
    if (error) throw new Error(`${error}: ${payload.employeeCode || payload.fullName}`);
    imported.push(await upsertProjectStaff(projectId, payload));
  }
  return imported;
}

function buildMilestoneCatalogRows(milestones = DEFAULT_PROJECT_MILESTONES) {
  return [
    ["Mã Milestone", "Tên mốc", "Tỉ trọng", "Thứ tự", "Ghi chú"],
    ...milestones.map((milestone) => [
      milestone.code,
      milestone.name,
      Number(milestone.weight || 0),
      Number(milestone.sortOrder || milestone.sort_order || 0),
      "Mốc lấy theo cột Mốc của dòng kế hoạch gắn đầu việc — không nhập ở file WBS.",
    ]),
  ];
}

// ===== Nền chung cho form nhập/xuất công việc =====
// Cả mẫu import và file export dùng chung bộ định dạng số/ngày và bảng màu này
// để hai file nhìn là cùng một hệ.
const TASK_EXPORT_DATE_FMT = "dd/mm/yyyy";
const TASK_EXPORT_VOLUME_FMT = "#,##0.###"; // giữ đủ 3 số lẻ, số nguyên không kèm ".00"

// Mỗi nhóm cột một tông màu: header đậm chữ trắng, thân bảng dùng tông nhạt
// cùng hệ để mắt bắt được ranh giới nhóm mà không cần thêm dòng header gộp.
const TASK_EXPORT_GROUPS = {
  ident: { header: "FF0F766E", body: "FFF1F5F9", zebra: "FFE2E8F0" },
  volume: { header: "FF0E7490", body: "FFECFEFF", zebra: "FFD9F3F8" },
  progress: { header: "FFB45309", body: "FFFFFBEB", zebra: "FFFDF0CD" },
  date: { header: "FF1D4ED8", body: "FFEFF6FF", zebra: "FFDCE9FE" },
  status: { header: "FF6D28D9", body: "FFFAF5FF", zebra: "FFF0E6FC" },
};

const TASK_EXPORT_THIN_BORDER = { style: "thin", color: { argb: "FFCBD5E1" } };

function taskExportBorder() {
  return {
    top: TASK_EXPORT_THIN_BORDER,
    left: TASK_EXPORT_THIN_BORDER,
    bottom: TASK_EXPORT_THIN_BORDER,
    right: TASK_EXPORT_THIN_BORDER,
  };
}

// Mẫu import dùng đúng bộ màu/định dạng của form xuất, nhưng chỉ giữ những cột
// importTaskXlsx thực sự đọc. Các cột hệ thống tự tính (khối lượng đã sản xuất /
// đã nghiệm thu / chờ nghiệm thu / còn lại, tiến độ, số ngày, tình trạng hạn,
// tên mốc) bị bỏ vì người nhập điền vào cũng không có tác dụng.
// Thứ tự cột bám đúng form WBS chuẩn: STT · Tên · Loại công việc · Năng Suất ·
// Khối lượng theo kế hoạch · Đơn vị tính · Tỉ trọng · ngày · Trạng Thái · Người
// Phụ Trách. Milestone đứng cuối vì form chuẩn không có, nhưng import vẫn cần.
// Mẫu WBS chỉ còn ĐỊNH NGHĨA đầu việc. Ngày ăn theo kế hoạch, trạng thái suy ra
// từ ngày + sản lượng, mốc lấy theo dòng kế hoạch gắn nó — cả ba đều đã bị bỏ
// khỏi file để không ai phải nhập lần hai rồi lệch với kế hoạch.
const TASK_IMPORT_COLUMNS = [
  { header: "STT", group: "ident", width: 6 },
  { header: "Tên Công Việc", group: "ident", width: 44, align: "left", wrap: true },
  { header: "Loại công việc", group: "ident", width: 20 },
  { header: "Năng Suất Định Mức", group: "volume", width: 18, numFmt: TASK_EXPORT_VOLUME_FMT },
  { header: "Khối lượng theo kế hoạch", group: "volume", width: 20, numFmt: TASK_EXPORT_VOLUME_FMT },
  { header: "Đơn vị tính", group: "volume", width: 14 },
  { header: "Tỉ trọng", group: "progress", width: 12, numFmt: "0.00%" },
  { header: "Người Phụ Trách", group: "status", width: 20 },
];

const TASK_TEMPLATE_BLANK_ROWS = 40;

// Hai luồng công việc tách hẳn nhau, nên file import phải nói thẳng dòng đó thuộc luồng
// nào thay vì chỉ suy từ khối lượng/tỉ trọng — WBS bỏ trống hai ô đó sẽ bị đẩy nhầm sang
// việc ngoài và biến mất khỏi màn hình sản lượng.
// Danh mục loại công việc dùng chung cho cả file mẫu và file xuất: ô "Loại công
// việc" là dropdown trỏ vào sheet DanhMucLoaiCongViec nên người nhập chọn chứ
// không gõ tay.
const TASK_KIND_CATALOG = [
  {
    kind: "normal",
    label: "Công việc dự án",
    description: "Thuộc WBS dự án: có khối lượng, đơn vị tính và tỉ trọng, tính vào % tiến độ.",
    aliases: ["công việc dự án", "cong viec du an", "công việc trong dự án", "cong viec trong du an", "dự án", "du an", "normal", "wbs"],
  },
  {
    kind: "rework",
    label: "Công việc làm lại",
    description: "Việc làm lại của WBS dự án: theo dõi riêng, tỉ trọng luôn 0 nên không cộng vào % tiến độ.",
    aliases: ["công việc làm lại", "cong viec lam lai", "làm lại", "lam lai", "rework"],
  },
  {
    kind: "external",
    label: "Công việc ngoài",
    description: "Việc ngoài WBS (setup, gửi kế hoạch...): chỉ theo dõi tên + mốc thời gian, tỉ trọng luôn 0.",
    aliases: ["công việc ngoài", "cong viec ngoai", "ngoài", "ngoai", "external", "support"],
  },
];

const TASK_KIND_IMPORT_LABELS = TASK_KIND_CATALOG.map((item) => item.label);

function taskKindExportLabel(kind) {
  const normalized = String(kind || "normal").trim().toLowerCase();
  return (TASK_KIND_CATALOG.find((item) => item.kind === normalized) || TASK_KIND_CATALOG[0]).label;
}

function buildTaskKindCatalogRows() {
  return [
    ["Loại công việc", "Mã hệ thống", "Ý nghĩa"],
    ...TASK_KIND_CATALOG.map((item) => [item.label, item.kind, item.description]),
  ];
}

function resolveImportedTaskKind(rawKind, workVolume, weight) {
  const text = String(rawKind || "").trim().toLowerCase();
  if (text) {
    const matched = TASK_KIND_CATALOG.find((item) => item.aliases.includes(text) || item.kind === text);
    if (matched) return matched.kind;
  }
  return workVolume <= 0 && weight <= 0 ? "external" : "normal";
}

const TASK_IMPORT_COLUMN_GUIDE = {
  "STT": ["Không", "Số", "Chỉ để đánh số dòng cho dễ đọc, hệ thống bỏ qua."],
  "Tên Công Việc": ["Bắt buộc", "Chữ", "Dòng để trống tên công việc sẽ bị bỏ qua khi import."],
  "Loại công việc": ["Nên có", "Chọn từ danh mục", "Chọn trong sheet DanhMucLoaiCongViec: Công việc dự án / Công việc ngoài. Bỏ trống thì hệ thống tự suy: không có cả Khối lượng lẫn Tỉ trọng sẽ thành Công việc ngoài."],
  "Năng Suất Định Mức": ["Nên có", "Số thập phân", "Năng suất/ngày công của một người. Dùng để tính số nhân sự tối thiểu cho công việc."],
  "Khối lượng theo kế hoạch": ["Nên có", "Số thập phân", "Khối lượng kế hoạch của công việc. Công việc ngoài để trống."],
  "Đơn vị tính": ["Nên có", "Chữ", "Đơn vị của khối lượng kế hoạch (trang A4, bộ, hồ sơ...). Công việc ngoài có thể để trống."],
  "Tỉ trọng": ["Bắt buộc", "Phần trăm", "Định dạng ô đã là %, gõ 12,5 sẽ ra 12,50%. Tổng tỉ trọng toàn dự án — GỒM CẢ công việc ngoài — phải bằng 100%."],
  "Người Phụ Trách": ["Không", "Tên đăng nhập", "Có thể để trống rồi phân công trên màn hình sau khi import."],
};

function styleTaskFormSheet(worksheet, columns, dataRowCount) {
  worksheet.columns = columns.map((col) => ({ width: col.width }));

  const headerRow = worksheet.getRow(1);
  headerRow.height = 44;
  columns.forEach((col, index) => {
    const cell = headerRow.getCell(index + 1);
    cell.value = col.header;
    cell.font = { name: "Times New Roman", size: 12, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TASK_EXPORT_GROUPS[col.group].header } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = taskExportBorder();
  });

  for (let rowIndex = 0; rowIndex < dataRowCount; rowIndex += 1) {
    const row = worksheet.getRow(rowIndex + 2);
    row.height = 22;
    columns.forEach((col, index) => {
      const cell = row.getCell(index + 1);
      const group = TASK_EXPORT_GROUPS[col.group];
      cell.font = { name: "Times New Roman", size: 12, color: { argb: "FF0F172A" } };
      cell.alignment = { vertical: "middle", horizontal: col.align || "center", wrapText: Boolean(col.wrap) };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: rowIndex % 2 === 1 ? group.zebra : group.body } };
      cell.border = taskExportBorder();
      if (col.numFmt) cell.numFmt = col.numFmt;
    });
  }

  worksheet.views = [{ state: "frozen", xSplit: 2, ySplit: 1 }];
  worksheet.pageSetup = {
    orientation: "landscape",
    paperSize: 9,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: "1:1",
    margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
  };
}

function buildTaskTemplateGuideRows(project, columns, sampleRowCount = 0) {
  return [
    ["HƯỚNG DẪN NHẬP CÔNG VIỆC TỪ EXCEL", "", "", ""],
    ["Dự án", project?.name || "", "", ""],
    ["Mã dự án", project?.project_code || "", "", ""],
    ["", "", "", ""],
    ["QUY TẮC CHUNG", "", "", ""],
    ["1", "Chỉ điền vào sheet CongViecDuAn, giữ nguyên dòng tiêu đề ở dòng 1.", "", ""],
    ["2", "Mỗi dòng là một công việc. Dòng không có Tên Công Việc sẽ bị bỏ qua.", "", ""],
    ["3", "Ô Loại công việc có sẵn danh mục để chọn, không gõ tay để tránh sai mã.", "", ""],
    ["4", "KHÔNG có cột Ngày Bắt Đầu / Ngày Kết Thúc: ngày của công việc dự án tự ăn theo dòng kế hoạch gắn nó, sau khi kế hoạch được duyệt.", "", ""],
    ["5", "Công việc ngoài không gắn được dòng kế hoạch nên phải mở từng dòng trên web để điền ngày bắt đầu / kết thúc sau khi import.", "", ""],
    ["6", "KHÔNG có cột Trạng Thái: đến ngày bắt đầu (hoặc khi có chấm công) công việc tự chuyển sang Đang thực hiện, đủ sản lượng thì tự Hoàn thành.", "", ""],
    ["7", "KHÔNG có cột Milestone: mốc của công việc lấy theo cột Mốc của dòng kế hoạch gắn nó.", "", ""],
    ["8", "Tổng Tỉ trọng của TẤT CẢ công việc — gồm cả công việc ngoài — phải bằng 100% thì kế hoạch mới gửi duyệt được.", "", ""],
    ["9", "Mẫu này đã bỏ các cột hệ thống tự tính (khối lượng đã sản xuất / đã nghiệm thu / chờ nghiệm thu / còn lại, tiến độ, số ngày, tình trạng hạn, nhân sự tối thiểu) — nhập vào cũng không có tác dụng.", "", ""],
    ["10", "Cần hết 40 dòng trống thì copy thêm dòng cuối xuống để giữ nguyên định dạng.", "", ""],
    sampleRowCount
      ? ["11", `${sampleRowCount} dòng đầu là dữ liệu mẫu lấy từ dự án ${TASK_TEMPLATE_SAMPLE_PROJECT_CODE} để tham khảo cách điền. XOÁ hết các dòng mẫu này trước khi import, nếu không chúng sẽ được tạo thành công việc thật.`, "", ""]
      : ["11", `Chưa lấy được dữ liệu mẫu từ dự án ${TASK_TEMPLATE_SAMPLE_PROJECT_CODE}; điền trực tiếp vào các dòng trống bên dưới tiêu đề.`, "", ""],
    ["", "", "", ""],
    ["GIẢI THÍCH TỪNG CỘT", "Bắt buộc", "Định dạng", "Ghi chú"],
    ...columns.map((col) => [col.header, ...(TASK_IMPORT_COLUMN_GUIDE[col.header] || ["", "", ""])]),
  ];
}

function styleTaskTemplateGuideSheet(worksheet, rows) {
  worksheet.columns = [{ width: 30 }, { width: 14 }, { width: 20 }, { width: 74 }];
  rows.forEach((row, index) => {
    const rowNumber = index + 1;
    const sheetRow = worksheet.getRow(rowNumber);
    const label = String(row[0] || "");
    const isTitle = rowNumber === 1;
    const isSection = ["QUY TẮC CHUNG", "GIẢI THÍCH TỪNG CỘT"].includes(label);
    sheetRow.height = isTitle ? 32 : 22;
    for (let colNumber = 1; colNumber <= 4; colNumber += 1) {
      const cell = sheetRow.getCell(colNumber);
      cell.font = {
        name: "Times New Roman",
        size: isTitle ? 16 : 12,
        bold: isTitle || isSection || colNumber === 1,
        color: { argb: isTitle ? "FFFFFFFF" : isSection ? "FF0F766E" : "FF0F172A" },
      };
      cell.alignment = { vertical: "middle", horizontal: isTitle ? "center" : colNumber === 1 ? "left" : "left", wrapText: true };
      if (isTitle) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
      } else if (isSection) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFCCFBF1" } };
      } else if (row.some((value) => String(value || "").trim())) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: rowNumber % 2 === 0 ? "FFF8FAFC" : "FFFFFFFF" } };
      }
      if (row.some((value) => String(value || "").trim())) cell.border = taskExportBorder();
    }
  });
  worksheet.mergeCells("A1:D1");
}

async function buildTaskTemplateBuffer(project, milestones, sampleRows = []) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "QLDA TKDA";
  workbook.created = new Date();

  const dataRowCount = sampleRows.length + TASK_TEMPLATE_BLANK_ROWS;
  const sheet = workbook.addWorksheet("CongViecDuAn");
  sheet.addRow(TASK_IMPORT_COLUMNS.map((col) => col.header));
  sampleRows.forEach((cells) => sheet.addRow(cells));
  for (let index = 0; index < TASK_TEMPLATE_BLANK_ROWS; index += 1) sheet.addRow([]);
  styleTaskFormSheet(sheet, TASK_IMPORT_COLUMNS, dataRowCount);

  const guideRows = buildTaskTemplateGuideRows(project, TASK_IMPORT_COLUMNS, sampleRows.length);
  const guideSheet = workbook.addWorksheet("HuongDan");
  guideRows.forEach((row) => guideSheet.addRow(row));
  styleTaskTemplateGuideSheet(guideSheet, guideRows);

  // Không còn sheet DanhMucMilestone trong mẫu WBS: mốc lấy theo dòng kế hoạch,
  // không phải thứ người nhập chọn ở đây.
  const kindCatalogRows = buildTaskKindCatalogRows();
  const kindCatalogSheet = workbook.addWorksheet("DanhMucLoaiCongViec");
  kindCatalogRows.forEach((row) => kindCatalogSheet.addRow(row));
  kindCatalogSheet.columns = [{ width: 24 }, { width: 16 }, { width: 80 }];
  applyWorkbookSheetStyle(kindCatalogSheet, "DanhMucLoaiCongViec", { layout: "table" });

  const firstRow = 2;
  const lastRow = dataRowCount + 1;
  const kindCol = columnLetter(TASK_IMPORT_COLUMNS.findIndex((col) => col.header === "Loại công việc") + 1);
  sheet.dataValidations.add(`${kindCol}${firstRow}:${kindCol}${lastRow}`, {
    type: "list",
    allowBlank: true,
    formulae: [`DanhMucLoaiCongViec!$A$2:$A$${kindCatalogRows.length}`],
    showErrorMessage: true,
    errorTitle: "Loại công việc không hợp lệ",
    error: "Chọn một dòng trong sheet DanhMucLoaiCongViec; bỏ trống thì hệ thống tự suy theo khối lượng/tỉ trọng.",
  });

  return workbook.xlsx.writeBuffer();
}

// Dòng mẫu trong file template lấy thẳng từ WBS thật của FB03_DNG: người nhập
// nhìn được cách điền năng suất/khối lượng/đơn vị/tỉ trọng của một dự án chuẩn
// thay vì bảng trắng. Các dòng này phải xoá trước khi import (nói rõ ở sheet
// HuongDan) vì import tạo mới tất cả dòng có Tên Công Việc.
const TASK_TEMPLATE_SAMPLE_PROJECT_CODE = "FB03_DNG";
const TASK_TEMPLATE_SAMPLE_LIMIT = 20;

function buildTaskImportRowCells(task, stt, users) {
  const byHeader = {
    "STT": stt,
    "Tên Công Việc": task.workContent || task.workType || "",
    "Loại công việc": taskKindExportLabel(task.taskKind),
    "Năng Suất Định Mức": Number(task.productivityHours || 0) || "",
    "Khối lượng theo kế hoạch": Number(task.baselineVolume || task.workVolume || 0),
    "Đơn vị tính": task.volumeUnit || "",
    "Tỉ trọng": taskWeightToExcel(task.weight),
    "Người Phụ Trách": formatTaskAssigneeForExcel(task.assignee, users) || task.assignee || "",
  };
  return TASK_IMPORT_COLUMNS.map((col) => byHeader[col.header] ?? "");
}

async function loadTaskTemplateSampleRows(users) {
  try {
    const found = await pool.query(
      "SELECT id FROM projects WHERE upper(project_code) = $1 LIMIT 1",
      [TASK_TEMPLATE_SAMPLE_PROJECT_CODE],
    );
    const sampleProjectId = found.rows[0]?.id;
    if (!sampleProjectId) return [];
    const tasks = await listProjectTasks(sampleProjectId);
    return tasks
      .filter((task) => normalizeTaskStatus(task.status) !== "cancelled")
      .slice(0, TASK_TEMPLATE_SAMPLE_LIMIT)
      .map((task, index) => buildTaskImportRowCells(task, index + 1, users));
  } catch (error) {
    console.warn(`[project-service] cannot load task template sample: ${error.message}`);
    return [];
  }
}

async function sendTaskTemplate(res, projectId) {
  const [project, milestones, users] = await Promise.all([
    getProjectRow(projectId),
    listProjectMilestones(projectId),
    getUsersForAssigneeLookup(),
  ]);
  if (!project) throw new Error("Không tìm thấy dự án");
  const sampleRows = await loadTaskTemplateSampleRows(users);
  const buffer = await buildTaskTemplateBuffer(project, milestones, sampleRows);
  res.writeHead(200, {
    "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "content-disposition": attachmentDisposition("Template_import_CV.xlsx"),
    "content-length": buffer.length,
  });
  res.end(buffer);
}

// ===== Form xuất Excel "Vận hành công việc" (Trọng tâm công việc) =====
// Sheet 1 giữ nguyên tên cột mà importTaskXlsx nhận diện và header vẫn nằm ở
// dòng 1, nên file xuất ra vẫn nhập ngược lại được; các cột thống kê thêm vào
// chỉ để đọc, import bỏ qua vì tra cứu theo tên cột.
const TASK_EXPORT_STATUS_STYLE = {
  planned: { fill: "FFE2E8F0", font: "FF334155" },
  ready: { fill: "FFDBEAFE", font: "FF1D4ED8" },
  in_progress: { fill: "FFFEF3C7", font: "FFB45309" },
  paused: { fill: "FFFFE4D6", font: "FFC2410C" },
  completed: { fill: "FFDCFCE7", font: "FF15803D" },
  accepted: { fill: "FFCCFBF1", font: "FF0F766E" },
  cancelled: { fill: "FFFEE2E2", font: "FFB91C1C" },
};

// 11 cột đầu xếp đúng thứ tự form WBS chuẩn (giống hệt file mẫu import), các cột
// thống kê hệ thống tự tính đứng sau để không phá form khi in/đọc.
const TASK_EXPORT_COLUMNS = [
  { header: "STT", group: "ident", width: 6 },
  { header: "Tên Công Việc", group: "ident", width: 44, align: "left", wrap: true },
  { header: "Loại công việc", group: "ident", width: 18 },
  { header: "Năng Suất Định Mức", group: "volume", width: 16, numFmt: TASK_EXPORT_VOLUME_FMT },
  { header: "Khối lượng theo kế hoạch", group: "volume", width: 15, numFmt: TASK_EXPORT_VOLUME_FMT },
  { header: "Đơn vị tính", group: "volume", width: 11 },
  { header: "Tỉ trọng", group: "progress", width: 11, numFmt: "0.00%" },
  { header: "Người Phụ Trách", group: "status", width: 18 },
  // Từ đây trở đi là các cột CHỈ ĐỂ XEM: hệ thống tự tính hoặc lấy từ kế hoạch,
  // import ngược lại cũng bị bỏ qua. 8 cột đầu khớp đúng mẫu import.
  { header: "Ngày Bắt Đầu", group: "date", width: 14, numFmt: TASK_EXPORT_DATE_FMT },
  { header: "Ngày Kết Thúc", group: "date", width: 14, numFmt: TASK_EXPORT_DATE_FMT },
  { header: "Mốc", group: "ident", width: 22, align: "left", wrap: true },
  { header: "Trạng Thái", group: "status", width: 20 },
  { header: "Nhân sự tối thiểu", group: "progress", width: 13, numFmt: "#,##0" },
  { header: "Khối lượng đã sản xuất", group: "volume", width: 14, numFmt: TASK_EXPORT_VOLUME_FMT },
  { header: "Khối lượng đã nghiệm thu", group: "volume", width: 14, numFmt: TASK_EXPORT_VOLUME_FMT },
  { header: "Khối lượng chờ nghiệm thu", group: "volume", width: 14, numFmt: TASK_EXPORT_VOLUME_FMT },
  { header: "Khối lượng còn lại", group: "volume", width: 14, numFmt: TASK_EXPORT_VOLUME_FMT },
  { header: "Tiến độ", group: "progress", width: 11, numFmt: "0.0%" },
  { header: "Số ngày kế hoạch", group: "date", width: 11, numFmt: "#,##0" },
  { header: "Còn lại (ngày)", group: "date", width: 11, numFmt: "#,##0" },
  { header: "Tình trạng hạn", group: "date", width: 18 },
  { header: "Ghi chú", group: "status", width: 30, align: "left", wrap: true },
];

function taskExportDateValue(value) {
  const text = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const [year, month, day] = text.split("-").map(Number);
  // Dựng ngày ở UTC để ExcelJS ghi đúng ngày, không bị lệch theo timezone máy chủ.
  return new Date(Date.UTC(year, month - 1, day));
}

function taskExportDayDiff(fromText, toText) {
  const from = taskExportDateValue(fromText);
  const to = taskExportDateValue(toText);
  if (!from || !to) return "";
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

function taskExportDueState(task, todayText) {
  const status = normalizeTaskStatus(task.status);
  if (status === "cancelled") return { label: "Đã hủy", fill: "FFFEE2E2", font: "FFB91C1C" };
  if (["completed", "accepted"].includes(status)) return { label: "Đã hoàn thành", fill: "FFDCFCE7", font: "FF15803D" };
  const daysLeft = taskExportDayDiff(todayText, task.endDate);
  if (daysLeft === "") return { label: "Chưa có hạn", fill: "FFF1F5F9", font: "FF64748B" };
  if (daysLeft < 0) return { label: `Trễ ${Math.abs(daysLeft)} ngày`, fill: "FFFEE2E2", font: "FFB91C1C" };
  if (daysLeft === 0) return { label: "Đến hạn hôm nay", fill: "FFFFE4D6", font: "FFC2410C" };
  if (daysLeft <= 3) return { label: `Sắp đến hạn (${daysLeft} ngày)`, fill: "FFFEF3C7", font: "FFB45309" };
  return { label: "Trong hạn", fill: "FFECFDF5", font: "FF15803D" };
}

function buildTaskExportRows(tasks, users, milestones, todayText) {
  const milestoneNames = new Map(milestones.map((item) => [String(item.code || "").toUpperCase(), item.name || ""]));
  return tasks.map((task, index) => {
    const milestoneCode = String(task.milestoneCode || "").toUpperCase();
    const planVolume = Number(task.baselineVolume || task.workVolume || 0);
    const produced = Number(task.confirmedProducedQuantity || 0);
    const accepted = Number(task.acceptedVolume || 0);
    const pending = Math.max(produced - accepted, 0);
    const remain = Math.max(planVolume - produced, 0);
    const dueState = taskExportDueState(task, todayText);
    const spanDays = taskExportDayDiff(task.startDate, task.endDate);
    return {
      task,
      dueState,
      cells: [
        index + 1,
        task.workContent || task.workType || "",
        taskKindExportLabel(task.taskKind),
        Number(task.productivityHours || 0) || "",
        planVolume,
        task.volumeUnit || "",
        taskWeightToExcel(task.weight),
        formatTaskAssigneeForExcel(task.assignee, users) || task.assignee || "",
        taskExportDateValue(task.startDate),
        taskExportDateValue(task.endDate),
        milestoneNames.get(milestoneCode) || milestoneCode,
        taskStatusLabel(task.status),
        task.requiredHeadcount ?? "",
        produced,
        accepted,
        pending,
        remain,
        Number((Number(task.progress || 0) / 100).toFixed(6)),
        spanDays === "" ? "" : spanDays + 1,
        taskExportDayDiff(todayText, task.endDate),
        dueState.label,
        task.note || "",
      ],
    };
  });
}

function styleTaskExportSheet(worksheet, exportRows) {
  const lastColumn = TASK_EXPORT_COLUMNS.length;
  worksheet.columns = TASK_EXPORT_COLUMNS.map((col) => ({ width: col.width }));

  const headerRow = worksheet.getRow(1);
  headerRow.height = 44;
  TASK_EXPORT_COLUMNS.forEach((col, index) => {
    const cell = headerRow.getCell(index + 1);
    cell.font = { name: "Times New Roman", size: 12, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TASK_EXPORT_GROUPS[col.group].header } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = taskExportBorder();
  });

  exportRows.forEach((entry, rowIndex) => {
    const rowNumber = rowIndex + 2;
    const row = worksheet.getRow(rowNumber);
    const zebra = rowIndex % 2 === 1;
    const statusStyle = TASK_EXPORT_STATUS_STYLE[normalizeTaskStatus(entry.task.status)] || TASK_EXPORT_STATUS_STYLE.planned;
    TASK_EXPORT_COLUMNS.forEach((col, index) => {
      const cell = row.getCell(index + 1);
      const group = TASK_EXPORT_GROUPS[col.group];
      cell.font = { name: "Times New Roman", size: 12, color: { argb: "FF0F172A" } };
      cell.alignment = {
        vertical: "middle",
        horizontal: col.align || (typeof cell.value === "number" ? "right" : "center"),
        wrapText: Boolean(col.wrap),
      };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: zebra ? group.zebra : group.body } };
      cell.border = taskExportBorder();
      if (col.numFmt) cell.numFmt = col.numFmt;

      if (col.header === "Tên Công Việc") {
        cell.font = { name: "Times New Roman", size: 12, bold: true, color: { argb: "FF0F172A" } };
      }
      if (col.header === "Trạng Thái") {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: statusStyle.fill } };
        cell.font = { name: "Times New Roman", size: 12, bold: true, color: { argb: statusStyle.font } };
      }
      if (col.header === "Tình trạng hạn") {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: entry.dueState.fill } };
        cell.font = { name: "Times New Roman", size: 12, bold: true, color: { argb: entry.dueState.font } };
      }
      if (col.header === "Ngày Kết Thúc" && entry.dueState.label.startsWith("Trễ")) {
        cell.font = { name: "Times New Roman", size: 12, bold: true, color: { argb: "FFB91C1C" } };
      }
    });
  });

  worksheet.views = [{ state: "frozen", xSplit: 2, ySplit: 1 }];
  worksheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(worksheet.rowCount, 1), column: lastColumn } };

  if (exportRows.length) {
    const firstRow = 2;
    const lastRow = exportRows.length + 1;
    const progressCol = columnLetter(TASK_EXPORT_COLUMNS.findIndex((col) => col.header === "Tiến độ") + 1);
    // Thanh dữ liệu cho cột tiến độ: nhìn là thấy ngay việc nào đang chạy tới đâu.
    worksheet.addConditionalFormatting({
      ref: `${progressCol}${firstRow}:${progressCol}${lastRow}`,
      rules: [{
        type: "dataBar",
        priority: 1,
        minLength: 0,
        maxLength: 100,
        cfvo: [{ type: "num", value: 0 }, { type: "num", value: 1 }],
        color: { argb: "FF0F766E" },
      }],
    });

    // Không còn dropdown trạng thái: cột này chỉ để xem, sửa trong file cũng
    // không có tác dụng vì trạng thái do hệ thống suy ra.
  }

  worksheet.pageSetup = {
    orientation: "landscape",
    paperSize: 9,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: "1:1",
    margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
  };
  worksheet.headerFooter = { oddFooter: "&LQLDA TKDA&CTrang &P/&N&R&D" };
}

function buildTaskExportSummaryRows(project, tasks, exportRows, todayText) {
  const totalPlan = exportRows.reduce((sum, entry) => sum + Number(entry.cells[6] || 0), 0);
  const totalProduced = exportRows.reduce((sum, entry) => sum + Number(entry.cells[7] || 0), 0);
  const totalAccepted = exportRows.reduce((sum, entry) => sum + Number(entry.cells[8] || 0), 0);
  const totalWeight = tasks.reduce((sum, task) => sum + Number(task.weight || 0), 0);
  const weightedProgress = totalWeight > 0
    ? tasks.reduce((sum, task) => sum + (Number(task.weight || 0) * Number(task.progress || 0)), 0) / totalWeight
    : 0;
  const lateCount = exportRows.filter((entry) => entry.dueState.label.startsWith("Trễ")).length;

  const statusCounts = new Map();
  tasks.forEach((task) => {
    const status = normalizeTaskStatus(task.status);
    statusCounts.set(status, (statusCounts.get(status) || 0) + 1);
  });

  const milestoneStats = new Map();
  exportRows.forEach((entry) => {
    const code = entry.cells[2];
    const current = milestoneStats.get(code) || { name: entry.cells[3], count: 0, plan: 0, produced: 0, weight: 0 };
    current.count += 1;
    current.plan += Number(entry.cells[6] || 0);
    current.produced += Number(entry.cells[7] || 0);
    current.weight += Number(entry.task.weight || 0);
    milestoneStats.set(code, current);
  });

  return [
    ["BÁO CÁO VẬN HÀNH CÔNG VIỆC", ""],
    ["Dự án", project?.name || ""],
    ["Mã dự án", project?.project_code || ""],
    ["Chủ nhiệm dự án", project?.manager || ""],
    ["Ngày xuất dữ liệu", taskExportDateValue(todayText)],
    ["", ""],
    ["CHỈ SỐ TỔNG HỢP", ""],
    ["Tổng số công việc", tasks.length],
    ["Công việc trễ hạn", lateCount],
    ["Tổng tỉ trọng đã phân bổ", totalWeight / 100],
    ["Tiến độ theo tỉ trọng", weightedProgress / 100],
    ["Tổng khối lượng kế hoạch", totalPlan],
    ["Tổng khối lượng đã sản xuất", totalProduced],
    ["Tổng khối lượng đã nghiệm thu", totalAccepted],
    ["Tỉ lệ sản xuất/kế hoạch", totalPlan > 0 ? totalProduced / totalPlan : 0],
    ["", ""],
    ["PHÂN BỔ THEO TRẠNG THÁI", "Số công việc"],
    ...TASK_STATUSES.filter((status) => statusCounts.get(status)).map((status) => [taskStatusLabel(status), statusCounts.get(status)]),
    ["", ""],
    ["PHÂN BỔ THEO MILESTONE", "Số CV / Tỉ trọng / KL kế hoạch / KL đã SX"],
    ...[...milestoneStats.entries()].map(([code, stat]) => [
      `${code}${stat.name ? ` - ${stat.name}` : ""}`,
      `${stat.count} CV | ${(stat.weight).toFixed(2)}% | ${stat.plan.toLocaleString("vi-VN")} | ${stat.produced.toLocaleString("vi-VN")}`,
    ]),
  ];
}

function styleTaskExportSummarySheet(worksheet, rows) {
  worksheet.columns = [{ width: 38 }, { width: 44 }];
  rows.forEach((row, index) => {
    const rowNumber = index + 1;
    const sheetRow = worksheet.getRow(rowNumber);
    const label = String(row[0] || "");
    const isTitle = rowNumber === 1;
    const isSection = /^[A-ZÀ-Ỹ\s/]+$/.test(label) && label.length > 3 && !isTitle;
    sheetRow.height = isTitle ? 32 : 22;
    [1, 2].forEach((colNumber) => {
      const cell = sheetRow.getCell(colNumber);
      cell.font = {
        name: "Times New Roman",
        size: isTitle ? 16 : 12,
        bold: isTitle || isSection || colNumber === 1,
        color: { argb: isTitle ? "FFFFFFFF" : isSection ? "FF0F766E" : "FF0F172A" },
      };
      cell.alignment = { vertical: "middle", horizontal: isTitle ? "center" : colNumber === 1 ? "left" : "right", wrapText: true };
      if (isTitle) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
      } else if (isSection) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFCCFBF1" } };
      } else if (label) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: rowNumber % 2 === 0 ? "FFF8FAFC" : "FFFFFFFF" } };
      }
      if (label) cell.border = taskExportBorder();
    });
    if (label === "Ngày xuất dữ liệu") {
      sheetRow.getCell(2).numFmt = TASK_EXPORT_DATE_FMT;
    } else if (["Tổng tỉ trọng đã phân bổ", "Tiến độ theo tỉ trọng", "Tỉ lệ sản xuất/kế hoạch"].includes(label)) {
      sheetRow.getCell(2).numFmt = "0.00%";
    } else if (label.startsWith("Tổng khối lượng")) {
      sheetRow.getCell(2).numFmt = TASK_EXPORT_VOLUME_FMT;
    } else if (typeof row[1] === "number") {
      sheetRow.getCell(2).numFmt = "#,##0";
    }
  });
  worksheet.mergeCells("A1:B1");
}

// ===== Xuất gói đối chiếu chi phí toàn kỳ (Excel + hóa đơn) dạng ZIP =====
// Workbook gồm một sheet dự toán và một sheet cho từng tháng từ khi bắt đầu phát
// sinh chi phí đến tháng xuất. Đề nghị thanh toán/công tác phí chỉ tính bản đã
// duyệt; thiết bị ngoài đã phát sinh được đưa vào với trạng thái rõ ràng, giống
// quy tắc tổng hợp chi phí trên giao diện. Lương được xuất ở nghiệp vụ lương riêng,
// không đưa vào workbook này để bảng đối chiếu chi phí gọn và dễ kiểm tra.
const PAYMENT_EXPORT_COST_TYPES = ["equipment", "leader", "payments"];
const PAYMENT_EXPORT_FINAL_STATUSES = new Set(["approved", "admin_approved", "paid", "done"]);

function abbreviateFullName(fullName = "") {
  const text = String(fullName || "").trim();
  if (!text) return "";
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return text.toUpperCase();
  const last = words[words.length - 1];
  const initials = words.slice(0, -1).map((word) => word[0]).join("");
  return `${last} ${initials}`.toUpperCase();
}

// Tên file zip không được lẫn dấu tiếng Việt (một số trình giải nén/OS hiển thị
// sai font), nên bỏ dấu về chữ Latin thường trước khi qua safeFileName.
function stripVietnameseDiacritics(value = "") {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

function toFileNameAscii(value = "") {
  return stripVietnameseDiacritics(value).toLowerCase();
}

function paymentExportRecordAmount(record = {}) {
  const payload = record.payload || {};
  const lines = Array.isArray(payload.lines) ? payload.lines : [];
  if (lines.length) {
    return lines.reduce((sum, line) => {
      const fallback = Number(line.quantity || line.days || 0) * Number(line.unitPrice || 0);
      return sum + Number(line.amount ?? fallback ?? 0);
    }, 0);
  }
  return Number(record.amount ?? payload.amount ?? 0);
}

function isPaymentExportRecognizedRecord(record = {}) {
  const status = String(record.status || "");
  const source = String(record.payload?.source || "");
  if (["leader", "payments"].includes(record.cost_type)) return status === "approved";
  if (record.cost_type === "equipment") {
    return PAYMENT_EXPORT_FINAL_STATUSES.has(status)
      || (source === "external_equipment" && paymentExportRecordAmount(record) > 0);
  }
  return false;
}

async function fetchPaymentExportRecords(projectId, throughMonth) {
  const result = await pool.query(
    `SELECT * FROM project_cost_records
     WHERE project_id = $1 AND cost_type = ANY($2::text[]) AND month <= $3
     ORDER BY month, created_at`,
    [projectId, PAYMENT_EXPORT_COST_TYPES, throughMonth],
  );
  return result.rows.filter(isPaymentExportRecognizedRecord);
}

async function fetchPaymentExportEstimateSpentMap(projectId, estimateResolver) {
  const result = await pool.query(
    `SELECT cost_type, month, status, amount, payload FROM project_cost_records
     WHERE project_id = $1 AND cost_type = ANY($2::text[])`,
    [projectId, PAYMENT_EXPORT_COST_TYPES],
  );
  const map = new Map();
  for (const row of result.rows) {
    if (!isPaymentExportRecognizedRecord(row)) continue;
    const lines = Array.isArray(row.payload?.lines) ? row.payload.lines : [];
    for (const line of lines) {
      const estimateRowId = String(estimateResolver.resolve(line, { month: row.month })?.id || line.estimateRowId || "");
      if (!estimateRowId) continue;
      const fallback = Number(line.quantity || 0) * Number(line.unitPrice || 0);
      const amount = Number(line.amount ?? fallback ?? 0);
      map.set(estimateRowId, (map.get(estimateRowId) || 0) + amount);
    }
  }
  return map;
}

function formatDdMmYyyy(value) {
  const iso = dateText(value);
  if (!iso || iso.length < 10) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// Dòng công tác phí (cost_type=leader) không có field mô tả riêng cho từng dòng
// (chỉ có fromDate/toDate/type/days/unitPrice/amount) — diễn giải phải tự dựng
// lại đúng cách UI đang hiển thị (renderPaymentApprovalRows/renderCostDetailLines),
// và ghi chú thật của cả phiếu nằm ở payload.note (record-level), không phải line.note.
function describeLeaderCostLine(line = {}) {
  const kind = line.type === "deputy"
    ? "Công tác phí Phó bộ phận"
    : (line.type === "stay" ? "Công tác phí ở lại điểm triển khai" : "Công tác phí không ở lại");
  const from = formatDdMmYyyy(line.fromDate);
  const to = formatDdMmYyyy(line.toDate);
  const range = from && to && from !== to ? `${from} - ${to}` : (from || to);
  return range ? `${kind}, ngày ${range}` : kind;
}

function resolvePaymentExportEstimateLabel(line = {}, estimateRow = null) {
  if (estimateRow) {
    const code = estimateRow.item_code || estimateRow.payload?.stt || "";
    return `${code} - ${estimateRow.content || ""}`.replace(/^\s*-\s*/, "").trim();
  }
  // Phiếu đã duyệt giữ snapshot nhãn dự toán tại thời điểm duyệt. Khi người
  // dùng nhập lại/xóa phiên bản dự toán, ID dòng cũ có thể không còn trong bảng
  // project_estimate_rows nhưng snapshot vẫn là đầu mục hợp lệ của chứng từ.
  // Không được biến trường hợp đó thành "Chưa gán mục dự toán" khi xuất file.
  const approvedLabel = String(line.estimateRowLabel || "").trim();
  return approvedLabel || "Chưa gán mục dự toán";
}

function normalizePaymentExportEstimateContent(value = "") {
  return stripVietnameseDiacritics(String(value || ""))
    .replace(/^\s*\d+(?:\.\d+)*\s*[-–—:]\s*/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function buildPaymentExportEstimateResolver(records = [], estimateRows = []) {
  const rowsById = new Map(estimateRows.map((row) => [String(row.id), row]));
  const rowsByContent = new Map();
  const versionUsage = new Map();
  const versionUsageByMonth = new Map();
  estimateRows.forEach((row) => {
    const key = normalizePaymentExportEstimateContent(row.content);
    if (!key) return;
    if (!rowsByContent.has(key)) rowsByContent.set(key, []);
    rowsByContent.get(key).push(row);
  });
  records.forEach((record) => {
    const lines = Array.isArray(record.payload?.lines) ? record.payload.lines : [];
    lines.forEach((line) => {
      const row = rowsById.get(String(line.estimateRowId || ""));
      if (!row?.version_id) return;
      const versionId = String(row.version_id);
      versionUsage.set(versionId, (versionUsage.get(versionId) || 0) + 1);
      const month = String(record.month || "");
      if (!versionUsageByMonth.has(month)) versionUsageByMonth.set(month, new Map());
      const monthUsage = versionUsageByMonth.get(month);
      monthUsage.set(versionId, (monthUsage.get(versionId) || 0) + 1);
    });
  });
  const resolve = (line = {}, options = {}) => {
    const direct = rowsById.get(String(line.estimateRowId || ""));
    if (direct) return direct;
    const contentKey = normalizePaymentExportEstimateContent(line.estimateRowLabel || options.fallbackContent);
    const candidates = rowsByContent.get(contentKey) || [];
    return [...candidates].sort((left, right) => {
      const monthUsage = versionUsageByMonth.get(String(options.month || ""));
      const monthUsageDiff = Number(monthUsage?.get(String(right.version_id)) || 0) - Number(monthUsage?.get(String(left.version_id)) || 0);
      if (monthUsageDiff) return monthUsageDiff;
      if (monthUsage && monthUsage.size) {
        const leftUsed = monthUsage.has(String(left.version_id));
        const rightUsed = monthUsage.has(String(right.version_id));
        if (leftUsed !== rightUsed) return Number(rightUsed) - Number(leftUsed);
      }
      const activeDiff = Number(right.is_active === true) - Number(left.is_active === true);
      if (activeDiff) return activeDiff;
      const usageDiff = Number(versionUsage.get(String(right.version_id)) || 0) - Number(versionUsage.get(String(left.version_id)) || 0);
      if (usageDiff) return usageDiff;
      return Number(right.sort_order || 0) - Number(left.sort_order || 0);
    })[0] || null;
  };
  return { resolve };
}

// Bảng màu nhạt, đủ tương phản với chữ đen — lặp vòng khi số người nhận vượt quá
// số màu, mỗi người luôn giữ đúng 1 màu xuyên suốt file nhờ PAYMENT_EXPORT_ROW_COLORS
// được gán cố định theo thứ tự xuất hiện (đã sắp theo tên).
const PAYMENT_EXPORT_ROW_COLORS = [
  "FFE0F2FE", "FFFCE7F3", "FFFEF3C7", "FFDCFCE7", "FFEDE9FE",
  "FFFFE4E6", "FFE2E8F0", "FFD1FAE5", "FFFDE68A", "FFE0E7FF",
];

function paymentExportGroupLabel(costType = "") {
  return ({ equipment: "Chi phí thuê thiết bị", leader: "Công tác phí", payments: "Thanh toán" })[costType] || costType;
}

function paymentExportStatusLabel(record = {}) {
  if (record.cost_type === "equipment" && record.status === "pending" && record.payload?.source === "external_equipment") return "Phát sinh tự động";
  return ({ approved: "Đã duyệt", admin_approved: "Admin đã duyệt", paid: "Đã thanh toán", done: "Hoàn tất" })[record.status] || String(record.status || "");
}

function paymentExportFallbackEstimateContent(costType = "") {
  if (costType === "equipment") return "Chi phí khấu hao thiết bị";
  return "";
}

function buildPaymentExportRows(records, estimateResolver) {
  const rows = [];
  let stt = 0;
  for (const record of records) {
    const payload = record.payload || {};
    const recipientName = payload.createdByName || payload.createdByUsername || "";
    const recipientCode = payload.createdByCode || payload.createdByUsername || "";
    const isLeaderCost = record.cost_type === "leader";
    const fallbackEstimateContent = paymentExportFallbackEstimateContent(record.cost_type);
    const lines = Array.isArray(payload.lines) ? payload.lines : [];
    for (const line of lines) {
      stt += 1;
      const fallback = Number(line.quantity || 0) * Number(line.unitPrice || 0);
      const amount = Number(line.amount ?? fallback ?? 0);
      const estimateRow = estimateResolver.resolve(line, { fallbackContent: fallbackEstimateContent, month: record.month });
      const estimateRowId = String(estimateRow?.id || line.estimateRowId || "");
      const description = isLeaderCost
        ? describeLeaderCostLine(line)
        : (line.description || record.title || record.description || "");
      const note = isLeaderCost ? (payload.note || "") : (line.note || "");
      rows.push({
        stt,
        month: record.month,
        group: paymentExportGroupLabel(record.cost_type),
        status: paymentExportStatusLabel(record),
        description,
        unit: line.unit || "",
        quantity: Number(line.quantity || line.days || 0),
        unitPrice: Number(line.unitPrice || 0),
        amount,
        note,
        recipientName,
        recipientCode,
        estimateRowId,
        estimateLabel: resolvePaymentExportEstimateLabel(line, estimateRow),
        estimateAmount: estimateRow ? Number(estimateRow.amount || 0) : null,
        evidence: Array.isArray(line.evidence) ? line.evidence : [],
      });
    }
  }
  rows.sort((a, b) => a.month.localeCompare(b.month) || a.group.localeCompare(b.group, "vi") || a.recipientName.localeCompare(b.recipientName, "vi") || a.stt - b.stt);
  const monthCounters = new Map();
  rows.forEach((row) => {
    const next = (monthCounters.get(row.month) || 0) + 1;
    monthCounters.set(row.month, next);
    row.stt = next;
  });
  return rows;
}

function paymentExportMonthSequence(fromMonth, throughMonth) {
  if (!/^\d{4}-\d{2}$/.test(fromMonth) || !/^\d{4}-\d{2}$/.test(throughMonth) || fromMonth > throughMonth) return [];
  const months = [];
  let [year, month] = fromMonth.split("-").map(Number);
  const [endYear, endMonth] = throughMonth.split("-").map(Number);
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month > 12) { year += 1; month = 1; }
  }
  return months;
}

function paymentExportMonthSheetName(month) {
  const [year, number] = String(month || "").split("-");
  return `T${number}-${year}`;
}

function paymentExportFormulaSheetName(name) {
  return `'${String(name || "").replace(/'/g, "''")}'`;
}

function paymentExportEstimateKey(row = {}) {
  if (row.estimateRowId) return String(row.estimateRowId);
  const label = normalizePaymentExportEstimateContent(row.estimateLabel || row.group || "khong gan");
  return `unassigned:${label || "khong-gan"}`;
}

function stylePaymentExportHeader(row) {
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { name: "Times New Roman", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = taskExportBorder();
  });
  row.height = 32;
}

function stylePaymentExportTitle(sheet, title, lastColumn) {
  sheet.mergeCells(`A1:${lastColumn}1`);
  const cell = sheet.getCell("A1");
  cell.value = title;
  cell.font = { name: "Times New Roman", size: 16, bold: true, color: { argb: "FFFFFFFF" } };
  cell.alignment = { vertical: "middle", horizontal: "center" };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
  sheet.getRow(1).height = 28;
}

async function buildPaymentExportWorkbook(project, throughMonth, months, rows, estimateRows) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "QLDA TKDA";
  workbook.created = new Date();
  workbook.calcProperties.fullCalcOnLoad = true;
  workbook.calcProperties.forceFullCalc = true;

  const rowsByMonth = new Map(months.map((month) => [month, rows.filter((row) => row.month === month)]));
  rows.forEach((row) => { row.estimateKey = paymentExportEstimateKey(row); });
  const actualByEstimateKey = new Map();
  rows.forEach((row) => actualByEstimateKey.set(row.estimateKey, (actualByEstimateKey.get(row.estimateKey) || 0) + Number(row.amount || 0)));

  const budgetRows = estimateRows.map((estimateRow) => ({
    key: String(estimateRow.id),
    version: estimateRow.version_name || "Dự toán",
    active: estimateRow.is_active === true ? "Đang áp dụng" : "Tham chiếu",
    code: estimateRow.item_code || estimateRow.payload?.stt || "",
    content: estimateRow.content || "",
    amount: Number(estimateRow.amount || 0),
    note: estimateRow.note || "",
  }));
  const knownBudgetKeys = new Set(budgetRows.map((row) => row.key));
  rows.forEach((row) => {
    if (knownBudgetKeys.has(row.estimateKey)) return;
    knownBudgetKeys.add(row.estimateKey);
    budgetRows.push({
      key: row.estimateKey,
      version: "Ngoài dự toán",
      active: "Cần kiểm tra",
      code: "",
      content: row.estimateLabel || row.group || "Chưa gán mục dự toán",
      amount: 0,
      note: "Khoản phát sinh chưa liên kết được với dòng dự toán.",
    });
  });

  const budgetSheet = workbook.addWorksheet("DuToan", {
    properties: { defaultRowHeight: 20 },
    views: [{ state: "frozen", xSplit: 4, ySplit: 3 }],
  });
  stylePaymentExportTitle(budgetSheet, `DỰ TOÁN VÀ ĐỐI CHIẾU TOÀN KỲ — ${project?.project_code || project?.name || ""}`, "I");
  budgetSheet.mergeCells("A2:I2");
  budgetSheet.getCell("A2").value = `Số đã chi được cộng bằng công thức từ các sheet tháng, đến hết ${throughMonth}. Cột Còn lại = Dự toán - Đã chi.`;
  budgetSheet.getCell("A2").font = { name: "Times New Roman", size: 11, italic: true, color: { argb: "FF475569" } };
  budgetSheet.getCell("A2").alignment = { wrapText: true, vertical: "middle" };
  budgetSheet.addRow(["Phiên bản", "Phạm vi", "STT", "Nội dung dự toán", "Số tiền dự toán", "Đã chi đến kỳ", "Còn lại", "Ghi chú", "Mã đối chiếu"]);
  stylePaymentExportHeader(budgetSheet.getRow(3));
  budgetSheet.columns = [
    { width: 22 }, { width: 15 }, { width: 10 }, { width: 44 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 32 }, { width: 42 },
  ];
  budgetRows.forEach((item, index) => {
    const excelRow = index + 4;
    const monthFormulaParts = months.map((month) => {
      const monthRows = rowsByMonth.get(month) || [];
      const lastRow = Math.max(4, monthRows.length + 3);
      const sheetName = paymentExportFormulaSheetName(paymentExportMonthSheetName(month));
      return `SUMIF(${sheetName}!$R$4:$R$${lastRow},$I${excelRow},${sheetName}!$G$4:$G$${lastRow})`;
    });
    const spent = Number(actualByEstimateKey.get(item.key) || 0);
    const row = budgetSheet.addRow([
      item.version, item.active, item.code, item.content, item.amount,
      { formula: monthFormulaParts.length ? `SUM(${monthFormulaParts.join(",")})` : "0", result: spent },
      { formula: `E${excelRow}-F${excelRow}`, result: Number(item.amount || 0) - spent },
      item.note, item.key,
    ]);
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = { name: "Times New Roman", size: 11, color: { argb: "FF0F172A" } };
      cell.border = taskExportBorder();
      cell.alignment = { vertical: "middle", horizontal: [1, 2, 3, 4, 8].includes(colNumber) ? "left" : "right", wrapText: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: item.version === "Ngoài dự toán" ? "FFFFE4E6" : (index % 2 ? "FFF8FAFC" : "FFFFFFFF") } };
      if ([5, 6, 7].includes(colNumber)) cell.numFmt = "#,##0";
    });
  });
  budgetSheet.autoFilter = { from: "A3", to: "H3" };
  budgetSheet.getColumn(9).hidden = true;

  const colorByRecipient = new Map();
  const colorFor = (recipientKey) => {
    if (!colorByRecipient.has(recipientKey)) colorByRecipient.set(recipientKey, PAYMENT_EXPORT_ROW_COLORS[colorByRecipient.size % PAYMENT_EXPORT_ROW_COLORS.length]);
    return colorByRecipient.get(recipientKey);
  };
  const cumulativeBeforeMonth = new Map();
  for (const month of months) {
    const monthRows = rowsByMonth.get(month) || [];
    const sheetName = paymentExportMonthSheetName(month);
    const sheet = workbook.addWorksheet(sheetName, {
      properties: { defaultRowHeight: 20 },
      views: [{ state: "frozen", xSplit: 3, ySplit: 3 }],
    });
    stylePaymentExportTitle(sheet, `CHI PHÍ THÁNG ${month} — ${project?.project_code || project?.name || ""}`, "R");
    sheet.mergeCells("A2:R2");
    sheet.getCell("A2").value = "Các cột Dự toán, Đã chi trước tháng, Lũy kế và Còn lại là công thức; mở file Excel để kiểm tra trực tiếp.";
    sheet.getCell("A2").font = { name: "Times New Roman", size: 11, italic: true, color: { argb: "FF475569" } };
    sheet.addRow([
      "STT", "Nhóm chi phí", "Khoản mục", "ĐVT", "Số lượng", "Đơn giá", "Phát sinh tháng",
      "Người nhận/Nguồn", "Trạng thái", "Mục dự toán", "Dự toán", "Đã chi trước tháng",
      "Lũy kế sau dòng", "Còn lại", "Cảnh báo", "Ghi chú", "Chứng từ", "Mã đối chiếu",
    ]);
    stylePaymentExportHeader(sheet.getRow(3));
    sheet.columns = [
      { width: 6 }, { width: 18 }, { width: 40 }, { width: 10 }, { width: 11 }, { width: 15 }, { width: 17 },
      { width: 24 }, { width: 21 }, { width: 36 }, { width: 17 }, { width: 18 }, { width: 18 }, { width: 18 },
      { width: 23 }, { width: 34 }, { width: 12 }, { width: 42 },
    ];
    const monthRunning = new Map();
    monthRows.forEach((line, index) => {
      const excelRow = index + 4;
      const budgetAmount = Number(line.estimateAmount || 0);
      const before = Number(cumulativeBeforeMonth.get(line.estimateKey) || 0);
      const running = Number(monthRunning.get(line.estimateKey) || 0) + Number(line.amount || 0);
      monthRunning.set(line.estimateKey, running);
      const cumulative = before + running;
      const remaining = budgetAmount - cumulative;
      const isUnassigned = line.estimateKey.startsWith("unassigned:");
      const priorFormulaParts = months.slice(0, months.indexOf(month)).map((priorMonth) => {
        const priorRows = rowsByMonth.get(priorMonth) || [];
        const lastRow = Math.max(4, priorRows.length + 3);
        const priorSheet = paymentExportFormulaSheetName(paymentExportMonthSheetName(priorMonth));
        return `SUMIF(${priorSheet}!$R$4:$R$${lastRow},$R${excelRow},${priorSheet}!$G$4:$G$${lastRow})`;
      });
      const row = sheet.addRow([
        line.stt, line.group, line.description, line.unit, line.quantity || "", line.unitPrice || "", line.amount,
        `${line.recipientName}${line.recipientCode ? ` (${line.recipientCode})` : ""}`, line.status, line.estimateLabel,
        { formula: `SUMIF(DuToan!$I:$I,$R${excelRow},DuToan!$E:$E)`, result: budgetAmount },
        { formula: priorFormulaParts.length ? `SUM(${priorFormulaParts.join(",")})` : "0", result: before },
        { formula: `L${excelRow}+SUMIF($R$4:R${excelRow},R${excelRow},$G$4:G${excelRow})`, result: cumulative },
        { formula: `K${excelRow}-M${excelRow}`, result: remaining },
        { formula: `IF(LEFT(R${excelRow},11)="unassigned:","Chưa gán mục dự toán",IF(N${excelRow}<0,"Vượt dự toán",""))`, result: isUnassigned ? "Chưa gán mục dự toán" : (remaining < 0 ? "Vượt dự toán" : "") },
        line.note, line.evidence.length, line.estimateKey,
      ]);
      const fillColor = colorFor(line.recipientCode || line.recipientName || line.group || "__unknown__");
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = { name: "Times New Roman", size: 11, color: { argb: "FF0F172A" } };
        cell.border = taskExportBorder();
        cell.alignment = { vertical: "middle", horizontal: [2, 3, 8, 9, 10, 15, 16].includes(colNumber) ? "left" : "right", wrapText: true };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: isUnassigned ? "FFFFE4E6" : fillColor } };
        if ([6, 7, 11, 12, 13, 14].includes(colNumber)) cell.numFmt = "#,##0";
      });
    });
    monthRunning.forEach((amount, key) => cumulativeBeforeMonth.set(key, Number(cumulativeBeforeMonth.get(key) || 0) + amount));
    if (!monthRows.length) {
      sheet.mergeCells("A4:Q4");
      sheet.getCell("A4").value = "Không phát sinh chi phí trong tháng.";
      sheet.getCell("A4").alignment = { horizontal: "center", vertical: "middle" };
      sheet.getCell("A4").font = { name: "Times New Roman", size: 11, italic: true, color: { argb: "FF64748B" } };
    }
    sheet.autoFilter = { from: "A3", to: "Q3" };
    sheet.getColumn(18).hidden = true;
  }
  return workbook.xlsx.writeBuffer();
}

async function buildPaymentExportZip(res, projectId, throughMonth, actor) {
  const project = await getProjectRow(projectId);
  if (!project) throw new Error("Không tìm thấy dự án");
  const access = await getProjectAccess(projectId, actor);
  if (!access.view) { const error = new Error("Không có quyền truy cập dự án"); error.statusCode = 403; throw error; }

  const [records, estimateRowsResult] = await Promise.all([
    fetchPaymentExportRecords(projectId, throughMonth),
    pool.query(
      `SELECT r.*, v.is_active, v.name AS version_name
         FROM project_estimate_rows r
         LEFT JOIN project_estimate_versions v ON v.id = r.version_id
        WHERE r.project_id = $1
        ORDER BY r.sort_order, r.id`,
      [projectId],
    ),
  ]);
  if (!records.length) { const error = new Error(`Không có chi phí phát sinh nào đến hết tháng ${throughMonth}.`); error.statusCode = 404; throw error; }

  const estimateResolver = buildPaymentExportEstimateResolver(records, estimateRowsResult.rows);
  const rows = buildPaymentExportRows(records, estimateResolver);
  if (!rows.length) { const error = new Error(`Không có dòng chi phí hợp lệ nào đến hết tháng ${throughMonth}.`); error.statusCode = 404; throw error; }
  const firstMonth = [...new Set(rows.map((row) => row.month).filter(Boolean))].sort()[0];
  const months = paymentExportMonthSequence(firstMonth, throughMonth);
  const workbookBuffer = await buildPaymentExportWorkbook(project, throughMonth, months, rows, estimateRowsResult.rows);

  const evidenceIds = new Set();
  rows.forEach((line) => line.evidence.forEach((file) => { if (file?.id) evidenceIds.add(file.id); }));
  const attachmentsById = new Map();
  if (evidenceIds.size) {
    const attachmentsResult = await pool.query("SELECT * FROM file_attachments WHERE id = ANY($1::uuid[])", [[...evidenceIds]]);
    attachmentsResult.rows.forEach((row) => attachmentsById.set(row.id, row));
  }
  const unavailableEvidenceIds = [...evidenceIds].filter((id) => {
    const attachment = attachmentsById.get(id);
    return !attachment || !fs.existsSync(resolveAttachmentStoragePath(attachment));
  });
  if (unavailableEvidenceIds.length) {
    const error = new Error(`Không thể xuất hồ sơ: thiếu ${unavailableEvidenceIds.length} chứng từ vật lý.`);
    error.statusCode = 409;
    error.details = { unavailableEvidenceIds };
    throw error;
  }

  const archiver = require("archiver");
  const archive = archiver("zip", { zlib: { level: 9 } });
  const filename = `doi-chieu-chi-phi-toan-ky-${safeFileName(project.project_code || project.name || projectId)}-den-${throughMonth}.zip`;
  res.writeHead(200, {
    "content-type": "application/zip",
    "content-disposition": attachmentDisposition(filename),
  });
  archive.on("error", (error) => { console.warn(`[project-service] payment-export-zip archive error: ${error.message}`); res.destroy(error); });
  archive.pipe(res);
  archive.append(workbookBuffer, { name: `doi-chieu-chi-phi-toan-ky-den-${throughMonth}.xlsx` });

  const usedNames = new Set();
  rows.forEach((line) => {
    line.evidence.forEach((file) => {
      const attachment = attachmentsById.get(file?.id);
      if (!attachment) return;
      const ext = path.extname(attachment.original_name || "") || "";
      const baseName = safeFileName(toFileNameAscii(`${abbreviateFullName(line.recipientName) || line.recipientCode || "NV"}_${line.description || line.note || "hoa-don"}`));
      let zipName = `${baseName}${ext}`;
      let suffix = 1;
      while (usedNames.has(zipName)) { zipName = `${baseName}_${suffix}${ext}`; suffix += 1; }
      usedNames.add(zipName);
      archive.file(resolveAttachmentStoragePath(attachment), { name: `hoa-don/${line.month}/${zipName}` });
    });
  });

  await archive.finalize();
  await logAudit({ actor, action: "export", entityType: "payment_export_zip", projectId, details: { throughMonth, fromMonth: firstMonth, monthCount: months.length, lineCount: rows.length } });
}

async function buildTaskExportBuffer(project, tasks, users, milestones) {
  const todayText = dateText(new Date());
  const exportRows = buildTaskExportRows(tasks, users, milestones, todayText);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "QLDA TKDA";
  workbook.created = new Date();

  const taskSheet = workbook.addWorksheet("CongViecDuAn", {
    properties: { defaultRowHeight: 20 },
    views: [{ state: "frozen", xSplit: 2, ySplit: 1 }],
  });
  taskSheet.addRow(TASK_EXPORT_COLUMNS.map((col) => col.header));
  exportRows.forEach((entry) => taskSheet.addRow(entry.cells));
  styleTaskExportSheet(taskSheet, exportRows);

  const summaryRows = buildTaskExportSummaryRows(project, tasks, exportRows, todayText);
  const summarySheet = workbook.addWorksheet("TongQuan");
  summaryRows.forEach((row) => summarySheet.addRow(row));
  styleTaskExportSummarySheet(summarySheet, summaryRows);

  const catalogRows = buildMilestoneCatalogRows(milestones);
  const catalogSheet = workbook.addWorksheet("DanhMucMilestone");
  catalogRows.forEach((row) => catalogSheet.addRow(row));
  catalogSheet.columns = [{ width: 20 }, { width: 34 }, { width: 12 }, { width: 10 }, { width: 40 }];
  applyWorkbookSheetStyle(catalogSheet, "DanhMucMilestone", { layout: "table" });

  // File xuất cũng mang theo danh mục loại công việc để sửa xong import ngược lại
  // vẫn chọn được đúng luồng WBS dự án / làm lại / việc ngoài.
  const kindCatalogRows = buildTaskKindCatalogRows();
  const kindCatalogSheet = workbook.addWorksheet("DanhMucLoaiCongViec");
  kindCatalogRows.forEach((row) => kindCatalogSheet.addRow(row));
  kindCatalogSheet.columns = [{ width: 24 }, { width: 16 }, { width: 80 }];
  applyWorkbookSheetStyle(kindCatalogSheet, "DanhMucLoaiCongViec", { layout: "table" });

  if (exportRows.length) {
    const kindCol = columnLetter(TASK_EXPORT_COLUMNS.findIndex((col) => col.header === "Loại công việc") + 1);
    taskSheet.dataValidations.add(`${kindCol}2:${kindCol}${exportRows.length + 1}`, {
      type: "list",
      allowBlank: true,
      formulae: [`DanhMucLoaiCongViec!$A$2:$A$${kindCatalogRows.length}`],
      showErrorMessage: true,
      errorTitle: "Loại công việc không hợp lệ",
      error: "Chọn một dòng trong sheet DanhMucLoaiCongViec để import lại không bị lỗi.",
    });
  }

  return workbook.xlsx.writeBuffer();
}

async function sendTaskExport(res, projectId) {
  const [project, tasks, users, milestones] = await Promise.all([
    getProjectRow(projectId),
    listProjectTasks(projectId),
    getUsersForAssigneeLookup(),
    listProjectMilestones(projectId),
  ]);
  if (!project) throw new Error("Không tìm thấy dự án");
  const buffer = await buildTaskExportBuffer(project, tasks, users, milestones);
  const filename = `cong-viec-du-an.xlsx`;
  try {
    await archiveExportBuffer(filename, buffer);
  } catch (error) {
    console.warn(`[project-service] cannot archive export: ${error.message}`);
  }
  res.writeHead(200, {
    "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "content-disposition": attachmentDisposition(filename),
    "content-length": buffer.length,
  });
  res.end(buffer);
}

async function importTaskXlsx(projectId, buffer) {
  const [project, users] = await Promise.all([getProjectRow(projectId), getUsersForAssigneeLookup()]);
  if (!project) throw new Error("Không tìm thấy dự án");
  const rows = readXlsxRows(buffer);
  const imported = [];
  const parsed = [];
  let updatedCount = 0;
  let rowNumber = 1;
  for (const row of rows) {
    rowNumber += 1;
    const workName = String(getRowValue(row, ["Tên Công Việc", "Ten Cong Viec", "TenCongViec", "Tên công việc"]) || "").trim();
    if (!workName) continue;
    const rawProductivity = getRowValue(row, ["Năng Suất Định Mức", "Nang Suat Dinh Muc", "NangSuatDinhMuc", "Năng Suất", "Nang Suat", "NangSuat"]);
    const productivityHours = rawProductivity === "" ? 0 : parseExcelNumber(rawProductivity, 0);
    // File mẫu không gán người phụ trách; PM/Leader thực hiện bước này trên UI sau import.
    const rawAssignee = getRowValue(row, ["Người Phụ Trách", "Nguoi Phu Trach", "NguoiPhuTrach"]);
    const assignee = rawAssignee ? resolveProjectTaskAssignee(project, rawAssignee, users) : "";
    const workVolume = parseExcelNumber(getRowValue(row, ["Khối lượng tổng", "Khối lượng tổng ", "Khoi luong tong", "KhoiLuongTong", "Khối lượng theo kế hoạch", "Khoi luong theo ke hoach", "KhoiLuongTheoKeHoach"]), 0);
    const weight = parseTaskWeightFromExcel(getRowValue(row, ["Tỉ trọng", "Ti trong", "TiTrong"]));
    const taskKind = resolveImportedTaskKind(
      getRowValue(row, ["Loại công việc", "Loai cong viec", "LoaiCongViec", "Loại", "Loai"]),
      workVolume,
      weight,
    );
    // Mẫu mới không có cột ngày. File cũ còn cột ngày thì vẫn đọc — nhưng chỉ
    // dùng cho việc ngoài, vì ngày của việc dự án do kế hoạch quyết định.
    const rawStartDate = excelDate(getRowValue(row, ["Ngày Bắt Đầu", "Ngay Bat Dau", "NgayBatDau"]));
    const rawEndDate = excelDate(getRowValue(row, ["Ngày Kết Thúc", "Ngay Ket Thuc", "NgayKetThuc"]));
    const payload = {
      assignee,
      workType: workName,
      workContent: workName,
      productivityHours,
      workVolume,
      // Form WBS chuẩn có cột Đơn vị tính; file cũ không có thì để trống như trước.
      volumeUnit: String(getRowValue(row, ["Đơn vị tính", "Don vi tinh", "DonViTinh", "ĐVT", "DVT", "Đơn vị", "Don vi"]) || "").trim(),
      weight,
      // Việc dự án: để trống ngày, chờ kế hoạch duyệt rồi đổ xuống.
      // Việc ngoài: lấy ngày trong file nếu có, không thì để trống và bị chặn
      // cho tới khi người dùng điền trên web.
      startDate: taskKind === "external" ? (rawStartDate || "") : "",
      endDate: taskKind === "external" ? (rawEndDate || "") : "",
      taskKind,
      note: productivityHours > 0 ? "" : "Không áp dụng năng suất dự án",
    };
    const error = validateTask(payload, { requireExternalDates: false });
    if (error) throw new Error(`Dòng ${rowNumber}: ${error}`);
    const assignmentError = payload.assignee ? validateTaskAssignment(project, payload) : "";
    if (assignmentError) throw new Error(`Dòng ${rowNumber}: ${assignmentError}`);
    parsed.push({ rowNumber, payload });
  }

  // ==== Kiểm tra TRỌN GÓI trước khi ghi một dòng nào ====
  //
  // Trước đây vừa kiểm vừa tạo trong cùng vòng lặp: file 50 dòng mà dòng 30 sai
  // thì 29 dòng đầu đã nằm trong CSDL rồi mới báo lỗi, người dùng phải đi dọn
  // tay. Giờ sai bất kỳ đâu là không ghi gì cả.
  const existing = (await pool.query(
    "SELECT id, work_type, work_content, task_kind, weight, start_date, end_date FROM project_tasks WHERE project_id = $1",
    [projectId],
  )).rows;
  const norm = (value) => String(value || "").trim().toLowerCase();
  const existingByName = new Map();
  existing.forEach((row) => {
    [row.work_content, row.work_type].filter(Boolean).forEach((name) => {
      if (!existingByName.has(norm(name))) existingByName.set(norm(name), row);
    });
  });

  // Trùng tên ngay trong file thì chặn: không biết dòng nào mới là dòng đúng.
  const seen = new Map();
  parsed.forEach(({ rowNumber, payload }) => {
    const key = norm(payload.workContent);
    if (seen.has(key)) throw new Error(`Dòng ${rowNumber}: "${payload.workContent}" bị trùng với dòng ${seen.get(key)} trong cùng file.`);
    seen.set(key, rowNumber);
  });

  // Tỉ trọng tính trên KẾT QUẢ SAU khi import, không cộng dồn từng dòng.
  //
  // Đây là chỗ làm "import lại" luôn thất bại: file xuất ra có đủ 100% tỉ trọng,
  // nạp ngược vào chính dự án đó thì cách cộng cũ ra 200% và chặn ngay từ dòng
  // đầu. Đầu việc trùng tên là CẬP NHẬT chứ không phải thêm mới, nên tỉ trọng
  // của bản cũ phải bị thay chứ không cộng thêm.
  const replacedIds = new Set(parsed.map(({ payload }) => existingByName.get(norm(payload.workContent))?.id).filter(Boolean));
  const keptWeight = existing
    .filter((row) => !replacedIds.has(row.id) && String(row.task_kind || "normal") !== "rework")
    .reduce((sum, row) => sum + Number(row.weight || 0), 0);
  const importedWeight = parsed.reduce((sum, { payload }) => sum + resolveTaskWeight(payload), 0);
  const totalWeight = keptWeight + importedWeight;
  if (totalWeight > 100.01) {
    throw new Error(`Tổng tỉ trọng sau khi import là ${Number(totalWeight.toFixed(2))}%, vượt quá 100%. Hãy chỉnh lại cột Tỉ trọng trong file.`);
  }

  // ==== Ghi ====
  for (const { payload } of parsed) {
    const prior = existingByName.get(norm(payload.workContent));
    if (prior) {
      // Import lại = cập nhật đầu việc cũ, không đẻ thêm bản trùng tên.
      //
      // Giữ nguyên ngày đang có: mẫu 8 cột không mang ngày, mà `updateProjectTask`
      // ghi thẳng giá trị nhận được — không chép lại thì mỗi lần import là xoá
      // sạch ngày mà đầu việc đã nhận từ kế hoạch, rồi lại phải đi đồng bộ tay.
      const updated = await updateProjectTask(projectId, prior.id, {
        ...payload,
        startDate: payload.startDate || dateText(prior.start_date),
        endDate: payload.endDate || dateText(prior.end_date),
      });
      if (updated) { imported.push(updated); updatedCount += 1; }
      continue;
    }
    imported.push(await createProjectTask(projectId, payload));
  }
  imported.updatedCount = updatedCount;
  return imported;
}

async function sendAttendanceTemplate(res, projectId) {
  const tasks = await listProjectTasks(projectId);
  const sampleTask = tasks[0];
  sendXlsx(
    res,
    "mau-cham-cong-ngay.xlsx",
    [
      ["Ngay", "MaNV", "HoTen", "Slot", "LoaiCong", "MaCongViec", "TenCongViec", "SoGio", "KhoiLuong", "Check", "GhiChu"],
      [new Date().toISOString().slice(0, 10), "NV001", "Nguyen Van A", 1, "CC", "", "Cham cong gio", 8, 0, "OK", ""],
      [
        new Date().toISOString().slice(0, 10),
        "NV001",
        "Nguyen Van A",
        2,
        "NS",
        sampleTask?.id || "",
        sampleTask ? `${sampleTask.workType} - ${sampleTask.workContent}` : "Scan - Scan hồ sơ",
        8,
        100,
        "OK",
        "",
      ],
    ],
    "ChamCongNgay",
  );
}

async function importAttendanceXlsx(projectId, buffer, actor = null) {
  const rows = readXlsxRows(buffer);
  const imported = [];
  const staff = await listProjectStaff(projectId);
  let skippedCompany = 0;
  for (const row of rows) {
    if (!row.Ngay && !row.MaNV && !row.HoTen) continue;
    const payload = {
      employeeCode: String(row.MaNV || "").trim(),
      fullName: String(row.HoTen || "").trim(),
      workDate: excelDate(row.Ngay),
      taskSlot: Number(row.Slot || 1),
      workHours: Number(row.SoGio || 0),
      attendanceType: String(row.LoaiCong || "CC").trim(),
      workTaskId: String(row.MaCongViec || "").trim(),
      workName: String(row.TenCongViec || "").trim(),
      quantity: Number(row.KhoiLuong || 0),
      checkResult: String(row.Check || "OK").trim(),
      isValid: true,
      note: String(row.GhiChu || ""),
    };
    if (isCompanyAttendance(payload, staff)) { skippedCompany += 1; continue; }
    const error = validateAttendance(payload);
    if (error) throw new Error(`${error}: ${payload.employeeCode || payload.fullName}`);
    imported.push(await createAttendance(projectId, payload, actor));
  }
  imported.skippedCompany = skippedCompany;
  return imported;
}

async function handleRequest(req, res) {
  const startedAt = Date.now();
  const clientRequestId = String(req.headers["x-client-request-id"] || "").replace(/[^a-zA-Z0-9._:-]/g, "").slice(0, 128);
  if (clientRequestId) res.setHeader("x-client-request-id", clientRequestId);
  res.on("finish", () => {
    const elapsedMs = Date.now() - startedAt;
    // Không dựng lại URL từ header host ở đây: host/URL lỗi sẽ ném ngoại lệ trong
    // listener "finish" (ngoài try/catch) và làm sập cả tiến trình.
    const requestPath = String(req.url || "").split("?")[0];
    // Kết nối SSE cố ý mở lâu — không tính là "slow-api".
    if (elapsedMs >= slowRequestMs && !requestPath.endsWith("/events")) {
      console.warn(`[project-service] slow-api ${req.method} ${requestPath} ${elapsedMs}ms status=${res.statusCode}${clientRequestId ? ` requestId=${clientRequestId}` : ""}`);
    }
  });
  res.setHeader("x-service", "project-service");
  res.setHeader("cache-control", "no-store, no-cache, must-revalidate");
  res.setHeader("pragma", "no-cache");
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "projects" && parts[1] === "assets") {
      parts.shift();
    }

    // Danh sách request dự án HCNS đi qua cổng xác thực chung bên dưới (route
    // `integrations/hcns/project-requests` sau authorizeRequest), để áp đủ kiểm
    // tra đổi mật khẩu / xác minh tài khoản như mọi API dự án khác.

    if (req.method === "GET" && url.pathname === "/health") {
      await pool.query("SELECT 1");
      try {
        assertStorageAvailable();
      } catch (error) {
        sendJson(res, 503, { status: "unhealthy", service: "project-service", database: "ok", storage: "unavailable", error: error.message });
        return;
      }
      const integrity = await pool.query(
        `SELECT COUNT(*) FILTER (WHERE lifecycle_status='missing')::int AS missing_files,
                COUNT(*) FILTER (WHERE lifecycle_status='lost')::int AS lost_files,
                COUNT(DISTINCT pe.payment_record_id) FILTER (WHERE f.lifecycle_status='missing')::int AS affected_payments
           FROM file_attachments f
           LEFT JOIN payment_evidence pe ON pe.attachment_id=f.id`,
      );
      const missingFiles = Number(integrity.rows[0]?.missing_files || 0);
      sendJson(res, 200, {
        status: missingFiles ? "degraded" : "ok",
        service: "project-service",
        database: "ok",
        storage: "ok",
        attachmentIntegrity: {
          missingFiles,
          lostFiles: Number(integrity.rows[0]?.lost_files || 0),
          affectedPayments: Number(integrity.rows[0]?.affected_payments || 0),
        },
      });
      return;
    }

    // ===== API read-only chia sẻ bảng lương/công cho HCNS =====
    // Route nằm trước session auth vì HCNS dùng API key tích hợp riêng. Không
    // nhận key qua query string để tránh lộ secret trong access log/history.
    if (parts[0] === "projects" && parts[1] === "integrations" && parts[2] === "hr" && parts[3] === "payroll" && !parts[4]) {
      if (req.method !== "GET") {
        sendJson(res, 405, { error: "API HCNS chỉ hỗ trợ GET.", allowedMethods: ["GET"] });
        return;
      }
      const validation = validateHrPayrollRequest(req, url.searchParams);
      if (validation.error) {
        sendJson(res, validation.status || 400, { error: validation.error });
        return;
      }
      const data = await buildHrPayrollIntegrationData(validation);
      await logAudit({
        actor: { id: "hr-payroll-api", full_name: "HCNS Payroll API", role_key: "hr-integration" },
        action: "read",
        entityType: "hr_payroll_integration",
        entityId: validation.month || validation.workDate || `${validation.fromDate}:${validation.toDate}`,
        projectId: data.resolvedProjectId || null,
        details: {
          month: validation.month || "",
          fromDate: validation.fromDate,
          toDate: validation.toDate,
          projectCode: validation.projectCode || "",
          projectName: validation.projectName || "",
          employeeCode: validation.employeeCode || "",
          employeeName: validation.employeeName || "",
          status: validation.periodStatus,
          format: validation.format,
          projectCount: data.projectCount,
          salaryProjectCount: data.salaryProjectCount,
          salaryRows: data.sheets.salary.rows.length,
          attendanceRows: data.sheets.attendance.rows.length,
          profileRows: data.sheets.profiles.rows.length,
        },
        req,
      });
      if (validation.format === "xlsx") {
        const projectSuffixValue = validation.projectCode
          || data.sheets.salary.rows[0]?.projectCode
          || data.sheets.attendance.rows[0]?.projectCode
          || validation.projectId
          || "";
        const projectSuffix = projectSuffixValue
          ? `-${projectSuffixValue.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 100)}`
          : "";
        const dateSuffix = validation.month || validation.workDate || `${validation.fromDate}_${validation.toDate}`;
        await sendWorkbookXlsx(res, `du-lieu-luong-cong-hcns-${dateSuffix}${projectSuffix}.xlsx`, hrPayrollWorkbookSheets(data));
        return;
      }
      sendJson(res, 200, data);
      return;
    }

    // ===== Bảng theo dõi công công khai (không cần đăng nhập) =====
    // Nhân sự nhận link chia sẻ không có tài khoản hệ thống, nên hai route này
    // nằm TRƯỚC cổng xác thực. Pass được đối chiếu tại server; client không bao
    // giờ nhận được mã dự án.
    if (parts[0] === "projects" && parts[1] === "public" && parts[2] === "tracklist" && parts[3]) {
      const publicProjectId = parts[3];
      if (req.method === "GET") {
        const meta = await getPublicTracklistProject(publicProjectId);
        if (!meta) {
          sendJson(res, 404, { error: "Không tìm thấy dự án từ liên kết Bảng theo dõi công." });
          return;
        }
        sendJson(res, 200, meta);
        return;
      }
      if (req.method === "POST") {
        const throttle = checkPublicTracklistThrottle(req);
        if (!throttle.allowed) {
          sendJson(res, 429, { error: `Bạn đã thử sai quá nhiều lần. Vui lòng đợi ${throttle.retryAfterSeconds}s rồi thử lại.` });
          return;
        }
        const payload = await readJson(req);
        const result = await resolvePublicTracklist(publicProjectId, payload);
        if (result.error) {
          if (result.status === 403) registerPublicTracklistFailure(req);
          sendJson(res, result.status || 400, { error: result.error });
          return;
        }
        clearPublicTracklistFailures(req);
        sendJson(res, 200, result.data);
        return;
      }
    }

    if (req.method === "POST" && url.pathname === "/internal/operations/scan") {
      if (!isInternalWorkerRequest(req)) {
        sendJson(res, 403, { error: "Worker token không hợp lệ" });
        return;
      }
      // Khi tạm ngưng: vẫn chạy các scan nghiệp vụ riêng (deadline dự án, champion)
      // vì chúng phục vụ cảnh báo/khác ngoài trung tâm điều hành; phần tạo đầu việc
      // định kỳ + nhắc việc + hàng đợi "Hôm nay" trả rỗng, không phát thông báo.
      // Worker daemon KHÔNG bị dừng (dùng chung cho các scan khác).
      const operationalPaused = isOperationalCenterPaused();
      await scanDeadlines();
      await scanSurveyChampion();
      const workItems = operationalPaused ? emptyWorkScanResult() : await operationalWork.scan();
      const result = operationalPaused ? emptyOperationsToday(null) : await listOperationsToday(null, { notify: true });
      sendJson(res, 200, {
        status: "ok",
        generatedAt: result.generatedAt,
        totals: result.totals,
        notificationStats: result.notificationStats,
        workItems,
        operationalPaused,
      });
      return;
    }

    const actor = await getSessionUser(getBearerToken(req));
    if (!actor) {
      sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" });
      return;
    }
    if (actor.must_change_password === true) {
      sendJson(res, 403, { error: "Bạn phải đổi mật khẩu trước khi sử dụng dữ liệu dự án." });
      return;
    }

    if (accountStartupStep(actor)) {
      sendJson(res, 403, { code:"ACCOUNT_SETUP_REQUIRED", step:accountStartupStep(actor), error:"Hoàn tất xác minh email và thông tin cá nhân trước khi vào quản lý dự án." }); return;
    }

    // Công tắc tính năng điều hành cho UI — contract ĐÃ CHỐT với frontend:
    // GET /api/projects/runtime-features -> 4 boolean. Đặt sau xác thực + kiểm tra
    // đổi mật khẩu/thiết lập tài khoản, TRƯỚC các route projectId chung để
    // "runtime-features" không bị hiểu nhầm là mã dự án.
    if (req.method === "GET" && parts[0] === "projects" && parts[1] === "runtime-features" && parts.length === 2) {
      sendJson(res, 200, getRuntimeFeatures());
      return;
    }

    // Memo quyền dự án chỉ cho request đọc: request ghi có thể đổi thành viên
    // (staff/leader/PM) nên phải kiểm lại quyền sau thao tác.
    if (req.method === "GET") enableProjectAccessMemo(actor);

    // Realtime change stream: mọi người dùng đã đăng nhập được nhận thông báo
    // "có thay đổi" (chỉ id/loại thực thể, không kèm nội dung). Đặt trước
    // authorizeRequest vì stream không gắn với một tài nguyên cụ thể nào.
    if (req.method === "GET" && parts[0] === "projects" && parts[1] === "events" && !parts[2]) {
      handleEventStream(req, res, actor);
      return;
    }

    const authorizationError = await authorizeRequest(actor, req.method, parts);
    if (authorizationError) {
      sendJson(res, 403, { error: authorizationError });
      return;
    }

    // Gate "Thiết lập dự án bắt buộc": TẮT TẠM theo quyết định 2026-10-24
    // (contexte/quyet-dinh.md) vì chặn chấm công/chi phí ở dự án đang chạy.
    // Bật lại bằng PROJECT_SETUP_GATE=on khi luồng thiết lập được thiết kế lại.
    const setupProjectId = projectSetupGateEnabled ? projectIdFromRoute(parts) : "";
    const isProjectStatusChange = parts[0] === "projects" && parts.length === 3
      && parts[2] === "status" && req.method === "PATCH";
    if (setupProjectId && parts[2] !== "startup" && !isProjectStatusChange) {
      const startup = await getProjectStartup(pool, setupProjectId);
      if (!startup.ready) {
        const access = await getProjectAccess(setupProjectId, actor);
        const canSetup = canViewProjectSalary(actor, access);
        if (!(req.method === "GET" && parts.length === 2) && (!canSetup || !setupResourceAllowed(startup, req.method, parts))) {
          sendJson(res, 403, {code:"PROJECT_SETUP_REQUIRED", step:startup.next.key, error:`Cần hoàn tất bước: ${startup.next.title} trước khi quản lý dự án.`}); return;
        }
      }
    }

    if (parts[0] === "projects" && parts[1] === "integrations" && parts[2] === "hcns" && parts[3] === "project-requests" && !parts[4] && req.method === "GET") {
      const data = await fetchHcnsProjectRequests(url.searchParams);
      await logAudit({
        actor,
        action: "read",
        entityType: "hcns_project_request_integration",
        entityId: data.query.requestId || data.query.projectCode || data.query.keyword || "list",
        details: { query: data.query, rows: data.rows.length },
        req,
      });
      sendJson(res, 200, data);
      return;
    }

    if (parts[0] === "projects" && parts[1] === "system" && parts[2] === "backup") {
      // Guard lặp tại handler: authorizeRequest đã chặn, nhưng đây là thao tác
      // vận hành (chạy backup/verify/restore) nên không dựa vào một lớp duy nhất.
      if (req.method !== "GET" && !isSystemAdmin(actor)
        && !(actor?.role_key === "department-leadership" && parts[3] !== "restore")) {
        sendJson(res, 403, { error: "Chỉ Admin hệ thống được khôi phục; Ban lãnh đạo phòng chỉ được chạy hoặc kiểm tra backup." });
        return;
      }
      if (!parts[3] && req.method === "GET") {
        sendJson(res, 200, getBackupSystemStatus());
        return;
      }
      if (!parts[3] && req.method === "POST") {
        const payload = await readJson(req);
        const reason = requireReason(payload, "chạy backup thủ công");
        const run = startBackupFromUi(actor);
        await logAudit({
          actor,
          action: "run",
          entityType: "system_backup",
          entityId: "daily",
          details: { reason, startedAt: run.startedAt, schedule: backupSchedule },
          req,
        });
        sendJson(res, 202, { status: "accepted", run });
        return;
      }
      if (parts[3] === "verify" && req.method === "POST") {
        const payload = await readJson(req);
        const target = String(payload.snapshot || "latest");
        const result = await verifyBackupFromUi(target);
        await logAudit({
          actor,
          action: "verify",
          entityType: "system_backup",
          entityId: target,
          details: { status: result.status },
          req,
        });
        sendJson(res, 200, result);
        return;
      }
      if (parts[3] === "restore" && req.method === "POST") {
        const payload = await readJson(req);
        const request = validateRestoreRequest(payload);
        await logAudit({
          actor,
          action: "request_restore",
          entityType: "system_backup",
          entityId: request.snapshot,
          details: { reason: request.reason },
          req,
        });
        const run = startRestoreFromUi({ actor, ...request, req });
        sendJson(res, 202, { status: "accepted", restore: run });
        return;
      }
    }

    if ((parts[0] === "audit-logs" || (parts[0] === "projects" && parts[1] === "audit-logs")) && req.method === "GET") {
      // Mặc định vẫn trả MẢNG như hợp đồng cũ (mọi key cũ giữ nguyên, thêm
      // entityName) và đính kèm metadata phân trang qua header. Client mới có
      // thể xin `?envelope=1` để nhận { items, total, limit, offset, hasMore }.
      const envelope = ["1", "true", "yes"].includes(String(url.searchParams.get("envelope") || "").trim().toLowerCase());
      const page = await listAuditLogs({
        projectId: url.searchParams.get("projectId") || "",
        fromDate: url.searchParams.get("fromDate") || "",
        toDate: url.searchParams.get("toDate") || "",
        actorId: url.searchParams.get("actorId") || "",
        action: url.searchParams.get("action") || "",
        entityType: url.searchParams.get("entityType") || "",
        limit: url.searchParams.get("limit"),
        offset: url.searchParams.get("offset"),
        withActorOptions: envelope,
      });
      res.setHeader("x-total-count", String(page.total));
      res.setHeader("x-limit", String(page.limit));
      res.setHeader("x-offset", String(page.offset));
      res.setHeader("x-has-more", page.hasMore ? "true" : "false");
      sendJson(res, 200, envelope
        ? {
          items: page.items,
          total: page.total,
          limit: page.limit,
          offset: page.offset,
          hasMore: page.hasMore,
          filters: page.filters,
          actorOptions: page.actorOptions,
        }
        : page.items);
      return;
    }

    if (parts[0] === "projects" && parts[1] === "files") {
      if (!parts[2] && req.method === "POST") {
        const payload = await readJson(req);
        if (!await canUploadAttachment(payload, actor)) {
          sendJson(res, 403, { error: "Bạn không có quyền upload file cho phạm vi này" });
          return;
        }
        const file = await saveAttachment(payload, actor);
        if (payload.workItemId) {
          await operationalWork.attachFile(payload.workItemId, file.id, payload.purpose || "source", actor);
        }
        await logAudit({ actor, action: "upload", entityType: "file_attachment", entityId: file.id, projectId: file.projectId, details: { name: file.name, kind: file.kind, size: file.size }, req });
        sendJson(res, 201, file);
        return;
      }
      if (parts[2] && parts[3] === "download" && req.method === "GET") {
        const file = await getAttachment(parts[2]);
        if (!file) {
          sendJson(res, 404, { error: "Không tìm thấy file đính kèm" });
          return;
        }
        if (!await canAccessAttachment(file, actor)) {
          sendJson(res, 403, { error: "Bạn không có quyền xem file này" });
          return;
        }
        await sendAttachment(res, file, { inline: url.searchParams.get("inline") === "1" });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] === "plan-builder") {
      if (parts[2] === "defaults" && req.method === "GET") {
        sendJson(res, 200, await planBuilderDefaults(actor));
        return;
      }
      if (parts[2] === "preview" && req.method === "POST") {
        const payload = await readJson(req);
        sendJson(res, 200, planBuilder.buildDigitizationPlan(await preparePlanBuilderInput(payload)));
        return;
      }
      // Bảng định mức + danh sách dự án loại khỏi thư viện năng suất (Phó bộ phận sửa).
      if (parts[2] === "settings" && req.method === "GET") {
        sendJson(res, 200, await planBuilderDefaults(actor));
        return;
      }
      if (parts[2] === "settings" && req.method === "PUT") {
        const payload = await readJson(req);
        const before = await getPlanBuilderSettings();
        const after = await savePlanBuilderSettings(payload, actor);
        await logAudit({ actor, action: "update", entityType: "plan_builder_settings", details: { before, after }, req });
        sendJson(res, 200, await planBuilderDefaults(actor));
        return;
      }
      // Xuất Excel theo mẫu BM-TKDA-01-05 (kèm Gantt, nhân sự/thiết bị). Không ghi gì.
      if (parts[2] === "export" && req.method === "POST") {
        const payload = await readJson(req);
        const result = planBuilder.buildDigitizationPlan(await preparePlanBuilderInput(payload.input || {}));
        const project = payload.projectId && isUuid(payload.projectId) && (await getProjectAccess(payload.projectId, actor)).view ? await getProjectRow(payload.projectId) : null;
        const buffer = await buildPlanWorkbook(result, {
          projectName: project?.name || String(payload.title || "").slice(0, 200),
          projectCode: project?.project_code || "",
          preparedBy: actor.full_name || actor.username || "",
          today: todayInVietnam(),
        });
        const name = `ke-hoach-${(project?.project_code || "chao-gia").replace(/[^A-Za-z0-9_-]+/g, "-")}-${todayInVietnam()}.xlsx`;
        res.writeHead(200, {
          "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "content-disposition": attachmentDisposition(name),
          "content-length": buffer.length,
        });
        res.end(buffer);
        return;
      }
    }
    if (parts[0] === "projects" && parts[1] === "work-items") {
      // Kill-switch: chặn TOÀN BỘ API đầu việc điều hành (list/detail/tạo/sửa/
      // chuyển trạng thái/bình luận/tệp/báo cáo) TRƯỚC khi đọc body hoặc ghi dữ
      // liệu, để không phát sinh side effect trong thời gian tạm ngưng.
      if (isOperationalCenterPaused()) { sendOperationalPaused(res, OPERATIONAL_PAUSED_WORK_ERROR); return; }
      const workItemId = parts[2] || "";
      const action = parts[3] || "";
      if (!workItemId && req.method === "GET") {
        sendJson(res, 200, await operationalWork.listWorkItems(actor, {
          view: url.searchParams.get("view") || "mine",
          projectId: url.searchParams.get("projectId") || "",
          projectStatus: url.searchParams.get("projectStatus") || "",
          status: url.searchParams.get("status") || "",
          priority: url.searchParams.get("priority") || "",
          search: url.searchParams.get("q") || "",
          dueFrom: url.searchParams.get("dueFrom") || "",
          dueTo: url.searchParams.get("dueTo") || "",
        }));
        return;
      }
      if (!workItemId && req.method === "POST") {
        const result = await operationalWork.createWorkItem(await readJson(req), actor);
        for (const item of result.items) {
          await logAudit({ actor, action: "create", entityType: "operational_work_item", entityId: item.id, projectId: item.projectId, details: { code: item.code, title: item.title, assignees: item.assignees, dueAt: item.dueAt, assignmentGroupId: result.assignmentGroupId }, req });
        }
        sendJson(res, 201, result);
        return;
      }
      if (workItemId && !action && req.method === "GET") {
        sendJson(res, 200, await operationalWork.getWorkItem(workItemId, actor));
        return;
      }
      if (workItemId && !action && req.method === "PUT") {
        const item = await operationalWork.updateWorkItem(workItemId, actor, await readJson(req));
        await logAudit({ actor, action: "update", entityType: "operational_work_item", entityId: item.id, projectId: item.projectId, details: { code: item.code, status: item.status, dueAt: item.dueAt }, req });
        sendJson(res, 200, item);
        return;
      }
      if (workItemId && action === "events" && req.method === "GET") {
        const item = await operationalWork.getWorkItem(workItemId, actor);
        sendJson(res, 200, item.events || []);
        return;
      }
      if (workItemId && action === "report-draft" && req.method === "GET") {
        sendJson(res, 200, await operationalWork.getReportDraft(workItemId, actor));
        return;
      }
      if (workItemId && action === "report-form" && req.method === "GET") {
        sendJson(res, 200, await operationalWork.getReportForm(workItemId, actor));
        return;
      }
      if (workItemId && action === "attachments" && req.method === "POST") {
        const payload = await readJson(req);
        const attachments = await operationalWork.attachFile(workItemId, payload.attachmentId, payload.purpose || "source", actor);
        await logAudit({ actor, action: "attach", entityType: "operational_work_item", entityId: workItemId, details: { attachmentId: payload.attachmentId, purpose: payload.purpose || "source" }, req });
        sendJson(res, 201, attachments);
        return;
      }
      if (workItemId && action === "comments" && req.method === "POST") {
        const payload = await readJson(req);
        const events = await operationalWork.addComment(workItemId, actor, payload);
        await logAudit({ actor, action: "comment", entityType: "operational_work_item", entityId: workItemId, details: { note: String(payload.note || "").trim() }, req });
        sendJson(res, 201, events);
        return;
      }
      if (workItemId && ["acknowledge", "start", "block", "submit", "cancel"].includes(action) && req.method === "POST") {
        const payload = await readJson(req);
        const item = await operationalWork.transition(workItemId, actor, action, payload);
        await logAudit({ actor, action, entityType: "operational_work_item", entityId: workItemId, projectId: item.projectId, details: { code: item.code, status: item.status, reason: payload.reason || payload.blockerReason || "" }, req });
        sendJson(res, 200, item);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] === "work-item-templates") {
      // Mẫu đầu việc là nguồn sinh việc định kỳ: chỉ chặn ghi khi tạm ngưng,
      // vẫn cho đọc để không vỡ màn hình cấu hình đang mở.
      if (req.method !== "GET" && isOperationalCenterPaused()) { sendOperationalPaused(res, OPERATIONAL_PAUSED_WORK_ERROR); return; }
      const templateId = parts[2] || "";
      if (!templateId && req.method === "GET") {
        sendJson(res, 200, await operationalWork.listTemplates(actor, { projectId: url.searchParams.get("projectId") || "" }));
        return;
      }
      if (!templateId && req.method === "POST") {
        const template = await operationalWork.upsertTemplate(await readJson(req), actor);
        await logAudit({ actor, action: "create", entityType: "operational_work_template", entityId: template.id, projectId: template.projectId, details: { code: template.code, workType: template.workType }, req });
        sendJson(res, 201, template);
        return;
      }
      if (templateId && req.method === "PUT") {
        const template = await operationalWork.upsertTemplate(await readJson(req), actor, templateId);
        await logAudit({ actor, action: "update", entityType: "operational_work_template", entityId: template.id, projectId: template.projectId, details: { code: template.code, workType: template.workType }, req });
        sendJson(res, 200, template);
        return;
      }
      if (templateId && req.method === "DELETE") {
        await operationalWork.deleteTemplate(templateId, actor);
        await logAudit({ actor, action: "delete", entityType: "operational_work_template", entityId: templateId, req });
        sendJson(res, 200, { id: templateId });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] === "report-field-templates") {
      // Biểu mẫu là cấu hình dùng chung, không tự sinh/giao việc: giữ quyền cũ.
      const templateId = parts[2] || "";
      if (!templateId && req.method === "GET") {
        sendJson(res, 200, await operationalWork.listReportFieldTemplates(actor, { projectId: url.searchParams.get("projectId") || "" }));
        return;
      }
      if (!templateId && req.method === "POST") {
        const template = await operationalWork.upsertReportFieldTemplate(await readJson(req), actor);
        await logAudit({ actor, action: "create", entityType: "operational_report_field_template", entityId: template.id, projectId: template.project_id, details: { name: template.name, workType: template.work_type }, req });
        sendJson(res, 201, template);
        return;
      }
      if (templateId && req.method === "PUT") {
        const template = await operationalWork.upsertReportFieldTemplate({ ...(await readJson(req)), id: templateId }, actor);
        await logAudit({ actor, action: "update", entityType: "operational_report_field_template", entityId: template.id, projectId: template.project_id, details: { name: template.name, workType: template.work_type }, req });
        sendJson(res, 200, template);
        return;
      }
      if (templateId && req.method === "DELETE") {
        await operationalWork.deleteReportFieldTemplate(templateId, actor);
        await logAudit({ actor, action: "delete", entityType: "operational_report_field_template", entityId: templateId, req });
        sendJson(res, 200, { id: templateId });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] === "operations" && parts[2] === "today" && req.method === "GET") {
      // Tạm ngưng: trả shape rỗng tương thích UI, không tính sức khoẻ dự án, không
      // đưa tồn đọng cũ vào hàng đợi và không sinh thông báo (không side effect).
      if (isOperationalCenterPaused()) {
        sendJson(res, 200, emptyOperationsToday(actor));
        return;
      }
      sendJson(res, 200, await listOperationsToday(actor, {
        category: url.searchParams.get("category") || "",
        queue: url.searchParams.get("queue") || "",
      }));
      return;
    }

    if (parts[0] === "projects" && parts[1] === "handbook") {
      // Bảng xếp hạng danh hiệu "Ông trùm khảo sát" của một tháng (mặc định tháng hiện tại).
      if (parts[2] === "survey-champion" && !parts[3] && req.method === "GET") {
        const monthKey = url.searchParams.get("month") || surveyMonthKeyOf(todayInVietnam());
        const board = await computeSurveyChampion(monthKey);
        sendJson(res, 200, { ...board, levelTiers: SURVEY_LEVELS, levels: await computeSurveyLevels() });
        return;
      }
      if (!parts[2] && req.method === "GET") {
        sendJson(res, 200, await listHandbookDocuments({
          scope: url.searchParams.get("scope") || "",
          projectId: url.searchParams.get("projectId") || "",
          category: url.searchParams.get("category") || "",
          milestoneCode: url.searchParams.get("milestoneCode") || "",
          status: url.searchParams.get("status") || "",
          effectiveOnly: url.searchParams.get("effectiveOnly") === "true",
        }, actor));
        return;
      }
      if (!parts[2] && req.method === "POST") {
        const payload = await readJson(req);
        const error = validateHandbookDocument(payload);
        if (error) { sendJson(res, 400, { error }); return; }
        const denied = await handbookWritePermissionError(actor, payload);
        if (denied) { sendJson(res, 403, { error: denied }); return; }
        const item = await upsertHandbookDocument(payload, actor);
        await logAudit({
          actor,
          action: "upsert",
          entityType: "handbook_document",
          entityId: item.id,
          details: { after: handbookAuditSummary(item) },
          req,
        });
        sendJson(res, 201, item);
        return;
      }
      if (parts[2] && req.method === "PUT") {
        const before = await getHandbookDocument(parts[2]);
        if (!before) { sendJson(res, 404, { error: "Không tìm thấy tài liệu" }); return; }
        const payload = { ...(await readJson(req)), id: parts[2] };
        const error = validateHandbookDocument(payload);
        if (error) { sendJson(res, 400, { error }); return; }
        // Kiểm tra cả tài liệu gốc lẫn đích đến để không ai "đẩy" tài liệu sang
        // phân vùng mình không có quyền ghi.
        const denied = (await handbookWritePermissionError(actor, before))
          || (await handbookWritePermissionError(actor, payload));
        if (denied) { sendJson(res, 403, { error: denied }); return; }
        const item = await upsertHandbookDocument(payload, actor);
        await logAudit({
          actor,
          action: "update",
          entityType: "handbook_document",
          entityId: parts[2],
          details: { before: handbookAuditSummary(before || {}), after: handbookAuditSummary(item) },
          req,
        });
        sendJson(res, 200, item);
        return;
      }
      if (parts[2] && req.method === "DELETE") {
        const payload = await readJson(req);
        const reason = requireReason(payload, "xóa tài liệu Sổ tay");
        const before = await getHandbookDocument(parts[2]);
        if (!before) { sendJson(res, 404, { error: "Không tìm thấy tài liệu sổ tay" }); return; }
        const denied = await handbookWritePermissionError(actor, before);
        if (denied) { sendJson(res, 403, { error: denied }); return; }
        const deleted = await deleteHandbookDocument(parts[2]);
        if (deleted) {
          await logAudit({
            actor,
            action: "delete",
            entityType: "handbook_document",
            entityId: parts[2],
            details: { reason, before: handbookAuditSummary(deleted) },
            req,
          });
          res.writeHead(204);
          res.end();
          return;
        }
        sendJson(res, 404, { error: "Không tìm thấy tài liệu sổ tay" });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] === "review-snapshots" && !parts[2] && req.method === "GET") {
      const visibleProjects = await listProjects(actor, { skipSummary: true });
      const requestedIds = String(
        url.searchParams.get("projectIds") || url.searchParams.get("ids") || "",
      ).split(",").map((value) => value.trim()).filter(Boolean);
      if (requestedIds.some((id) => !isUuid(id))) {
        sendJson(res, 400, { error: "projectIds phải là danh sách UUID phân cách bằng dấu phẩy." });
        return;
      }
      const visibleActiveProjects = visibleProjects.filter((project) => (
        !["completed", "closed", "cancelled"].includes(String(project.status || "").toLowerCase())
      ));
      const visibleIds = new Set(visibleActiveProjects.map((project) => project.id).filter(Boolean));
      const projectIds = requestedIds.length
        ? [...new Set(requestedIds)].filter((id) => visibleIds.has(id))
        : [...visibleIds];
      if (projectIds.length > 100) {
        sendJson(res, 400, { error: "Mỗi lần chỉ được chụp tối đa 100 dự án." });
        return;
      }
      const requestedFinancial = url.searchParams.get("financial") === "aggregate" ? "aggregate" : "hidden";
      // Batch dùng cho brief tự động. Chỉ tài khoản Admin/BLĐ mới được yêu cầu
      // số tiền tổng hợp xuyên nhiều dự án; các vai trò khác luôn nhận bản ẩn.
      const financial = requestedFinancial === "aggregate" && isCostAdmin(actor) ? "aggregate" : "hidden";
      const snapshots = await getProjectReviewSnapshots(
        projectIds,
        {
          view: url.searchParams.get("view") || "brief",
          financial,
          asOf: url.searchParams.get("asOf") || "",
        },
      );
      sendJson(res, 200, {
        ...snapshots,
        requestedCount: requestedIds.length || visibleIds.size,
        inaccessibleCount: requestedIds.length
          ? requestedIds.filter((id) => !visibleIds.has(id)).length
          : 0,
      });
      return;
    }

    if (parts[0] === "projects" && parts[1] === "portfolio-intelligence" && !parts[2] && req.method === "GET") {
      const visibleProjects = await listProjects(actor, { skipSummary: true });
      const projectIds = visibleProjects
        .filter((project) => !["completed", "closed", "cancelled"].includes(String(project.status || "").toLowerCase()))
        .map((project) => project.id)
        .filter(Boolean)
        .slice(0, 100);
      const batch = await getProjectReviewSnapshots(projectIds, {
        view: "overall",
        financial: "hidden",
        asOf: url.searchParams.get("asOf") || "",
      });
      sendJson(res, 200, {
        ...buildPortfolioCapacity(batch.items || []),
        errors: batch.errors || [],
      });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "review-snapshot" && req.method === "GET") {
      const requestedFinancial = url.searchParams.get("financial") === "aggregate" ? "aggregate" : "hidden";
      const access = await getProjectAccess(parts[1], actor);
      const financial = requestedFinancial === "aggregate" && canViewProjectSalary(actor, access)
        ? "aggregate"
        : "hidden";
      const snapshot = await getProjectReviewSnapshot(parts[1], {
        view: url.searchParams.get("view") || "overall",
        financial,
        asOf: url.searchParams.get("asOf") || "",
      });
      sendJson(res, snapshot ? 200 : 404, snapshot || { error: "Không tìm thấy dự án" });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "intelligence") {
      const access = await getProjectAccess(parts[1], actor);
      const financial = canViewProjectSalary(actor, access) ? "aggregate" : "hidden";
      const snapshot = await getProjectReviewSnapshot(parts[1], {
        view: "overall",
        financial,
        asOf: url.searchParams.get("asOf") || "",
      });
      if (!snapshot) {
        sendJson(res, 404, { error: "Không tìm thấy dự án" });
        return;
      }
      if (!parts[3] && req.method === "GET") {
        sendJson(res, 200, buildProductIntelligence(snapshot));
        return;
      }
      if (parts[3] === "scenarios" && req.method === "POST") {
        const payload = await readJson(req);
        const scenarios = Array.isArray(payload.scenarios) ? payload.scenarios : [];
        sendJson(res, 200, {
          generatedAt: snapshot.asOf,
          dataRevision: snapshot.dataRevision,
          baselineForecastDate: snapshot.forecast?.forecastDate || null,
          items: buildForecastScenarios(snapshot, scenarios),
        });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "health" && req.method === "GET") {
      const health = await getProjectHealth(parts[1]);
      sendJson(res, health ? 200 : 404, health || { error: "Không tìm thấy dự án" });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "handbook-suggestions" && req.method === "GET") {
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 6), 1), 20);
      sendJson(res, 200, await listProjectHandbookSuggestions(parts[1], { limit }));
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "charter") {
      if (req.method === "GET") {
        sendJson(res, 200, await getProjectCharter(parts[1]));
        return;
      }
      if (req.method === "PUT") {
        const before = await getProjectCharter(parts[1]);
        const charter = await upsertProjectCharter(parts[1], await readJson(req), actor);
        await logAudit({ actor, action: "update", entityType: "project_charter", projectId: parts[1], details: { before, after: charter }, req });
        sendJson(res, 200, charter);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "pipeline") {
      if (req.method === "GET") {
        sendJson(res, 200, await listProjectPipeline(parts[1]));
        return;
      }
      if (req.method === "PUT") {
        const payload = await readJson(req);
        const reason = requireReason(payload, "cập nhật pipeline dự án");
        const before = await listProjectPipeline(parts[1]);
        const pipeline = await updateProjectPipeline(parts[1], payload);
        await logAudit({ actor, action: "update", entityType: "project_pipeline", projectId: parts[1], details: { reason, before, after: pipeline }, req });
        sendJson(res, 200, pipeline);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "construction-plans") {
      if (!parts[3] && req.method === "GET") { sendJson(res, 200, await listConstructionPlans(parts[1])); return; }
      if (parts[3] && parts[4] === "items" && parts[5] && parts[6] === "tasks" && !parts[7] && req.method === "POST") {
        const payload=await readJson(req);
        await ensureProjectOperationalDefaults(parts[1]);
        const row=await createTaskFromPlan({pool,projectId:parts[1],versionId:parts[3],itemId:parts[5],payload,headcount:requiredHeadcount,
          validate:(task,project)=>validateTask(task) || (isExternalTask(task)?"":validateTaskAssignment(project,task))});
        await recomputeMilestoneWeightsFromTasks(parts[1]);
        appendEvent("project.task.created",parts[1]);
        const task=toApiTask(row);
        await logAudit({actor,action:"create",entityType:"project_task",entityId:task.id,projectId:parts[1],details:{source:"plan-row",planVersionId:parts[3],planItemId:parts[5],task},req});
        sendJson(res,201,task);return;
      }

      if (parts[3] === "template" && req.method === "GET") {
        const buffer = Buffer.from(await buildConstructionTemplateBuffer());
        res.writeHead(200, {
          "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "content-disposition": attachmentDisposition("mau-ke-hoach-tien-do.xlsx"),
          "content-length": buffer.length,
        });
        res.end(buffer);
        return;
      }
      if (!parts[3] && req.method === "POST") {
        const plan = await saveConstructionPlan(parts[1], "", await readJson(req), actor, true);
        await logAudit({ actor, action: "create", entityType: "construction_plan", entityId: plan.id, projectId: parts[1], details: { version: plan.version, rows: plan.items.length }, req });
        sendJson(res, 201, plan); return;
      }
      if (parts[3] === "import-preview" && req.method === "POST") {
        const payload = await readJson(req); const parsedRows = parseConstructionImport(payload);
        const fitted = payload.fitParentDates === false ? { items: parsedRows, adjustments: [] } : fitConstructionParentDates(parsedRows);
        const checked = validateConstructionItems(fitted.items);
        sendJson(res, 200, { rows: checked.items, errors: checked.errors, adjustments: fitted.adjustments, valid: checked.errors.length === 0 }); return;
      }
      // Trình lập kế hoạch: preview chỉ tính; apply ghi bản nháp. Xem docs/brd-lap-ke-hoach-du-an-2026-10-23.md
      if (parts[3] === "builder-productivity" && req.method === "GET") {
        sendJson(res, 200, { stages: await listActualStageProductivity() }); return;
      }
      if (parts[3] === "builder-preview" && req.method === "POST") {
        const payload = await readJson(req);
        // Lỗi đầu vào mang statusCode 400 + details theo từng trường; lỗi khác là lỗi thật (500).
        sendJson(res, 200, planBuilder.buildDigitizationPlan(await preparePlanBuilderInput(payload)));
        return;
      }
      if (parts[3] === "builder-apply" && req.method === "POST") {
        const payload = await readJson(req);
        const applied = await applyPlanBuilder(parts[1], payload, actor);
        await logAudit({
          actor, action: "builder_apply", entityType: "construction_plan", entityId: applied.planVersion?.id || null, projectId: parts[1],
          details: {
            reason: String(payload.reason || ""),
            planVersion: applied.planVersion?.version || null,
            replacedDraft: applied.replacedDraft?.version || null,
            wbsCreated: applied.wbs.created,
            wbsSkipped: applied.wbs.skipped,
            estimateVersionId: applied.estimateVersionId,
            summary: applied.result.summary,
            adjustments: applied.result.adjustments,
            warnings: applied.result.warnings.map((warning) => warning.code),
            input: payload.input,
          },
          req,
        });
        sendJson(res, 201, applied);
        return;
      }
      if (parts[3] && !parts[4] && req.method === "PATCH") {
        const before = (await listConstructionPlans(parts[1])).find((item) => item.id === parts[3]); const plan = await saveConstructionPlan(parts[1], parts[3], await readJson(req), actor, false);
        await logAudit({ actor, action: "update", entityType: "construction_plan", entityId: plan.id, projectId: parts[1], details: { version: plan.version, before: before?.items || [], after: plan.items }, req });
        sendJson(res, 200, plan); return;
      }
      if (parts[3] && ["submit","approve","reject"].includes(parts[4]) && req.method === "POST") {
        const payload = await readJson(req); const plan = await transitionConstructionPlan(parts[1], parts[3], parts[4], payload, actor);
        await logAudit({ actor, action: parts[4], entityType: "construction_plan", entityId: parts[3], projectId: parts[1], details: { version: plan?.version, reason: payload.reason || "" }, req });
        sendJson(res, plan ? 200 : 404, plan || { error: "Không tìm thấy kế hoạch" }); return;
      }
      if (parts[3] && parts[4] === "create-revision" && req.method === "POST") {
        const payload = await readJson(req); const plan = await createConstructionRevision(parts[1], parts[3], payload, actor);
        await logAudit({ actor, action: "create_revision", entityType: "construction_plan", entityId: plan.id, projectId: parts[1], details: { version: plan.version, reason: payload.reason }, req });
        sendJson(res, 201, plan); return;
      }
      if (parts[3] && !parts[4] && req.method === "DELETE") {
        const payload = await readJson(req).catch(() => ({}));
        const deleted = await deleteConstructionPlan(parts[1], parts[3], payload, actor);
        sendJson(res, deleted ? 200 : 404, deleted || { error: "Không tìm thấy kế hoạch" });
        return;
      }
      if (parts[3] && parts[4] === "pdf" && req.method === "GET") {
        const plan = (await listConstructionPlans(parts[1])).find((item) => item.id === parts[3]); const project = await getProjectRow(parts[1]);
        if (!plan || !project) { sendJson(res, 404, { error: "Không tìm thấy kế hoạch" }); return; }
        const buffer = await buildConstructionPlanPdf(project, plan, { scale: url.searchParams.get("scale") || "auto" });
        res.writeHead(200, { "content-type": "application/pdf", "content-disposition": `attachment; filename="ke-hoach-v${plan.version}.pdf"`, "content-length": buffer.length }); res.end(buffer); return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "daily-progress") {
      const date = url.searchParams.get("date") || todayInVietnam();
      if (req.method === "GET") { sendJson(res, 200, { date, rows: await getDailyProgress(parts[1], date) }); return; }
      if (parts[3] === "load" && req.method === "POST") { const payload = await readJson(req); const selectedDate = dateText(payload.date) || todayInVietnam(); sendJson(res, 200, { date: selectedDate, rows: await getDailyProgress(parts[1], selectedDate) }); return; }
      if (!parts[3] && req.method === "PUT") { const payload = await readJson(req); const before = await getDailyProgress(parts[1], dateText(payload.date)); const rows = await saveDailyProgress(parts[1], payload, actor); const requested = new Map((payload.rows || []).map((item) => [item.taskId, item])); await logAudit({ actor, action: "update", entityType: "daily_progress", projectId: parts[1], details: { date: payload.date, changes: before.filter((item) => requested.has(item.taskId)).map((item) => ({ taskId: item.taskId, task: item.name, before: item.savedQuantity, suggested: item.suggestedQuantity, after: Number(requested.get(item.taskId).actualQuantity || 0), reason: String(requested.get(item.taskId).reason || "") })) }, req }); sendJson(res, 200, { date: payload.date, rows }); return; }
    }
    if (parts[0] === "projects" && parts[1] && parts[2] === "attendance" && parts[3] === "sync-progress" && req.method === "POST") {
      const progressBefore = await getProjectProgressValue(parts[1]);
      const links = await backfillAttendanceTaskLinks(parts[1]);
      const sync = await syncAttendanceToProgress(parts[1], actor);
      const producedTaskIds = (await pool.query(
        "SELECT DISTINCT task_id FROM task_production_entries WHERE project_id=$1 AND status='confirmed'",
        [parts[1]],
      )).rows.map((row) => row.task_id);
      for (const taskId of producedTaskIds) await refreshTaskStatusFromProduction(parts[1], taskId);
      const progressAfter = await getProjectProgressValue(parts[1]);
      await logAudit({
        actor,
        action: "sync_progress",
        entityType: "attendance_entries",
        projectId: parts[1],
        details: {
          linkedRows: links.linkedRows,
          links: links.linked,
          unmatched: links.unmatched,
          syncedProductionRows: sync.synced,
          dates: sync.dates,
          progressBefore,
          progressAfter,
          impact: progressAuditImpact(progressBefore, progressAfter),
        },
        req,
      });
      sendJson(res, 200, { links, sync, progressBefore, progressAfter });
      return;
    }
    if (parts[0] === "projects" && parts[1] && parts[2] === "progress-detail" && req.method === "GET") { sendJson(res, 200, await getProgressDetail(parts[1])); return; }
    if (parts[0] === "projects" && parts[1] && parts[2] === "progress-recommendations" && req.method === "GET") { sendJson(res, 200, await getProgressRecommendations(parts[1])); return; }

    if (parts[0] === "projects" && parts[1] && parts[2] === "timeline" && req.method === "GET") {
      const timeline = await getProjectTimeline(parts[1], url.searchParams.get("scale") || "week");
      sendJson(res, timeline ? 200 : 404, timeline || { error: "Không tìm thấy dự án" });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "milestone-templates" && req.method === "GET") {
      sendJson(res, 200, {
        templates: [
          {
            code: "DIGITIZATION_10M_ACCEPTANCE",
            name: "Dự án số hóa 10 tháng - nghiệm thu 30/60/90/100",
            items: [
              { code: "KHOI_DONG", name: "Khởi động", milestoneType: "checkpoint", checkpointType: "internal", targetProgress: 0, weight: 0 },
              { code: "NT_DOT_1", name: "Nghiệm thu đợt 1", milestoneType: "checkpoint", checkpointType: "contractual_acceptance", targetProgress: 30, weight: 0 },
              { code: "NT_DOT_2", name: "Nghiệm thu đợt 2", milestoneType: "checkpoint", checkpointType: "contractual_acceptance", targetProgress: 60, weight: 0 },
              { code: "NT_DOT_3", name: "Nghiệm thu đợt 3", milestoneType: "checkpoint", checkpointType: "contractual_acceptance", targetProgress: 90, weight: 0 },
              { code: "NT_CUOI", name: "Nghiệm thu cuối", milestoneType: "checkpoint", checkpointType: "contractual_acceptance", targetProgress: 100, weight: 0 },
              { code: "DONG_DU_AN", name: "Đóng dự án", milestoneType: "checkpoint", checkpointType: "closure", targetProgress: 100, weight: 0 },
            ],
          },
        ],
      });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "milestones" && parts[3] === "apply-template" && req.method === "POST") {
      const payload = await readJson(req);
      const project = await getProjectRow(parts[1]);
      const startDateValue = dateText(project?.start_date) || todayInVietnam();
      const items = [
        { code: "KHOI_DONG", name: "Khởi động", milestoneType: "checkpoint", checkpointType: "internal", plannedDate: startDateValue, targetProgress: 0, weight: 0, sortOrder: 5 },
        { code: "NT_DOT_1", name: "Nghiệm thu đợt 1", milestoneType: "checkpoint", checkpointType: "contractual_acceptance", plannedDate: payload.dot1Date || addDaysText(startDateValue, 90), targetProgress: 30, weight: 0, sortOrder: 35 },
        { code: "NT_DOT_2", name: "Nghiệm thu đợt 2", milestoneType: "checkpoint", checkpointType: "contractual_acceptance", plannedDate: payload.dot2Date || addDaysText(startDateValue, 180), targetProgress: 60, weight: 0, sortOrder: 65 },
        { code: "NT_DOT_3", name: "Nghiệm thu đợt 3", milestoneType: "checkpoint", checkpointType: "contractual_acceptance", plannedDate: payload.dot3Date || addDaysText(startDateValue, 270), targetProgress: 90, weight: 0, sortOrder: 85 },
        { code: "NT_CUOI", name: "Nghiệm thu cuối", milestoneType: "checkpoint", checkpointType: "contractual_acceptance", plannedDate: dateText(project?.end_date) || addDaysText(startDateValue, 300), targetProgress: 100, weight: 0, sortOrder: 95 },
      ];
      const milestones = await updateProjectMilestones(parts[1], { items, reason: payload.reason || "Áp dụng template nghiệm thu" }, actor);
      await logAudit({ actor, action: "upsert", entityType: "project_milestones", projectId: parts[1], details: { template: payload.templateCode || "DIGITIZATION_10M_ACCEPTANCE", count: items.length }, req });
      sendJson(res, 200, milestones);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "production") {
      if (parts[3] === "import-preview" && req.method === "POST") {
        const rows = await previewProductionImport(parts[1], await readJson(req));
        sendJson(res, 200, { rows, valid: rows.every((row) => row.valid), validCount: rows.filter((row) => row.valid).length, rejectedCount: rows.filter((row) => !row.valid).length });
        return;
      }
      if (parts[3] === "import-confirm" && req.method === "POST") {
        const result = await confirmProductionImport(parts[1], await readJson(req), actor);
        await logAudit({ actor, action: "import", entityType: "task_production_entries", projectId: parts[1], details: { imported: result.imported, rejected: result.rejected }, req });
        sendJson(res, result.errors.length ? 400 : 200, result);
        return;
      }
      if (!parts[3] && req.method === "GET") {
        sendJson(res, 200, await listProductionEntries(parts[1], productionFiltersFromSearch(url.searchParams)));
        return;
      }
      if (!parts[3] && req.method === "POST") {
        const payload = await readJson(req);
        const error = validateProductionEntry(payload);
        if (error) { sendJson(res, 400, { error }); return; }
        const progressBefore = await getProjectProgressValue(parts[1]);
        const entry = await createProductionEntry(parts[1], payload, actor);
        const progressAfter = await getProjectProgressValue(parts[1]);
        await logAudit({ actor, action: "create", entityType: "task_production_entry", entityId: entry.id, projectId: parts[1], details: { after: productionAuditSummary(entry), progressBefore, progressAfter, impact: progressAuditImpact(progressBefore, progressAfter) }, req });
        sendJson(res, 201, entry);
        return;
      }
      if (parts[3] && parts[4] === "confirm" && req.method === "POST") {
        const progressBefore = await getProjectProgressValue(parts[1]);
        const entry = await confirmProductionEntry(parts[1], parts[3], actor);
        const progressAfter = await getProjectProgressValue(parts[1]);
        await logAudit({ actor, action: "confirm", entityType: "task_production_entry", entityId: parts[3], projectId: parts[1], details: { after: productionAuditSummary(entry || {}), progressBefore, progressAfter, impact: progressAuditImpact(progressBefore, progressAfter) }, req });
        sendJson(res, entry ? 200 : 404, entry || { error: "Không tìm thấy dòng sản lượng" });
        return;
      }
      if (parts[3] && req.method === "PATCH") {
        const payload = await readJson(req);
        const beforeRow = await getProductionEntry(parts[1], parts[3]);
        const progressBefore = await getProjectProgressValue(parts[1]);
        const entry = await updateProductionEntry(parts[1], parts[3], payload, actor);
        const progressAfter = await getProjectProgressValue(parts[1]);
        await logAudit({ actor, action: "update", entityType: "task_production_entry", entityId: parts[3], projectId: parts[1], details: { before: productionAuditSummary(beforeRow ? toApiProductionEntry(beforeRow) : {}), after: productionAuditSummary(entry || {}), reason: payload.reason || payload.adjustmentReason || "", progressBefore, progressAfter, impact: progressAuditImpact(progressBefore, progressAfter) }, req });
        sendJson(res, entry ? 200 : 404, entry || { error: "Không tìm thấy dòng sản lượng" });
        return;
      }
      if (parts[3] && req.method === "DELETE") {
        const payload = await readJson(req);
        const reason = requireReason(payload, "xóa sản lượng");
        const progressBefore = await getProjectProgressValue(parts[1]);
        const entry = await deleteProductionEntry(parts[1], parts[3]);
        const progressAfter = await getProjectProgressValue(parts[1]);
        await logAudit({ actor, action: "delete", entityType: "task_production_entry", entityId: parts[3], projectId: parts[1], details: { before: productionAuditSummary(entry || {}), reason, progressBefore, progressAfter, impact: progressAuditImpact(progressBefore, progressAfter) }, req });
        if (entry) { res.writeHead(204); res.end(); return; }
        sendJson(res, 404, { error: "Không tìm thấy dòng sản lượng" });
        return;
      }
    }

    // Chỉ số giao hàng: năng suất theo mẫu số đúng, giá thành/đơn vị,
    // cân đối dây chuyền và ngày công thực tế so với dự toán.
    // Công Leader: tự lấy từ API chấm công, và xuất bảng công.
    // Đưa mốc nghiệm thu từ kế hoạch thi công vào bảng mốc + Gantt.
    if (parts[0] === "projects" && parts[1] && parts[2] === "plan-wbs-check") {
      if (req.method === "GET" && !parts[3]) {
        sendJson(res, 200, await getPlanWbsReconciliation(parts[1]));
        return;
      }
      if (req.method === "POST" && parts[3] === "apply") {
        const payload = await readJson(req).catch(() => ({}));
        const result = await applyPlanToWbs(parts[1], payload, actor);
        if (result.error) { sendJson(res, 400, { error: result.error }); return; }
        sendJson(res, 200, result);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "acceptance-milestones"
        && parts[3] === "sync" && req.method === "POST") {
      const payload = await readJson(req).catch(() => ({}));
      const result = await syncAcceptanceMilestonesFromPlan(parts[1], payload, actor);
      if (result.error) { sendJson(res, 400, { error: result.error }); return; }
      sendJson(res, 200, result);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "leader-attendance") {
      if (req.method === "GET" && !parts[3]) {
        const report = await getLeaderAttendanceReport(parts[1], {
          fromDate: url.searchParams.get("from") || "",
          toDate: url.searchParams.get("to") || "",
        });
        if (!report) { sendJson(res, 404, { error: "Không tìm thấy dự án" }); return; }
        sendJson(res, 200, report);
        return;
      }
      if (req.method === "POST" && parts[3] === "sync") {
        const payload = await readJson(req).catch(() => ({}));
        const result = await syncLeaderAttendanceFromCheckin(parts[1], payload, actor);
        if (result.error) { sendJson(res, result.statusCode || 400, { error: result.error }); return; }
        sendJson(res, 200, result);
        return;
      }
      if (req.method === "GET" && parts[3] === "export") {
        await sendLeaderAttendanceExport(res, parts[1], url.searchParams);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "delivery-metrics" && req.method === "GET") {
      const query = url.searchParams;
      const metrics = await getProjectDeliveryMetrics(parts[1], {
        fromDate: query.get("fromDate") || "",
        toDate: query.get("toDate") || "",
      });
      if (!metrics) { sendJson(res, 404, { error: "Không tìm thấy dự án" }); return; }
      sendJson(res, 200, metrics);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "navigation-summary" && req.method === "GET") {
      const summary = await getProjectNavigationSummary(parts[1]);
      if (!summary) { sendJson(res, 404, { error: "Không tìm thấy dự án" }); return; }
      res.setHeader("cache-control", "private, max-age=30");
      sendJson(res, 200, summary);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "task-dependencies") {
      if (req.method === "GET") {
        sendJson(res, 200, { items: await listTaskDependencies(parts[1]) });
        return;
      }
      if (req.method === "POST" && !parts[3]) {
        const payload = await readJson(req);
        const result = await createTaskDependency(parts[1], payload, actor);
        if (result.error) { sendJson(res, 400, { error: result.error }); return; }
        sendJson(res, 201, result.dependency);
        return;
      }
      if (req.method === "DELETE" && parts[3]) {
        const result = await deleteTaskDependency(parts[1], parts[3], actor);
        if (result.error) { sendJson(res, 404, { error: result.error }); return; }
        sendJson(res, 200, { ok: true });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "productivity" && req.method === "GET") {
      sendJson(res, 200, await getProjectProductivity(parts[1], {
        fromDate: url.searchParams.get("from") || url.searchParams.get("fromDate") || "",
        toDate: url.searchParams.get("to") || url.searchParams.get("toDate") || "",
      }));
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "register") {
      if (req.method === "GET") {
        sendJson(res, 200, await listProjectRegister(parts[1], url.searchParams.get("type") || ""));
        return;
      }
      if (req.method === "POST" || req.method === "PUT") {
        const item = await upsertProjectRegisterItem(parts[1], { ...(await readJson(req)), id: parts[3] }, actor);
        await logAudit({ actor, action: req.method === "POST" ? "create" : "update", entityType: "project_register_item", entityId: item.id, projectId: parts[1], details: item, req });
        sendJson(res, req.method === "POST" ? 201 : 200, item);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "changes") {
      if (parts[3] && parts[4] === "impact" && req.method === "GET") {
        const change = (await pool.query(
          "SELECT * FROM project_change_requests WHERE project_id = $1 AND id = $2",
          [parts[1], parts[3]],
        )).rows[0];
        if (!change) {
          sendJson(res, 404, { error: "Không tìm thấy Change Request" });
          return;
        }
        const access = await getProjectAccess(parts[1], actor);
        const snapshot = await getProjectReviewSnapshot(parts[1], {
          view: "overall",
          financial: canViewProjectSalary(actor, access) ? "aggregate" : "hidden",
          asOf: url.searchParams.get("asOf") || "",
        });
        sendJson(res, snapshot ? 200 : 404, snapshot
          ? buildChangeImpact(snapshot, toApiChangeRequest(change))
          : { error: "Không tìm thấy dự án" });
        return;
      }
      if (!parts[3] && req.method === "GET") {
        sendJson(res, 200, await listProjectChanges(parts[1]));
        return;
      }
      if (!parts[3] && req.method === "POST") {
        const item = await upsertProjectChange(parts[1], await readJson(req), actor);
        await logAudit({ actor, action: "create", entityType: "project_change_request", entityId: item.id, projectId: parts[1], details: item, req });
        sendJson(res, 201, item);
        return;
      }
      if (parts[3] && !parts[4] && req.method === "PUT") {
        const current = (await pool.query("SELECT * FROM project_change_requests WHERE project_id = $1 AND id = $2", [parts[1], parts[3]])).rows[0];
        if (!current) { sendJson(res, 404, { error: "Không tìm thấy Change Request" }); return; }
        const item = await upsertProjectChange(parts[1], { ...(await readJson(req)), id: parts[3], code: current.code }, actor);
        await logAudit({ actor, action: "update", entityType: "project_change_request", entityId: item.id, projectId: parts[1], details: item, req });
        sendJson(res, 200, item);
        return;
      }
      if (parts[3] && ["submit", "approve", "reject"].includes(parts[4]) && req.method === "POST") {
        const payload = await readJson(req);
        const item = await transitionProjectChange(parts[1], parts[3], parts[4], payload, actor);
        await logAudit({ actor, action: parts[4], entityType: "project_change_request", entityId: parts[3], projectId: parts[1], details: { status: item?.status, reason: payload.reason || payload.approvalReason || "" }, req });
        sendJson(res, item ? 200 : 404, item || { error: "Không tìm thấy Change Request" });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "contracts") {
      if (parts[3] === "appendices" && (req.method === "POST" || req.method === "PUT")) {
        const item = await upsertProjectContractAppendix(parts[1], { ...(await readJson(req)), id: parts[4] }, actor);
        await logAudit({ actor, action: req.method === "POST" ? "create" : "update", entityType: "project_contract_appendix", entityId: item.id, projectId: parts[1], details: item, req });
        sendJson(res, req.method === "POST" ? 201 : 200, item);
        return;
      }
      if (parts[3] === "reviews" && req.method === "POST") {
        const item = await upsertProjectContractReview(parts[1], await readJson(req), actor);
        await logAudit({ actor, action: "review", entityType: "project_contract_weekly_review", entityId: item.id, projectId: parts[1], details: item, req });
        sendJson(res, 201, item);
        return;
      }
      if (req.method === "GET") {
        sendJson(res, 200, await listProjectContracts(parts[1]));
        return;
      }
      if (req.method === "POST" || req.method === "PUT") {
        // Chỉ so phần đầu hợp đồng; hạng mục/phụ lục nạp riêng nên nếu đưa vào
        // diff thì lần lưu nào cũng báo "danh sách thay đổi".
        const contractHead = (value) => (value ? { ...value, items: undefined, reviews: undefined, appendices: undefined } : null);
        const beforeContract = contractHead(await auditSnapshot("project_contracts", parts[3], (row) => toApiContract(row)));
        const item = await upsertProjectContract(parts[1], { ...(await readJson(req)), id: parts[3] }, actor);
        await logAudit({
          actor,
          action: req.method === "POST" ? "create" : "update",
          entityType: "project_contract",
          entityId: item.id,
          projectId: parts[1],
          details: req.method === "POST" ? { after: item } : withAuditDiff({ contractNo: item.contractNo || "" }, beforeContract, contractHead(item)),
          req,
        });
        sendJson(res, req.method === "POST" ? 201 : 200, item);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "deliverables") {
      if (req.method === "GET") {
        sendJson(res, 200, await listProjectDeliverables(parts[1]));
        return;
      }
      if (req.method === "POST" || req.method === "PUT") {
        const item = await upsertProjectDeliverable(parts[1], { ...(await readJson(req)), id: parts[3] }, actor);
        await logAudit({ actor, action: req.method === "POST" ? "create" : "update", entityType: "project_deliverable", entityId: item.id, projectId: parts[1], details: item, req });
        sendJson(res, req.method === "POST" ? 201 : 200, item);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "acceptances") {
      if (parts[3] === "import-preview" && req.method === "POST") {
        const rows = await previewAcceptanceImport(parts[1], await readJson(req));
        sendJson(res, 200, { rows, valid: rows.every((row) => row.valid) });
        return;
      }
      if (parts[3] === "import-confirm" && req.method === "POST") {
        const payload = await readJson(req);
        const item = await upsertProjectAcceptance(parts[1], payload, actor);
        sendJson(res, 200, { imported: item?.items?.length || 0, rows: item ? [item] : [] });
        return;
      }
      if (parts[3] && parts[4] === "create-rework" && req.method === "POST") {
        const task = await createAcceptanceRework(parts[1], parts[3], await readJson(req), actor);
        await logAudit({ actor, action: "create", entityType: "project_rework_task", entityId: task?.id || "", projectId: parts[1], details: taskAuditSummary(task || {}), req });
        sendJson(res, task ? 201 : 404, task || { error: "Không tìm thấy dòng nghiệm thu" });
        return;
      }
      if (req.method === "GET") {
        sendJson(res, 200, await listProjectAcceptances(parts[1]));
        return;
      }
      if (req.method === "POST" || req.method === "PUT") {
        const item = await upsertProjectAcceptance(parts[1], { ...(await readJson(req)), id: parts[3] }, actor);
        await logAudit({ actor, action: req.method === "POST" ? "create" : "update", entityType: "project_acceptance_round", entityId: item.id, projectId: parts[1], details: item, req });
        sendJson(res, req.method === "POST" ? 201 : 200, item);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "control-room" && req.method === "GET") {
      const controlRoom = await getProjectControlRoom(parts[1]);
      sendJson(res, controlRoom ? 200 : 404, controlRoom || { error: "Không tìm thấy dự án" });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "reports") {
      if (parts[3] === "executive-draft" && req.method === "GET") {
        const access = await getProjectAccess(parts[1], actor);
        const snapshot = await getProjectReviewSnapshot(parts[1], {
          view: "overall",
          financial: canViewProjectSalary(actor, access) ? "aggregate" : "hidden",
          asOf: url.searchParams.get("asOf") || "",
        });
        sendJson(res, snapshot ? 200 : 404, snapshot
          ? buildExecutiveDraft(snapshot, url.searchParams.get("period") || "weekly")
          : { error: "Không tìm thấy dự án" });
        return;
      }
      if (parts[3] === "daily" && req.method === "GET") {
        sendJson(res, 200, await getProjectDailyReport(parts[1], url.searchParams.get("date") || todayInVietnam()));
        return;
      }
      if (parts[3] === "weekly" && req.method === "GET") {
        sendJson(res, 200, await getProjectWeeklyReport(parts[1], url.searchParams.get("from") || "", url.searchParams.get("to") || ""));
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "milestones") {
      if (req.method === "GET") {
        sendJson(res, 200, await listProjectMilestones(parts[1]));
        return;
      }
      if (!parts[3] && req.method === "POST") {
        const payload = await readJson(req);
        const items = await updateProjectMilestones(parts[1], { items: [payload] }, actor);
        const item = items.find((milestone) => milestone.code === String(payload.code || "").trim().toUpperCase()) || items[items.length - 1];
        await logAudit({ actor, action: "create", entityType: "project_milestone", entityId: item?.id || "", projectId: parts[1], details: item || {}, req });
        sendJson(res, 201, item || {});
        return;
      }
      if (req.method === "PUT") {
        const payload = await readJson(req);
        const reason = requireReason(payload, "cập nhật milestone dự án");
        const before = await listProjectMilestones(parts[1]);
        const items = await updateProjectMilestones(parts[1], payload, actor);
        await logAudit({
          actor,
          action: "update",
          entityType: "project_milestones",
          projectId: parts[1],
          details: {
            reason,
            count: items.length,
            before: before.map((item) => ({ code: item.code, name: item.name, weight: item.weight, status: item.status, sortOrder: item.sortOrder })),
            after: items.map((item) => ({ code: item.code, name: item.name, weight: item.weight, status: item.status, sortOrder: item.sortOrder })),
          },
          req,
        });
        sendJson(res, 200, items);
        return;
      }
      if (parts[3] && req.method === "PATCH") {
        const payload = await readJson(req);
        const current = (await listProjectMilestones(parts[1])).find((item) => item.id === parts[3] || item.code === parts[3]);
        if (!current) { sendJson(res, 404, { error: "Không tìm thấy milestone" }); return; }
        const items = await updateProjectMilestones(parts[1], { items: [{ ...current, ...payload, code: payload.code || current.code }] }, actor);
        const item = items.find((milestone) => milestone.id === parts[3] || milestone.code === (payload.code || current.code));
        await logAudit({ actor, action: "update", entityType: "project_milestone", entityId: parts[3], projectId: parts[1], details: { before: current, after: item, reason: payload.reason || payload.adjustmentReason || "" }, req });
        sendJson(res, 200, item);
        return;
      }
      if (parts[3] && req.method === "DELETE") {
        const payload = await readJson(req);
        const reason = requireReason(payload, "xóa milestone");
        const result = await pool.query("DELETE FROM project_milestones WHERE project_id = $1 AND (id::text = $2 OR code = $2) RETURNING *", [parts[1], parts[3]]);
        if (result.rows[0]) {
          await logAudit({ actor, action: "delete", entityType: "project_milestone", entityId: parts[3], projectId: parts[1], details: { before: toApiMilestone(result.rows[0]), reason }, req });
          res.writeHead(204); res.end(); return;
        }
        sendJson(res, 404, { error: "Không tìm thấy milestone" });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "startup" && !parts[3]) {
      const access = await getProjectAccess(parts[1], actor);
      if (!access.exists) { sendJson(res, 404, {error:"Không tìm thấy dự án"}); return; }
      const canSetup = canViewProjectSalary(actor, access);
      if (req.method === "PATCH") {
        if (!canSetup) { sendJson(res, 403, {error:"Chỉ PM phụ trách hoặc Admin/BLĐ được khởi tạo dự án"}); return; }
        const payload = await readJson(req);
        const before = await getProjectStartup(pool, parts[1]);
        if (payload.confirmStaff !== true || before.next?.key !== "staff") { sendJson(res,409,{error:"Chỉ xác nhận bước nhân sự sau khi hoàn tất profile lương"}); return; }
        await pool.query("UPDATE projects SET startup_staff_confirmed=TRUE WHERE id=$1",[parts[1]]);
        await logAudit({actor,action:"update",entityType:"project_startup",entityId:parts[1],projectId:parts[1],details:{confirmStaff:true},req});
      } else if (req.method !== "GET") { sendJson(res,405,{error:"Phương thức không được hỗ trợ"}); return; }
      const rawStartup = await getProjectStartup(pool, parts[1]);
      // Gate tắt: giao diện coi dự án đã sẵn sàng (không ép chế độ thiết lập,
      // vẫn tải dữ liệu dự án). Trạng thái thật của các bước vẫn trả kèm để tham khảo.
      const startup = projectSetupGateEnabled ? rawStartup : {
        ...rawStartup, ready: true, next: null, gateEnabled: false,
        setupComplete: rawStartup.ready, pendingStep: rawStartup.next,
      };
      sendJson(res,200,canSetup?{...startup,canSetup}: {projectId:parts[1],ready:startup.ready,next:startup.next?{key:startup.next.key,title:startup.next.title}:null,steps:[],canSetup:false});
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "checklist") {
      if (!parts[3] && req.method === "GET") {
        sendJson(res, 200, await listProjectChecklist(parts[1]));
        return;
      }
      if (parts[3] && req.method === "PATCH") {
        const payload = await readJson(req);
        const item = await updateProjectChecklistItem(parts[1], parts[3], payload, actor);
        if (item) {
          await logAudit({
            actor,
            action: "update",
            entityType: "project_checklist_item",
            entityId: parts[3],
            projectId: parts[1],
            details: {
              status: item.status,
              manualOverride: item.manualOverride,
              reason: item.overrideReason || payload.reason || "",
            },
            req,
          });
        }
        sendJson(res, item ? 200 : 404, item || { error: "Không tìm thấy checklist item" });
        return;
      }
    }

    // ============ NOTIFICATIONS ROUTES ============
    if (parts[0] === "notifications") {
      // Kill-switch: ẩn toàn bộ thông báo cũ khi đọc (không xoá dữ liệu), chặn
      // mọi thao tác đánh dấu đã đọc/soạn-gửi bằng 423 trước khi đọc body.
      if (isOperationalCenterPaused()) {
        if (req.method === "GET" && !parts[1]) { sendJson(res, 200, []); return; }
        if (req.method === "GET" && parts[1] === "unread-count") { sendJson(res, 200, { count: 0 }); return; }
        sendOperationalPaused(res, OPERATIONAL_PAUSED_NOTIFICATION_ERROR);
        return;
      }
      // GET /notifications  -> danh sách của tôi
      if (!parts[1] && req.method === "GET") {
        sendJson(res, 200, await listNotificationsForUser(actor, { limit: 40 }));
        return;
      }

      // GET /notifications/unread-count
      if (parts[1] === "unread-count" && req.method === "GET") {
        sendJson(res, 200, { count: await countUnread(actor) });
        return;
      }

      // POST /notifications/read-all
      if (parts[1] === "read-all" && req.method === "POST") {
        await pool.query(
          "UPDATE notification_recipients SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL",
          [actor.id],
        );
        sendJson(res, 200, { status: "ok" });
        return;
      }

      // POST /notifications/:id/read
      if (parts[1] && parts[2] === "read" && req.method === "POST") {
        await pool.query(
          "UPDATE notification_recipients SET read_at = NOW() WHERE user_id = $1 AND notification_id = $2 AND read_at IS NULL",
          [actor.id, parts[1]],
        );
        sendJson(res, 200, { status: "ok" });
        return;
      }

      // POST /notifications  -> soạn & gửi (admin/lãnh đạo/PM giới hạn dự án)
      if (!parts[1] && req.method === "POST") {
        const payload = await readJson(req);
        const scope = String(payload.scope || "personal");
        const title = String(payload.title || "").trim();
        const body = String(payload.body || "").trim();
        if (!title) { sendJson(res, 400, { error: "Thiếu tiêu đề thông báo" }); return; }

        const permissionError = await assertNotificationComposePermission(actor, payload);
        if (permissionError) {
          sendJson(res, 403, { error: permissionError });
          return;
        }

        const recipients = await resolveRecipients({
          scope,
          projectId: payload.projectId,
          roleKey: payload.roleKey,
          userIds: payload.userIds,
        });
        if (!recipients.length) {
          sendJson(res, 400, { error: "Không tìm thấy người nhận phù hợp" });
          return;
        }
        const expiresAt = normalizeNotificationExpiresAt(payload.expiresAt || "");

        const result = await createNotification({
          title, body, scope,
          projectId: payload.projectId || null,
          roleKey: payload.roleKey || null,
          priority: ["normal", "important", "urgent"].includes(payload.priority) ? payload.priority : "normal",
          link: String(payload.link || "").trim(),
          source: "manual",
          expiresAt,
          createdBy: actor.id,
          createdByName: actor.full_name,
        }, recipients);
        await logAudit({
          actor,
          action: "create",
          entityType: "notification",
          entityId: result.id,
          projectId: scope === "project" ? payload.projectId : null,
          details: {
            scope,
            projectId: payload.projectId || "",
            roleKey: payload.roleKey || "",
            recipientCount: result.recipients,
            priority: ["normal", "important", "urgent"].includes(payload.priority) ? payload.priority : "normal",
            expiresAt: expiresAt || "",
          },
          req,
        });

        sendJson(res, 201, { id: result.id, recipients: result.recipients });
        return;
      }

      sendJson(res, 404, { error: "Not found" });
      return;
    }

    if (parts[0] === "assets") {
      if (parts[1] === "dashboard" && req.method === "GET") {
        sendJson(res, 200, await getAssetDashboard());
        return;
      }

      if (parts[1] === "recommendations" && req.method === "GET") {
        sendJson(res, 200, await buildAssetRecommendations(url.searchParams.get("projectId") || ""));
        return;
      }

      if (parts[1] === "assets" && !parts[2]) {
        if (req.method === "GET") {
          sendJson(res, 200, await listAssets({
            status: url.searchParams.get("status") || "",
            holderType: url.searchParams.get("holderType") || "",
            projectId: url.searchParams.get("projectId") || "",
            deviceType: url.searchParams.get("deviceType") || "",
            location: url.searchParams.get("location") || "",
            warranty: url.searchParams.get("warranty") || "",
            q: url.searchParams.get("q") || "",
            attention: url.searchParams.get("attention") === "true",
            page: url.searchParams.get("page") || "",
            pageSize: url.searchParams.get("pageSize") || "",
          }));
          return;
        }
        if (req.method === "POST") {
          const payload = await readJson(req);
          const error = validateAsset(payload);
          if (error) {
            sendJson(res, 400, { error });
            return;
          }
          sendJson(res, 201, await createAsset(payload));
          return;
        }
      }

      if (parts[1] === "assets" && parts[2] === "by-qr" && parts[3] && req.method === "GET") {
        const asset = await lookupAssetByQr(decodeURIComponent(parts[3]));
        sendJson(res, asset ? 200 : 404, asset || { error: "Không tìm thấy tài sản theo QR" });
        return;
      }

      if (parts[1] === "assets" && parts[2] && parts[3] === "history" && req.method === "GET") {
        sendJson(res, 200, await listAssetHistory(parts[2]));
        return;
      }

      if (parts[1] === "assets" && parts[2] && !parts[3] && req.method === "PUT") {
        const payload = await readJson(req);
        const error = validateAsset(payload);
        if (error) {
          sendJson(res, 400, { error });
          return;
        }
        const before = await getAssetById(parts[2]);
        const asset = await updateAsset(parts[2], payload);
        if (asset) {
          const sensitiveChange = before && (
            before.status !== asset.status
            || String(before.currentHolderType || "") !== String(asset.currentHolderType || "")
            || String(before.currentProjectId || "") !== String(asset.currentProjectId || "")
          );
          await logAudit({
            actor,
            action: "update",
            entityType: "asset",
            entityId: parts[2],
            projectId: asset.currentProjectId || null,
            details: withAuditDiff({
              reason: payload.reason || "",
              sensitiveChange: Boolean(sensitiveChange),
              assetCode: asset.assetCode || "",
              deviceQr: asset.deviceQr || "",
            }, before || {}, asset),
            req,
          });
        }
        sendJson(res, asset ? 200 : 404, asset || { error: "Không tìm thấy tài sản công ty" });
        return;
      }

      if (parts[1] === "assets" && parts[2] && parts[3] === "damage" && req.method === "POST") {
        const payload = await readJson(req);
        const result = await reportAssetDamage(parts[2], payload);
        if (result) {
          await logAudit({
            actor,
            action: "damage",
            entityType: "asset",
            entityId: parts[2],
            details: {
              reason: result.reason || payload.reason || payload.symptomNote || "",
              severity: payload.severity || "MEDIUM",
              ticketId: result.ticketId || "",
            },
            req,
          });
        }
        sendJson(res, result ? 201 : 404, result || { error: "Không tìm thấy tài sản công ty" });
        return;
      }

      if (parts[1] === "assets" && parts[2] && parts[3] === "maintenance" && parts[4] === "resolve" && req.method === "POST") {
        const payload = await readJson(req);
        const result = await resolveAssetMaintenance(parts[2], payload);
        if (result) {
          await logAudit({
            actor,
            action: "maintenance_resolve",
            entityType: "asset",
            entityId: parts[2],
            projectId: result.asset?.currentProjectId || null,
            details: {
              reason: result.reason,
              status: result.status,
              resolvedTicketCount: result.resolvedTicketCount,
              assetCode: result.asset?.assetCode || "",
              deviceQr: result.asset?.deviceQr || "",
            },
            req,
          });
        }
        sendJson(res, result ? 200 : 404, result || { error: "Không tìm thấy tài sản công ty" });
        return;
      }

      if (parts[1] === "projects" && parts[2] && parts[3] === "equipment" && req.method === "GET") {
        sendJson(res, 200, await listProjectEquipment(parts[2]));
        return;
      }

      if (parts[1] === "projects" && parts[2] && parts[3] === "equipment-state" && req.method === "GET") {
        sendJson(res, 200, await getProjectEquipmentState(parts[2]));
        return;
      }

      if (parts[1] === "projects" && parts[2] && parts[3] === "company-assets" && req.method === "GET") {
        sendJson(res, 200, await listAssets({ projectId: parts[2] }));
        return;
      }

      if (parts[1] === "projects" && parts[2] && parts[3] === "pending-shipments" && req.method === "GET") {
        sendJson(res, 200, await listProjectPendingShipments(parts[2]));
        return;
      }

      if (parts[1] === "projects" && parts[2] && parts[3] === "external-equipment") {
        if (req.method === "GET") {
          sendJson(res, 200, await listExternalEquipment(parts[2]));
          return;
        }
        if (req.method === "POST") {
          const payload = await readJson(req);
          if (parts[4] === "batch") {
            const error = validateExternalEquipmentBatch(payload);
            if (error) {
              sendJson(res, 400, { error });
              return;
            }
            const batch = await createExternalEquipmentBatch(parts[2], payload);
            await syncExternalEquipmentCostRecords(parts[2], actor);
            await logAudit({
              actor,
              action: "create",
              entityType: "project_external_equipment_batch",
              entityId: batch.batchId,
              projectId: parts[2],
              details: {
                batchName: batch.batchName || "",
                totalQuantity: batch.totalQuantity || 0,
                itemCount: (batch.items || []).length,
                items: (batch.items || []).map(externalEquipmentAuditSummary),
              },
              req,
            });
            sendJson(res, 201, batch);
            return;
          }
          const error = validateExternalEquipment(payload);
          if (error) {
            sendJson(res, 400, { error });
            return;
          }
          const item = await createExternalEquipment(parts[2], payload);
          await syncExternalEquipmentCostRecords(parts[2], actor);
          await logAudit({
            actor,
            action: "create",
            entityType: "project_external_equipment",
            entityId: item.id,
            projectId: parts[2],
            details: { after: externalEquipmentAuditSummary(item) },
            req,
          });
          sendJson(res, 201, item);
          return;
        }
      }

      if (parts[1] === "external-equipment" && parts[2] && !parts[3] && req.method === "PUT") {
        const payload = await readJson(req);
        const error = validateExternalEquipment(payload);
        if (error) {
          sendJson(res, 400, { error });
          return;
        }
        const beforeItem = await auditSnapshot("project_external_equipment", parts[2], toApiExternalEquipment);
        const item = await updateExternalEquipment(parts[2], payload);
        if (item) {
          await syncExternalEquipmentCostRecords(item.projectId, actor);
          await logAudit({
            actor,
            action: "update",
            entityType: "project_external_equipment",
            entityId: parts[2],
            projectId: item.projectId || null,
            details: withAuditDiff({
              reason: payload.reason || "",
              temporaryCode: item.temporaryCode || "",
            }, beforeItem, item),
            req,
          });
        }
        sendJson(res, item ? 200 : 404, item || { error: "Không tìm thấy thiết bị thuê/mượn" });
        return;
      }

      if (parts[1] === "external-equipment" && parts[2] && parts[3] === "return" && req.method === "POST") {
        const payload = await readJson(req);
        const beforeItem = await auditSnapshot("project_external_equipment", parts[2], toApiExternalEquipment);
        const item = await returnExternalEquipment(parts[2], payload);
        if (item) {
          await syncExternalEquipmentCostRecords(item.projectId, actor);
          await logAudit({
            actor,
            action: "return",
            entityType: "project_external_equipment",
            entityId: parts[2],
            projectId: item.projectId || null,
            details: withAuditDiff({
              reason: item.reason || payload.reason || "",
              temporaryCode: item.temporaryCode || "",
            }, beforeItem, item),
            req,
          });
        }
        sendJson(res, item ? 200 : 404, item || { error: "Không tìm thấy thiết bị thuê/mượn" });
        return;
      }

      if (parts[1] === "external-equipment" && parts[2] && parts[3] === "convert-to-asset" && req.method === "POST") {
        const payload = await readJson(req);
        if (!payload.deviceQr || !payload.assetCode) {
          sendJson(res, 400, { error: "Cần nhập DeviceQR và mã tài sản khi chuyển thành tài sản công ty" });
          return;
        }
        const asset = await convertExternalToAsset(parts[2], payload);
        if (asset) {
          await syncExternalEquipmentCostRecords(asset.currentProjectId, actor);
          await logAudit({
            actor,
            action: "convert",
            entityType: "project_external_equipment",
            entityId: parts[2],
            projectId: asset.currentProjectId || null,
            details: {
              reason: asset.reason || payload.reason || "",
              assetId: asset.id || "",
              assetCode: asset.assetCode || payload.assetCode || "",
              deviceQr: asset.deviceQr || payload.deviceQr || "",
            },
            req,
          });
        }
        sendJson(res, asset ? 201 : 404, asset || { error: "Không tìm thấy thiết bị thuê/mượn" });
        return;
      }

      if (parts[1] === "external-equipment" && !parts[2] && req.method === "GET") {
        const externalFilters = {
          status: url.searchParams.get("status") || "",
          q: url.searchParams.get("q") || "",
          includeSummary: url.searchParams.get("summary") === "true",
        };
        if (!isCostAdmin(actor)) {
          externalFilters.scopeProjectIds = (await listProjects(actor, { skipSummary: true })).map((project) => project.id).filter(Boolean);
        }
        sendJson(res, 200, await listExternalEquipment("", externalFilters));
        return;
      }

      if (parts[1] === "shipments" && !parts[2] && req.method === "POST") {
        const payload = await readJson(req);
        const shipment = await createShipment({
          ...payload,
          createdByUserId: payload.createdByUserId || actor.id,
          createdByEmail: payload.createdByEmail || actor.email || actor.username || "",
        });
        await logAudit({
          actor,
          action: "create",
          entityType: "asset_shipment",
          entityId: shipment.id,
          projectId: shipment.projectId,
          details: {
            shipmentCode: shipment.shipmentCode,
            itemCount: Array.isArray(payload.assetIds) ? payload.assetIds.length : 0,
            fromHolderType: shipment.fromHolderType || payload.fromHolderType || "",
            fromHolderRef: shipment.fromHolderRef || payload.fromHolderRef || "",
            toHolderType: shipment.toHolderType || payload.toHolderType || "",
            toHolderRef: shipment.toHolderRef || payload.toHolderRef || payload.projectId || "",
            assignedReceiverName: shipment.assignedReceiverName || payload.assignedReceiverName || "",
            assignedReceiverRole: shipment.assignedReceiverRole || payload.assignedReceiverRole || "",
            createdByUserId: shipment.createdByUserId || payload.createdByUserId || actor.id || "",
            note: shipment.note || payload.note || "",
          },
          req,
        });
        sendJson(res, 201, shipment);
        return;
      }

      if (parts[1] === "shipments" && !parts[2] && req.method === "GET") {
        const shipmentFilters = {
          projectId: url.searchParams.get("projectId") || "",
          fromProjectId: url.searchParams.get("fromProjectId") || "",
          status: url.searchParams.get("status") || "",
          q: url.searchParams.get("q") || "",
          page: url.searchParams.get("page") || "",
          pageSize: url.searchParams.get("pageSize") || "",
        };
        if (!isCostAdmin(actor)) {
          const visibleProjectIds = (await listProjects(actor, { skipSummary: true })).map((project) => project.id).filter(Boolean);
          const requestedProjectIds = [shipmentFilters.projectId, shipmentFilters.fromProjectId].filter(Boolean);
          if (requestedProjectIds.some((projectId) => !visibleProjectIds.includes(projectId))) {
            sendJson(res, 403, { error: "Bạn không có quyền xem phiếu chuyển của dự án này" });
            return;
          }
          shipmentFilters.scopeProjectIds = visibleProjectIds;
        }
        sendJson(res, 200, await listShipments(shipmentFilters));
        return;
      }

      if (parts[1] === "shipments" && parts[2] && !parts[3] && req.method === "GET") {
        const shipment = await getShipmentById(parts[2]);
        if (shipment && !await canViewShipment(actor, shipment)) {
          sendJson(res, 403, { error: "Bạn không có quyền xem phiếu chuyển này" });
          return;
        }
        sendJson(res, shipment ? 200 : 404, shipment || { error: "Không tìm thấy phiếu chuyển" });
        return;
      }

      if (parts[1] === "shipments" && parts[2] && ["dispatch", "receive"].includes(parts[3]) && req.method === "POST") {
        const payload = await readJson(req);
        const shipment = await updateShipmentStatus(parts[2], parts[3], {
          ...payload,
          userId: payload.userId || actor.id,
          role: payload.role || actor.role_key || "",
        });
        const fullShipment = shipment ? await getShipmentById(shipment.id) : null;
        if (fullShipment) {
          const shipmentItems = fullShipment.items || [];
          const receivedCount = shipmentItems.filter((item) => item.receivedFlag).length;
          const missingCount = shipmentItems.filter((item) => item.exceptionType === "MISSING").length;
          const exceptionCount = shipmentItems.filter((item) => item.exceptionType || ["DAMAGED", "BROKEN"].includes(item.inCondition)).length;
          await logAudit({
            actor,
            action: parts[3],
            entityType: "asset_shipment",
            entityId: fullShipment.id,
            projectId: fullShipment.projectId,
            details: {
              shipmentCode: fullShipment.shipmentCode,
              status: fullShipment.status,
              itemCount: shipmentItems.length,
              fromHolderType: fullShipment.fromHolderType || "",
              fromHolderRef: fullShipment.fromHolderRef || "",
              toHolderType: fullShipment.toHolderType || "",
              toHolderRef: fullShipment.toHolderRef || "",
              assignedReceiverName: fullShipment.assignedReceiverName || "",
              assignedReceiverRole: fullShipment.assignedReceiverRole || "",
              dispatchedByUserId: parts[3] === "dispatch" ? (payload.userId || actor.id || "") : "",
              dispatchedByRole: parts[3] === "dispatch" ? (payload.role || actor.role_key || "") : "",
              receivedCount,
              missingCount,
              exceptionCount,
              receivedByUserId: fullShipment.receivedByUserId || payload.userId || "",
              receivedByRole: fullShipment.receivedByRole || payload.role || "",
            },
            req,
          });
        }
        sendJson(res, fullShipment ? 200 : 404, fullShipment || { error: "Không tìm thấy phiếu chuyển" });
        return;
      }

      if (parts[1] === "shipments" && parts[2] && parts[3] === "cancel" && req.method === "POST") {
        const payload = await readJson(req);
        const reason = requireReason(payload, "hủy phiếu chuyển");
        const shipment = await cancelShipment(parts[2], payload);
        const fullShipment = shipment ? await getShipmentById(shipment.id) : null;
        if (fullShipment) {
          const shipmentItems = fullShipment.items || [];
          await logAudit({
            actor,
            action: "cancel",
            entityType: "asset_shipment",
            entityId: fullShipment.id,
            projectId: fullShipment.projectId,
            details: {
              shipmentCode: fullShipment.shipmentCode,
              status: fullShipment.status,
              itemCount: shipmentItems.length,
              fromHolderType: fullShipment.fromHolderType || "",
              fromHolderRef: fullShipment.fromHolderRef || "",
              toHolderType: fullShipment.toHolderType || "",
              toHolderRef: fullShipment.toHolderRef || "",
              assignedReceiverName: fullShipment.assignedReceiverName || "",
              assignedReceiverRole: fullShipment.assignedReceiverRole || "",
              reason,
            },
            req,
          });
        }
        sendJson(res, fullShipment ? 200 : 404, fullShipment || { error: "Không tìm thấy phiếu chuyển" });
        return;
      }
    }

    // Danh sách dự án KHÔNG kèm tóm tắt vận hành.
    //
    // `withProjectLightSummary` gọi getProjectHealth + getProjectControlRoom cho
    // TỪNG dự án; riêng control room đã là 12 lượt tải nặng (danh sách công việc,
    // chỉ số giao hàng, đối soát kế hoạch–WBS, và một lần getProjectHealth nữa).
    // Với 6 dự án là ~70 truy vấn cho một cái bảng chỉ hiện tên/ngày/tiến độ —
    // câu SQL lấy tiến độ chỉ mất 2,6ms còn cả endpoint mất 1,4–2,9s, nên tiến độ
    // mãi mới hiện. Toàn bộ các trường tóm tắt đó không chỗ nào trong bảng đọc
    // tới: màn chi tiết tự gọi /health và /control-room khi mở một dự án.
    // Muốn kèm tóm tắt thì thêm ?summary=1.
    if (req.method === "GET" && url.pathname === "/projects") {
      const actor = await getSessionUser(getBearerToken(req));
      const withSummary = ["1", "true"].includes(String(url.searchParams.get("summary") || "").toLowerCase());
      sendJson(res, 200, await listProjects(actor, { skipSummary: !withSummary }));
      return;
    }

    // Deep-link/detail fetch: cho phép frontend mở trực tiếp #/qlda/:id sau F5
    // mà không phụ thuộc dự án đã có trong list cache.
    if (parts[0] === "projects" && isUuid(parts[1]) && parts.length === 2 && req.method === "GET") {
      const projectRow = await getProjectRow(parts[1]);
      if (!projectRow) {
        sendJson(res, 404, { error: "Không tìm thấy dự án" });
        return;
      }
      const project = toApiProject(projectRow);
      // Dùng lại actor đã xác thực ở đầu request thay vì gọi getSessionUser lần
      // nữa: cùng token → cùng người dùng, nhưng nhờ vậy getProjectAccess bên
      // dưới dùng lại được kết quả authorizeRequest đã tính (memo trong request),
      // bỏ 1 truy vấn session + 5 truy vấn quyền cho mỗi lần mở dự án.
      project.access = await getProjectAccess(project.id, actor);
      const withSummary = ["1", "true"].includes(String(url.searchParams.get("summary") || "").toLowerCase());
      sendJson(res, 200, withSummary ? await withProjectLightSummary(project) : project);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "staff-template" && req.method === "GET") {
      await sendStaffTemplate(res, parts[1]);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "staff-import" && req.method === "POST") {
      const imported = await importStaffXlsx(parts[1], await readBuffer(req));
      await logAudit({ actor, action: "import", entityType: "project_staff", projectId: parts[1], details: { imported: imported.length }, req });
      sendJson(res, 200, { imported: imported.length, rows: imported });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "attendance-template" && req.method === "GET") {
      await sendAttendanceTemplate(res, parts[1]);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "attendance-import" && req.method === "POST") {
      const imported = await importAttendanceXlsx(parts[1], await readBuffer(req), actor);
      // Import chấm công xong tự cộng dồn tiến độ cho toàn bộ dự án.
      try { await syncAttendanceToProgress(parts[1], actor); }
      catch (syncError) { console.warn(`[attendance-sync] ${syncError.message}`); }
      await logAudit({ actor, action: "import", entityType: "attendance_entries", projectId: parts[1], details: { imported: imported.length, skippedCompany: imported.skippedCompany || 0 }, req });
      sendJson(res, 200, { imported: imported.length, rows: imported, skippedCompany: imported.skippedCompany || 0 });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "tasks-template" && req.method === "GET") {
      await sendTaskTemplate(res, parts[1]);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "tasks-export" && req.method === "GET") {
      await sendTaskExport(res, parts[1]);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "payment-export-zip" && req.method === "GET") {
      const throughMonth = String(url.searchParams.get("month") || todayInVietnam().slice(0, 7)).trim();
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(throughMonth)) { sendJson(res, 400, { error: "Tháng kết thúc không hợp lệ (định dạng YYYY-MM)." }); return; }
      await buildPaymentExportZip(res, parts[1], throughMonth, actor);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "tasks-import" && req.method === "POST") {
      const [progressBefore, taskCountBefore] = await Promise.all([
        getProjectProgressValue(parts[1]),
        getProjectTaskCount(parts[1]),
      ]);
      const imported = await importTaskXlsx(parts[1], await readBuffer(req));
      // Chấm công có thể đã được nhập trước WBS. Khi import WBS xong, nối lại
      // các tên khớp duy nhất và cộng dồn sản lượng ngay, không bắt người dùng
      // sửa lại từng dòng chấm công cũ.
      const attendanceLinks = await backfillAttendanceTaskLinks(parts[1]);
      const attendanceSync = await syncAttendanceToProgress(parts[1], actor);
      const [progressAfter, taskCountAfter] = await Promise.all([
        getProjectProgressValue(parts[1]),
        getProjectTaskCount(parts[1]),
      ]);
      await logAudit({
        actor,
        action: "import",
        entityType: "project_tasks",
        projectId: parts[1],
        details: {
          imported: imported.length,
          updated: imported.updatedCount || 0,
          taskCountBefore,
          taskCountAfter,
          progressBefore,
          progressAfter,
          attendanceLinkedRows: attendanceLinks.linkedRows,
          attendanceSyncedRows: attendanceSync.synced,
          impact: `Nhập ${imported.length} công việc từ Excel. ${progressAuditImpact(progressBefore, progressAfter)}`,
          tasks: imported.map(taskAuditSummary),
        },
        req,
      });
      sendJson(res, 200, { imported: imported.length, updated: imported.updatedCount || 0, rows: imported });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "import-preview" && parts[3] && req.method === "POST") {
      const rows = await previewImportRows(parts[1], parts[3], await readJson(req));
      sendJson(res, 200, { type: parts[3], rows, valid: rows.every((row) => row.valid) });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "import-confirm" && parts[3] && req.method === "POST") {
      const result = await confirmImportRows(parts[1], parts[3], await readJson(req), actor);
      await logAudit({ actor, action: "import", entityType: parts[3], projectId: parts[1], details: { imported: result.imported, errors: result.errors.length }, req });
      sendJson(res, result.errors.length ? 400 : 200, result);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "exports" && parts[3] && req.method === "GET") {
      const sent = await sendProjectExport(res, parts[1], parts[3], url.searchParams);
      if (sent) {
        await logAudit({ actor, action: "export", entityType: parts[3], projectId: parts[1], req });
        return;
      }
      sendJson(res, 404, { error: "Không tìm thấy mẫu export" });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "exports" && parts[3] === "workbook" && req.method === "POST") {
      const payload = await readJson(req);
      const filename = String(payload.filename || `export-${parts[1]}.xlsx`).endsWith(".xlsx")
        ? String(payload.filename || `export-${parts[1]}.xlsx`)
        : `${String(payload.filename || `export-${parts[1]}`)}.xlsx`;
      await sendWorkbookXlsx(res, filename, payload.sheets || []);
      await logAudit({ actor, action: "export", entityType: "workbook", projectId: parts[1], details: { filename, sheetCount: payload.sheets?.length || 0 }, req });
      return;
    }

    // Xuất workbook cho các danh mục toàn cục (không thuộc 1 dự án): danh sách
    // tài sản có QR, danh sách dự án... Trả .xlsx đồng bộ, dùng lại sendWorkbookXlsx.
    if (parts[0] === "projects" && parts[1] === "workbook" && !parts[2] && req.method === "POST") {
      const payload = await readJson(req);
      const rawName = String(payload.filename || `export-${Date.now()}`);
      const filename = rawName.endsWith(".xlsx") ? rawName : `${rawName}.xlsx`;
      await sendWorkbookXlsx(res, filename, payload.sheets || []);
      await logAudit({ actor, action: "export", entityType: "workbook", details: { filename, sheetCount: payload.sheets?.length || 0, scope: "global" }, req });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "export-jobs") {
      if (!parts[3] && req.method === "POST") {
        const payload = await readJson(req);
        const job = await createExportJob(parts[1], payload, actor);
        await logAudit({ actor, action: "export", entityType: "export_job", entityId: job.id, projectId: parts[1], details: { type: job.type, filename: job.filename }, req });
        sendJson(res, 202, job);
        return;
      }
      if (parts[3] && !parts[4] && req.method === "GET") {
        const job = await getExportJob(parts[1], parts[3]);
        sendJson(res, job ? 200 : 404, job ? toApiExportJob(job) : { error: "Không tìm thấy export job" });
        return;
      }
      if (parts[3] && parts[4] === "download" && req.method === "GET") {
        await sendExportJobDownload(res, parts[1], parts[3]);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "settings" && parts[3] === "salary") {
      if (req.method === "GET") {
        sendJson(res, 200, await getProjectSalarySettings(parts[1]));
        return;
      }
      if (req.method === "PUT") {
        const settings = await updateProjectSalarySettings(parts[1], await readJson(req), actor);
        await logAudit({ actor, action: "update", entityType: "project_salary_settings", projectId: parts[1], details: settings, req });
        sendJson(res, 200, settings);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && costRequestTypeFromRoute(parts[2] || "")) {
      const costType = costRequestTypeFromRoute(parts[2]);
      const { entityType } = getCostRequestKind(costType);
      if (!parts[3] && req.method === "GET") {
        let records = await listProjectCostRecords(parts[1], costType);
        const access = await getProjectAccess(parts[1], actor);
        if (!isCostAdmin(actor) && access.role !== "manager") {
          const actorValues = actorLookupValues(actor);
          records = records.filter((record) => {
            const payload = record.payload || {};
            return actorValues.includes(String(payload.createdByCode || "").trim().toLowerCase())
              || actorValues.includes(String(payload.createdByUsername || "").trim().toLowerCase());
          });
        }
        sendJson(res, 200, records);
        return;
      }
      if (!parts[3] && req.method === "POST") {
        const record = await saveCostRequest(parts[1], costType, await readJson(req), actor);
        const createdSummary = projectCostRecordAuditSummary(record);
        await logAudit({ actor, action: "create", entityType, entityId: record.id, projectId: parts[1], details: { ...createdSummary, after: createdSummary }, req });
        sendJson(res, 201, record);
        return;
      }
      if (parts[3] && !parts[4] && req.method === "PATCH") {
        const before = await getCostRequestRecord(parts[1], costType, parts[3]);
        const record = await saveCostRequest(parts[1], costType, await readJson(req), actor, parts[3]);
        const beforeSummary = before ? projectCostRecordAuditSummary(before) : null;
        const afterSummary = projectCostRecordAuditSummary(record);
        await logAudit({
          actor,
          action: "update",
          entityType,
          entityId: record.id,
          projectId: parts[1],
          details: withAuditDiff(
            { title: afterSummary.title, amount: afterSummary.amount, status: afterSummary.status },
            beforeSummary,
            afterSummary,
          ),
          req,
        });
        sendJson(res, 200, record);
        return;
      }
      if (parts[3] && !parts[4] && req.method === "DELETE") {
        const payload = await readJson(req).catch(() => ({}));
        const reason = requireReason(payload, `xóa ${getCostRequestKind(costType).label}`);
        const record = await deleteCostRequest(parts[1], costType, parts[3], actor);
        const deletedSummary = projectCostRecordAuditSummary(record);
        await logAudit({ actor, action: "delete", entityType, entityId: record.id, projectId: parts[1], details: { ...deletedSummary, before: deletedSummary, reason }, req });
        sendJson(res, 200, { ok: true, id: record.id });
        return;
      }
      if (parts[3] && ["submit", "pm-review", "admin-review"].includes(parts[4]) && req.method === "POST") {
        const payload = await readJson(req);
        const record = await transitionCostRequest(parts[1], costType, parts[3], parts[4], payload, actor);
        await logAudit({ actor, action: parts[4], entityType, entityId: record.id, projectId: parts[1], details: { ...projectCostRecordAuditSummary(record), decision: payload.decision || "approve", reason: payload.reason || "" }, req });
        sendJson(res, 200, record);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "costs" && parts[3]) {
      const costType = parts[3];
      if (!["salary", "equipment", "leader", "payments"].includes(costType)) {
        sendJson(res, 400, { error: "Loại chi phí không hợp lệ" });
        return;
      }
      if (!parts[4] && req.method === "GET") {
        sendJson(res, 200, await listProjectCostRecords(parts[1], costType));
        return;
      }
      if (!parts[4] && req.method === "POST") {
        const record = await upsertProjectCostRecord(parts[1], costType, await readJson(req), actor);
        await logAudit({ actor, action: "create", entityType: `project_cost_${costType}`, entityId: record.id, projectId: parts[1], details: projectCostRecordAuditSummary(record), req });
        sendJson(res, 201, record);
        return;
      }
      // Lương: bulk PUT /cost-store bỏ qua nguồn attendance_draft/attendance_review,
      // nên duyệt phải đi đường riêng này thì trạng thái mới thật sự đổi.
      if (costType === "salary" && parts[4] && parts[5] === "review" && req.method === "POST") {
        const payload = await readJson(req);
        const record = await reviewSalaryCostRecord(parts[1], parts[4], payload, actor);
        await logAudit({
          actor,
          action: payload.decision === "reject" ? "reject" : "approve",
          entityType: "project_cost_salary",
          entityId: record.id,
          projectId: parts[1],
          details: { ...projectCostRecordAuditSummary(record), reason: payload.reason || "" },
          req,
        });
        sendJson(res, 200, record);
        return;
      }
      if (costType === "equipment" && parts[4] && parts[5] === "approve" && req.method === "POST") {
        const payload = await readJson(req);
        const record = await approveExternalEquipmentCostRecord(parts[1], parts[4], payload, actor);
        await logAudit({
          actor,
          action: "approve",
          entityType: "project_cost_equipment",
          entityId: record.id,
          projectId: parts[1],
          details: { ...projectCostRecordAuditSummary(record), reason: payload.reason || "" },
          req,
        });
        sendJson(res, 200, record);
        return;
      }
      if (parts[4] && req.method === "PUT") {
        const record = await upsertProjectCostRecord(parts[1], costType, { ...(await readJson(req)), id: parts[4] }, actor);
        await logAudit({ actor, action: "update", entityType: `project_cost_${costType}`, entityId: record.id, projectId: parts[1], details: projectCostRecordAuditSummary(record), req });
        sendJson(res, 200, record);
        return;
      }
      if (parts[4] && req.method === "DELETE") {
        const payload = await readJson(req);
        const reason = requireReason(payload, `xóa chi phí ${costType}`);
        const deleted = await deleteProjectCostRecord(parts[1], costType, parts[4]);
        if (deleted) {
          await logAudit({
            actor,
            action: "delete",
            entityType: `project_cost_${costType}`,
            entityId: parts[4],
            projectId: parts[1],
            details: {
              ...projectCostRecordAuditSummary(deleted),
              reason,
            },
            req,
          });
          res.writeHead(204);
          res.end();
          return;
        }
        sendJson(res, 404, { error: "Không tìm thấy dòng chi phí" });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "cost-store" && !parts[3]) {
      if (req.method === "GET") {
        const store = await getProjectCostState(parts[1]);
        const access = await getProjectAccess(parts[1], actor);
        const visible = canViewProjectSalary(actor, access) ? store : redactCostStateSalary(store);
        sendJson(res, 200, isCostAdmin(actor) || access.role === "manager" ? visible : redactCostStateToOwnRequests(visible, actor));
        return;
      }
      if (req.method === "PUT") {
        const payload = await readJson(req);
        const saved = await saveProjectCostState(parts[1], payload.state || {}, actor);
        const deletedCostReasons = Array.isArray(saved.state?.deletedCostReasons) ? saved.state.deletedCostReasons : [];
        const latestDeletedCost = deletedCostReasons[deletedCostReasons.length - 1] || {};
        const costSummary = summarizeProjectCostState(saved.state || {});
        await logAudit({
          actor,
          action: "update",
          entityType: "project_cost_state",
          projectId: parts[1],
          details: {
            ...costSummary,
            deletedCostReasonCount: deletedCostReasons.length,
            lastDeletedCostKind: latestDeletedCost.kind || "",
            lastDeletedCostTitle: latestDeletedCost.title || "",
            reason: latestDeletedCost.reason || "",
          },
          req,
        });
        sendJson(res, 200, saved);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "checkin-attendance" && !parts[3] && req.method === "GET") {
      const project = await getProjectRow(parts[1]);
      if (!project) {
        sendJson(res, 404, { error: "Không tìm thấy dự án" });
        return;
      }
      const checkin = await fetchCheckinAttendance(project, url.searchParams);
      checkin.projectAccessSync = await projectMembership.syncHcns(project, checkin.rows);
      sendJson(res, 200, checkin);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "checkin-staff-preview" && !parts[3] && req.method === "GET") {
      sendJson(res, 200, await syncCheckinStaff(parts[1], url.searchParams, { preview: true }));
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "checkin-staff-sync" && !parts[3] && req.method === "POST") {
      const syncOptions = await readJson(req);
      const result = await syncCheckinStaff(parts[1], url.searchParams, syncOptions);
      if (result.preview) { sendJson(res, 200, result); return; }
      await logAudit({
        actor,
        action: "sync",
        entityType: "project_staff",
        projectId: parts[1],
        details: {
          source: "checkin-api",
          projectCode: result.projectCode,
          query: result.query,
          apiRows: result.rows.length,
          staffSynced: result.synced.length,
          staff: result.synced.map((staff) => ({
            employeeCode: staff.employeeCode,
            fullName: staff.fullName,
            legacyEmployeeCode: staff.legacyEmployeeCode || "",
          })),
        },
        req,
      });
      sendJson(res, 200, result);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "attendance-qr-sessions" && !parts[3] && req.method === "GET") {
      sendJson(res, 200, await listAttendanceQrSessions(parts[1], url.searchParams.get("workDate") || ""));
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "attendance-qr-sessions" && parts[3] === "parts" && !parts[4] && req.method === "POST") {
      const session = await upsertAttendanceQrSessionPart(parts[1], await readJson(req), actor);
      await logAudit({
        actor,
        action: "scan",
        entityType: "attendance_qr_session",
        entityId: session.batchId,
        projectId: parts[1],
        details: {
          workDate: session.workDate,
          scannedCount: session.scannedCount,
          partTotal: session.partTotal,
          complete: session.complete,
        },
        req,
      });
      sendJson(res, 200, session);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "attendance-qr-sessions" && parts[3] && req.method === "DELETE") {
      const payload = await readJson(req);
      const reason = requireReason(payload, "xóa phiên QR chấm công");
      const deleted = await deleteAttendanceQrSession(parts[1], parts[3]);
      if (deleted) {
        await logAudit({
          actor,
          action: "delete",
          entityType: "attendance_qr_session",
          entityId: parts[3],
          projectId: parts[1],
          details: {
            reason,
            workDate: deleted.workDate || "",
            leader: deleted.leader || "",
            scannedCount: deleted.scannedCount || 0,
            partTotal: deleted.partTotal || 0,
            complete: Boolean(deleted.complete),
          },
          req,
        });
        res.writeHead(204);
        res.end();
        return;
      }
      sendJson(res, 404, { error: "Không tìm thấy phiên QR chấm công" });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "staff" && !parts[3]) {
      if (req.method === "GET") {
        const staff = await listProjectStaff(parts[1]);
        const access = await getProjectAccess(parts[1], actor);
        sendJson(res, 200, canViewProjectSalary(actor, access) ? staff : staff.map(redactStaffSalary));
        return;
      }
      if (req.method === "POST") {
        const payload = await readJson(req);
        const access = await getProjectAccess(parts[1], actor);
        const leaderManualCreate = !isCostAdmin(actor) && access.role === "leader";
        if (leaderManualCreate) {
          if (payload.id) {
            sendJson(res, 403, { error: "Leader chỉ được thêm mới, không được sửa nhân sự đã có." });
            return;
          }
          const duplicate = await pool.query(
            `SELECT 1 FROM project_staff
              WHERE project_id = $1 AND lower(btrim(employee_code)) = lower(btrim($2))
              LIMIT 1`,
            [parts[1], String(payload.employeeCode || "")],
          );
          if (duplicate.rowCount) {
            sendJson(res, 409, { error: "Nhân sự này đã có trong dự án. Leader không được sửa hoặc ghi đè dữ liệu hiện có." });
            return;
          }
          Object.assign(payload, {
            role: ["member", "scanner", "inputter", "qc"].includes(String(payload.role || "")) ? payload.role : "member",
            status: "active",
            baseSalaryDay: 0,
            projectSalaryDay: 0,
            otRateWeekday: 1.5,
            otRateSunday: 2,
            email: "",
            phone: "",
            department: "",
            externalEmployeeCode: "",
            legacyEmployeeCode: "",
            externalRole: "",
            apiProjectCode: "",
            apiProjectName: "",
            resignDate: null,
            isActive: true,
            site: "",
            siteAddress: "",
            resolvedAddress: "",
            checkinSyncedAt: null,
            checkinRaw: {},
            hrProfile: {},
            note: [String(payload.note || "").trim(), "Leader thêm thủ công - không có trên API"]
              .filter(Boolean)
              .join(". "),
          });
        }
        const error = validateStaff(payload);
        if (error) {
          sendJson(res, 400, { error });
          return;
        }
        // Snapshot TRƯỚC khi upsert: chỉ đọc dữ liệu đã có trong DB, không suy
        // đoán. Leader thêm mới thì chắc chắn chưa có bản ghi nên bỏ qua query.
        let staffBeforeRow = null;
        if (!leaderManualCreate) {
          // Cùng khóa chính xác với ON CONFLICT của upsertProjectStaff.
          const beforeResult = await pool.query(
            "SELECT * FROM project_staff WHERE project_id = $1 AND employee_code = $2",
            [parts[1], payload.employeeCode.trim()],
          );
          staffBeforeRow = beforeResult.rows[0] || null;
        }
        const staff = await upsertProjectStaff(parts[1], payload);
        const staffAuditAfter = projectStaffAuditSummary(staff);
        await logAudit({
          actor,
          action: leaderManualCreate ? "manual_create" : "upsert",
          entityType: "project_staff",
          entityId: staff.id,
          projectId: parts[1],
          details: staffBeforeRow && staffBeforeRow.id === staff.id
            ? withAuditDiff(
              { employeeCode: staff.employeeCode, fullName: staff.fullName, source: "managed" },
              projectStaffAuditSummary(toApiStaff(staffBeforeRow)),
              staffAuditAfter,
            )
            : {
              employeeCode: staff.employeeCode,
              fullName: staff.fullName,
              source: leaderManualCreate ? "leader-manual-api-missing" : "managed",
              after: staffAuditAfter,
            },
          req,
        });
        sendJson(res, 201, staff);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "staff" && parts[3] && req.method === "DELETE") {
      const payload = await readJson(req);
      const reason = requireReason(payload, "xóa nhân sự khỏi dự án");
      const current = await pool.query("SELECT * FROM project_staff WHERE project_id = $1 AND id = $2", [parts[1], parts[3]]);
      const deleted = await deleteProjectStaff(parts[1], parts[3]);
      if (deleted) {
        await logAudit({
          actor,
          action: "delete",
          entityType: "project_staff",
          entityId: parts[3],
          projectId: parts[1],
          details: {
            before: current.rows[0] ? toApiStaff(current.rows[0]) : {},
            reason,
          },
          req,
        });
        res.writeHead(204);
        res.end();
        return;
      }
      sendJson(res, 404, { error: "Không tìm thấy nhân sự dự án" });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "attendance" && !parts[3]) {
      if (req.method === "GET") {
        const page = parsePositiveInt(url.searchParams.get("page"), 0, 100000);
        const pageSize = parsePositiveInt(url.searchParams.get("pageSize"), 0, 500);
        sendJson(res, 200, await listAttendance(parts[1], url.searchParams.get("fromDate") || "", url.searchParams.get("toDate") || "", {
          includeProgressUpdates: url.searchParams.get("includeProgress") === "true",
          staffSearch: url.searchParams.get("staffSearch") || "",
          page,
          pageSize,
        }));
        return;
      }
      if (req.method === "POST") {
        const payload = await readJson(req);
        const error = validateAttendance(payload);
        if (error) {
          sendJson(res, 400, { error });
          return;
        }
        const progressBefore = await getProjectProgressValue(parts[1]);
        const attendance = await createAttendance(parts[1], payload, actor);
        // Chấm công xong tự cộng dồn tiến độ (sản lượng confirmed) cho đúng ngày.
        try { await syncAttendanceToProgress(parts[1], actor, attendance.workDate || payload.workDate); }
        catch (syncError) { console.warn(`[attendance-sync] ${syncError.message}`); }
        const progressAfter = await getProjectProgressValue(parts[1]);
        await logAudit({
          actor,
          action: payload.source === "progress_update" ? "progress_update" : "create",
          entityType: "attendance_entry",
          entityId: attendance.id,
          projectId: parts[1],
          details: {
            after: attendanceAuditSummary(attendance),
            progressBefore,
            progressAfter,
            impact: progressAuditImpact(progressBefore, progressAfter),
          },
          req,
        });
        sendJson(res, 201, attendance);
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "attendance" && parts[3] === "summary" && req.method === "GET") {
      const requestedMonth = url.searchParams.get("month") || "";
      const range = requestedMonth ? monthRange(requestedMonth) : { fromDate: url.searchParams.get("fromDate") || "", toDate: url.searchParams.get("toDate") || "" };
      sendJson(res, 200, await summarizeAttendance(parts[1], range.fromDate, range.toDate, {
        includeProgressUpdates: url.searchParams.get("includeProgress") === "true",
        staffSearch: url.searchParams.get("staffSearch") || "",
      }));
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "attendance" && parts[3] === "tracklist" && req.method === "GET") {
      const monthValue = url.searchParams.get("month") || "";
      sendJson(res, 200, await listAttendanceTracklist(parts[1], monthValue, {
        staffSearch: url.searchParams.get("staffSearch") || "",
        fromDate: url.searchParams.get("fromDate") || "",
        toDate: url.searchParams.get("toDate") || "",
      }));
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "attendance" && parts[3] === "edit-requests") {
      if (!parts[4] && req.method === "GET") {
        const requestedMonth = url.searchParams.get("month") || "";
        const range = requestedMonth
          ? monthRange(requestedMonth)
          : {
              fromDate: url.searchParams.get("fromDate") || "",
              toDate: url.searchParams.get("toDate") || "",
            };
        const status = String(url.searchParams.get("status") || "").trim();
        if (status && !["pending", "approved", "rejected", "closed"].includes(status)) {
          sendJson(res, 400, { error: "status yêu cầu mở sửa không hợp lệ." });
          return;
        }
        sendJson(res, 200, await listAttendanceEditRequests(parts[1], range.fromDate, range.toDate, status));
        return;
      }
      if (!parts[4] && req.method === "POST") {
        const payload = await readJson(req);
        const request = await requestAttendanceEdit(parts[1], payload, actor);
        await logAudit({
          actor,
          action: "request_edit",
          entityType: "attendance_edit_request",
          entityId: request.id,
          projectId: parts[1],
          details: {
            workDate: request.workDate,
            status: request.status,
            reason: request.requestReason,
          },
          req,
        });
        sendJson(res, 201, request);
        return;
      }
      if (parts[4] && parts[5] === "review" && req.method === "POST") {
        const payload = await readJson(req);
        const request = await reviewAttendanceEditRequest(parts[1], parts[4], payload, actor);
        if (request) {
          await logAudit({
            actor,
            action: request.status === "approved" ? "approve_edit" : "reject_edit",
            entityType: "attendance_edit_request",
            entityId: request.id,
            projectId: parts[1],
            details: {
              workDate: request.workDate,
              status: request.status,
              requestReason: request.requestReason,
              reviewReason: request.reviewReason,
              requestedBy: request.requestedByName,
            },
            req,
          });
        }
        sendJson(res, request ? 200 : 404, request || { error: "Không tìm thấy yêu cầu mở sửa chấm công" });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "attendance" && parts[3] === "review") {
      if (!parts[4] && req.method === "GET") {
        const requestedMonth = url.searchParams.get("month") || "";
        const range = requestedMonth
          ? monthRange(requestedMonth)
          : {
              fromDate: url.searchParams.get("fromDate") || "",
              toDate: url.searchParams.get("toDate") || "",
            };
        sendJson(res, 200, await listAttendanceDailyReviews(parts[1], range.fromDate, range.toDate));
        return;
      }
      if (parts[4] && parts[5] === "approve" && req.method === "POST") {
        const payload = await readJson(req);
        const review = await approveAttendanceDay(parts[1], parts[4], payload, actor);
        if (review) await logAudit({
          actor,
          action: review.status === "rejected" ? "reject" : "approve",
          entityType: "attendance_daily_review",
          entityId: review.workDate,
          projectId: parts[1],
          details: {
            workDate: review.workDate,
            status: review.status,
            reason: payload.reason || payload.approvalReason || "",
            attendanceRows: review.attendanceRows,
            approvedRows: review.approvedRows,
            pendingRows: review.pendingRows,
            rejectedRows: review.rejectedRows,
            missingCount: review.missingCount,
            mismatchCount: review.mismatchCount,
            otCount: review.otCount,
            exemptCount: review.exemptCount,
            compareReasonCount: review.compareReasonCount,
            unresolvedIssueCount: review.unresolvedIssueCount,
            unresolvedIssueOverride: review.unresolvedIssueCount > 0 && payload.confirmUnresolvedIssues === true,
          },
          req,
        });
        sendJson(res, review ? 200 : 404, review || { error: "Không tìm thấy chấm công của ngày cần duyệt" });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "attendance" && parts[3]) {
      if (req.method === "PUT") {
        const current = await getAttendanceById(parts[1], parts[3]);
        if (!current) {
          sendJson(res, 404, { error: "Không tìm thấy dòng chấm công" });
          return;
        }
        const payload = { ...current, ...(await readJson(req)) };
        const error = validateAttendance(payload);
        if (error) {
          sendJson(res, 400, { error });
          return;
        }
        const progressBefore = await getProjectProgressValue(parts[1]);
        const attendance = await updateAttendance(parts[1], parts[3], payload, actor);
        // Sửa chấm công phải cộng dồn lại tiến độ, kể cả khi đổi sang ngày/công
        // việc khác — nếu không, số cũ nằm lại vĩnh viễn ở bản ghi mồ côi.
        for (const day of new Set([current.workDate, attendance?.workDate, payload.workDate].filter(Boolean))) {
          try { await syncAttendanceToProgress(parts[1], actor, day); }
          catch (syncError) { console.warn(`[attendance-sync] ${syncError.message}`); }
        }
        const progressAfter = await getProjectProgressValue(parts[1]);
        const before = attendanceAuditSummary(current);
        const after = attendanceAuditSummary(attendance || {});
        await logAudit({
          actor,
          action: after.source === "progress_update" ? "progress_update" : "update",
          entityType: "attendance_entry",
          entityId: parts[3],
          projectId: parts[1],
          details: {
            before,
            after,
            changes: auditChangedFields(before, after, ["employeeCode", "fullName", "workDate", "workName", "workTaskId", "quantity", "workHours", "attendanceType", "source", "note"]),
            progressBefore,
            progressAfter,
            impact: progressAuditImpact(progressBefore, progressAfter),
          },
          req,
        });
        sendJson(res, 200, attendance);
        return;
      }
      if (req.method === "DELETE") {
        const payload = await readJson(req);
        const reason = requireReason(payload, "xóa chấm công");
        const current = await getAttendanceById(parts[1], parts[3]);
        const progressBefore = await getProjectProgressValue(parts[1]);
        const deleted = await deleteAttendance(parts[1], parts[3], actor);
        if (deleted) {
          try { await syncAttendanceToProgress(parts[1], actor, current?.workDate || ""); }
          catch (syncError) { console.warn(`[attendance-sync] ${syncError.message}`); }
          const progressAfter = await getProjectProgressValue(parts[1]);
          await logAudit({
            actor,
            action: current?.source === "progress_update" ? "progress_update_delete" : "delete",
            entityType: "attendance_entry",
            entityId: parts[3],
            projectId: parts[1],
            details: {
              before: attendanceAuditSummary(current || {}),
              progressBefore,
              progressAfter,
              reason,
              impact: progressAuditImpact(progressBefore, progressAfter),
            },
            req,
          });
          res.writeHead(204);
          res.end();
          return;
        }
        sendJson(res, 404, { error: "Không tìm thấy dòng chấm công" });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "salary-profiles") {
      if (!parts[3] && req.method === "GET") {
        sendJson(res, 200, await listProjectSalaryProfiles(parts[1]));
        return;
      }
      if (!parts[3] && req.method === "POST") {
        const profile = await upsertProjectSalaryProfile(parts[1], await readJson(req), actor);
        await logAudit({ actor, action: "upsert", entityType: "project_salary_profile", entityId: profile.id, projectId: parts[1], details: profile, req });
        sendJson(res, 201, profile);
        return;
      }
      if (parts[3] && req.method === "PUT") {
        const beforeProfile = await auditSnapshot("project_salary_profiles", parts[3], toApiSalaryProfile);
        const profile = await upsertProjectSalaryProfile(parts[1], { ...(await readJson(req)), id: parts[3] }, actor);
        await logAudit({ actor, action: "update", entityType: "project_salary_profile", entityId: profile.id, projectId: parts[1], details: withAuditDiff({ name: profile.name || "" }, beforeProfile, profile), req });
        sendJson(res, 200, profile);
        return;
      }
      if (parts[3] && req.method === "DELETE") {
        const deleted = await deleteProjectSalaryProfile(parts[1], parts[3]);
        if (deleted) {
          await logAudit({ actor, action: "delete", entityType: "project_salary_profile", entityId: parts[3], projectId: parts[1], details: deleted, req });
          res.writeHead(204);
          res.end();
          return;
        }
        sendJson(res, 404, { error: "Không tìm thấy profile lương" });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "payroll") {
      if (req.method === "GET") {
        sendJson(res, 200, await listPayrollPeriods(parts[1]));
        return;
      }
      if (req.method === "POST") {
        const payload = await readJson(req);
        const period = await calculatePayroll(parts[1], payload.fromDate, payload.toDate);
        await logAudit({ actor, action: "calculate", entityType: "salary_period", entityId: period.id, projectId: parts[1], details: { fromDate: payload.fromDate, toDate: payload.toDate }, req });
        sendJson(res, 201, period);
        return;
      }
    }

    // Cấu hình đầu ra giao hàng — hệ số quy đổi từng đầu việc sang đơn vị giao
    // hàng. Trước nằm trong form WBS, nhưng nó không phải định nghĩa đầu việc mà
    // là cách quy đổi lúc giao hàng, nên tách ra sửa hàng loạt một chỗ.
    if (parts[0] === "projects" && parts[1] && parts[2] === "delivery-output-config") {
      if (req.method === "GET") {
        const rows = (await pool.query(
          `SELECT id, work_type, work_content, volume_unit, delivery_output_factor
             FROM project_tasks
            WHERE project_id = $1 AND COALESCE(task_kind, 'normal') = 'normal'
            ORDER BY created_at`,
          [parts[1]],
        )).rows;
        sendJson(res, 200, {
          rows: rows.map((row) => ({
            taskId: row.id,
            taskName: row.work_content || row.work_type || "",
            volumeUnit: row.volume_unit || "",
            deliveryOutputFactor: Number(row.delivery_output_factor || 0),
          })),
        });
        return;
      }
      if (req.method === "PATCH") {
        const payload = await readJson(req);
        const rows = Array.isArray(payload.rows) ? payload.rows : [];
        const before = (await pool.query(
          "SELECT id, work_content, work_type, delivery_output_factor FROM project_tasks WHERE project_id = $1",
          [parts[1]],
        )).rows;
        const beforeById = new Map(before.map((row) => [row.id, row]));
        const applied = [];
        for (const row of rows) {
          const factor = Number(row.deliveryOutputFactor);
          if (!isUuid(row.taskId) || !beforeById.has(row.taskId)) continue;
          if (!Number.isFinite(factor) || factor < 0) {
            sendJson(res, 400, { error: "Hệ số quy đổi sản lượng giao hàng không hợp lệ" });
            return;
          }
          const prior = Number(beforeById.get(row.taskId).delivery_output_factor || 0);
          if (prior === factor) continue;
          await pool.query(
            "UPDATE project_tasks SET delivery_output_factor = $3, updated_at = NOW() WHERE project_id = $1 AND id = $2",
            [parts[1], row.taskId, factor],
          );
          applied.push({
            taskId: row.taskId,
            taskName: beforeById.get(row.taskId).work_content || beforeById.get(row.taskId).work_type || "",
            before: prior, after: factor,
          });
        }
        if (applied.length) {
          await logAudit({
            actor, action: "update", entityType: "delivery_output_config",
            entityId: parts[1], projectId: parts[1], details: { applied }, req,
          });
        }
        sendJson(res, 200, { applied });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "tasks" && !parts[3]) {
      if (req.method === "GET") {
        // Luật "tới ngày bắt đầu là đang thực hiện" phụ thuộc ngày hôm nay chứ
        // không phụ thuộc thao tác nào — quét lại lúc mở danh sách, nếu không
        // đầu việc đứng mãi ở Chưa thực hiện cho tới khi ai đó ghi sản lượng.
        await refreshProjectTaskStatuses(parts[1]).catch((error) => {
          console.error("refresh task statuses failed", error);
        });
        sendJson(res, 200, await listProjectTasks(parts[1], actor));
        return;
      }

      if (req.method === "POST") {
        const payload = await readJson(req);
        const error = validateTask(payload);
        if (error) {
          sendJson(res, 400, { error });
          return;
        }
        const project = await getProjectRow(parts[1]);
        // Công việc ngoài không ràng buộc phải giao cho PM/Leader của dự án.
        const assignmentError = isExternalTask(payload) ? "" : validateTaskAssignment(project, payload);
        if (assignmentError) {
          sendJson(res, 400, { error: assignmentError });
          return;
        }
        const weightError = await validateTaskWeightTotal(parts[1], payload);
        if (weightError) {
          sendJson(res, 400, { error: weightError });
          return;
        }
        const progressBefore = await getProjectProgressValue(parts[1]);
        const task = await createProjectTask(parts[1], payload);
        const progressAfter = await getProjectProgressValue(parts[1]);
        await logAudit({
          actor,
          action: "create",
          entityType: "project_task",
          entityId: task.id,
          projectId: parts[1],
          details: {
            after: taskAuditSummary(task),
            progressBefore,
            progressAfter,
            impact: `Tạo công việc "${task.workContent || task.workType}". ${progressAuditImpact(progressBefore, progressAfter)}`,
          },
          req,
        });
        const access = await getProjectAccess(parts[1], actor);
        sendJson(res, 201, withTaskAllowedActions(task, actor, access));
        return;
      }
    }

    // Xoá nhiều đầu việc trong một lượt.
    //
    // Không để giao diện gọi DELETE từng cái: mỗi lần xoá đều phải nêu lý do và
    // ghi audit, mà 20 lời nhắc lý do liên tiếp thì không ai đọc. Một lý do cho
    // cả lượt, một bản ghi audit liệt kê đủ những gì đã xoá.
    if (parts[0] === "projects" && parts[1] && parts[2] === "tasks" && parts[3] === "bulk-delete" && req.method === "POST") {
      const payload = await readJson(req);
      const reason = requireReason(payload, "xóa công việc");
      const taskIds = (Array.isArray(payload.taskIds) ? payload.taskIds : []).filter((id) => isUuid(id));
      if (!taskIds.length) { sendJson(res, 400, { error: "Chưa chọn công việc nào để xóa." }); return; }

      const rows = (await pool.query(
        "SELECT * FROM project_tasks WHERE project_id = $1 AND id = ANY($2::uuid[])",
        [parts[1], taskIds],
      )).rows;
      if (!rows.length) { sendJson(res, 404, { error: "Không tìm thấy công việc nào trong danh sách đã chọn." }); return; }

      // Không cho xoá việc đã nghiệm thu: xoá là cascade mất luôn sản lượng,
      // mà sản lượng đã nghiệm thu là căn cứ thanh toán.
      const blocked = rows.filter((row) => normalizeTaskStatus(row.status) === "accepted");
      if (blocked.length) {
        sendJson(res, 409, {
          error: `Không xóa được ${blocked.length} công việc đã nghiệm thu: ${blocked.map((row) => row.work_content || row.work_type).join(", ")}.`,
        });
        return;
      }

      await assertTasksDeletable(parts[1], rows.map((row) => row.id), actor);

      const progressBefore = await getProjectProgressValue(parts[1]);
      const deleted = [];
      for (const row of rows) {
        if (await deleteProjectTask(parts[1], row.id)) deleted.push(taskAuditSummary(row));
      }
      await recomputeMilestoneWeightsFromTasks(parts[1]);
      const progressAfter = await getProjectProgressValue(parts[1]);
      await logAudit({
        actor, action: "delete", entityType: "project_task", projectId: parts[1],
        details: {
          reason, progressBefore, progressAfter, before: deleted,
          impact: `Xóa ${deleted.length} công việc trong một lượt. ${progressAuditImpact(progressBefore, progressAfter)}`,
        },
        req,
      });
      sendJson(res, 200, { deleted: deleted.length, progressBefore, progressAfter });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "tasks" && parts[3]) {
      if (parts[4] === "transition" && req.method === "POST") {
        const payload = await readJson(req);
        const progressBefore = await getProjectProgressValue(parts[1]);
        const result = await transitionProjectTask(parts[1], parts[3], String(payload.action || ""), payload, actor);
        const progressAfter = await getProjectProgressValue(parts[1]);
        await logAudit({
          actor,
          action: String(payload.action || "transition"),
          entityType: "project_task",
          entityId: parts[3],
          projectId: parts[1],
          details: {
            before: taskAuditSummary(result.before),
            after: taskAuditSummary(result.after),
            reason: result.reason,
            progressBefore,
            progressAfter,
            impact: progressAuditImpact(progressBefore, progressAfter),
          },
          req,
        });
        sendJson(res, 200, result.after);
        return;
      }
      if (req.method === "PUT") {
        const payload = await readJson(req);
        const error = validateTask(payload);
        if (error) {
          sendJson(res, 400, { error });
          return;
        }
        const [project, currentTask] = await Promise.all([
          getProjectRow(parts[1]),
          pool.query("SELECT * FROM project_tasks WHERE project_id = $1 AND id = $2", [parts[1], parts[3]]),
        ]);
        if (currentTask.rowCount && normalizeTaskStatus(payload.status || currentTask.rows[0].status) !== normalizeTaskStatus(currentTask.rows[0].status)) {
          sendJson(res, 409, { error: "Vui lòng dùng hành động chuyển trạng thái thay vì sửa trực tiếp trạng thái công việc." });
          return;
        }
        const assignmentError = isExternalTask(payload) ? "" : validateTaskAssignment(project, payload, currentTask.rows[0] || null);
        if (assignmentError) {
          sendJson(res, 400, { error: assignmentError });
          return;
        }
        const weightError = await validateTaskWeightTotal(parts[1], payload, parts[3]);
        if (weightError) {
          sendJson(res, 400, { error: weightError });
          return;
        }
        const before = currentTask.rows[0] ? taskAuditSummary(currentTask.rows[0]) : {};
        const progressBefore = await getProjectProgressValue(parts[1]);
        const task = await updateProjectTask(parts[1], parts[3], payload);
        if (task) {
          const progressAfter = await getProjectProgressValue(parts[1]);
          const after = taskAuditSummary(task);
          await logAudit({
            actor,
            action: "update",
            entityType: "project_task",
            entityId: task.id,
            projectId: parts[1],
            details: {
              before,
              after,
              changes: auditChangedFields(before, after, ["workType", "workContent", "assignee", "workVolume", "weight", "milestoneCode", "status", "startDate", "endDate"]),
              progressBefore,
              progressAfter,
              impact: `Cập nhật công việc "${after.workContent || after.workType}". ${progressAuditImpact(progressBefore, progressAfter)}`,
            },
            req,
          });
        }
        const access = task ? await getProjectAccess(parts[1], actor) : null;
        sendJson(res, task ? 200 : 404, task ? withTaskAllowedActions(task, actor, access) : { error: "Không tìm thấy công việc" });
        return;
      }

      if (req.method === "DELETE") {
        const payload = await readJson(req);
        const reason = requireReason(payload, "xóa công việc");
        const currentTask = await pool.query("SELECT * FROM project_tasks WHERE project_id = $1 AND id = $2", [parts[1], parts[3]]);
        const before = currentTask.rows[0] ? taskAuditSummary(currentTask.rows[0]) : {};
        if (currentTask.rowCount) await assertTasksDeletable(parts[1], [parts[3]], actor);
        const progressBefore = await getProjectProgressValue(parts[1]);
        const deleted = await deleteProjectTask(parts[1], parts[3]);
        if (deleted) {
          const progressAfter = await getProjectProgressValue(parts[1]);
          await logAudit({
            actor,
            action: "delete",
            entityType: "project_task",
            entityId: parts[3],
            projectId: parts[1],
            details: {
              before,
              progressBefore,
              progressAfter,
              reason,
              impact: `Xóa công việc "${before.workContent || before.workType || parts[3]}". ${progressAuditImpact(progressBefore, progressAfter)}`,
            },
            req,
          });
          res.writeHead(204);
          res.end();
          return;
        }
        sendJson(res, 404, { error: "Không tìm thấy công việc" });
        return;
      }
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "leaders" && req.method === "GET") {
      const leaders = await listProjectLeaders(parts[1]);
      sendJson(res, 200, leaders);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "leaders" && parts.length === 3 && req.method === "POST") {
      const payload = await readJson(req);
      const leader = await addProjectLeader(parts[1], payload);
      await logAudit({ actor, action: "create", entityType: "project_leader", entityId: leader.id, projectId: parts[1], details: { employeeCode: leader.employeeCode, fullName: leader.fullName }, req });
      sendJson(res, 201, leader);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "leaders" && parts[3] && req.method === "DELETE") {
      const removed = await removeProjectLeader(parts[1], parts[3]);
      if (removed) await logAudit({ actor, action: "delete", entityType: "project_leader", entityId: parts[3], projectId: parts[1], details: {}, req });
      sendJson(res, removed ? 204 : 404, removed ? undefined : { error: "Không tìm thấy Leader" });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts[2] === "leader-lock" && req.method === "PUT") {
      const payload = await readJson(req);
      const reason = requireReason(payload, "khóa/mở khóa Leader");
      const project = await updateProjectLeaderLock(parts[1], payload.locked);
      if (project) await logAudit({ actor, action: "update", entityType: "project_leader_lock", entityId: parts[1], projectId: parts[1], details: { locked: Boolean(payload.locked), reason }, req });
      sendJson(res, project ? 200 : 404, project || { error: "Không tìm thấy dự án" });
      return;
    }

    if (req.method === "POST" && url.pathname === "/projects") {
      const payload = await readJson(req);
      const error = validateProject(payload);
      if (error) {
        sendJson(res, 400, { error });
        return;
      }
      const project = await createProject(payload, actor);
      await logAudit({ actor, action: "create", entityType: "project", entityId: project.id, projectId: project.id, details: { name: project.name, projectCode: project.projectCode }, req });
      sendJson(res, 201, project);
      return;
    }

    // Đổi trạng thái độc lập với khởi tạo lương/nhân sự/kế hoạch và hồ sơ chờ duyệt.
    // authorizeRequest đã giới hạn Admin/BLĐ và PM của chính dự án.
    if (isProjectStatusChange) {
      const payload = await readJson(req);
      if (!["active", "completed"].includes(payload.status)) {
        sendJson(res, 400, { error: "Trạng thái phải là active hoặc completed." });
        return;
      }
      const beforeProject = await auditSnapshot("projects", parts[1], toApiProject);
      const result = await pool.query(
        "UPDATE projects SET status = $2, completed = $3, updated_at = NOW() WHERE id = $1 RETURNING *",
        [parts[1], payload.status, payload.status === "completed"],
      );
      if (!result.rowCount) {
        sendJson(res, 404, { error: "Không tìm thấy dự án" });
        return;
      }
      const project = toApiProject(result.rows[0]);
      await logAudit({ actor, action: "update", entityType: "project", entityId: parts[1], projectId: parts[1],
        details: withAuditDiff({ name: project.name, projectCode: project.projectCode }, beforeProject, project), req });
      const justCompleted = project.completed && !beforeProject?.completed;
      appendEvent(justCompleted ? "project.completed" : "project.updated", project.id);
      if (justCompleted) autoNotifyProjectEvent("project.completed", project);
      sendJson(res, 200, project);
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts.length === 2 && req.method === "PUT") {
      const payload = await readJson(req);
      const error = validateProject(payload);
      if (error) {
        sendJson(res, 400, { error });
        return;
      }
      const beforeProject = await auditSnapshot("projects", parts[1], toApiProject);
      const project = await updateProject(parts[1], payload, actor);
      if (project) {
        await logAudit({
          actor,
          action: "update",
          entityType: "project",
          entityId: parts[1],
          projectId: parts[1],
          details: withAuditDiff({ name: project.name, projectCode: project.projectCode }, beforeProject, project),
          req,
        });
      }
      sendJson(res, project ? 200 : 404, project || { error: "Không tìm thấy dự án" });
      return;
    }

    if (parts[0] === "projects" && parts[1] && parts.length === 2 && req.method === "DELETE") {
      const payload = await readJson(req);
      const reason = requireReason(payload, "xóa dự án");
      const deleted = await deleteProject(parts[1]);
      if (deleted) {
        await logAudit({
          actor,
          action: "delete",
          entityType: "project",
          entityId: parts[1],
          projectId: parts[1],
          details: {
            before: {
              id: deleted.id,
              name: deleted.name,
              projectCode: deleted.projectCode,
              manager: deleted.manager,
              investor: deleted.investor,
              leader: deleted.leader,
              status: deleted.status,
              progress: deleted.progress,
              startDate: deleted.startDate,
              endDate: deleted.endDate,
            },
            reason,
          },
          req,
        });
        res.writeHead(204);
        res.end();
        return;
      }
      sendJson(res, 404, { error: "Không tìm thấy dự án" });
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  } catch (error) {
    sendJson(res, error.statusCode || 500, { error: error.message, ...(error.details ? { details: error.details } : {}) });
  }
}

const server = http.createServer(handleRequest);

async function fetchHcnsAutoProjectSource() {
  async function readPage(endpoint, key, params) {
    const url = new URL(endpoint);
    Object.entries(params).forEach(([name, value]) => url.searchParams.set(name, String(value)));
    const response = await fetch(url, { headers: { "X-API-Key": key }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw Object.assign(new Error(`Đồng bộ dự án HCNS: HTTP ${response.status}`), { statusCode: response.status });
    return response.json();
  }
  let catalog = [];
  let source = "project-requests+checkin-attendance";
  if (hcnsProjectRequestApiUrl) {
    try {
      catalog = (await fetchAllPages(page => readPage(hcnsProjectRequestApiUrl, hcnsProjectRequestApiKey,
        { page, limit: 500, status: "approved" }))).map(normalizeHcnsProjectRequest);
    } catch (error) {
      if (![404, 405].includes(error.statusCode)) throw error;
      source = "checkin-attendance (project-requests unavailable)";
    }
  }
  const to = todayInVietnam();
  const from = new Date(`${to}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 30);
  const attendance = (await fetchAllPages(page => readPage(checkinApiUrl, checkinApiKey,
    { page, limit: 500, from: from.toISOString().slice(0, 10), to }))).map(normalizeApiAttendanceRow);
  return { catalog, attendance, source };
}

const hcnsAutoProjects = createHcnsProjectSync({ pool, fetchSource: fetchHcnsAutoProjectSource,
  ensureDefaults: ensureProjectOperationalDefaults, today: todayInVietnam });
async function runHcnsAutoProjects() {
  try {
    const result = await hcnsAutoProjects.run();
    console.log("hcns-auto-project-sync", JSON.stringify(result));
  } catch (error) {
    console.error("hcns-auto-project-sync failed:", error.message);
  }
}

initDatabaseWithRetry()
  .then(() => {
    server.listen(port, host, () => {
      console.log(`project-service listening on ${host}:${port}`);
    });
    if (checkinApiKey) {
      scheduleDailyHcnsSync(runHcnsAutoProjects);
    }
    // Quét deadline + danh hiệu khảo sát: chạy sau 20s khởi động rồi lặp mỗi 6 giờ.
    setTimeout(() => {
      scanDeadlines();
      scanSurveyChampion();
      setInterval(scanDeadlines, 6 * 60 * 60 * 1000);
      setInterval(scanSurveyChampion, 6 * 60 * 60 * 1000);
    }, 20000);
  })
  .catch((error) => {
    console.error("project-service failed to initialize database", error);
    process.exit(1);
  });

// Một promise bị bỏ quên (vd lịch quét chạy nền) không được kéo sập toàn bộ API:
// ghi log để còn điều tra, tiến trình tiếp tục phục vụ.
process.on("unhandledRejection", (reason) => {
  console.error("[project-service] unhandledRejection:", reason instanceof Error ? reason.stack : reason);
});

process.on("SIGTERM", async () => {
  server.close();
  await pool.end();
  process.exit(0);
});
