-- Bot nghiệp vụ (không dùng AI): chỉ nhắc/đẩy thẻ có nút vào kênh Trao đổi chung
-- của dự án. Mặc định BẬT; PM/Admin tắt theo từng kênh.
CREATE TABLE IF NOT EXISTS workspace_ops_bot_settings (
  channel_id UUID NOT NULL REFERENCES workspace_channels(id) ON DELETE CASCADE,
  bot_key TEXT NOT NULL CHECK (bot_key IN ('health_digest','work_due','report_reminder')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (channel_id, bot_key)
);

-- Chống đăng lặp: mỗi (bot, khóa) chỉ đăng một lần, ví dụ "dự án X · cảnh báo Y · ngày D".
CREATE TABLE IF NOT EXISTS workspace_ops_bot_posts (
  bot_key TEXT NOT NULL,
  dedupe_key TEXT NOT NULL,
  channel_id UUID REFERENCES workspace_channels(id) ON DELETE CASCADE,
  message_id UUID REFERENCES workspace_messages(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (bot_key, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_workspace_ops_bot_posts_created ON workspace_ops_bot_posts(created_at);
