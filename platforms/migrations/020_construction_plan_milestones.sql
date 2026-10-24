-- Chuẩn hoá kế hoạch: mỗi dòng kế hoạch phải gắn với một mốc vòng đời dự án,
-- và phải khai báo là công việc WBS (có sản lượng) hay công việc ngoài.
--
-- milestone_stage cố ý KHÔNG có CHECK ở DB: kế hoạch cũ chưa có cột này nên để
-- NULL, còn bộ giá trị hợp lệ do tầng ứng dụng (PLAN_MILESTONE_STAGES) quyết
-- định — sửa danh mục không phải chạy migration.

ALTER TABLE construction_plan_items
  ADD COLUMN IF NOT EXISTS milestone_stage TEXT;

ALTER TABLE construction_plan_items
  ADD COLUMN IF NOT EXISTS work_kind TEXT NOT NULL DEFAULT 'wbs';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'construction_plan_items_work_kind_check'
  ) THEN
    ALTER TABLE construction_plan_items
      ADD CONSTRAINT construction_plan_items_work_kind_check
      CHECK (work_kind IN ('wbs', 'external'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_construction_plan_items_milestone
  ON construction_plan_items (version_id, milestone_stage);

-- Suy ngược mốc cho dữ liệu cũ theo tên giai đoạn, để bản đang áp dụng không bị
-- trống cột Mốc khi PM mở lại. Dòng nào không đoán được thì để NULL — PM chỉ
-- phải điền lại khi tạo phiên bản điều chỉnh.
WITH phase_stage AS (
  SELECT id,
         version_id,
         CASE
           WHEN content ILIKE '%nghiệm thu%' OR content ILIKE '%bàn giao%' THEN 'ACCEPTANCE'
           WHEN content ILIKE '%pilot%' OR content ILIKE '%thí điểm%' THEN 'PILOT'
           WHEN content ILIKE '%chuẩn bị%' OR content ILIKE '%setup%' OR content ILIKE '%khởi động%' THEN 'SETUP'
           WHEN content ILIKE '%triển khai%' THEN 'ROLLOUT'
           ELSE NULL
         END AS stage
    FROM construction_plan_items
   WHERE item_type = 'phase'
)
UPDATE construction_plan_items item
   SET milestone_stage = phase_stage.stage
  FROM phase_stage
 WHERE phase_stage.stage IS NOT NULL
   AND item.milestone_stage IS NULL
   AND (item.id = phase_stage.id OR item.parent_id = phase_stage.id);

-- Cấp 3 (x.y.z) nhận mốc từ dòng cha cấp 2.
UPDATE construction_plan_items child
   SET milestone_stage = parent.milestone_stage
  FROM construction_plan_items parent
 WHERE child.parent_id = parent.id
   AND child.milestone_stage IS NULL
   AND parent.milestone_stage IS NOT NULL;
