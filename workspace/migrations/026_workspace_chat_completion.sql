CREATE TABLE IF NOT EXISTS workspace_message_revisions (
  id UUID PRIMARY KEY,
  message_id UUID NOT NULL REFERENCES workspace_messages(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('edit', 'recall')),
  previous_body TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workspace_message_revisions_message
  ON workspace_message_revisions(message_id, created_at DESC);
