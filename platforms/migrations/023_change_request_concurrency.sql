ALTER TABLE project_change_requests
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

UPDATE project_change_requests SET version = 1 WHERE version IS NULL OR version < 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'project_change_requests_version_positive'
       AND conrelid = 'project_change_requests'::regclass
  ) THEN
    ALTER TABLE project_change_requests
      ADD CONSTRAINT project_change_requests_version_positive CHECK (version > 0);
  END IF;
END $$;
