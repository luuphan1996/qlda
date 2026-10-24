-- Bot "Nhập tiến độ": mỗi dòng báo cáo chat đã nhập vào sản lượng được ghi lại để
-- hoàn tác đúng phần đã cộng (task_production_entries có thể gộp nhiều báo cáo/ngày).
CREATE TABLE IF NOT EXISTS workspace_progress_imports (
  id UUID PRIMARY KEY,
  message_id UUID NOT NULL REFERENCES workspace_messages(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  line_index INTEGER NOT NULL,
  line_text TEXT NOT NULL DEFAULT '',
  task_id UUID NOT NULL,
  work_date DATE NOT NULL,
  quantity NUMERIC NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL DEFAULT '',
  production_entry_id UUID,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','undone','superseded')),
  created_by TEXT NOT NULL,
  created_by_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  undone_by TEXT,
  undone_at TIMESTAMPTZ
);
-- Một dòng của một tin chỉ được nhập một lần cho tới khi hoàn tác.
CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_progress_imports_line
  ON workspace_progress_imports(message_id, line_index) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_workspace_progress_imports_project_date
  ON workspace_progress_imports(project_id, work_date);

-- Bot nhớ lựa chọn: lần đầu Leader viết "Scan tài liệu 50.996 trang" ở dự án có cả Scan
-- A4/A3/A0, người bấm chọn Scan A4; từ đó cùng cụm từ trong dự án này tự nhập Scan A4.
CREATE TABLE IF NOT EXISTS workspace_progress_aliases (
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  phrase_key TEXT NOT NULL,
  task_id UUID NOT NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (project_id, phrase_key)
);
