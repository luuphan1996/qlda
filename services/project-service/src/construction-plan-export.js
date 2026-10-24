const fs = require("fs");
const PDFDocument = require("pdfkit");
const { computeCriticalPath } = require("./plan-cpm");

// Times New Roman first; the next two are metric/shape compatible fallbacks that also
// carry Vietnamese diacritics. PDFKit's built-in "Times-Roman" is WinAnsi and drops dấu.
const FONT_CANDIDATES = [
  ["/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman.ttf", "/usr/share/fonts/truetype/msttcorefonts/timesbd.ttf"],
  ["/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf", "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf"],
  ["/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"],
];

const COLORS = {
  titleTop: "#1F3864",
  title: "#1F4E79",
  headerBg: "#1F4E79",
  headerText: "#FFFFFF",
  level0Bg: "#BDD7EE",
  level0Text: "#1F3864",
  level1Bg: "#DEEBF7",
  level1Text: "#1F4E79",
  level2Text: "#222222",
  grid: "#D0D7DE",
  gridStrong: "#7F7F7F",
  weekend: "#F2F2F2",
  today: "#C00000",
  bars: ["#1F4E79", "#2E75B6", "#9DC3E6"],
  critical: "#D63A35",
};

const PLAN_MILESTONE_LABELS = {
  SETUP: "Setup dự án",
  PILOT: "Triển khai pilot",
  ROLLOUT: "Triển khai đồng loạt",
  ACCEPTANCE: "Nghiệm thu dự án",
  MILESTONE: "Milestone",
};

const MARGIN = 22;
// Tỷ lệ bề rộng cột (tổng = 1) trong không gian thiết kế; bề rộng thật suy ra khi co giãn vừa trang.
const PLAN_RATIOS = [0.05, 0.50, 0.095, 0.095, 0.10, 0.16];
const GANTT_RATIOS = [0.032, 0.225, 0.055, 0.055, 0.05, 0.083];
const GANTT_GRID_RATIO = 1 - GANTT_RATIOS.reduce((sum, value) => sum + value, 0);
const DESIGN_WIDTH = 1120;
const HEAD_HEIGHT = 26;
const TABLE_HEADS = ["STT", "Tên công việc", "Ngày bắt đầu", "Ngày kết thúc", "Số ngày thực hiện", "Mốc"];

function pad(value) {
  return String(value).padStart(2, "0");
}

function toUtc(value) {
  const text = String(value || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00Z`) : null;
}

function addDays(date, amount) {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + amount);
  return next;
}

function diffDays(from, to) {
  return Math.round((to - from) / 86400000);
}

function startOfWeek(date) {
  return addDays(date, -((date.getUTCDay() + 6) % 7));
}

function formatDate(value) {
  const text = String(value || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text.split("-").reverse().join("/") : "";
}

function durationDays(startDate, endDate) {
  const start = toUtc(startDate);
  const end = toUtc(endDate);
  if (!start || !end) return 0;
  return Math.max(diffDays(start, end) + 1, 1);
}

function todayInVietnam() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function registerFonts(doc) {
  const pair = FONT_CANDIDATES.find(([regular, bold]) => fs.existsSync(regular) && fs.existsSync(bold));
  if (!pair) {
    doc.registerFont("serif", "Times-Roman");
    doc.registerFont("serif-bold", "Times-Bold");
    return;
  }
  doc.registerFont("serif", pair[0]);
  doc.registerFont("serif-bold", pair[1]);
}

function rowStyle(level) {
  if (level <= 0) return { bg: COLORS.level0Bg, color: COLORS.level0Text, font: "serif-bold", size: 12, upper: true };
  if (level === 1) return { bg: COLORS.level1Bg, color: COLORS.level1Text, font: "serif-bold", size: 11, upper: false };
  return { bg: null, color: COLORS.level2Text, font: "serif", size: 10.5, upper: false };
}

function contentText(item) {
  const style = rowStyle(Number(item.level || 0));
  const text = String(item.content || "");
  return style.upper ? text.toUpperCase() : text;
}

function measureRow(doc, item, nameWidth) {
  const style = rowStyle(Number(item.level || 0));
  const indent = Math.min(Number(item.level || 0), 2) * 12;
  doc.font(style.font).fontSize(style.size);
  const height = doc.heightOfString(contentText(item) || " ", { width: Math.max(40, nameWidth - 10 - indent) });
  return Math.max(22, height + 10);
}

// Mọi bảng phải nằm gọn trong đúng một trang: nới không gian thiết kế cho tới khi hệ số
// co giãn bị chặn bởi bề rộng (thay vì chiều cao), rồi thu nhỏ đồng đều cả hai chiều.
function solveLayout(doc, items, nameRatio, availWidth, availHeight, headHeight) {
  let designWidth = DESIGN_WIDTH;
  for (let pass = 0; pass < 4; pass += 1) {
    const heights = items.map((item) => measureRow(doc, item, nameRatio * designWidth));
    const naturalHeight = headHeight + heights.reduce((sum, value) => sum + value, 0);
    const byWidth = availWidth / designWidth;
    const byHeight = availHeight / naturalHeight;
    if (byWidth <= byHeight) return { designWidth, heights, scale: byWidth, naturalHeight };
    designWidth = availWidth / byHeight;
  }
  const heights = items.map((item) => measureRow(doc, item, nameRatio * designWidth));
  const naturalHeight = headHeight + heights.reduce((sum, value) => sum + value, 0);
  return { designWidth, heights, scale: Math.min(availWidth / designWidth, availHeight / naturalHeight), naturalHeight };
}

// Khối đã được solveLayout tính cho vừa đúng một trang, nhưng toạ độ trong không gian thiết kế
// lớn hơn khổ giấy nên PDFKit sẽ tự chèn trang mới theo dòng chữ. Vô hiệu hoá trong lúc vẽ khối.
function withoutAutoPaging(doc, draw) {
  const addPage = doc.addPage;
  doc.addPage = () => doc;
  try { draw(); } finally { doc.addPage = addPage; }
}

function drawTitle(doc, project, subtitle) {
  const width = doc.page.width - MARGIN * 2;
  doc.font("serif-bold").fontSize(14).fillColor(COLORS.titleTop)
    .text(String(project.name || "").toUpperCase(), MARGIN, MARGIN, { width, align: "center" });
  doc.font("serif-bold").fontSize(17).fillColor(COLORS.title)
    .text("KẾ HOẠCH TIẾN ĐỘ THI CÔNG", { width, align: "center" });
  doc.font("serif").fontSize(10.5).fillColor(COLORS.title)
    .text(subtitle, { width, align: "center" });
  return doc.y + 8;
}

function drawTableHead(doc, x, y, widths, labels, height = HEAD_HEIGHT) {
  let left = x;
  doc.rect(x, y, widths.reduce((sum, value) => sum + value, 0), height).fill(COLORS.headerBg);
  doc.font("serif-bold").fontSize(11).fillColor(COLORS.headerText);
  labels.forEach((label, index) => {
    doc.text(label, left + 3, y + height / 2 - 12, { width: widths[index] - 6, align: "center" });
    left += widths[index];
  });
  left = x;
  doc.lineWidth(0.6).strokeColor(COLORS.gridStrong);
  widths.forEach((width) => { doc.moveTo(left, y).lineTo(left, y + height).stroke(); left += width; });
  doc.moveTo(left, y).lineTo(left, y + height).stroke();
  doc.rect(x, y, left - x, height).stroke();
  return y + height;
}

function drawItemRow(doc, item, x, y, widths, height) {
  const level = Number(item.level || 0);
  const style = rowStyle(level);
  const total = widths.reduce((sum, value) => sum + value, 0);
  if (style.bg) doc.rect(x, y, total, height).fill(style.bg);
  const values = [
    String(item.itemNo || ""),
    contentText(item),
    formatDate(item.startDate),
    formatDate(item.endDate),
    durationDays(item.startDate, item.endDate) || "",
    PLAN_MILESTONE_LABELS[item.milestoneStage] || "",
  ];
  const aligns = ["center", "left", "center", "center", "center", "center"];
  let left = x;
  doc.font(style.font).fontSize(style.size).fillColor(style.color);
  values.forEach((value, index) => {
    const indent = index === 1 ? Math.min(level, 2) * 12 : 0;
    doc.text(String(value), left + 4 + indent, y + 5, { width: widths[index] - 8 - indent, align: aligns[index] });
    left += widths[index];
  });
  left = x;
  doc.lineWidth(0.5).strokeColor(COLORS.grid);
  widths.forEach((width) => { doc.moveTo(left, y).lineTo(left, y + height).stroke(); left += width; });
  doc.moveTo(left, y).lineTo(left, y + height).stroke();
  doc.moveTo(x, y + height).lineTo(x + total, y + height).stroke();
  return y + height;
}

function resolveScale(scale, spanDays) {
  if (["day", "week", "month"].includes(scale)) return scale;
  if (spanDays <= 60) return "day";
  if (spanDays <= 180) return "week";
  return "month";
}

function buildColumns(rangeStart, rangeEnd, scale) {
  const columns = [];
  if (scale === "month") {
    let cursor = new Date(Date.UTC(rangeStart.getUTCFullYear(), rangeStart.getUTCMonth(), 1));
    while (cursor <= rangeEnd) {
      const next = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
      columns.push({
        start: cursor,
        end: addDays(next, -1),
        label: `Tháng ${pad(cursor.getUTCMonth() + 1)}`,
        group: `Năm ${cursor.getUTCFullYear()}`,
        groupShort: String(cursor.getUTCFullYear()),
        groupTiny: String(cursor.getUTCFullYear()).slice(2),
      });
      cursor = next;
    }
    return columns;
  }
  if (scale === "week") {
    let cursor = startOfWeek(rangeStart);
    while (cursor <= rangeEnd) {
      columns.push({
        start: cursor,
        end: addDays(cursor, 6),
        label: `${pad(cursor.getUTCDate())}/${pad(cursor.getUTCMonth() + 1)}`,
        group: `Tháng ${pad(cursor.getUTCMonth() + 1)}/${cursor.getUTCFullYear()}`,
        groupShort: `${pad(cursor.getUTCMonth() + 1)}/${cursor.getUTCFullYear()}`,
        groupTiny: `T${pad(cursor.getUTCMonth() + 1)}`,
      });
      cursor = addDays(cursor, 7);
    }
    return columns;
  }
  let cursor = new Date(rangeStart.getTime());
  while (cursor <= rangeEnd) {
    columns.push({
      start: cursor,
      end: cursor,
      label: String(cursor.getUTCDate()),
      group: `Tháng ${pad(cursor.getUTCMonth() + 1)}/${cursor.getUTCFullYear()}`,
      groupShort: `${pad(cursor.getUTCMonth() + 1)}/${cursor.getUTCFullYear()}`,
      groupTiny: `T${pad(cursor.getUTCMonth() + 1)}`,
      weekend: [0, 6].includes(cursor.getUTCDay()),
    });
    cursor = addDays(cursor, 1);
  }
  return columns;
}

function groupRuns(columns) {
  const runs = [];
  columns.forEach((column, index) => {
    const last = runs[runs.length - 1];
    if (last && last.label === column.group) last.span += 1;
    else runs.push({ label: column.group, short: column.groupShort || column.group, tiny: column.groupTiny || column.groupShort || column.group, from: index, span: 1 });
  });
  return runs;
}

function xForDate(date, columns, gridX, unitWidth) {
  if (!date || date < columns[0].start) return gridX;
  const last = columns[columns.length - 1];
  if (date > last.end) return gridX + columns.length * unitWidth;
  for (let index = 0; index < columns.length; index += 1) {
    const column = columns[index];
    if (date >= column.start && date <= column.end) {
      const span = diffDays(column.start, column.end) + 1;
      return gridX + index * unitWidth + (diffDays(column.start, date) / span) * unitWidth;
    }
  }
  return gridX;
}

function drawGridHead(doc, columns, gridX, y, unitWidth, bodyHeight) {
  const width = columns.length * unitWidth;
  const subY = y + HEAD_HEIGHT;
  doc.rect(gridX, y, width, HEAD_HEIGHT).fill(COLORS.headerBg);
  doc.font("serif-bold").fontSize(10).fillColor(COLORS.headerText);
  groupRuns(columns).forEach((run) => {
    const runWidth = run.span * unitWidth;
    const label = runWidth >= 66 ? run.label : runWidth >= 42 ? run.short : run.tiny;
    if (runWidth >= 20) doc.text(label, gridX + run.from * unitWidth + 2, y + 8, { width: runWidth - 4, align: "center", ellipsis: true, lineBreak: false });
  });
  doc.rect(gridX, subY, width, HEAD_HEIGHT).fill(COLORS.level1Bg);
  if (unitWidth >= 8) {
    doc.font("serif-bold").fontSize(unitWidth < 14 ? 6.5 : unitWidth < 22 ? 7.5 : 9).fillColor(COLORS.level1Text);
    columns.forEach((column, index) => {
      doc.text(column.label, gridX + index * unitWidth + 0.5, subY + 9, { width: unitWidth - 1, align: "center", ellipsis: true, lineBreak: false });
    });
  }
  const bottom = subY + HEAD_HEIGHT + bodyHeight;
  // Group boundaries run the full height; unit rules start below the group band so they
  // never strike through the month/year label.
  columns.forEach((column, index) => {
    const x = gridX + index * unitWidth;
    const startsGroup = index === 0 || columns[index - 1].group !== column.group;
    if (!startsGroup && unitWidth < 4) return;
    doc.lineWidth(startsGroup ? 1 : 0.4).strokeColor(startsGroup ? COLORS.gridStrong : COLORS.grid);
    doc.moveTo(x, startsGroup ? y : subY).lineTo(x, bottom).stroke();
  });
  doc.lineWidth(1).strokeColor(COLORS.gridStrong);
  doc.moveTo(gridX + width, y).lineTo(gridX + width, bottom).stroke();
  doc.moveTo(gridX, subY).lineTo(gridX + width, subY).stroke();
  doc.moveTo(gridX, subY + HEAD_HEIGHT).lineTo(gridX + width, subY + HEAD_HEIGHT).stroke();
  return subY + HEAD_HEIGHT;
}

function drawPlanPage(doc, project, plan, items) {
  const top = drawTitle(doc, project, `Bảng kế hoạch tiến độ · Phiên bản V${plan.version}`);
  const availWidth = doc.page.width - MARGIN * 2;
  const availHeight = doc.page.height - MARGIN - top;
  const layout = solveLayout(doc, items, PLAN_RATIOS[1], availWidth, availHeight, HEAD_HEIGHT);
  const widths = PLAN_RATIOS.map((ratio) => ratio * layout.designWidth);

  withoutAutoPaging(doc, () => {
    doc.save();
    doc.translate(MARGIN + (availWidth - layout.designWidth * layout.scale) / 2, top).scale(layout.scale);
    let y = drawTableHead(doc, 0, 0, widths, TABLE_HEADS);
    items.forEach((item, index) => { y = drawItemRow(doc, item, 0, y, widths, layout.heights[index]); });
    doc.restore();
  });
}

function drawGanttPage(doc, project, plan, items, scaleOption) {
  const dated = items.filter((item) => toUtc(item.startDate) && toUtc(item.endDate));
  if (!dated.length) return;
  const rangeStart = new Date(Math.min(...dated.map((item) => toUtc(item.startDate))));
  const rangeEnd = new Date(Math.max(...dated.map((item) => toUtc(item.endDate))));
  const scale = resolveScale(scaleOption, diffDays(rangeStart, rangeEnd) + 1);
  const columns = buildColumns(rangeStart, rangeEnd, scale);
  const scaleLabel = { day: "theo ngày", week: "theo tuần", month: "theo tháng" }[scale];

  doc.addPage();
  const top = drawTitle(doc, project, `Biểu đồ Gantt ${scaleLabel} · Phiên bản V${plan.version} · Thanh màu đỏ là đường găng (dư địa 0 ngày)`);
  const availWidth = doc.page.width - MARGIN * 2;
  const availHeight = doc.page.height - MARGIN - top;
  const headHeight = HEAD_HEIGHT * 2;
  const layout = solveLayout(doc, dated, GANTT_RATIOS[1], availWidth, availHeight, headHeight);
  const widths = GANTT_RATIOS.map((ratio) => ratio * layout.designWidth);
  const gridX = widths.reduce((sum, value) => sum + value, 0);
  const unitWidth = (GANTT_GRID_RATIO * layout.designWidth) / columns.length;
  const bodyHeight = layout.heights.reduce((sum, value) => sum + value, 0);
  const today = toUtc(todayInVietnam());

  withoutAutoPaging(doc, () => {
  doc.save();
  doc.translate(MARGIN + (availWidth - layout.designWidth * layout.scale) / 2, top).scale(layout.scale);
  drawTableHead(doc, 0, 0, widths, TABLE_HEADS, headHeight);
  drawGridHead(doc, columns, gridX, 0, unitWidth, bodyHeight);

  const rowsTop = headHeight;
  if (scale === "day") {
    columns.forEach((column, index) => {
      if (!column.weekend) return;
      doc.save().fillOpacity(0.45).rect(gridX + index * unitWidth, rowsTop, unitWidth, bodyHeight).fill(COLORS.weekend).restore();
    });
  }

  let y = rowsTop;
  const placed = dated.map((item, index) => {
    const row = { item, y, height: layout.heights[index] };
    y += layout.heights[index];
    return row;
  });

  doc.lineWidth(0.4).strokeColor(COLORS.grid);
  placed.forEach((row) => {
    doc.moveTo(gridX, row.y + row.height).lineTo(gridX + columns.length * unitWidth, row.y + row.height).stroke();
  });

  placed.forEach((row) => drawItemRow(doc, row.item, 0, row.y, widths, row.height));

  // Đường găng tô đỏ để người đọc bản in thấy ngay chuỗi không còn dư địa trượt.
  const cpm = computeCriticalPath(items);
  placed.forEach((row) => {
    const left = xForDate(toUtc(row.item.startDate), columns, gridX, unitWidth);
    const right = xForDate(addDays(toUtc(row.item.endDate), 1), columns, gridX, unitWidth);
    const barHeight = Math.min(12, Math.max(5, row.height - 8));
    const critical = cpm.criticalKeys.has(String(row.item.id || row.item.clientKey || ""));
    doc.roundedRect(left, row.y + (row.height - barHeight) / 2, Math.max(2, right - left), barHeight, 2)
      .fill(critical ? COLORS.critical : COLORS.bars[Math.min(Number(row.item.level || 0), 2)]);
  });

  if (today && today >= columns[0].start && today <= columns[columns.length - 1].end) {
    const x = xForDate(today, columns, gridX, unitWidth);
    doc.lineWidth(1.2).strokeColor(COLORS.today).moveTo(x, rowsTop).lineTo(x, rowsTop + bodyHeight).stroke();
  }
  doc.restore();
  });
}

function buildConstructionPlanPdf(project, plan, options = {}) {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: MARGIN, bufferPages: true });
  registerFonts(doc);
  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  const items = (plan.items || []).map((item) => ({ ...item, level: Number(item.level || 0) }));
  drawPlanPage(doc, project, plan, items);
  drawGanttPage(doc, project, plan, items, options.scale);
  doc.end();
  return new Promise((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
}

module.exports = { buildConstructionPlanPdf };
