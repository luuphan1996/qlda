-- Operational work inbox for ad-hoc assignments and recurring Leader reports.
-- This subsystem is intentionally independent from project_tasks and project progress.

CREATE TABLE IF NOT EXISTS operational_work_templates (
  id UUID PRIMARY KEY,
  scope_type TEXT NOT NULL DEFAULT 'project'
    CHECK (scope_type IN ('project', 'department')),
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  expected_output TEXT NOT NULL DEFAULT '',
  work_type TEXT NOT NULL DEFAULT 'standard'
    CHECK (work_type IN ('standard', 'daily_report', 'weekly_report')),
  recurrence_type TEXT NOT NULL DEFAULT 'none'
    CHECK (recurrence_type IN ('none', 'daily', 'weekly')),
  generation_time TIME NOT NULL DEFAULT '07:00',
  due_time TIME NOT NULL DEFAULT '17:00',
  week_day SMALLINT NOT NULL DEFAULT 5 CHECK (week_day BETWEEN 1 AND 7),
  priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  evidence_required BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (scope_type = 'project' AND project_id IS NOT NULL)
    OR (scope_type = 'department' AND project_id IS NULL)
  ),
  UNIQUE (project_id, code)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_operational_template_department_code
  ON operational_work_templates(code)
  WHERE project_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_operational_template_schedule
  ON operational_work_templates(active, recurrence_type, week_day);

CREATE TABLE IF NOT EXISTS operational_work_items (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  parent_id UUID REFERENCES operational_work_items(id) ON DELETE CASCADE,
  template_id UUID REFERENCES operational_work_templates(id) ON DELETE SET NULL,
  recurrence_key TEXT,
  work_type TEXT NOT NULL DEFAULT 'standard'
    CHECK (work_type IN ('standard', 'daily_report', 'weekly_report')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  expected_output TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT 'system'
    CHECK (source_type IN ('system', 'meeting', 'phone', 'zalo', 'email', 'document', 'other')),
  source_reference TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'assigned'
    CHECK (status IN ('assigned', 'acknowledged', 'in_progress', 'blocked', 'submitted', 'approved', 'returned', 'cancelled')),
  assigner_id UUID NOT NULL,
  assignee_id UUID NOT NULL,
  accountable_id UUID NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  resubmit_due_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  blocker_reason TEXT NOT NULL DEFAULT '',
  support_needed_from TEXT NOT NULL DEFAULT '',
  resolution_plan TEXT NOT NULL DEFAULT '',
  next_update_at TIMESTAMPTZ,
  evidence_required BOOLEAN NOT NULL DEFAULT FALSE,
  blocking BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID NOT NULL,
  updated_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (due_at > start_at),
  CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_operational_work_recurrence
  ON operational_work_items(template_id, recurrence_key)
  WHERE template_id IS NOT NULL AND recurrence_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_operational_work_assignee
  ON operational_work_items(assignee_id, status, due_at);
CREATE INDEX IF NOT EXISTS idx_operational_work_assigner
  ON operational_work_items(assigner_id, status, due_at);
CREATE INDEX IF NOT EXISTS idx_operational_work_project
  ON operational_work_items(project_id, status, due_at);
CREATE INDEX IF NOT EXISTS idx_operational_work_parent
  ON operational_work_items(parent_id, status);

CREATE TABLE IF NOT EXISTS operational_work_submissions (
  id UUID PRIMARY KEY,
  work_item_id UUID NOT NULL REFERENCES operational_work_items(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  result_summary TEXT NOT NULL,
  report_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  auto_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'returned')),
  submitted_by UUID NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by UUID,
  reviewed_at TIMESTAMPTZ,
  review_reason TEXT NOT NULL DEFAULT '',
  resubmit_due_at TIMESTAMPTZ,
  UNIQUE (work_item_id, version)
);

CREATE INDEX IF NOT EXISTS idx_operational_submission_status
  ON operational_work_submissions(work_item_id, status, submitted_at DESC);

CREATE TABLE IF NOT EXISTS operational_work_item_attachments (
  id UUID PRIMARY KEY,
  work_item_id UUID NOT NULL REFERENCES operational_work_items(id) ON DELETE CASCADE,
  submission_id UUID REFERENCES operational_work_submissions(id) ON DELETE CASCADE,
  attachment_id UUID NOT NULL REFERENCES file_attachments(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL DEFAULT 'source'
    CHECK (purpose IN ('source', 'result', 'discussion')),
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (work_item_id, attachment_id)
);

CREATE INDEX IF NOT EXISTS idx_operational_attachment_work
  ON operational_work_item_attachments(work_item_id, created_at);

CREATE TABLE IF NOT EXISTS operational_work_events (
  id UUID PRIMARY KEY,
  work_item_id UUID NOT NULL REFERENCES operational_work_items(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  from_status TEXT NOT NULL DEFAULT '',
  to_status TEXT NOT NULL DEFAULT '',
  actor_id UUID,
  actor_name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_operational_event_work
  ON operational_work_events(work_item_id, created_at DESC);
