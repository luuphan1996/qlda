-- "Xóa ở phía tôi": ẩn tin khỏi dòng thời gian của một người, không ảnh hưởng
-- người khác và không xóa dữ liệu (khác với thu hồi).
CREATE TABLE IF NOT EXISTS workspace_message_hidden (
  message_id UUID NOT NULL REFERENCES workspace_messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, message_id)
);
