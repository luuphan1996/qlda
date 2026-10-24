-- Một dự án có thể có nhiều nhân sự công ty cùng làm Leader/công tác tại dự án.
-- Trước đây quyền Leader chỉ so khớp với 1 chuỗi text projects.leader, nên dự án
-- có 2 Leader trở lên sẽ có người bị PM từ chối hồ sơ vì "sai tên Leader" dù có
-- quyền hợp lệ. Bảng này là danh sách Leader chính thức, không giới hạn số lượng.

CREATE TABLE IF NOT EXISTS project_leaders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, employee_code)
);

CREATE INDEX IF NOT EXISTS idx_project_leaders_project ON project_leaders(project_id, is_active);

-- Backfill: tách "Tên (MÃ)" từ projects.leader hiện có thành dòng Leader đầu tiên
-- của mỗi dự án, để không dự án nào mất Leader đang có sau khi nâng cấp.
INSERT INTO project_leaders (project_id, employee_code, full_name, is_active, note)
SELECT
  p.id,
  UPPER(TRIM(substring(p.leader FROM '\(([^)]+)\)\s*$'))),
  TRIM(regexp_replace(p.leader, '\s*\([^)]*\)\s*$', '')),
  TRUE,
  'Backfill từ projects.leader'
FROM projects p
WHERE COALESCE(TRIM(p.leader), '') <> ''
  AND substring(p.leader FROM '\(([^)]+)\)\s*$') IS NOT NULL
ON CONFLICT (project_id, employee_code) DO NOTHING;
