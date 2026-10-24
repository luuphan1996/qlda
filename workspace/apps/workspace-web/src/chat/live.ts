import { createContext, useContext } from "react";

// Trạng thái online dùng chung cho avatar, danh sách thành viên và đầu phòng.
export type Presence = { online: Set<string>; lastSeen: Record<string, string> };
export const PresenceContext = createContext<Presence>({ online: new Set(), lastSeen: {} });
export const usePresence = () => useContext(PresenceContext);

export function lastSeenText(iso: string | undefined, now = Date.now()) {
  if (!iso) return "Chưa hoạt động gần đây";
  const minutes = Math.max(Math.round((now - new Date(iso).getTime()) / 60_000), 0);
  if (minutes < 1) return "Vừa hoạt động";
  if (minutes < 60) return `Hoạt động ${minutes} phút trước`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Hoạt động ${hours} giờ trước`;
  return `Hoạt động ${Math.round(hours / 24)} ngày trước`;
}

// "An đang soạn tin…", "An và Bình đang soạn tin…", "An, Bình và 2 người khác…"
export function typingText(names: string[]) {
  if (!names.length) return "";
  if (names.length === 1) return `${names[0]} đang soạn tin`;
  if (names.length === 2) return `${names[0]} và ${names[1]} đang soạn tin`;
  return `${names[0]}, ${names[1]} và ${names.length - 2} người khác đang soạn tin`;
}

export type ViewerKind = "image" | "pdf" | "word" | "sheet" | "text" | "unsupported";

export function viewerKind(name: string, mime = ""): ViewerKind {
  const ext = name.toLowerCase().split(".").pop() || "";
  if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) return "image";
  if (ext === "pdf" || mime === "application/pdf") return "pdf";
  if (ext === "docx") return "word";
  if (["xlsx", "xls", "csv", "ods"].includes(ext)) return "sheet";
  if (["txt", "md", "json", "log", "xml"].includes(ext) || mime.startsWith("text/")) return "text";
  return "unsupported";
}

// Tên cột kiểu Excel: 0 → A, 25 → Z, 26 → AA.
export function columnName(index: number) {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}
