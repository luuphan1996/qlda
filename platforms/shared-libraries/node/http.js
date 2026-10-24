const DEFAULT_MAX_JSON_BODY_BYTES = Number(process.env.MAX_JSON_BODY_BYTES || 16 * 1024 * 1024);
const { randomUUID } = require("node:crypto");

function defaultErrorCode(statusCode) {
  if (statusCode === 400) return "VALIDATION_ERROR";
  if (statusCode === 401) return "UNAUTHENTICATED";
  if (statusCode === 403) return "FORBIDDEN";
  if (statusCode === 404) return "NOT_FOUND";
  if (statusCode === 409) return "CONFLICT";
  if (statusCode === 413) return "PAYLOAD_TOO_LARGE";
  if (statusCode === 429) return "RATE_LIMITED";
  return statusCode >= 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR";
}

function normalizeErrorPayload(res, statusCode, payload) {
  if (statusCode < 400 || !payload || typeof payload !== "object" || Array.isArray(payload)) return payload;
  const message = String(payload.message || payload.error || "Yêu cầu không thành công");
  const correlationId = String(
    payload.correlationId
    || res.getHeader?.("x-correlation-id")
    || res.getHeader?.("x-client-request-id")
    || randomUUID(),
  );
  res.setHeader?.("x-correlation-id", correlationId);
  return {
    ...payload,
    error: String(payload.error || message),
    code: String(payload.code || defaultErrorCode(statusCode)),
    message,
    fieldErrors: payload.fieldErrors && typeof payload.fieldErrors === "object" ? payload.fieldErrors : {},
    correlationId,
  };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(normalizeErrorPayload(res, statusCode, payload));
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function payloadTooLargeError(limitBytes) {
  const error = new Error(`Dữ liệu gửi lên vượt quá ${Math.round(limitBytes / 1024 / 1024)}MB.`);
  error.statusCode = 413;
  return error;
}

function readJson(req, { limitBytes = DEFAULT_MAX_JSON_BODY_BYTES } = {}) {
  return new Promise((resolve, reject) => {
    const declaredLength = Number(req.headers["content-length"] || 0);
    // Vượt hạn mức thì KHÔNG destroy socket: nginx sẽ hiểu là upstream chết và
    // trả 502 thay vì 413. Thay vào đó vẫn rút hết stream rồi trả lỗi sạch.
    let oversize = Number.isFinite(declaredLength) && declaredLength > limitBytes;
    const chunks = [];
    let receivedBytes = 0;

    req.on("data", (chunk) => {
      if (oversize) return;
      receivedBytes += chunk.length;
      if (receivedBytes > limitBytes) {
        oversize = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (oversize) {
        reject(payloadTooLargeError(limitBytes));
        return;
      }
      if (!receivedBytes) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        const error = new Error("JSON không hợp lệ");
        error.statusCode = 400;
        reject(error);
      }
    });

    req.on("aborted", () => {
      const error = new Error("Kết nối bị ngắt khi đang tải dữ liệu lên.");
      error.statusCode = 400;
      reject(error);
    });
    req.on("error", reject);
  });
}

module.exports = {
  readJson,
  sendJson,
  normalizeErrorPayload,
  DEFAULT_MAX_JSON_BODY_BYTES,
};
