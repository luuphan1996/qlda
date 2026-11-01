#!/usr/bin/env node
'use strict';
// Chỉ chuyển đúng hai tài khoản đã được người vận hành xác minh. Mặc định chỉ xem trước.
const { Pool } = require('../services/identity-service/node_modules/pg');
const args = process.argv.slice(2);
function value(flag) { const n = args.indexOf(flag); return n < 0 ? '' : args[n + 1] || ''; }
async function main() {
  const systemId = value('--system-user-id'), projectId = value('--project-user-id');
  const systemName = value('--system-username'), projectName = value('--project-username');
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(systemId) || !uuid.test(projectId) || systemId === projectId || !systemName || !projectName) {
    throw new Error('Cần hai UUID khác nhau và username đã xác minh: --system-user-id UUID --system-username USER --project-user-id UUID --project-username USER. Mặc định dry-run; --apply mới ghi.');
  }
  if (!process.env.DATABASE_URL) throw new Error('Chưa có DATABASE_URL do người vận hành cung cấp.');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Cùng khóa với dịch vụ tài khoản khi bảo vệ Admin hệ thống cuối cùng.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('identity-system-admin-guard'))");
    const rows = (await client.query('SELECT id, username, full_name, role_key, status FROM identity_users WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[systemId, projectId]])).rows;
    const s = rows.find(r => r.id === systemId), p = rows.find(r => r.id === projectId);
    if (!s || !p || s.username !== systemName || p.username !== projectName) throw new Error('ID/username không khớp. Dừng, không gán tài khoản theo họ tên.');
    if (![s, p].every(r => r.status === 'active')) throw new Error('Cả hai tài khoản phải đang hoạt động.');
    if (!['project-admin', 'system-admin'].includes(s.role_key) || p.role_key !== 'project-admin') throw new Error('Vai hiện tại không đúng phương án đã duyệt; không tự nâng tài khoản khác.');
    const plan = { mode: args.includes('--apply') ? 'apply' : 'dry-run', system: { id: s.id, username: s.username, from: s.role_key, to: 'system-admin' }, project: { id: p.id, username: p.username, from: p.role_key, to: 'project-admin' } };
    if (args.includes('--apply')) {
      await client.query("UPDATE identity_users SET role_key='system-admin', updated_at=NOW() WHERE id=$1", [s.id]);
      // Không sửa tên, mật khẩu, role của Admin dự án hoặc của PM/BLĐ.
      await client.query("INSERT INTO audit_logs(id,actor_id,actor_name,actor_role,action,entity_type,entity_id,details) VALUES(gen_random_uuid(),'operator','Chuyển đổi hai nhóm Admin','system-admin','role-migration','identity_user',$1,$2::jsonb)", [s.id, JSON.stringify(plan)]);
      await client.query('COMMIT');
      const verified = (await pool.query('SELECT id,role_key,status FROM identity_users WHERE id=ANY($1::uuid[])', [[systemId, projectId]])).rows;
      if (!verified.some(r => r.id === systemId && r.role_key === 'system-admin' && r.status === 'active') || !verified.some(r => r.id === projectId && r.role_key === 'project-admin' && r.status === 'active')) throw new Error('Không xác minh được kết quả sau ghi.');
    } else await client.query('ROLLBACK');
    console.log(JSON.stringify(plan, null, 2));
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
  finally { client.release(); await pool.end(); }
}
main().catch(() => { console.error('Không thực hiện chuyển đổi. Kiểm tra UUID/username, vai, trạng thái và kết nối DB; không in thông tin kết nối hoặc lỗi SQL có thể chứa dữ liệu nhạy cảm.'); process.exitCode = 1; });
