CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  manager TEXT NOT NULL,
  investor TEXT NOT NULL,
  project_code TEXT DEFAULT '',
  leader TEXT DEFAULT '',
  leader_start_date DATE,
  leader_end_date DATE,
  leader_locked BOOLEAN NOT NULL DEFAULT FALSE,
  daily_rate NUMERIC(12, 2) NOT NULL DEFAULT 200000,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  completed BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_projects_manager ON projects(manager);
CREATE INDEX IF NOT EXISTS idx_projects_end_date ON projects(end_date);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);

CREATE TABLE IF NOT EXISTS project_tasks (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  assignee TEXT NOT NULL,
  work_type TEXT NOT NULL,
  work_content TEXT NOT NULL,
  productivity_hours NUMERIC(12, 2) NOT NULL DEFAULT 8,
  work_volume NUMERIC(14, 2) NOT NULL DEFAULT 0,
  volume_unit TEXT DEFAULT '',
  weight NUMERIC(5, 2) NOT NULL DEFAULT 0,
  milestone_code TEXT NOT NULL DEFAULT 'TRIEN_KHAI',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'todo',
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_project_tasks_project_id ON project_tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_project_tasks_assignee ON project_tasks(assignee);
CREATE INDEX IF NOT EXISTS idx_project_tasks_status ON project_tasks(status);
CREATE INDEX IF NOT EXISTS idx_project_tasks_milestone ON project_tasks(project_id, milestone_code);

CREATE TABLE IF NOT EXISTS project_milestones (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  weight NUMERIC(5, 2) NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'todo',
  start_date DATE,
  end_date DATE,
  completed_at TIMESTAMPTZ,
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, code)
);
CREATE INDEX IF NOT EXISTS idx_project_milestones_project ON project_milestones(project_id, sort_order);

CREATE TABLE IF NOT EXISTS project_checklist_items (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  severity TEXT NOT NULL DEFAULT 'MEDIUM',
  action_tab TEXT DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, code)
);
CREATE INDEX IF NOT EXISTS idx_project_checklist_project ON project_checklist_items(project_id, status, sort_order);

CREATE TABLE IF NOT EXISTS project_staff (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  employee_type TEXT DEFAULT '',
  role TEXT DEFAULT 'member',
  base_salary_day NUMERIC(14, 2) NOT NULL DEFAULT 0,
  project_salary_day NUMERIC(14, 2) NOT NULL DEFAULT 0,
  ot_rate_weekday NUMERIC(6, 2) NOT NULL DEFAULT 1.5,
  ot_rate_sunday NUMERIC(6, 2) NOT NULL DEFAULT 2,
  start_date DATE NOT NULL,
  end_date DATE,
  status TEXT NOT NULL DEFAULT 'active',
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, employee_code)
);

CREATE TABLE IF NOT EXISTS attendance_entries (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  work_date DATE NOT NULL,
  task_slot INTEGER NOT NULL DEFAULT 1,
  work_hours NUMERIC(8, 2) NOT NULL DEFAULT 0,
  attendance_type TEXT NOT NULL DEFAULT 'CC',
  work_task_id UUID REFERENCES project_tasks(id) ON DELETE SET NULL,
  work_name TEXT DEFAULT '',
  quantity NUMERIC(14, 2) NOT NULL DEFAULT 0,
  check_result TEXT DEFAULT '',
  is_valid BOOLEAN NOT NULL DEFAULT TRUE,
  source TEXT NOT NULL DEFAULT 'attendance',
  api_hours NUMERIC(8, 2),
  leader_hours NUMERIC(8, 2),
  approved_hours NUMERIC(8, 2),
  api_check_status TEXT DEFAULT '',
  approval_reason TEXT DEFAULT '',
  attendance_compare JSONB NOT NULL DEFAULT '{}'::jsonb,
  pm_approval_status TEXT NOT NULL DEFAULT 'draft',
  pm_approved_by TEXT DEFAULT '',
  pm_approved_by_name TEXT DEFAULT '',
  pm_approved_at TIMESTAMPTZ,
  pm_approval_reason TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_attendance_project_date_pm_approval
  ON attendance_entries(project_id, work_date, pm_approval_status)
  WHERE COALESCE(source, 'attendance') <> 'progress_update';

CREATE TABLE IF NOT EXISTS attendance_edit_requests (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  request_reason TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  requested_by_name TEXT DEFAULT '',
  requested_by_role TEXT DEFAULT '',
  reviewed_by TEXT DEFAULT '',
  reviewed_by_name TEXT DEFAULT '',
  reviewed_at TIMESTAMPTZ,
  review_reason TEXT DEFAULT '',
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_attendance_edit_requests_project_date
  ON attendance_edit_requests(project_id, work_date, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_edit_requests_pending
  ON attendance_edit_requests(status, created_at DESC)
  WHERE status IN ('pending', 'approved');
CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_edit_requests_active_day
  ON attendance_edit_requests(project_id, work_date)
  WHERE status IN ('pending', 'approved');

CREATE TABLE IF NOT EXISTS salary_periods (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  from_date DATE NOT NULL,
  to_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'calculated',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, from_date, to_date)
);

CREATE TABLE IF NOT EXISTS salary_employee_results (
  id UUID PRIMARY KEY,
  salary_period_id UUID NOT NULL REFERENCES salary_periods(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  employee_type TEXT DEFAULT '',
  base_salary_day NUMERIC(14, 2) NOT NULL DEFAULT 0,
  project_salary_day NUMERIC(14, 2) NOT NULL DEFAULT 0,
  normal_hours NUMERIC(10, 2) NOT NULL DEFAULT 0,
  ot_hours NUMERIC(10, 2) NOT NULL DEFAULT 0,
  total_quantity NUMERIC(14, 2) NOT NULL DEFAULT 0,
  base_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  project_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  ot_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  attendance_salary NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_salary NUMERIC(14, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (salary_period_id, employee_code)
);

CREATE TABLE IF NOT EXISTS asset_vendors (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  contact TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS asset_locations (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  location_type TEXT NOT NULL DEFAULT 'WAREHOUSE',
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assets (
  id UUID PRIMARY KEY,
  device_qr TEXT NOT NULL UNIQUE,
  asset_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  device_type TEXT NOT NULL DEFAULT '',
  serial TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'AVAILABLE',
  current_holder_type TEXT NOT NULL DEFAULT 'WAREHOUSE',
  current_project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  location TEXT DEFAULT '',
  purchase_date DATE,
  warranty_until DATE,
  vendor_id UUID REFERENCES asset_vendors(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(status);
CREATE INDEX IF NOT EXISTS idx_assets_project ON assets(current_project_id);
CREATE INDEX IF NOT EXISTS idx_assets_holder ON assets(current_holder_type);

CREATE TABLE IF NOT EXISTS project_external_equipment (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  batch_id UUID,
  batch_name TEXT NOT NULL DEFAULT '',
  temporary_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  broken_quantity INTEGER NOT NULL DEFAULT 0,
  equipment_type TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT 'THUE_NGOAI',
  provider_name TEXT DEFAULT '',
  provider_contact TEXT DEFAULT '',
  responsible_user_id TEXT DEFAULT '',
  start_date DATE NOT NULL,
  expected_return_date DATE,
  actual_return_date DATE,
  billing_start_date DATE,
  daily_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
  rental_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
  cost_unit TEXT DEFAULT 'month',
  status TEXT NOT NULL DEFAULT 'IN_USE',
  condition_on_receive TEXT DEFAULT '',
  condition_on_return TEXT DEFAULT '',
  document_url TEXT DEFAULT '',
  image_url TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_external_equipment_project ON project_external_equipment(project_id);
CREATE INDEX IF NOT EXISTS idx_external_equipment_status ON project_external_equipment(status);
CREATE INDEX IF NOT EXISTS idx_external_equipment_return_date ON project_external_equipment(expected_return_date);

CREATE TABLE IF NOT EXISTS non_working_days (
  day DATE PRIMARY KEY,
  name TEXT NOT NULL,
  source TEXT DEFAULT 'SYSTEM'
);

INSERT INTO non_working_days (day, name, source) VALUES
  ('2026-01-01', 'Tết Dương lịch', 'SYSTEM_2026'),
  ('2026-02-16', 'Nghỉ Tết Nguyên đán', 'SYSTEM_2026'),
  ('2026-02-17', 'Tết Nguyên đán', 'SYSTEM_2026'),
  ('2026-02-18', 'Nghỉ Tết Nguyên đán', 'SYSTEM_2026'),
  ('2026-02-19', 'Nghỉ Tết Nguyên đán', 'SYSTEM_2026'),
  ('2026-02-20', 'Nghỉ Tết Nguyên đán', 'SYSTEM_2026'),
  ('2026-04-26', 'Giỗ Tổ Hùng Vương', 'SYSTEM_2026'),
  ('2026-04-27', 'Nghỉ bù Giỗ Tổ Hùng Vương', 'SYSTEM_2026'),
  ('2026-04-30', 'Ngày Giải phóng miền Nam', 'SYSTEM_2026'),
  ('2026-05-01', 'Ngày Quốc tế Lao động', 'SYSTEM_2026'),
  ('2026-09-01', 'Nghỉ Quốc khánh', 'SYSTEM_2026'),
  ('2026-09-02', 'Quốc khánh', 'SYSTEM_2026')
ON CONFLICT (day) DO NOTHING;

CREATE TABLE IF NOT EXISTS asset_shipments (
  id UUID PRIMARY KEY,
  shipment_code TEXT NOT NULL UNIQUE,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  from_holder_type TEXT NOT NULL DEFAULT 'WAREHOUSE',
  from_holder_ref TEXT DEFAULT '',
  to_holder_type TEXT NOT NULL DEFAULT 'PROJECT',
  to_holder_ref TEXT DEFAULT '',
  created_by_user_id TEXT DEFAULT '',
  created_by_email TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  dispatched_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ,
  received_by_user_id TEXT DEFAULT '',
  received_by_role TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'DRAFT',
  note TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_asset_shipments_project ON asset_shipments(project_id);
CREATE INDEX IF NOT EXISTS idx_asset_shipments_status ON asset_shipments(status);

CREATE TABLE IF NOT EXISTS asset_shipment_items (
  id UUID PRIMARY KEY,
  shipment_id UUID NOT NULL REFERENCES asset_shipments(id) ON DELETE CASCADE,
  asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  scanned_out_at TIMESTAMPTZ,
  scanned_out_by_user_id TEXT DEFAULT '',
  out_condition TEXT DEFAULT 'GOOD',
  received_flag BOOLEAN NOT NULL DEFAULT FALSE,
  scanned_in_at TIMESTAMPTZ,
  scanned_in_by_user_id TEXT DEFAULT '',
  in_condition TEXT DEFAULT '',
  exception_type TEXT DEFAULT '',
  exception_note TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_asset_shipment_items_shipment ON asset_shipment_items(shipment_id);
CREATE INDEX IF NOT EXISTS idx_asset_shipment_items_asset ON asset_shipment_items(asset_id);

CREATE TABLE IF NOT EXISTS asset_status_logs (
  id UUID PRIMARY KEY,
  asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  old_status TEXT DEFAULT '',
  new_status TEXT NOT NULL,
  changed_by_email TEXT DEFAULT '',
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reason TEXT DEFAULT '',
  ref_type TEXT DEFAULT 'MANUAL',
  ref_id TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_asset_status_logs_asset ON asset_status_logs(asset_id);

CREATE TABLE IF NOT EXISTS asset_maintenance_tickets (
  id UUID PRIMARY KEY,
  asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  opened_from TEXT DEFAULT 'MANUAL',
  opened_by_user_id TEXT DEFAULT '',
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  problem_type TEXT DEFAULT '',
  severity TEXT NOT NULL DEFAULT 'MEDIUM',
  symptom_note TEXT DEFAULT '',
  vendor_id UUID REFERENCES asset_vendors(id) ON DELETE SET NULL,
  warranty_applicable BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'OPEN',
  sent_at TIMESTAMPTZ,
  expected_return_at TIMESTAMPTZ,
  returned_at TIMESTAMPTZ,
  repair_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
  resolution_note TEXT DEFAULT '',
  attachment_url TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_asset_maintenance_asset ON asset_maintenance_tickets(asset_id);
CREATE INDEX IF NOT EXISTS idx_asset_maintenance_status ON asset_maintenance_tickets(status);

CREATE TABLE IF NOT EXISTS project_cost_state (
  project_id UUID PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  state JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_salary_settings (
  project_id UUID PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  attendance_bonus_day NUMERIC(14, 2) NOT NULL DEFAULT 10000,
  attendance_bonus_min_hours NUMERIC(10, 2) NOT NULL DEFAULT 160,
  updated_by TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_cost_records (
  id TEXT PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  cost_type TEXT NOT NULL,
  month TEXT DEFAULT '',
  title TEXT DEFAULT '',
  description TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  amount NUMERIC(16, 2) NOT NULL DEFAULT 0,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_project_cost_records_project ON project_cost_records(project_id, cost_type, month);
CREATE INDEX IF NOT EXISTS idx_project_cost_records_status ON project_cost_records(status);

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
CREATE INDEX IF NOT EXISTS idx_project_estimate_versions_project ON project_estimate_versions(project_id, sort_order);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_project_estimate_versions_active ON project_estimate_versions(project_id) WHERE is_active;

CREATE TABLE IF NOT EXISTS project_estimate_rows (
  id TEXT PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version_id TEXT REFERENCES project_estimate_versions(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  item_code TEXT DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  unit TEXT DEFAULT '',
  quantity NUMERIC(16, 4) NOT NULL DEFAULT 0,
  unit_price NUMERIC(16, 2) NOT NULL DEFAULT 0,
  duration_days NUMERIC(12, 2) NOT NULL DEFAULT 0,
  amount NUMERIC(16, 2) NOT NULL DEFAULT 0,
  note TEXT DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_project_estimate_rows_project ON project_estimate_rows(project_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_project_estimate_rows_version ON project_estimate_rows(version_id, sort_order);

CREATE TABLE IF NOT EXISTS file_attachments (
  id UUID PRIMARY KEY,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  file_kind TEXT NOT NULL DEFAULT 'general',
  original_name TEXT NOT NULL,
  mime_type TEXT DEFAULT 'application/octet-stream',
  file_size BIGINT NOT NULL DEFAULT 0,
  storage_path TEXT NOT NULL,
  public_path TEXT NOT NULL,
  created_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_file_attachments_project ON file_attachments(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS handbook_documents (
  id UUID PRIMARY KEY,
  category TEXT NOT NULL DEFAULT 'forms',
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  url TEXT DEFAULT '',
  attachment_id UUID REFERENCES file_attachments(id) ON DELETE SET NULL,
  version TEXT DEFAULT 'v1',
  effective_date DATE,
  status TEXT NOT NULL DEFAULT 'active',
  milestone_code TEXT DEFAULT '',
  updated_by TEXT DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'handbook',
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_handbook_documents_category ON handbook_documents(category, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_handbook_documents_milestone ON handbook_documents(milestone_code, status);
CREATE INDEX IF NOT EXISTS idx_handbook_documents_scope ON handbook_documents(scope, project_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'personal',
  project_id UUID,
  role_key TEXT,
  priority TEXT NOT NULL DEFAULT 'normal',
  link TEXT DEFAULT '',
  source TEXT NOT NULL DEFAULT 'manual',
  dedupe_key TEXT,
  created_by TEXT DEFAULT '',
  created_by_name TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications(dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at DESC);

CREATE TABLE IF NOT EXISTS notification_recipients (
  id UUID PRIMARY KEY,
  notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  read_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (notification_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_notif_recipients_user ON notification_recipients(user_id, read_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY,
  actor_id TEXT DEFAULT '',
  actor_name TEXT DEFAULT '',
  actor_role TEXT DEFAULT '',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT DEFAULT '',
  project_id UUID,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_project ON audit_logs(project_id, created_at DESC);
