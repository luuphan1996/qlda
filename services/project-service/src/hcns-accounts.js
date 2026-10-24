"use strict";
const { randomBytes, randomUUID, scrypt: scryptCallback } = require("crypto");
const { promisify } = require("util");

const scrypt = promisify(scryptCallback);
const normalize = (value) => String(value || "").trim().toLowerCase();

// Tài khoản tự tạo cho nhân sự công ty lấy từ API HCNS. Mật khẩu mặc định theo
// quyết định vận hành (2026-10-14); identity-service vẫn bắt đổi ở lần đăng nhập
// đầu (must_change_password) như mọi tài khoản mới khác.
const HCNS_DEFAULT_PASSWORD = "123456";
const HCNS_ACCOUNT_ROLE = "project-leader";
const NON_COMPANY_ROLES = new Set(["ctv", "tts"]);

// Cùng định dạng scrypt$salt$hash với identity-service để đăng nhập kiểm được.
async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await scrypt(String(password || ""), salt, 64);
  return `scrypt$${salt}$${key.toString("hex")}`;
}

// Nhân sự công ty = mã NVxxx, không phải CTV/thực tập sinh, đang làm, có email.
// Mã khác (CTV…, TTS…, ADM…) là cộng tác viên hoặc tài khoản dùng chung.
function isCompanyEmployee(row = {}) {
  const code = String(row.employeeCode || "").trim().toUpperCase();
  if (!/^NV\d+$/.test(code)) return false;
  if ([row.role, row.employeeType].some((value) => NON_COMPANY_ROLES.has(normalize(value)))) return false;
  if (row.isActive === false || row.resignDate) return false;
  return true;
}

function isCompanyStaff(row = {}) {
  return isCompanyEmployee(row) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(row.email || "").trim());
}

function usernameFromEmail(email = "") {
  return normalize(String(email).split("@")[0]).replace(/[^a-z0-9._-]/g, "");
}

function createHcnsAccounts({ pool }) {
  async function ensureAccounts(rows = [], { projectId = null, projectCode = "" } = {}) {
    const byCode = new Map();
    rows.filter(isCompanyStaff).forEach((row) => {
      const code = String(row.employeeCode).trim().toUpperCase();
      if (!byCode.has(code)) byCode.set(code, row);
    });
    if (!byCode.size) return { created: [], skipped: [] };
    const existing = await pool.query(
      "SELECT upper(trim(employee_code)) AS code FROM identity_users WHERE upper(trim(employee_code)) = ANY($1::text[])",
      [[...byCode.keys()]],
    );
    existing.rows.forEach((row) => byCode.delete(row.code));
    const created = [];
    const skipped = [];
    for (const [code, row] of byCode) {
      const email = String(row.email).trim().toLowerCase();
      const taken = await pool.query(
        "SELECT username, lower(email) AS email FROM identity_users WHERE lower(email) = $1 OR username = ANY($2::text[])",
        [email, [usernameFromEmail(email), code.toLowerCase()]],
      );
      if (taken.rows.some((user) => user.email === email)) {
        skipped.push({ employeeCode: code, reason: `Email ${email} đã thuộc tài khoản khác` });
        continue;
      }
      const usedNames = new Set(taken.rows.map((user) => user.username));
      const username = [usernameFromEmail(email), code.toLowerCase()].find((name) => name && !usedNames.has(name));
      if (!username) {
        skipped.push({ employeeCode: code, reason: "Không đặt được username không trùng" });
        continue;
      }
      const id = randomUUID();
      const inserted = await pool.query(
        `INSERT INTO identity_users (
           id, username, password, employee_code, full_name, email, title, department, role_key, status, phone, note,
           must_change_password
         )
         VALUES ($1,$2,$3,$4,$5,$6,'Leader',$10,$7,'active',$8,$9,TRUE)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [
          id,
          username,
          await hashPassword(HCNS_DEFAULT_PASSWORD),
          code,
          String(row.fullName || "").trim(),
          email,
          HCNS_ACCOUNT_ROLE,
          String(row.phone || "").trim(),
          `Tự tạo từ API HCNS${projectCode ? ` (dự án ${projectCode})` : ""}`,
          String(row.department || "").trim(),
        ],
      );
      if (!inserted.rowCount) {
        skipped.push({ employeeCode: code, reason: "Trùng dữ liệu tài khoản khi tạo" });
        continue;
      }
      await pool.query(
        `INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, action, entity_type, entity_id, project_id, details)
         VALUES ($1,'system','Đồng bộ HCNS','system','create','identity_user',$2,$3,$4)`,
        [randomUUID(), id, projectId, { employeeCode: code, username, email, roleKey: HCNS_ACCOUNT_ROLE, source: "hcns-auto-account" }],
      );
      created.push({ id, employeeCode: code, username, fullName: row.fullName });
    }
    return { created, skipped };
  }
  return { ensureAccounts };
}

module.exports = { createHcnsAccounts, isCompanyStaff, isCompanyEmployee, usernameFromEmail, HCNS_DEFAULT_PASSWORD };
