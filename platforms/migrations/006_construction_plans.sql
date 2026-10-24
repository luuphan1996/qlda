-- Independent construction schedule. It must never participate in WBS progress roll-up.
CREATE TABLE IF NOT EXISTS construction_plan_versions (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','active','rejected','superseded')),
  title TEXT NOT NULL DEFAULT '',
  revision_reason TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  submitted_by TEXT NOT NULL DEFAULT '',
  submitted_at TIMESTAMPTZ,
  reviewed_by TEXT NOT NULL DEFAULT '',
  reviewed_at TIMESTAMPTZ,
  review_reason TEXT NOT NULL DEFAULT '',
  source_version_id UUID REFERENCES construction_plan_versions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(project_id, version)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_construction_plan_active
  ON construction_plan_versions(project_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_construction_plan_project
  ON construction_plan_versions(project_id, version DESC);

CREATE TABLE IF NOT EXISTS construction_plan_items (
  id UUID PRIMARY KEY,
  version_id UUID NOT NULL REFERENCES construction_plan_versions(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parent_id UUID REFERENCES construction_plan_items(id) ON DELETE CASCADE,
  item_no TEXT NOT NULL,
  content TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('phase','group','task')),
  level INTEGER NOT NULL CHECK (level BETWEEN 0 AND 2),
  sort_order INTEGER NOT NULL DEFAULT 0,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_construction_plan_items
  ON construction_plan_items(version_id, sort_order);

-- A stable key makes daily WBS updates idempotent even when old manual rows exist.
CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_progress_source_key
  ON task_production_entries(project_id, source_key)
  WHERE source_key LIKE 'daily-progress:%';
