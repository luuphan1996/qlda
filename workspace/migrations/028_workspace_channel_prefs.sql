-- Tùy chọn cá nhân theo phòng. Tách khỏi workspace_channel_members vì phòng
-- "mở theo phạm vi" không có dòng thành viên nhưng người xem vẫn cần tắt
-- thông báo, ghim hoặc ẩn phòng.
CREATE TABLE IF NOT EXISTS workspace_channel_prefs (
  channel_id UUID NOT NULL REFERENCES workspace_channels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  muted BOOLEAN NOT NULL DEFAULT FALSE,
  favorite BOOLEAN NOT NULL DEFAULT FALSE,
  hidden BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (channel_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_workspace_channel_prefs_user
  ON workspace_channel_prefs(user_id);

CREATE INDEX IF NOT EXISTS idx_workspace_message_attachments_attachment
  ON workspace_message_attachments(attachment_id);
