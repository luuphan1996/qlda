"use strict";
const {normalizeItemNo,isAncestorNo}=require("./plan-cpm");
// Read-only startup summary. Counts do not approve payroll, WBS or estimates.
async function getProjectStartup(pool, projectId) {
  const result = await pool.query(`SELECT
    (SELECT startup_staff_confirmed FROM projects WHERE id=$1) AS staff_confirmed,
    (SELECT count(*)::int FROM project_salary_profiles WHERE project_id=$1) AS profiles,
    (SELECT count(*)::int FROM project_staff WHERE project_id=$1 AND status='active') AS staff,
    (SELECT count(*)::int FROM project_tasks WHERE project_id=$1) AS tasks,
    (SELECT jsonb_build_object('status',v.status,'items',coalesce((SELECT jsonb_agg(jsonb_build_object('itemNo',i.item_no,'workKind',i.work_kind,'reference',i.wbs_reference)) FROM construction_plan_items i WHERE i.version_id=v.id),'[]'::jsonb))
       FROM construction_plan_versions v WHERE v.project_id=$1 AND v.status IN ('draft','submitted','active') ORDER BY CASE WHEN v.status='active' THEN 0 ELSE 1 END, v.version DESC LIMIT 1) AS plan,
    (SELECT jsonb_agg(work_type) FROM project_tasks WHERE project_id=$1) AS task_names,
    (SELECT state FROM project_cost_state WHERE project_id=$1) AS cost`, [projectId]);
  const row = result.rows[0];
  const state = row.cost || {};
  const estimates = (state.estimateRows || []).filter(item => !state.activeEstimateVersionId || item.versionId === state.activeEstimateVersionId);
  const planItems=row.plan?.items || [];
  const names=new Set((row.task_names||[]).map(name=>String(name).trim().toLowerCase()));
  const leaves=planItems.filter(item=>!item.itemNo || !planItems.some(other=>isAncestorNo(normalizeItemNo(item.itemNo),normalizeItemNo(other.itemNo))));
  const linked=leaves.length>0 && leaves.every(item=>item.workKind==='external' || names.has(String(item.reference||'').trim().toLowerCase()));
  const planReady=planItems.length>0 && linked && Number(row.tasks)>0;
  const steps = [
    { key:'salary', title:'Cập nhật profile lương', tab:'cost', costTab:'salary', count:row.profiles, optional:false },
    { key:'staff', title:'Thêm nhân sự nếu có', tab:'staff', count:row.staff, optional:true },
    { key:'wbs', title:'Lập kế hoạch → Thêm công việc từ kế hoạch', tab:'timeline', count:planReady?row.tasks:0, planRows:planItems.length, linked, optional:false },
    { key:'estimate', title:'Dự toán', tab:'cost', costTab:'estimate', count:estimates.length, optional:false },
  ].map(step=>({...step, status:step.count>0?'present':step.key==='staff' && row.staff_confirmed?'confirmed':'pending'}));
  const next = steps.find(step=>!['present','confirmed'].includes(step.status));
  return {projectId, steps, ready:!next, next:next || null};
}
function setupResourceAllowed(startup, method, parts) {
  if (startup.ready || parts[2] === 'startup') return true;
  if (method === 'GET' && parts.length === 2) return true;
  const commonRead = ['tasks','milestones','staff','salary-profiles','cost-store','settings','health','control-room','navigation-summary','intelligence','leaders','wbs-progress','checklist','checkin-staff-preview','construction-plans','progress-detail','progress-recommendations'];
  if (method === 'GET') return commonRead.includes(parts[2]);
  const resource = parts[2];
  if (startup.next.key === 'salary') return resource === 'salary-profiles' || (resource==='settings' && parts[3]==='salary');
  if (startup.next.key === 'staff') return ['staff','staff-import','checkin-staff-sync'].includes(resource);
  if (startup.next.key === 'wbs') return ['construction-plans','milestones','wbs'].includes(resource);
  if (startup.next.key === 'estimate') return ['cost-store','construction-plans'].includes(resource);
  return false;
}
module.exports = {getProjectStartup,setupResourceAllowed};
