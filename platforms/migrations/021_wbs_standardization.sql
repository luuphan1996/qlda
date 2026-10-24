-- Chuẩn hoá WBS: đầu việc chỉ còn định nghĩa công việc.
--
-- Mốc và ngày trở thành giá trị dẫn xuất từ kế hoạch thi công (xem migration
-- 020 + validatePlanForSubmit): đầu việc lập TRƯỚC kế hoạch nên lúc tạo chưa có
-- ngày, và mốc thì lấy theo dòng kế hoạch gắn nó chứ không nhập lần hai.

-- 1) Mốc: bỏ NOT NULL/DEFAULT, chuyển thành giá trị dẫn xuất.
ALTER TABLE project_tasks ALTER COLUMN milestone_code DROP NOT NULL;
ALTER TABLE project_tasks ALTER COLUMN milestone_code DROP DEFAULT;

-- 2) Ngày: chỉ việc ngoài mới bắt buộc, việc dự án ăn theo kế hoạch.
ALTER TABLE project_tasks ALTER COLUMN start_date DROP NOT NULL;
ALTER TABLE project_tasks ALTER COLUMN end_date DROP NOT NULL;

-- 3) Bổ sung các cột trước đây chỉ có trong migration cũ, để DDL bootstrap khép kín.
ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS pipeline_stage_code TEXT;
ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS task_kind TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS parent_task_id UUID REFERENCES project_tasks(id) ON DELETE SET NULL;
ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS baseline_volume NUMERIC(14, 2);
ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS target_productivity NUMERIC(12, 2);
ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS dependency_note TEXT DEFAULT '';
ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS delivery_output_factor NUMERIC(12, 4);
ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS planned_capacity_fte NUMERIC(10, 2);

-- 4) Backfill mốc + ngày từ kế hoạch đang áp dụng, qua wbs_reference.
--    Khớp tên không phân biệt hoa thường, đúng như getPlanWbsReconciliation.
WITH active_plan AS (
  SELECT id, project_id FROM construction_plan_versions WHERE status = 'active'
), plan_rows AS (
  SELECT p.project_id,
         lower(btrim(i.wbs_reference)) AS ref,
         min(i.start_date) AS start_date,
         max(i.end_date)   AS end_date,
         min(i.milestone_stage) FILTER (WHERE i.milestone_stage IS NOT NULL) AS milestone_stage
    FROM construction_plan_items i
    JOIN active_plan p ON p.id = i.version_id
   WHERE i.wbs_reference IS NOT NULL
     AND btrim(i.wbs_reference) <> ''
     AND i.wbs_reference !~* '^kh[oô]ng g[aắ]n'
   GROUP BY p.project_id, lower(btrim(i.wbs_reference))
)
UPDATE project_tasks t
   SET milestone_code = COALESCE(r.milestone_stage, t.milestone_code),
       start_date     = COALESCE(r.start_date, t.start_date),
       end_date       = COALESCE(r.end_date, t.end_date),
       updated_at     = NOW()
  FROM plan_rows r
 WHERE r.project_id = t.project_id
   AND (lower(btrim(t.work_content)) = r.ref OR lower(btrim(t.work_type)) = r.ref)
   AND COALESCE(t.task_kind, 'normal') = 'normal';

-- 5) Mốc cũ (TIEP_NHAN/TRIEN_KHAI/...) không còn thuộc bộ mốc kế hoạch thì bỏ trống,
--    để bảng tiến độ theo mốc chỉ đọc mốc thật sự đến từ kế hoạch.
UPDATE project_tasks
   SET milestone_code = NULL
 WHERE milestone_code IS NOT NULL
   AND milestone_code NOT IN ('SETUP', 'PILOT', 'ROLLOUT', 'ACCEPTANCE', 'MILESTONE');

-- 6) Dọn danh mục mốc cũ của WBS (9 mã TIEP_NHAN…DONG_DU_AN).
--    Chỉ xoá mốc giai đoạn không còn đầu việc nào trỏ tới và không phải mốc
--    nghiệm thu sinh từ kế hoạch — tránh đụng dữ liệu người dùng đã dùng thật.
DELETE FROM project_milestones m
 WHERE COALESCE(m.milestone_type, 'phase') <> 'checkpoint'
   AND m.code NOT IN ('SETUP', 'PILOT', 'ROLLOUT', 'ACCEPTANCE', 'MILESTONE')
   AND NOT EXISTS (
     SELECT 1 FROM project_tasks t
      WHERE t.project_id = m.project_id AND t.milestone_code = m.code
   );

-- 7) Trọng số mốc = tổng tỉ trọng đầu việc gắn mốc đó (giá trị dẫn xuất).
UPDATE project_milestones m
   SET weight = COALESCE((
         SELECT SUM(t.weight)
           FROM project_tasks t
          WHERE t.project_id = m.project_id
            AND t.milestone_code = m.code
            AND COALESCE(t.task_kind, 'normal') <> 'rework'
       ), 0),
       updated_at = NOW()
 WHERE COALESCE(m.milestone_type, 'phase') <> 'checkpoint';
