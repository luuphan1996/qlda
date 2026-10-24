ALTER TABLE workspace_agent_bots
  ADD COLUMN IF NOT EXISTS basic_instructions TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS basic_context TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';

COMMENT ON COLUMN workspace_agent_bots.basic_instructions IS
  'Hướng dẫn nền do quản trị viên cung cấp cho bot; không chứa bí mật/API key.';
COMMENT ON COLUMN workspace_agent_bots.basic_context IS
  'Ngữ cảnh nghiệp vụ cơ bản được nạp vào mỗi lượt trả lời.';
