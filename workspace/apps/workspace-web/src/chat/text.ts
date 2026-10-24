// Xử lý văn bản thuần cho chat — không đụng DOM để test được bằng vitest.

export const REACTIONS = ["👍", "✅", "❤️", "😄", "👀", "🙏", "🎉", "❗"];
export const QUICK_REACTIONS = ["👍", "✅", "❤️"];

export const LABELS: { key: string; label: string; color: string }[] = [
  { key: "quan-trong", label: "Quan trọng", color: "#ff6b6b" },
  { key: "can-xu-ly", label: "Cần xử lý", color: "#f5a524" },
  { key: "quyet-dinh", label: "Quyết định", color: "#a78bfa" },
  { key: "da-xong", label: "Đã xong", color: "#34d399" },
  { key: "cau-hoi", label: "Câu hỏi", color: "#38bdf8" },
];
export const labelInfo = (key: string) => LABELS.find((l) => l.key === key);

export const EMOJIS =
  "😀 😂 😊 😍 🤔 😅 😢 😡 👍 👎 👏 🙏 💪 🎉 ✅ ❌ ⚠️ ❗ ❓ 🔥 ⭐ 📌 📎 📅 ⏰ 📝 📊 🚧 🛠️ 🚀 💡 👀 ❤️ 💯 🙌 🤝".split(
    " ",
  );

// So khớp không dấu: "nguyen" khớp "Nguyễn".
export function fold(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

export type Trigger = { kind: "@" | "#"; query: string; start: number };

// Đang gõ "@abc" hoặc "#abc" ngay trước con trỏ? "@" phải đứng đầu dòng hoặc
// sau khoảng trắng/dấu ngoặc để không bắt nhầm email.
export function detectTrigger(value: string, caret: number): Trigger | null {
  const before = value.slice(0, caret);
  const match = /(^|[\s(])([@#])([\p{L}\p{N}_.-]{0,30})$/u.exec(before);
  if (!match) return null;
  const start = before.length - match[3].length - 1;
  return { kind: match[2] as "@" | "#", query: match[3], start };
}

export function applyCompletion(
  value: string,
  trigger: Trigger,
  caret: number,
  insert: string,
) {
  const rest = value.slice(caret);
  const next = `${value.slice(0, trigger.start)}${insert}${rest.startsWith(" ") ? "" : " "}${rest}`;
  return { value: next, caret: trigger.start + insert.length + 1 };
}

// Chỉ giữ người được nhắc khi "@Tên" vẫn còn trong nội dung lúc gửi.
export function activeMentionIds(
  body: string,
  picked: { id: string; name: string }[],
) {
  return [
    ...new Set(
      picked.filter((p) => body.includes(`@${p.name}`)).map((p) => p.id),
    ),
  ];
}

export type Token =
  | { type: "text"; value: string }
  | { type: "bold" | "italic" | "code" | "codeblock"; value: string }
  | { type: "link"; value: string }
  | { type: "mention"; value: string }
  | { type: "hashtag"; value: string };

// Định dạng kiểu chat: ```khối```, `code`, **đậm**, _nghiêng_, liên kết,
// @Tên (chỉ tên người có thật trong phòng) và #thẻ. Trả token để render bằng
// React, không bao giờ chèn HTML thô.
export function tokenize(body: string, names: string[] = []): Token[] {
  const tokens: Token[] = [];
  const sortedNames = [...new Set(names.filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  );
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const mention = sortedNames.length
    ? `@(?:${sortedNames.map(escape).join("|")})(?![\\p{L}\\p{N}])`
    : "(?!)";
  const pattern = new RegExp(
    [
      "```([\\s\\S]+?)```",
      "`([^`\\n]+)`",
      "\\*\\*([^*\\n]+)\\*\\*",
      "(?<![\\p{L}\\p{N}])_([^_\\n]+)_(?![\\p{L}\\p{N}])",
      "(https?:\\/\\/[^\\s<>\"]+[^\\s<>\".,;:!?)\\]])",
      `(${mention})`,
      "(?<![\\p{L}\\p{N}_&/])#([\\p{L}\\p{N}_-]{1,40})",
    ].join("|"),
    "gu",
  );
  let last = 0;
  for (const match of body.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last)
      tokens.push({ type: "text", value: body.slice(last, index) });
    const [, block, code, bold, italic, link, who, tag] = match;
    if (block != null)
      tokens.push({ type: "codeblock", value: block.replace(/^\n|\n$/g, "") });
    else if (code != null) tokens.push({ type: "code", value: code });
    else if (bold != null) tokens.push({ type: "bold", value: bold });
    else if (italic != null) tokens.push({ type: "italic", value: italic });
    else if (link != null) tokens.push({ type: "link", value: link });
    else if (who != null) tokens.push({ type: "mention", value: who.slice(1) });
    else if (tag != null)
      tokens.push({ type: "hashtag", value: tag.normalize("NFC").toLowerCase() });
    last = index + match[0].length;
  }
  if (last < body.length) tokens.push({ type: "text", value: body.slice(last) });
  return tokens;
}

export function dayLabel(iso: string, now = new Date()) {
  const date = new Date(iso);
  const start = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((start(now) - start(date)) / 86_400_000);
  if (diff === 0) return "Hôm nay";
  if (diff === 1) return "Hôm qua";
  return date.toLocaleDateString("vi-VN", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function sameDay(a: string, b: string) {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

// Gom tin liên tiếp của cùng người trong 5 phút, cùng ngày, như Slack/Teams.
export function isGrouped(
  prev: { actorId: string; createdAt: string; messageType: string } | undefined,
  current: { actorId: string; createdAt: string; messageType: string },
) {
  if (!prev || prev.actorId !== current.actorId) return false;
  if (prev.messageType !== "message" || current.messageType !== "message")
    return false;
  if (!sameDay(prev.createdAt, current.createdAt)) return false;
  return (
    new Date(current.createdAt).getTime() - new Date(prev.createdAt).getTime() <
    5 * 60_000
  );
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const last = parts.at(-1)!;
  return (parts.length > 1 ? parts[0][0] + last[0] : last.slice(0, 2)).toUpperCase();
}

export function avatarColor(seed: string) {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `hsl(${hash % 360} 55% 42%)`;
}
