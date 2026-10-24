ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS delivery_output_unit TEXT NOT NULL DEFAULT '';

ALTER TABLE project_tasks
  ADD COLUMN IF NOT EXISTS delivery_output_factor NUMERIC(12, 4) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'project_tasks_delivery_output_factor_nonnegative'
  ) THEN
    ALTER TABLE project_tasks
      ADD CONSTRAINT project_tasks_delivery_output_factor_nonnegative
      CHECK (delivery_output_factor >= 0);
  END IF;
END $$;

UPDATE projects
   SET delivery_output_unit = 'Trang A4 quy đổi',
       updated_at = NOW()
 WHERE project_code = 'FB03_DNG'
   AND delivery_output_unit = '';

UPDATE project_tasks
   SET delivery_output_factor = CASE
         WHEN LOWER(TRIM(work_type)) = 'scan a4'
           OR LOWER(TRIM(work_content)) = 'scan a4' THEN 1
         WHEN LOWER(TRIM(work_type)) = 'scan a3'
           OR LOWER(TRIM(work_content)) = 'scan a3' THEN 2
         ELSE 0
       END,
       updated_at = NOW()
 WHERE project_id IN (
   SELECT id FROM projects WHERE project_code = 'FB03_DNG'
 )
   AND COALESCE(task_kind, 'normal') = 'normal'
   AND delivery_output_factor IS DISTINCT FROM CASE
         WHEN LOWER(TRIM(work_type)) = 'scan a4'
           OR LOWER(TRIM(work_content)) = 'scan a4' THEN 1
         WHEN LOWER(TRIM(work_type)) = 'scan a3'
           OR LOWER(TRIM(work_content)) = 'scan a3' THEN 2
         ELSE 0
       END;

CREATE INDEX IF NOT EXISTS idx_project_tasks_delivery_output
  ON project_tasks(project_id, delivery_output_factor)
  WHERE delivery_output_factor > 0;
