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

CREATE TABLE IF NOT EXISTS project_estimate_rows (
  id TEXT PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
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
