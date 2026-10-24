ALTER TABLE workspace_channels
  ADD COLUMN IF NOT EXISTS membership_mode TEXT NOT NULL DEFAULT 'open';

ALTER TABLE workspace_channels DROP CONSTRAINT IF EXISTS workspace_channels_membership_mode_check;
ALTER TABLE workspace_channels
  ADD CONSTRAINT workspace_channels_membership_mode_check
  CHECK (membership_mode IN ('open', 'restricted'));

CREATE INDEX IF NOT EXISTS idx_workspace_channel_members_user
  ON workspace_channel_members(user_id, channel_id);
