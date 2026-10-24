const fs = require("fs");
const path = require("path");
const { randomBytes, randomUUID, scrypt: scryptCallback } = require("crypto");
const { promisify } = require("util");
const { Pool } = require("../services/project-service/node_modules/pg");

const scrypt = promisify(scryptCallback);
const outputPath = path.resolve(process.env.OUTPUT_PATH || ".native/pending-user-temporary-passwords.tsv");
const sharedTemporaryPassword = String(process.env.SHARED_TEMPORARY_PASSWORD || "");

if (!process.env.DATABASE_URL) throw new Error("Thiếu DATABASE_URL");
if (sharedTemporaryPassword && sharedTemporaryPassword.length < 6) {
  throw new Error("SHARED_TEMPORARY_PASSWORD phải có ít nhất 6 ký tự");
}

async function hashPassword(value) {
  const salt = randomBytes(16).toString("hex");
  const key = await scrypt(value, salt, 64);
  return `scrypt$${salt}$${key.toString("hex")}`;
}

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const users = await client.query(
      `SELECT id, username, employee_code, full_name
         FROM identity_users
        WHERE must_change_password = TRUE AND username <> 'admin'
        ORDER BY username
        FOR UPDATE`,
    );
    const credentials = [];
    for (const user of users.rows) {
      const temporaryPassword = sharedTemporaryPassword || randomBytes(18).toString("base64url");
      await client.query(
        "UPDATE identity_users SET password = $2, updated_at = NOW() WHERE id = $1",
        [user.id, await hashPassword(temporaryPassword)],
      );
      await client.query("DELETE FROM identity_sessions WHERE user_id = $1", [user.id]);
      credentials.push([user.username, user.employee_code, user.full_name, temporaryPassword]);
    }
    await client.query(
      `INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, action, entity_type, entity_id, details)
       VALUES ($1, 'system', 'Security rotation', 'system', 'rotate_pending_passwords', 'identity_user', '', $2::jsonb)`,
      [randomUUID(), JSON.stringify({
        count: credentials.length,
        sessionsRevoked: true,
        uniqueTemporaryPasswords: !sharedTemporaryPassword,
        sharedTemporaryPassword: Boolean(sharedTemporaryPassword),
      })],
    );
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, ["username\temployee_code\tfull_name\ttemporary_password", ...credentials.map((row) => row.join("\t"))].join("\n") + "\n", { mode: 0o600 });
    fs.chmodSync(outputPath, 0o600);
    await client.query("COMMIT");
    console.log(`Đã xoay ${credentials.length} mật khẩu tạm; danh sách bàn giao lưu tại ${outputPath}.`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
