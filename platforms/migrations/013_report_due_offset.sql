-- Allow a report deadline to fall on a later day (e.g. submit by 09:00 next
-- morning). 0 = same day as the report, 1 = next day, etc.
ALTER TABLE operational_work_templates
  ADD COLUMN IF NOT EXISTS due_offset_days SMALLINT NOT NULL DEFAULT 0;
