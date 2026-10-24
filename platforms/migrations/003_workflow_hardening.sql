-- Version the columns introduced while hardening the operational workflow.
-- Every statement is idempotent so this remains safe for databases already
-- upgraded by the service bootstrap.

ALTER TABLE project_checklist_items
  ADD COLUMN IF NOT EXISTS manual_override BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE project_checklist_items
  ADD COLUMN IF NOT EXISTS override_reason TEXT DEFAULT '';
ALTER TABLE project_checklist_items
  ADD COLUMN IF NOT EXISTS override_by TEXT DEFAULT '';
ALTER TABLE project_checklist_items
  ADD COLUMN IF NOT EXISTS override_at TIMESTAMPTZ;

ALTER TABLE salary_periods
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE salary_periods
  ADD COLUMN IF NOT EXISTS review_id UUID;

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS dedupe_key TEXT;
WITH ranked_notification_dedupe AS (
  SELECT id,
         ROW_NUMBER() OVER (PARTITION BY dedupe_key ORDER BY created_at DESC, id DESC) AS duplicate_rank
    FROM notifications
   WHERE dedupe_key IS NOT NULL
)
UPDATE notifications AS notification
   SET dedupe_key = NULL
  FROM ranked_notification_dedupe AS ranked
 WHERE notification.id = ranked.id
   AND ranked.duplicate_rank > 1;
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe
  ON notifications(dedupe_key)
  WHERE dedupe_key IS NOT NULL;
