CREATE TABLE IF NOT EXISTS identity_users (
  id UUID PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  employee_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT 'TKDA',
  role_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  phone TEXT DEFAULT '',
  note TEXT DEFAULT '',
  avatar_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_identity_users_role_key ON identity_users(role_key);
CREATE INDEX IF NOT EXISTS idx_identity_users_status ON identity_users(status);

CREATE TABLE IF NOT EXISTS identity_sessions (
  token TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES identity_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_identity_sessions_user ON identity_sessions(user_id);
