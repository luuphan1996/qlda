import { useEffect, useState } from "react";

// Điều hướng bằng hash: "#/work?item=<id>", "#/chat?channel=<id>&message=<id>".
// Giữ được trang khi tải lại và cho phép các mục liên kết chéo nhau.
export type View = "today" | "work" | "projects" | "chat" | "approvals" | "handbook" | "assets" | "users" | "report-templates" | "settings" | "bots";
export const VIEWS: View[] = ["today", "work", "projects", "chat", "approvals", "handbook", "assets", "users", "report-templates", "settings", "bots"];
export type Route = { view: View; params: URLSearchParams };

export function parseRoute(hash = location.hash): Route {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const view = (VIEWS as string[]).includes(path) ? (path as View) : "today";
  return { view, params: new URLSearchParams(query) };
}

export function navigate(view: View, params: Record<string, string | undefined> = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const next = `#/${view}${query.size ? `?${query}` : ""}`;
  if (location.hash !== next) location.hash = next;
}

export function useRoute() {
  const [route, setRoute] = useState(parseRoute);
  useEffect(() => {
    const update = () => setRoute(parseRoute());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return route;
}
