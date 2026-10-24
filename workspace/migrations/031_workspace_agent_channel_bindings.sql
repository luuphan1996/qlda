CREATE TABLE IF NOT EXISTS workspace_agent_bot_channels (
  bot_id UUID NOT NULL REFERENCES workspace_agent_bots(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES workspace_channels(id) ON DELETE CASCADE,
  trigger_mode TEXT NOT NULL DEFAULT 'mention' CHECK (trigger_mode IN ('mention','all_messages')),
  wake_words JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'disabled' CHECK (status IN ('disabled','active')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (bot_id, channel_id),
  CHECK (jsonb_typeof(wake_words) = 'array')
);

CREATE TABLE IF NOT EXISTS workspace_agent_bot_turns (
  id UUID PRIMARY KEY,
  bot_id UUID NOT NULL REFERENCES workspace_agent_bots(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES workspace_channels(id) ON DELETE CASCADE,
  source_message_id UUID NOT NULL REFERENCES workspace_messages(id) ON DELETE CASCADE,
  response_message_id UUID REFERENCES workspace_messages(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','completed','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  UNIQUE (bot_id, source_message_id)
);

CREATE INDEX IF NOT EXISTS idx_workspace_agent_bot_turns_queue
  ON workspace_agent_bot_turns(status, updated_at);
