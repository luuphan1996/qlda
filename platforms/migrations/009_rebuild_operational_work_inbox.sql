-- Rebuild the operational inbox around explicit recipients and system reports.
-- A verified database backup is required before applying this destructive migration.

-- Remove notifications first so no deep link can point at a deleted work item.
DELETE FROM notifications notification
USING operational_work_items work_item
WHERE notification.metadata->>'workItemId' = work_item.id::text
  AND work_item.status IN ('assigned', 'acknowledged', 'in_progress', 'blocked', 'submitted', 'returned');

-- The product decision is to permanently reset every non-terminal inbox item.
DELETE FROM operational_work_items
WHERE status IN ('assigned', 'acknowledged', 'in_progress', 'blocked', 'submitted', 'returned');

-- Retire project templates. Recurring reports are fixed system policies from now on.
DELETE FROM operational_work_templates
WHERE code IN ('DAILY_LEADER_REPORT', 'WEEKLY_LEADER_REPORT');

ALTER TABLE operational_work_items
  ALTER COLUMN assigner_id DROP NOT NULL;

ALTER TABLE operational_work_items
  ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS assignment_group_id UUID;

ALTER TABLE operational_work_items
  DROP CONSTRAINT IF EXISTS operational_work_items_origin_check;
ALTER TABLE operational_work_items
  ADD CONSTRAINT operational_work_items_origin_check
  CHECK (origin IN ('manual', 'system'));

ALTER TABLE operational_work_items
  DROP CONSTRAINT IF EXISTS operational_work_items_status_check;
ALTER TABLE operational_work_items
  ADD CONSTRAINT operational_work_items_status_check
  CHECK (status IN ('assigned', 'acknowledged', 'in_progress', 'blocked', 'completed', 'approved', 'cancelled'));

ALTER TABLE operational_work_submissions
  DROP CONSTRAINT IF EXISTS operational_work_submissions_status_check;
ALTER TABLE operational_work_submissions
  ADD CONSTRAINT operational_work_submissions_status_check
  CHECK (status IN ('completed', 'approved'));

CREATE TABLE IF NOT EXISTS operational_work_assignees (
  id UUID PRIMARY KEY,
  work_item_id UUID NOT NULL REFERENCES operational_work_items(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (work_item_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_operational_work_assignee_user
  ON operational_work_assignees(user_id, work_item_id);

-- Preserve the assignee of the one retained, already-approved historical report.
INSERT INTO operational_work_assignees (id, work_item_id, user_id)
SELECT gen_random_uuid(), work_item.id, work_item.assignee_id
FROM operational_work_items work_item
WHERE work_item.assignee_id IS NOT NULL
ON CONFLICT (work_item_id, user_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_operational_work_assignment_group
  ON operational_work_items(assignment_group_id)
  WHERE assignment_group_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_operational_system_report_recurrence
  ON operational_work_items(project_id, work_type, recurrence_key)
  WHERE origin = 'system' AND recurrence_key IS NOT NULL;
