'use strict';
// Catalog nghiệp vụ nhỏ, dùng chung hai service; KHÔNG thay thế vai mặc định.
const fs = require('fs');
const path = require('path');
const VERSION = '2026-11-01-business-v1';
const MANAGER_ROLES = Object.freeze(['project-admin', 'department-leadership']);
const RECIPIENT_ROLES = Object.freeze(['project-admin', 'project-manager', 'project-leader', 'project-support']);
const CATALOG = Object.freeze([
  {key:'cost.payment.pm_review',label:'Kiểm tra đề nghị thanh toán — bước PM',group:'Thanh toán',projectScoped:true,additiveOnly:true},
  {key:'cost.payment.final_review',label:'Duyệt cuối đề nghị thanh toán',group:'Thanh toán',projectScoped:true,additiveOnly:true},
  {key:'cost.travel.pm_review',label:'Kiểm tra công tác phí — bước PM',group:'Công tác phí',projectScoped:true,additiveOnly:true},
  {key:'cost.travel.final_review',label:'Duyệt cuối công tác phí',group:'Công tác phí',projectScoped:true,additiveOnly:true},
  {key:'attendance.update',label:'Cập nhật chấm công trong dự án',group:'Chấm công',projectScoped:true,additiveOnly:true},
  {key:'attendance.review_day',label:'Duyệt công theo ngày — không duyệt lương',group:'Chấm công',projectScoped:true,additiveOnly:true},
].map(Object.freeze));
const KEYS = new Set(CATALOG.map(x=>x.key));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const roleKey = actor => actor?.role_key || actor?.roleKey || '';
const canManageBusinessAccess = actor => MANAGER_ROLES.includes(roleKey(actor));
const canReceiveBusinessAccess = actor => RECIPIENT_ROLES.includes(roleKey(actor));
function costPermission(costType,stage) {
  if (!['leader','payments'].includes(costType) || !['pm','final'].includes(stage)) return '';
  return `cost.${costType==='leader'?'travel':'payment'}.${stage==='pm'?'pm_review':'final_review'}`;
}
function hasBusinessGrant(actor,permission,projectId) {
  // Kể cả dữ liệu grant sai do thao tác DB cũng không biến kỹ thuật thành người duyệt.
  if (!canReceiveBusinessAccess(actor) || !KEYS.has(permission) || !UUID.test(String(projectId||''))) return false;
  const id=String(projectId).toLowerCase();
  return (Array.isArray(actor?.businessGrants)?actor.businessGrants:[]).some(g=>g.permission===permission && String(g.projectId||'').toLowerCase()===id);
}
async function listBusinessGrants(db,userId) {
  if (!UUID.test(String(userId||''))) return [];
  const rows=(await db.query(`SELECT permission,project_id,granted_by,granted_at,reason FROM identity_business_permission_grants WHERE user_id=$1 AND revoked_at IS NULL ORDER BY project_id,permission`,[userId])).rows;
  return rows.filter(r=>KEYS.has(r.permission)).map(r=>({permission:r.permission,projectId:r.project_id,source:'custom',grantedBy:r.granted_by,grantedAt:r.granted_at,reason:r.reason}));
}
async function ensureBusinessSchema(pool) {
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(fs.readFileSync(path.resolve(__dirname,'../../migrations/025_user_business_permissions.sql'),'utf8'));
    await client.query('COMMIT');
  } catch(e) {await client.query('ROLLBACK');throw e;} finally {client.release();}
}
module.exports={VERSION,CATALOG,MANAGER_ROLES,RECIPIENT_ROLES,UUID,roleKey,canManageBusinessAccess,canReceiveBusinessAccess,costPermission,hasBusinessGrant,listBusinessGrants,ensureBusinessSchema};
