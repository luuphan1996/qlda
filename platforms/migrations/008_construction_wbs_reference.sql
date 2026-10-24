-- WBS reference selected directly on construction schedule rows.
ALTER TABLE construction_plan_items
  ADD COLUMN IF NOT EXISTS wbs_reference TEXT NOT NULL DEFAULT 'Không gắn WBS';

CREATE INDEX IF NOT EXISTS idx_construction_plan_wbs_reference
  ON construction_plan_items(project_id, wbs_reference);
