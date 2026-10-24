-- Cuộc họp gắn với kênh: không tự làm gọi video, chỉ lưu link Meet/Teams/Zalo có sẵn.
CREATE TABLE IF NOT EXISTS workspace_meetings (
  id UUID PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES workspace_channels(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  -- Tin thông báo cuộc họp trong kênh; luồng của tin này là nơi nhắc giờ và cập nhật việc.
  message_id UUID REFERENCES workspace_messages(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  agenda TEXT NOT NULL DEFAULT '',
  meeting_url TEXT NOT NULL DEFAULT '',
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','done','cancelled')),
  summary TEXT NOT NULL DEFAULT '',
  decisions TEXT NOT NULL DEFAULT '',
  minutes_by TEXT,
  minutes_at TIMESTAMPTZ,
  reminder_sent_at TIMESTAMPTZ,
  created_by TEXT NOT NULL,
  created_by_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_workspace_meetings_channel ON workspace_meetings(channel_id, starts_at DESC);
CREATE INDEX IF NOT EXISTS idx_workspace_meetings_upcoming ON workspace_meetings(status, starts_at);

CREATE TABLE IF NOT EXISTS workspace_meeting_attendees (
  meeting_id UUID NOT NULL REFERENCES workspace_meetings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  PRIMARY KEY (meeting_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_workspace_meeting_attendees_user ON workspace_meeting_attendees(user_id);

-- Việc cần làm trong biên bản; có người nhận thì thành đầu việc Hộp việc (sourceType=meeting).
CREATE TABLE IF NOT EXISTS workspace_meeting_actions (
  id UUID PRIMARY KEY,
  meeting_id UUID NOT NULL REFERENCES workspace_meetings(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  assignee_id UUID,
  assignee_name TEXT NOT NULL DEFAULT '',
  due_at TIMESTAMPTZ,
  work_item_id UUID,
  work_item_code TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_workspace_meeting_actions_meeting ON workspace_meeting_actions(meeting_id, position);
