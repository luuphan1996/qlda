"use strict";

/**
 * Trình lập kế hoạch dự án — màn hình của mục menu "Lập kế hoạch".
 *
 * Nhập đầu vào → server tính (POST /api/projects/plan-builder/preview, không ghi
 * gì) → PM sửa số trạm/tốc độ kèm lý do, tính lại ngay → "Tạo bản nháp" ghi kế
 * hoạch thi công + WBS + dự toán vào một dự án (construction-plans/builder-apply).
 * Bộ tính nằm ở project-service/src/plan-builder.js; màn này không tự tính gì.
 *
 * Dùng các hàm chung của app.js (requestJson, escapeHtml, formatMoney, Toast…),
 * nên phải nạp sau app.js.
 */
(function () {
  const PRICE_LABELS = {
    worker: "Nhân công / ngày",
    leader: "Leader / ngày",
    support: "Support / ngày",
    scannerA4: "Máy scan A4 / ngày",
    scannerA3: "Máy scan A3 / ngày",
    scannerA0: "Máy scan A0 / ngày",
    pc: "Máy tính / ngày",
    lodgingPerDay: "Lưu trú / ngày (tỉnh)",
    perDiemPerDay: "Công tác phí / ngày (tỉnh)",
    roundTrip: "Vé khứ hồi HCM–tỉnh / lượt",
    equipmentTransport: "Vận chuyển thiết bị / chuyến",
    motorbikeTransport: "Chuyển xe máy / chuyến",
    waterPerPersonDay: "Nước uống / người-ngày",
  };
  const DEVICE_LABELS = { scannerA4: "Scan A4", scannerA3: "Scan A3", scannerA0: "Scan A0", pc: "Máy tính" };
  const SOURCE_LABELS = { norm: "Định mức", actual: "Thực tế", manual: "PM sửa" };
  const STORAGE_KEY = "tkda.planBuilder.form.v1";

  const state = {
    host: null,
    defaults: null,
    form: null,
    overrides: {},
    result: null,
    error: null,
    applied: null,
    timer: null,
    seq: 0,
  };

  function blankForm() {
    return {
      projectId: "",
      kind: "digitization",
      location: "",
      startDate: "",
      targetEndDate: "",
      contractValue: "",
      totalA4: "",
      ratioA4: "",
      ratioA3: "",
      ratioA0: "",
      pagesPerFile: "",
      files: "",
      meters: "",
      dataEntry: false,
      dataCheck: false,
      rateMode: "conservative",
      bufferPct: 20,
      contingencyPct: 5,
      setupDays: 3,
      acceptanceDays: 5,
      lagDays: 2,
      holidays: "",
      prices: {},
    };
  }

  function loadForm() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (saved && typeof saved === "object") return { form: { ...blankForm(), ...saved.form }, overrides: saved.overrides || {} };
    } catch (_) { /* trình duyệt chặn storage — dùng form trống */ }
    return { form: blankForm(), overrides: {} };
  }

  function saveForm() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ form: state.form, overrides: state.overrides })); } catch (_) { /* bỏ qua */ }
  }

  const num = (value) => (value === "" || value === null || value === undefined ? undefined : Number(value));
  const pct = (value) => (value === "" || value === undefined ? undefined : Number(value) / 100);
  const vnDate = (iso) => (iso ? iso.split("-").reverse().join("/") : "—");
  const money = (value) => `${formatMoney(value)} đ`;

  function managedProjects() {
    const role = session?.user?.roleKey || "";
    const all = Array.isArray(projects) ? projects : [];
    const list = ["project-admin", "department-leadership"].includes(role) ? all : all.filter((p) => p.access?.role === "manager");
    return list.filter((p) => p.status !== "completed").sort((a, b) => String(a.name).localeCompare(String(b.name), "vi"));
  }

  /** Đầu vào gửi bộ tính — chỉ gửi trường đã nhập để bộ tính báo đúng trường còn thiếu. */
  function buildInput() {
    const f = state.form;
    const input = {
      kind: f.kind,
      startDate: f.startDate || undefined,
      targetEndDate: f.targetEndDate || undefined,
      rateMode: f.rateMode,
      bufferRatio: pct(f.bufferPct),
      contingencyRatio: pct(f.contingencyPct),
      setupDays: num(f.setupDays),
      acceptanceDays: num(f.acceptanceDays),
      lagDays: num(f.lagDays),
      contractValue: num(f.contractValue),
    };
    if (f.location) input.location = f.location;
    if (f.kind === "digitization") {
      const ratios = {};
      if (f.ratioA4 !== "") ratios.A4 = Number(f.ratioA4) / 100;
      if (f.ratioA3 !== "") ratios.A3 = Number(f.ratioA3) / 100;
      if (f.ratioA0 !== "") ratios.A0 = Number(f.ratioA0) / 100;
      input.volume = { totalA4: num(f.totalA4), ratios, pagesPerFile: num(f.pagesPerFile), files: num(f.files) };
      input.enabledStages = [f.dataEntry && "DATA_ENTRY", f.dataCheck && "DATA_CHECK"].filter(Boolean);
    } else {
      input.volume = { meters: num(f.meters), files: num(f.files) };
    }
    const holidays = String(f.holidays || "").split(/[\s,;]+/).map(toIsoDate).filter(Boolean);
    if (holidays.length) input.holidays = holidays;
    const prices = Object.fromEntries(Object.entries(f.prices || {}).filter(([, v]) => v !== "" && v !== null && v !== undefined).map(([k, v]) => [k, Number(v)]));
    if (Object.keys(prices).length) input.prices = prices;
    const overrides = {};
    Object.entries(state.overrides).forEach(([code, o]) => {
      const entry = {};
      if (o.stations !== "" && o.stations !== undefined) entry.stations = Number(o.stations);
      if (o.rate !== "" && o.rate !== undefined) entry.rate = Number(o.rate);
      if (Object.keys(entry).length) overrides[code] = { ...entry, reason: String(o.reason || "").trim() };
    });
    if (Object.keys(overrides).length) input.stageOverrides = overrides;
    Object.keys(input).forEach((key) => input[key] === undefined && delete input[key]);
    return input;
  }

  function toIsoDate(text) {
    const value = String(text || "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const m = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
  }

  async function recalc() {
    const seq = ++state.seq;
    saveForm();
    try {
      const result = await requestJson(`${API_BASE_URL}/plan-builder/preview`, { method: "POST", body: JSON.stringify(buildInput()) });
      if (seq !== state.seq) return;
      state.result = result;
      state.error = null;
    } catch (error) {
      if (seq !== state.seq) return;
      state.result = null;
      state.error = { message: error.message, details: error.payload?.details || [] };
    }
    renderResult();
  }

  function scheduleRecalc() {
    clearTimeout(state.timer);
    state.timer = setTimeout(recalc, 350);
  }

  // ---------- Form ----------
  function field(label, html, hint = "") {
    return `<label class="pb-field"><span>${label}</span>${html}${hint ? `<small>${hint}</small>` : ""}</label>`;
  }
  function input(name, type = "text", attrs = "") {
    const value = state.form[name] ?? "";
    return `<input data-pb-field="${name}" type="${type}" value="${escapeHtml(String(value))}" ${attrs}>`;
  }
  function select(name, options) {
    return `<select data-pb-field="${name}">${options.map(([v, l]) => `<option value="${v}" ${String(state.form[name]) === v ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  }

  function renderShell() {
    const f = state.form;
    const projectOptions = managedProjects().map((p) => [p.id, `${p.projectCode ? `${p.projectCode} · ` : ""}${p.name}`]);
    const actual = state.defaults?.actualRates || {};
    const digit = f.kind === "digitization";
    state.host.innerHTML = `
      <section class="pb-shell">
        <header class="pb-head">
          <div>
            <p class="eyebrow">Hỗ trợ lập kế hoạch</p>
            <h3>Trình lập kế hoạch dự án số hóa / chỉnh lý</h3>
            <p class="pb-sub">Nhập khối lượng và khung thời gian. Hệ thống đề xuất số trạm, timeline, thiết bị và dự toán, đối chiếu định mức với năng suất thực tế từ chấm công. Kết quả chỉ là <b>đề xuất</b>; "Tạo bản nháp" ghi vào dự án rồi đi luồng duyệt kế hoạch như bình thường.</p>
          </div>
          <div class="pb-head-actions">
            <button class="ghost-button" type="button" data-pb-action="reset">Làm lại từ đầu</button>
            <button class="primary-button" type="button" data-pb-action="apply">${iconSvg("plus")}<span>Tạo bản nháp vào dự án</span></button>
          </div>
        </header>
        <div class="pb-layout">
          <form class="pb-form" autocomplete="off" onsubmit="return false">
            <fieldset class="pb-card">
              <legend>Dự án</legend>
              ${field("Gắn với dự án", `<select data-pb-field="projectId"><option value="">— Chưa gắn (tính thử / chào giá) —</option>${projectOptions.map(([v, l]) => `<option value="${v}" ${f.projectId === v ? "selected" : ""}>${escapeHtml(l)}</option>`).join("")}</select>`, "Chỉ cần khi tạo bản nháp. Chọn dự án sẽ lấy ngày bắt đầu/kết thúc của dự án.")}
              <div class="pb-grid2">
                ${field("Loại dự án ✱", select("kind", [["digitization", "Số hóa"], ["archive", "Chỉnh lý"]]))}
                ${field("Địa điểm ✱", select("location", [["", "— Chọn —"], ["HCM", "TP. HCM"], ["province", "Tỉnh (có công tác phí)"]]))}
                ${field("Ngày bắt đầu ✱", input("startDate", "date"))}
                ${field("Ngày kết thúc mong muốn ✱", input("targetEndDate", "date"))}
              </div>
              ${field("Giá trị hợp đồng phần thi công (đ)", input("contractValue", "number", 'min="0" step="1000000" placeholder="Để trống nếu chưa có"'), "Có thì hệ thống cảnh báo khi dự toán vượt.")}
            </fieldset>
            <fieldset class="pb-card">
              <legend>Khối lượng</legend>
              ${digit ? `
                ${field("Tổng số trang A4 quy đổi ✱", input("totalA4", "number", 'min="0" step="1000"'))}
                <div class="pb-grid3">
                  ${field("% A4", input("ratioA4", "number", 'min="0" max="100" placeholder="phần còn lại"'))}
                  ${field("% A3", input("ratioA3", "number", 'min="0" max="100" placeholder="0"'))}
                  ${field("% A0", input("ratioA0", "number", 'min="0" max="100" placeholder="0"'))}
                </div>
                <div class="pb-grid2">
                  ${field("Số trang / hồ sơ", input("pagesPerFile", "number", 'min="1"'), "Dùng để ra số file.")}
                  ${field("Hoặc số file", input("files", "number", 'min="0"'))}
                </div>
                <div class="pb-checks">
                  <label><input type="checkbox" data-pb-field="dataEntry" ${f.dataEntry ? "checked" : ""}> Nhập liệu</label>
                  <label><input type="checkbox" data-pb-field="dataCheck" ${f.dataCheck ? "checked" : ""}> Check nhập liệu</label>
                </div>` : `
                <div class="pb-grid2">
                  ${field("Số mét giá ✱", input("meters", "number", 'min="0" step="0.1"'))}
                  ${field("Số hồ sơ dự kiến", input("files", "number", 'min="0"'))}
                </div>
                <p class="pb-note">Định mức chỉnh lý hiện là khung mặc định, chưa có số liệu thực tế để đối chiếu.</p>`}
            </fieldset>
            <details class="pb-card" ${f.rateMode !== "conservative" ? "open" : ""}>
              <summary>Thông số lập kế hoạch</summary>
              ${field("Chọn tốc độ", select("rateMode", [["conservative", "Thận trọng — lấy số thấp hơn khi thực tế đủ mẫu"], ["norm", "Theo định mức"], ["actual", "Theo thực tế (khi đủ mẫu)"]]))}
              <div class="pb-grid3">
                ${field("Dự phòng thời gian %", input("bufferPct", "number", 'min="0" max="100"'))}
                ${field("Dự phòng chi phí %", input("contingencyPct", "number", 'min="0" max="100"'))}
                ${field("Trễ dây chuyền (ngày)", input("lagDays", "number", 'min="0"'))}
                ${field("Setup (ngày)", input("setupDays", "number", 'min="1"'))}
                ${field("Nghiệm thu (ngày)", input("acceptanceDays", "number", 'min="1"'))}
              </div>
              ${field("Ngày nghỉ lễ", `<textarea data-pb-field="holidays" rows="2" placeholder="VD: 01/01/2027, 15/02/2027">${escapeHtml(f.holidays || "")}</textarea>`, "Lịch làm việc mặc định Thứ 2 – Thứ 7.")}
            </details>
            <details class="pb-card">
              <summary>Đơn giá ${Object.values(f.prices || {}).some((v) => v !== "" && v !== undefined) ? "(đã sửa)" : "(đơn giá mẫu BM-TKDA-01-05)"}</summary>
              <div class="pb-grid2">
                ${Object.entries(PRICE_LABELS).map(([key, label]) => field(label, `<input data-pb-price="${key}" type="number" min="0" value="${escapeHtml(String(f.prices?.[key] ?? ""))}" placeholder="${formatMoney(state.defaults?.prices?.[key] || 0)}">`)).join("")}
              </div>
            </details>
            <details class="pb-card">
              <summary>Năng suất thực tế từ chấm công</summary>
              <table class="pb-mini-table"><thead><tr><th>Công đoạn</th><th>Trung vị</th><th>P25</th><th>Mẫu</th></tr></thead><tbody>
                ${Object.entries(actual).map(([code, a]) => `<tr><td>${escapeHtml(stageName(code))}</td><td>${formatNumber(a.median)}</td><td>${formatNumber(a.p25)}</td><td>${a.personDays} người-ngày · ${a.projects} dự án</td></tr>`).join("") || `<tr><td colspan="4">Chưa có số liệu</td></tr>`}
              </tbody></table>
              <p class="pb-note">Sản lượng chấm công quy về 8 giờ công. Chỉ dùng thay định mức khi đủ ≥ 20 người-ngày và ≥ 2 dự án.</p>
            </details>
          </form>
          <div class="pb-result" id="pbResult"></div>
        </div>
      </section>`;
    renderResult();
  }

  function stageName(code) {
    const all = [...(state.defaults?.stages?.digitization || []), ...(state.defaults?.stages?.archive || [])];
    return all.find((s) => s.code === code)?.name || code;
  }

  // ---------- Kết quả ----------
  function renderResult() {
    const host = state.host?.querySelector("#pbResult");
    if (!host) return;
    if (state.error) {
      const details = state.error.details.length ? state.error.details : [{ message: state.error.message }];
      host.innerHTML = `<div class="pb-empty"><strong>Cần bổ sung để tính kế hoạch</strong><ul>${details.map((d) => `<li>${escapeHtml(d.message)}</li>`).join("")}</ul></div>${renderApplied()}`;
      return;
    }
    const r = state.result;
    if (!r) { host.innerHTML = `<div class="pb-empty">Đang tính…</div>`; return; }
    const s = r.summary;
    const late = s.targetEndDate && s.endDate > s.targetEndDate;
    const devices = Object.entries(s.devices || {}).map(([k, v]) => `${v} ${DEVICE_LABELS[k] || k}`).join(" · ");
    host.innerHTML = `
      ${renderApplied()}
      <div class="pb-tiles">
        ${tile("Ngày xong (gồm dự phòng)", vnDate(s.endDate), s.targetEndDate ? `Mong muốn ${vnDate(s.targetEndDate)}` : "", late ? "danger" : "ok")}
        ${tile("Ngày làm việc", `${s.totalDays}${s.windowDays ? ` / ${s.windowDays}` : ""}`, `Sản xuất ${s.productionDays} · dự phòng ${s.bufferDays}`)}
        ${tile("Nhân sự cao điểm", `${s.peakWorkers} người`, `Tổng ${formatNumber(s.totalManday)} manday`)}
        ${tile("Thiết bị", devices || "—", "")}
        ${tile("Tổng dự toán", money(s.total), `gồm dự phòng ${money(s.contingency)}`)}
        ${tile("Đơn giá / trang", s.costPerPage ? money(s.costPerPage) : "—", s.margin !== null && s.margin !== undefined ? `${s.margin >= 0 ? "Lãi" : "Lỗ"} ${money(Math.abs(s.margin))}` : "", s.margin < 0 ? "danger" : "")}
      </div>
      ${renderWarnings(r.warnings)}
      <section class="pb-panel">
        <div class="pb-panel-head"><h4>Công đoạn & số trạm</h4><small>Sửa số trạm hoặc tốc độ để tính lại ngay. Mỗi chỗ sửa phải ghi lý do thì mới tạo bản nháp được.</small></div>
        <div class="table-wrap"><table class="asset-table pb-stage-table">
          <thead><tr><th>Công đoạn</th><th>Khối lượng</th><th>Định mức</th><th>Thực tế</th><th>Tốc độ dùng</th><th>Số trạm</th><th>Ngày</th><th>Thời gian</th><th>Lý do sửa</th></tr></thead>
          <tbody>${r.stages.map(renderStageRow).join("")}</tbody>
        </table></div>
      </section>
      <section class="pb-panel">
        <div class="pb-panel-head"><h4>Timeline</h4><small>Thanh nhạt: công đoạn làm rải rác theo lô · thanh đậm: ngày công tập trung · vạch đỏ: ngày kết thúc mong muốn</small></div>
        ${renderGantt(r)}
      </section>
      <section class="pb-panel">
        <div class="pb-panel-head"><h4>Nhân sự theo ngày sản xuất</h4><small>Chưa gồm Leader${s.peakWorkers - Math.max(...r.headcountCurve, 0) > 1 ? " và Support" : ""}</small></div>
        ${renderCurve(r.headcountCurve)}
      </section>
      <section class="pb-panel">
        <div class="pb-panel-head"><h4>Dự toán (theo mẫu BM-TKDA-01-05)</h4></div>
        ${renderCost(r.cost)}
      </section>
      <section class="pb-panel">
        <div class="pb-panel-head"><h4>Giả định</h4></div>
        <ul class="pb-assumptions">${r.assumptions.map((a) => `<li>${escapeHtml(a)}</li>`).join("")}</ul>
      </section>`;
  }

  function tile(label, value, sub = "", tone = "") {
    return `<div class="pb-tile ${tone ? `is-${tone}` : ""}"><span>${label}</span><strong>${escapeHtml(String(value))}</strong>${sub ? `<small>${escapeHtml(sub)}</small>` : ""}</div>`;
  }

  function renderWarnings(warnings = []) {
    if (!warnings.length) return `<div class="pb-warnings"><div class="pb-warning is-ok">Không có cảnh báo.</div></div>`;
    const order = { red: 0, yellow: 1 };
    return `<div class="pb-warnings">${[...warnings].sort((a, b) => order[a.level] - order[b.level]).map((w) => `<div class="pb-warning is-${w.level}">${w.level === "red" ? "🔴" : "🟡"} ${escapeHtml(w.message)}</div>`).join("")}</div>`;
  }

  function renderStageRow(stage) {
    const o = state.overrides[stage.code] || {};
    const actual = state.result && state.defaults?.actualRates?.[stage.code];
    const edited = (o.stations !== undefined && o.stations !== "") || (o.rate !== undefined && o.rate !== "");
    const adj = (state.result.adjustments || []).filter((a) => a.stage === stage.code);
    const suggestion = adj.map((a) => `đề xuất ${a.field === "rate" ? "tốc độ" : "trạm"} ${formatNumber(a.suggested)}`).join(", ");
    return `<tr class="${stage.rateSource === "actual" ? "is-actual" : ""}">
      <td><strong>${escapeHtml(stage.name)}</strong>${stage.spread ? `<small>làm rải rác theo lô</small>` : ""}</td>
      <td>${formatNumber(stage.quantity)} <small>${escapeHtml(stage.unit)}</small></td>
      <td>${formatNumber(stage.normRate)}</td>
      <td>${renderActual(stage, actual)}</td>
      <td><input class="pb-cell-input" type="number" min="1" data-pb-override="rate" data-code="${stage.code}" value="${escapeHtml(String(o.rate ?? ""))}" placeholder="${stage.rate}"><small>${SOURCE_LABELS[stage.rateSource] || stage.rateSource}</small></td>
      <td><input class="pb-cell-input" type="number" min="1" step="1" data-pb-override="stations" data-code="${stage.code}" value="${escapeHtml(String(o.stations ?? ""))}" placeholder="${stage.stations}">${suggestion ? `<small>${escapeHtml(suggestion)}</small>` : ""}</td>
      <td>${stage.days}</td>
      <td class="pb-nowrap">${vnDate(stage.startDate).slice(0, 5)} → ${vnDate(stage.endDate).slice(0, 5)}</td>
      <td>${edited ? `<input class="pb-cell-input pb-reason ${o.reason ? "" : "is-missing"}" data-pb-override="reason" data-code="${stage.code}" value="${escapeHtml(o.reason || "")}" placeholder="Bắt buộc"><button class="pb-link" type="button" data-pb-action="clear-override" data-code="${stage.code}">↺ bỏ sửa</button>` : ""}</td>
    </tr>`;
  }

  // Cùng ngưỡng lọc với bộ tính: > 3× định mức là ghi cả khối lượng vào một ngày.
  function renderActual(stage, actual) {
    if (!actual) return "—";
    if (Number(actual.median) > stage.normRate * 3) return `<span class="pb-muted" title="Trung vị ${formatNumber(actual.median)}/ngày, cao hơn 3 lần định mức">bỏ qua — nhập sai</span>`;
    const enough = actual.personDays >= 20 && actual.projects >= 2;
    return `${formatNumber(actual.median)}<small title="${actual.personDays} người-ngày từ ${actual.projects} dự án">${actual.personDays} mẫu · ${actual.projects} DA${enough ? "" : " · chưa đủ"}</small>`;
  }

  function dayIndex(iso) { return Math.round(Date.parse(`${iso}T00:00:00Z`) / 86400000); }

  function renderGantt(r) {
    const items = r.drafts.planItems;
    const start = dayIndex(r.summary.startDate);
    const endIso = r.summary.targetEndDate && r.summary.targetEndDate > r.summary.endDate ? r.summary.targetEndDate : r.summary.endDate;
    const span = Math.max(1, dayIndex(endIso) - start + 1);
    const pos = (iso) => ((dayIndex(iso) - start) / span) * 100;
    const width = (a, b) => Math.max(0.6, ((dayIndex(b) - dayIndex(a) + 1) / span) * 100);
    const stageByName = new Map(r.stages.map((s) => [s.name, s]));
    const rows = items.filter((i) => !/^[IVX]+$/.test(i.itemNo)).map((item) => {
      const stage = stageByName.get(item.content);
      const kind = stage ? "stage" : /^1\./.test(item.itemNo) ? "setup" : /^3\./.test(item.itemNo) ? "acceptance" : "buffer";
      const work = stage && stage.spread ? `<span class="pb-bar is-work" style="left:${pos(stage.workStartDate)}%;width:${width(stage.workStartDate, stage.endDate)}%"></span>` : "";
      return `<div class="pb-gantt-row"><span class="pb-gantt-label">${escapeHtml(item.content)}${stage ? ` <small>${stage.stations} trạm</small>` : ""}</span>
        <span class="pb-gantt-track"><span class="pb-bar is-${kind} ${stage?.spread ? "is-spread" : ""}" style="left:${pos(item.startDate)}%;width:${width(item.startDate, item.endDate)}%" title="${vnDate(item.startDate)} → ${vnDate(item.endDate)}"></span>${work}</span></div>`;
    });
    const target = r.summary.targetEndDate ? `<span class="pb-gantt-target" style="left:${Math.min(100, pos(r.summary.targetEndDate) + 100 / span)}%" title="Mong muốn ${vnDate(r.summary.targetEndDate)}"></span>` : "";
    // Vạch tháng để đọc được trục thời gian.
    const ticks = [];
    for (let d = start; d < start + span; d += 1) {
      const iso = new Date(d * 86400000).toISOString().slice(0, 10);
      if (iso.endsWith("-01") || d === start) ticks.push(`<span class="pb-gantt-tick" style="left:${((d - start) / span) * 100}%">${iso.slice(5, 7)}/${iso.slice(0, 4)}</span>`);
    }
    return `<div class="pb-gantt"><div class="pb-gantt-row pb-gantt-axis"><span class="pb-gantt-label"></span><span class="pb-gantt-track">${ticks.join("")}</span></div>${rows.join("")}<div class="pb-gantt-overlay"><span class="pb-gantt-label"></span><span class="pb-gantt-track">${target}</span></div></div>`;
  }

  function renderCurve(curve = []) {
    if (!curve.length) return "";
    const max = Math.max(...curve, 1);
    const w = 600; const h = 90; const bw = w / curve.length;
    const bars = curve.map((v, i) => `<rect x="${(i * bw).toFixed(2)}" y="${(h - (v / max) * h).toFixed(2)}" width="${Math.max(0.5, bw - 0.6).toFixed(2)}" height="${((v / max) * h).toFixed(2)}" class="${v === max ? "is-peak" : ""}"><title>Ngày SX ${i + 1}: ${v} người</title></rect>`).join("");
    return `<div class="pb-curve"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Số người theo ngày sản xuất, cao nhất ${max}">${bars}</svg><div class="pb-curve-legend"><span>Ngày SX 1</span><span>Cao điểm ${max} người</span><span>Ngày SX ${curve.length}</span></div></div>`;
  }

  function renderCost(cost) {
    const rows = [];
    cost.groups.forEach((g) => {
      rows.push(`<tr class="pb-cost-group"><td>${g.code}</td><td colspan="5">${escapeHtml(g.name)}</td><td>${formatMoney(g.amount)}</td></tr>`);
      g.lines.forEach((l, i) => rows.push(`<tr><td>${g.code}.${i + 1}</td><td>${escapeHtml(l.content)}${l.note ? `<small>${escapeHtml(l.note)}</small>` : ""}</td><td>${escapeHtml(l.unit)}</td><td>${formatNumber(l.quantity)}</td><td>${formatMoney(l.unitPrice)}</td><td>${formatNumber(l.days)}</td><td>${formatMoney(l.amount)}</td></tr>`));
    });
    rows.push(`<tr class="pb-cost-total"><td></td><td colspan="5">Cộng</td><td>${formatMoney(cost.subtotal)}</td></tr>`);
    rows.push(`<tr class="pb-cost-total"><td></td><td colspan="5">Dự phòng</td><td>${formatMoney(cost.contingency)}</td></tr>`);
    rows.push(`<tr class="pb-cost-total is-grand"><td></td><td colspan="5">Tổng dự toán</td><td>${formatMoney(cost.total)}</td></tr>`);
    return `<div class="table-wrap"><table class="asset-table pb-cost-table"><thead><tr><th>TT</th><th>Nội dung</th><th>ĐVT</th><th>SL</th><th>Đơn giá</th><th>Ngày</th><th>Thành tiền</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
  }

  function renderApplied() {
    const a = state.applied;
    if (!a) return "";
    const comparison = a.wbs?.comparison || [];
    return `<section class="pb-applied">
      <div class="pb-panel-head"><h4>✅ Đã tạo bản nháp cho ${escapeHtml(a.projectName)}</h4><button class="pb-link" type="button" data-pb-action="dismiss-applied">Đóng</button></div>
      <ul>
        ${a.planVersion ? `<li>Kế hoạch thi công <b>V${a.planVersion.version}</b> (nháp, ${a.planVersion.items.length} dòng) — <a href="${projectDetailHash(a.projectId, "plan")}">mở để rà soát và gửi duyệt</a></li>` : ""}
        <li>WBS: ${a.wbs.created ? `tạo ${a.wbs.created} đầu việc` : a.wbs.skipped ? "dự án đã có WBS nên <b>không ghi đè</b> — xem bảng so sánh bên dưới" : "không ghi"}</li>
        ${a.estimateVersionId ? `<li>Dự toán: thêm phiên bản mới "Dự toán từ trình lập kế hoạch" — mở tab Chi phí → Dự toán để xem và chọn áp dụng</li>` : ""}
      </ul>
      ${comparison.length ? `<div class="table-wrap"><table class="asset-table pb-mini-table"><thead><tr><th>Công đoạn</th><th>Đề xuất</th><th>WBS đang có</th></tr></thead><tbody>${comparison.map((c) => `<tr><td>${escapeHtml(c.draft.workType)}</td><td>${formatNumber(c.draft.workVolume)} ${escapeHtml(c.draft.volumeUnit)} · ${formatNumber(c.draft.targetProductivity)}/ngày · ${c.draft.plannedCapacityFte} trạm</td><td>${c.existing ? `${escapeHtml(c.existing.workType)}: ${formatNumber(c.existing.workVolume)} ${escapeHtml(c.existing.volumeUnit)} · ${formatNumber(c.existing.targetProductivity)}/ngày` : `<span class="pb-missing">Chưa có — gửi duyệt sẽ báo thiếu đầu việc</span>`}</td></tr>`).join("")}</tbody></table></div>` : ""}
    </section>`;
  }

  // ---------- Tạo bản nháp ----------
  async function applyDraft() {
    const f = state.form;
    const project = managedProjects().find((p) => p.id === f.projectId);
    if (!project) { Toast.warn("Chọn dự án ở mục \"Gắn với dự án\" trước khi tạo bản nháp."); state.host.querySelector('[data-pb-field="projectId"]')?.focus(); return; }
    if (!state.result) { Toast.warn("Kế hoạch chưa tính được — sửa các trường còn thiếu trước."); return; }
    const missingReason = (state.result.adjustments || []).filter((a) => !a.reason);
    if (missingReason.length) { Toast.warn("Ghi lý do cho mọi chỗ đã sửa số trạm / tốc độ."); state.host.querySelector(".pb-reason.is-missing")?.focus(); return; }
    const reds = state.result.warnings.filter((w) => w.level === "red");
    const message = `Tạo bản nháp cho "${project.name}"?\n\n• Kế hoạch thi công: phiên bản NHÁP mới (dự án đã có kế hoạch duyệt thì tạo bản điều chỉnh)\n• WBS: chỉ tạo nếu dự án chưa có đầu việc\n• Dự toán: thêm một phiên bản mới, không đổi bản đang áp dụng${reds.length ? `\n\n⚠ Còn ${reds.length} cảnh báo đỏ — bản nháp vẫn được tạo, BLĐ sẽ thấy khi duyệt.` : ""}`;
    if (!await confirmDialog(message, "Tạo bản nháp")) return;
    const reason = String(window.prompt("Lý do / ghi chú (bắt buộc nếu dự án đã có kế hoạch được duyệt):", "") || "").trim();
    try {
      const response = await requestJson(`${API_BASE_URL}/${project.id}/construction-plans/builder-apply`, {
        method: "POST",
        body: JSON.stringify({ input: buildInput(), reason }),
      });
      state.applied = { ...response, projectId: project.id, projectName: project.name };
      Toast.success("Đã tạo bản nháp kế hoạch, WBS và dự toán.");
      renderResult();
      state.host.querySelector(".pb-applied")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      const details = error.payload?.details;
      Toast.error(Array.isArray(details) && details.length ? `${error.message} ${details.map((d) => d.message || `${d.stage}: thiếu lý do`).join("; ")}` : error.message);
    }
  }

  // ---------- Sự kiện ----------
  function onInput(event) {
    const target = event.target;
    if (target.dataset.pbField) {
      const name = target.dataset.pbField;
      state.form[name] = target.type === "checkbox" ? target.checked : target.value;
      if (name === "projectId") return onProjectChange();
      if (name === "kind") { state.overrides = {}; renderShell(); }
      scheduleRecalc();
    } else if (target.dataset.pbPrice) {
      state.form.prices = { ...state.form.prices, [target.dataset.pbPrice]: target.value };
      scheduleRecalc();
    } else if (target.dataset.pbOverride === "reason") {
      // Lý do không đổi kết quả tính: chỉ ghi lại, không vẽ lại bảng (mất con trỏ đang gõ).
      const code = target.dataset.code;
      state.overrides[code] = { ...(state.overrides[code] || {}), reason: target.value };
      (state.result?.adjustments || []).filter((a) => a.stage === code).forEach((a) => { a.reason = target.value.trim(); });
      target.classList.toggle("is-missing", !target.value.trim());
      saveForm();
    }
  }

  // Ô số trạm / tốc độ nằm trong bảng kết quả — tính lại khi rời ô (change), không
  // theo từng phím, vì tính lại là vẽ lại cả bảng.
  function onChange(event) {
    const target = event.target;
    if (!target.dataset.pbOverride) return;
    const code = target.dataset.code;
    state.overrides[code] = { ...(state.overrides[code] || {}), [target.dataset.pbOverride]: target.value };
    recalc();
  }

  function onProjectChange() {
    const project = managedProjects().find((p) => p.id === state.form.projectId);
    if (project) {
      // Chỉ điền ô còn trống: PM có thể đang lập theo khung khác ngày đang ghi trên dự án.
      const filled = [];
      if (project.startDate && !state.form.startDate) { state.form.startDate = project.startDate; filled.push("ngày bắt đầu"); }
      if (project.endDate && !state.form.targetEndDate) { state.form.targetEndDate = project.endDate; filled.push("ngày kết thúc"); }
      const site = String(project.siteLocation || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (!state.form.location && /ho chi minh|hcm/.test(site)) { state.form.location = "HCM"; filled.push("địa điểm"); }
      const differs = (project.startDate && project.startDate !== state.form.startDate) || (project.endDate && project.endDate !== state.form.targetEndDate);
      if (filled.length) Toast.info(`Đã lấy ${filled.join(", ")} từ dự án — kiểm tra lại nếu khác hợp đồng.`);
      else if (differs) Toast.info(`Dự án ghi ${vnDate(project.startDate)} → ${vnDate(project.endDate)}; đang giữ khung ngày bạn đã nhập.`);
    }
    state.applied = null;
    renderShell();
    recalc();
  }

  async function onClick(event) {
    const button = event.target.closest("[data-pb-action]");
    if (!button) return;
    const action = button.dataset.pbAction;
    if (action === "apply") await applyDraft();
    else if (action === "reset") {
      if (!await confirmDialog("Xoá toàn bộ đầu vào và các chỗ đã sửa?", "Làm lại")) return;
      state.form = blankForm(); state.overrides = {}; state.applied = null;
      renderShell(); recalc();
    } else if (action === "clear-override") {
      delete state.overrides[button.dataset.code];
      recalc();
    } else if (action === "dismiss-applied") {
      state.applied = null; renderResult();
    }
  }

  async function open(host) {
    if (!host) return;
    if (state.host !== host) {
      state.host = host;
      host.addEventListener("input", onInput);
      host.addEventListener("change", onChange);
      host.addEventListener("click", onClick);
      const saved = loadForm();
      state.form = saved.form;
      state.overrides = saved.overrides;
    }
    if (!state.defaults) {
      host.innerHTML = `<div class="pb-empty">Đang tải định mức và năng suất thực tế…</div>`;
      state.defaults = await requestJson(`${API_BASE_URL}/plan-builder/defaults`);
    }
    renderShell();
    await recalc();
  }

  window.PlanBuilderUI = { open };
})();
