-- Dự toán nhiều phiên bản: PM đặt tên cho từng bản dự toán, chọn gộp hoặc tách
-- khi đầu mục công việc trùng nhau, và gán chi phí theo đúng phiên bản tương ứng.

CREATE TABLE IF NOT EXISTS project_estimate_versions (
  id TEXT PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT 'Dự toán gốc',
  note TEXT DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_project_estimate_versions_project
  ON project_estimate_versions(project_id, sort_order);

-- Mỗi dự án chỉ có đúng một phiên bản đang áp dụng.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_project_estimate_versions_active
  ON project_estimate_versions(project_id) WHERE is_active;

ALTER TABLE project_estimate_rows
  ADD COLUMN IF NOT EXISTS version_id TEXT REFERENCES project_estimate_versions(id) ON DELETE CASCADE;

-- Backfill: mọi dự toán đang có trở thành "Dự toán gốc" và là bản đang áp dụng,
-- để dữ liệu cũ hiển thị y nguyên sau khi nâng cấp.
INSERT INTO project_estimate_versions (id, project_id, name, sort_order, is_active, created_at, updated_at)
SELECT
  'estver-legacy-' || p.id::text,
  p.id,
  'Dự toán gốc',
  0,
  TRUE,
  NOW(),
  NOW()
FROM projects p
WHERE EXISTS (SELECT 1 FROM project_estimate_rows r WHERE r.project_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM project_estimate_versions v WHERE v.project_id = p.id)
ON CONFLICT (id) DO NOTHING;

UPDATE project_estimate_rows r
   SET version_id = v.id
  FROM project_estimate_versions v
 WHERE v.project_id = r.project_id
   AND v.is_active
   AND r.version_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_project_estimate_rows_version
  ON project_estimate_rows(version_id, sort_order);
