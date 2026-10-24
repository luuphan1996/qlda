const { randomUUID, randomBytes, scrypt: scryptCallback } = require("crypto");
const { chmod, rename, writeFile } = require("fs/promises");
const { promisify } = require("util");
const { Pool } = require("../services/project-service/node_modules/pg");

const scrypt = promisify(scryptCallback);
const username = String(process.env.ADMIN_USERNAME || "admin").trim();
const password = String(process.env.ADMIN_NEW_PASSWORD || "");
const passwordFile = String(process.env.ADMIN_PASSWORD_FILE || "").trim();

if (!process.env.DATABASE_URL) throw new Error("Thiếu DATABASE_URL");
if (password.length < 16) throw new Error("ADMIN_NEW_PASSWORD phải có ít nhất 16 ký tự");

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
    const updated = await client.query(
      `UPDATE identity_users
          SET password = $2, must_change_password = TRUE, updated_at = NOW()
        WHERE username = $1
        RETURNING id, username`,
      [username, await hashPassword(password)],
    );
    if (!updated.rowCount) throw new Error(`Không tìm thấy admin ${username}`);
    await client.query("DELETE FROM identity_sessions WHERE user_id = $1", [updated.rows[0].id]);
    await client.query(
      `INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, action, entity_type, entity_id, details)
       VALUES ($1, 'system', 'Security rotation', 'system', 'rotate_password', 'identity_user', $2, $3::jsonb)`,
      [randomUUID(), updated.rows[0].id, JSON.stringify({ username, sessionsRevoked: true, mustChangePassword: true })],
    );
    await client.query("COMMIT");
    if (passwordFile) {
      const temporaryFile = `${passwordFile}.tmp`;
      await writeFile(temporaryFile, `${password}\n`, { mode: 0o600 });
      await chmod(temporaryFile, 0o600);
      await rename(temporaryFile, passwordFile);
    }
    console.log(`Đã xoay mật khẩu và thu hồi toàn bộ session của ${username}.`);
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
