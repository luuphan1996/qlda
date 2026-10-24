// Đọc báo cáo tiến độ dạng text của Leader trong chat và ghép từng dòng với công việc
// (WBS) của dự án. Không dùng AI: chạy tại chỗ, kết quả lặp lại được và giải thích được.
//
// Mẫu báo cáo thật (TUDNI 30/09/2026) có cấu trúc:
//   1. Nhân sự … 2. Thiết bị …            → không phải sản lượng, bỏ cả mục
//   3. Tiến độ:
//   - Scan tài liệu hôm nay : 50 hộp/50.996 trang/18.000.000 trong đó   → số NGÀY (lấy 50.996 trang)
//   - Phông Ban tổ chức Bình Phước: 26 hộp, 28.451 trang                 → chi tiết của dòng trên, bỏ
//   - Scan tài liệu tổng: 586 hộp/493.530 trang/18.000.000 trang         → LŨY KẾ, không cộng
//   4. Kế hoạch … 5. Khó khăn … 6. Đề xuất                               → bỏ
//
// Nguyên tắc an toàn: chỉ "matched" khi chắc chắn (đúng đơn vị, điểm cao, bỏ xa ứng viên thứ
// hai, hoặc đã được người dùng chọn trước đó cho cùng cụm từ — "alias"); còn lại để người bấm chọn.

function fold(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

// Cụm đồng nghĩa (đã bỏ dấu) → từ chuẩn dùng để so tên công việc.
const PHRASES = [
  [/\bkiem tra\b/g, "check"],
  [/\b(qc|kt)\b/g, "check"],
  [/\bquet\b/g, "scan"],
  [/\b(nho|go|thao) ghim\b/g, "go ghim"],
  [/\bnhap du lieu\b/g, "nhap lieu"],
  // "tài liệu" chỉ là từ chung ("Check Scan tài liệu"), không phân biệt công việc.
  [/\btai lieu\b/g, " "],
];

// "check" (kiểm tra/QC) đổi hẳn bản chất công việc: "Nhập liệu" ≠ "Check nhập liệu".
const MODIFIERS = ["check"];

// Đơn vị sau con số. Khổ giấy đi kèm (Trang A4…) dùng để phân biệt Scan A4/A3.
const UNIT_PATTERN = "(trang|to|file|ho so|hop|anh|quyen|met|bo|cuon|tap)(?:\\s*(a[0-4]))?";
const CANONICAL_UNIT = { to: "trang", cuon: "quyen", tap: "ho so" };

// Mục không chứa sản lượng (tiêu đề "1. Nhân sự…", "2. Thiết bị…", "4. Kế hoạch…").
const SKIP_SECTION = /\b(nhan su|thiet bi|may moc|ke hoach|kho khan|vuong mac|de xuat|kien nghi|ghi chu|an toan)\b/;
const DAILY = /\b(hom nay|trong ngay|ngay hom nay)\b/;
const CUMULATIVE = /\b(tong cong|tong so|tong|luy ke|den nay|cong don)\b/;

const STOPWORDS = new Set([
  "bao", "cao", "bc", "hom", "nay", "qua", "ngay", "da", "duoc", "xong", "hoan", "thanh", "lam", "dat",
  "sl", "san", "luong", "so", "tong", "cong", "va", "voi", "cua", "team", "nhom", "tien", "do", "ket",
  "thuc", "hien", "trong", "tren", "duoi", "khoang", "gan", "con", "lai", "tiep", "tuc", "le", "dang", "the",
  "luy", "ke", "den", "don", "kiem", "dem", "anh", "chi", "viec", "du", "an",
]);
const SIZE_TOKENS = new Set(["a0", "a1", "a2", "a3", "a4"]);

function normalizeText(value) {
  let s = fold(value);
  for (const [pattern, replacement] of PHRASES) s = s.replace(pattern, replacement);
  return s;
}

function tokens(value) {
  return normalizeText(value)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t && !STOPWORDS.has(t) && !/^\d+$/.test(t));
}

// "1.200" / "1,200" = 1200; "1,5" / "1.5" = 1.5; "12k" = 12000.
function parseNumber(raw, kilo = false) {
  let s = String(raw).replace(/\s/g, "");
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, "");
  else s = s.replace(",", ".");
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return kilo ? n * 1000 : n;
}

function unitOf(rawUnit, size) {
  if (!rawUnit) return { unit: "", size: size || "" };
  return { unit: CANONICAL_UNIT[rawUnit] || rawUnit, size: size || "" };
}

function taskUnit(volumeUnit) {
  const s = fold(volumeUnit).trim();
  const m = new RegExp(`^${UNIT_PATTERN}`).exec(s);
  if (!m) return { unit: s, size: "" };
  return unitOf(m[1], m[2] || (/\ba[0-4]\b/.exec(s) || [])[0]);
}

const pad = (n) => String(n).padStart(2, "0");
function shiftDate(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Ngày báo cáo: "ngày 30/9", "30/09/2026", "hôm qua". Mặc định là ngày gửi tin.
function findDate(folded, today) {
  if (/\bhom qua\b/.test(folded)) return { date: shiftDate(today, -1), match: "hom qua" };
  const m = /(?:ngay\s*)?\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/.exec(folded);
  if (!m) return { date: today, match: "" };
  const [, d, mo, y] = m;
  const year = y ? (y.length === 2 ? `20${y}` : y) : today.slice(0, 4);
  const date = `${year}-${pad(mo)}-${pad(d)}`;
  const check = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== date) return { date: today, match: "" };
  if (!y && date > today) return { date: `${Number(year) - 1}-${pad(mo)}-${pad(d)}`, match: m[0] };
  return { date, match: m[0] };
}

// Dòng thuộc mục sản lượng: bỏ các mục "Nhân sự", "Thiết bị", "Kế hoạch"… theo tiêu đề.
function progressLines(text) {
  const out = [];
  let skip = false;
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const heading = /^\s*\d{1,2}\s*[.)]\s*(.*)$/.exec(rawLine);
    const folded = normalizeText(rawLine);
    if (heading) {
      const title = normalizeText(heading[1]);
      // Tiêu đề chỉ có chữ (không có con số) mới là đầu mục; "1. Scan A4 300 trang" là một dòng việc.
      if (!/\d/.test(title)) {
        skip = SKIP_SECTION.test(title);
        continue;
      }
    } else if (/^\s*(tien do|san luong|ket qua)\b[^0-9]*$/.test(folded)) {
      skip = false;
      continue;
    } else if (SKIP_SECTION.test(folded) && /:\s*$/.test(folded.trim()) && !/\d/.test(folded)) {
      skip = true; // tiêu đề mục không đánh số: "Kế hoạch tiếp theo:"
      continue;
    }
    if (!skip) out.push(rawLine);
  }
  return out;
}

// Tách thành các đoạn "một việc – các con số".
function segments(lines) {
  const out = [];
  for (const rawLine of Array.isArray(lines) ? lines : String(lines || "").split(/\r?\n/)) {
    for (const piece of rawLine.split(/;|•/)) {
      const line = piece.replace(/^\s*(?:[-+*>]|\d{1,2}[.)])\s+/, "").trim();
      if (!line) continue;
      // Tách ở dấu phẩy/"và" chỉ khi sau đó là chữ và mỗi phần đều có số ("26 hộp, 28.451 trang" là một đoạn).
      const parts = line.split(/,(?=\s*[^\d\s,])|\s\+\s|\svà\s|\sva\s/i).map((p) => p.trim()).filter(Boolean);
      if (parts.length > 1 && parts.every((p) => /\d/.test(p))) out.push(...parts);
      else out.push(line);
    }
  }
  return out;
}

// Mọi con số (+ đơn vị) trong đoạn. Sau "/" mà cùng đơn vị hoặc không đơn vị là tổng/chỉ
// tiêu ("40 hộp/849 hộp", ".../18.000.000"); khác đơn vị là cách đo khác của cùng khối
// lượng ("50 hộp/50.996 trang").
function quantitiesIn(segmentFolded) {
  const re = new RegExp(`(?<![a-z0-9])(\\d{1,3}(?:[.,]\\d{3})+(?!\\d)|\\d+(?:[.,]\\d+)?)(\\s*k\\b)?\\s*(?:${UNIT_PATTERN}(?![a-z0-9]))?`, "g");
  const found = [];
  let m;
  while ((m = re.exec(segmentFolded))) {
    const quantity = parseNumber(m[1], Boolean(m[2]));
    if (quantity == null) continue;
    const before = segmentFolded.slice(0, m.index).trimEnd();
    found.push({ quantity, ...unitOf(m[3], m[4]), afterSlash: before.endsWith("/"), match: m[0] });
  }
  // "734/849 hộp": số không đơn vị ngay trước "/<số> <đơn vị>" nhận đơn vị đó.
  for (let i = 0; i < found.length - 1; i++)
    if (!found[i].unit && found[i + 1].afterSlash && found[i + 1].unit) Object.assign(found[i], { unit: found[i + 1].unit, size: found[i + 1].size });
  const seen = new Set();
  return found.filter((q) => {
    if (q.afterSlash && (!q.unit || seen.has(q.unit))) return false;
    if (q.unit) seen.add(q.unit);
    return true;
  });
}

function prepareTasks(tasks) {
  return tasks
    .filter((t) => (t.taskKind || t.task_kind || "normal") !== "external" && (t.status || "") !== "cancelled")
    .map((t) => {
      const workType = t.workType ?? t.work_type ?? "";
      const workContent = t.workContent ?? t.work_content ?? "";
      const volumeUnit = t.volumeUnit ?? t.volume_unit ?? "";
      const unit = taskUnit(volumeUnit);
      const nameTokens = [...new Set(tokens(`${workType} ${workContent === workType ? "" : workContent}`))];
      if (unit.size && !nameTokens.includes(unit.size)) nameTokens.push(unit.size);
      return { id: t.id, label: workContent && workContent !== workType ? `${workType} – ${workContent}` : workType || workContent, unit, nameTokens };
    })
    .filter((t) => t.nameTokens.length);
}

const weight = (token) => (SIZE_TOKENS.has(token) ? 0.5 : 1);
const EXTRA_PENALTY = 0.3;

// Số phù hợp với công việc: đúng đơn vị (và khổ nếu có). Công việc không khai đơn vị nhận số có đơn vị đầu tiên.
function quantityFor(task, quantities) {
  const positive = quantities.filter((q) => q.quantity > 0);
  if (!task.unit.unit) return positive.find((q) => q.unit) || positive[0] || null;
  return positive.find((q) => q.unit === task.unit.unit && (!q.size || !task.unit.size || q.size === task.unit.size)) || null;
}

function scoreTask(task, lineTokens, sizes, vocabulary) {
  const set = new Set([...lineTokens, ...sizes]);
  if (MODIFIERS.some((m) => set.has(m) !== task.nameTokens.includes(m))) return 0;
  const total = task.nameTokens.reduce((sum, t) => sum + weight(t), 0);
  const hit = task.nameTokens.filter((t) => set.has(t)).reduce((sum, t) => sum + weight(t), 0);
  if (!hit) return 0;
  const own = new Set(task.nameTokens);
  const extra = [...set].filter((t) => vocabulary.has(t) && !own.has(t)).reduce((sum, t) => sum + weight(t), 0);
  return Math.max(hit / total - EXTRA_PENALTY * extra, 0.01);
}

// Khóa nhớ lựa chọn của người dùng: các từ có nghĩa của dòng (không số, không đơn vị).
function phraseKey(lineTokens) {
  return [...new Set(lineTokens)].sort().join(" ");
}

const MIN_SCORE = 0.6;
const MIN_MARGIN = 0.15;

function parseProgressReport(text, tasks, { today, aliases = new Map() }) {
  const folded = normalizeText(text);
  const found = findDate(folded, today);
  const prepared = prepareTasks(tasks || []);
  const byId = new Map(prepared.map((t) => [t.id, t]));
  const vocabulary = new Set(prepared.flatMap((t) => t.nameTokens));
  const lines = [];
  let breakdown = false;
  segments(progressLines(text)).forEach((raw) => {
    let seg = normalizeText(raw);
    if (found.match) seg = seg.replace(found.match, " ");
    const quantities = quantitiesIn(seg);
    const period = DAILY.test(seg) ? "daily" : CUMULATIVE.test(seg) ? "cumulative" : "";
    const label = quantities.reduce((s, q) => s.replace(q.match, " "), seg).replace(/\//g, " ");
    const lineTokens = tokens(label);
    const sizes = [...new Set(quantities.map((q) => q.size).filter(Boolean))];
    const ranked = prepared
      .map((task) => ({ task, score: scoreTask(task, lineTokens, sizes, vocabulary), quantity: quantityFor(task, quantities) }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score);
    const strong = ranked[0] && ranked[0].score >= MIN_SCORE;

    // Sau "… trong đó" là các dòng chi tiết (theo phông/đơn vị) của chính dòng trên:
    // bỏ cho tới khi gặp dòng có dấu hiệu ngày/lũy kế hoặc khớp rõ một công việc.
    const isDetail = breakdown && !period && !strong;
    breakdown = isDetail || /\btrong do\b/.test(seg);
    const positive = quantities.filter((q) => q.quantity > 0);
    if (!positive.length) return;
    // "6 người, 2 máy, 8h, 80%": không số nào có đơn vị sản lượng, không khớp công việc nào → không phải dòng sản lượng.
    if (!positive.some((q) => q.unit) && !ranked.some((r) => r.quantity)) return;

    const first = positive.find((q) => q.unit) || positive[0];
    const base = { index: lines.length, raw: raw.trim(), period: period || "daily", key: phraseKey(lineTokens), via: "" };
    const plain = { quantity: first.quantity, unit: first.unit + (first.size ? ` ${first.size}` : ""), taskId: null, candidates: [], quantities: [] };
    if (isDetail) return lines.push({ ...base, ...plain, status: "detail" });
    if (period === "cumulative") return lines.push({ ...base, ...plain, status: "cumulative" });

    // Chỉ công việc có số đúng đơn vị mới được chọn tự động.
    const usable = ranked.filter((r) => r.quantity);
    const aliasTask = aliases.get(base.key) && byId.get(aliases.get(base.key));
    const aliasQuantity = aliasTask && quantityFor(aliasTask, quantities);
    let pick = null;
    if (aliasTask && aliasQuantity) pick = { task: aliasTask, quantity: aliasQuantity, via: "alias" };
    else {
      const [best, second] = usable;
      const sure =
        best &&
        ((best.score >= MIN_SCORE && (!second || best.score - second.score >= MIN_MARGIN)) || (usable.length === 1 && best.score >= 0.3));
      if (sure) pick = { task: best.task, quantity: best.quantity, via: "match" };
    }
    const shown = pick?.quantity || usable[0]?.quantity || first;
    lines.push({
      ...base,
      quantity: shown.quantity,
      unit: shown.unit + (shown.size ? ` ${shown.size}` : ""),
      // "ambiguous": có công việc hợp cả từ khóa lẫn đơn vị nhưng chưa chắc; khớp từ khóa mà sai
      // đơn vị ("đặt tên 20 trang" với Đặt tên file đếm theo File) là "unmatched".
      status: pick ? "matched" : usable.length ? "ambiguous" : "unmatched",
      via: pick?.via || "",
      taskId: pick ? pick.task.id : null,
      candidates: (usable.length ? usable : ranked).slice(0, 4).map((r) => ({
        taskId: r.task.id,
        label: r.task.label,
        score: Number(r.score.toFixed(2)),
        quantity: r.quantity?.quantity ?? null,
      })),
      // Mọi số có đơn vị trong dòng — để lấy đúng số khi người dùng chọn công việc khác.
      quantities: positive.map((q) => ({ quantity: q.quantity, unit: q.unit, size: q.size })),
    });
  });
  return { date: found.date, future: found.date > today, lines };
}

// Số của dòng cho một công việc người dùng chọn (đúng đơn vị của công việc đó).
function quantityForTask(line, task) {
  const prepared = prepareTasks([task])[0] || { unit: taskUnit(task.volumeUnit ?? task.volume_unit ?? "") };
  return quantityFor(prepared, line.quantities?.length ? line.quantities : [{ quantity: line.quantity, unit: line.unit.split(" ")[0], size: line.unit.split(" ")[1] || "" }]);
}

module.exports = { parseProgressReport, quantityForTask, fold, parseNumber, segments, findDate, progressLines, quantitiesIn };
