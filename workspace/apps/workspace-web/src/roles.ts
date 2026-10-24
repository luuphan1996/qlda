// Tên vai trò hiển thị (khớp Quản trị tài khoản của QLDA).
export const ROLE_LABEL: Record<string, string> = {
  "department-leadership": "Ban lãnh đạo phòng",
  "project-admin": "Admin dự án",
  "project-manager": "PM",
  "project-leader": "Leader",
  "project-support": "Support",
};

export const roleLabel = (role: string) => ROLE_LABEL[role] || role;

// Chữ cái đại diện: chữ đầu của tên (từ cuối) + họ, như avatar QLDA ("Admin dự án" → "AA").
export function initialsOf(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}
