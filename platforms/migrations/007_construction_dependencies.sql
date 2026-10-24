-- PM-standard dependency metadata for the independent construction schedule.
ALTER TABLE construction_plan_items
  ADD COLUMN IF NOT EXISTS predecessor_id UUID REFERENCES construction_plan_items(id) ON DELETE SET NULL;
ALTER TABLE construction_plan_items
  ADD COLUMN IF NOT EXISTS dependency_type TEXT NOT NULL DEFAULT 'FS';
ALTER TABLE construction_plan_items
  ADD COLUMN IF NOT EXISTS lag_days INTEGER NOT NULL DEFAULT 0;

UPDATE construction_plan_items
   SET dependency_type = CASE lower(dependency_type)
     WHEN 'finish_to_start' THEN 'FS'
     WHEN 'start_to_start' THEN 'SS'
     WHEN 'finish_to_finish' THEN 'FF'
     WHEN 'start_to_finish' THEN 'SF'
     ELSE upper(dependency_type)
   END;

ALTER TABLE construction_plan_items DROP CONSTRAINT IF EXISTS construction_plan_items_dependency_type_check;
ALTER TABLE construction_plan_items
  ADD CONSTRAINT construction_plan_items_dependency_type_check CHECK (dependency_type IN ('FS','SS','FF','SF'));
ALTER TABLE construction_plan_items DROP CONSTRAINT IF EXISTS construction_plan_items_lag_days_check;
ALTER TABLE construction_plan_items
  ADD CONSTRAINT construction_plan_items_lag_days_check CHECK (lag_days BETWEEN -365 AND 365);
CREATE INDEX IF NOT EXISTS idx_construction_plan_predecessor
  ON construction_plan_items(version_id, predecessor_id);
