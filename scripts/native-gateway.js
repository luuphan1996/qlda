const fs = require("fs");
const http = require("http");
const https = require("https");
const os = require("os");
const path = require("path");
const zlib = require("zlib");

const rootDir = path.resolve(__dirname, "..");
const webRoot = path.join(rootDir, "services", "web-admin", "src");
const certDir = path.join(rootDir, "access", "gateway", "certs");

const httpPort = Number(process.env.NATIVE_HTTP_PORT || 18080);
const httpsPort = Number(process.env.NATIVE_HTTPS_PORT || 18443);
const publicHttpsPort = process.env.NATIVE_PUBLIC_HTTPS_PORT || "";
const redirectHttpToHttps = process.env.NATIVE_REDIRECT_HTTP_TO_HTTPS !== "false";
const projectTarget = new URL(process.env.PROJECT_SERVICE_URL || "http://127.0.0.1:13000");
const identityTarget = new URL(process.env.IDENTITY_SERVICE_URL || "http://127.0.0.1:13001");
const localInterfaceAddresses = new Set(Object.values(os.networkInterfaces())
  .flat()
  .filter(Boolean)
  .map((item) => String(item.address || "").toLowerCase()));
const trustedProxyAddresses = new Set(String(process.env.NATIVE_TRUSTED_PROXY_ADDRESSES || "10.10.10.1")
  .split(",")
  .map((item) => item.trim().toLowerCase())
  .filter(Boolean));

// Giới hạn tần suất các endpoint xác thực nhạy cảm (đăng nhập, khôi phục mật
// khẩu) ngay tại gateway, trước khi chuyển tiếp tới identity-service.
const GATEWAY_AUTH_RATE_WINDOW_MS = Number(process.env.NATIVE_GATEWAY_AUTH_RATE_WINDOW_MS || 60 * 1000);
// Nhiều nhân sự có thể dùng chung một IP văn phòng (NAT) và đăng nhập cùng lúc đầu ca.
const GATEWAY_AUTH_RATE_MAX = Number(process.env.NATIVE_GATEWAY_AUTH_RATE_MAX || 60);
const GATEWAY_AUTH_RATE_MAX_KEYS = Number(process.env.NATIVE_GATEWAY_AUTH_RATE_MAX_KEYS || 10_000);

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
  ".cer": "application/x-x509-ca-cert",
  ".crt": "application/x-x509-ca-cert",
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, withSecurityHeaders(headers));
  res.end(body);
}

function withSecurityHeaders(headers = {}) {
  return {
    ...headers,
    "x-frame-options": "SAMEORIGIN",
    "x-content-type-options": "nosniff",
    "strict-transport-security": "max-age=31536000; includeSubDomains",
    "referrer-policy": "no-referrer",
    "permissions-policy": "camera=(self), microphone=(), geolocation=()",
    "content-security-policy": "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://cloudflareinsights.com https://*.cloudflareinsights.com; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
    "cache-control": headers["cache-control"] || "no-store, no-cache, must-revalidate",
  };
}

const sensitiveQueryKey = /^(?:user(?:name)?|password|pass|passwd|pwd|token|access_token|refresh_token)$/i;

function sanitizeRequestUrl(requestUrl) {
  const sanitized = new URL(requestUrl.toString());
  let changed = false;
  [...sanitized.searchParams.keys()].forEach((key) => {
    if (!sensitiveQueryKey.test(key)) return;
    sanitized.searchParams.delete(key);
    changed = true;
  });
  return { sanitized, changed };
}

const spaRoutePrefix = "/qlda";

// SPA fallback hẹp: chỉ đúng /qlda, /qlda/ và /qlda/<một đoạn mã> (cho phép
// dấu / cuối). Trả về đường dẫn index.html khi hợp lệ, ngược lại chuỗi rỗng.
// Không áp dụng cho method khác GET/HEAD để POST/PUT không bao giờ nhận HTML.
function spaFallbackPath(req, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") return "";
  if (pathname !== spaRoutePrefix && !pathname.startsWith(`${spaRoutePrefix}/`)) return "";
  // URL parser của Node đã chuẩn hoá các đoạn "."/".." (kể cả dạng %2e) trước
  // khi ta kiểm tra pathname; soi thêm raw URL để không fallback cho chúng.
  const rawPath = String(req.url || "").split("?")[0];
  try {
    for (const rawSegment of rawPath.split("/")) {
      if (!rawSegment) continue;
      const decodedRaw = decodeURIComponent(rawSegment);
      if (decodedRaw === "." || decodedRaw === "..") return "";
    }
  } catch (_) {
    return "";
  }
  let remainder = pathname.slice(spaRoutePrefix.length);
  if (remainder === "" || remainder === "/") return path.join(webRoot, "index.html");
  if (!remainder.startsWith("/")) return "";
  remainder = remainder.slice(1);
  if (remainder.endsWith("/")) remainder = remainder.slice(0, -1);
  if (!remainder || remainder.includes("/")) return "";
  let segment;
  try {
    segment = decodeURIComponent(remainder);
  } catch (_) {
    return "";
  }
  if (!segment || segment === "." || segment === "..") return "";
  // Mã dự án có thể là Unicode, nhưng không chấp nhận slash/backslash,
  // NUL hoặc ký tự điều khiển sau khi giải mã.
  if (/[/\\\x00-\x1f\x7f]/.test(segment)) return "";
  return path.join(webRoot, "index.html");
}

function isLoopbackAddress(address = "") {
  const value = String(address || "").trim().toLowerCase();
  return value === "127.0.0.1" || value === "::1" || value === "::ffff:127.0.0.1";
}

function isLocalMachineAddress(address = "") {
  const value = String(address || "").trim().toLowerCase();
  const unwrapped = value.startsWith("::ffff:") ? value.slice(7) : value;
  return isLoopbackAddress(value)
    || localInterfaceAddresses.has(value)
    || localInterfaceAddresses.has(unwrapped)
    || trustedProxyAddresses.has(value)
    || trustedProxyAddresses.has(unwrapped);
}

function trustedCloudflareVisitor(req) {
  // cloudflared chạy cùng máy và có thể kết nối gateway qua loopback hoặc IP
  // LAN của chính máy. Không tin header Cloudflare từ máy khác trong mạng.
  if (!isLocalMachineAddress(req.socket?.remoteAddress) || !String(req.headers["cf-ray"] || "").trim()) return null;
  try {
    const visitor = JSON.parse(String(req.headers["cf-visitor"] || "{}"));
    return String(visitor.scheme || "").toLowerCase() === "https" ? visitor : null;
  } catch (_) {
    return null;
  }
}

function forwardedRequestMeta(req) {
  const cloudflareVisitor = trustedCloudflareVisitor(req);
  if (req.socket?.encrypted || cloudflareVisitor) {
    return {
      proto: "https",
      clientIp: cloudflareVisitor
        ? String(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim()
        : String(req.socket?.remoteAddress || ""),
    };
  }
  return {
    proto: "http",
    clientIp: String(req.socket?.remoteAddress || ""),
  };
}

function isAuthRateLimitedRoute(pathname = "", method = "") {
  if (method !== "POST") return false;
  return pathname === "/api/identity/login"
    || pathname === "/api/identity/recovery"
    || String(pathname).startsWith("/api/identity/recovery/");
}

// Bộ giới hạn tần suất thuần trong RAM, khoá theo IP client (đã lấy đúng theo
// logic tin cậy Cloudflare ở forwardedRequestMeta), dễ kiểm thử bằng đồng hồ giả.
function createGatewayAuthLimiter(options = {}) {
  const nowFn = typeof options.now === "function" ? options.now : () => Date.now();
  const windowMs = Number(options.windowMs || GATEWAY_AUTH_RATE_WINDOW_MS);
  const max = Number(options.max || GATEWAY_AUTH_RATE_MAX);
  const maxKeys = Number(options.maxKeys || GATEWAY_AUTH_RATE_MAX_KEYS);
  const buckets = new Map();

  function prune(now = nowFn()) {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
    // Map giữ thứ tự chèn: xoá key cũ nhất khi vượt trần, tránh phình RAM.
    while (buckets.size > maxKeys) buckets.delete(buckets.keys().next().value);
  }

  // Trả null nếu được phép, hoặc số giây Retry-After nếu vượt hạn mức.
  function hit(key, now = nowFn()) {
    prune(now);
    const keyText = String(key || "unknown");
    let bucket = buckets.get(keyText);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
    }
    bucket.count += 1;
    // Đưa key vừa chạm xuống cuối Map để bước xoá key cũ nhất không xoá nhầm
    // bộ đếm đang dùng (tránh né hạn mức bằng cách làm ngập key).
    buckets.delete(keyText);
    buckets.set(keyText, bucket);
    prune(now);
    if (bucket.count <= max) return null;
    return Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  }

  return { hit, prune, size: () => buckets.size };
}

const gatewayAuthLimiter = createGatewayAuthLimiter();

function proxy(req, res, target, rewritePath) {
  const targetUrl = new URL(rewritePath, target);
  const forwarded = forwardedRequestMeta(req);
  const options = {
    protocol: targetUrl.protocol,
    hostname: targetUrl.hostname,
    port: targetUrl.port,
    method: req.method,
    path: `${targetUrl.pathname}${targetUrl.search}`,
    headers: {
      ...req.headers,
      host: targetUrl.host,
      "x-forwarded-for": forwarded.clientIp,
      "x-forwarded-proto": forwarded.proto,
    },
  };

  const upstream = http.request(options, (upstreamRes) => {
    res.writeHead(upstreamRes.statusCode || 502, withSecurityHeaders(upstreamRes.headers));
    upstreamRes.pipe(res);
  });

  upstream.on("error", (error) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    send(res, 502, JSON.stringify({ error: `Gateway error: ${error.message}` }), {
      "content-type": "application/json; charset=utf-8",
    });
  });

  // Khi client ngắt (ví dụ đóng tab đang mở SSE) thì hủy luôn kết nối upstream
  // để project-service dọn client khỏi danh sách stream, tránh rò kết nối.
  res.on("close", () => upstream.destroy());

  req.pipe(upstream);
}

function serveFile(req, res) {
  let requestUrl;
  try {
    requestUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  } catch (_) {
    return send(res, 400, "Bad request");
  }
  const safeRequest = sanitizeRequestUrl(requestUrl);
  if (safeRequest.changed) {
    const search = safeRequest.sanitized.searchParams.toString();
    return send(res, 303, "", {
      location: `${safeRequest.sanitized.pathname}${search ? `?${search}` : ""}`,
    });
  }

  if (requestUrl.pathname === "/health") {
    return send(res, 200, "ok\n", { "content-type": "text/plain; charset=utf-8" });
  }

  if (requestUrl.pathname === "/ql-da-local-ca.cer") {
    return servePath(req, res, path.join(certDir, "root-ca.cer"), "ql-da-local-ca.cer");
  }
  if (requestUrl.pathname === "/ql-da-local-ca.crt") {
    return servePath(req, res, path.join(certDir, "root-ca.crt"), "ql-da-local-ca.crt");
  }

  if (isAuthRateLimitedRoute(requestUrl.pathname, req.method)) {
    const retryAfter = gatewayAuthLimiter.hit(forwardedRequestMeta(req).clientIp);
    if (retryAfter !== null) {
      return send(res, 429, JSON.stringify({ error: "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút." }), {
        "content-type": "application/json; charset=utf-8",
        "retry-after": String(retryAfter),
      });
    }
  }

  if (requestUrl.pathname === "/api/project-health") {
    return proxy(req, res, projectTarget, "/health");
  }
  if (requestUrl.pathname === "/api/projects" || requestUrl.pathname.startsWith("/api/projects/")) {
    return proxy(req, res, projectTarget, requestUrl.pathname.replace(/^\/api/, "") + requestUrl.search);
  }
  if (requestUrl.pathname === "/api/notify" || requestUrl.pathname.startsWith("/api/notify/")) {
    return proxy(req, res, projectTarget, requestUrl.pathname.replace(/^\/api\/notify/, "/notifications") + requestUrl.search);
  }
  if (requestUrl.pathname === "/api/identity" || requestUrl.pathname.startsWith("/api/identity/")) {
    return proxy(req, res, identityTarget, requestUrl.pathname.replace(/^\/api\/identity/, "") + requestUrl.search);
  }

  let relative;
  try {
    relative = decodeURIComponent(requestUrl.pathname === "/" ? "/index.html" : requestUrl.pathname);
  } catch (_) {
    return send(res, 400, "Bad request");
  }
  if (relative.includes("\0")) return send(res, 400, "Bad request");
  const spaIndexPath = spaFallbackPath(req, requestUrl.pathname);
  const filePath = path.normalize(path.join(webRoot, relative));
  if (filePath !== webRoot && !filePath.startsWith(`${webRoot}${path.sep}`)) {
    return send(res, 403, "Forbidden");
  }
  servePath(req, res, filePath, "", spaIndexPath);
}

function servePath(req, res, filePath, downloadName = "", fallbackFilePath = "") {
  fs.stat(filePath, (statError, stat) => {
    if (statError || !stat.isFile()) {
      // Chỉ các route SPA hợp lệ mới có fallbackFilePath; static/API không bị đổi.
      if (fallbackFilePath) return servePath(req, res, fallbackFilePath);
      return send(res, 404, "Not found");
    }

    const extension = path.extname(filePath).toLowerCase();
    const compressible = new Set([".html", ".js", ".css", ".json", ".svg", ".cer", ".crt"]);
    const acceptedEncoding = String(req.headers["accept-encoding"] || "");
    const encoding = !downloadName && compressible.has(extension) && stat.size >= 1024
      ? (acceptedEncoding.includes("br") ? "br" : acceptedEncoding.includes("gzip") ? "gzip" : "")
      : "";
    const etag = `W/\"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}\"`;
    const isHtml = extension === ".html";
    const headers = {
      "content-type": contentTypes[extension] || "application/octet-stream",
      "cache-control": downloadName
        ? "no-store"
        : isHtml
          ? "no-cache, no-store, must-revalidate"
        // Tài nguyên hiện chưa gắn content hash ổn định; cache ngắn để tăng tốc
        // điều hướng nhưng vẫn nhận bản deploy mới trong tối đa 5 phút.
        : "public, max-age=300, stale-while-revalidate=3600",
      etag,
      "last-modified": stat.mtime.toUTCString(),
    };
    if (!encoding) headers["content-length"] = stat.size;
    if (encoding) {
      headers["content-encoding"] = encoding;
      headers.vary = "Accept-Encoding";
    }
    if (downloadName) {
      headers["content-disposition"] = `attachment; filename=${downloadName}`;
    }
    if (!downloadName && req.headers["if-none-match"] === etag) {
      const notModifiedHeaders = { ...headers };
      delete notModifiedHeaders["content-length"];
      res.writeHead(304, withSecurityHeaders(notModifiedHeaders));
      res.end();
      return;
    }
    res.writeHead(200, withSecurityHeaders(headers));
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    const source = fs.createReadStream(filePath);
    if (encoding === "br") source.pipe(zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } })).pipe(res);
    else if (encoding === "gzip") source.pipe(zlib.createGzip({ level: 6 })).pipe(res);
    else source.pipe(res);
  });
}

function redirectToHttps(req, res, requestUrl) {
  const host = String(req.headers.host || `localhost:${httpsPort}`).replace(/:\d+$/, "");
  const portSuffix = publicHttpsPort && publicHttpsPort !== "443" ? `:${publicHttpsPort}` : "";
  const safeRequest = sanitizeRequestUrl(requestUrl);
  const search = safeRequest.sanitized.searchParams.toString();
  const location = `https://${host}${portSuffix}${safeRequest.sanitized.pathname}${search ? `?${search}` : ""}`;
  res.writeHead(safeRequest.changed ? 303 : 301, withSecurityHeaders({ location }));
  res.end();
}

http.createServer((req, res) => {
  let requestUrl;
  try {
    requestUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  } catch (_) {
    return send(res, 400, "Bad request");
  }
  if (redirectHttpToHttps && requestUrl.pathname !== "/health") return redirectToHttps(req, res, requestUrl);
  return serveFile(req, res);
}).listen(httpPort, "0.0.0.0", () => {
  console.log(`[native-gateway] HTTP listening on ${httpPort}`);
});

const keyPath = path.join(certDir, "server.key");
const certPath = path.join(certDir, "server.crt");
if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
  https.createServer({
    key: fs.readFileSync(keyPath),
    cert: fs.readFileSync(certPath),
  }, serveFile).listen(httpsPort, "0.0.0.0", () => {
    console.log(`[native-gateway] HTTPS listening on ${httpsPort}`);
  });
} else {
  console.warn("[native-gateway] HTTPS disabled: certificate files not found");
}

// Dọn bộ đếm giới hạn tần suất định kỳ, kể cả khi không có request nào.
setInterval(() => gatewayAuthLimiter.prune(), 60_000).unref();
