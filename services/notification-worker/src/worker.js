const fs = require("fs");
const http = require("http");
const https = require("https");

const eventLogPath = process.env.EVENT_LOG_PATH || "/tmp/project-events.log";
const projectServiceUrl = process.env.PROJECT_SERVICE_URL || "http://project-service:3000";
const workerToken = String(process.env.INTERNAL_WORKER_TOKEN || "");
if (!workerToken) throw new Error("INTERNAL_WORKER_TOKEN là bắt buộc.");
const eventPollIntervalMs = Number(process.env.EVENT_POLL_INTERVAL_MS || 3000);
const operationsScanIntervalMs = Number(process.env.OPERATIONS_SCAN_INTERVAL_MS || 60 * 1000);
const eventScanDebounceMs = Number(process.env.EVENT_SCAN_DEBOUNCE_MS || 10000);

let cursor = 0;
let pendingEventScan = null;
let scanInFlight = false;

function postJson(pathname) {
  return new Promise((resolve, reject) => {
    const url = new URL(pathname, projectServiceUrl);
    const client = url.protocol === "https:" ? https : http;
    const req = client.request(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": "2",
        "x-worker-token": workerToken,
      },
      timeout: 15000,
    }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => {
        let payload = {};
        try {
          payload = body ? JSON.parse(body) : {};
        } catch {
          payload = { raw: body };
        }
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(payload);
          return;
        }
        const error = new Error(payload.error || `HTTP ${res.statusCode}`);
        error.statusCode = res.statusCode;
        reject(error);
      });
    });
    req.on("timeout", () => req.destroy(new Error("request timeout")));
    req.on("error", reject);
    req.end("{}");
  });
}

async function runOperationsScan(reason) {
  if (scanInFlight) return;
  scanInFlight = true;
  try {
    const result = await postJson("/internal/operations/scan");
    const stats = result.notificationStats || {};
    console.log(
      `[notification-worker] operations scan ${reason}: ${result.totals?.all || 0} items (${result.totals?.high || 0} high, ${result.totals?.medium || 0} medium), notifications notifiable=${stats.notifiableAlerts || 0}, urgent=${stats.urgentAlerts || 0}, medium=${stats.mediumAlerts || 0}, created=${stats.created || 0}, skipped=${stats.skipped || 0}, recipients=${stats.recipients || 0}`,
    );
    const workItems = result.workItems || {};
    const materialized = workItems.materialized || {};
    const reminders = workItems.reminders || {};
    console.log(
      `[notification-worker] work-items scan ${reason}: reports created=${materialized.created || 0}, skipped=${materialized.skipped || 0}; reminders created=${reminders.created || 0}, skipped=${reminders.skipped || 0}, recipients=${reminders.recipients || 0}`,
    );
  } catch (error) {
    console.warn(`[notification-worker] operations scan failed: ${error.message}`);
  } finally {
    scanInFlight = false;
  }
}

function scheduleEventScan() {
  if (pendingEventScan) clearTimeout(pendingEventScan);
  pendingEventScan = setTimeout(() => {
    pendingEventScan = null;
    runOperationsScan("event");
  }, eventScanDebounceMs);
}

function processEvent(event) {
  console.log(`[notification-worker] received ${event.type} for ${event.projectId}`);
  scheduleEventScan();
}

function readNewEvents() {
  fs.stat(eventLogPath, (statError, stat) => {
    if (statError) return;
    if (stat.size < cursor) cursor = 0;
    if (stat.size <= cursor) return;

    const stream = fs.createReadStream(eventLogPath, {
      start: cursor,
      end: stat.size - 1,
      encoding: "utf8",
    });

    let chunk = "";
    stream.on("data", (data) => {
      chunk += data;
    });
    stream.on("end", () => {
      cursor = stat.size;
      chunk.split("\n").filter(Boolean).forEach((line) => {
        try {
          processEvent(JSON.parse(line));
        } catch (error) {
          console.error(`[notification-worker] invalid event: ${error.message}`);
        }
      });
    });
    stream.on("error", (error) => {
      console.warn(`[notification-worker] cannot read event log: ${error.message}`);
    });
  });
}

console.log(`[notification-worker] started; project-service=${projectServiceUrl}`);
setInterval(readNewEvents, eventPollIntervalMs);
setTimeout(() => runOperationsScan("startup"), 15000);
setInterval(() => runOperationsScan("schedule"), operationsScanIntervalMs);
