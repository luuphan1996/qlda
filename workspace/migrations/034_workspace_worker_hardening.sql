-- Worker outbox: thu hồi sự kiện bị kẹt ở 'processing' khi worker dừng giữa chừng.
ALTER TABLE workspace_domain_outbox ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_workspace_outbox_claim
  ON workspace_domain_outbox(status, available_at)
  WHERE status IN ('pending','failed','processing');

-- Bot AI: ghi lại lượng dữ liệu đã gửi ra provider ngoài cho mỗi lượt trả lời.
ALTER TABLE workspace_agent_bot_turns ADD COLUMN IF NOT EXISTS prompt_chars INTEGER NOT NULL DEFAULT 0;
ALTER TABLE workspace_agent_bot_turns ADD COLUMN IF NOT EXISTS history_messages INTEGER NOT NULL DEFAULT 0;
ALTER TABLE workspace_agent_bot_turns ADD COLUMN IF NOT EXISTS runtime_toolsets TEXT NOT NULL DEFAULT '';
