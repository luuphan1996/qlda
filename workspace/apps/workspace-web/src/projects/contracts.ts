// Hợp đồng dự án — cùng quy tắc với tab Hợp đồng của QLDA (app.js: getContractItemsForUi,
// contractWeekRange, collectContractPayload, saveProjectContractReview).
import type { WbsTask } from "./tasks";

export type WbsRule = { taskId: string; taskName: string; multiplier: number };
export type ContractItem = {
  id?: string;
  itemCode: string;
  itemName: string;
  unit: string;
  contractQuantity: number;
  linkedTaskId: string;
  linkedTaskName?: string;
  linkedWbsRules?: WbsRule[];
  confirmedWbsQuantity?: number;
  suggestedPercent?: number;
  pmCompletedQuantity?: number;
  note?: string;
};
export type ContractReview = { id: string; weekStart: string; weekEnd: string; reviewStatus: string; summaryNote?: string };
export type ContractAppendix = {
  id: string;
  appendixNo?: string;
  appendixName?: string;
  signedDate?: string;
  effectiveDate?: string;
  valueDelta?: number;
  quantityDelta?: number;
  status?: string;
  note?: string;
};
export type Contract = {
  id: string;
  contractNo?: string;
  contractName?: string;
  customerName?: string;
  signedDate?: string;
  effectiveDate?: string;
  endDate?: string;
  contractValue?: number;
  status?: string;
  note?: string;
  items?: ContractItem[];
  appendices?: ContractAppendix[];
  reviews?: ContractReview[];
};
export type ContractsState = {
  contracts: Contract[];
  summary: { totalContracts?: number; totalItems?: number; contractQuantity?: number; confirmedWbsQuantity?: number; wbsSuggestedPercent?: number; latestReview?: { weekStart: string } };
};
export type Charter = { objectives?: string; contractValue?: number; sla?: string; customerContact?: string; inScope?: string; outScope?: string };

export const CONTRACT_STATUS: Record<string, string> = { active: "Đang hiệu lực", draft: "Nháp", completed: "Hoàn thành", paused: "Tạm dừng" };
export const REVIEW_STATUS: Record<string, string> = { draft: "Nháp", submitted: "PM gửi rà soát" };

const isScan = (text: string, size: "a4" | "a3") => new RegExp(`scan\\s*${size}`, "i").test(text);
const pct = (done: number, total: number) => (total ? Math.min(100, Math.round((done / total) * 10000) / 100) : 0);

// Hạng mục hiển thị: hợp đồng đã có → giữ, nhưng gộp Scan A4 + A3 (×2) thành "trang quy đổi";
// chưa có → dựng mẫu từ WBS (một hạng mục/WBS, Scan gộp như trên).
export function contractItems(contract: Contract | null | undefined, tasks: WbsTask[]): ContractItem[] {
  const scanItem = (code: string, quantity: number, confirmed: number, rules: WbsRule[], id = ""): ContractItem => ({
    ...(id ? { id } : {}),
    itemCode: code,
    itemName: "Scan",
    unit: "trang quy đổi",
    contractQuantity: quantity,
    linkedTaskId: "",
    linkedTaskName: "Quy đổi Scan",
    linkedWbsRules: rules,
    confirmedWbsQuantity: confirmed,
    suggestedPercent: pct(confirmed, quantity),
    note: "Quy đổi nghiệm thu: A4 + A3 x2",
  });
  if (contract?.items?.length) {
    const existing = contract.items;
    const a4 = existing.find((i) => isScan(`${i.itemName || ""} ${i.linkedTaskName || ""}`, "a4"));
    const a3 = existing.find((i) => isScan(`${i.itemName || ""} ${i.linkedTaskName || ""}`, "a3"));
    if (!a4 && !a3) return existing;
    const used = new Set([a4?.id, a3?.id].filter(Boolean));
    const rules = [
      a4 ? { taskId: a4.linkedTaskId || "", taskName: a4.linkedTaskName || "Scan A4", multiplier: 1 } : null,
      a3 ? { taskId: a3.linkedTaskId || "", taskName: a3.linkedTaskName || "Scan A3", multiplier: 2 } : null,
    ].filter((r): r is WbsRule => Boolean(r?.taskId));
    return [
      scanItem(
        a4?.itemCode || "HD-01",
        Number(a4?.contractQuantity || 0) + Number(a3?.contractQuantity || 0) * 2,
        Number(a4?.confirmedWbsQuantity || 0) + Number(a3?.confirmedWbsQuantity || 0) * 2,
        rules,
        a4?.id || a3?.id || "",
      ),
      ...existing.filter((i) => !used.has(i.id)),
    ];
  }
  const official = tasks.filter((t) => String(t.taskKind || "normal") !== "external");
  const a4 = official.find((t) => isScan(`${t.workType || ""} ${t.workContent || ""}`, "a4"));
  const a3 = official.find((t) => isScan(`${t.workType || ""} ${t.workContent || ""}`, "a3"));
  const used = new Set([a4?.id, a3?.id].filter(Boolean));
  const items: ContractItem[] = [];
  if (a4 || a3)
    items.push(
      scanItem(
        "HD-01",
        Number(a4?.workVolume || 0) + Number(a3?.workVolume || 0) * 2,
        Number(a4?.confirmedProducedQuantity || 0) + Number(a3?.confirmedProducedQuantity || 0) * 2,
        [a4 ? { taskId: a4.id, taskName: a4.workType || "Scan A4", multiplier: 1 } : null, a3 ? { taskId: a3.id, taskName: a3.workType || "Scan A3", multiplier: 2 } : null].filter(
          (r): r is WbsRule => Boolean(r),
        ),
      ),
    );
  official
    .filter((t) => !used.has(t.id))
    .forEach((t) =>
      items.push({
        itemCode: `HD-${String(items.length + 1).padStart(2, "0")}`,
        itemName: t.workType,
        unit: t.volumeUnit || "",
        contractQuantity: Number(t.workVolume || 0),
        linkedTaskId: t.id,
        linkedTaskName: t.workType,
        linkedWbsRules: [],
        confirmedWbsQuantity: Number(t.confirmedProducedQuantity || 0),
        suggestedPercent: Number((t as WbsTask & { progress?: number }).progress || 0),
      }),
    );
  return items;
}

// Tuần rà soát: thứ Hai → Chủ nhật của ngày đang xét.
export function weekRange(date = new Date()) {
  const day = date.getDay() || 7;
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - day + 1);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { start: iso(monday), end: iso(sunday) };
}

export function itemsPayload(items: ContractItem[]) {
  return items.map((i, index) => ({
    id: i.id || "",
    itemCode: i.itemCode || `HD-${index + 1}`,
    itemName: i.itemName || "Hạng mục HĐ",
    unit: i.unit || "",
    contractQuantity: Number(i.contractQuantity || 0),
    linkedTaskId: i.linkedWbsRules?.length ? "" : i.linkedTaskId || "",
    linkedWbsRules: i.linkedWbsRules || [],
    sortOrder: index + 1,
    note: i.note || "",
  }));
}

// Dòng rà soát tuần: PM nhập khối lượng hoàn thành (mặc định theo sản lượng confirmed).
export function reviewRows(items: ContractItem[]) {
  return items.map((i) => {
    const planned = Number(i.contractQuantity || 0);
    const pm = Number(i.pmCompletedQuantity || i.confirmedWbsQuantity || 0);
    return { itemId: i.id || "", linkedTaskId: i.linkedTaskId || "", code: i.itemCode, name: i.itemName, planned, confirmed: Number(i.confirmedWbsQuantity || 0), pm, percent: pct(pm, planned), note: i.note || "" };
  });
}
