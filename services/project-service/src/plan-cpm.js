"use strict";

/**
 * Đường găng (CPM) cho kế hoạch thi công.
 *
 * Bản sao trình duyệt nằm ở services/web-admin/src/plan-cpm.js — sửa thuật toán
 * ở đây thì sửa cả bên đó. Hai service đóng gói bằng hai Dockerfile riêng nên
 * không dùng chung file được; đổi lại giữ hàm gọn và không phụ thuộc gì ngoài.
 *
 * Mô hình: mỗi dòng lá là một công việc, mỗi dòng có tối đa một tiền nhiệm
 * (đúng như dữ liệu đang lưu) với quan hệ FS/SS/FF/SF + lag ngày. Dòng cha
 * (giai đoạn/nhóm) không tham gia tính toán — nếu tính, một giai đoạn trải dài
 * cả dự án sẽ luôn là "găng" và làm mất ý nghĩa của biểu đồ; thay vào đó dòng
 * cha được đánh dấu găng khi có ít nhất một dòng con găng.
 */

const DAY_MS = 86400000;

function toDayIndex(value) {
  const text = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  return Math.round(Date.parse(`${text}T00:00:00Z`) / DAY_MS);
}

function fromDayIndex(index) {
  if (!Number.isFinite(index)) return "";
  return new Date(index * DAY_MS).toISOString().slice(0, 10);
}

function itemKey(item, index) {
  return String(item.clientKey || item.id || `row-${index}`);
}

const ROMAN_VALUES = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };

/**
 * TT về dạng so sánh được: "III" → "3", "2.1.1" giữ nguyên.
 *
 * Quan hệ cha–con suy từ TT chứ không từ parent_id, vì bản nháp đang sửa trên
 * web chưa có parent_id — TT là thứ duy nhất cả hai phía đều có.
 */
function normalizeItemNo(itemNo) {
  const text = String(itemNo || "").trim();
  if (!text) return "";
  if (/^[IVXLCDM]+$/i.test(text)) {
    const chars = text.toUpperCase().split("");
    let total = 0;
    chars.forEach((char, index) => {
      const value = ROMAN_VALUES[char];
      const next = ROMAN_VALUES[chars[index + 1]];
      total += next && next > value ? -value : value;
    });
    return String(total);
  }
  return text.replace(/\s+/g, "");
}

function isAncestorNo(parentNo, childNo) {
  return Boolean(parentNo) && Boolean(childNo) && childNo !== parentNo && childNo.startsWith(`${parentNo}.`);
}

function predecessorKey(item) {
  return String(item.predecessorKey || item.predecessorId || item.predecessor_id || "");
}

function dependencyType(item) {
  const value = String(item.dependencyType || item.dependency_type || "FS").toUpperCase();
  return ["FS", "SS", "FF", "SF"].includes(value) ? value : "FS";
}

function lagDays(item) {
  return Math.trunc(Number(item.lagDays ?? item.lag_days ?? 0)) || 0;
}

/**
 * @returns {{ byKey: Map<string, {earlyStart,earlyFinish,lateStart,lateFinish,totalFloat,critical}>,
 *             criticalKeys: Set<string>, projectFinish: string, hasCycle: boolean }}
 */
function computeCriticalPath(sourceItems = []) {
  const items = (Array.isArray(sourceItems) ? sourceItems : []).map((item, index) => ({
    key: itemKey(item, index),
    no: normalizeItemNo(item.itemNo || item.item_no),
    rawItemNo: String(item.itemNo || item.item_no || "").trim(),
    rawStart: String(item.startDate || item.start_date || ""),
    rawEnd: String(item.endDate || item.end_date || ""),
    start: toDayIndex(item.startDate || item.start_date),
    end: toDayIndex(item.endDate || item.end_date),
    predecessor: predecessorKey(item),
    type: dependencyType(item),
    lag: lagDays(item),
  }));

  const allNos = items.map((item) => item.no).filter(Boolean);
  const isLeaf = (item) => !allNos.some((no) => isAncestorNo(item.no, no));
  // Dòng lá có ngày sai bị loại khỏi CPM trước đây một cách âm thầm; ghi lại để
  // người lập kế hoạch biết vì sao dòng đó không có trên đường găng.
  const invalidRows = items
    .filter((item) => isLeaf(item))
    .map((item) => {
      const reasons = [];
      if (item.start === null) {
        reasons.push(item.rawStart.trim() ? "invalid_start_date" : "missing_start_date");
      }
      if (item.end === null) {
        reasons.push(item.rawEnd.trim() ? "invalid_end_date" : "missing_end_date");
      }
      if (!reasons.length && item.end < item.start) reasons.push("end_before_start");
      if (!reasons.length) return null;
      const labels = {
        missing_start_date: "Thiếu ngày bắt đầu",
        invalid_start_date: "Ngày bắt đầu không đúng định dạng YYYY-MM-DD",
        missing_end_date: "Thiếu ngày kết thúc",
        invalid_end_date: "Ngày kết thúc không đúng định dạng YYYY-MM-DD",
        end_before_start: "Ngày kết thúc trước ngày bắt đầu",
      };
      return {
        key: item.key,
        itemNo: item.rawItemNo,
        reasons,
        message: reasons.map((reason) => labels[reason]).join("; "),
      };
    })
    .filter(Boolean);
  const nodes = items.filter((item) => (
    isLeaf(item) && item.start !== null && item.end !== null && item.end >= item.start
  ));
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const result = new Map();
  if (!nodes.length) {
    return {
      byKey: result,
      criticalKeys: new Set(),
      projectFinish: "",
      hasCycle: false,
      invalidRows,
    };
  }

  // Chỉ giữ quan hệ trỏ tới một dòng lá khác; tiền nhiệm là dòng cha thì bỏ qua.
  nodes.forEach((node) => { if (!byKey.has(node.predecessor)) node.predecessor = ""; });

  const successors = new Map(nodes.map((node) => [node.key, []]));
  nodes.forEach((node) => { if (node.predecessor) successors.get(node.predecessor).push(node); });

  // Sắp topo; còn dư dòng nghĩa là có vòng lặp — trả về nguyên trạng, khỏi tính.
  const indegree = new Map(nodes.map((node) => [node.key, node.predecessor ? 1 : 0]));
  const queue = nodes.filter((node) => !node.predecessor);
  const order = [];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const node = queue[cursor];
    order.push(node);
    successors.get(node.key).forEach((next) => {
      indegree.set(next.key, indegree.get(next.key) - 1);
      if (indegree.get(next.key) === 0) queue.push(next);
    });
  }
  if (order.length !== nodes.length) {
    return { byKey: result, criticalKeys: new Set(), projectFinish: "", hasCycle: true, invalidRows };
  }

  // Xuôi: sớm nhất có thể, nhưng không sớm hơn ngày PM đã ấn định.
  const early = new Map();
  order.forEach((node) => {
    const duration = node.end - node.start + 1;
    let start = node.start;
    if (node.predecessor) {
      const pred = early.get(node.predecessor);
      const bound = node.type === "FS" ? pred.finish + 1 + node.lag
        : node.type === "SS" ? pred.start + node.lag
          : node.type === "FF" ? pred.finish + node.lag - duration + 1
            : pred.start + node.lag - duration + 1; // SF
      start = Math.max(start, bound);
    }
    early.set(node.key, { start, finish: start + duration - 1, duration });
  });

  const projectFinish = Math.max(...order.map((node) => early.get(node.key).finish));

  // Ngược: muộn nhất mà không đẩy lùi ngày kết thúc dự án.
  const late = new Map();
  [...order].reverse().forEach((node) => {
    const { duration } = early.get(node.key);
    let finish = projectFinish;
    successors.get(node.key).forEach((next) => {
      const nextLate = late.get(next.key);
      const bound = next.type === "FS" ? nextLate.start - 1 - next.lag
        : next.type === "SS" ? nextLate.start - next.lag + duration - 1
          : next.type === "FF" ? nextLate.finish - next.lag
            : nextLate.finish - next.lag + duration - 1; // SF
      finish = Math.min(finish, bound);
    });
    late.set(node.key, { start: finish - duration + 1, finish });
  });

  const criticalKeys = new Set();
  order.forEach((node) => {
    const e = early.get(node.key);
    const l = late.get(node.key);
    const totalFloat = l.start - e.start;
    const critical = totalFloat <= 0;
    if (critical) criticalKeys.add(node.key);
    result.set(node.key, {
      earlyStart: fromDayIndex(e.start), earlyFinish: fromDayIndex(e.finish),
      lateStart: fromDayIndex(l.start), lateFinish: fromDayIndex(l.finish),
      totalFloat, critical,
    });
  });

  // Dòng cha ăn theo con: có con găng thì cả nhóm nằm trên đường găng.
  const criticalNos = new Set([...criticalKeys].map((key) => byKey.get(key)?.no).filter(Boolean));
  items.forEach((item) => {
    if (criticalKeys.has(item.key)) return;
    if ([...criticalNos].some((no) => isAncestorNo(item.no, no))) criticalKeys.add(item.key);
  });

  return {
    byKey: result,
    criticalKeys,
    projectFinish: fromDayIndex(projectFinish),
    hasCycle: false,
    invalidRows,
  };
}

module.exports = { computeCriticalPath, normalizeItemNo, isAncestorNo };
