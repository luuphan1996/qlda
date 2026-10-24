CREATE TABLE IF NOT EXISTS workspaces (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workspace_channels (
  id UUID PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  channel_type TEXT NOT NULL CHECK (channel_type IN ('announcement','department','project','work_group')),
  name TEXT NOT NULL,
  work_group_key TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  is_read_only BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, project_id, channel_type, work_group_key)
);
CREATE INDEX IF NOT EXISTS idx_workspace_channels_project ON workspace_channels(project_id, status);

CREATE TABLE IF NOT EXISTS workspace_channel_members (
  channel_id UUID NOT NULL REFERENCES workspace_channels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('manager','member','viewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (channel_id, user_id)
);

CREATE TABLE IF NOT EXISTS workspace_messages (
  id UUID PRIMARY KEY,
  client_id TEXT NOT NULL,
  channel_id UUID NOT NULL REFERENCES workspace_channels(id) ON DELETE CASCADE,
  parent_message_id UUID REFERENCES workspace_messages(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  body TEXT NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'message' CHECK (message_type IN ('message','quick_report','system')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','recalled')),
  pinned_at TIMESTAMPTZ,
  pinned_by TEXT,
  edited_at TIMESTAMPTZ,
  recalled_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (channel_id, actor_id, client_id)
);
CREATE INDEX IF NOT EXISTS idx_workspace_messages_channel ON workspace_messages(channel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_workspace_messages_parent ON workspace_messages(parent_message_id, created_at);

CREATE TABLE IF NOT EXISTS workspace_message_mentions (
  message_id UUID NOT NULL REFERENCES workspace_messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_workspace_mentions_user ON workspace_message_mentions(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS workspace_message_receipts (
  message_id UUID NOT NULL REFERENCES workspace_messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_workspace_receipts_user ON workspace_message_receipts(user_id, read_at DESC);

CREATE TABLE IF NOT EXISTS workspace_message_attachments (
  message_id UUID NOT NULL REFERENCES workspace_messages(id) ON DELETE CASCADE,
  attachment_id UUID NOT NULL REFERENCES file_attachments(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, attachment_id)
);

CREATE TABLE IF NOT EXISTS workspace_quick_reports (
  id UUID PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES workspace_channels(id) ON DELETE CASCADE,
  message_id UUID REFERENCES workspace_messages(id) ON DELETE SET NULL,
  report_date DATE NOT NULL,
  work_group_key TEXT NOT NULL DEFAULT '',
  severity TEXT NOT NULL DEFAULT 'normal' CHECK (severity IN ('normal','attention','blocked')),
  completed TEXT NOT NULL DEFAULT '',
  in_progress TEXT NOT NULL DEFAULT '',
  blockers TEXT NOT NULL DEFAULT '',
  support_needed TEXT NOT NULL DEFAULT '',
  next_plan TEXT NOT NULL DEFAULT '',
  linked_task_id UUID REFERENCES project_tasks(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','confirmed','needs_update')),
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  created_by TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_workspace_reports_project_date ON workspace_quick_reports(project_id, report_date DESC);
CREATE INDEX IF NOT EXISTS idx_workspace_reports_inbox ON workspace_quick_reports(status, created_at DESC);

CREATE TABLE IF NOT EXISTS workspace_activity_events (
  id UUID PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_workspace_activity_scope ON workspace_activity_events(workspace_id, project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS workspace_domain_outbox (
  id UUID PRIMARY KEY,
  event_type TEXT NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','completed','failed','dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_workspace_outbox_queue ON workspace_domain_outbox(status, available_at, created_at);

INSERT INTO workspaces (id, code, name)
VALUES ('00000000-0000-4000-8000-000000000001', 'TKDA', 'Workspace Phòng TKDA')
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, updated_at = NOW();

INSERT INTO workspace_channels (id, workspace_id, channel_type, name, description, is_read_only, created_by)
VALUES
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001', 'announcement', 'Thông báo phòng TKDA', 'Thông báo chính thức của phòng', TRUE, 'system'),
  ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000001', 'department', 'Điều hành chung', 'Trao đổi điều hành trong phòng TKDA', FALSE, 'system')
ON CONFLICT (workspace_id, project_id, channel_type, work_group_key) DO NOTHING;
