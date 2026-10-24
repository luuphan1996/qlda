-- Khóa chấm công đã PM/Admin duyệt và mở sửa qua yêu cầu PBP/BLĐ.
-- Yêu cầu approved có hiệu lực tới lần PM/Admin duyệt lại ngày công; khi đó
-- trạng thái chuyển closed và ngày được khóa lại.

CREATE TABLE IF NOT EXISTS attendance_edit_requests (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  request_reason TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  requested_by_name TEXT DEFAULT '',
  requested_by_role TEXT DEFAULT '',
  reviewed_by TEXT DEFAULT '',
  reviewed_by_name TEXT DEFAULT '',
  reviewed_at TIMESTAMPTZ,
  review_reason TEXT DEFAULT '',
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_attendance_edit_requests_project_date
  ON attendance_edit_requests(project_id, work_date, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_attendance_edit_requests_pending
  ON attendance_edit_requests(status, created_at DESC)
  WHERE status IN ('pending', 'approved');

CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_edit_requests_active_day
  ON attendance_edit_requests(project_id, work_date)
  WHERE status IN ('pending', 'approved');
