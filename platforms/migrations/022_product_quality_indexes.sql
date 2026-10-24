-- P4 quality/performance gate: every single-column foreign key used for joins,
-- cascade validation or orphan audits must have a supporting index.

CREATE INDEX IF NOT EXISTS idx_asset_maintenance_tickets_vendor_id
  ON asset_maintenance_tickets(vendor_id) WHERE vendor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_assets_vendor_id
  ON assets(vendor_id) WHERE vendor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_attendance_entries_work_task_id
  ON attendance_entries(work_task_id) WHERE work_task_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_construction_plan_items_parent_id
  ON construction_plan_items(parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_construction_plan_versions_source_version_id
  ON construction_plan_versions(source_version_id) WHERE source_version_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_handbook_documents_attachment_id
  ON handbook_documents(attachment_id) WHERE attachment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_operational_work_item_attachments_submission_id
  ON operational_work_item_attachments(submission_id) WHERE submission_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_project_acceptance_items_acceptance_id
  ON project_acceptance_items(acceptance_id);
CREATE INDEX IF NOT EXISTS idx_project_acceptance_items_rework_task_id
  ON project_acceptance_items(rework_task_id) WHERE rework_task_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_project_contract_weekly_review_items_linked_task_id
  ON project_contract_weekly_review_items(linked_task_id) WHERE linked_task_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_project_milestone_targets_milestone_id
  ON project_milestone_targets(milestone_id);
