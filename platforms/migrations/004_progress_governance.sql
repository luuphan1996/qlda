-- Progress governance upgrade for digitalization project administration.
-- This migration is intentionally idempotent and keeps attendance/payroll data
-- independent from the new production ledger.

ALTER TABLE project_tasks
  ADD COLUMN IF NOT EXISTS pipeline_stage_code TEXT DEFAULT '';
ALTER TABLE project_tasks
  ADD COLUMN IF NOT EXISTS task_kind TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE project_tasks
  ADD COLUMN IF NOT EXISTS parent_task_id UUID REFERENCES project_tasks(id) ON DELETE SET NULL;
ALTER TABLE project_tasks
  ADD COLUMN IF NOT EXISTS baseline_volume NUMERIC(14, 2);
ALTER TABLE project_tasks
  ADD COLUMN IF NOT EXISTS target_productivity NUMERIC(14, 2) NOT NULL DEFAULT 0;
ALTER TABLE project_tasks
  ADD COLUMN IF NOT EXISTS dependency_note TEXT DEFAULT '';

UPDATE project_tasks
   SET status = CASE status
     WHEN 'todo' THEN 'planned'
     WHEN 'doing' THEN 'in_progress'
     WHEN 'done' THEN 'completed'
     ELSE status
   END
 WHERE status IN ('todo', 'doing', 'done');

UPDATE project_tasks
   SET baseline_volume = COALESCE(baseline_volume, work_volume, 0),
       target_productivity = CASE
         WHEN COALESCE(target_productivity, 0) > 0 THEN target_productivity
         ELSE COALESCE(productivity_hours, 0)
       END,
       task_kind = COALESCE(NULLIF(task_kind, ''), 'normal');

CREATE INDEX IF NOT EXISTS idx_project_tasks_pipeline_stage
  ON project_tasks(project_id, pipeline_stage_code);
CREATE INDEX IF NOT EXISTS idx_project_tasks_kind_parent
  ON project_tasks(project_id, task_kind, parent_task_id);

ALTER TABLE project_milestones
  ADD COLUMN IF NOT EXISTS milestone_type TEXT NOT NULL DEFAULT 'phase';
ALTER TABLE project_milestones
  ADD COLUMN IF NOT EXISTS checkpoint_type TEXT DEFAULT '';
ALTER TABLE project_milestones
  ADD COLUMN IF NOT EXISTS planned_date DATE;
ALTER TABLE project_milestones
  ADD COLUMN IF NOT EXISTS forecast_date DATE;
ALTER TABLE project_milestones
  ADD COLUMN IF NOT EXISTS actual_date DATE;
ALTER TABLE project_milestones
  ADD COLUMN IF NOT EXISTS target_progress NUMERIC(6, 2) NOT NULL DEFAULT 0;
ALTER TABLE project_milestones
  ADD COLUMN IF NOT EXISTS acceptance_required BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE project_milestones
  ADD COLUMN IF NOT EXISTS owner_id TEXT DEFAULT '';
ALTER TABLE project_milestones
  ADD COLUMN IF NOT EXISTS adjustment_reason TEXT DEFAULT '';
ALTER TABLE project_milestones
  ADD COLUMN IF NOT EXISTS change_request_id UUID;

UPDATE project_milestones
   SET milestone_type = COALESCE(NULLIF(milestone_type, ''), 'phase'),
       planned_date = COALESCE(planned_date, end_date),
       actual_date = COALESCE(actual_date, completed_at::date);

UPDATE project_milestones
   SET weight = 0
 WHERE milestone_type = 'checkpoint'
   AND weight <> 0;

CREATE INDEX IF NOT EXISTS idx_project_milestones_type
  ON project_milestones(project_id, milestone_type, planned_date);

CREATE TABLE IF NOT EXISTS project_charters (
  project_id UUID PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  objectives TEXT DEFAULT '',
  in_scope TEXT DEFAULT '',
  out_scope TEXT DEFAULT '',
  input_data TEXT DEFAULT '',
  output_products TEXT DEFAULT '',
  handover_criteria TEXT DEFAULT '',
  acceptance_criteria TEXT DEFAULT '',
  sla TEXT DEFAULT '',
  contract_value NUMERIC(16, 2) NOT NULL DEFAULT 0,
  contract_start_date DATE,
  contract_end_date DATE,
  commitment_milestones JSONB NOT NULL DEFAULT '[]'::jsonb,
  pm_contact TEXT DEFAULT '',
  leader_contact TEXT DEFAULT '',
  customer_contact TEXT DEFAULT '',
  stakeholders JSONB NOT NULL DEFAULT '[]'::jsonb,
  constraints TEXT DEFAULT '',
  assumptions TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  updated_by TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_pipeline_stages (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  locked BOOLEAN NOT NULL DEFAULT FALSE,
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, code)
);
CREATE INDEX IF NOT EXISTS idx_project_pipeline_project
  ON project_pipeline_stages(project_id, sort_order);

CREATE TABLE IF NOT EXISTS project_baselines (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft',
  title TEXT NOT NULL DEFAULT '',
  snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  submitted_by TEXT DEFAULT '',
  submitted_at TIMESTAMPTZ,
  reviewed_by TEXT DEFAULT '',
  reviewed_at TIMESTAMPTZ,
  review_reason TEXT DEFAULT '',
  source_change_request_id UUID,
  created_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, version)
);
CREATE INDEX IF NOT EXISTS idx_project_baselines_project
  ON project_baselines(project_id, status, version DESC);

CREATE TABLE IF NOT EXISTS project_task_dependencies (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  predecessor_task_id UUID NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
  successor_task_id UUID NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
  dependency_type TEXT NOT NULL DEFAULT 'finish_to_start',
  lag_days INTEGER NOT NULL DEFAULT 0,
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, predecessor_task_id, successor_task_id)
);
CREATE INDEX IF NOT EXISTS idx_task_dependencies_successor
  ON project_task_dependencies(project_id, successor_task_id);

CREATE TABLE IF NOT EXISTS project_milestone_targets (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  milestone_id UUID REFERENCES project_milestones(id) ON DELETE CASCADE,
  target_date DATE,
  target_progress NUMERIC(6, 2) NOT NULL DEFAULT 0,
  target_volume NUMERIC(14, 2) NOT NULL DEFAULT 0,
  deliverable TEXT DEFAULT '',
  acceptance_requirements TEXT DEFAULT '',
  required_documents JSONB NOT NULL DEFAULT '[]'::jsonb,
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_milestone_targets_project
  ON project_milestone_targets(project_id, target_date);

CREATE TABLE IF NOT EXISTS task_production_entries (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  shift_code TEXT NOT NULL DEFAULT 'HC',
  performer_type TEXT NOT NULL DEFAULT 'person',
  performer_id TEXT DEFAULT '',
  performer_name TEXT NOT NULL DEFAULT '',
  quantity NUMERIC(14, 2) NOT NULL DEFAULT 0,
  unit TEXT DEFAULT '',
  source TEXT NOT NULL DEFAULT 'manual',
  source_key TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  created_by TEXT DEFAULT '',
  confirmed_by TEXT DEFAULT '',
  confirmed_at TIMESTAMPTZ,
  adjustment_reason TEXT DEFAULT '',
  note TEXT DEFAULT '',
  before_snapshot JSONB,
  after_snapshot JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (quantity >= 0)
);
CREATE INDEX IF NOT EXISTS idx_production_project_date
  ON task_production_entries(project_id, work_date DESC);
CREATE INDEX IF NOT EXISTS idx_production_task_status
  ON task_production_entries(project_id, task_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_production_source_key
  ON task_production_entries(source_key)
  WHERE source_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_production_dedupe
  ON task_production_entries(
    project_id, task_id, work_date, shift_code,
    COALESCE(performer_id, ''), COALESCE(performer_name, '')
  )
  WHERE source_key IS NULL;

CREATE TABLE IF NOT EXISTS project_register_items (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  owner_id TEXT DEFAULT '',
  impact TEXT DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'medium',
  due_date DATE,
  mitigation TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT DEFAULT '',
  updated_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_register_project_type
  ON project_register_items(project_id, item_type, status, due_date);

CREATE TABLE IF NOT EXISTS project_change_requests (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  code TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  scope_impact TEXT DEFAULT '',
  volume_impact NUMERIC(14, 2) NOT NULL DEFAULT 0,
  schedule_impact_days INTEGER NOT NULL DEFAULT 0,
  cost_impact NUMERIC(16, 2) NOT NULL DEFAULT 0,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft',
  submitted_by TEXT DEFAULT '',
  submitted_at TIMESTAMPTZ,
  reviewed_by TEXT DEFAULT '',
  reviewed_at TIMESTAMPTZ,
  review_reason TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, code)
);
CREATE INDEX IF NOT EXISTS idx_change_requests_project
  ON project_change_requests(project_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS project_deliverables (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  source_task_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  required_volume NUMERIC(14, 2) NOT NULL DEFAULT 0,
  unit TEXT DEFAULT '',
  version TEXT DEFAULT 'v1',
  deadline DATE,
  acceptance_criteria TEXT DEFAULT '',
  file_url TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'preparing',
  note TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, code)
);
CREATE INDEX IF NOT EXISTS idx_deliverables_project
  ON project_deliverables(project_id, status, deadline);

CREATE TABLE IF NOT EXISTS project_acceptance_rounds (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  sent_date DATE,
  result_date DATE,
  status TEXT NOT NULL DEFAULT 'draft',
  feedback TEXT DEFAULT '',
  evidence_url TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, code)
);
CREATE INDEX IF NOT EXISTS idx_acceptance_rounds_project
  ON project_acceptance_rounds(project_id, status, sent_date DESC);

CREATE TABLE IF NOT EXISTS project_acceptance_items (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  acceptance_id UUID NOT NULL REFERENCES project_acceptance_rounds(id) ON DELETE CASCADE,
  deliverable_id UUID REFERENCES project_deliverables(id) ON DELETE SET NULL,
  task_id UUID REFERENCES project_tasks(id) ON DELETE SET NULL,
  submitted_volume NUMERIC(14, 2) NOT NULL DEFAULT 0,
  accepted_volume NUMERIC(14, 2) NOT NULL DEFAULT 0,
  rejected_volume NUMERIC(14, 2) NOT NULL DEFAULT 0,
  unit TEXT DEFAULT '',
  feedback TEXT DEFAULT '',
  evidence_url TEXT DEFAULT '',
  rework_task_id UUID REFERENCES project_tasks(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_acceptance_items_project
  ON project_acceptance_items(project_id, task_id, deliverable_id);

INSERT INTO task_production_entries (
  id, project_id, task_id, work_date, shift_code, performer_type, performer_id,
  performer_name, quantity, unit, source, source_key, status, created_by,
  confirmed_by, confirmed_at, note, created_at, updated_at
)
SELECT
  (
    substr(md5('production:' || ae.id::text), 1, 8) || '-' ||
    substr(md5('production:' || ae.id::text), 9, 4) || '-4' ||
    substr(md5('production:' || ae.id::text), 14, 3) || '-8' ||
    substr(md5('production:' || ae.id::text), 18, 3) || '-' ||
    substr(md5('production:' || ae.id::text), 21, 12)
  )::uuid,
  ae.project_id,
  COALESCE(ae.work_task_id, matched_task.id),
  ae.work_date,
  'HC',
  'person',
  ae.employee_code,
  COALESCE(NULLIF(ae.full_name, ''), ae.employee_code),
  ae.quantity,
  COALESCE(NULLIF(t.volume_unit, ''), ''),
  'attendance_backfill',
  'attendance:' || ae.id::text,
  'confirmed',
  'migration',
  'migration',
  COALESCE(ae.updated_at, ae.created_at, NOW()),
  'Backfill một lần từ attendance_entries.quantity',
  COALESCE(ae.created_at, NOW()),
  NOW()
FROM attendance_entries ae
LEFT JOIN LATERAL (
  SELECT pt.id
    FROM project_tasks pt
   WHERE pt.project_id = ae.project_id
     AND ae.work_task_id IS NULL
     AND (
       LOWER(TRIM(COALESCE(ae.work_name, ''))) = LOWER(TRIM(CONCAT_WS(' - ', NULLIF(pt.work_type, ''), NULLIF(pt.work_content, ''))))
       OR LOWER(TRIM(COALESCE(ae.work_name, ''))) = LOWER(TRIM(COALESCE(pt.work_content, '')))
       OR (COALESCE(pt.work_type, '') <> '' AND LOWER(COALESCE(ae.work_name, '')) LIKE '%' || LOWER(pt.work_type) || '%')
       OR (COALESCE(pt.work_content, '') <> '' AND LOWER(COALESCE(ae.work_name, '')) LIKE '%' || LOWER(pt.work_content) || '%')
     )
   ORDER BY LENGTH(COALESCE(pt.work_content, '')) DESC
   LIMIT 1
) matched_task ON TRUE
JOIN project_tasks t ON t.id = COALESCE(ae.work_task_id, matched_task.id)
WHERE COALESCE(ae.quantity, 0) > 0
  AND ae.is_valid IS NOT FALSE
  AND COALESCE(ae.work_task_id, matched_task.id) IS NOT NULL
ON CONFLICT (source_key) WHERE source_key IS NOT NULL DO NOTHING;
