-- Lưu chấm công check-in/out theo từng ngày do project-service đồng bộ từ API chấm công.
-- Chỉ thêm bảng/chỉ mục; chạy trong transaction của runMigrations (không CONCURRENTLY).
-- runMigrations đang giữ pg_advisory_lock(76432026) ở session, nên dùng khóa xact KHÁC
-- để không tự khóa chính mình.
SELECT pg_advisory_xact_lock(76432126);

CREATE TABLE IF NOT EXISTS attendance_checkin_daily (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attendance_code TEXT NOT NULL DEFAULT '',
  employee_code TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  employee_type TEXT NOT NULL DEFAULT '',
  project_code TEXT NOT NULL DEFAULT '',
  project_name TEXT NOT NULL DEFAULT '',
  work_date DATE NOT NULL,
  check_in TEXT NOT NULL DEFAULT '',
  check_out TEXT NOT NULL DEFAULT '',
  resolved_address TEXT NOT NULL DEFAULT '',
  site TEXT NOT NULL DEFAULT '',
  site_address TEXT NOT NULL DEFAULT '',
  hours_worked NUMERIC(8,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT '',
  is_ot BOOLEAN NOT NULL DEFAULT FALSE,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT attendance_checkin_daily_natural_key UNIQUE (employee_code, work_date, project_code, check_in)
);
CREATE INDEX IF NOT EXISTS attendance_checkin_daily_date_idx ON attendance_checkin_daily (work_date);
CREATE INDEX IF NOT EXISTS attendance_checkin_daily_project_date_idx ON attendance_checkin_daily (project_code, work_date);

CREATE TABLE IF NOT EXISTS attendance_checkin_sync_runs (
  id BIGSERIAL PRIMARY KEY,
  trigger TEXT NOT NULL CHECK (trigger IN ('schedule','startup','manual')),
  actor_id TEXT NOT NULL DEFAULT '',
  date_from DATE NOT NULL,
  date_to DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running','ok','partial','failed')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  rows_upserted INTEGER NOT NULL DEFAULT 0,
  rows_deleted INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS attendance_checkin_sync_runs_started_idx ON attendance_checkin_sync_runs (started_at DESC);

CREATE TABLE IF NOT EXISTS attendance_checkin_sync_days (
  work_date DATE PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('ok','failed')),
  row_count INTEGER NOT NULL DEFAULT 0,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  run_id BIGINT,
  error TEXT NOT NULL DEFAULT ''
);