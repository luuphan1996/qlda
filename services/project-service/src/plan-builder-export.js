"use strict";

/**
 * Xuất kết quả trình lập kế hoạch ra Excel theo bố cục mẫu BM-TKDA-01-05
 * (sheet "Đồng Loạt"): đầu trang + khối lượng, Phần I bảng tính tiến độ, Phần
 * II bảng tính chi phí (thành tiền là công thức SL × đơn giá × ngày để Phó
 * phòng sửa số là tự cập nhật), khung ký. Thêm sheet Gantt theo ngày và sheet
 * nhân sự / thiết bị theo ngày sản xuất.
 *
 * Đầu vào là kết quả `buildDigitizationPlan` — không tự tính lại gì.
 */
const ExcelJS = require("exceljs");

const THIN = { style: "thin", color: { argb: "FF9CA3AF" } };
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const FILL = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const HEAD_FILL = FILL("FFDBEAFE");
const GROUP_FILL = FILL("FFF3F4F6");
const MONEY = "#,##0";
const DEVICE_LABELS = { scannerA4: "Máy scan A4", scannerA3: "Máy scan A3", scannerA0: "Máy scan A0", pc: "Máy tính", aiMachine: "Máy nhập liệu AI" };

const isoToDate = (iso) => (iso ? new Date(`${iso}T00:00:00Z`) : null);
const vnDate = (iso) => (iso ? iso.split("-").reverse().join("/") : "");

function boxed(ws, fromRow, toRow, fromCol, toCol) {
  for (let r = fromRow; r <= toRow; r += 1) {
    for (let c = fromCol; c <= toCol; c += 1) ws.getCell(r, c).border = BORDER;
  }
}

function headerRow(ws, rowNo, labels) {
  const row = ws.getRow(rowNo);
  labels.forEach((label, i) => {
    const cell = row.getCell(i + 1);
    cell.value = label;
    cell.font = { bold: true };
    cell.fill = HEAD_FILL;
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  row.height = 32;
}

function sectionRow(ws, rowNo, no, title, lastCol) {
  ws.getCell(rowNo, 1).value = no;
  ws.getCell(rowNo, 2).value = title;
  ws.mergeCells(rowNo, 2, rowNo, lastCol);
  for (let c = 1; c <= lastCol; c += 1) {
    ws.getCell(rowNo, c).font = { bold: true };
    ws.getCell(rowNo, c).fill = GROUP_FILL;
  }
}

function buildPlanSheet(wb, result, meta) {
  const ws = wb.addWorksheet("Kế hoạch", { views: [{ state: "frozen", ySplit: 0 }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [
    { width: 7 }, { width: 42 }, { width: 14 }, { width: 14 }, { width: 13 }, { width: 10 }, { width: 14 }, { width: 34 },
    { width: 13 }, { width: 13 }, { width: 11 }, { width: 10 }, { width: 11 },
  ];
  const s = result.summary;
  ws.mergeCells("A1:G1");
  ws.getCell("A1").value = `DỰ TOÁN CHI PHÍ TRIỂN KHAI\nDự án: ${meta.projectCode || meta.projectName || "(chưa gắn dự án)"}`;
  ws.getCell("A1").font = { bold: true, size: 14 };
  ws.getCell("A1").alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  ws.getRow(1).height = 40;
  ws.mergeCells("H1:M1");
  ws.getCell("H1").value = `Mã số: BM-TKDA-01-05\nLần ban hành: 05\nNgày lập: ${vnDate(meta.today)}`;
  ws.getCell("H1").alignment = { wrapText: true, vertical: "middle" };
  ws.mergeCells("A2:H2");
  ws.getCell("A2").value = `Dự toán: ${meta.projectName || "Kế hoạch chào giá"}`;
  ws.getCell("A2").font = { bold: true };
  ws.mergeCells("A3:H3");
  ws.getCell("A3").value = `Hạng mục: ${s.kind === "archive" ? "Chỉnh lý tài liệu" : "Số hóa tài liệu"} · ${vnDate(s.startDate)} → ${vnDate(s.endDate)} · ${s.totalDays} ngày làm việc${s.windowDays ? ` / khung ${s.windowDays}` : ""}`;

  // Khối lượng
  ws.getCell("B4").value = "Khối lượng"; ws.getCell("C4").value = "Số lượng"; ws.getCell("D4").value = "Ghi chú";
  ["B4", "C4", "D4"].forEach((a) => { ws.getCell(a).font = { bold: true }; ws.getCell(a).fill = HEAD_FILL; });
  let r = 5;
  const volumeRows = s.kind === "archive"
    ? [["Tài liệu (mét giá)", s.sites.reduce((n, x) => n + x.meters, 0), ""]]
    : [["Tài liệu (trang A4 quy đổi)", s.totalPages, "1 A0 = 8 A3 = 16 A4"]];
  s.sites.length > 1 && s.sites.forEach((site) => volumeRows.push([`  ${site.name}`, s.kind === "archive" ? site.meters : site.totalA4, site.location === "province" ? "Tỉnh" : "HCM"]));
  volumeRows.forEach(([label, value, note]) => {
    ws.getCell(r, 2).value = label; ws.getCell(r, 3).value = value; ws.getCell(r, 3).numFmt = MONEY; ws.getCell(r, 4).value = note;
    boxed(ws, r, r, 2, 4); r += 1;
  });
  boxed(ws, 4, 4, 2, 4);
  r += 1;

  // Phần I — tiến độ
  sectionRow(ws, r, "I", "Bảng tính tiến độ triển khai", 13); r += 1;
  headerRow(ws, r, ["STT", "Nội dung công việc", "ĐVT", "Số lượng", "Tốc độ", "Số trạm", "Số ngày", "Ghi chú", "Ngày bắt đầu", "Ngày kết thúc", "Số ngày thực hiện", "Manday", "Tỉ trọng\n(theo manday)"]);
  const headRow = r; r += 1;
  const firstStageRow = r;
  const sourceLabel = { norm: "Theo định mức TKDA", actual: "Theo năng suất thực tế", manual: "PM điều chỉnh", crew: "Người cố định" };
  let stt = 0;
  if (result.pilot) {
    stt += 1;
    const crew = result.pilot.stages.reduce((n, p) => n + p.crew, 0);
    const row = ws.getRow(r);
    row.values = [stt, `Pilot (${result.pilot.days} ngày, ~${Math.round(result.pilot.efficiency * 100)}% năng suất)`, "Người", crew, null, crew, result.pilot.days, "1 người mỗi công đoạn; sản lượng pilot trừ vào khối lượng", isoToDate(result.pilot.startDate), isoToDate(result.pilot.endDate), null, { formula: `F${r}*G${r}` }];
    r += 1;
  }
  result.stages.forEach((st) => {
    stt += 1;
    const row = ws.getRow(r);
    const note = [sourceLabel[st.rateSource] || "", st.normRange && st.normRange.min !== st.normRange.max ? `dải ${st.normRange.min.toLocaleString("vi-VN")}–${st.normRange.max.toLocaleString("vi-VN")}` : "", st.mode === "machine" ? "máy chạy 24/7" : "", st.sundays ? `${st.sundays} ngày CN` : ""].filter(Boolean).join("; ");
    row.values = [
      stt, `${st.name}${s.sites.length > 1 ? ` (${st.siteName})` : ""}`, st.unit, st.quantity, st.rate, st.stations,
      st.mode === "crew" ? st.days : { formula: `ROUNDUP(D${r}/E${r}/F${r},0)`, result: st.days },
      note, isoToDate(st.startDate), isoToDate(st.endDate), { formula: `J${r}-I${r}+1` },
      st.mode === "machine" ? 0 : { formula: `F${r}*G${r}`, result: st.manday },
    ];
    r += 1;
  });
  const lastStageRow = r - 1;
  for (let i = firstStageRow; i <= lastStageRow; i += 1) {
    ws.getCell(i, 13).value = { formula: `IF(SUM($L$${firstStageRow}:$L$${lastStageRow})=0,0,L${i}/SUM($L$${firstStageRow}:$L$${lastStageRow}))` };
    ws.getCell(i, 13).numFmt = "0.0%";
  }
  (s.sites || []).forEach((site) => {
    stt += 1;
    ws.getRow(r).values = [stt, `Leader${s.sites.length > 1 ? ` (${site.name})` : ""}`, "Người", 1, null, 1, null, "Xuyên suốt dự án", isoToDate(s.startDate), isoToDate(s.endDate), { formula: `J${r}-I${r}+1` }];
    r += 1;
  });
  [["Dự phòng tiến độ", `${s.bufferDays} ngày làm việc`], ["Nghiệm thu, bàn giao", `${s.acceptanceDays} ngày làm việc`]].forEach(([label, note]) => {
    const item = result.drafts.planItems.find((i) => i.content.startsWith(label));
    if (!item) return;
    stt += 1;
    ws.getRow(r).values = [stt, label, "", null, null, null, null, note, isoToDate(item.startDate), isoToDate(item.endDate), { formula: `J${r}-I${r}+1` }];
    r += 1;
  });
  ws.getRow(r).values = ["", "Tổng manday", "", null, null, null, null, "", null, null, null, { formula: `SUM(L${firstStageRow}:L${lastStageRow})` }];
  ws.getRow(r).font = { bold: true };
  boxed(ws, headRow, r, 1, 13);
  for (let i = headRow + 1; i <= r; i += 1) {
    [4, 5, 12].forEach((c) => { ws.getCell(i, c).numFmt = MONEY; });
    [9, 10].forEach((c) => { ws.getCell(i, c).numFmt = "dd/mm/yyyy"; });
    ws.getCell(i, 8).alignment = { wrapText: true, vertical: "top" };
  }
  r += 2;

  // Phần II — chi phí
  sectionRow(ws, r, "II", "Bảng tính chi phí triển khai", 8); r += 1;
  headerRow(ws, r, ["STT", "Nội dung chi phí", "ĐVT", "Số lượng", "Đơn giá", "Thời gian (ngày)", "Thành tiền", "Ghi chú"]);
  const costHead = r; r += 1;
  const groupCells = [];
  result.cost.groups.forEach((g) => {
    const groupRow = r;
    sectionRow(ws, r, g.code, g.name, 6);
    r += 1;
    const first = r;
    g.lines.forEach((l, i) => {
      ws.getRow(r).values = [`${g.code}.${i + 1}`, l.content, l.unit, l.quantity, l.unitPrice, l.days || 1, { formula: `ROUND(D${r}*E${r}*F${r},0)`, result: l.amount }, l.note || ""];
      r += 1;
    });
    ws.getCell(groupRow, 7).value = { formula: g.lines.length ? `SUM(G${first}:G${r - 1})` : "0", result: g.amount };
    ws.getCell(groupRow, 7).font = { bold: true };
    ws.getCell(groupRow, 7).fill = GROUP_FILL;
    groupCells.push(`G${groupRow}`);
  });
  const subtotalRow = r;
  ws.getRow(r).values = ["", "Chi phí triển khai", "", null, null, null, { formula: groupCells.join("+") || "0", result: result.cost.subtotal }];
  ws.getRow(r).font = { bold: true }; r += 1;
  const contingencyPct = result.cost.subtotal ? result.cost.contingency / result.cost.subtotal : 0;
  ws.getRow(r).values = [String(result.cost.groups.length + 1), "Chi phí dự phòng", "", null, null, null, { formula: `ROUND(${(Math.round(contingencyPct * 1000) / 1000)}*G${subtotalRow},0)`, result: result.cost.contingency }, `${Math.round(contingencyPct * 100)}% chi phí triển khai`];
  r += 1;
  ws.getRow(r).values = ["", "Tổng chi phí triển khai", "", null, null, null, { formula: `G${subtotalRow}+G${r - 1}`, result: result.cost.total }, s.totalPages ? { formula: `ROUND(G${r}/${s.totalPages},0)`, result: s.costPerPage } : ""];
  ws.getRow(r).font = { bold: true };
  if (s.totalPages) ws.getCell(r, 8).numFmt = '#,##0" đ/trang"';
  boxed(ws, costHead, r, 1, 8);
  for (let i = costHead + 1; i <= r; i += 1) {
    [4, 5, 6, 7].forEach((c) => { ws.getCell(i, c).numFmt = c === 6 ? "#,##0.##" : MONEY; });
    ws.getCell(i, 2).alignment = { wrapText: true, vertical: "top" };
    ws.getCell(i, 8).alignment = { wrapText: true, vertical: "top" };
  }
  if (s.contractValue) {
    r += 1;
    ws.getRow(r).values = ["", "Giá trị hợp đồng phần thi công", "", null, null, null, s.contractValue, s.margin >= 0 ? "Lãi" : "LỖ"];
    ws.getCell(r, 7).numFmt = MONEY;
  }
  r += 2;

  if (result.warnings.length) {
    ws.getCell(r, 2).value = "Cảnh báo"; ws.getCell(r, 2).font = { bold: true }; r += 1;
    result.warnings.forEach((w) => { ws.getCell(r, 2).value = `${w.level === "red" ? "●ĐỎ" : "●VÀNG"} ${w.message}`; ws.mergeCells(r, 2, r, 8); r += 1; });
    r += 1;
  }
  ws.getCell(r, 2).value = "Giả định"; ws.getCell(r, 2).font = { bold: true }; r += 1;
  result.assumptions.forEach((a) => { ws.getCell(r, 2).value = `• ${a}`; ws.mergeCells(r, 2, r, 8); r += 1; });
  r += 1;
  ws.getCell(r, 8).value = `HCM, ngày ${meta.today.slice(8, 10)} tháng ${meta.today.slice(5, 7)} năm ${meta.today.slice(0, 4)}`;
  r += 1;
  ["BĐH Phê duyệt", "", "Thành viên BĐH\nphụ trách CP", "", "Thành viên BĐH\nphụ trách KD", "", "B.TCKT", "BGĐ TT KT-TK"].forEach((label, i) => {
    const cell = ws.getCell(r, i + 1); cell.value = label; cell.font = { bold: true }; cell.alignment = { horizontal: "center", wrapText: true };
  });
  ws.getRow(r).height = 32;
  ws.getRow(r + 4).values = ["", meta.preparedBy ? `Người lập: ${meta.preparedBy}` : ""];
}

function buildGanttSheet(wb, result) {
  const ws = wb.addWorksheet("Tiến độ (Gantt)", { views: [{ state: "frozen", xSplit: 4, ySplit: 3 }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const items = result.drafts.planItems;
  const start = isoToDate(result.summary.startDate);
  const endIso = result.summary.targetEndDate && result.summary.targetEndDate > result.summary.endDate ? result.summary.targetEndDate : result.summary.endDate;
  const days = Math.round((isoToDate(endIso) - start) / 86400000) + 1;
  ws.getColumn(1).width = 7; ws.getColumn(2).width = 40; ws.getColumn(3).width = 11; ws.getColumn(4).width = 11;
  for (let d = 0; d < days; d += 1) ws.getColumn(5 + d).width = 3.2;
  ws.getCell("A1").value = "TIẾN ĐỘ TRIỂN KHAI"; ws.getCell("A1").font = { bold: true, size: 13 };
  ws.getCell("E1").value = "■ Xanh: công đoạn sản xuất · Vàng: setup/pilot · Tím: nghiệm thu · Xám: dự phòng · Ô đỏ: ngày kết thúc mong muốn · cột xám nhạt: Chủ nhật";
  const monthRow = ws.getRow(2); const dayRow = ws.getRow(3);
  ["TT", "Công việc", "Bắt đầu", "Kết thúc"].forEach((label, i) => { dayRow.getCell(i + 1).value = label; dayRow.getCell(i + 1).font = { bold: true }; dayRow.getCell(i + 1).fill = HEAD_FILL; });
  for (let d = 0; d < days; d += 1) {
    const date = new Date(start.getTime() + d * 86400000);
    const cell = dayRow.getCell(5 + d);
    cell.value = date.getUTCDate();
    cell.alignment = { horizontal: "center" };
    cell.font = { size: 8 };
    cell.fill = date.getUTCDay() === 0 ? FILL("FFE5E7EB") : HEAD_FILL;
    if (d === 0 || date.getUTCDate() === 1) { monthRow.getCell(5 + d).value = `${String(date.getUTCMonth() + 1).padStart(2, "0")}/${date.getUTCFullYear()}`; monthRow.getCell(5 + d).font = { bold: true, size: 9 }; }
  }
  const stageByNo = new Map(result.drafts.planItems.filter((i) => i.stageCode).map((i) => [i.itemNo, i]));
  const target = result.summary.targetEndDate ? Math.round((isoToDate(result.summary.targetEndDate) - start) / 86400000) : null;
  let r = 4;
  items.forEach((item) => {
    const phase = /^[IVX]+$/.test(item.itemNo);
    const row = ws.getRow(r);
    row.getCell(1).value = item.itemNo; row.getCell(2).value = item.content;
    row.getCell(3).value = isoToDate(item.startDate); row.getCell(4).value = isoToDate(item.endDate);
    row.getCell(3).numFmt = "dd/mm"; row.getCell(4).numFmt = "dd/mm";
    if (phase) row.font = { bold: true };
    const color = phase ? "FF9CA3AF"
      : stageByNo.has(item.itemNo) ? "FF60A5FA"
        : item.milestoneStage === "ACCEPTANCE" || /^Nghiệm thu/.test(item.content) ? "FFA78BFA"
          : /^Dự phòng/.test(item.content) ? "FFD1D5DB" : "FFFBBF24";
    const from = Math.round((isoToDate(item.startDate) - start) / 86400000);
    const to = Math.round((isoToDate(item.endDate) - start) / 86400000);
    for (let d = Math.max(0, from); d <= Math.min(days - 1, to); d += 1) ws.getCell(r, 5 + d).fill = FILL(phase ? "FFE5E7EB" : color);
    if (target !== null && target >= 0 && target < days) ws.getCell(r, 5 + target).border = { right: { style: "medium", color: { argb: "FFDC2626" } } };
    r += 1;
  });
  boxed(ws, 3, r - 1, 1, 4);
}

function buildResourceSheet(wb, result) {
  const ws = wb.addWorksheet("Nhân sự & thiết bị");
  ws.columns = [{ width: 34 }, { width: 14 }, { width: 14 }, { width: 40 }];
  const s = result.summary;
  headerRow(ws, 1, ["Hạng mục", "Khuyên dùng", "Bố trí thực", "Ghi chú"]);
  let r = 2;
  ws.getRow(r).values = ["Nhân sự cao điểm (người)", s.peakWorkers, null, "Gồm Leader, Support"]; r += 1;
  Object.entries(s.devices || {}).forEach(([key, count]) => {
    ws.getRow(r).values = [DEVICE_LABELS[key] || key, count, s.devicesAssigned?.[key] ?? null, key === "pc" ? "Gồm máy Leader" : key === "aiMachine" ? "Chạy 24/7" : ""]; r += 1;
  });
  boxed(ws, 1, r - 1, 1, 4);
  r += 1;
  headerRow(ws, r, ["Ngày sản xuất", "Số người (CTV)", "", ""]);
  r += 1;
  result.headcountCurve.forEach((n, i) => { ws.getRow(r).values = [`Ngày ${i + 1}`, n]; r += 1; });
}

async function buildPlanWorkbook(result, meta = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "QLDA TKDA — Trình lập kế hoạch";
  wb.created = new Date();
  const info = { today: new Date().toISOString().slice(0, 10), ...meta };
  buildPlanSheet(wb, result, info);
  buildGanttSheet(wb, result);
  buildResourceSheet(wb, result);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

module.exports = { buildPlanWorkbook };
