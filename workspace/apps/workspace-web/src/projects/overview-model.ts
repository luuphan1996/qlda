// Tổng quan dự án — lớp bọc kiểu cho hai module dùng chung với tab Tổng quan của QLDA:
// services/web-admin/src/operations-cockpit.js (QldaOperations: việc cần xử lý) và
// project-scurve.js (QldaSCurve: đường S tiến độ / chi phí). Workspace không tự tính lại.
import * as opsModule from "../../../../services/web-admin/src/operations-cockpit.js";
import * as scurveModule from "../../../../services/web-admin/src/project-scurve.js";

// ---------- Việc cần xử lý (QldaOperations.build) ----------
export type TriageGroup = "data" | "schedule" | "cost";
export type TriageItem = {
  group: TriageGroup;
  id: string;
  title: string;
  evidence: string;
  actionTab: string;
  steps: string[];
  owner: string;
  severity: "high" | "medium" | string;
};
export type Diagnosis = { items: TriageItem[]; counts: Record<TriageGroup, number>; level: "ok" | "watch" | "risk" };
type OpsApi = {
  build(input: {
    project?: unknown;
    control?: unknown;
    intelligence?: unknown;
    tasks?: unknown[];
    checklist?: unknown[];
    cost?: CostSnapshot | null;
    costAllowed?: boolean;
    today?: string;
  }): Diagnosis;
};

// ---------- Đường S (QldaSCurve) ----------
export type SCurvePoint = { date: string; plannedProgress: number | null; actualProgress: number | null };
export type SCurveDetail = { tasks: unknown[]; production: unknown[]; holidays: string[]; project: unknown; asOf?: string; sourceNote?: string };
export type ProgressRow = {
  id: string;
  name: string;
  owner: string;
  unit: string;
  baseline: number;
  weight: number;
  start: string;
  end: string;
  excluded: boolean;
  plannedPercent: number | null;
  actualPercent: number | null;
  plannedQuantity: number | null;
  actualQuantity: number | null;
  variance: number | null;
  missing: string[];
};
export type ProgressModel = {
  weightTotal: number;
  items: { id: string; name: string }[];
  series: SCurvePoint[];
  issues: string[];
  snapshot(day: string): ProgressRow[];
};
export type CostEntry = { id: string; line: number; group: string; title: string; status: string; date: string; amount: number; recognized: boolean; dateBasis: string };
export type CostCurveRow = {
  id: string;
  name: string;
  code: string;
  parent: boolean;
  budget: number;
  start: string;
  end: string;
  actual: number;
  pending: number;
  undated: number;
  variance: number;
  entries: CostEntry[];
  missing: string[];
};
export type CostCurveModel = {
  versionId: string;
  versions: { id: string; name?: string }[];
  items: CostCurveRow[];
  unmatched: CostEntry[];
  budget: number;
  actual: number;
  undated: number;
  pending: number;
  series: SCurvePoint[];
};
// Bảng chi phí kèm đề nghị thanh toán / công tác phí, như controlRoomCost của QLDA (loadControlRoom).
export type CostSnapshot = Record<string, unknown> & {
  estimateRows?: ({ id: string; startDate?: string; endDate?: string } & Record<string, unknown>)[];
  estimateVersions?: { id: string; name?: string }[];
};
type SCurveApi = {
  progress(detail: SCurveDetail & { asOf?: string }): ProgressModel;
  costs(input: { store: CostSnapshot; asOf: string; versionId?: string }): CostCurveModel;
  todayVN(): string;
};

type Loaded = { default?: unknown };
const globals = globalThis as unknown as { QldaOperations?: OpsApi; QldaSCurve?: SCurveApi };
export const Operations = ((opsModule as Loaded).default ?? globals.QldaOperations) as OpsApi;
export const SCurve = ((scurveModule as Loaded).default ?? globals.QldaSCurve) as SCurveApi;

// ---------- Định dạng như app.js (formatNumber / formatVnd) ----------
export function fmtNum(value: unknown) {
  const n = Number(value || 0);
  if (Number.isNaN(n)) return "0";
  const [intPart, decPart] = n.toFixed(2).split(".");
  const formatted = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return decPart === "00" ? formatted : `${formatted},${decPart}`;
}
export function fmtVnd(value: unknown) {
  const amount = Number(value || 0);
  if (!Number.isFinite(amount)) return "—";
  if (Math.abs(amount) >= 1_000_000) return `${(amount / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} tr`;
  return fmtNum(Math.round(amount));
}
export const fmtDate = (value?: string | null) => (value ? String(value).slice(0, 10).split("-").reverse().join("/") : "");

// ---------- Chỉ số giao hàng (control-room.deliveryMetrics) ----------
type Num = number | null;
export type DeliveryMetrics = {
  deliveryOutput?: { unit?: string; configured?: boolean; actualQuantity?: Num; plannedQuantity?: number; completionPercent?: Num };
  productivity?: { unit?: string; efficiency?: Num; earnedManDays?: number };
  labor?: { totalManDays?: number; producingManDays?: number; unlinkedManDays?: number; unlinkedShare?: number };
  laborCost?: { total?: number; source?: string; payrollCoveragePercent?: number; profileCoveragePercent?: number };
  unitCost?: { costPerUnit?: Num; fullCostPerUnit?: Num; laborCost?: number; otherCost?: number; breakdown?: Record<string, number> };
  fullCost?: { costPerUnit?: Num; total?: number; components?: Record<string, number> };
  budgetVsActual?: BudgetVsActual;
  pipeline?: { groups?: PipelineGroup[] };
  dataQuality?: { attendanceRows?: number; issues?: { code?: string; severity?: string; message: string }[] };
  commercial?: { message?: string };
};
export type BudgetVsActual = {
  hasEstimate: boolean;
  laborSectionName?: string;
  plannedManDays: number;
  actualManDays: number;
  consumedShare: Num;
  items: { name: string; actualGroup?: string; plannedManDays: number; actualManDays: number; consumedShare: Num; overspent?: boolean }[];
  notStarted: { name: string; plannedManDays: number }[];
  unmatchedActual: { name: string; manDays: number }[];
};
export type PipelineGroup = {
  name: string;
  linked: boolean;
  quantity: number;
  unit?: string;
  manDays: number;
  ratePerManDay: Num;
  targetRate: number;
  efficiency: Num;
  laborCost?: number;
  costPerUnit: Num;
};
export type StageForecast = {
  status?: string;
  criticalStageId?: string;
  criticalStageName?: string;
  stages: { taskId: string; name: string; producedVolume: number; baselineVolume: number; dailyRate: number; usedTargetRate?: boolean; forecastDate?: string }[];
  backlogs?: { fromName: string; toName: string; waitingVolume: number; successorStarted: boolean }[];
};

export type Tone = "good" | "warn" | "bad" | "neutral";
export function deliveryTone(value: Num | undefined, { good = 100, warn = 80, invert = false } = {}): Tone {
  if (value === null || value === undefined) return "neutral";
  if (invert) return value > good ? "bad" : value > warn ? "warn" : "good";
  return value >= good ? "good" : value >= warn ? "warn" : "bad";
}

const LABOR_SOURCE: Record<string, string> = {
  approved_payroll: "bảng lương đã duyệt",
  calculated_payroll: "bảng lương đã tính",
  salary_profile: "profile lương theo ngày",
  leader_estimate: "đơn giá Leader dự toán",
  project_rate_fallback: "đơn giá dự phòng dự án",
  mixed: "hỗn hợp",
  none: "chưa có",
};
export const laborSourceLabel = (source?: string) => LABOR_SOURCE[source || ""] || source || "chưa có";

// renderDeliveryMetricGrid của QLDA: 5 thẻ + ghi chú bao phủ/chất lượng dữ liệu.
export function deliveryCards(m: DeliveryMetrics) {
  const p = m.productivity || {};
  const u = m.unitCost || {};
  const l = m.labor || {};
  const b = m.budgetVsActual;
  const out = m.deliveryOutput;
  const unit = out?.unit || p.unit || "đơn vị";
  const completion = out?.completionPercent;
  const parts = m.fullCost?.components || u.breakdown || {};
  const fullPerUnit = m.fullCost?.costPerUnit ?? u.fullCostPerUnit;
  const cards: { label: string; value: string; note: string; tone: Tone }[] = [
    {
      label: "Sản lượng giao hàng",
      value: out?.actualQuantity === null ? "—" : `${fmtNum(out?.actualQuantity || 0)} ${unit}`,
      note: out?.configured
        ? `Kế hoạch ${fmtNum(out.plannedQuantity || 0)} ${unit}${completion === null || completion === undefined ? "" : ` · hoàn thành ${completion}%`}`
        : "Chưa cấu hình đơn vị đầu ra và hệ số quy đổi WBS",
      tone: deliveryTone(completion, { good: 100, warn: 70 }),
    },
    {
      label: "Hiệu suất so định mức",
      value: p.efficiency === null || p.efficiency === undefined ? "—" : `${p.efficiency}%`,
      note:
        p.efficiency === null || p.efficiency === undefined
          ? "Chưa đủ sản lượng, định mức và công sản xuất"
          : `Khối lượng đã làm đáng giá ${fmtNum(p.earnedManDays)} công, thực tế bỏ ra ${fmtNum(l.producingManDays)} công`,
      tone: deliveryTone(p.efficiency, { good: 100, warn: 85 }),
    },
    {
      label: "Giá thành nhân công",
      value: u.costPerUnit === null || u.costPerUnit === undefined ? "—" : `${fmtNum(u.costPerUnit)} đ/${unit}`,
      note: `${fmtVnd(m.laborCost?.total || u.laborCost || 0)} · gồm sản xuất, công nhật, support và Leader · nguồn ${laborSourceLabel(m.laborCost?.source)}`,
      tone: "neutral",
    },
    {
      label: "Giá thành gồm chi phí ghi nhận",
      value: fullPerUnit === null || fullPerUnit === undefined ? "—" : `${fmtNum(fullPerUnit)} đ/${unit}`,
      note: [
        `Tổng ${fmtVnd(m.fullCost?.total ?? (u.laborCost || 0) + (u.otherCost || 0))}`,
        `máy công ty (dự toán) ${fmtVnd(parts.companyEquipmentEstimate || 0)}`,
        `máy thuê/mua ${fmtVnd(parts.externalEquipment || 0)}`,
        `công tác phí ${fmtVnd(parts.travelCost || 0)}`,
        `thanh toán phí ${fmtVnd(parts.paymentFees || 0)}`,
        parts.otherRecognized ? `chi phí khác ${fmtVnd(parts.otherRecognized)}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
      tone: "neutral",
    },
    {
      label: "Quỹ ngày công đã dùng",
      value: b?.hasEstimate && b.consumedShare !== null ? `${b.consumedShare}%` : "—",
      note: b?.hasEstimate ? `${fmtNum(b.actualManDays)} / ${fmtNum(b.plannedManDays)} công dự toán` : "Dự toán chưa khai số người × số ngày",
      tone: deliveryTone(b?.consumedShare, { good: 110, warn: 90, invert: true }),
    },
  ];
  const notes: { text: string; warn: boolean }[] = [];
  if (m.laborCost)
    notes.push({
      text: `Bao phủ bảng lương: ${fmtNum(m.laborCost.payrollCoveragePercent || 0)}% · profile/nguồn tính được: ${fmtNum(m.laborCost.profileCoveragePercent || 0)}%.`,
      warn: false,
    });
  const issues = (m.dataQuality?.issues || []).filter((i) => i.code !== "NO_ATTENDANCE");
  if (issues.length) issues.forEach((i) => notes.push({ text: i.message, warn: i.severity === "warning" || i.severity === "error" }));
  else if (m.commercial?.message) notes.push({ text: m.commercial.message, warn: false });
  return { cards, notes };
}

// ---------- Đường S: vẽ (renderSCurveChart) ----------
export const SCURVE_BOX = { W: 760, H: 240, L: 64, R: 16, T: 20, B: 34 };

export function scurveGeometry(series: SCurvePoint[], mode: "progress" | "cost") {
  const { W, H, L, R, T, B } = SCURVE_BOX;
  const values = series.flatMap((p) => [p.plannedProgress, p.actualProgress]).filter((v): v is number => v !== null && v !== undefined);
  const max = mode === "progress" ? 100 : Math.max(1, ...values);
  const x = (i: number) => L + (series.length < 2 ? 0 : (i / (series.length - 1)) * (W - L - R));
  const y = (v: number) => T + (1 - Number(v) / max) * (H - T - B);
  const lines = (key: "plannedProgress" | "actualProgress") => {
    const segments: string[][] = [];
    let current: string[] = [];
    series.forEach((p, i) => {
      const v = p[key];
      if (v === null || v === undefined) {
        if (current.length) segments.push(current);
        current = [];
      } else current.push(`${x(i)},${y(v)}`);
    });
    if (current.length) segments.push(current);
    return segments.map((points) => points.join(" "));
  };
  const div = max >= 1_000_000 ? 1_000_000 : max >= 1000 ? 1000 : 1;
  const suffix = mode === "cost" ? (max >= 1_000_000 ? "tr" : max >= 1000 ? "nghìn" : "đ") : "%";
  const grid = [0, 0.25, 0.5, 0.75, 1].map((k) => ({
    y: y(k * max),
    label: `${mode === "progress" ? k * 100 : fmtNum(Math.round(((k * max) / div) * 100) / 100)}${suffix}`,
  }));
  const count = Math.min(5, series.length);
  const labelIdx = [...new Set(Array.from({ length: count }, (_, i) => Math.round((i * Math.max(series.length - 1, 0)) / Math.max(count - 1, 1))))];
  const labels = labelIdx.map((i) => ({ x: x(i), text: series[i].date, anchor: i === 0 ? "start" : i === series.length - 1 ? "end" : "middle" }));
  return { hasData: values.length > 0, planned: lines("plannedProgress"), actual: lines("actualProgress"), grid, labels };
}

// "Xuất bảng CSV" của QLDA: BOM UTF-8, ô có dấu ngoặc kép, chặn công thức (= + @ -).
export function toCsv(rows: (string | number)[][]) {
  const cell = (v: string | number) => `"${String(v ?? "").replace(/^[=+@-]/, "'$&").replaceAll('"', '""')}"`;
  return `﻿${rows.map((r) => r.map(cell).join(",")).join("\r\n")}`;
}
