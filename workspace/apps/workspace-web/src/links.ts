import { openInQlda } from "./api";
import { paramsFromQlda } from "./handbook/model";
import { SECTIONS } from "./projects/sections";
import { VIEWS, type View } from "./route";

// Đích của một liên kết nghiệp vụ QLDA ("#/work-items/<id>", "#/qlda/<id>?tab=...").
// Phân hệ đã chạy trong Workspace thì mở tại chỗ; chưa chuyển thì mở đúng tab QLDA.
export type LinkTarget =
  | { kind: "native"; view: View; params: Record<string, string> }
  | { kind: "qlda"; hash: string }
  | { kind: "external"; url: string };

export function resolveLink(link: string): LinkTarget {
  // Link họp Meet/Teams/Zalo: mở tab mới, không mang theo phiên Workspace.
  if (/^https:\/\//i.test(link)) return { kind: "external", url: link };
  const raw = link.startsWith("#") ? link : `#${link}`;
  const hash = raw === "#" ? "#/summary" : raw;
  // "#/ws/<màn>?..." là màn của chính Workspace (thẻ bot dùng để mở Báo cáo nhanh…).
  const own = /^#\/ws\/([a-z]+)(?:\?(.*))?$/.exec(hash);
  if (own && (VIEWS as string[]).includes(own[1]))
    return { kind: "native", view: own[1] as View, params: Object.fromEntries(new URLSearchParams(own[2] || "")) };
  const work = /^#\/work-items\/([^/?#]+)/.exec(hash);
  if (work) return { kind: "native", view: "work", params: { item: work[1] } };
  // Danh sách Hộp việc (#/work-items?view=mine|created|all) và trang tổng hợp QLDA.
  if (/^#\/work-items(?:\?.*)?$/.test(hash)) return { kind: "native", view: "work", params: {} };
  if (/^#\/summary(?:\?.*)?$/.test(hash)) return { kind: "native", view: "today", params: {} };
  if (/^#\/assets(?:\?.*)?$/.test(hash)) return { kind: "native", view: "assets", params: {} };
  if (/^#\/users(?:\?.*)?$/.test(hash)) return { kind: "native", view: "users", params: {} };
  if (/^#\/settings(?:\?.*)?$/.test(hash)) return { kind: "native", view: "settings", params: {} };
  if (/^#\/report-templates(?:\?.*)?$/.test(hash)) return { kind: "native", view: "report-templates", params: {} };
  const handbook = paramsFromQlda(hash);
  if (handbook) return { kind: "native", view: "handbook", params: handbook };
  const project = /^#\/qlda\/([0-9a-f-]{36})(?:\?(.*))?$/i.exec(hash);
  if (project) {
    const tab = new URLSearchParams(project[2] || "").get("tab") || "overview";
    const section = SECTIONS.find((s) => (s.qldaTab || s.key) === tab);
    if (section?.native) return { kind: "native", view: "projects", params: { id: project[1], tab: section.key } };
  }
  return { kind: "qlda", hash };
}

export function openLink(link: string, navigate: (view: View, params?: Record<string, string>) => void) {
  const target = resolveLink(link || "#/summary");
  if (target.kind === "native") navigate(target.view, target.params);
  else if (target.kind === "external") window.open(target.url, "_blank", "noopener,noreferrer");
  else void openInQlda(target.hash);
}
