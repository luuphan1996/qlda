// Tổng quan danh mục dự án (trang #/summary của QLDA): renderStats, renderStatusBreakdown,
// renderDeadlineChart, renderPmChart, renderDashboard (dự án ưu tiên), renderRecommendations,
// renderProjectHealthList. Cùng getProjectSignal/getPriorityScore/getProgress.
import type { Project } from "../api";

type P = Pick<Project, "status" | "completed" | "startDate" | "endDate">;
export type SignalKey = "overdue" | "due-soon" | "paused" | "planned" | "active" | "completed";
export type Signal = { key: SignalKey; label: string; severity: number; daysLeft: number };

const statusOf = (p: Pick<Project, "status" | "completed">) => p.status || (p.completed ? "completed" : "active");
function dayOf(v?: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || "");
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
const midnight = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate());

// getProjectSignal: thiếu ngày kết thúc thì số ngày còn lại là NaN và rơi về "Chưa chạy"/"Đang thực hiện".
export function signalOf(p: P, now = new Date()): Signal {
  const status = statusOf(p);
  const today = midnight(now);
  const end = dayOf(p.endDate);
  const start = dayOf(p.startDate);
  const daysLeft = end ? Math.ceil((end.getTime() - today.getTime()) / 86_400_000) : Number.NaN;
  if (status === "completed") return { key: "completed", label: "Hoàn thành", severity: 5, daysLeft };
  if (daysLeft < 0) return { key: "overdue", label: `Chậm ${Math.abs(daysLeft)} ngày`, severity: 1, daysLeft };
  if (status === "paused") return { key: "paused", label: "Tạm dừng", severity: 2, daysLeft };
  if (daysLeft <= 7) return { key: "due-soon", label: `Còn ${daysLeft} ngày`, severity: 3, daysLeft };
  if ((start && today < start) || status === "planned") return { key: "planned", label: "Chưa chạy", severity: 4, daysLeft };
  return { key: "active", label: "Đang thực hiện", severity: 4, daysLeft };
}

export function progressOf(p: Pick<Project, "progress" | "status" | "completed">) {
  const raw = p.progress as unknown;
  if (raw !== undefined && raw !== null && raw !== "") {
    const n = Number(raw);
    return Math.round(Math.min(Math.max(Number.isFinite(n) ? n : 0, 0), 100));
  }
  return statusOf(p) === "completed" ? 100 : 0;
}

const STATUS_ORDER: Record<string, number> = { planned: 4, active: 3, paused: 2, completed: 5 };
export function priorityScore(p: P, now = new Date()) {
  const s = signalOf(p, now);
  return s.severity * 1000 + (STATUS_ORDER[statusOf(p)] || 6) * 10 + Math.max(s.daysLeft, -365);
}
// NaN (thiếu ngày kết thúc) không so sánh được: xếp sau trong cùng mức như sort() của trình duyệt sẽ làm lộn xộn.
export const byPriority = (projects: Project[], now = new Date()) =>
  [...projects].sort((a, b) => {
    const x = priorityScore(a, now);
    const y = priorityScore(b, now);
    if (Number.isNaN(x) || Number.isNaN(y)) return Number.isNaN(x) ? (Number.isNaN(y) ? 0 : 1) : -1;
    return x - y;
  });

export function portfolioStats(projects: Project[], now = new Date()) {
  let active = 0;
  let dueSoon = 0;
  let overdue = 0;
  let completed = 0;
  let progress = 0;
  for (const p of projects) {
    const status = statusOf(p);
    if (status === "active") active++;
    if (status === "completed") completed++;
    const key = signalOf(p, now).key;
    if (key === "due-soon") dueSoon++;
    else if (key === "overdue") overdue++;
    progress += progressOf(p);
  }
  return { total: projects.length, active, dueSoon, overdue, completed, avgProgress: projects.length ? Math.round(progress / projects.length) : 0 };
}

export const BREAKDOWN: { key: SignalKey; label: string }[] = [
  { key: "overdue", label: "Quá hạn" },
  { key: "due-soon", label: "Sắp đến hạn" },
  { key: "active", label: "Đang chạy" },
  { key: "paused", label: "Tạm dừng" },
  { key: "planned", label: "Chưa chạy" },
  { key: "completed", label: "Hoàn thành" },
];
export function statusBreakdown(projects: Project[], now = new Date()) {
  const counts: Record<string, number> = {};
  for (const p of projects) counts[signalOf(p, now).key] = (counts[signalOf(p, now).key] || 0) + 1;
  const total = Math.max(projects.length, 1);
  return BREAKDOWN.map((b) => ({ ...b, count: counts[b.key] || 0, percent: Math.round(((counts[b.key] || 0) / total) * 100) }));
}

// Quá hạn + 6 tháng tới; "Cần chú ý" = quá hạn hoặc còn ≤ 7 ngày. Bỏ dự án đã xong / không có ngày kết thúc.
export function deadlineBuckets(projects: Project[], now = new Date()) {
  const today = midnight(now);
  const buckets = [{ label: "Quá hạn", total: 0, risk: 0 }];
  const index = new Map<string, number>();
  for (let i = 0; i < 6; i++) {
    const d = new Date(today.getFullYear(), today.getMonth() + i, 1);
    index.set(`${d.getFullYear()}-${d.getMonth()}`, buckets.length);
    buckets.push({ label: `Th${d.getMonth() + 1}/${String(d.getFullYear()).slice(2)}`, total: 0, risk: 0 });
  }
  for (const p of projects) {
    if (statusOf(p) === "completed") continue;
    const end = dayOf(p.endDate);
    if (!end) continue;
    if (end < today) {
      buckets[0].total++;
      buckets[0].risk++;
      continue;
    }
    const i = index.get(`${end.getFullYear()}-${end.getMonth()}`);
    if (i === undefined) continue;
    buckets[i].total++;
    const key = signalOf(p, now).key;
    if (key === "due-soon" || key === "overdue") buckets[i].risk++;
  }
  return buckets.map((b) => ({ label: b.label, risk: b.risk, safe: b.total - b.risk, total: b.total }));
}

// Top 8 PM theo số dự án chưa xong; "cần chú ý" = quá hạn, sắp hạn hoặc tạm dừng.
export function pmWorkload(projects: Project[], now = new Date()) {
  const by = new Map<string, { total: number; risk: number }>();
  for (const p of projects) {
    if (statusOf(p) === "completed") continue;
    const pm = (p.manager || "").trim() || "Chưa gán PM";
    const bucket = by.get(pm) || { total: 0, risk: 0 };
    bucket.total++;
    const key = signalOf(p, now).key;
    if (key === "overdue" || key === "due-soon" || key === "paused") bucket.risk++;
    by.set(pm, bucket);
  }
  return [...by.entries()]
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 8)
    .map(([pm, v]) => ({ pm, ...v }));
}

export const isAttention = (p: P, now = new Date()) => ["overdue", "due-soon", "paused"].includes(signalOf(p, now).key);

// Dự án ưu tiên xử lý: các dự án cần chú ý (tối đa 8); không có thì 5 dự án đầu theo ưu tiên.
export function priorityProjects(projects: Project[], now = new Date()) {
  const sorted = byPriority(projects, now);
  const attention = sorted.filter((p) => isAttention(p, now));
  return { attention, items: (attention.length ? attention : sorted.slice(0, 5)).slice(0, 8) };
}

export function recommendations(projects: Project[], now = new Date()) {
  let overdue = 0;
  let dueSoon = 0;
  let paused = 0;
  let planned = 0;
  for (const p of projects) {
    const key = signalOf(p, now).key;
    const status = statusOf(p);
    if (key === "overdue") overdue++;
    else if (key === "due-soon") dueSoon++;
    if (status === "paused") paused++;
    else if (status === "planned") planned++;
  }
  const items: string[] = [];
  if (overdue) items.push(`Có ${overdue} dự án quá hạn, cần họp chốt nguyên nhân và ngày cam kết mới.`);
  if (dueSoon) items.push(`${dueSoon} dự án còn dưới 7 ngày, nên kiểm tra nguồn lực và đầu việc còn mở.`);
  if (paused) items.push(`${paused} dự án đang pause, nên phân loại chờ khách hàng, chờ hồ sơ hay chờ nội bộ.`);
  if (planned) items.push(`${planned} dự án chưa chạy, cần xác nhận ngày khởi động và PM phụ trách.`);
  if (projects.length && !projects.some((p) => isAttention(p, now))) items.push("Danh mục đang ổn, tiếp tục theo dõi các mốc kết thúc trong tuần.");
  if (!projects.length) items.push("Tạo dữ liệu dự án đầu tiên để dashboard đưa ra khuyến nghị.");
  return items;
}

// Thang trục y "đẹp" (bội 1/2/5) cho cột đến hạn, để vạch chia là số nguyên dự án.
export function niceMax(value: number) {
  if (value <= 4) return Math.max(value, 1);
  const pow = 10 ** Math.floor(Math.log10(value));
  for (const m of [1, 2, 5, 10]) if (m * pow >= value) return m * pow;
  return 10 * pow;
}
