-- Trình lập kế hoạch (BRD 23/10/2026, docs/brd-lap-ke-hoach-du-an-2026-10-23.md).
--
-- plan_builder_settings: cấu hình chung do Phó bộ phận quản lý.
--   norm_table        — bảng định mức theo công đoạn × loại tài liệu (dải min–max + mặc định)
--   excluded_projects — mã dự án có số liệu năng suất không tin cậy, bỏ khỏi thư viện năng suất
CREATE TABLE IF NOT EXISTS plan_builder_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- FTHUDN2026: năng suất Scan A3 / Check scan là số nhập sai (xác nhận 23/10/2026).
INSERT INTO plan_builder_settings (key, value, updated_by)
VALUES ('excluded_projects', '{"codes": ["FTHUDN2026"], "notes": {"FTHUDN2026": "Năng suất Scan A3, Check scan nhập sai (BA 23/10/2026)"}}'::jsonb, 'migration-024')
ON CONFLICT (key) DO NOTHING;

-- builder_payload: phần trình lập kế hoạch cần làm khi phiên bản được DUYỆT —
-- đồng bộ đầu việc WBS (dự án đã có WBS) và chuyển dự toán sinh kèm sang áp dụng.
ALTER TABLE construction_plan_versions
  ADD COLUMN IF NOT EXISTS builder_payload JSONB;
