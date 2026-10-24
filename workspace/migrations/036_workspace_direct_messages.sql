-- Tin nhắn trực tiếp 1-1: kênh 'direct' không gắn dự án, đúng hai thành viên.
ALTER TABLE workspace_channels DROP CONSTRAINT IF EXISTS workspace_channels_channel_type_check;
ALTER TABLE workspace_channels ADD CONSTRAINT workspace_channels_channel_type_check
  CHECK (channel_type IN ('announcement','department','project','work_group','direct'));
-- work_group_key của kênh direct = "dm:<uuid nhỏ>:<uuid lớn>": mỗi cặp người chỉ có một kênh.
CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_direct_pair
  ON workspace_channels(workspace_id, work_group_key) WHERE channel_type='direct';
