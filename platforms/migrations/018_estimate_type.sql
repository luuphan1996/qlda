-- Phân loại phiên bản dự toán: bản Pilot (triển khai thí điểm) và bản Đồng loạt
-- (triển khai đại trà, đã bao gồm chi phí Pilot như một dòng riêng).
-- Dữ liệu cũ mặc định là bản Đồng loạt để hiển thị y nguyên sau khi nâng cấp.

ALTER TABLE project_estimate_versions
  ADD COLUMN IF NOT EXISTS estimate_type TEXT NOT NULL DEFAULT 'mass_rollout';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'project_estimate_versions_estimate_type_check'
  ) THEN
    ALTER TABLE project_estimate_versions
      ADD CONSTRAINT project_estimate_versions_estimate_type_check
      CHECK (estimate_type IN ('pilot', 'mass_rollout'));
  END IF;
END $$;
