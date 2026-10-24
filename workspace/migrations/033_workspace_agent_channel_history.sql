ALTER TABLE workspace_agent_bot_channels
  ADD COLUMN IF NOT EXISTS history_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS history_limit INTEGER NOT NULL DEFAULT 30
    CHECK (history_limit BETWEEN 5 AND 100);

COMMENT ON COLUMN workspace_agent_bot_channels.history_enabled IS
  'Cho phép bot đọc lịch sử giới hạn của chính kênh được gắn.';
COMMENT ON COLUMN workspace_agent_bot_channels.history_limit IS
  'Số tin nhắn gần nhất trước tin gọi bot được đưa vào ngữ cảnh.';
