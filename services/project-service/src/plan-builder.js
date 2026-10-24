"use strict";

/**
 * Trình lập kế hoạch dự án số hóa / chỉnh lý — bộ tính thuần, không đọc/ghi DB.
 *
 * Từ một bộ đầu vào (khối lượng, cơ cấu tài liệu, định mức, khung ngày, địa
 * điểm, đơn giá) sinh ra cùng lúc: số trạm từng công đoạn, timeline theo lịch
 * làm việc, số máy khuyên dùng, đường cong nhân sự, dự toán theo nhóm của mẫu
 * BM-TKDA-01-05, và bản nháp dữ liệu cho 3 phân hệ đang có (WBS, Kế hoạch thi
 * công, Dự toán) để cả ba luôn khớp nhau.
 *
 * Quy tắc nghiệp vụ: docs/brd-lap-ke-hoach-du-an-2026-10-23.md.
 *
 * Trình tự: Setup → Pilot (tuỳ dự án) → Sản xuất theo dây chuyền → Dự phòng →
 * Nghiệm thu. Dây chuyền: công đoạn k bắt đầu sau công đoạn k-1 `lagDays` ngày
 * làm việc (SS) và không được xong trước công đoạn k-1 + `lagDays` (FF). Dự
 * phòng thời gian được trừ trước khi tính số trạm, nên ngày kết thúc kế hoạch
 * gồm cả dự phòng vẫn nằm trong khung mong muốn.
 */

const DAY_MS = 86400000;

/** Số trang A4 quy đổi của một trang thực: 1 A0 = 8 A3 = 16 A4. */
const PAGE_CONVERSION = { A4: 1, A3: 2, A0: 16 };

/** Loại tài liệu dùng để chọn định mức scan. */
const DOC_TYPES = [
  { code: "moi", name: "Mới, rời" },
  { code: "cu", name: "Cũ, mục" },
  { code: "dong_quyen", name: "Đóng quyển" },
];

/**
 * Danh mục công đoạn. `mode`:
 * - rate (mặc định): số trạm = khối lượng ÷ tốc độ ÷ số ngày.
 * - crew: số người cố định suốt thời gian sản xuất (Giao nhận: 2 người).
 * - machine: máy chạy 24/7 (Nhập liệu AI), không tính nhân công.
 * `rateFrom`: tốc độ suy ra từ công đoạn khác (Check scan = 1,5 × Scan A4).
 */
const DEFAULT_STAGES = {
  digitization: [
    { code: "GIAO_NHAN", name: "Giao nhận tài liệu", unit: "Trang A4 quy đổi", qty: "total", mode: "crew", crew: 2, device: null },
    { code: "BOC_TACH", name: "Bóc tách, gỡ ghim", unit: "Trang A4 quy đổi", qty: "total", device: null },
    { code: "SCAN_A4", name: "Scan A4", unit: "Trang A4", qty: "A4", byDocType: true, device: "scannerA4" },
    { code: "SCAN_A3", name: "Scan A3", unit: "Trang A3", qty: "A3", byDocType: true, device: "scannerA3" },
    { code: "SCAN_A0", name: "Scan A0", unit: "Trang A0", qty: "A0", byDocType: true, device: "scannerA0" },
    { code: "CHECK", name: "Check scan", unit: "Trang A4 quy đổi", qty: "total", rateFrom: { stage: "SCAN_A4", factor: 1.5 }, device: "pc" },
    { code: "RENAME", name: "Đặt tên file", unit: "File", qty: "files", device: "pc", optional: true },
    { code: "AI_ENTRY", name: "Nhập liệu AI", unit: "Trang A4 quy đổi", qty: "total", mode: "machine", device: "aiMachine", optional: true },
    { code: "DATA_ENTRY", name: "Nhập liệu thủ công", unit: "File", qty: "files", device: "pc", optional: true },
    { code: "DATA_CHECK", name: "Check nhập liệu", unit: "File", qty: "files", device: "pc", optional: true },
  ],
  archive: [
    { code: "SURVEY", name: "Khảo sát, vận chuyển, vệ sinh tài liệu", unit: "Mét giá", qty: "meters", device: null },
    { code: "CLASSIFY", name: "Phân loại, lập hồ sơ", unit: "Mét giá", qty: "meters", device: null },
    { code: "CATALOG", name: "Biên mục hồ sơ", unit: "Hồ sơ", qty: "files", device: "pc" },
    { code: "NUMBERING", name: "Hệ thống hóa, đánh số, đóng hộp", unit: "Mét giá", qty: "meters", device: null },
    { code: "INDEX", name: "Lập mục lục, nhập CSDL", unit: "Hồ sơ", qty: "files", device: "pc" },
  ],
};

/**
 * Bảng định mức mặc định (1 người / 8 giờ; máy AI: trang / 24 giờ). Mỗi ô là
 * dải min–max kèm giá trị mặc định; PM chọn trong dải, ngoài dải phải ghi lý do.
 * Công đoạn scan chia theo loại tài liệu ("*" = mọi loại). Phó bộ phận sửa
 * bảng này ở màn Lập kế hoạch; số ở đây chỉ là số khởi tạo theo phỏng vấn
 * 23/10/2026 (mới = cận trên, đóng quyển = cận dưới, cũ = giữa dải).
 */
const DEFAULT_NORMS = {
  BOC_TACH: { "*": { min: 4000, max: 4000, default: 4000 } },
  SCAN_A4: { moi: { min: 2500, max: 4000, default: 4000 }, cu: { min: 2500, max: 4000, default: 3250 }, dong_quyen: { min: 2500, max: 4000, default: 2500 } },
  SCAN_A3: { moi: { min: 600, max: 1100, default: 1100 }, cu: { min: 600, max: 1100, default: 850 }, dong_quyen: { min: 600, max: 1100, default: 600 } },
  SCAN_A0: { moi: { min: 350, max: 450, default: 450 }, cu: { min: 350, max: 450, default: 400 }, dong_quyen: { min: 350, max: 450, default: 350 } },
  RENAME: { "*": { min: 3000, max: 3000, default: 3000 } },
  AI_ENTRY: { "*": { min: 80000, max: 80000, default: 80000 } },
  DATA_ENTRY: { "*": { min: 300, max: 300, default: 300 } },
  DATA_CHECK: { "*": { min: 350, max: 450, default: 350 } },
  SURVEY: { "*": { min: 4, max: 4, default: 4 } },
  CLASSIFY: { "*": { min: 1.2, max: 1.2, default: 1.2 } },
  CATALOG: { "*": { min: 60, max: 60, default: 60 } },
  NUMBERING: { "*": { min: 3, max: 3, default: 3 } },
  INDEX: { "*": { min: 150, max: 150, default: 150 } },
};

const DEFAULT_PRICES = {
  worker: 204000,
  support: 204000,
  // Thiết bị thuê ngoài — PM nhập giá thuê thực; số dưới là giá mẫu BM-TKDA-01-05.
  scannerA4: 18000,
  scannerA3: 22222,
  scannerA0: 40000,
  pc: 16000,
  aiMachineMonthly: 35000000,
  // Chỉ dùng khi ở tỉnh
  lodgingPerDay: 300000,
  perDiemPerDay: 150000,
  roundTrip: 1900000,
  equipmentTransport: 5000000,
  motorbikeTransport: 500000,
  // Chi phí khác
  waterPerPersonDay: 4000,
};

/** Phụ cấp dự án của Leader (đ / 26 ngày) — PM chọn một trong ba mức. */
const LEADER_ALLOWANCES = [1000000, 2000000, 3000000];
const DEFAULT_LEADER_ALLOWANCE = 3000000;
const SUNDAY_MULTIPLIERS = { worker: 1.5, leader: 2 };

const DEVICE_NAMES = { scannerA4: "máy scan A4", scannerA3: "máy scan A3", scannerA0: "máy scan A0", pc: "máy tính", aiMachine: "máy nhập liệu AI" };

function toDay(value) {
  const text = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  return Math.round(Date.parse(`${text}T00:00:00Z`) / DAY_MS);
}

function fromDay(index) {
  return new Date(index * DAY_MS).toISOString().slice(0, 10);
}

/** Lịch làm việc: mặc định Thứ 2–Thứ 7 (đúng thực tế chấm công), trừ ngày lễ. */
function buildCalendar(startDate, workdays = [1, 2, 3, 4, 5, 6], holidays = []) {
  const start = toDay(startDate);
  if (start === null) throw new Error("Thiếu ngày bắt đầu hợp lệ (YYYY-MM-DD)");
  const off = new Set(holidays.map(toDay).filter((d) => d !== null));
  const weekday = (d) => ((new Date(d * DAY_MS).getUTCDay() + 6) % 7) + 1;
  const isWork = (d) => workdays.includes(weekday(d)) && !off.has(d);
  const days = [];
  // Ngày làm việc thứ n (0-based) tính từ ngày bắt đầu; sinh dần khi cần.
  const nthDay = (n) => {
    let d = days.length ? days[days.length - 1] + 1 : start;
    while (days.length <= n) {
      if (isWork(d)) days.push(d);
      d += 1;
    }
    return days[n];
  };
  const countUntil = (endDate) => {
    const end = toDay(endDate);
    if (end === null) return null;
    let n = 0;
    for (let d = start; d <= end; d += 1) if (isWork(d)) n += 1;
    return n;
  };
  return {
    nth: (n) => fromDay(nthDay(n)),
    countUntil,
    /** Thứ tự ngày làm việc đầu tiên vào/sau `date`. */
    indexOf: (date) => {
      const target = toDay(date);
      if (target === null || target <= start) return 0;
      let n = 0;
      while (nthDay(n) < target) n += 1;
      return n;
    },
    isSunday: (n) => weekday(nthDay(n)) === 7,
    /** Số ngày lịch từ ngày làm việc thứ a đến hết ngày làm việc thứ b-1. */
    calendarSpan: (a, b) => (b > a ? nthDay(b - 1) - nthDay(a) + 1 : 0),
  };
}

/**
 * Tỉ lệ khổ giấy theo trang A4 QUY ĐỔI. Thiếu A4 thì A4 = phần còn lại — trước
 * đây mặc định 1, nên chỉ nhập {A3: 0.2} là tổng thành 120% khối lượng.
 */
function normalizeRatios(ratios = {}) {
  const A3 = Number(ratios.A3 || 0);
  const A0 = Number(ratios.A0 || 0);
  const A4 = ratios.A4 === undefined || ratios.A4 === null || ratios.A4 === "" ? 1 - A3 - A0 : Number(ratios.A4);
  return { A4, A3, A0 };
}

function normalizeDocTypes(docTypes) {
  const list = (Array.isArray(docTypes) ? docTypes : [])
    .map((d) => ({ type: String(d.type || d.code || ""), share: Number(d.share) }))
    .filter((d) => d.type && d.share > 0);
  return list.length ? list : [{ type: "moi", share: 1, assumed: true }];
}

/** Khối lượng của công đoạn theo đơn vị của nó (trang thực, file, mét giá). */
function quantityFor(stage, volume) {
  const total = Number(volume.totalA4 || 0);
  const ratios = normalizeRatios(volume.ratios);
  switch (stage.qty) {
    case "total": return total;
    // 20% của 500.000 trang quy đổi là A3 → 100.000 trang quy đổi = 50.000 trang A3 thực.
    case "A4": return (total * ratios.A4) / PAGE_CONVERSION.A4;
    case "A3": return (total * ratios.A3) / PAGE_CONVERSION.A3;
    case "A0": return (total * ratios.A0) / PAGE_CONVERSION.A0;
    case "files": return Number(volume.files || (total / Number(volume.pagesPerFile || 2.5)));
    case "meters": return Number(volume.meters || 0);
    default: return Number(stage.quantity || 0);
  }
}

function validationError(details) {
  const error = new Error(details.map((d) => d.message).join("; "));
  error.statusCode = 400;
  error.details = details;
  return error;
}

/**
 * Bảng định mức hiệu lực: mặc định, đè bởi bảng phòng (`normTable`, Phó bộ phận
 * quản lý) rồi `norms` kiểu cũ ({ MÃ: số }) — số đơn thì áp cho mọi loại tài liệu.
 */
function resolveNormTable(input) {
  const table = JSON.parse(JSON.stringify(DEFAULT_NORMS));
  Object.entries(input.normTable || {}).forEach(([code, cells]) => {
    table[code] = { ...(table[code] || {}) };
    Object.entries(cells || {}).forEach(([type, cell]) => {
      const min = Number(cell.min); const max = Number(cell.max); const def = Number(cell.default ?? cell.min);
      if (min > 0 && max >= min && def > 0) table[code][type] = { min, max, default: def };
    });
  });
  Object.entries(input.norms || {}).forEach(([code, value]) => {
    const n = Number(value);
    if (!(n > 0)) return;
    const cells = table[code] || { "*": {} };
    table[code] = Object.fromEntries(Object.keys(cells).map((type) => [type, { min: Math.min(n, cells[type].min ?? n), max: Math.max(n, cells[type].max ?? n), default: n }]));
  });
  return table;
}

function cellFor(table, code, type) {
  const cells = table[code] || {};
  return cells[type] || cells["*"] || cells.moi || Object.values(cells)[0] || null;
}

/** Đầu vào bắt buộc (✱ trong BRD). Thiếu thì không sinh kế hoạch — kết quả dùng để trình duyệt, không đoán. */
function validateInput(input, kind, sites) {
  const errors = [];
  const add = (field, message) => errors.push({ field, message });
  const start = toDay(input.startDate);
  if (start === null) add("startDate", "Thiếu ngày bắt đầu hợp lệ (YYYY-MM-DD)");
  if (input.targetEndDate) {
    const end = toDay(input.targetEndDate);
    if (end === null) add("targetEndDate", "Ngày kết thúc mong muốn không hợp lệ (YYYY-MM-DD)");
    else if (start !== null && end <= start) add("targetEndDate", "Ngày kết thúc mong muốn phải sau ngày bắt đầu");
  } else if (!(Number(input.productionDays) > 0)) {
    add("targetEndDate", "Cần ngày kết thúc mong muốn hoặc số ngày sản xuất");
  }
  sites.forEach((site) => {
    const p = site.fieldPrefix;
    const where = sites.length > 1 ? `${site.name}: ` : "";
    const volume = site.volume || {};
    if (kind === "digitization") {
      if (!(Number(volume.totalA4) > 0)) add(`${p}volume.totalA4`, `${where}Thiếu tổng số trang A4 quy đổi`);
      const r = normalizeRatios(volume.ratios);
      if ([r.A4, r.A3, r.A0].some((n) => !Number.isFinite(n) || n < 0)) add(`${p}volume.ratios`, `${where}Tỉ lệ khổ giấy không được âm`);
      else if (Math.abs(r.A4 + r.A3 + r.A0 - 1) > 0.001) add(`${p}volume.ratios`, `${where}Tỉ lệ A4/A3/A0 phải cộng đủ 100% (đang ${Math.round((r.A4 + r.A3 + r.A0) * 1000) / 10}%)`);
      const docTypes = (volume.docTypes || []).filter((d) => Number(d.share) > 0);
      if (docTypes.length) {
        const sum = docTypes.reduce((s, d) => s + Number(d.share), 0);
        if (Math.abs(sum - 1) > 0.001) add(`${p}volume.docTypes`, `${where}Cơ cấu loại tài liệu phải cộng đủ 100% (đang ${Math.round(sum * 1000) / 10}%)`);
        docTypes.filter((d) => !DOC_TYPES.some((t) => t.code === d.type)).forEach((d) => add(`${p}volume.docTypes`, `${where}Loại tài liệu "${d.type}" không có trong danh mục`));
      }
      const batches = volume.batches || [];
      if (batches.length) {
        const sum = batches.reduce((s, b) => s + Number(b.totalA4 || 0), 0);
        if (batches.some((b) => toDay(b.date) === null || !(Number(b.totalA4) > 0))) add(`${p}volume.batches`, `${where}Mỗi đợt giao cần ngày và số trang > 0`);
        else if (Number(volume.totalA4) > 0 && Math.abs(sum - Number(volume.totalA4)) > Number(volume.totalA4) * 0.005) add(`${p}volume.batches`, `${where}Tổng các đợt giao (${sum.toLocaleString("vi-VN")}) phải bằng tổng khối lượng (${Number(volume.totalA4).toLocaleString("vi-VN")})`);
      }
    } else if (!(Number(volume.meters) > 0)) {
      add(`${p}volume.meters`, `${where}Thiếu số mét giá`);
    }
    if (site.startDate && toDay(site.startDate) === null) add(`${p}startDate`, `${where}Ngày bắt đầu địa điểm không hợp lệ`);
    Object.entries(site.stageOverrides || {}).forEach(([code, o]) => {
      if (o.rate !== undefined && !(Number(o.rate) > 0)) add(`${p}stageOverrides.${code}.rate`, `${where}${code}: tốc độ phải > 0`);
      if (o.stations !== undefined && !(Number.isInteger(Number(o.stations)) && Number(o.stations) >= 1)) add(`${p}stageOverrides.${code}.stations`, `${where}${code}: số trạm phải là số nguyên ≥ 1`);
    });
  });
  for (const [field, min] of [["setupDays", 1], ["acceptanceDays", 1], ["lagDays", 0]]) {
    if (input[field] !== undefined && !(Number.isInteger(Number(input[field])) && Number(input[field]) >= min)) add(field, `${field} phải là số nguyên ≥ ${min}`);
  }
  if (input.pilot?.days !== undefined && !(Number.isInteger(Number(input.pilot.days)) && Number(input.pilot.days) >= 1)) add("pilot.days", "Số ngày pilot phải là số nguyên ≥ 1");
  if (input.leaderAllowance !== undefined && !LEADER_ALLOWANCES.includes(Number(input.leaderAllowance))) add("leaderAllowance", "Phụ cấp Leader chọn 1, 2 hoặc 3 triệu / 26 ngày");
  (input.otherCosts || []).forEach((c, i) => {
    if (!String(c.content || "").trim()) add(`otherCosts.${i}.content`, `Chi phí khác dòng ${i + 1}: thiếu nội dung`);
    if (!(Number(c.quantity) >= 0) || !(Number(c.unitPrice) >= 0)) add(`otherCosts.${i}.amount`, `Chi phí khác dòng ${i + 1}: số lượng và đơn giá phải ≥ 0`);
  });
  if (errors.length) throw validationError(errors);
}

/**
 * Chọn tốc độ dùng để lập kế hoạch.
 * - norm: định mức (giá trị PM chọn trong dải của phòng).
 * - actual: trung vị thực tế (chỉ khi đủ mẫu).
 * - conservative (mặc định): min(định mức, thực tế) khi đủ mẫu — tránh kế hoạch lạc quan.
 * "Đủ mẫu" = ≥ minSample người-ngày VÀ ≥ 2 dự án (mỗi dự án ≥ 5 người-ngày); mẫu từ một dự án dễ lệch do
 * cách nhập sản lượng của riêng dự án đó, nên chỉ dùng để cảnh báo.
 * `median` là trung vị sản lượng quy về 8 giờ công (không phải theo ngày chấm công,
 * vì một người thường chia ngày cho nhiều đầu việc).
 */
function pickRate(norm, actual, mode, minSample) {
  // Cao hơn 3 lần định mức là dữ liệu nhập sai (ghi cả khối lượng vào một ngày) — bỏ qua.
  const plausible = actual && Number(actual.median) > 0 && Number(actual.median) <= norm * 3;
  const reference = plausible ? Number(actual.median) : null;
  const enough = plausible && Number(actual.personDays) >= minSample && Number(actual.projects || 0) >= 2;
  if (!enough || mode === "norm") return { rate: norm, source: "norm", reference };
  const real = Number(actual.median);
  if (mode === "actual") return { rate: real, source: "actual", reference };
  return real < norm ? { rate: real, source: "actual", reference } : { rate: norm, source: "norm", reference };
}

/** Gộp đầu vào kiểu cũ (một địa điểm ở cấp gốc) và kiểu mới (`sites`). */
function normalizeSites(input) {
  const multi = Array.isArray(input.sites) && input.sites.length > 0;
  const raw = multi ? input.sites : [{ name: input.siteName, location: input.location, volume: input.volume, devices: input.devices, stageOverrides: input.stageOverrides }];
  return raw.map((site, index) => ({
    ...site,
    index,
    name: String(site.name || (multi && raw.length > 1 ? `Địa điểm ${index + 1}` : "Địa điểm chính")),
    location: site.location || (multi ? undefined : input.location),
    volume: site.volume || {},
    devices: site.devices || {},
    stageOverrides: { ...(multi ? input.stageOverrides || {} : {}), ...(site.stageOverrides || {}) },
    fieldPrefix: multi ? `sites.${index}.` : "",
  }));
}

/**
 * Tốc độ định mức của một công đoạn cho một địa điểm: theo cơ cấu loại tài
 * liệu (bình quân điều hoà — tổng ngày công của từng loại cộng lại) và lựa
 * chọn của PM trong dải. Ngoài dải thì ghi điều chỉnh, bắt buộc lý do.
 */
function normRateFor(stage, site, table, choices, adjustments) {
  if (stage.rateFrom) return null; // tính sau khi có công đoạn gốc
  const types = stage.byDocType ? normalizeDocTypes(site.volume.docTypes) : [{ type: "*", share: 1 }];
  const choice = choices[stage.code];
  let inverse = 0; let min = Infinity; let max = 0;
  const breakdown = [];
  for (const { type, share } of types) {
    const cell = cellFor(table, stage.code, type);
    if (!cell) return null;
    const picked = typeof choice === "object" && choice !== null && !Array.isArray(choice) && !("value" in choice) ? choice[type] : choice;
    const value = Number(typeof picked === "object" && picked !== null ? picked.value : picked);
    const reason = typeof picked === "object" && picked !== null ? String(picked.reason || "") : "";
    let rate = cell.default;
    if (value > 0) {
      rate = value;
      if (value < cell.min || value > cell.max) {
        adjustments.push({ site: site.index, stage: stage.code, docType: type, field: "rateChoice", suggested: cell.default, range: [cell.min, cell.max], value, reason });
      }
    }
    inverse += share / rate;
    min = Math.min(min, cell.min); max = Math.max(max, cell.max);
    breakdown.push({ docType: type, share, rate, min: cell.min, max: cell.max });
  }
  return { rate: 1 / inverse, range: { min, max }, breakdown };
}

/**
 * Mô phỏng công đoạn đầu dây chuyền khi tài liệu giao theo đợt: mỗi ngày làm
 * tối đa `capacity`, nhưng không vượt khối lượng đã giao luỹ kế.
 * Trả về [ngày bắt đầu, ngày kết thúc (exclusive), số ngày phải chờ].
 */
function simulateDelivery(quantity, capacity, deliveries) {
  let done = 0; let day = 0; let idle = 0; let first = null;
  const limit = 5000;
  while (done < quantity - 1e-6 && day < limit) {
    const delivered = deliveries.filter((b) => b.day <= day).reduce((s, b) => s + b.quantity, 0);
    const step = Math.min(capacity, delivered - done);
    if (step > 1e-9) { if (first === null) first = day; done += step; } else if (first !== null) idle += 1;
    day += 1;
  }
  return { start: first ?? 0, end: day, idle };
}

/** Số trạm + khối ngày của từng công đoạn trong một địa điểm (chỉ số ngày tính từ đầu sản xuất của địa điểm). */
function sizeSite(site, stages, net, lagDays, warnings, adjustments) {
  const chain = stages.filter((s) => s.mode !== "crew");
  let prevFlowStart = 0;
  let prevEnd = 0;
  const rows = chain.map((stage, k) => {
    const manual = stage.override;
    // Dây chuyền SS: công đoạn k được bắt đầu sau `lagDays` kể từ khi công đoạn
    // k-1 BẮT ĐẦU CHẠY (flowStart), không phải từ khối ngày công thực của nó.
    const flowStart = k === 0 ? (site.deliveries.length ? Math.min(...site.deliveries.map((b) => b.day)) : 0) : prevFlowStart + lagDays;
    // Công đoạn k phải xong trước mốc cuối dây chuyền trừ phần đuôi của các công đoạn sau.
    // Công đoạn trước đã trễ (thiếu máy, chờ tài liệu) thì khung của công đoạn này
    // kéo theo — nếu không, nó bị dồn vào vài ngày cuối với rất nhiều trạm.
    const latestEnd = Math.max(net - (chain.length - 1 - k) * lagDays, k === 0 ? 0 : prevEnd + lagDays);
    const window = Math.max(1, latestEnd - flowStart);
    let suggested = Math.max(1, Math.ceil(stage.quantity / stage.rate / window));
    // Giao theo đợt: đợt cuối đến muộn thì công đoạn đầu cần thêm trạm để kịp.
    if (k === 0 && site.deliveries.length) {
      while (suggested < 500 && simulateDelivery(stage.quantity, stage.rate * suggested, site.deliveries).end > latestEnd) suggested += 1;
    }
    let stations = suggested;
    if (manual.stations !== undefined && Number(manual.stations) !== suggested) {
      stations = Number(manual.stations);
      adjustments.push({ site: site.index, stage: stage.code, field: "stations", suggested, value: stations, reason: String(manual.reason || "") });
    }
    if (stage.maxStations && stations > stage.maxStations) {
      warnings.push({ level: "red", code: "STATION_CAP", site: site.index, stage: stage.code, message: `${site.label}${stage.name}: cần ${stations} ${stage.mode === "machine" ? "máy" : "trạm"} nhưng chỉ bố trí ${stage.maxStations} ${stage.maxStationsSource || "máy"}` });
      stations = Number(stage.maxStations);
    }
    const days = Math.ceil(stage.quantity / stage.rate / stations);
    let start = flowStart;
    let minEnd = flowStart + days;
    if (k === 0 && site.deliveries.length) {
      const sim = simulateDelivery(stage.quantity, stage.rate * stations, site.deliveries);
      start = sim.start; minEnd = sim.end;
      if (sim.idle > 0) warnings.push({ level: "yellow", code: "WAITING_DOCS", site: site.index, stage: stage.code, message: `${site.label}${stage.name}: dây chuyền phải chờ tài liệu ${sim.idle} ngày làm việc giữa các đợt giao` });
    }
    // FF: không xong trước công đoạn trước + lag. Công đoạn nhẹ (cần ít ngày hơn
    // khung) được dồn ngày công về cuối để không giữ người chờ việc; trên kế
    // hoạch nó vẫn trải từ flowStart (làm rải rác theo lô).
    const end = Math.max(minEnd, k === 0 ? 0 : prevEnd + lagDays);
    prevFlowStart = flowStart;
    prevEnd = end;
    const workStart = k === 0 && site.deliveries.length ? start : end - days;
    return { ...stage, stations, flowStart, startIndex: workStart, endIndex: end, days, spreadOver: end - flowStart };
  });
  const siteEnd = prevEnd;
  // Giao nhận: người cố định suốt thời gian sản xuất của địa điểm.
  const crews = stages.filter((s) => s.mode === "crew").map((stage) => {
    let stations = stage.crew;
    const manual = stage.override;
    if (manual.stations !== undefined && Number(manual.stations) !== stations) {
      adjustments.push({ site: site.index, stage: stage.code, field: "stations", suggested: stations, value: Number(manual.stations), reason: String(manual.reason || "") });
      stations = Number(manual.stations);
    }
    const days = Math.max(1, siteEnd);
    return { ...stage, rate: stage.quantity / stations / days, normRate: null, rateSource: "crew", stations, flowStart: 0, startIndex: 0, endIndex: days, days, spreadOver: days };
  });
  return { rows: [...crews, ...rows], end: siteEnd };
}

function buildDigitizationPlan(input) {
  const kind = input.kind === "archive" ? "archive" : "digitization";
  const sites = normalizeSites(input);
  validateInput(input, kind, sites);
  const prices = { ...DEFAULT_PRICES, ...(input.prices || {}) };
  const bufferRatio = input.bufferRatio ?? 0.2;
  const contingencyRatio = input.contingencyRatio ?? 0.05;
  const setupDays = Number(input.setupDays ?? 3);
  const acceptanceDays = Number(input.acceptanceDays ?? 5);
  const lagDays = Number(input.lagDays ?? 2);
  const rateMode = input.rateMode || "conservative";
  const minSample = input.minActualSample ?? 20;
  const sundayWork = Boolean(input.sundayWork);
  const workdays = input.workdays || (sundayWork ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5, 6]);
  const multipliers = { ...SUNDAY_MULTIPLIERS, ...(input.sundayMultipliers || {}) };
  const sequential = input.siteMode === "sequential" && sites.length > 1;
  const warnings = [];
  const assumptions = [];
  const adjustments = [];
  sites.forEach((site) => { site.label = sites.length > 1 ? `${site.name} — ` : ""; });

  const calendar = buildCalendar(input.startDate, workdays, input.holidays);
  const windowDays = input.targetEndDate ? calendar.countUntil(input.targetEndDate) : null;

  // ---- Pilot: giai đoạn riêng giữa Setup và Sản xuất; dự án ngắn thì bỏ ----
  const pilotInput = input.pilot || {};
  const pilotMinWindow = Number(pilotInput.minWindowDays ?? 30);
  const frame = windowDays ?? (Number(input.productionDays) + setupDays + acceptanceDays);
  const pilotEnabled = pilotInput.enabled === undefined || pilotInput.enabled === "auto" ? frame >= pilotMinWindow : Boolean(pilotInput.enabled);
  const pilotDays = pilotEnabled ? Number(pilotInput.days ?? workdays.length) : 0;
  const pilotEfficiency = Number(pilotInput.efficiency ?? 0.7);
  const pilotCrew = Number(pilotInput.crewPerStage ?? 1);
  if (!pilotEnabled && pilotInput.enabled === undefined) assumptions.push(`Không có pilot: khung ${frame} ngày làm việc, dưới ngưỡng ${pilotMinWindow} ngày`);
  const productionStart = setupDays + pilotDays;

  // ---- Công đoạn + tốc độ từng địa điểm ----
  const table = resolveNormTable(input);
  const choices = input.rateChoices || {};
  const enabled = new Set(input.enabledStages || []);
  const machineDayFactor = 7 / workdays.length; // máy AI chạy cả ngày nghỉ
  const actualRates = input.actualRates || {};
  sites.forEach((site) => {
    site.deliveries = (site.volume.batches || []).map((b) => ({ day: calendar.indexOf(b.date) - productionStart, quantity: Number(b.totalA4), date: b.date }))
      .map((b) => ({ ...b, day: Math.max(0, b.day) }));
    const docTypes = normalizeDocTypes(site.volume.docTypes);
    if (kind === "digitization" && docTypes[0].assumed) assumptions.push(`${site.label}Chưa chọn loại tài liệu — đang tính như tài liệu mới, rời`);
    const list = DEFAULT_STAGES[kind]
      .filter((s) => (s.optional ? enabled.has(s.code) : true))
      .map((s) => ({ ...s, override: site.stageOverrides[s.code] || {}, quantity: quantityFor(s, site.volume) }))
      .filter((s) => s.quantity > 0);
    const byCode = new Map();
    list.forEach((stage) => {
      if (stage.mode === "crew") return;
      let norm = normRateFor(stage, site, table, choices, adjustments);
      if (stage.rateFrom) {
        // Check scan = 1,5 × tốc độ Scan A4 đã chọn (kể cả khi dự án không có trang A4).
        const base = normRateFor({ ...DEFAULT_STAGES[kind].find((s) => s.code === stage.rateFrom.stage) }, site, table, choices, []);
        if (!base) return;
        norm = { rate: base.rate * stage.rateFrom.factor, range: { min: base.range.min * stage.rateFrom.factor, max: base.range.max * stage.rateFrom.factor }, breakdown: [] };
      }
      if (!norm) return;
      const picked = stage.mode === "machine" ? { rate: norm.rate, source: "norm", reference: null } : pickRate(norm.rate, actualRates[stage.code], rateMode, minSample);
      let { rate, source } = picked;
      const manual = stage.override;
      if (manual.rate !== undefined && Number(manual.rate) !== Math.round(rate)) {
        adjustments.push({ site: site.index, stage: stage.code, field: "rate", suggested: Math.round(rate), value: Number(manual.rate), reason: String(manual.reason || "") });
        rate = Number(manual.rate);
        source = "manual";
      }
      if (source === "actual" && rate < norm.rate * 0.8) {
        warnings.push({ level: "yellow", code: "NORM_OPTIMISTIC", site: site.index, stage: stage.code, message: `${site.label}${stage.name}: thực tế ${Math.round(rate)} < định mức ${Math.round(norm.rate)} — đã lập theo thực tế` });
      } else if (source !== "actual" && picked.reference && picked.reference < rate * 0.8) {
        warnings.push({ level: "yellow", code: "NORM_UNVERIFIED", site: site.index, stage: stage.code, message: `${site.label}${stage.name}: số liệu thực tế (chưa đủ mẫu) chỉ ${Math.round(picked.reference)}/ngày, thấp hơn tốc độ đang lập ${Math.round(rate)} — cần PM xác nhận` });
      }
      // Máy AI: 80.000 trang / 24 giờ, chạy cả ngày nghỉ → quy về ngày làm việc của lịch.
      const planningRate = stage.mode === "machine" ? rate * machineDayFactor : rate;
      byCode.set(stage.code, { ...stage, normRate: norm.rate, normRange: norm.range, normBreakdown: norm.breakdown, chosenRate: rate, rate: planningRate, rateSource: source });
    });
    site.stages = list.filter((s) => s.mode === "crew" || byCode.has(s.code)).map((s) => byCode.get(s.code) || s);
    // Số máy bố trí thực (thiết bị thuê): giới hạn số trạm công đoạn dùng máy đó. Máy tính trừ 1 máy Leader.
    site.stages.forEach((stage) => {
      const caps = [];
      if (stage.override.maxStations) caps.push([Number(stage.override.maxStations), "trạm"]);
      const assigned = stage.device ? Number(site.devices[stage.device]) : NaN;
      if (assigned > 0) caps.push([stage.device === "pc" ? Math.max(1, assigned - 1) : assigned, DEVICE_NAMES[stage.device]]);
      if (caps.length) {
        const [cap, label] = caps.sort((a, b) => a[0] - b[0])[0];
        stage.maxStations = cap; stage.maxStationsSource = label;
      }
    });
  });
  if (!sites.some((site) => site.stages.length)) throw validationError([{ field: "volume", message: "Không có công đoạn nào có khối lượng > 0" }]);

  // ---- Pilot: 1 người mỗi công đoạn (theo tốc độ), đạt ~70% năng suất; sản lượng trừ vào địa điểm đầu ----
  const pilotRows = [];
  if (pilotEnabled) {
    sites[0].stages.filter((s) => s.mode !== "crew" && s.mode !== "machine").forEach((stage) => {
      const output = Math.min(stage.quantity * 0.5, pilotCrew * stage.rate * pilotEfficiency * pilotDays);
      stage.quantity -= output;
      pilotRows.push({ code: stage.code, name: stage.name, device: stage.device, crew: pilotCrew, output: Math.round(output), unit: stage.unit });
    });
  }

  // ---- Khung sản xuất ----
  const gross = Number(input.productionDays) || windowDays - setupDays - pilotDays - acceptanceDays;
  const net = Math.floor(gross / (1 + bufferRatio));
  const longestChain = Math.max(...sites.map((s) => s.stages.filter((x) => x.mode !== "crew").length), 1);
  if (net - (longestChain - 1) * lagDays < 5) {
    warnings.push({ level: "red", code: "WINDOW_TOO_SHORT", message: `Khung thời gian quá ngắn: chỉ còn ${net} ngày sản xuất ròng cho ${longestChain} công đoạn nối tiếp` });
  }

  // Nhiều địa điểm: song song thì mỗi nơi dùng cả khung (trừ phần bắt đầu muộn);
  // nối tiếp thì chia khung theo khối lượng, nơi sau bắt đầu khi nơi trước xong.
  const workload = (site) => Number(kind === "digitization" ? site.volume.totalA4 : site.volume.meters) || 0;
  const totalLoad = sites.reduce((s, site) => s + workload(site), 0) || 1;
  let cursor = 0;
  sites.forEach((site) => {
    const lateStart = site.startDate ? Math.max(0, calendar.indexOf(site.startDate) - productionStart) : 0;
    site.offset = sequential ? Math.max(cursor, lateStart) : lateStart;
    const siteNet = sequential ? Math.max(1, Math.floor(net * workload(site) / totalLoad)) : Math.max(1, net - site.offset);
    site.deliveries = site.deliveries.map((b) => ({ ...b, day: Math.max(0, b.day - site.offset) }));
    const sized = sizeSite(site, site.stages, siteNet, lagDays, warnings, adjustments);
    site.rows = sized.rows;
    site.end = site.offset + sized.end;
    cursor = site.end;
  });

  const stageName = (code) => DEFAULT_STAGES[kind].find((s) => s.code === code)?.name || code;
  adjustments.filter((a) => !a.reason).forEach((a) => {
    const label = a.field === "rate" ? "tốc độ" : a.field === "rateChoice" ? `tốc độ ngoài dải ${a.range.join("–")}` : "số trạm";
    warnings.push({ level: "yellow", code: "ADJUSTMENT_NO_REASON", site: a.site, stage: a.stage, message: `${sites[a.site]?.label || ""}${stageName(a.stage)}: đã sửa ${label} (${a.suggested} → ${a.value}) nhưng chưa ghi lý do` });
  });
  adjustments.filter((a) => a.field === "rateChoice" && a.reason).forEach((a) => {
    warnings.push({ level: "yellow", code: "RATE_OUT_OF_RANGE", site: a.site, stage: a.stage, message: `${sites[a.site]?.label || ""}${stageName(a.stage)}: tốc độ ${a.value} ngoài dải định mức ${a.range.join("–")} — ${a.reason}` });
  });

  const productionEnd = Math.max(...sites.map((s) => s.end), 1);
  const bufferDays = Math.ceil(productionEnd * bufferRatio);
  const totalDays = productionStart + productionEnd + bufferDays + acceptanceDays;
  if (windowDays && totalDays > windowDays) {
    warnings.push({ level: "red", code: "LATE", message: `Kế hoạch cần ${totalDays} ngày làm việc, vượt khung ${windowDays} ngày` });
  }

  const at = (i) => calendar.nth(i);
  const globalStart = (site, r) => productionStart + site.offset + r.flowStart;
  const sundaysIn = (a, b) => { let n = 0; if (sundayWork) for (let d = a; d < b; d += 1) if (calendar.isSunday(d)) n += 1; return n; };
  const allRows = [];
  sites.forEach((site) => site.rows.forEach((r) => {
    const g0 = productionStart + site.offset;
    allRows.push({
      ...r,
      site,
      startDate: at(globalStart(site, r)),
      workStartDate: at(g0 + r.startIndex),
      endDate: at(g0 + r.endIndex - 1),
      globalWork: [g0 + r.startIndex, g0 + r.endIndex],
      sundays: r.mode === "machine" ? 0 : sundaysIn(g0 + r.startIndex, g0 + r.endIndex),
      manday: r.mode === "machine" ? 0 : r.stations * r.days,
    });
  }));

  // ---- Đường cong nhân sự + thiết bị theo ngày sản xuất (cộng mọi địa điểm) ----
  const curve = new Array(productionEnd).fill(0);
  const devices = {};
  allRows.forEach((r) => {
    const from = r.site.offset + r.startIndex; const to = r.site.offset + r.endIndex;
    for (let d = from; d < to; d += 1) {
      if (r.mode !== "machine") curve[d] += r.stations;
      if (r.device) { devices[r.device] = devices[r.device] || new Array(productionEnd).fill(0); devices[r.device][d] += r.stations; }
    }
  });
  // Leader + Support từng địa điểm; nối tiếp thì cùng lúc chỉ có một nơi chạy.
  sites.forEach((site) => {
    const siteCurve = new Array(productionEnd).fill(0);
    site.rows.forEach((r) => { if (r.mode !== "machine") for (let d = site.offset + r.startIndex; d < site.offset + r.endIndex; d += 1) siteCurve[d] += r.stations; });
    site.peakWorkers = Math.max(...siteCurve, 0);
    site.needSupport = input.support ?? site.peakWorkers >= 15;
  });
  const leadersAtPeak = sequential ? 1 : sites.length;
  const supportsAtPeak = sequential ? Math.max(...sites.map((s) => (s.needSupport ? 1 : 0))) : sites.filter((s) => s.needSupport).length;
  const peakProductionWorkers = Math.max(...curve, 0);
  const deviceCounts = Object.fromEntries(Object.entries(devices).map(([k, arr]) => [k, Math.max(...arr)]));
  deviceCounts.pc = (deviceCounts.pc || 0) + leadersAtPeak; // máy Leader

  // Thời gian Leader từng địa điểm (gồm setup, pilot ở nơi đầu; nghiệm thu 2 ngày ở nơi cuối).
  const acceptanceOnSite = Math.min(acceptanceDays, 2);
  sites.forEach((site, k) => {
    const first = !sequential || k === 0;
    const last = !sequential || k === sites.length - 1;
    site.leaderFrom = first ? 0 : productionStart + site.offset;
    site.leaderTo = last ? totalDays - acceptanceDays + acceptanceOnSite : productionStart + site.end;
    site.leaderDays = site.leaderTo - site.leaderFrom;
    site.leaderSundays = sundaysIn(site.leaderFrom, site.leaderTo);
  });

  // ---- Dự toán (nhóm theo BM-TKDA-01-05) ----
  const groups = [];
  const line = (content, unit, quantity, unitPrice, days, note = "") => ({
    content, unit, quantity, unitPrice, days, amount: Math.round(quantity * unitPrice * (days || 1)), note,
  });
  const siteTag = (site) => (sites.length > 1 ? ` (${site.name})` : "");
  const equipment = [];
  const missingPrice = new Set();
  allRows.filter((r) => r.device).forEach((r) => {
    if (r.device === "aiMachine") {
      const monthly = prices.aiMachineMonthly;
      if (!monthly) { missingPrice.add(r.device); return; }
      const calendarDays = calendar.calendarSpan(r.globalWork[0], r.globalWork[1]);
      equipment.push(line(`Thuê máy nhập liệu AI${siteTag(r.site)}`, "Máy", r.stations, Math.round(monthly / 30), calendarDays, `${Math.round(monthly).toLocaleString("vi-VN")} đ/tháng, chạy 24/7 — ${calendarDays} ngày lịch`));
      return;
    }
    const price = prices[r.device];
    if (!price) { missingPrice.add(r.device); return; }
    equipment.push(line(`Thuê ${DEVICE_NAMES[r.device]} — ${r.name}${siteTag(r.site)}`, "Bộ", r.stations, price, r.days));
  });
  pilotRows.filter((p) => p.device && prices[p.device]).forEach((p) => equipment.push(line(`Thuê ${DEVICE_NAMES[p.device]} — pilot ${p.name}`, "Bộ", p.crew, prices[p.device], pilotDays)));
  missingPrice.forEach((device) => warnings.push({ level: "yellow", code: "MISSING_PRICE", message: `Thiếu đơn giá thuê ${DEVICE_NAMES[device] || device}` }));
  sites.forEach((site) => equipment.push(line(`Máy tính Leader${siteTag(site)}`, "Bộ", 1, prices.pc, site.leaderDays)));
  groups.push({ code: "1", name: "Chi phí thuê thiết bị", lines: equipment });

  const labor = [];
  allRows.filter((r) => r.mode !== "machine").forEach((r) => {
    const weekdays = r.days - r.sundays;
    labor.push(line(`${r.name}${siteTag(r.site)}`, "Người", r.stations, prices.worker, weekdays, r.mode === "crew" ? `${r.stations} người cố định suốt thời gian sản xuất` : `${Math.round(r.quantity).toLocaleString("vi-VN")} ${r.unit} ÷ ${Math.round(r.rate)}/ngày`));
    if (r.sundays) labor.push(line(`${r.name}${siteTag(r.site)} — Chủ nhật`, "Người", r.stations, Math.round(prices.worker * multipliers.worker), r.sundays, `× ${String(multipliers.worker).replace(".", ",")} ngày Chủ nhật`));
  });
  if (pilotRows.length) {
    const crew = pilotRows.reduce((s, p) => s + p.crew, 0);
    labor.push(line(`Pilot (${pilotDays} ngày, ~${Math.round(pilotEfficiency * 100)}% năng suất)`, "Người", crew, prices.worker, pilotDays, `${pilotCrew} người mỗi công đoạn`));
  }
  sites.forEach((site) => {
    const allowance = Number(site.leaderAllowance ?? input.leaderAllowance ?? DEFAULT_LEADER_ALLOWANCE);
    const daily = Math.round(allowance / 26);
    labor.push(line(`Leader${siteTag(site)}`, "Người", 1, daily, site.leaderDays - site.leaderSundays, `Phụ cấp dự án ${(allowance / 1e6).toLocaleString("vi-VN")} triệu / 26 ngày`));
    if (site.leaderSundays) labor.push(line(`Leader${siteTag(site)} — Chủ nhật`, "Người", 1, Math.round(daily * multipliers.leader), site.leaderSundays, `× ${String(multipliers.leader).replace(".", ",")} ngày Chủ nhật`));
    if (site.needSupport) labor.push(line(`Support dự án${siteTag(site)}`, "Người", 1, prices.support, site.end - site.offset + (site === sites[sites.length - 1] || !sequential ? bufferDays : 0)));
  });
  groups.push({ code: "2", name: "Nhân sự — giai đoạn thi công", lines: labor });

  const provinceSites = sites.filter((site) => site.location === "province");
  if (provinceSites.length) {
    const trips = input.trips ?? 2;
    const travel = [];
    provinceSites.forEach((site) => {
      travel.push(
        line(`Lưu trú Leader${siteTag(site)}`, "Người", 1, prices.lodgingPerDay, site.leaderDays),
        line(`Công tác phí Leader${siteTag(site)}`, "Người", 1, prices.perDiemPerDay, site.leaderDays),
        line(`Công tác phí PM${siteTag(site)}`, "Người", 1, prices.perDiemPerDay, site.pmSiteDays ?? input.pmSiteDays ?? Math.ceil(site.leaderDays / 3)),
        line(`Di chuyển HCM – tỉnh (PM, Leader)${siteTag(site)}`, "Lượt", 2 * (site.trips ?? trips), prices.roundTrip, 1, site.route || input.route || "Cần ghi rõ tuyến, phương tiện"),
      );
    });
    groups.push({ code: "3", name: "Công tác phí và lưu trú", lines: travel });
    assumptions.push("Ở tỉnh: Leader lưu trú suốt thời gian ở địa điểm, PM đi công trường 1/3 thời gian, 2 lượt khứ hồi");
  }
  sites.filter((site) => !site.location).forEach((site) => assumptions.push(`${site.label}Chưa chọn địa điểm — đang tính như dự án tại HCM (không có công tác phí, lưu trú)`));

  const personDays = curve.reduce((a, b) => a + b, 0) + pilotRows.reduce((s, p) => s + p.crew * pilotDays, 0);
  const other = [line("Nước uống", "Người-ngày", personDays, prices.waterPerPersonDay, 1)];
  provinceSites.forEach((site) => {
    other.push(line(`Vận chuyển thiết bị${siteTag(site)}`, "Chuyến", 2, prices.equipmentTransport, 1, "Đi + về"));
    other.push(line(`Chuyển xe máy${siteTag(site)}`, "Chuyến", 2, prices.motorbikeTransport, 1));
  });
  (input.otherCosts || []).forEach((c) => other.push(line(String(c.content).trim(), String(c.unit || "Gói"), Number(c.quantity), Number(c.unitPrice), Number(c.days || 1), String(c.note || "PM nhập"))));
  groups.push({ code: String(groups.length + 1), name: "Chi phí khác", lines: other });

  groups.forEach((g) => { g.amount = g.lines.reduce((s, l) => s + l.amount, 0); });
  const subtotal = groups.reduce((s, g) => s + g.amount, 0);
  const contingency = Math.round(subtotal * contingencyRatio);
  const total = subtotal + contingency;
  const totalPages = sites.reduce((s, site) => s + Number(site.volume.totalA4 || 0), 0);
  const contractValue = Number(input.contractValue || 0);
  if (contractValue > 0 && total > contractValue) {
    warnings.push({ level: "red", code: "LOSS", message: `Dự toán ${Math.round(total).toLocaleString("vi-VN")} đ vượt giá trị hợp đồng phần thi công ${Math.round(contractValue).toLocaleString("vi-VN")} đ` });
  }

  assumptions.push(
    `Lịch làm việc ${sundayWork ? "cả tuần (làm Chủ nhật: CTV × " + String(multipliers.worker).replace(".", ",") + ", Leader × " + String(multipliers.leader).replace(".", ",") + ")" : input.workdays ? input.workdays.join(",") : "Thứ 2–Thứ 7"}; setup ${setupDays} ngày${pilotDays ? `, pilot ${pilotDays} ngày` : ""}, nghiệm thu ${acceptanceDays} ngày`,
    `Dây chuyền: công đoạn sau bắt đầu sau công đoạn trước ${lagDays} ngày; dự phòng thời gian ${Math.round(bufferRatio * 100)}%, chi phí ${Math.round(contingencyRatio * 100)}%`,
    `Tốc độ: ${rateMode === "conservative" ? "lấy min(định mức, thực tế) khi đủ " + minSample + " người-ngày mẫu" : rateMode}; khổ giấy quy đổi 1 A0 = 8 A3 = 16 A4`,
  );
  if (sites.length > 1) assumptions.push(`${sites.length} địa điểm chạy ${sequential ? "nối tiếp — khung sản xuất chia theo khối lượng" : "song song"}`);
  if (pilotRows.length) assumptions.push(`Pilot ${pilotDays} ngày: ${pilotCrew} người mỗi công đoạn, ~${Math.round(pilotEfficiency * 100)}% năng suất; sản lượng pilot trừ vào khối lượng${sites.length > 1 ? ` của ${sites[0].name}` : ""}`);
  if (!input.normTable && !input.norms) assumptions.push("Định mức: bảng khởi tạo theo phỏng vấn 23/10/2026 (chưa có bảng định mức phòng chính thức)");

  // ---- Bản nháp cho 3 phân hệ hiện có ----
  const totalManday = allRows.reduce((s, r) => s + r.manday, 0) || 1;
  const wbsByCode = new Map();
  allRows.forEach((r) => {
    const t = wbsByCode.get(r.code) || { code: r.code, name: r.name, unit: r.unit, quantity: 0, manday: 0, stations: 0, start: r.startDate, end: r.endDate, rate: r.mode === "machine" ? r.chosenRate : r.rate, mode: r.mode };
    t.quantity += r.quantity; t.manday += r.manday || r.stations * r.days;
    t.stations = sequential ? Math.max(t.stations, r.stations) : t.stations + r.stations;
    if (r.startDate < t.start) t.start = r.startDate;
    if (r.endDate > t.end) t.end = r.endDate;
    wbsByCode.set(r.code, t);
  });
  pilotRows.forEach((p) => { const t = wbsByCode.get(p.code); if (t) { t.quantity += p.output; t.start = at(setupDays); } });
  const weightBase = [...wbsByCode.values()].reduce((s, t) => s + t.manday, 0) || 1;
  const wbsTasks = [...wbsByCode.values()].map((t) => ({
    stageCode: t.code,
    workType: t.name,
    workVolume: Math.round(t.quantity),
    volumeUnit: t.unit,
    targetProductivity: Math.round(t.rate),
    plannedCapacityFte: t.stations,
    weight: Number(((t.manday / weightBase) * 100).toFixed(2)),
    milestoneCode: "ROLLOUT",
    startDate: t.start,
    endDate: t.end,
  }));
  // Làm tròn để tổng trọng số đúng 100 (quy tắc kiểm tra WBS).
  if (wbsTasks.length) {
    const drift = 100 - wbsTasks.reduce((s, t) => s + t.weight, 0);
    wbsTasks[wbsTasks.length - 1].weight = Number((wbsTasks[wbsTasks.length - 1].weight + drift).toFixed(2));
  }

  // Đúng cấu trúc phân hệ Kế hoạch thi công: giai đoạn đánh số La Mã, mỗi giai
  // đoạn gắn mốc vòng đời (SETUP/ROLLOUT/ACCEPTANCE bắt buộc, PILOT tuỳ chọn),
  // dòng công đoạn gắn đầu việc WBS cùng tên, việc không ra sản lượng là "Việc ngoài".
  const roman = ["I", "II", "III", "IV"];
  const phases = [];
  const planItems = [];
  const addPhase = (content, milestoneStage, startDate, endDate) => {
    const no = phases.length + 1;
    phases.push(no);
    planItems.push({ itemNo: roman[no - 1], content, milestoneStage, workKind: "external", startDate, endDate });
    return no;
  };
  const p1 = addPhase("Chuẩn bị", "SETUP", at(0), at(setupDays - 1));
  planItems.push({ itemNo: `${p1}.1`, content: "Setup dự án: khảo sát, chuẩn bị thiết bị, nhân sự", workKind: "external", startDate: at(0), endDate: at(setupDays - 1) });
  let afterPrep = `${p1}.1`;
  if (pilotDays) {
    const p = addPhase("Pilot", "PILOT", at(setupDays), at(productionStart - 1));
    planItems.push({ itemNo: `${p}.1`, content: `Chạy pilot (${pilotDays} ngày, ~${Math.round(pilotEfficiency * 100)}% năng suất)`, workKind: "external", predecessorKey: afterPrep, dependencyType: "FS", lagDays: 0, startDate: at(setupDays), endDate: at(productionStart - 1) });
    afterPrep = `${p}.1`;
  }
  const rolloutEnd = at(productionStart + productionEnd + bufferDays - 1);
  const pr = addPhase("Triển khai", "ROLLOUT", at(productionStart), rolloutEnd);
  let n = 0;
  let lastStageNo = afterPrep;
  let lastStageEnd = "";
  let prevSiteLast = afterPrep;
  sites.forEach((site) => {
    let prevNo = sequential ? prevSiteLast : afterPrep;
    let chainIndex = 0;
    allRows.filter((r) => r.site === site).forEach((r) => {
      n += 1;
      const no = `${pr}.${n}`;
      const isChain = r.mode !== "crew";
      const first = isChain && chainIndex === 0;
      planItems.push({
        itemNo: no,
        content: `${r.name}${siteTag(site)}`,
        workKind: "wbs",
        wbsReference: r.name,
        predecessorKey: !isChain || first ? (sequential && site.index > 0 ? prevSiteLast : afterPrep) : prevNo,
        dependencyType: !isChain || first ? "FS" : "SS",
        lagDays: !isChain || first ? 0 : lagDays,
        startDate: r.startDate,
        endDate: r.endDate,
        site: site.index,
        stageCode: r.code,
      });
      if (isChain) { prevNo = no; chainIndex += 1; }
      if (r.endDate >= lastStageEnd) { lastStageEnd = r.endDate; lastStageNo = no; }
    });
    // Nghiệm thu theo đợt (tuỳ dự án): mốc ước tính khi công đoạn cuối xử lý xong khối lượng đợt đó.
    if (input.batchAcceptance && site.deliveries.length > 1) {
      const lastRow = allRows.filter((r) => r.site === site && r.mode !== "crew").slice(-1)[0];
      let cumulative = 0;
      const totalQty = site.deliveries.reduce((s, b) => s + b.quantity, 0);
      site.deliveries.forEach((b, i) => {
        cumulative += b.quantity;
        const [from, to] = lastRow.globalWork;
        const dayIdx = Math.min(to - 1, from + Math.ceil((to - from) * (cumulative / totalQty)) - 1);
        n += 1;
        planItems.push({ itemNo: `${pr}.${n}`, content: `Nghiệm thu đợt ${i + 1}${siteTag(site)}`, workKind: "external", startDate: at(dayIdx), endDate: at(dayIdx) });
      });
    }
    prevSiteLast = prevNo;
  });
  let acceptancePredecessor = lastStageNo;
  if (bufferDays > 0) {
    n += 1;
    acceptancePredecessor = `${pr}.${n}`;
    planItems.push({ itemNo: acceptancePredecessor, content: `Dự phòng tiến độ (${Math.round(bufferRatio * 100)}%)`, workKind: "external", predecessorKey: lastStageNo, dependencyType: "FS", lagDays: 0, startDate: at(productionStart + productionEnd), endDate: rolloutEnd });
  }
  const pa = addPhase("Nghiệm thu", "ACCEPTANCE", at(totalDays - acceptanceDays), at(totalDays - 1));
  planItems.push({ itemNo: `${pa}.1`, content: "Nghiệm thu, bàn giao dự án", workKind: "external", predecessorKey: acceptancePredecessor, dependencyType: "FS", lagDays: 0, startDate: at(totalDays - acceptanceDays), endDate: at(totalDays - 1) });
  planItems.forEach((item) => { item.clientKey = item.itemNo; });

  // Dự toán theo đúng dạng dòng của phân hệ Dự toán (mục cha "1", dòng con "1.1").
  const estimateRows = [];
  [...groups, { code: String(groups.length + 1), name: "Dự phòng phí", lines: [line(`Dự phòng ${Math.round(contingencyRatio * 100)}% chi phí`, "Gói", 1, contingency, 1)] }]
    .forEach((g) => {
      estimateRows.push({ stt: g.code, level: "section", hierarchyDepth: 0, content: g.name, unit: "", quantity: 0, unitPrice: 0, days: 0, amount: g.lines.reduce((s, l) => s + l.amount, 0), note: "" });
      g.lines.forEach((l, i) => estimateRows.push({ stt: `${g.code}.${i + 1}`, level: "item", hierarchyDepth: 1, content: l.content, unit: l.unit, quantity: l.quantity, unitPrice: l.unitPrice, days: l.days, amount: l.amount, note: l.note || "" }));
    });

  return {
    summary: {
      kind,
      location: provinceSites.length ? "province" : "HCM",
      startDate: at(0),
      endDate: at(totalDays - 1),
      targetEndDate: input.targetEndDate || null,
      windowDays,
      totalDays,
      setupDays,
      pilotDays,
      productionStartDate: at(productionStart),
      productionDays: productionEnd,
      bufferDays,
      acceptanceDays,
      sundayWork,
      peakWorkers: peakProductionWorkers + leadersAtPeak + supportsAtPeak,
      devices: deviceCounts,
      devicesAssigned: sites.length === 1 ? sites[0].devices : null,
      totalManday: allRows.reduce((s, r) => s + r.manday, 0) + pilotRows.reduce((s, p) => s + p.crew * pilotDays, 0),
      subtotal,
      contingency,
      total,
      totalPages,
      costPerPage: totalPages ? Math.round(total / totalPages) : null,
      contractValue: contractValue || null,
      margin: contractValue ? contractValue - total : null,
      sites: sites.map((site) => ({
        index: site.index, name: site.name, location: site.location || "HCM",
        startDate: at(productionStart + site.offset), endDate: at(productionStart + site.end - 1),
        peakWorkers: site.peakWorkers + 1 + (site.needSupport ? 1 : 0), totalA4: Number(site.volume.totalA4 || 0), meters: Number(site.volume.meters || 0),
      })),
    },
    stages: allRows.map((r) => ({
      site: r.site.index, siteName: r.site.name,
      code: r.code, name: r.name, unit: r.unit, mode: r.mode || "rate", device: r.device,
      quantity: Math.round(r.quantity),
      normRate: r.normRate === null || r.normRate === undefined ? null : Math.round(r.normRate),
      normRange: r.normRange ? { min: Math.round(r.normRange.min), max: Math.round(r.normRange.max) } : null,
      normBreakdown: r.normBreakdown || [],
      rate: Math.round(r.mode === "machine" ? r.chosenRate : r.rate), rateSource: r.rateSource,
      stations: r.stations, days: r.days, sundays: r.sundays, manday: r.manday, share: r.manday / totalManday,
      startDate: r.startDate, workStartDate: r.workStartDate, endDate: r.endDate,
      spread: r.mode !== "crew" && r.startIndex > r.flowStart,
    })),
    pilot: pilotDays ? { days: pilotDays, efficiency: pilotEfficiency, startDate: at(setupDays), endDate: at(productionStart - 1), stages: pilotRows } : null,
    headcountCurve: curve,
    cost: { groups, subtotal, contingency, total },
    drafts: { wbsTasks, planItems, estimateRows },
    adjustments,
    warnings,
    assumptions,
  };
}

/**
 * Ánh xạ tên đầu việc đang nhập tự do ("Scan A4", "Check Scan tài liệu", "Đặt Tên File"…)
 * về mã công đoạn chuẩn để gộp năng suất thực tế giữa các dự án.
 */
function stageCodeForWorkType(name) {
  const text = String(name || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
  if (/scan\s*a4/.test(text)) return "SCAN_A4";
  if (/scan\s*a3/.test(text)) return "SCAN_A3";
  if (/scan\s*a0/.test(text)) return "SCAN_A0";
  if (/check/.test(text) && /nhap/.test(text)) return "DATA_CHECK";
  if (/check/.test(text)) return "CHECK";
  if (/dat ten|rename/.test(text)) return "RENAME";
  if (/nhap lieu/.test(text) && /\bai\b/.test(text)) return "AI_ENTRY";
  if (/nhap lieu/.test(text)) return "DATA_ENTRY";
  if (/giao nhan/.test(text)) return "GIAO_NHAN";
  if (/nho ghim|go ghim|boc tach|phan loai/.test(text)) return "BOC_TACH";
  return "";
}

/**
 * Gộp các dòng năng suất (theo tên đầu việc, theo dự án) thành actualRates cho bộ tính.
 * `excludeProjects`: mã dự án có số liệu không tin cậy (Phó bộ phận đánh dấu) — bỏ hẳn.
 */
function aggregateActualRates(rows = [], options = {}) {
  const excluded = new Set((options.excludeProjects || []).map((code) => String(code).trim().toUpperCase()));
  const byStage = {};
  for (const row of rows) {
    if (excluded.has(String(row.project_code || "").trim().toUpperCase())) continue;
    const code = stageCodeForWorkType(row.work_type);
    if (!code) continue;
    // Dưới 10 đơn vị/ngày là nhập sai (ghi số lượt thay cho số trang, như Nhổ ghim FB03_LĐ) — bỏ.
    const valid = (row.rates || []).map(Number).filter((n) => n >= 10);
    if (!valid.length) continue;
    const entry = byStage[code] || (byStage[code] = { samples: [], projects: new Set(), personDays: 0 });
    entry.samples.push(...valid);
    // Dự án góp dưới 5 người-ngày không đủ đại diện — vẫn lấy mẫu nhưng không tính là "một dự án".
    if (valid.length >= 5) entry.projects.add(row.project_code);
    entry.personDays += valid.length;
  }
  return Object.fromEntries(Object.entries(byStage).map(([code, entry]) => {
    const sorted = entry.samples.sort((a, b) => a - b);
    const pick = (q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))] : 0);
    return [code, { median: Math.round(pick(0.5)), p25: Math.round(pick(0.25)), personDays: entry.personDays, projects: entry.projects.size, projectCodes: [...entry.projects] }];
  }));
}

module.exports = {
  buildDigitizationPlan,
  buildCalendar,
  stageCodeForWorkType,
  aggregateActualRates,
  resolveNormTable,
  DEFAULT_STAGES,
  DEFAULT_PRICES,
  DEFAULT_NORMS,
  DOC_TYPES,
  LEADER_ALLOWANCES,
  DEFAULT_LEADER_ALLOWANCE,
  PAGE_CONVERSION,
};
