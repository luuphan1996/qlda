const { accountStartupStep } = require("./account-startup");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { randomBytes, randomUUID, scrypt: scryptCallback, timingSafeEqual } = require("crypto");
const { promisify } = require("util");
const { Pool } = require("pg");
const { readJson, sendJson } = require("../../../platforms/shared-libraries/node/http");
const businessPermissions = require("../../../platforms/shared-libraries/node/business-user-permissions");
const { createBusinessAccessService } = require("./business-user-access");
const { createRecovery, configuration: recoveryConfiguration } = require("./recovery");
const recoveryConfigPath = process.env.EMAIL_CONFIG_PATH || path.resolve(__dirname, "../../../.native/email-recovery.credentials.json");
const recoveryEnv = fs.existsSync(recoveryConfigPath) ? { ...process.env, ...JSON.parse(fs.readFileSync(recoveryConfigPath, "utf8")) } : process.env;
const permissionCatalog = require("../../web-admin/src/permission-matrix");

const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || "0.0.0.0";
const databaseRetryLimit = Number(process.env.DATABASE_RETRY_LIMIT || 30);
const databaseRetryDelayMs = Number(process.env.DATABASE_RETRY_DELAY_MS || 1000);
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const SESSION_TTL_DAYS = Number(process.env.SESSION_TTL_DAYS || 1);
const LOGIN_RATE_LIMIT_WINDOW_MS = Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);
const LOGIN_RATE_LIMIT_MAX = Number(process.env.LOGIN_RATE_LIMIT_MAX || 8);
// Chống dò mật khẩu theo TÀI KHOẢN (không phụ thuộc IP) và theo IP (không phụ
// thuộc username). Tách khỏi bộ đếm IP:username ở trên để kẻ tấn công đổi IP
// hoặc đổi username vẫn bị chặn.
const LOGIN_USER_FAILURE_MAX = Number(process.env.LOGIN_USER_FAILURE_MAX || 10);
// Cao hơn ngưỡng tài khoản vì cả văn phòng có thể dùng chung một IP (NAT).
const LOGIN_IP_FAILURE_MAX = Number(process.env.LOGIN_IP_FAILURE_MAX || 50);
const LOGIN_LOCK_MS = Number(process.env.LOGIN_LOCK_MS || 15 * 60 * 1000);
const SESSION_CLEANUP_INTERVAL_MS = Number(process.env.SESSION_CLEANUP_INTERVAL_MS || 60 * 60 * 1000);
const ADMIN_BOOTSTRAP_PASSWORD = String(process.env.ADMIN_PASSWORD || "");
// Mật khẩu mặc định dùng khi reset toàn bộ user (trừ admin). Sau khi đăng
// nhập lần đầu bằng mật khẩu này, user bắt buộc phải đổi (must_change_password).
const DEFAULT_USER_PASSWORD = String(process.env.DEFAULT_USER_PASSWORD || "");
// Độ dài mật khẩu tối thiểu, dùng chung cho tạo user và tự đổi mật khẩu.
const PASSWORD_MIN_LENGTH = Number(process.env.PASSWORD_MIN_LENGTH || 6);

// Danh sách chặn cứng. Cần thiết vì luật "hoa + thường + số + ký tự đặc biệt"
// KHÔNG đủ: `Admin@123456` thỏa mọi luật độ phức tạp nhưng vẫn là một trong
// những mật khẩu bị thử đầu tiên. So sánh sau khi hạ chữ thường và bỏ khoảng trắng.
const COMMON_PASSWORDS = new Set([
  "123456", "1234567", "12345678", "123456789", "1234567890", "123456a@", "123456789a@",
  "password", "password1", "passw0rd", "p@ssw0rd", "qwerty", "qwerty123", "abc123", "111111",
  "admin", "admin123", "admin@123", "admin@1234", "admin@12345", "admin@123456", "administrator",
  "tkda", "tkda123", "tkda@123", "tkda@1234", "tkda@12345", "matkhau", "matkhau123", "matkhau@123",
  "iloveyou", "welcome", "letmein", "monkey", "dragon", "sunshine", "princess", "football",
]);

const scrypt = promisify(scryptCallback);
const recovery = createRecovery({ pool, hashPassword, verifyPassword, passwordPolicyError, config: recoveryConfiguration(recoveryEnv) });
const loginAttempts = new Map();
const MAX_LOGIN_RATE_BUCKETS = 10_000;
const avatarDir = process.env.AVATAR_DIR
  || path.resolve(__dirname, "../../..", "access", "uploads", "avatars");
try {
  fs.mkdirSync(avatarDir, { recursive: true });
} catch (error) {
  console.warn(`[identity-service] cannot create avatar dir: ${error.message}`);
}

const roleGroups = [
  {
    // Vai kỹ thuật: quản trị tài khoản, sao lưu/phục hồi và nhật ký kiểm toán.
    // Cố ý KHÔNG có bất kỳ quyền cost:/project:/staff: nào — người giữ vai này
    // không được duyệt hay sửa dữ liệu tài chính, dự án.
    key: "system-admin",
    name: "Admin hệ thống",
    description: "Quản trị kỹ thuật hệ thống: tài khoản, sao lưu/phục hồi và nhật ký kiểm toán.",
    permissions: ["user:manage", "user:read", "system:backup", "system:restore", "audit-log:read"],
  },
  {
    key: "department-leadership",
    name: "Ban lãnh đạo bộ phận",
    description: "Trưởng phòng/phó phòng, theo dõi toàn bộ danh mục dự án.",
    permissions: ["project:read:any", "project:create", "project:update:any", "project:delete", "milestone:manage:any", "checklist:override:any", "leader:lock", "attendance:approve", "attendance:review:any", "cost:approve", "handbook:manage", "work-item:create:any", "work-item:manage:any", "user:read", "report:read"],
  },
  {
    key: "project-manager",
    name: "Quản lý dự án",
    description: "Quản lý kế hoạch, tiến độ và nguồn lực dự án.",
    // user:manage:subordinate — PM tự tạo/sửa được tài khoản Leader và Support cho
    // dự án mình chạy, không phải chờ Admin. Cố ý KHÔNG phải "user:manage": PM
    // không được đụng tới Admin, Ban lãnh đạo hay PM khác (xem MANAGEABLE_BY_PM).
    permissions: ["project:read:own", "project:create", "project:update:own", "staff:manage:own", "task:manage:own", "milestone:manage:own", "checklist:override:own", "attendance:update:own", "attendance:approve:own", "attendance:review:own", "asset:receive", "cost:submit", "cost:approve:own", "work-item:create:own", "work-item:receive:assigned", "work-item:complete:assigned", "report:read:own", "user:manage:subordinate"],
  },
  {
    key: "project-leader",
    name: "Leader dự án",
    description: "Điều phối công việc triển khai trong phạm vi dự án được giao.",
    permissions: ["project:read:assigned", "task:manage:assigned", "attendance:update:assigned", "asset:receive", "cost:submit", "work-item:receive:assigned", "work-item:complete:assigned"],
  },
  {
    key: "project-support",
    name: "Support dự án",
    description: "Cập nhật công việc, chấm công và hồ sơ thực hiện theo phân công dự án.",
    permissions: ["project:read:assigned", "task:update:assigned", "attendance:update:assigned", "cost:submit", "work-item:receive:assigned", "work-item:complete:assigned"],
  },
  {
    // Vai nghiệp vụ (chị Nguyễn Thị Hồng Hạnh): giữ quyền dự án/chi phí nhưng
    // KHÔNG còn user:manage. Chỉ thêm user:read để xem danh sách/thành viên;
    // mọi thao tác tạo/sửa/xoá/đặt lại mật khẩu thuộc về system-admin.
    key: "project-admin",
    name: "Admin dự án",
    description: "Thiết lập dữ liệu, thành viên và cấu hình vận hành dự án.",
    permissions: ["project:read:any", "project:create", "project:update:any", "project:delete", "staff:manage:any", "task:manage:any", "milestone:manage:any", "checklist:override:any", "leader:lock", "attendance:update:any", "attendance:approve", "attendance:review:any", "asset:manage", "asset:receive", "cost:approve", "handbook:manage", "work-item:create:any", "work-item:manage:any", "user:read", "report:read"],
  },
];

// Quyền nghiệp vụ bổ sung theo user + dự án: additive, KHÔNG sửa mảng permissions
// của vai và không được trộn vào isAdmin của project-service.
const businessAccess = createBusinessAccessService({ pool, roleGroups, shared: businessPermissions });

const seedUsers = [
  {
    username: "truongphong",
    password: "",
    employeeCode: "TKDA001",
    fullName: "Trưởng phòng TKDA",
    email: "truongphong@tkda.local",
    title: "Trưởng phòng",
    department: "TKDA",
    roleKey: "department-leadership",
  },
  {
    username: "phophong",
    password: "",
    employeeCode: "TKDA002",
    fullName: "Phó phòng TKDA",
    email: "phophong@tkda.local",
    title: "Phó phòng",
    department: "TKDA",
    roleKey: "department-leadership",
  },
  {
    username: "pm",
    password: "",
    employeeCode: "TKDA010",
    fullName: "Quản lý dự án",
    email: "pm@tkda.local",
    title: "Project Manager",
    department: "TKDA",
    roleKey: "project-manager",
  },
  {
    username: "leader",
    password: "",
    employeeCode: "TKDA020",
    fullName: "Leader dự án",
    email: "leader@tkda.local",
    title: "Project Leader",
    department: "TKDA",
    roleKey: "project-leader",
  },
  {
    username: "support",
    password: "",
    employeeCode: "TKDA030",
    fullName: "Support dự án",
    email: "support@tkda.local",
    title: "Project Support",
    department: "TKDA",
    roleKey: "project-support",
  },
  {
    username: "admin",
    password: ADMIN_BOOTSTRAP_PASSWORD,
    employeeCode: "TKDA999",
    fullName: "Admin hệ thống",
    email: "admin@tkda.local",
    title: "Quản trị hệ thống",
    department: "TKDA",
    // Tài khoản bootstrap là quản trị viên KỸ THUẬT. Chỉ áp dụng cho lần seed
    // đầu tiên: ON CONFLICT DO NOTHING bên dưới không đụng tới user đã tồn tại,
    // nên không tự chuyển vai/mật khẩu của tài khoản đang chạy production.
    roleKey: "system-admin",
  },
];

// Username luôn lưu ở dạng chữ thường, không khoảng trắng, để đăng nhập không
// phụ thuộc cách gõ hoa/thường của người dùng.
function normalizeUsername(value = "") {
  return String(value || "").trim().toLowerCase();
}

function isPasswordHash(value = "") {
  return String(value).startsWith("scrypt$");
}

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await scrypt(String(password || ""), salt, 64);
  return `scrypt$${salt}$${key.toString("hex")}`;
}

// Nguồn sự thật DUY NHẤT cho chính sách mật khẩu. Mọi đường đặt mật khẩu — tạo
// user, tự đổi, và admin đặt lại hộ — đều phải đi qua đây. Trả chuỗi lỗi hoặc "".
// Cố ý KHÔNG áp dụng cho /login: siết luật không được khoá người đang dùng mật
// khẩu cũ ra ngoài, họ phải đăng nhập được để còn đổi.
function passwordPolicyError(value = "") {
  const password = String(value || "").trim();
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Mật khẩu cần tối thiểu ${PASSWORD_MIN_LENGTH} ký tự.`;
  }
  // Theo yêu cầu vận hành: chỉ ràng buộc độ dài tối thiểu, KHÔNG bắt buộc
  // độ phức tạp và KHÔNG chặn danh sách mật khẩu phổ biến (mật khẩu mặc định
  // 123456 phải đặt được). COMMON_PASSWORDS giữ lại phòng khi cần bật lại.
  return "";
}

// Chỉ chấp nhận mật khẩu đã băm đúng định dạng scrypt$<salt>$<hex>. Giá trị
// lưu dạng chưa băm (di sản, nhập tay vào DB) KHÔNG được so sánh chuỗi thẳng:
// so sánh plaintext vừa không an toàn vừa cho phép đăng nhập bằng dữ liệu rò rỉ.
async function verifyPassword(password, stored) {
  const storedText = String(stored || "");
  if (!isPasswordHash(storedText)) return false;
  const parts = storedText.split("$");
  if (parts.length !== 3) return false;
  const [, salt, hash] = parts;
  if (!salt || !/^[0-9a-f]+$/i.test(hash) || hash.length % 2 !== 0) return false;
  const key = await scrypt(String(password || ""), salt, 64);
  const expected = Buffer.from(hash, "hex");
  return expected.length === key.length && timingSafeEqual(expected, key);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function requestIp(req) {
  return String(req?.headers?.["x-forwarded-for"] || req?.socket?.remoteAddress || "")
    .split(",")[0]
    .trim();
}

function loginRateKey(req, username = "") {
  return `${requestIp(req)}:${String(username || "").trim().toLowerCase()}`;
}

function pruneLoginRateBuckets(now = Date.now()) {
  for (const [key, bucket] of loginAttempts) {
    if (bucket.resetAt <= now) loginAttempts.delete(key);
  }
  while (loginAttempts.size > MAX_LOGIN_RATE_BUCKETS) {
    loginAttempts.delete(loginAttempts.keys().next().value);
  }
}

function isLoginRateLimited(req, username = "") {
  const now = Date.now();
  pruneLoginRateBuckets(now);
  const key = loginRateKey(req, username);
  const bucket = loginAttempts.get(key) || { count: 0, resetAt: now + LOGIN_RATE_LIMIT_WINDOW_MS };
  if (bucket.resetAt <= now) {
    loginAttempts.set(key, { count: 0, resetAt: now + LOGIN_RATE_LIMIT_WINDOW_MS });
    return false;
  }
  return bucket.count >= LOGIN_RATE_LIMIT_MAX;
}

function recordLoginFailure(req, username = "") {
  const now = Date.now();
  pruneLoginRateBuckets(now);
  const key = loginRateKey(req, username);
  const bucket = loginAttempts.get(key) || { count: 0, resetAt: now + LOGIN_RATE_LIMIT_WINDOW_MS };
  if (bucket.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_RATE_LIMIT_WINDOW_MS });
    return;
  }
  bucket.count += 1;
  loginAttempts.set(key, bucket);
}

function clearLoginFailures(req, username = "") {
  loginAttempts.delete(loginRateKey(req, username));
  loginThrottle.clearUser(username);
}

// Bộ đếm chống dò mật khẩu thuần (không phụ thuộc DB) để dễ kiểm thử: đếm
// riêng theo username (mọi IP) và theo IP (mọi username). Factory nhận đồng hồ
// để test tua thời gian; production dùng Date.now().
function createLoginThrottle(options = {}) {
  const nowFn = typeof options.now === "function" ? options.now : () => Date.now();
  const windowMs = Number(options.windowMs || LOGIN_RATE_LIMIT_WINDOW_MS);
  const lockMs = Number(options.lockMs || LOGIN_LOCK_MS);
  const userMax = Number(options.userMax || LOGIN_USER_FAILURE_MAX);
  const ipMax = Number(options.ipMax || LOGIN_IP_FAILURE_MAX);
  const maxKeys = Number(options.maxKeys || MAX_LOGIN_RATE_BUCKETS);
  const users = new Map();
  const ips = new Map();

  function pruneMap(map, now) {
    for (const [key, bucket] of map) {
      const expiresAt = Math.max(Number(bucket.resetAt || 0), Number(bucket.lockedUntil || 0));
      if (expiresAt <= now) map.delete(key);
    }
    // Map giữ thứ tự chèn: xoá key cũ nhất khi vượt trần, tránh phình RAM.
    while (map.size > maxKeys) map.delete(map.keys().next().value);
  }

  function prune(now = nowFn()) {
    pruneMap(users, now);
    pruneMap(ips, now);
  }

  function bump(map, key, max, now) {
    const keyText = String(key || "");
    if (!keyText) return { lockedNow: false, retryAfterMs: 0 };
    let bucket = map.get(keyText);
    if (!bucket || (bucket.resetAt <= now && bucket.lockedUntil <= now)) {
      bucket = { count: 0, resetAt: now + windowMs, lockedUntil: 0 };
    }
    bucket.count += 1;
    let lockedNow = false;
    // Không gia hạn khoá khi đang bị khoá: kẻ tấn công không thể khoá vĩnh viễn
    // tài khoản của người khác bằng cách tiếp tục gửi request.
    if (bucket.count >= max && bucket.lockedUntil <= now) {
      bucket.lockedUntil = now + lockMs;
      lockedNow = true;
    }
    // Đưa key vừa chạm xuống cuối Map để bước xoá key cũ nhất không bao giờ
    // xoá chính bộ đếm đang dùng (tránh né hạn mức bằng cách làm ngập key).
    map.delete(keyText);
    map.set(keyText, bucket);
    pruneMap(map, now);
    return { lockedNow, retryAfterMs: bucket.lockedUntil > now ? bucket.lockedUntil - now : 0 };
  }

  function check(ip, username, now = nowFn()) {
    prune(now);
    const ipBucket = ips.get(String(ip || ""));
    if (ipBucket && ipBucket.lockedUntil > now) {
      return { scope: "ip", retryAfterMs: ipBucket.lockedUntil - now };
    }
    const userBucket = users.get(String(username || "").trim().toLowerCase());
    if (userBucket && userBucket.lockedUntil > now) {
      return { scope: "account", retryAfterMs: userBucket.lockedUntil - now };
    }
    return null;
  }

  function recordFailure(ip, username, now = nowFn()) {
    const ipResult = bump(ips, ip, ipMax, now);
    const userResult = bump(users, String(username || "").trim().toLowerCase(), userMax, now);
    return {
      ipLocked: ipResult.lockedNow,
      userLocked: userResult.lockedNow,
      retryAfterMs: Math.max(ipResult.retryAfterMs, userResult.retryAfterMs),
    };
  }

  return {
    check,
    recordFailure,
    clearUser(username) {
      users.delete(String(username || "").trim().toLowerCase());
    },
    prune,
    userCount: () => users.size,
    ipCount: () => ips.size,
  };
}

const loginThrottle = createLoginThrottle();

function loginLockMessage(status = {}) {
  const minutes = Math.max(1, Math.ceil(Number(status.retryAfterMs || 0) / 60000));
  if (status.scope === "account") {
    return `Tài khoản tạm khóa do nhập sai nhiều lần. Thử lại sau ${minutes} phút hoặc dùng Quên mật khẩu.`;
  }
  return `Đăng nhập sai quá nhiều lần từ địa chỉ này. Thử lại sau ${minutes} phút.`;
}

async function cleanupExpiredSessions() {
  try {
    const result = await pool.query("DELETE FROM identity_sessions WHERE expires_at <= NOW()");
    if (result.rowCount) console.log(`[identity-service] cleaned ${result.rowCount} expired session(s)`);
  } catch (error) {
    console.warn(`[identity-service] session cleanup failed: ${error.message}`);
  }
}

function auditSessionId(token = "") {
  const text = String(token || "");
  return text ? `${text.slice(0, 8)}...${text.slice(-4)}` : "";
}

async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS identity_users (
      id UUID PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      employee_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT 'TKDA',
      role_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      phone TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_identity_users_role_key ON identity_users(role_key);
    CREATE INDEX IF NOT EXISTS idx_identity_users_status ON identity_users(status);

    ALTER TABLE identity_users ADD COLUMN IF NOT EXISTS avatar_updated_at TIMESTAMPTZ;
    ALTER TABLE identity_users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE identity_users ADD COLUMN IF NOT EXISTS profile_completed_at TIMESTAMPTZ;
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='identity_users' AND column_name='account_setup_required') THEN
        ALTER TABLE identity_users ADD COLUMN account_setup_required BOOLEAN NOT NULL DEFAULT FALSE;
        UPDATE identity_users SET account_setup_required=TRUE WHERE must_change_password=TRUE;
        ALTER TABLE identity_users ALTER COLUMN account_setup_required SET DEFAULT TRUE;
      END IF;
    END $$;

    CREATE TABLE IF NOT EXISTS identity_sessions (
      token TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES identity_users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_identity_sessions_user ON identity_sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_identity_sessions_expires_at ON identity_sessions(expires_at);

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
  `);

  // Bảng quyền nghiệp vụ bổ sung (migration 025) phải có TRƯỚC khi phục vụ request;
  // chỉ thêm bảng, không đụng user/vai đang chạy production.
  await businessPermissions.ensureBusinessSchema(pool);

  const existingAdmin = await pool.query("SELECT 1 FROM identity_users WHERE username = 'admin'");
  if (!existingAdmin.rowCount && !ADMIN_BOOTSTRAP_PASSWORD) {
    throw new Error("ADMIN_PASSWORD là bắt buộc khi khởi tạo tài khoản admin lần đầu.");
  }
  const existingSeedUsers = await pool.query("SELECT username FROM identity_users WHERE username = ANY($1::text[])", [seedUsers.map((user) => user.username)]);
  if (existingSeedUsers.rowCount < seedUsers.length && !DEFAULT_USER_PASSWORD) {
    throw new Error("DEFAULT_USER_PASSWORD là bắt buộc khi khởi tạo user mẫu lần đầu.");
  }

  for (const user of seedUsers) {
    if (user.username !== "admin") user.password = DEFAULT_USER_PASSWORD;
    const seededPassword = await hashPassword(user.password);
    await pool.query(
      `INSERT INTO identity_users (
         id, username, password, employee_code, full_name, email, title, department, role_key, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active')
       ON CONFLICT (username) DO NOTHING`,
      [
        randomUUID(),
        user.username,
        seededPassword,
        user.employeeCode,
        user.fullName,
        user.email,
        user.title,
        user.department,
        user.roleKey,
      ],
    );
  }

  const technicalAdmin = await pool.query("SELECT 1 FROM identity_users WHERE role_key='system-admin' AND status='active' LIMIT 1");
  if (!technicalAdmin.rowCount) {
    console.warn("[identity-service] Chưa có Admin hệ thống hoạt động. Người vận hành cần xác minh UUID/username và chạy scripts/tach-nhom-admin.cjs; hệ thống không tự đổi vai tài khoản đang có.");
  }

  // ── Một lần duy nhất: đưa mật khẩu của MỌI user (trừ admin) về mật khẩu
  // mặc định và bắt buộc đổi ở lần đăng nhập kế tiếp. Được canh cờ bằng bảng
  // schema_migrations nên chỉ chạy đúng một lần dù service khởi động lại nhiều
  // lần; các mật khẩu user tự đặt sau đó sẽ KHÔNG bị ghi đè.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  const RESET_MARK = "identity-reset-default-password-20260702";
  const alreadyReset = await pool.query("SELECT 1 FROM schema_migrations WHERE version = $1", [RESET_MARK]);
  if (!alreadyReset.rowCount) {
    const targets = await pool.query("SELECT id FROM identity_users WHERE username <> 'admin'");
    for (const row of targets.rows) {
      // Hash riêng cho từng user (salt khác nhau) thay vì dùng chung một hash.
      const passwordHash = await hashPassword(DEFAULT_USER_PASSWORD);
      await pool.query(
        "UPDATE identity_users SET password = $2, must_change_password = TRUE, updated_at = NOW() WHERE id = $1",
        [row.id, passwordHash],
      );
    }
    // Huỷ mọi phiên đang mở của user non-admin để họ buộc phải đăng nhập lại
    // (và bị chặn bởi bước bắt buộc đổi mật khẩu).
    await pool.query(
      "DELETE FROM identity_sessions WHERE user_id IN (SELECT id FROM identity_users WHERE username <> 'admin')",
    );
    await pool.query("INSERT INTO schema_migrations (version) VALUES ($1)", [RESET_MARK]);
    console.log(`[identity-service] reset ${targets.rowCount} non-admin password(s) to default and flagged for change`);
  }
}

async function initDatabaseWithRetry() {
  for (let attempt = 1; attempt <= databaseRetryLimit; attempt += 1) {
    try {
      await initDatabase();
      return;
    } catch (error) {
      if (attempt === databaseRetryLimit) throw error;
      console.warn(`identity database is not ready, retrying ${attempt}/${databaseRetryLimit}: ${error.message}`);
      await wait(databaseRetryDelayMs);
    }
  }
}

async function runMigrations() {
  const migrationsDir = path.resolve(__dirname, "../../..", "platforms", "migrations");
  if (!fs.existsSync(migrationsDir)) return;
  // Advisory lock và transaction gắn với phiên PostgreSQL, không gắn với pool.
  const client = await pool.connect();
  let discardClient = false;
  try {
    await client.query("SELECT pg_advisory_lock(76432026)");
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      const files = fs.readdirSync(migrationsDir).filter((file) => file.endsWith(".sql")).sort();
      for (const file of files) {
        const version = file.replace(/\.sql$/, "");
        const applied = await client.query("SELECT 1 FROM schema_migrations WHERE version = $1", [version]);
        if (applied.rowCount) continue;
        const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
        await client.query("BEGIN");
        try {
          await client.query(sql);
          await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [version]);
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        }
      }
    } finally {
      const result = await client.query("SELECT pg_advisory_unlock(76432026) AS unlocked");
      if (result.rows[0]?.unlocked !== true) throw new Error("Không nhả được khóa migration PostgreSQL");
    }
  } catch (error) {
    // Nếu trạng thái phiên không chắc chắn, đóng kết nối để PostgreSQL nhả khóa.
    discardClient = true;
    throw error;
  } finally {
    client.release(discardClient);
  }
}

function publicUser(row) {
  const role = roleGroups.find((item) => item.key === row.role_key);
  return {
    id: row.id,
    username: row.username,
    employeeCode: row.employee_code,
    fullName: row.full_name,
    email: row.email,
    emailVerified: Boolean(row.recovery_verified_email && row.recovery_verified_email === row.email),
    profileCompletedAt: row.profile_completed_at || null,
    accountSetupRequired: Boolean(accountStartupStep(row)),
    accountSetupStep: accountStartupStep(row),
    title: row.title,
    department: row.department,
    roleKey: row.role_key,
    role,
    // Quyền bổ sung do BLĐ/Admin dự án cấp, tách hẳn khỏi quyền mặc định của vai.
    businessGrants: Array.isArray(row.businessGrants) ? row.businessGrants : [],
    status: row.status,
    phone: row.phone || "",
    note: row.note || "",
    mustChangePassword: row.must_change_password === true,
    hasAvatar: Boolean(row.avatar_updated_at),
    avatarUpdatedAt: row.avatar_updated_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ===== SESSION & AUTH HELPERS =====
function getBearerToken(req) {
  const header = req.headers["authorization"] || "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : "";
}

async function createSession(userId) {
  const token = randomUUID();
  await pool.query(
    `INSERT INTO identity_sessions (token, user_id, expires_at)
     VALUES ($1, $2, NOW() + ($3 || ' days')::interval)`,
    [token, userId, String(SESSION_TTL_DAYS)],
  );
  return token;
}

async function getSessionUser(token) {
  if (!token) return null;
  const result = await pool.query(
    `SELECT u.* FROM identity_sessions s
     JOIN identity_users u ON u.id = s.user_id
     WHERE s.token = $1 AND s.expires_at > NOW() AND u.status = 'active'`,
    [token],
  );
  const user = result.rows[0];
  if (!user) return null;
  // Đọc grant tươi theo từng request: token phát trước khi cấp quyền vẫn thấy quyền
  // mới, và quyền bị thu có hiệu lực ngay chứ không chờ phiên hết hạn.
  user.businessGrants = await businessAccess.grantsFor(user.id);
  return user;
}

async function deleteSession(token) {
  if (!token) return;
  await pool.query("DELETE FROM identity_sessions WHERE token = $1", [token]);
}

async function logAudit({ actor, action, entityType, entityId = "", details = {}, req }) {
  try {
    await pool.query(
      `INSERT INTO audit_logs (
         id, actor_id, actor_name, actor_role, action, entity_type, entity_id, details, ip_address
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        randomUUID(),
        actor?.id || "",
        actor?.full_name || actor?.username || "",
        actor?.role_key || "",
        action,
        entityType,
        entityId || "",
        details,
        req?.headers?.["x-forwarded-for"] || req?.socket?.remoteAddress || "",
      ],
    );
  } catch (error) {
    console.warn(`[identity-service] audit log failed: ${error.message}`);
  }
}

// ===== Phân quyền quản trị =====
// Tách hai nhóm: system-admin là vai KỸ THUẬT (tài khoản, sao lưu, kiểm toán),
// project-admin là vai NGHIỆP VỤ (dự án, chi phí) và KHÔNG có user:manage.
const SYSTEM_ADMIN_ROLE = "system-admin";

function isSystemAdminRole(roleKey) {
  return roleKey === SYSTEM_ADMIN_ROLE;
}

function isSystemAdmin(actor) {
  return isSystemAdminRole(actor?.role_key);
}

// Vai được sửa hồ sơ/ảnh của NGƯỜI KHÁC (không phải quyền quản trị user đầy đủ).
// Các vai cũ giữ nguyên hành vi, nhưng tài khoản system-admin chỉ chính
// system-admin mới đụng tới — xem canAdministerProfile.
function isPrivileged(roleKey) {
  return isSystemAdminRole(roleKey) || roleKey === "project-admin" || roleKey === "department-leadership";
}

function canAdministerProfile(actor, targetRoleKey) {
  if (isSystemAdmin(actor)) return true;
  if (isSystemAdminRole(targetRoleKey)) return false;
  return isPrivileged(actor?.role_key);
}

function roleHasPermission(roleKey, permission) {
  const role = roleGroups.find((item) => item.key === roleKey);
  return Boolean(role?.permissions?.includes(permission));
}

// Vai mà người có quyền "user:manage:subordinate" (PM) được phép đụng tới.
// Danh sách này là hàng rào chống leo thang quyền: PM không tự nâng mình hay
// người khác lên Admin/Ban lãnh đạo được.
const MANAGEABLE_BY_PM = ["project-leader", "project-support"];

function canManageAnyUser(actor) {
  return roleHasPermission(actor?.role_key, "user:manage");
}

function canManageSubordinateUsers(actor) {
  return roleHasPermission(actor?.role_key, "user:manage:subordinate");
}

function canReadUsers(actor) {
  return roleHasPermission(actor?.role_key, "user:read")
    || canManageAnyUser(actor)
    || canManageSubordinateUsers(actor);
}

function canManageUsers(actor) {
  return canManageAnyUser(actor) || canManageSubordinateUsers(actor);
}

/**
 * Người này có được đụng tới một bản ghi user cụ thể không.
 *
 * Phải soi CẢ vai hiện tại của user đích lẫn vai mới trong payload: chỉ chặn một
 * đầu thì PM vẫn nâng được Support lên Admin (vai cũ hợp lệ) hoặc hạ Admin xuống
 * Leader rồi chiếm tài khoản (vai mới hợp lệ).
 */
function canManageUserRecord(actor, ...roleKeys) {
  const roles = roleKeys.filter(Boolean);
  // Hàng rào thứ hai, độc lập với việc project-admin đã bị thu user:manage:
  // tài khoản system-admin chỉ do chính system-admin quản trị. Nhờ vậy dù sau
  // này có ai cấp user:manage cho vai khác thì cũng không đụng được admin hệ thống.
  if (!isSystemAdmin(actor) && roles.some((roleKey) => isSystemAdminRole(roleKey))) return false;
  if (canManageAnyUser(actor)) return true;
  if (!canManageSubordinateUsers(actor)) return false;
  return roles.every((roleKey) => MANAGEABLE_BY_PM.includes(roleKey));
}

const MANAGE_USER_DENIED = "Bạn chỉ được quản trị tài khoản Leader và Support dự án.";
const SYSTEM_ADMIN_TARGET_DENIED = "Tài khoản quản trị viên hệ thống chỉ do quản trị viên hệ thống khác quản lý.";
const SELF_ROLE_DENIED = "Không thể tự đổi vai của chính mình. Cần một quản trị viên hệ thống khác thực hiện.";
const SELF_DELETE_DENIED = "Không thể tự xoá tài khoản đang đăng nhập. Cần một quản trị viên hệ thống khác thực hiện.";
const LAST_SYSTEM_ADMIN_DENIED = "Không thể xoá, khoá hoặc hạ vai quản trị viên hệ thống cuối cùng đang hoạt động.";

// Mọi thay đổi user đi qua CÙNG một advisory lock cấp transaction
// (hashtext('identity-system-admin-guard')). Hai request đồng thời — ví dụ hai
// admin cùng hạ vai hai tài khoản khác nhau — phải xếp hàng, nếu không cả hai
// đều đọc thấy "còn 1 admin khác" rồi cùng ghi và hệ thống còn 0 admin.
function withUserWriteLock(handler) {
  return (async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('identity-system-admin-guard'))");
      const result = await handler(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch (_) { /* bỏ qua lỗi rollback */ }
      throw error;
    } finally {
      client.release();
    }
  })();
}

// Đếm admin hệ thống đang ACTIVE, trừ chính bản ghi sắp bị hạ/xoá. Gọi bên
// trong withUserWriteLock nên con số này không thể bị request khác chen ngang.
async function countOtherActiveSystemAdmins(client, excludeUserId) {
  const result = await client.query(
    `SELECT COUNT(*)::int AS total
       FROM identity_users
      WHERE role_key = $1 AND status = 'active' AND id <> $2::uuid`,
    [SYSTEM_ADMIN_ROLE, String(excludeUserId || "")],
  );
  return Number(result.rows[0]?.total || 0);
}

function wouldRemoveActiveSystemAdmin(previous, nextRoleKey, nextStatus) {
  return isSystemAdminRole(previous?.role_key)
    && previous?.status === "active"
    && (!isSystemAdminRole(nextRoleKey) || nextStatus !== "active");
}

// UUID trong URL có thể viết hoa; so sánh id phải không phân biệt hoa/thường,
// nếu không kẻ tấn công chỉ cần đổi kiểu chữ để lách hàng rào "tự đổi vai".
function sameUserId(left, right) {
  const a = String(left || "").toLowerCase();
  const b = String(right || "").toLowerCase();
  return Boolean(a) && a === b;
}

// Chỉ system-admin đụng được hồ sơ/ảnh của người khác; trả lỗi hoặc null.
async function profileAdministrationError(actor, targetId, deniedMessage = "Không có quyền sửa hồ sơ người khác") {
  if (sameUserId(actor.id, targetId)) return null;
  const target = await pool.query("SELECT role_key FROM identity_users WHERE id = $1", [targetId]);
  if (!target.rowCount) return { status: 404, body: { error: "Không tìm thấy user" } };
  if (!canAdministerProfile(actor, target.rows[0].role_key)) {
    return { status: 403, body: { error: deniedMessage } };
  }
  return null;
}

function avatarPath(userId) {
  return path.join(avatarDir, `${userId}.jpg`);
}

function validateUser(payload, { requirePassword = false } = {}) {
  const required = [
    ["username", "Vui lòng nhập username."],
    ["employeeCode", "Vui lòng nhập mã nhân viên."],
    ["fullName", "Vui lòng nhập họ và tên."],
    ["email", "Vui lòng nhập email nhân viên."],
    ["title", "Vui lòng nhập chức vụ."],
    ["roleKey", "Vui lòng chọn role."],
    ["status", "Vui lòng chọn trạng thái user."],
  ];
  for (const [field, message] of required) {
    if (!payload[field] || String(payload[field]).trim() === "") return message;
  }

  if (requirePassword) {
    const passwordError = passwordPolicyError(payload.password);
    if (passwordError) return passwordError;
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
    return "Email không hợp lệ";
  }

  if (!roleGroups.some((role) => role.key === payload.roleKey)) {
    return "Role không hợp lệ";
  }

  if (!["active", "locked"].includes(payload.status)) {
    return "Trạng thái user không hợp lệ";
  }

  return "";
}

// The personnel directory belongs to TKDA. Apply the same scope before count,
// summaries, search and pagination; project membership remains independent.
const TKDA_DIRECTORY_SCOPE = "lower(trim(department)) IN ('tkda', 'triển khai dự án số hóa')";

async function listUsers(filters = {}) {
  const params = [];
  const where = [TKDA_DIRECTORY_SCOPE];
  if (filters.roleKey && filters.roleKey !== "all") {
    params.push(filters.roleKey);
    where.push(`role_key = $${params.length}`);
  }
  // Hàng rào theo quyền của người gọi (PM chỉ thấy Leader/Support), tách hẳn khỏi
  // bộ lọc vai mà người dùng tự chọn ở trên.
  if (Array.isArray(filters.onlyRoleKeys) && filters.onlyRoleKeys.length) {
    params.push(filters.onlyRoleKeys);
    where.push(`role_key = ANY($${params.length})`);
  }
  if (filters.status && filters.status !== "all") {
    params.push(filters.status);
    where.push(`status = $${params.length}`);
  }
  if (filters.q) {
    params.push(`%${String(filters.q).toLowerCase()}%`);
    where.push(`LOWER(CONCAT_WS(' ', username, employee_code, full_name, email, title, department, phone)) LIKE $${params.length}`);
  }
  if (filters.attention) {
    where.push(`(status = 'locked' OR must_change_password = TRUE)`);
  }
  const page = Math.max(Number(filters.page || 1), 1);
  const pageSize = Math.min(Math.max(Number(filters.pageSize || 0), 0), 200);
  const paginated = pageSize > 0;
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const countResult = paginated
    ? await pool.query(`SELECT COUNT(*)::int AS total FROM identity_users ${whereSql}`, params)
    : null;
  const statusSummaryResult = paginated
    ? await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'active')::int AS active,
         COUNT(*) FILTER (WHERE status = 'locked')::int AS locked,
         COUNT(*) FILTER (WHERE status = 'locked' OR must_change_password = TRUE)::int AS attention
       FROM identity_users ${whereSql}`,
      params,
    )
    : null;
  const roleSummaryResult = paginated
    ? await pool.query(
      `SELECT
         role_key,
         COUNT(*)::int AS total_count,
         COUNT(*) FILTER (WHERE status = 'active')::int AS active_count
         FROM identity_users
         ${whereSql}
        GROUP BY role_key`,
      params,
    )
    : null;
  const queryParams = [...params];
  const pageClause = paginated ? ` LIMIT $${queryParams.push(pageSize)} OFFSET $${queryParams.push((page - 1) * pageSize)}` : "";
  const result = await pool.query(`SELECT * FROM identity_users ${whereSql} ORDER BY created_at DESC${pageClause}`, queryParams);
  const rows = result.rows.map(publicUser);
  return paginated ? {
    rows,
    total: Number(countResult?.rows[0]?.total || 0),
    page,
    pageSize,
    summary: {
      active: Number(statusSummaryResult?.rows[0]?.active || 0),
      locked: Number(statusSummaryResult?.rows[0]?.locked || 0),
      attention: Number(statusSummaryResult?.rows[0]?.attention || 0),
      totalByRole: Object.fromEntries((roleSummaryResult?.rows || []).map((row) => [row.role_key, Number(row.total_count || 0)])),
      activeByRole: Object.fromEntries((roleSummaryResult?.rows || []).map((row) => [row.role_key, Number(row.active_count || 0)])),
    },
  } : rows;
}

async function listDirectoryUsers(filters = {}) {
  const params = [];
  const where = ["status = 'active'", TKDA_DIRECTORY_SCOPE];
  if (filters.roleKey && filters.roleKey !== "all") {
    params.push(filters.roleKey);
    where.push(`role_key = $${params.length}`);
  }
  if (filters.q) {
    params.push(`%${String(filters.q).toLowerCase()}%`);
    where.push(`LOWER(CONCAT_WS(' ', employee_code, full_name, email, title, department)) LIKE $${params.length}`);
  }
  const result = await pool.query(
    `SELECT id, employee_code, full_name, email, title, department, role_key, status
       FROM identity_users
      WHERE ${where.join(" AND ")}
      ORDER BY full_name, employee_code`,
    params,
  );
  return result.rows.map((row) => {
    const role = roleGroups.find((item) => item.key === row.role_key);
    return {
      id: row.id,
      employeeCode: row.employee_code,
      fullName: row.full_name,
      email: row.email,
      title: row.title,
      department: row.department,
      roleKey: row.role_key,
      role,
      status: row.status,
    };
  });
}

async function createUser(payload) {
  const passwordHash = await hashPassword(payload.password.trim());
  const result = await pool.query(
    `INSERT INTO identity_users (
       id, username, password, employee_code, full_name, email, title, department, role_key, status, phone, note,
       must_change_password
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, TRUE)
     RETURNING *`,
    [
      randomUUID(),
      normalizeUsername(payload.username),
      passwordHash,
      payload.employeeCode.trim(),
      payload.fullName.trim(),
      payload.email.trim(),
      payload.title.trim(),
      payload.department?.trim() || "TKDA",
      payload.roleKey,
      payload.status,
      payload.phone?.trim() || "",
      payload.note?.trim() || "",
    ],
  );
  return publicUser(result.rows[0]);
}

async function updateUser(id, payload, { client = pool } = {}) {
  const current = await client.query("SELECT password, status FROM identity_users WHERE id = $1", [id]);
  if (!current.rowCount) return null;

  // Admin đặt lại mật khẩu hộ người khác thì phải đối xử như một lần cấp mật khẩu
  // tạm: bắt người đó đổi ở lần đăng nhập kế tiếp và huỷ mọi phiên đang mở của họ
  // — giống hệt createUser và changePassword. Trước đây nhánh này bỏ qua cả hai,
  // nên mật khẩu do admin đặt tồn tại vô thời hạn mà không ai buộc phải đổi.
  const isPasswordReset = Boolean(payload.password?.trim());
  const password = isPasswordReset
    ? await hashPassword(payload.password.trim())
    : current.rows[0].password;
  const result = await client.query(
    `UPDATE identity_users
     SET username = $2,
         password = $3,
         must_change_password = CASE WHEN $13::boolean THEN TRUE ELSE must_change_password END,
         employee_code = $4,
         full_name = $5,
         email = $6,
         title = $7,
         department = $8,
         role_key = $9,
         status = $10,
         phone = $11,
         note = $12,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      id,
      normalizeUsername(payload.username),
      password,
      payload.employeeCode.trim(),
      payload.fullName.trim(),
      payload.email.trim(),
      payload.title.trim(),
      payload.department?.trim() || "TKDA",
      payload.roleKey,
      payload.status,
      payload.phone?.trim() || "",
      payload.note?.trim() || "",
      isPasswordReset,
    ],
  );
  // Khóa tài khoản phải cắt phiên ngay, không đợi phiên hết hạn (tối đa 1 ngày).
  if (isPasswordReset || payload.status === "locked") {
    await client.query("DELETE FROM identity_sessions WHERE user_id = $1", [id]);
  }
  const user = publicUser(result.rows[0]);
  user.previousStatus = current.rows[0].status;
  return user;
}

async function deleteUser(id, { client = pool } = {}) {
  const result = await client.query("DELETE FROM identity_users WHERE id = $1 RETURNING *", [id]);
  return result.rows[0] ? publicUser(result.rows[0]) : null;
}

// Lý do mặc định khi admin đổi vai mà không nhập lý do (ô lý do chỉ bắt buộc
// cho khóa/mở khóa). Nhờ vậy bản ghi kiểm toán luôn có ngữ cảnh, không phải
// thêm trường bắt buộc mới vào API đang chạy.
const ROLE_CHANGE_REVOKE_REASON = "Thu hồi quyền bổ sung do đổi vai qua quản trị tài khoản";

/**
 * Thu hồi toàn bộ quyền nghiệp vụ bổ sung còn hiệu lực khi vai của user đổi.
 *
 * Quyền bổ sung gắn với (người, vai, dự án) — giữ lại sau khi đổi vai là biến
 * chúng thành quyền vượt vai mới. Luôn bump version kể cả khi không còn grant
 * nào, để client/project-service biết bản cache cũ đã hỏng. Audit ghi thẳng
 * trong transaction (không dùng logAudit vốn nuốt lỗi): lỗi ghi kiểm toán phải
 * rollback cả thay đổi vai lẫn việc thu hồi.
 */
async function revokeBusinessAccessOnRoleChange(client, { userId, actor, fromRole, toRole, reason, ipAddress = "" }) {
  const grants = await client.query(
    `SELECT id, permission, project_id
       FROM identity_business_permission_grants
      WHERE user_id = $1 AND revoked_at IS NULL
      FOR UPDATE`,
    [userId],
  );
  if (grants.rowCount) {
    await client.query(
      `UPDATE identity_business_permission_grants
          SET revoked_at = NOW(), revoked_by = $2
        WHERE id = ANY($1::uuid[])`,
      [grants.rows.map((row) => row.id), actor.id],
    );
  }
  // Upsert thay vì UPDATE: user chưa từng có quyền bổ sung vẫn phải có version
  // để lần đọc sau không dùng lại số cũ.
  await client.query(
    `INSERT INTO identity_business_access_versions (user_id, version, changed_at, changed_by)
     VALUES ($1, 1, NOW(), $2)
     ON CONFLICT (user_id) DO UPDATE
       SET version = identity_business_access_versions.version + 1,
           changed_at = NOW(),
           changed_by = EXCLUDED.changed_by`,
    [userId, actor.id],
  );
  await client.query(
    `INSERT INTO audit_logs
       (id, actor_id, actor_name, actor_role, action, entity_type, entity_id, details, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      randomUUID(),
      actor.id,
      actor.full_name || actor.username || "",
      actor.role_key,
      "business_access_revoke_on_role_change",
      "identity_business_access",
      userId,
      {
        fromRole,
        toRole,
        beforeGrants: grants.rows.map((row) => ({ permission: row.permission, projectId: row.project_id })),
        reason: reason || ROLE_CHANGE_REVOKE_REASON,
      },
      ipAddress,
    ],
  );
}

// Cập nhật hồ sơ tự phục vụ: chỉ cho sửa họ tên, email, số điện thoại, ghi chú.
async function updateProfile(id, payload, { self = false } = {}) {
  const fullName = String(payload.fullName || "").trim();
  const email = String(payload.email || "").trim();
  const result = await pool.query(
    `UPDATE identity_users
     SET full_name = $2,
         email = $3,
         phone = $4,
         note = $5,
         profile_completed_at = CASE
           WHEN $6::boolean AND recovery_verified_email = $3 AND length(trim($4)) > 0 THEN NOW()
           WHEN email IS DISTINCT FROM $3 OR phone IS DISTINCT FROM $4 THEN NULL
           ELSE profile_completed_at END,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, fullName, email, String(payload.phone || "").trim(), String(payload.note || "").trim(), self],
  );
  return result.rowCount ? publicUser(result.rows[0]) : null;
}

async function changePassword(id, payload, { requireCurrent = true, currentToken = "" } = {}) {
  const next = String(payload.newPassword || "").trim();
  const policyError = passwordPolicyError(next);
  if (policyError) {
    return { status: 400, body: { error: policyError } };
  }
  const current = await pool.query("SELECT password FROM identity_users WHERE id = $1", [id]);
  if (!current.rowCount) {
    return { status: 404, body: { error: "Không tìm thấy user" } };
  }
  if (requireCurrent && !(await verifyPassword(payload.currentPassword || "", current.rows[0].password))) {
    return { status: 400, body: { error: "Mật khẩu hiện tại không đúng" } };
  }
  const passwordHash = await hashPassword(next);
  await pool.query(
    "UPDATE identity_users SET password = $2, must_change_password = FALSE, updated_at = NOW() WHERE id = $1",
    [id, passwordHash],
  );
  if (currentToken) {
    await pool.query("DELETE FROM identity_sessions WHERE user_id = $1 AND token <> $2", [id, currentToken]);
  } else {
    await pool.query("DELETE FROM identity_sessions WHERE user_id = $1", [id]);
  }
  return { status: 200, body: { status: "ok" } };
}

async function handleRequest(req, res) {
  const clientRequestId = String(req.headers["x-client-request-id"] || "").replace(/[^a-zA-Z0-9._:-]/g, "").slice(0, 128);
  if (clientRequestId) res.setHeader("x-client-request-id", clientRequestId);
  res.setHeader("cache-control", "no-store, no-cache, must-revalidate");
  res.setHeader("pragma", "no-cache");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("x-content-type-options", "nosniff");
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const parts = url.pathname.split("/").filter(Boolean);

    if (req.method === "GET" && url.pathname === "/health") {
      await pool.query("SELECT 1");
      sendJson(res, 200, { status: "ok", service: "identity-service", database: "ok" });
      return;
    }

    if (req.method === "GET" && url.pathname === "/roles") {
      sendJson(res, 200, roleGroups);
      return;
    }

    if (req.method === "GET" && url.pathname === "/recovery/status") {
      sendJson(res, 200, { enabled: recovery.available() }); return;
    }
    const recoveryRoutes = { "/recovery/request": ["request", "reset"], "/recovery/verify-request": ["request", "verify"],
      "/recovery/reset": ["consume", "reset"], "/recovery/verify": ["consume", "verify"] };
    if (req.method === "POST" && recoveryRoutes[url.pathname]) {
      const [operation, kind] = recoveryRoutes[url.pathname];
      try {
        const payload = await readJson(req);
        if (String(payload.password || "").length > 256 || String(payload.identifier || "").length > 160) {
          sendJson(res, 400, { error: "Dữ liệu nhập quá dài." }); return;
        }
        const result = await recovery[operation](kind, payload, requestIp(req));
        sendJson(res, result.status, result.body);
      } catch (_) { sendJson(res, 503, { error: "Dịch vụ email tạm thời chưa sẵn sàng. Vui lòng thử lại sau hoặc liên hệ quản trị viên." }); }
      return;
    }

    const bearerActor = await getSessionUser(getBearerToken(req));
    if (bearerActor?.must_change_password === true) {
      const selfPasswordChange = parts[0] === "users"
        && parts[1] === bearerActor.id
        && parts[2] === "password"
        && req.method === "PUT";
      const allowedWhileChangingPassword = selfPasswordChange
        || (req.method === "GET" && url.pathname === "/me")
        || (req.method === "POST" && ["/reauth", "/logout"].includes(url.pathname));
      if (!allowedWhileChangingPassword) {
        sendJson(res, 403, { error: "Bạn phải đổi mật khẩu trước khi tiếp tục." });
        return;
      }
    }

    if (bearerActor && accountStartupStep(bearerActor)) {
      const selfProfile = parts[0] === "users" && parts[1] === bearerActor.id && ["profile", "password", "avatar"].includes(parts[2]);
      const allowed = selfProfile || (req.method === "GET" && ["/me", "/capabilities", "/sessions/verify"].includes(url.pathname))
        || (req.method === "POST" && ["/logout", "/reauth"].includes(url.pathname));
      if (!allowed) { sendJson(res, 403, { code:"ACCOUNT_SETUP_REQUIRED", step:accountStartupStep(bearerActor), error:"Hoàn tất thiết lập tài khoản trước khi vào quản lý dự án." }); return; }
    }

    if (req.method === "GET" && url.pathname === "/capabilities") {
      if (!bearerActor) { sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" }); return; }
      const role = roleGroups.find((item) => item.key === bearerActor.role_key);
      sendJson(res, 200, {
        ...permissionCatalog.roleCapabilities(bearerActor.role_key),
        // Quyền mặc định của vai giữ nguyên; 6 khóa bổ sung KHÔNG trộn vào đây
        // để project-service không biến grant thành isAdmin.
        permissions: role?.permissions || [],
        businessGrants: Array.isArray(bearerActor.businessGrants) ? bearerActor.businessGrants : [],
      });
      return;
    }

    // ===== Quyền nghiệp vụ bổ sung: additive theo user + dự án =====
    // Chỉ BLĐ/Admin dự án được cấp; tài khoản kỹ thuật (system-admin) bị loại.
    if (parts[0] === "business-access" && parts[1] === "catalog" && !parts[2] && req.method === "GET") {
      if (!bearerActor) { sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" }); return; }
      const result = businessAccess.catalog(bearerActor);
      sendJson(res, result.status, result.body);
      return;
    }

    if (parts[0] === "users" && parts[1] && parts[2] === "business-access" && !parts[3]
      && (req.method === "GET" || req.method === "PUT")) {
      if (!bearerActor) { sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" }); return; }
      const result = req.method === "GET"
        ? await businessAccess.read(bearerActor, parts[1])
        : await businessAccess.replace(bearerActor, parts[1], await readJson(req));
      sendJson(res, result.status, result.body);
      return;
    }

    if (parts[0] === "users" && !parts[1] && req.method === "GET") {
      const actor = await getSessionUser(getBearerToken(req));
      if (!actor) { sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" }); return; }
      if (!canReadUsers(actor)) { sendJson(res, 403, { error: "Không có quyền xem danh sách user quản trị" }); return; }
      sendJson(res, 200, await listUsers({
        q: url.searchParams.get("q") || "",
        roleKey: url.searchParams.get("role") || "",
        // PM chỉ thấy đúng những vai mình quản trị được — không thì bảng đầy tài
        // khoản bấm vào là ăn 403.
        onlyRoleKeys: canManageAnyUser(actor) || roleHasPermission(actor?.role_key, "user:read") ? null : MANAGEABLE_BY_PM,
        status: url.searchParams.get("status") || "",
        attention: url.searchParams.get("attention") === "true",
        page: url.searchParams.get("page") || "",
        pageSize: url.searchParams.get("pageSize") || "",
      }));
      return;
    }

    if (parts[0] === "directory" && !parts[1] && req.method === "GET") {
      const actor = await getSessionUser(getBearerToken(req));
      if (!actor) { sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" }); return; }
      sendJson(res, 200, await listDirectoryUsers({
        q: url.searchParams.get("q") || "",
        roleKey: url.searchParams.get("role") || "",
      }));
      return;
    }

    if (parts[0] === "users" && !parts[1] && req.method === "POST") {
      const actor = await getSessionUser(getBearerToken(req));
      if (!actor) { sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" }); return; }
      if (!canManageUsers(actor)) { sendJson(res, 403, { error: "Chỉ quản trị viên hệ thống được tạo tài khoản." }); return; }
      const payload = await readJson(req);
      if (isSystemAdminRole(payload?.roleKey) && !isSystemAdmin(actor)) { sendJson(res, 403, { error: SYSTEM_ADMIN_TARGET_DENIED }); return; }
      if (!canManageUserRecord(actor, payload?.roleKey)) { sendJson(res, 403, { error: MANAGE_USER_DENIED }); return; }
      const error = validateUser(payload, { requirePassword: true });
      if (error) {
        sendJson(res, 400, { error });
        return;
      }
      const created = await createUser(payload);
      await logAudit({ actor, action: "create", entityType: "identity_user", entityId: created.id, details: { username: created.username, roleKey: created.roleKey }, req });
      sendJson(res, 201, created);
      return;
    }

    if (parts[0] === "users" && parts[1] && !parts[2] && req.method === "PUT") {
      const actor = await getSessionUser(getBearerToken(req));
      if (!actor) { sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" }); return; }
      if (!canManageUsers(actor)) { sendJson(res, 403, { error: "Chỉ quản trị viên hệ thống được sửa tài khoản." }); return; }
      const payload = await readJson(req);
      const error = validateUser(payload);
      if (error) {
        sendJson(res, 400, { error });
        return;
      }
      // validateUser bỏ qua mật khẩu ở luồng sửa (vì để trống = giữ nguyên), nên
      // phải kiểm riêng khi admin thực sự đặt lại mật khẩu hộ. Thiếu bước này thì
      // đây là đường vòng đặt được mật khẩu yếu tuỳ ý.
      if (payload.password?.trim()) {
        const passwordError = passwordPolicyError(payload.password);
        if (passwordError) {
          sendJson(res, 400, { error: passwordError });
          return;
        }
      }
      // Kiểm tra quyền, đếm admin cuối và ghi phải nằm chung một transaction có
      // advisory lock, nếu không hai request đồng thời có thể cùng hạ vai hai
      // admin khác nhau và để hệ thống lại 0 admin.
      const outcome = await withUserWriteLock(async (client) => {
        // Đọc lại actor ngay trong transaction: token phát trước khi bị hạ vai
        // không được tiếp tục quản trị/thu hồi quyền của người khác sau khi mất quyền.
        const actorResult = await client.query(
          "SELECT id, role_key, full_name, username, status FROM identity_users WHERE id = $1",
          [actor.id],
        );
        const currentActor = actorResult.rows[0];
        if (!currentActor || currentActor.status !== "active" || !canManageUsers(currentActor)) {
          return { status: 403, body: { error: "Chỉ quản trị viên hệ thống được sửa tài khoản." } };
        }
        const previous = await client.query("SELECT status, role_key FROM identity_users WHERE id = $1", [parts[1]]);
        if (!previous.rowCount) return { status: 404, body: { error: "Không tìm thấy user" } };
        const before = previous.rows[0];
        if (isSystemAdminRole(before.role_key) && !isSystemAdmin(currentActor)) {
          return { status: 403, body: { error: SYSTEM_ADMIN_TARGET_DENIED } };
        }
        // Soi cả vai cũ lẫn vai mới — xem canManageUserRecord.
        if (!canManageUserRecord(currentActor, before.role_key, payload.roleKey)) {
          return { status: 403, body: { error: MANAGE_USER_DENIED } };
        }
        // Không ai được tự đổi vai của chính mình, kể cả system-admin: tự hạ vai
        // là đường vòng để lại hệ thống không còn quản trị viên, hoặc tự nâng
        // mình sang vai nghiệp vụ có quyền tài chính.
        if (sameUserId(actor.id, parts[1]) && payload.roleKey !== before.role_key) {
          return { status: 409, body: { error: SELF_ROLE_DENIED } };
        }
        const statusChanged = before.status !== payload.status;
        const reason = String(payload.reason || "").trim();
        if (statusChanged && !reason) {
          return { status: 400, body: { error: "Vui lòng nhập lý do khóa/mở khóa user" } };
        }
        if (wouldRemoveActiveSystemAdmin(before, payload.roleKey, payload.status)
          && (await countOtherActiveSystemAdmins(client, parts[1])) === 0) {
          return { status: 409, body: { error: LAST_SYSTEM_ADMIN_DENIED } };
        }
        const user = await updateUser(parts[1], payload, { client });
        if (!user) return { status: 404, body: { error: "Không tìm thấy user" } };
        // Đổi vai làm mất hiệu lực mọi quyền nghiệp vụ bổ sung của vai cũ. Ghi vai
        // xong mới thu hồi nhưng vẫn trong cùng transaction: lỗi ở bước thu hồi/
        // version/audit sẽ rollback luôn thay đổi vai, không để lại trạng thái nửa vời.
        if (payload.roleKey !== before.role_key) {
          await revokeBusinessAccessOnRoleChange(client, {
            userId: user.id,
            actor: currentActor,
            fromRole: before.role_key,
            toRole: payload.roleKey,
            reason,
            ipAddress: req?.headers?.["x-forwarded-for"] || req?.socket?.remoteAddress || "",
          });
        }
        return { status: 200, body: user, user, statusChanged, reason, fromStatus: before.status };
      });
      if (outcome.user) await logAudit({
        actor,
        action: outcome.statusChanged ? "status_change" : "update",
        entityType: "identity_user",
        entityId: outcome.user.id,
        details: {
          username: outcome.user.username,
          roleKey: outcome.user.roleKey,
          fromStatus: outcome.statusChanged ? outcome.fromStatus : undefined,
          toStatus: outcome.statusChanged ? outcome.user.status : undefined,
          reason: outcome.statusChanged ? outcome.reason : undefined,
        },
        req,
      });
      sendJson(res, outcome.status, outcome.body);
      return;
    }

    if (parts[0] === "users" && parts[1] && !parts[2] && req.method === "DELETE") {
      const actor = await getSessionUser(getBearerToken(req));
      if (!actor) { sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" }); return; }
      if (!canManageUsers(actor)) { sendJson(res, 403, { error: "Chỉ quản trị viên hệ thống được xoá tài khoản." }); return; }
      const payload = await readJson(req);
      const reason = String(payload.reason || "").trim();
      if (!reason) { sendJson(res, 400, { error: "Vui lòng nhập lý do xóa user" }); return; }
      // Xoá cũng nằm trong cùng transaction/lock với sửa để bảo vệ admin cuối.
      const outcome = await withUserWriteLock(async (client) => {
        const target = await client.query("SELECT status, role_key FROM identity_users WHERE id = $1", [parts[1]]);
        if (!target.rowCount) return { status: 404, body: { error: "Không tìm thấy user" } };
        const victim = target.rows[0];
        // Chặn tự xoá trước mọi kiểm tra vai để mọi vai nhận cùng một lý do rõ ràng.
        if (sameUserId(actor.id, parts[1])) return { status: 409, body: { error: SELF_DELETE_DENIED } };
        if (isSystemAdminRole(victim.role_key) && !isSystemAdmin(actor)) {
          return { status: 403, body: { error: SYSTEM_ADMIN_TARGET_DENIED } };
        }
        if (!canManageUserRecord(actor, victim.role_key)) {
          return { status: 403, body: { error: MANAGE_USER_DENIED } };
        }
        if (wouldRemoveActiveSystemAdmin(victim, "", "")
          && (await countOtherActiveSystemAdmins(client, parts[1])) === 0) {
          return { status: 409, body: { error: LAST_SYSTEM_ADMIN_DENIED } };
        }
        const deleted = await deleteUser(parts[1], { client });
        if (!deleted) return { status: 404, body: { error: "Không tìm thấy user" } };
        return { status: 204, deleted };
      });
      if (outcome.deleted) {
        await logAudit({
          actor,
          action: "delete",
          entityType: "identity_user",
          entityId: parts[1],
          details: {
            reason,
            username: outcome.deleted.username,
            employeeCode: outcome.deleted.employeeCode,
            fullName: outcome.deleted.fullName,
            roleKey: outcome.deleted.roleKey,
            status: outcome.deleted.status,
          },
          req,
        });
        res.writeHead(204);
        res.end();
        return;
      }
      sendJson(res, outcome.status, outcome.body);
      return;
    }

    // ===== Ảnh đại diện (avatar) =====
    if (parts[0] === "users" && parts[1] && parts[2] === "avatar" && req.method === "GET") {
      const file = avatarPath(parts[1]);
      fs.stat(file, (statError, stat) => {
        if (statError || !stat.isFile()) {
          sendJson(res, 404, { error: "Chưa có ảnh đại diện" });
          return;
        }
        res.writeHead(200, {
          "content-type": "image/jpeg",
          "content-length": stat.size,
          "cache-control": "no-store",
        });
        fs.createReadStream(file).pipe(res);
      });
      return;
    }

    if (parts[0] === "users" && parts[1] && parts[2] === "avatar" && req.method === "POST") {
      const actor = await getSessionUser(getBearerToken(req));
      if (!actor) { sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" }); return; }
      const denied = await profileAdministrationError(actor, parts[1], "Không có quyền đổi ảnh đại diện người khác");
      if (denied) { sendJson(res, denied.status, denied.body); return; }
      const payload = await readJson(req);
      const dataUrl = String(payload.dataUrl || "");
      const match = /^data:image\/(png|jpe?g|webp);base64,(.+)$/i.exec(dataUrl);
      if (!match) { sendJson(res, 400, { error: "Ảnh không hợp lệ (cần base64 PNG/JPG/WEBP)" }); return; }
      const buffer = Buffer.from(match[2], "base64");
      if (buffer.length > 800 * 1024) { sendJson(res, 400, { error: "Ảnh quá lớn (tối đa 800KB)" }); return; }
      const exists = await pool.query("SELECT 1 FROM identity_users WHERE id = $1", [parts[1]]);
      if (!exists.rowCount) { sendJson(res, 404, { error: "Không tìm thấy user" }); return; }
      await fs.promises.writeFile(avatarPath(parts[1]), buffer);
      await pool.query("UPDATE identity_users SET avatar_updated_at = NOW(), updated_at = NOW() WHERE id = $1", [parts[1]]);
      const updated = await pool.query("SELECT * FROM identity_users WHERE id = $1", [parts[1]]);
      sendJson(res, 200, publicUser(updated.rows[0]));
      return;
    }

    if (parts[0] === "users" && parts[1] && parts[2] === "avatar" && req.method === "DELETE") {
      const actor = await getSessionUser(getBearerToken(req));
      if (!actor) { sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" }); return; }
      const denied = await profileAdministrationError(actor, parts[1], "Không có quyền xóa ảnh đại diện người khác");
      if (denied) { sendJson(res, denied.status, denied.body); return; }
      await fs.promises.rm(avatarPath(parts[1]), { force: true });
      await pool.query("UPDATE identity_users SET avatar_updated_at = NULL, updated_at = NOW() WHERE id = $1", [parts[1]]);
      sendJson(res, 200, { status: "ok" });
      return;
    }

    // ===== Cập nhật hồ sơ cá nhân (tự phục vụ) =====
    if (parts[0] === "users" && parts[1] && parts[2] === "profile" && req.method === "PUT") {
      const actor = await getSessionUser(getBearerToken(req));
      if (!actor) { sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" }); return; }
      // Hồ sơ chỉ đổi tên/email/điện thoại/ghi chú — không đổi được role/status,
      // nhưng vẫn phải chặn sửa hồ sơ admin hệ thống để không chiếm email khôi phục.
      const denied = await profileAdministrationError(actor, parts[1]);
      if (denied) { sendJson(res, denied.status, denied.body); return; }
      const payload = await readJson(req);
      if (!String(payload.fullName || "").trim()) { sendJson(res, 400, { error: "Thiếu họ tên" }); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(payload.email || "").trim())) { sendJson(res, 400, { error: "Email không hợp lệ" }); return; }
      const user = await updateProfile(parts[1], payload, { self: actor.id === parts[1] });
      sendJson(res, user ? 200 : 404, user || { error: "Không tìm thấy user" });
      return;
    }

    // ===== Đổi mật khẩu (tự phục vụ) =====
    if (parts[0] === "users" && parts[1] && parts[2] === "password" && req.method === "PUT") {
      const actor = await getSessionUser(getBearerToken(req));
      if (!actor) { sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" }); return; }
      const isSelf = sameUserId(actor.id, parts[1]);
      if (!isSelf) {
        // Đặt lại mật khẩu hộ là quyền quản trị user, không phải "quyền sửa hồ sơ".
        // Trước đây nhánh này chỉ kiểm isPrivileged nên project-admin/BLĐ reset
        // được mật khẩu của bất kỳ ai, kể cả admin hệ thống — đường chiếm tài khoản.
        const target = await pool.query("SELECT role_key FROM identity_users WHERE id = $1", [parts[1]]);
        if (!target.rowCount) { sendJson(res, 404, { error: "Không tìm thấy user" }); return; }
        if (!canManageUserRecord(actor, target.rows[0].role_key)) {
          sendJson(res, 403, { error: "Bạn không có quyền đặt lại mật khẩu cho tài khoản này." });
          return;
        }
      }
      const payload = await readJson(req);
      const currentToken = getBearerToken(req);
      const result = await changePassword(parts[1], payload, { requireCurrent: isSelf, currentToken: isSelf ? currentToken : "" });
      if (result.status === 200) {
        await logAudit({ actor, action: "change_password", entityType: "identity_user", entityId: parts[1], details: { self: isSelf, otherSessionsRevoked: true }, req });
      }
      sendJson(res, result.status, result.body);
      return;
    }

    // ===== Thông tin phiên hiện tại =====
    if (req.method === "GET" && url.pathname === "/me") {
      const actor = await getSessionUser(getBearerToken(req));
      if (!actor) { sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" }); return; }
      sendJson(res, 200, publicUser(actor));
      return;
    }

    // ===== Xác thực token (dùng nội bộ cho service khác) =====
    if (req.method === "GET" && url.pathname === "/sessions/verify") {
      const actor = await getSessionUser(url.searchParams.get("token") || getBearerToken(req));
      if (!actor) { sendJson(res, 401, { error: "invalid" }); return; }
      sendJson(res, 200, publicUser(actor));
      return;
    }

    if (req.method === "POST" && url.pathname === "/login") {
      // Form đăng nhập khai báo POST trực tiếp tới endpoint này để nếu JS chưa
      // nạp xong thì mật khẩu không bị đẩy lên URL. Khi đó body là
      // urlencoded chứ không phải JSON: trả về hướng dẫn tải lại trang thay vì
      // lỗi "JSON không hợp lệ" gây hoang mang.
      const contentType = String(req.headers["content-type"] || "");
      if (!contentType.includes("application/json")) {
        req.resume();
        const message = "Trang đăng nhập chưa tải xong nên chưa gửi được yêu cầu. Vui lòng tải lại trang (Ctrl+F5) rồi đăng nhập lại.";
        if (String(req.headers.accept || "").includes("text/html")) {
          const body = `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tải lại trang đăng nhập</title><body style="font-family:system-ui,sans-serif;max-width:34rem;margin:12vh auto;padding:0 1.5rem;line-height:1.6"><h1 style="font-size:1.25rem">Chưa gửi được yêu cầu đăng nhập</h1><p>${message}</p><p><a href="/">Về trang đăng nhập</a></p></body></html>`;
          res.writeHead(400, {
            "content-type": "text/html; charset=utf-8",
            "content-length": Buffer.byteLength(body),
          });
          res.end(body);
          return;
        }
        sendJson(res, 400, { error: message });
        return;
      }
      const payload = await readJson(req);
      const username = String(payload.username || "").trim();
      const clientIp = requestIp(req);
      const throttleStatus = loginThrottle.check(clientIp, username);
      if (throttleStatus) {
        sendJson(res, 429, { error: loginLockMessage(throttleStatus) });
        return;
      }
      if (isLoginRateLimited(req, username)) {
        sendJson(res, 429, { error: "Đăng nhập sai quá nhiều lần, vui lòng thử lại sau." });
        return;
      }
      // Username không phân biệt chữ hoa/thường: bàn phím điện thoại hay tự
      // viết hoa chữ đầu, tài khoản vẫn phải đăng nhập được.
      const result = await pool.query(
        "SELECT * FROM identity_users WHERE LOWER(username) = LOWER($1)",
        [username],
      );
      const user = result.rows[0];
      // Mật khẩu được trim khi tạo/đổi, nên khi đăng nhập cũng phải trim để
      // khoảng trắng do copy-paste không làm khoá luôn tài khoản.
      const passwordOk = user ? await verifyPassword(String(payload.password || "").trim(), user.password) : false;

      if (!user || user.status === "locked" || !passwordOk) {
        recordLoginFailure(req, username);
        const lock = loginThrottle.recordFailure(clientIp, username);
        if (lock.ipLocked) {
          console.warn(`[identity-service] login lock scope=ip ip="${clientIp}" until=${new Date(Date.now() + LOGIN_LOCK_MS).toISOString()}`);
        }
        if (lock.userLocked) {
          console.warn(`[identity-service] login lock scope=account username="${normalizeUsername(username)}" ip="${clientIp}" until=${new Date(Date.now() + LOGIN_LOCK_MS).toISOString()}`);
        }
        if (lock.ipLocked || lock.userLocked) {
          sendJson(res, 429, {
            error: loginLockMessage({ scope: lock.ipLocked ? "ip" : "account", retryAfterMs: lock.retryAfterMs }),
          });
          return;
        }
        sendJson(res, 401, { error: "Sai tài khoản, mật khẩu hoặc tài khoản đang bị khóa" });
        return;
      }
      clearLoginFailures(req, username);

      const token = await createSession(user.id);
      await cleanupExpiredSessions();
      await logAudit({ actor: user, action: "login", entityType: "identity_session", entityId: auditSessionId(token), req });
      // Gắn grant ngay vào payload đăng nhập: token vừa phát không được thiếu quyền
      // đã cấp trước đó (client cũ không gọi /me cũng thấy đúng).
      user.businessGrants = await businessAccess.grantsFor(user.id);
      const publicProfile = publicUser(user);
      sendJson(res, 200, {
        token,
        user: publicProfile,
        mustChangePassword: publicProfile.mustChangePassword,
      });
      return;
    }

    if (url.pathname === "/login" && req.method !== "POST") {
      res.setHeader("allow", "POST");
      sendJson(res, 405, { error: "Đăng nhập chỉ chấp nhận POST; không gửi mật khẩu qua URL." });
      return;
    }

    if (req.method === "POST" && url.pathname === "/reauth") {
      const actor = await getSessionUser(getBearerToken(req));
      if (!actor) { sendJson(res, 401, { error: "Phiên đăng nhập không hợp lệ" }); return; }
      const payload = await readJson(req);
      if (isLoginRateLimited(req, actor.username)) {
        sendJson(res, 429, { error: "Xác thực sai quá nhiều lần, vui lòng thử lại sau." });
        return;
      }
      if (!(await verifyPassword(String(payload.password || "").trim(), actor.password))) {
        recordLoginFailure(req, actor.username);
        sendJson(res, 401, { error: "Mật khẩu không đúng" });
        return;
      }
      clearLoginFailures(req, actor.username);
      await logAudit({ actor, action: "reauthenticate", entityType: "identity_session", entityId: auditSessionId(getBearerToken(req)), req });
      sendJson(res, 200, { status: "ok" });
      return;
    }

    if (req.method === "POST" && url.pathname === "/logout") {
      const token = getBearerToken(req);
      const actor = await getSessionUser(token);
      await deleteSession(token);
      if (actor) await logAudit({ actor, action: "logout", entityType: "identity_session", entityId: auditSessionId(token), req });
      sendJson(res, 200, { status: "ok" });
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  } catch (error) {
    const isUniqueError = error.code === "23505";
    sendJson(res, isUniqueError ? 409 : 500, {
      error: isUniqueError ? "Username, mã nhân viên hoặc email đã tồn tại" : error.message,
    });
  }
}

const server = http.createServer(handleRequest);

initDatabaseWithRetry()
  .then(async () => {
    await recovery.init();
    recovery.start();
    cleanupExpiredSessions();
    setInterval(cleanupExpiredSessions, SESSION_CLEANUP_INTERVAL_MS);
    // Dọn bộ đếm chống dò mật khẩu định kỳ, kể cả khi không có request nào.
    setInterval(() => {
      pruneLoginRateBuckets();
      loginThrottle.prune();
    }, 60_000).unref();
    server.listen(port, host, () => {
      console.log(`identity-service listening on ${host}:${port}`);
    });
  })
  .catch((error) => {
    console.error("identity-service failed to initialize database", error);
    process.exit(1);
  });

// Promise bị bỏ quên không được kéo sập dịch vụ đăng nhập: ghi log rồi tiếp tục.
process.on("unhandledRejection", (reason) => {
  console.error("[identity-service] unhandledRejection:", reason instanceof Error ? reason.stack : reason);
});

process.on("SIGTERM", async () => {
  server.close();
  await pool.end();
  process.exit(0);
});
