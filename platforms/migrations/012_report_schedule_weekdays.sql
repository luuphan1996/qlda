-- Per-project report generation schedule is now admin-configurable (opt-in).
-- Add an explicit set of applicable weekdays so admins can pick exactly which
-- days a daily/weekly report is auto-created. Empty array => sensible default
-- (daily: Mon-Fri, weekly: the configured week_day).
ALTER TABLE operational_work_templates
  ADD COLUMN IF NOT EXISTS week_days SMALLINT[] NOT NULL DEFAULT '{}';
