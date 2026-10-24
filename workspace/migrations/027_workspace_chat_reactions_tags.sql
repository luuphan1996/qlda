CREATE TABLE IF NOT EXISTS workspace_message_reactions (
  message_id UUID NOT NULL REFERENCES workspace_messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  emoji TEXT NOT NULL CHECK (emoji IN ('👍','✅','❤️','😄','👀','🙏','🎉','❗')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id, emoji)
);
CREATE INDEX IF NOT EXISTS idx_workspace_reactions_message
  ON workspace_message_reactions(message_id);

-- kind='label': nhãn cố định do thành viên gắn (Quan trọng, Cần xử lý...).
-- kind='hashtag': tách tự động từ nội dung (#ten-the), cập nhật khi sửa tin.
CREATE TABLE IF NOT EXISTS workspace_message_tags (
  message_id UUID NOT NULL REFERENCES workspace_messages(id) ON DELETE CASCADE,
  tag TEXT NOT NULL CHECK (char_length(tag) BETWEEN 1 AND 40),
  kind TEXT NOT NULL CHECK (kind IN ('label','hashtag')),
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, kind, tag)
);
CREATE INDEX IF NOT EXISTS idx_workspace_tags_lookup
  ON workspace_message_tags(kind, tag, message_id);
