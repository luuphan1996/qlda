-- Structured daily/weekly report field templates.
-- Lets Leaders fill in named metrics instead of free text, with cumulative
-- totals auto-summed from previous days. Templates are configurable per project;
-- a project_id IS NULL row is the system-wide default for a work_type.

CREATE TABLE IF NOT EXISTS operational_report_field_templates (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  work_type TEXT NOT NULL DEFAULT 'daily_report'
    CHECK (work_type IN ('daily_report', 'weekly_report')),
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- At most one active template per (project, work_type); the NULL project_id
-- default is enforced separately so it can coexist with project overrides.
CREATE UNIQUE INDEX IF NOT EXISTS idx_report_field_template_project
  ON operational_report_field_templates(project_id, work_type)
  WHERE active AND project_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_report_field_template_default
  ON operational_report_field_templates(work_type)
  WHERE active AND project_id IS NULL;

-- Default template matching the current Leader daily-report layout.
INSERT INTO operational_report_field_templates (id, name, work_type, project_id, fields)
VALUES (
  '0c9d5f9e-4a4c-4c7f-9b2f-000000000010',
  'Báo cáo ngày số hoá hồ sơ (mặc định)',
  'daily_report',
  NULL,
  '[
    {"key":"__ns","type":"section","label":"Nhân sự thi công"},
    {"key":"fulltime","type":"number","label":"Fulltime","group":"Nhân sự thi công","unit":"người"},
    {"key":"parttime","type":"number","label":"Part time","group":"Nhân sự thi công","unit":"người"},
    {"key":"__tb","type":"section","label":"Thiết bị"},
    {"key":"laptop","type":"number","label":"Laptop","group":"Thiết bị","unit":"máy"},
    {"key":"a4","type":"number","label":"Máy A4","group":"Thiết bị","unit":"máy"},
    {"key":"a3","type":"number","label":"Máy A3","group":"Thiết bị","unit":"máy"},
    {"key":"__td","type":"section","label":"Tiến độ"},
    {"key":"nhanHoSo","type":"number","label":"Nhận hồ sơ","group":"Tiến độ","unit":"hồ sơ","cumulative":true},
    {"key":"traHoSo","type":"number","label":"Trả hồ sơ","group":"Tiến độ","unit":"hồ sơ","cumulative":true},
    {"key":"scanHoSo","type":"number","label":"Scan tài liệu (hồ sơ)","group":"Tiến độ","unit":"hồ sơ","cumulative":true},
    {"key":"scanTrang","type":"number","label":"Scan tài liệu (trang)","group":"Tiến độ","unit":"trang","cumulative":true},
    {"key":"checkScanTrang","type":"number","label":"Check scan tài liệu","group":"Tiến độ","unit":"trang","cumulative":true},
    {"key":"datTenHoSo","type":"number","label":"Đặt tên tài liệu (hồ sơ)","group":"Tiến độ","unit":"hồ sơ","cumulative":true},
    {"key":"datTenTrang","type":"number","label":"Đặt tên tài liệu (trang)","group":"Tiến độ","unit":"trang","cumulative":true},
    {"key":"__gc","type":"section","label":"Đánh giá"},
    {"key":"khoKhan","type":"text","label":"Khó khăn","group":"Đánh giá"},
    {"key":"deXuat","type":"text","label":"Đề xuất","group":"Đánh giá"},
    {"key":"keHoachTiepTheo","type":"text","label":"Kế hoạch tiếp theo","group":"Đánh giá"}
  ]'::jsonb
)
ON CONFLICT DO NOTHING;
