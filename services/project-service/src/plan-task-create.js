"use strict";
const {normalizeItemNo,isAncestorNo}=require("./plan-cpm");
const {randomUUID}=require('crypto');
const fail=(message,statusCode=400)=>Object.assign(new Error(message),{statusCode});
async function createTaskFromPlan({pool,projectId,versionId,itemId,payload,validate,headcount=()=>0}) {
  const db=await pool.connect();
  try {
    await db.query('BEGIN');
    const project=(await db.query('SELECT * FROM projects WHERE id=$1 FOR UPDATE',[projectId])).rows[0];
    const plan=(await db.query('SELECT * FROM construction_plan_versions WHERE id=$1 AND project_id=$2 FOR UPDATE',[versionId,projectId])).rows[0];
    if (!plan) throw fail('Không tìm thấy kế hoạch thuộc dự án.',404);
    if (plan.status!=='draft') throw fail('Chỉ thêm công việc từ bản nháp. Hãy tạo phiên bản điều chỉnh nếu kế hoạch đã được duyệt.',409);
    const items=(await db.query('SELECT *,start_date::text AS start_date,end_date::text AS end_date FROM construction_plan_items WHERE version_id=$1 AND project_id=$2 ORDER BY sort_order',[versionId,projectId])).rows;
    const row=items.find(item=>item.id===itemId);
    if (!row) throw fail('Dòng kế hoạch đã thay đổi. Hãy tải lại kế hoạch và chọn lại dòng.',409);
    const no=normalizeItemNo(row.item_no);
    if (no && items.some(item=>isAncestorNo(no,normalizeItemNo(item.item_no)))) throw fail('Chọn dòng công việc chi tiết, không chọn dòng tổng hợp.');
    if (!row.start_date || !row.end_date) throw fail('Dòng kế hoạch phải có đủ ngày bắt đầu và kết thúc.');
    if (row.wbs_reference && !/^kh[oô]ng g[aắ]n/i.test(row.wbs_reference)) throw fail('Dòng kế hoạch đã gắn công việc. Không tạo trùng.',409);
    const external=row.work_kind==='external';
    const task={...payload,taskKind:external?'external':'normal',workType:row.content,workContent:row.content,startDate:row.start_date,endDate:row.end_date};
    const error=validate(task,project);
    if(error) throw fail(error);
    const duplicate=await db.query('SELECT id FROM project_tasks WHERE project_id=$1 AND lower(trim(work_type))=lower(trim($2))',[projectId,row.content]);
    if(duplicate.rowCount) throw fail('Đã có công việc cùng tên. Hãy chọn công việc đó trong cột WBS tham chiếu.',409);
    const total=(await db.query('SELECT coalesce(sum(weight),0)::numeric total FROM project_tasks WHERE project_id=$1',[projectId])).rows[0].total;
    if(Number(total)+Number(task.weight||0)>100.5) throw fail('Tổng tỉ trọng công việc không được vượt 100%.');
    const id=randomUUID();
    const result=await db.query(`INSERT INTO project_tasks(id,project_id,assignee,work_type,work_content,productivity_hours,work_volume,volume_unit,weight,task_kind,start_date,end_date,status,note,baseline_volume,target_productivity,planned_capacity_fte)
      VALUES($1,$2,$3,$4,$4,$5,$6,$7,$8,$9,$10,$11,'planned',$12,$6,$5,$13) RETURNING *`,
      [id,projectId,external?'':String(task.assignee||''),row.content,Number(task.productivityHours||0),Number(task.workVolume||0),String(task.volumeUnit||''),Number(task.weight||0),task.taskKind,row.start_date,row.end_date,String(task.note||''),headcount(task) ?? 0]);
    await db.query('UPDATE construction_plan_items SET wbs_reference=$1 WHERE id=$2 AND version_id=$3',[row.content,itemId,versionId]);
    await db.query('UPDATE construction_plan_versions SET updated_at=NOW() WHERE id=$1',[versionId]);
    await db.query('COMMIT');
    return result.rows[0];
  } catch(error) {await db.query('ROLLBACK');throw error;} finally {db.release();}
}
module.exports={createTaskFromPlan};
