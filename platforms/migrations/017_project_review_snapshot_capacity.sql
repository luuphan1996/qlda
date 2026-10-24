-- Capacity and dependency conversion metadata used by the read-only project
-- review snapshot. Re-applying this migration is safe, including after a
-- partially applied deployment where either column already exists.

ALTER TABLE project_tasks
  ADD COLUMN IF NOT EXISTS planned_capacity_fte NUMERIC(8, 2);

ALTER TABLE project_tasks
  ALTER COLUMN planned_capacity_fte SET DEFAULT 0;

UPDATE project_tasks
   SET planned_capacity_fte = 0
 WHERE planned_capacity_fte IS NULL;

ALTER TABLE project_tasks
  ALTER COLUMN planned_capacity_fte SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'project_tasks_planned_capacity_fte_nonnegative'
       AND conrelid = 'project_tasks'::regclass
  ) THEN
    ALTER TABLE project_tasks
      ADD CONSTRAINT project_tasks_planned_capacity_fte_nonnegative
      CHECK (planned_capacity_fte >= 0);
  END IF;
END $$;

ALTER TABLE project_task_dependencies
  ADD COLUMN IF NOT EXISTS quantity_factor NUMERIC(12, 6);

ALTER TABLE project_task_dependencies
  ALTER COLUMN quantity_factor SET DEFAULT 1;

UPDATE project_task_dependencies
   SET quantity_factor = 1
 WHERE quantity_factor IS NULL;

ALTER TABLE project_task_dependencies
  ALTER COLUMN quantity_factor SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'project_task_dependencies_quantity_factor_positive'
       AND conrelid = 'project_task_dependencies'::regclass
  ) THEN
    ALTER TABLE project_task_dependencies
      ADD CONSTRAINT project_task_dependencies_quantity_factor_positive
      CHECK (quantity_factor > 0);
  END IF;
END $$;

-- Luồng quy đổi đầu vào của FB03_DNG. Hệ số chỉ mô tả quan hệ giữa hai
-- công đoạn; không thay đổi topology đang có vì dependency Tích hợp còn cần PM
-- quyết định giữa kế hoạch thi công và WBS.
UPDATE project_task_dependencies dependency
   SET quantity_factor = CASE
         WHEN LOWER(TRIM(predecessor.work_type)) = 'scan a4'
          AND LOWER(TRIM(successor.work_type)) = 'check scan tài liệu' THEN 1
         WHEN LOWER(TRIM(predecessor.work_type)) = 'scan a3'
          AND LOWER(TRIM(successor.work_type)) = 'check scan tài liệu' THEN 2
         WHEN LOWER(TRIM(predecessor.work_type)) = 'check scan tài liệu'
          AND LOWER(TRIM(successor.work_type)) = 'đặt tên file' THEN 0.25
         WHEN LOWER(TRIM(predecessor.work_type)) = 'đặt tên file'
          AND LOWER(TRIM(successor.work_type)) = 'tích hợp hồ sơ' THEN 1
         ELSE dependency.quantity_factor
       END
  FROM projects project,
       project_tasks predecessor,
       project_tasks successor
 WHERE project.project_code = 'FB03_DNG'
   AND dependency.project_id = project.id
   AND predecessor.id = dependency.predecessor_task_id
   AND successor.id = dependency.successor_task_id
   AND dependency.quantity_factor IS DISTINCT FROM CASE
         WHEN LOWER(TRIM(predecessor.work_type)) = 'scan a4'
          AND LOWER(TRIM(successor.work_type)) = 'check scan tài liệu' THEN 1
         WHEN LOWER(TRIM(predecessor.work_type)) = 'scan a3'
          AND LOWER(TRIM(successor.work_type)) = 'check scan tài liệu' THEN 2
         WHEN LOWER(TRIM(predecessor.work_type)) = 'check scan tài liệu'
          AND LOWER(TRIM(successor.work_type)) = 'đặt tên file' THEN 0.25
         WHEN LOWER(TRIM(predecessor.work_type)) = 'đặt tên file'
          AND LOWER(TRIM(successor.work_type)) = 'tích hợp hồ sơ' THEN 1
         ELSE dependency.quantity_factor
       END;
