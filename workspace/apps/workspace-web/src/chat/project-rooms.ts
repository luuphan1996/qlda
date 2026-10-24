import type { Channel } from "../api";

// Bộ kênh chuẩn của mỗi dự án (server: PROJECT_ROOMS trong workspace-pilot.js), đúng thứ tự hiển thị.
// Kênh tự tạo thêm (PM lập phòng riêng) xếp sau, theo tên.
export type ProjectRoomKind = "report" | "general" | "equipment" | "leadership";
export const PROJECT_ROOMS: { kind: ProjectRoomKind; label: string; icon: string; hint: string }[] = [
  { kind: "report", label: "Báo cáo", icon: "📊", hint: "Leader báo tiến độ, bot cảnh báo và nhắc báo cáo" },
  { kind: "general", label: "Trao đổi chung", icon: "💬", hint: "Trao đổi của cả đội dự án" },
  { kind: "equipment", label: "Nhận thiết bị", icon: "📦", hint: "Phiếu chuyển thiết bị tự đăng khi xuất kho, nhận, hủy" },
  { kind: "leadership", label: "Quản trị lãnh đạo", icon: "🛡", hint: "Chỉ Admin/BLĐ và PM dự án" },
];

export function projectRoomKind(c: Pick<Channel, "type" | "workGroupKey">): ProjectRoomKind | null {
  if (c.type === "project") return "general";
  if (c.type !== "work_group") return null;
  return (["report", "equipment", "leadership"] as const).find((k) => k === c.workGroupKey) || null;
}

export function projectRoomMeta(c: Pick<Channel, "type" | "workGroupKey">) {
  const kind = projectRoomKind(c);
  return kind ? PROJECT_ROOMS.find((r) => r.kind === kind)! : null;
}

// "Dự án X · Báo cáo" → "Báo cáo"; kênh tự tạo giữ phần tên sau dấu "·".
export function projectRoomLabel(c: Pick<Channel, "type" | "workGroupKey" | "name">) {
  return projectRoomMeta(c)?.label || c.name.split(" · ").slice(1).join(" · ") || c.name;
}

export function projectNameOf(c: Pick<Channel, "name">) {
  return c.name.split(" · ")[0] || c.name;
}

const rank = (c: Channel) => {
  const kind = projectRoomKind(c);
  return kind ? PROJECT_ROOMS.findIndex((r) => r.kind === kind) : PROJECT_ROOMS.length;
};
export function sortProjectRooms(channels: Channel[]) {
  return [...channels].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "vi"));
}

export type ProjectGroup = { id: string; name: string; channels: Channel[]; unread: number; mentions: number };

// Dự án trong Trao đổi: bỏ dự án đã hoàn thành, mỗi dự án một nhóm có kênh theo thứ tự chuẩn.
export function groupProjectRooms(channels: Channel[]): ProjectGroup[] {
  const byProject = new Map<string, Channel[]>();
  for (const c of channels) {
    if (!c.projectId || c.projectCompleted) continue;
    byProject.set(c.projectId, [...(byProject.get(c.projectId) || []), c]);
  }
  return [...byProject.entries()]
    .map(([id, list]) => {
      const rooms = sortProjectRooms(list);
      const general = rooms.find((c) => c.type === "project") || rooms[0];
      return {
        id,
        name: projectNameOf(general),
        channels: rooms,
        unread: rooms.reduce((sum, c) => sum + (c.muted ? 0 : c.unreadCount), 0),
        mentions: rooms.reduce((sum, c) => sum + c.mentionCount, 0),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "vi"));
}
