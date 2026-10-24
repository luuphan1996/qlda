CREATE TABLE IF NOT EXISTS workspace_agent_bots (
  id UUID PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  runtime TEXT NOT NULL CHECK (runtime IN ('hermes')),
  runtime_version TEXT NOT NULL DEFAULT '',
  runtime_home TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_configuration'
    CHECK (status IN ('pending_configuration','disabled','active','error')),
  provider_configured BOOLEAN NOT NULL DEFAULT FALSE,
  data_access_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  action_mode TEXT NOT NULL DEFAULT 'approval_required'
    CHECK (action_mode IN ('read_only','approval_required')),
  created_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, code)
);

CREATE TABLE IF NOT EXISTS workspace_agent_bot_projects (
  bot_id UUID NOT NULL REFERENCES workspace_agent_bots(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  project_code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_configuration'
    CHECK (status IN ('pending_configuration','disabled','active')),
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (bot_id, project_id),
  CHECK (jsonb_typeof(permissions) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_workspace_agent_bot_projects_project
  ON workspace_agent_bot_projects(project_id, status);
