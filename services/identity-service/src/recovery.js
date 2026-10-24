"use strict";
const { randomBytes, randomUUID, createHash, createCipheriv, createDecipheriv } = require("node:crypto");
const digest = (value) => createHash("sha256").update(String(value)).digest("hex");
const GENERIC = "Nếu tài khoản đủ điều kiện, hệ thống sẽ gửi liên kết tới email đã đăng ký. Vui lòng kiểm tra hộp thư và thư rác; nếu chưa có email xác minh, hãy liên hệ quản trị viên.";
const INVALID = "Liên kết không hợp lệ, đã sử dụng hoặc hết hạn. Vui lòng yêu cầu liên kết mới.";

function configuration(env = process.env) {
  const config = { enabled: env.EMAIL_RECOVERY_ENABLED === "true", provider: env.EMAIL_PROVIDER || "resend",
    apiKey: env.RESEND_API_KEY || "", from: env.EMAIL_FROM || "", url: env.PUBLIC_APP_URL || "",
    gmailPassword: env.GMAIL_APP_PASSWORD || "", key: env.EMAIL_OUTBOX_KEY || "", replyTo: env.EMAIL_REPLY_TO || "" };
  if (config.enabled) {
    const url = new URL(config.url);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") throw new Error("PUBLIC_APP_URL phải là HTTPS origin.");
    if (!/^[a-f0-9]{64}$/i.test(config.key)) throw new Error("EMAIL_OUTBOX_KEY cần 32 byte hex.");
    if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(config.from)) throw new Error("EMAIL_FROM phải là địa chỉ email.");
    if (config.provider === "resend" && !config.apiKey) throw new Error("Thiếu RESEND_API_KEY.");
    if (config.provider === "gmail" && (!config.from.endsWith("@gmail.com") || !config.gmailPassword)) throw new Error("Thiếu Gmail hoặc mật khẩu ứng dụng.");
    if (!["resend", "gmail"].includes(config.provider)) throw new Error("Nhà cung cấp email chưa được cấu hình.");
  }
  return config;
}
function encrypt(value, key) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((x) => x.toString("base64")).join(".");
}
function decrypt(value, key) {
  const [iv, tag, body] = value.split(".").map((x) => Buffer.from(x, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(body), decipher.final()]).toString());
}
async function resendSend(config, mail, id) {
  const response = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(10000),
    headers: { authorization: `Bearer ${config.apiKey}`, "content-type": "application/json", "idempotency-key": `qlda-recovery-${id}` },
    body: JSON.stringify({ from: `QLDA <${config.from}>`, to: [mail.to], subject: mail.subject, text: mail.text,
      ...(config.replyTo ? { reply_to: config.replyTo } : {}) }) });
  if (!response.ok) { const error = new Error(`email_http_${response.status}`); error.permanent = response.status >= 400 && response.status < 500 && response.status !== 429; throw error; }
  const result = await response.json();
  if (!result.id) throw new Error("email_missing_id");
  return result.id;
}

async function providerSend(config, mail, id) {
  if (config.provider === "resend") return resendSend(config, mail, id);
  const transport = require("nodemailer").createTransport({ host:"smtp.gmail.com", port:465, secure:true,
    auth:{user:config.from,pass:config.gmailPassword}, connectionTimeout:10000, greetingTimeout:10000, socketTimeout:15000,
    tls:{minVersion:"TLSv1.2"}, logger:false, debug:false });
  try {
    const result=await transport.sendMail({from:{name:"QLDA",address:config.from},to:mail.to,subject:mail.subject,text:mail.text,
      messageId:`<qlda-${id}@gmail.com>`,...(config.replyTo?{replyTo:config.replyTo}:{})});
    if (!result.accepted?.length) throw new Error("email_not_accepted");
    return result.messageId;
  } catch(error) {
    const safe=new Error("email_smtp_failed");
    safe.permanent=error.code==="EAUTH" || (error.responseCode>=500 && error.responseCode<600);
    throw safe;
  } finally {transport.close();}
}

function createRecovery({ pool, hashPassword, verifyPassword, passwordPolicyError, config = configuration(), send = providerSend }) {
  async function init() {
    await pool.query(`
      ALTER TABLE identity_users ADD COLUMN IF NOT EXISTS recovery_verified_email TEXT;
      CREATE TABLE IF NOT EXISTS identity_recovery_tokens (
        id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES identity_users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('reset','verify')), token_hash TEXT NOT NULL UNIQUE,
        email TEXT NOT NULL, password_fingerprint TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
      CREATE TABLE IF NOT EXISTS identity_email_outbox (
        id UUID PRIMARY KEY, token_id UUID REFERENCES identity_recovery_tokens(id) ON DELETE CASCADE,
        payload TEXT, status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
        provider_id TEXT, error_code TEXT, expires_at TIMESTAMPTZ NOT NULL,
        next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
      CREATE INDEX IF NOT EXISTS identity_email_pending ON identity_email_outbox(next_attempt_at) WHERE status = 'pending';
      CREATE TABLE IF NOT EXISTS identity_recovery_limits (
        key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at TIMESTAMPTZ NOT NULL);
      CREATE TABLE IF NOT EXISTS identity_recovery_audit (
        id BIGSERIAL PRIMARY KEY, user_id UUID REFERENCES identity_users(id) ON DELETE SET NULL,
        action TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
      CREATE OR REPLACE FUNCTION invalidate_recovery_email() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.email IS DISTINCT FROM OLD.email THEN NEW.recovery_verified_email = NULL; END IF;
        IF NEW.email IS DISTINCT FROM OLD.email OR NEW.password IS DISTINCT FROM OLD.password OR NEW.status IS DISTINCT FROM OLD.status THEN
          UPDATE identity_recovery_tokens SET used_at = NOW() WHERE user_id = OLD.id AND used_at IS NULL;
        END IF;
        RETURN NEW;
      END $$;
      DROP TRIGGER IF EXISTS identity_recovery_invalidate ON identity_users;
      CREATE TRIGGER identity_recovery_invalidate BEFORE UPDATE ON identity_users FOR EACH ROW EXECUTE FUNCTION invalidate_recovery_email();
    `);
  }
  async function transaction(fn) {
    const db = await pool.connect();
    try { await db.query("BEGIN"); const value = await fn(db); await db.query("COMMIT"); return value; }
    catch (error) { await db.query("ROLLBACK"); throw error; }
    finally { db.release(); }
  }
  async function checkLimit(key, max, seconds) {
    const row = (await pool.query(`INSERT INTO identity_recovery_limits(key,count,expires_at) VALUES($1,1,NOW()+$2*INTERVAL '1 second')
      ON CONFLICT(key) DO UPDATE SET count=CASE WHEN identity_recovery_limits.expires_at<=NOW() THEN 1 ELSE identity_recovery_limits.count+1 END,
      expires_at=CASE WHEN identity_recovery_limits.expires_at<=NOW() THEN NOW()+$2*INTERVAL '1 second' ELSE identity_recovery_limits.expires_at END RETURNING count, GREATEST(1,CEIL(EXTRACT(EPOCH FROM (expires_at-NOW()))))::int AS retry_after`, [digest(key), seconds])).rows[0];
    return { allowed: row.count <= max, retryAfterSeconds: row.retry_after };
  }
  async function limit(key, max, seconds) { return (await checkLimit(key, max, seconds)).allowed; }
  const available = () => config.enabled;
  async function queue(db, mail, tokenId, expires) {
    await db.query("INSERT INTO identity_email_outbox(id,token_id,payload,expires_at) VALUES($1,$2,$3,$4)",
      [randomUUID(), tokenId, encrypt(mail, config.key), expires]);
  }
  async function request(kind, payload, ip) {
    if (!available()) return { status: 503, body: { error: "Khôi phục qua email chưa được kích hoạt. Vui lòng liên hệ quản trị viên." } };
    const started = Date.now();
    const generic = { status: 202, body: { message: GENERIC } };
    const throttled = (result, hourly = false) => kind === "verify"
      ? { status: 429, body: { error: hourly
        ? `Đã đạt giới hạn 3 yêu cầu trong một giờ. Bạn có thể thử lại sau ${Math.ceil(result.retryAfterSeconds / 60)} phút.`
        : `Yêu cầu vừa được tiếp nhận. Vui lòng chờ ${result.retryAfterSeconds} giây trước khi gửi lại.`,
        retryAfterSeconds: result.retryAfterSeconds } }
      : generic;
    try {
      const identifier = String(payload.identifier || "").trim().toLowerCase().slice(0,160);
      if (!await limit(`request-ip:${ip}`, 30, 3600)) return { status: 429, body: { error: "Quá nhiều yêu cầu. Vui lòng thử lại sau." } };
      if (!identifier) return kind === "verify" ? {status:400,body:{error:"Vui lòng nhập tài khoản QLDA."}} : generic;
      // Cooldown refusals must not consume the hourly request allowance.
      const minute = await checkLimit(`request-minute:${identifier}`, 1, 60);
      if (!minute.allowed) return throttled(minute);
      const hour = await checkLimit(`request-id:${identifier}`, 3, 3600);
      if (!hour.allowed) return throttled(hour, true);
      const result = await transaction(async (db) => {
        const users = (await db.query("SELECT * FROM identity_users WHERE LOWER(username)=$1 OR LOWER(email)=$1 ORDER BY id FOR UPDATE", [identifier])).rows;
        const user = users.length === 1 ? users[0] : null;
        if (kind === "verify") {
          // Only reveal profile requirements after proving the current password.
          if (!user || user.status !== "active" || !await verifyPassword(String(payload.password || "").trim(), user.password)) {
            return { status: 401, body: { error: "Tài khoản hoặc mật khẩu chưa đúng, hoặc tài khoản đang bị khóa. Hãy dùng tài khoản và mật khẩu đăng nhập QLDA." } };
          }
          if (user.must_change_password) return { status: 403, body: { error: "Tài khoản cần đổi mật khẩu lần đầu. Hãy đăng nhập QLDA, đổi mật khẩu rồi quay lại xác minh email." } };
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email) || /\.(local|invalid|test)$/i.test(user.email)) {
            return { status: 400, body: { error: "Email trong hồ sơ chưa dùng để nhận thư được. Hãy đăng nhập QLDA → Hồ sơ cá nhân, lưu địa chỉ Gmail hoặc email công ty bạn đang dùng rồi xác minh lại." } };
          }
          if (user.recovery_verified_email === user.email) return { status: 200, body: { message: "Email trong hồ sơ đã được xác minh. Bạn có thể dùng Quên mật khẩu khi cần." } };
        } else if (!user || user.status !== "active" || user.recovery_verified_email !== user.email
          || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email) || /\.(local|invalid|test)$/i.test(user.email)) return generic;
        const accountMinute = await checkLimit(`account-minute:${user.id}`, 1, 60);
        if (!accountMinute.allowed) return throttled(accountMinute);
        const accountHour = await checkLimit(`account:${user.id}`, 3, 3600);
        if (!accountHour.allowed) return throttled(accountHour, true);
        const token = randomBytes(32).toString("hex"), id = randomUUID(), expires = new Date(Date.now()+15*60000);
        await db.query("UPDATE identity_recovery_tokens SET used_at=NOW() WHERE user_id=$1 AND kind=$2 AND used_at IS NULL", [user.id,kind]);
        await db.query("INSERT INTO identity_recovery_tokens(id,user_id,kind,token_hash,email,password_fingerprint,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7)",
          [id,user.id,kind,digest(token),user.email,digest(user.password),expires]);
        const link = `${config.url.replace(/\/$/, "")}/recovery.html#${kind}=${token}`;
        await queue(db, { to:user.email, subject:kind === "reset" ? "QLDA — Đặt lại mật khẩu" : "QLDA — Xác minh email",
          text:`${kind === "reset" ? "Đặt lại mật khẩu" : "Xác minh email khôi phục"} QLDA tại:\n${link}\n\nLiên kết dùng một lần, hết hạn sau 15 phút. Nếu bạn không yêu cầu, hãy bỏ qua thư này. Không chia sẻ liên kết với người khác.` }, id, expires);
        if (kind === "verify") {
          const [name, domain] = user.email.split("@");
          return { status: 202, body: { message: `Đã đưa thư xác minh tới ${name.slice(0,2)}***@${domain} vào hàng đợi gửi. Vui lòng kiểm tra hộp thư và thư rác sau ít phút. Liên kết có hiệu lực 15 phút. Nếu chưa nhận được, liên hệ quản trị viên để kiểm tra trạng thái gửi.` } };
        }
        return generic;
      });
      return result;
    } finally { await new Promise((resolve) => setTimeout(resolve, Math.max(0, 500 + Math.random()*150 - (Date.now()-started)))); }
  }
  async function consume(kind, payload, ip) {
    if (!available()) return { status:503, body:{error:"Khôi phục qua email chưa được kích hoạt."} };
    if (!await limit(`consume:${ip}`, 30, 600)) return { status:429, body:{error:"Quá nhiều yêu cầu. Vui lòng thử lại sau."} };
    const token = String(payload.token || "");
    if (!/^[a-f0-9]{64}$/.test(token)) return { status:400, body:{error:INVALID} };
    let nextHash;
    if (kind === "reset") {
      const next = String(payload.newPassword || "").trim();
      const error = next.length > 256 ? "Mật khẩu quá dài." : passwordPolicyError(next);
      if (error) return { status:400, body:{error} };
      if (next !== String(payload.confirmPassword || "").trim()) return { status:400, body:{error:"Hai mật khẩu chưa khớp."} };
      nextHash = await hashPassword(next);
    }
    return transaction(async (db) => {
      const match = (await db.query("SELECT user_id FROM identity_recovery_tokens WHERE token_hash=$1 AND kind=$2", [digest(token),kind])).rows[0];
      if (!match) return { status:400, body:{error:INVALID} };
      const user = (await db.query("SELECT * FROM identity_users WHERE id=$1 FOR UPDATE", [match.user_id])).rows[0];
      const row = (await db.query("SELECT * FROM identity_recovery_tokens WHERE token_hash=$1 AND kind=$2 AND used_at IS NULL AND expires_at>NOW() FOR UPDATE", [digest(token),kind])).rows[0];
      if (!row || !user || user.status !== "active" || row.email !== user.email || row.password_fingerprint !== digest(user.password)
        || (kind === "reset" && user.recovery_verified_email !== user.email)) return { status:400, body:{error:INVALID} };
      await db.query("UPDATE identity_recovery_tokens SET used_at=NOW() WHERE id=$1", [row.id]);
      if (kind === "verify") {
        await db.query("UPDATE identity_users SET recovery_verified_email=email WHERE id=$1", [user.id]);
      } else {
        await db.query("UPDATE identity_users SET password=$2,must_change_password=FALSE,updated_at=NOW() WHERE id=$1", [user.id,nextHash]);
        await db.query("DELETE FROM identity_sessions WHERE user_id=$1", [user.id]);
        await queue(db, { to:user.email, subject:"QLDA — Mật khẩu đã được thay đổi", text:"Mật khẩu QLDA của bạn vừa được thay đổi. Các phiên đăng nhập cũ đã bị thu hồi. Nếu bạn không thực hiện thao tác này, hãy liên hệ quản trị viên ngay." }, null, new Date(Date.now()+23*3600000));
      }
      await db.query("INSERT INTO identity_recovery_audit(user_id,action) VALUES($1,$2)", [user.id,kind]);
      return {status:200, body:{message:kind === "verify" ? "Đã xác minh email. Bạn có thể dùng email này để khôi phục mật khẩu." : "Đã đổi mật khẩu và thu hồi các phiên cũ. Vui lòng đăng nhập lại."}};
    });
  }
  let busy = false;
  async function tick() {
    if (!available() || busy) return;
    busy = true;
    try {
      await transaction(async (db) => {
        // One sender across processes; quota counters are durable and UTC based.
        if (!(await db.query("SELECT pg_try_advisory_xact_lock(92837152) AS locked")).rows[0].locked) return;
        await db.query("UPDATE identity_email_outbox SET payload=NULL,status='expired' WHERE status='pending' AND expires_at<=NOW()");
        await db.query("UPDATE identity_email_outbox o SET payload=NULL,status='cancelled' FROM identity_recovery_tokens t WHERE o.token_id=t.id AND o.status='pending' AND t.used_at IS NOT NULL");
        const row=(await db.query("SELECT * FROM identity_email_outbox WHERE status='pending' AND next_attempt_at<=NOW() ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED")).rows[0];
        if (!row) return;
        const now = new Date(), day = now.toISOString().slice(0,10), month=day.slice(0,7);
        // Reserve attempts, including ambiguous timeouts. Conservative Free guard.
        if (!await limit(`mail-day:${day}`,90,172800) || !await limit(`mail-month:${month}`,2700,35*86400)) {
          await db.query("UPDATE identity_email_outbox SET next_attempt_at=NOW()+INTERVAL '5 minutes',error_code='free_quota' WHERE id=$1",[row.id]); return;
        }
        try {
          const id = await send(config,decrypt(row.payload,config.key),row.id);
          await db.query("UPDATE identity_email_outbox SET status='accepted',payload=NULL,provider_id=$2,attempts=attempts+1,error_code=NULL WHERE id=$1",[row.id,id]);
        } catch(error) {
          const failed=Boolean(error.permanent)||row.attempts>=4;
          await db.query("UPDATE identity_email_outbox SET status=$2,payload=CASE WHEN $2='failed' THEN NULL ELSE payload END,attempts=attempts+1,error_code=$3,next_attempt_at=NOW()+$4*INTERVAL '1 second' WHERE id=$1",
            [row.id,failed?"failed":"pending",/^email_http_\d+$/.test(error.message)?error.message:"email_send_failed",Math.min(300,15*2**row.attempts)]);
        }
      });
    } finally {busy=false;}
  }
  async function cleanup() {
    await pool.query("DELETE FROM identity_recovery_limits WHERE expires_at<NOW(); DELETE FROM identity_email_outbox WHERE created_at<NOW()-INTERVAL '30 days'; DELETE FROM identity_recovery_tokens WHERE expires_at<NOW()-INTERVAL '2 days'; DELETE FROM identity_recovery_audit WHERE created_at<NOW()-INTERVAL '90 days'");
  }
  function start() {
    if (!available()) return;
    setInterval(()=>tick().catch(()=>console.warn("[recovery] email worker failed")),2000).unref();
    setInterval(()=>cleanup().catch(()=>console.warn("[recovery] cleanup failed")),3600000).unref();
  }
  return { init, request, consume, tick, start, available, cleanup };
}
module.exports={createRecovery,configuration,encrypt,decrypt,resendSend};
