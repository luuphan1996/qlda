ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS milestone_code TEXT NOT NULL DEFAULT 'TRIEN_KHAI';
UPDATE project_tasks SET milestone_code = 'TRIEN_KHAI' WHERE milestone_code IS NULL OR milestone_code = '';
ALTER TABLE project_tasks ALTER COLUMN milestone_code SET DEFAULT 'TRIEN_KHAI';
ALTER TABLE project_tasks ALTER COLUMN milestone_code SET NOT NULL;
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

CREATE TABLE IF NOT EXISTS attendance_period_reviews (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  month TEXT NOT NULL DEFAULT '',
  from_date DATE NOT NULL,
  to_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  api_rows INTEGER NOT NULL DEFAULT 0,
  attendance_rows INTEGER NOT NULL DEFAULT 0,
  missing_count INTEGER NOT NULL DEFAULT 0,
  mismatch_count INTEGER NOT NULL DEFAULT 0,
  ot_count INTEGER NOT NULL DEFAULT 0,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by TEXT DEFAULT '',
  approved_by TEXT DEFAULT '',
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, month)
);
CREATE INDEX IF NOT EXISTS idx_attendance_reviews_project ON attendance_period_reviews(project_id, from_date DESC);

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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_handbook_documents_category ON handbook_documents(category, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_handbook_documents_milestone ON handbook_documents(milestone_code, status);
