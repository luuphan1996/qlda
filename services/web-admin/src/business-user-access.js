/*
 * Tab "Phân quyền theo nhân sự": cấp quyền bổ sung theo người và dự án.
 * Nạp sau app.js; chỉ dùng các API đã chốt của identity service.
 *
 * Hợp đồng với app.js (một chủ sở hữu duy nhất cho việc ẩn/hiện):
 *  - app.switchUserAdminTab() bật/tắt .is-hidden và aria-selected cho mọi panel,
 *    rồi phát CustomEvent "qlda:user-admin-tabchange" với detail { tab }.
 *  - Module chỉ thêm nút + section, giữ nguyên .is-hidden, và chỉ nạp dữ liệu
 *    khi route đang là #/users VÀ tab đang được chọn VÀ người dùng có quyền xem.
 *  - Không có polling, không gọi API trong MutationObserver/rAF.
 */
(function () {
  "use strict";
  const TAB = "business-access", VIEW_ROLES = ["project-admin", "department-leadership"], PAGE_SIZE = 20;
  const EVT = "qlda:user-admin-tabchange";
  const S = {
    catalog: null, catalogRole: "", catalogKey: "", catalogPromise: null,
    view: null, viewState: "idle", viewToken: 0,
    users: [], usersState: "idle", usersError: "",
    q: "", page: 1, total: 0,
    userId: "", personName: "", projectId: "", pending: [], reason: "", roleKey: "",
    msg: "", msgBad: false, busy: false, busyOwner: "",
    save: null,
    seq: 0, useq: 0, cseq: 0,
    bootPromise: null, bootViewer: "", booting: false, mounting: false, restored: false, navEl: null
  };
  const norm = v => String(v == null ? "" : v).trim().toLowerCase().replace(/_/g, "-");
  const esc = v => {
    if (typeof escapeHtml === "function") { try { return escapeHtml(String(v == null ? "" : v)); } catch (e) { /* fallback */ } }
    return String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  };
  const base = () => { try { return String(IDENTITY_BASE_URL || ""); } catch (e) { return ""; } };
  const currentUser = () => { try { const s = typeof session !== "undefined" ? session : null; return (s && s.user) || null; } catch (e) { return null; } };
  const canView = () => { const u = currentUser(); return !!u && VIEW_ROLES.includes(norm(u.roleKey)); };
  const isSelf = id => { const u = currentUser(); return !!u && !!id && String(u.id) === String(id); };
  // Khóa cache và mọi lượt PUT/GET theo đúng người đang đăng nhập (id + vai trò).
  const viewerId = () => { const u = currentUser(); return u && u.id != null ? String(u.id).trim().toLowerCase() : ""; };
  const viewerKey = () => { const u = currentUser(); return u && u.id != null ? viewerId() + "|" + norm(u.roleKey) : ""; };
  const lock = owner => { S.busy = true; S.busyOwner = owner; };
  const unlock = owner => { if (S.busyOwner === owner) { S.busy = false; S.busyOwner = ""; } };
  const saveInflight = () => !!(S.save && S.save.viewer === viewerId());
  const saveForTarget = id => saveInflight() && String(S.save.target) === String(id);
  const viewEl = () => document.getElementById("usersView");
  const section = () => { const v = viewEl(); return v ? v.querySelector(`.user-admin-panel[data-user-admin-panel="${TAB}"]`) : null; };
  const tabBtn = () => { const v = viewEl(); return v ? v.querySelector(`[data-user-admin-tab="${TAB}"]`) : null; };
  const api = (url, opts) => typeof requestJson === "function" ? requestJson(url, opts || {}) : Promise.reject(new Error("requestJson-unavailable"));
  function errorText(err) {
    const st = err && err.status;
    if (st === 409) return "Dữ liệu đã thay đổi ở nơi khác. Vui lòng tải lại trước khi ghi đè.";
    if (st === 403) return "Bạn không có quyền thực hiện thao tác này.";
    if (st === 404) return "Không tìm thấy nhân sự hoặc cấu hình quyền.";
    if (st === 429) return "Quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.";
    return "Không kết nối được máy chủ hoặc dữ liệu không hợp lệ. Vui lòng thử lại.";
  }

  /* ---------------------------------------------------------------- route/tab */

  function routeIsUsers() {
    const path = String((location.hash || "").replace(/^#/, "")).split("?")[0].replace(/^\/+|\/+$/g, "");
    return path.split("/")[0] === "users";
  }
  function desiredTab() {
    try { return String(localStorage.getItem("tkda.userAdminTab") || "directory"); } catch (e) { return "directory"; }
  }
  // app.switchUserAdminTab là chủ sở hữu aria/class; module chỉ đọc lại.
  function tabActive() {
    const b = tabBtn();
    if (b && (b.classList.contains("active") || b.getAttribute("aria-selected") === "true")) return true;
    const s = section();
    return !!(s && !s.classList.contains("is-hidden"));
  }

  /* ---------------------------------------------------------------- catalog */

  const permList = () => (S.catalog && Array.isArray(S.catalog.permissions)) ? S.catalog.permissions : [];
  const roleList = () => (S.catalog && Array.isArray(S.catalog.roles)) ? S.catalog.roles : [];
  const labelOf = key => { const l = permList().find(p => p.key === key); return l ? (l.label || l.key) : key; };
  const roleName = key => { const r = roleList().find(x => norm(x.key) === norm(key)); return r ? (r.name || r.key) : (key || "—"); };
  function baselineKeys() {
    if (S.view && norm(S.roleKey) === norm(S.view.roleKey) && Array.isArray(S.view.baseline) && S.view.baseline.length) return S.view.baseline.slice();
    const r = roleList().find(x => norm(x.key) === norm(S.roleKey));
    return r && Array.isArray(r.permissions) ? r.permissions.slice() : [];
  }
  function projName(id) {
    const ps = (S.view && Array.isArray(S.view.availableProjects)) ? S.view.availableProjects : [];
    const p = ps.find(x => String(x.id) === String(id));
    return p ? (p.name || p.code || String(id)) : String(id);
  }
  const isGranted = (perm, pid) => S.pending.some(g => g.permission === perm && String(g.projectId) === String(pid));
  function setGrant(perm, pid, on) {
    S.pending = S.pending.filter(g => !(g.permission === perm && String(g.projectId) === String(pid)));
    if (on) S.pending.push({ permission: perm, projectId: pid });
  }
  const gkey = g => String(g.permission) + "@" + String(g.projectId);
  function dirty() {
    if (!S.view) return false;
    if (norm(S.roleKey) !== norm(S.view.roleKey)) return true;
    return S.pending.map(gkey).sort().join("|") !== (Array.isArray(S.view.grants) ? S.view.grants : []).map(gkey).sort().join("|");
  }
  function summaryHtml() {
    if (!S.pending.length) return '<p class="muted" style="margin:4px 0">Chưa có quyền bổ sung.</p>';
    const map = {}, order = [];
    S.pending.forEach(g => { if (!map[g.permission]) { map[g.permission] = []; order.push(g.permission); } map[g.permission].push(projName(g.projectId)); });
    return '<ul style="margin:4px 0 0 16px;padding:0">' + order.map(k => `<li>${esc(labelOf(k))} — ${esc(map[k].join(", "))}</li>`).join("") + "</ul>";
  }
  function previewHtml() {
    const baseTxt = baselineKeys().map(k => esc(labelOf(k))).join(", ") || "không có";
    const keys = [], seen = {};
    S.pending.forEach(g => { if (!seen[g.permission]) { seen[g.permission] = 1; keys.push(g.permission); } });
    return `<ul style="margin:4px 0 0 16px;padding:0"><li>Quyền nền theo vai trò: ${baseTxt}</li><li>Quyền bổ sung: ${keys.map(k => esc(labelOf(k))).join(", ") || "không có"}</li></ul>`;
  }

  /* ---------------------------------------------------------------- build (một lần) */

  function build(sec) {
    sec.innerHTML = '<div class="panel"><div class="panel-heading"><div><p class="eyebrow">Quản trị người dùng</p><h3>Phân quyền theo nhân sự</h3><p class="panel-description">Quyền bổ sung chỉ có hiệu lực khi nhân sự có quyền truy cập dự án; không tự cấp membership.</p></div></div><div style="display:flex;flex-wrap:wrap;gap:16px;min-width:0"><div style="flex:1 1 250px;min-width:0"><form data-bua-form style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;min-width:0"><label class="field" style="flex:1 1 150px;min-width:0"><span>Tìm nhân sự</span><input name="q" type="search" placeholder="Tên, mã, tài khoản" autocomplete="off"></label><button class="ghost" type="submit">Tìm</button></form>' +
      '<div data-bua-users><div data-bua-users-state role="status" aria-live="polite" style="min-height:96px;display:flex;align-items:center;gap:8px;color:var(--muted,#667085)"><span aria-hidden="true" data-bua-users-spinner style="flex:0 0 auto;width:12px;height:12px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;opacity:.6"></span><span data-bua-users-state-text>Đang tải nhân sự…</span></div><div data-bua-users-list style="display:none"><label class="field"><span data-bua-users-count>Nhân sự</span><select data-bua-user></select></label><div class="panel-actions" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;min-width:0"><button class="ghost" type="button" data-action="prev">Trước</button><span class="muted" data-bua-page>Trang 1/1</span><button class="ghost" type="button" data-action="next">Sau</button></div><p class="muted" data-bua-users-note style="margin:8px 0" hidden></p></div></div></div>' +
      '<div data-bua-editor style="flex:2 1 340px;min-width:0"></div></div></div>';
    sec.addEventListener("submit", ev => {
      const form = ev.target.closest ? ev.target.closest("[data-bua-form]") : null;
      if (!form) return;
      ev.preventDefault();
      const input = form.querySelector('[name="q"]');
      S.q = String(input ? input.value : "");
      loadUsers(1);
    });
    sec.addEventListener("click", ev => {
      const btn = ev.target.closest ? ev.target.closest("[data-action]") : null;
      if (!btn || S.busy) return;
      const action = btn.getAttribute("data-action");
      if (action === "prev") loadUsers(S.page - 1);
      else if (action === "next") loadUsers(S.page + 1);
      else if (action === "save") saveView();
      else if (action === "reload") { if (S.userId) loadView(S.userId); }
      else if (action === "retry") retry();
      else if (action === "clear") {
        if (!window.confirm("Gỡ toàn bộ quyền bổ sung đang chọn? Quyền nền theo vai trò không thay đổi.")) return;
        S.pending = [];
        S.msg = "Đã gỡ các quyền bổ sung khỏi biểu mẫu. Nhấn Lưu để ghi thay đổi.";
        S.msgBad = false;
        paintChecks(true); paintSummary(); paintPreview(); paintActions(); paintStatus();
      }
    });
    sec.addEventListener("change", ev => {
      const t = ev.target;
      if (!t || !t.hasAttribute) return;
      if (t.hasAttribute("data-bua-user")) selectUser(String(t.value || ""));
      else if (t.hasAttribute("data-bua-role")) { S.roleKey = String(t.value || ""); paintBase(); paintPreview(); paintActions(); paintStatus(); }
      else if (t.hasAttribute("data-bua-project")) { S.projectId = String(t.value || ""); paintChecks(true); }
      else if (t.hasAttribute("data-bua-perm")) togglePerm(t);
    });
    sec.addEventListener("input", ev => { if (ev.target.hasAttribute("data-bua-reason")) S.reason = String(ev.target.value || ""); });
  }

  /* ---------------------------------------------------------------- paint helpers */

  function paintStatus() {
    const sec = section(); if (!sec) return;
    const el = sec.querySelector("[data-bua-status]"); if (!el) return;
    el.textContent = S.msg || "";
    el.style.display = S.msg ? "" : "none";
    el.style.color = S.msgBad ? "var(--danger,#b42318)" : "var(--success,#067647)";
  }

  function paintUsers() {
    const sec = section(); if (!sec) return;
    const host = sec.querySelector("[data-bua-users]"); if (!host) return;
    const stateBox = host.querySelector("[data-bua-users-state]");
    const stateText = host.querySelector("[data-bua-users-state-text]");
    const list = host.querySelector("[data-bua-users-list]");
    const sel = host.querySelector("[data-bua-user]");
    const count = host.querySelector("[data-bua-users-count]");
    const note = host.querySelector("[data-bua-users-note]");
    const prev = host.querySelector('[data-action="prev"]');
    const next = host.querySelector('[data-action="next"]');
    const pageEl = host.querySelector("[data-bua-page]");
    if (!sel || !list) return;

    const rows = S.users.filter(r => r && r.id && !isSelf(r.id) && roleList().map(x => norm(x.key)).includes(norm(r.roleKey)));
    const idle = S.usersState === "idle";
    const loading = S.usersState === "loading";
    const error = S.usersState === "error";

    if (stateBox && stateText) {
      stateBox.style.display = ((loading || idle) && !rows.length) || error ? "" : "none";
      stateBox.style.minHeight = ((loading || idle) && !rows.length) ? "96px" : "";
      const alert = !!error;
      stateBox.setAttribute("role", alert ? "alert" : "status");
      stateText.textContent = error ? (S.usersError || errorText(null)) : "Đang tải nhân sự…";
      stateText.style.color = error ? "var(--danger,#b42318)" : "";
      const spinner = stateBox.querySelector("[data-bua-users-spinner]");
      if (spinner) spinner.style.display = error ? "none" : "";
      let retryBtn = stateBox.querySelector("[data-action=\"retry\"]");
      if (error && !retryBtn) {
        retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.className = "ghost";
        retryBtn.setAttribute("data-action", "retry");
        retryBtn.textContent = "Thử lại";
        stateBox.appendChild(retryBtn);
      } else if (!error && retryBtn) retryBtn.remove();
    }

    list.style.display = (S.usersState === "ready" || ((loading || idle) && rows.length)) ? "" : "none";
    const opts = '<option value="">Chọn nhân sự</option>' + rows.map(r => {
      const name = r.fullName || r.username || r.employeeCode || r.id;
      const extra = r.employeeCode && r.fullName ? " · " + r.employeeCode : "";
      return `<option value="${esc(r.id)}"${String(r.id) === String(S.userId) ? " selected" : ""}>${esc(name + extra)}</option>`;
    }).join("");
    if (sel.innerHTML !== opts) sel.innerHTML = opts;
    const keep = rows.some(r => String(r.id) === String(S.userId)) ? String(S.userId) : "";
    if (sel.value !== keep) sel.value = keep;
    sel.disabled = S.busy || loading || idle || error;
    if (count) count.textContent = `Nhân sự (${Number(S.total) || rows.length})`;
    const pages = Math.max(1, Math.ceil((Number(S.total) || 0) / PAGE_SIZE));
    if (pageEl) pageEl.textContent = `Trang ${S.page}/${pages}`;
    if (prev) prev.disabled = S.page <= 1 || S.busy || loading;
    if (next) next.disabled = S.page >= pages || S.busy || loading;
    if (note) {
      const empty = S.usersState === "ready" && !rows.length;
      note.hidden = !empty;
      note.textContent = empty ? "Không có nhân sự phù hợp ở trang này." : "";
    }
  }

  /* ---------------------------------------------------------------- editor */

  function editorHost() { const s = section(); return s ? s.querySelector("[data-bua-editor]") : null; }
  function editorMode() {
    if (!S.userId) return "empty";
    if (S.view) return "ready";
    if (S.viewState === "loading") return "loading";
    if (S.viewState === "error") return "error";
    return "idle";
  }
  const statusNode = '<p class="bua-msg" data-bua-status role="status" aria-live="polite" aria-atomic="true" style="margin:8px 0"></p>';
  function editorSkeleton(mode) {
    if (mode === "empty") return '<p class="muted" style="margin:8px 0">Chọn một nhân sự ở cột bên trái để xem và chỉnh quyền bổ sung.</p>' + statusNode;
    if (mode === "loading") return '<div style="min-height:96px;display:flex;align-items:center;gap:8px"><span aria-hidden="true" style="flex:0 0 auto;width:12px;height:12px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;opacity:.6"></span><p class="muted" style="margin:0">Đang tải quyền của nhân sự…</p></div>' + statusNode;
    if (mode === "error") return '<div style="min-height:96px"><p class="muted" style="margin:8px 0">Chưa tải được quyền của nhân sự.</p><button class="ghost" type="button" data-action="reload">Thử lại</button></div>' + statusNode;
    if (mode === "idle") return '<div style="min-height:96px"><p class="muted" style="margin:8px 0">Chưa nạp quyền của nhân sự.</p><button class="ghost" type="button" data-action="reload">Tải quyền</button></div>' + statusNode;
    return '<div class="panel-heading" style="padding:0 0 4px"><div><h3 style="margin:0" data-bua-person></h3><p class="muted" style="margin:4px 0 0">Vai trò hiện tại: <span data-bua-current-role></span></p></div></div>' + statusNode +
      '<label class="field"><span>Vai trò</span><select data-bua-role></select></label>' +
      '<div class="field"><span>Quyền nền theo vai trò (chỉ đọc)</span><ul data-bua-base style="margin:4px 0 0 16px;padding:0"></ul></div>' +
      '<div data-bua-project-wrap></div>' +
      '<div class="field" data-bua-check-wrap><span>Quyền bổ sung cho dự án đang chọn</span><div data-bua-checks style="display:flex;flex-wrap:wrap;gap:8px 16px;min-width:0"></div></div>' +
      '<div class="field"><span>Tổng hợp quyền bổ sung (mọi dự án)</span><div data-bua-summary></div></div>' +
      '<details data-bua-details><summary>Xem trước hiệu lực</summary><div data-bua-preview></div></details>' +
      '<label class="field"><span>Lý do thay đổi (bắt buộc)</span><textarea data-bua-reason rows="2" maxlength="500"></textarea></label>' +
      '<div class="panel-actions" style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" class="ghost" data-action="save">Lưu</button><button type="button" class="ghost" data-action="reload">Cập nhật</button><button type="button" class="ghost" data-action="clear">Gỡ toàn bộ quyền bổ sung</button></div>';
  }

  // Giữ focus/scroll khi buộc phải dựng lại một vùng DOM.
  function preserveEditor(box, apply) {
    const ae = document.activeElement;
    const inside = !!(box && ae && box.contains(ae) && ae !== box);
    const attr = inside ? ["data-bua-perm", "data-bua-role", "data-bua-project", "data-bua-reason", "data-action"].find(a => ae.hasAttribute(a)) : "";
    const val = attr ? (attr === "data-bua-reason" ? "" : String(ae.getAttribute(attr))) : "";
    const sx = window.scrollX, sy = window.scrollY, top = box ? box.scrollTop : 0;
    apply();
    if (box) box.scrollTop = top;
    if (window.scrollX !== sx || window.scrollY !== sy) window.scrollTo(sx, sy);
    if (!attr) return;
    const next = attr === "data-bua-reason" ? box.querySelector("[data-bua-reason]")
      : [...box.querySelectorAll(`[${attr}]`)].find(e => String(e.getAttribute(attr)) === val);
    if (next && typeof next.focus === "function") next.focus({ preventScroll: true });
  }

  function paintRoleSelect() {
    const sec = section(); if (!sec) return;
    const sel = sec.querySelector("[data-bua-role]"); if (!sel) return;
    const html = roleList().map(r => `<option value="${esc(r.key)}">${esc(r.name || r.key)}</option>`).join("");
    if (sel.innerHTML !== html) sel.innerHTML = html;
    const has = roleList().some(r => norm(r.key) === norm(S.roleKey));
    sel.value = has ? (roleList().find(r => norm(r.key) === norm(S.roleKey)) || {}).key || S.roleKey : "";
  }
  function paintBase() {
    const sec = section(); if (!sec) return;
    const el = sec.querySelector("[data-bua-base]"); if (!el) return;
    el.innerHTML = baselineKeys().map(k => `<li>${esc(labelOf(k))}</li>`).join("") || '<li class="muted">Không có quyền nền.</li>';
  }
  function paintProjectField() {
    const sec = section(); if (!sec) return;
    const wrap = sec.querySelector("[data-bua-project-wrap]"); if (!wrap) return;
    const projects = (S.view && Array.isArray(S.view.availableProjects)) ? S.view.availableProjects : [];
    if (!projects.length) { wrap.innerHTML = '<p class="muted">Nhân sự chưa có dự án khả dụng.</p>'; return; }
    const opts = projects.map(p => `<option value="${esc(p.id)}"${String(p.id) === String(S.projectId) ? " selected" : ""}>${esc((p.code ? p.code + " · " : "") + (p.name || p.id))}</option>`).join("");
    wrap.innerHTML = `<label class="field"><span>Dự án</span><select data-bua-project>${opts}</select></label>`;
  }
  function paintChecks(rerender) {
    const sec = section(); if (!sec) return;
    const host = sec.querySelector("[data-bua-checks]"); if (!host) return;
    const wrap = sec.querySelector("[data-bua-check-wrap]");
    if (wrap) wrap.style.display = S.projectId ? "" : "none";
    if (!S.projectId) { host.innerHTML = ""; return; }
    const html = permList().map(p => {
      const dis = p.projectScoped === false;
      return '<label style="display:flex;gap:8px;align-items:flex-start;min-width:0"><input type="checkbox" data-bua-perm="' + esc(p.key) + '"' +
        (dis ? ' data-bua-locked="1" disabled' : (S.busy ? " disabled" : "")) +
        (isGranted(p.key, S.projectId) ? " checked" : "") + '><span>' + esc(p.label || p.key) +
        (dis ? ' <span class="muted">(toàn hệ thống)</span>' : "") + "</span></label>";
    }).join("");
    if (!rerender) { host.innerHTML = html; return; }
    preserveEditor(host, () => { host.innerHTML = html; });
  }
  function paintSummary() { const s = section(); const el = s && s.querySelector("[data-bua-summary]"); if (el) el.innerHTML = summaryHtml(); }
  function paintPreview() { const s = section(); const el = s && s.querySelector("[data-bua-preview]"); if (el) el.innerHTML = previewHtml(); }
  function paintActions() {
    const sec = section(); if (!sec) return;
    const save = sec.querySelector('[data-action="save"]');
    if (save) save.disabled = S.busy || !dirty();
    const clear = sec.querySelector('[data-action="clear"]');
    if (clear) clear.disabled = S.busy || !S.pending.length;
    const reload = sec.querySelector('[data-action="reload"]');
    if (reload) reload.disabled = S.busy;
    const role = sec.querySelector("[data-bua-role]");
    if (role) role.disabled = S.busy;
    const proj = sec.querySelector("[data-bua-project]");
    if (proj) proj.disabled = S.busy;
    const ta = sec.querySelector("[data-bua-reason]");
    if (ta) ta.disabled = S.busy;
    sec.querySelectorAll("[data-bua-perm]").forEach(c => { c.disabled = S.busy || c.getAttribute("data-bua-locked") === "1"; });
  }

  function renderEditor() {
    const box = editorHost(); if (!box) return;
    const mode = editorMode();
    const token = mode === "ready" ? "r" + S.viewToken : mode;
    if (box.dataset.buaMode !== mode || box.dataset.buaToken !== token) {
      preserveEditor(box, () => { box.innerHTML = editorSkeleton(mode); });
      box.dataset.buaMode = mode;
      box.dataset.buaToken = token;
      if (mode === "ready") {
        const p = box.querySelector("[data-bua-person]");
        if (p) p.textContent = S.personName || S.userId;
        const cur = box.querySelector("[data-bua-current-role]");
        if (cur) cur.textContent = roleName(S.view.roleKey);
        const ta = box.querySelector("[data-bua-reason]");
        if (ta) ta.value = S.reason || "";
        paintRoleSelect(); paintBase(); paintProjectField(); paintChecks(false); paintSummary(); paintPreview();
      }
      paintActions();
    } else if (mode === "ready") {
      paintActions();
    }
    paintStatus();
  }

  function togglePerm(input) {
    setGrant(input.getAttribute("data-bua-perm"), S.projectId, !!input.checked);
    paintSummary(); paintPreview(); paintActions();
    paintStatus();
  }

  /* ---------------------------------------------------------------- data */

  function loadUsers(page) {
    const my = ++S.useq;
    const vid = viewerId();
    S.page = Math.max(1, Number(page) || 1);
    S.usersState = "loading"; S.usersError = "";
    S.msg = ""; S.msgBad = false;
    paintUsers(); paintStatus();
    api(base() + "/users?q=" + encodeURIComponent(S.q || "") + "&page=" + S.page + "&pageSize=" + PAGE_SIZE, { method: "GET" }).then(res => {
      if (my !== S.useq || viewerId() !== vid) return;
      S.usersState = "ready";
      S.users = (res && Array.isArray(res.rows)) ? res.rows : [];
      S.total = Number.isFinite(Number(res && res.total)) ? Number(res.total) : S.users.length;
      paintUsers(); paintStatus();
    }).catch(err => {
      if (my !== S.useq || viewerId() !== vid) return;
      S.usersState = "error"; S.usersError = errorText(err);
      S.users = []; S.total = 0;
      paintUsers(); paintStatus();
    });
  }

  function selectUser(id) {
    id = String(id || "");
    if (id === S.userId) return;
    if (id && isSelf(id)) { S.msg = "Không thể tự cấp quyền cho chính mình."; S.msgBad = true; paintUsers(); paintStatus(); return; }
    S.seq += 1;
    const inflight = saveInflight();
    const keepSave = inflight && !!id && String(S.save.target) === id;
    if (!inflight) { S.busy = false; S.busyOwner = ""; }
    S.userId = id;
    S.view = null; S.viewState = "idle"; S.pending = []; S.projectId = ""; S.reason = ""; S.roleKey = "";
    S.msg = ""; S.msgBad = false;
    const row = S.users.find(r => String(r.id) === id);
    S.personName = row ? (row.fullName || row.username || id) : "";
    paintUsers();
    if (keepSave) {
      // PUT của chính nhân sự này còn chạy: giữ khóa, chỉ mở lại sau khi GET mới về.
      S.viewState = "loading";
      lock("save:" + S.save.seq);
      renderEditor();
      return;
    }
    if (id) loadView(id); else renderEditor();
  }

  function loadView(id, keepMsg) {
    if (!id) return;
    const my = ++S.seq;
    const vid = viewerId();
    S.viewState = "loading";
    lock("view:" + my);
    if (!keepMsg) { S.msg = ""; S.msgBad = false; }
    renderEditor();
    api(base() + "/users/" + encodeURIComponent(id) + "/business-access", { method: "GET" }).then(v => {
      if (my !== S.seq || viewerId() !== vid) return;
      unlock("view:" + my);
      if (!v || typeof v !== "object") { S.view = null; S.viewState = "error"; S.msg = "Dữ liệu quyền không hợp lệ."; S.msgBad = true; renderEditor(); return; }
      const ps = Array.isArray(v.availableProjects) ? v.availableProjects : [];
      S.view = v; S.viewState = "ready"; S.viewToken += 1;
      S.pending = (Array.isArray(v.grants) ? v.grants : []).map(g => ({ permission: g.permission, projectId: g.projectId }));
      S.roleKey = v.roleKey || "";
      S.projectId = (S.projectId && ps.some(p => String(p.id) === String(S.projectId))) ? String(S.projectId) : (ps.length ? String(ps[0].id) : "");
      S.reason = "";
      renderEditor();
    }).catch(err => {
      if (my !== S.seq || viewerId() !== vid) return;
      unlock("view:" + my);
      S.view = null; S.viewState = "error";
      S.msg = errorText(err); S.msgBad = true;
      renderEditor();
    });
  }

  // PUT chỉ còn hiệu lực với UI khi token {viewer, target, seq} vẫn là lượt hiện tại.
  function settleSave(my, targetId, err) {
    const t = S.save;
    if (!t || t.seq !== my || t.viewer !== viewerId()) return; // phiên/người khác: bỏ qua, không chạm UI mới
    S.save = null;
    unlock("save:" + my);
    if (S.userId !== targetId) return; // đang ở nhân sự khác: giữ nguyên bản nháp của họ
    S.msg = err ? errorText(err) : "Đã lưu quyền bổ sung.";
    S.msgBad = !!err;
    // Sau PUT, version local không còn đáng tin (kể cả lỗi/409): buộc GET mới trước khi sửa tiếp.
    // Không tự gửi lại (không autosave).
    S.view = null; S.viewState = "idle"; S.pending = []; S.reason = "";
    if (tabActive() && routeIsUsers()) loadView(targetId, true);
    else renderEditor();
  }

  function saveView() {
    if (!S.view || S.busy) return;
    if (saveInflight()) {
      if (saveForTarget(S.userId)) return; // chính nhân sự này đang lưu: nút đã bị khóa
      S.msg = "Đang lưu thay đổi của nhân sự khác. Vui lòng đợi hoàn tất."; S.msgBad = true; paintStatus();
      return;
    }
    if (!Number.isSafeInteger(S.view.version) || S.view.version < 0) {
      S.msg = "Phiên bản dữ liệu không hợp lệ. Hãy tải lại trước khi lưu."; S.msgBad = true; paintStatus(); return;
    }
    if (isSelf(S.userId)) { S.msg = "Không thể tự cấp quyền cho chính mình."; S.msgBad = true; paintStatus(); return; }
    const reason = String(S.reason || "").trim();
    if (!reason) {
      S.msg = "Vui lòng nhập lý do thay đổi trước khi lưu."; S.msgBad = true; paintStatus();
      const ta = section() && section().querySelector("[data-bua-reason]");
      if (ta) ta.focus({ preventScroll: true });
      return;
    }
    const roleChanged = norm(S.roleKey) !== norm(S.view.roleKey);
    if (roleChanged && !window.confirm("Đổi vai trò sẽ thay đổi toàn bộ quyền nền của nhân sự. Tiếp tục?")) return;
    const targetId = S.userId;
    const body = { roleKey: S.roleKey, grants: S.pending.map(g => ({ permission: g.permission, projectId: g.projectId })), reason: reason, version: S.view.version };
    if (roleChanged) body.confirmRoleChange = true;
    const my = ++S.seq;
    S.save = { viewer: viewerId(), target: targetId, seq: my };
    lock("save:" + my);
    S.msg = ""; S.msgBad = false;
    paintActions(); paintStatus();
    api(base() + "/users/" + encodeURIComponent(targetId) + "/business-access", { method: "PUT", body: JSON.stringify(body) }).then(() => {
      settleSave(my, targetId, null);
    }).catch(err => {
      settleSave(my, targetId, err);
    });
  }

  // Xóa toàn bộ trạng thái gắn với một danh tính (đăng xuất/đổi người hoặc đổi vai trò).
  function resetViewerState() {
    S.seq += 1; S.useq += 1; S.cseq += 1;
    S.catalog = null; S.catalogRole = ""; S.catalogKey = ""; S.catalogPromise = null;
    S.view = null; S.viewState = "idle"; S.users = []; S.usersState = "idle"; S.usersError = "";
    S.userId = ""; S.personName = ""; S.projectId = ""; S.pending = []; S.reason = ""; S.roleKey = "";
    S.msg = ""; S.msgBad = false; S.busy = false; S.busyOwner = ""; S.save = null; S.restored = false;
  }

  function ensureCatalog() {
    const key = viewerKey();
    if (!key) return Promise.resolve(false);
    // Chỉ xóa một lần khi danh tính đổi; các lần sau dùng lại cache đúng danh tính.
    if (S.catalogKey && S.catalogKey !== key) resetViewerState();
    if (S.catalog && S.catalogKey === key) return Promise.resolve(true);
    if (S.catalogPromise) return S.catalogPromise;
    const role = norm((currentUser() || {}).roleKey);
    const my = ++S.cseq;
    S.catalogKey = key; S.catalogRole = role;
    S.catalogPromise = api(base() + "/business-access/catalog", { method: "GET" }).then(c => {
      if (my !== S.cseq || viewerKey() !== key) return false; // callback của người cũ: không ghi đè
      S.catalog = (c && typeof c === "object") ? c : { permissions: [], roles: [] };
      S.catalogRole = role;
      paintUsers(); renderEditor();
      return true;
    }).catch(err => {
      if (my !== S.cseq || viewerKey() !== key) return false;
      S.catalog = null; S.catalogRole = role;
      const text = errorText(err);
      if (!S.users.length) { S.usersState = "error"; S.usersError = text; }
      S.msg = text; S.msgBad = true;
      paintUsers(); renderEditor(); paintStatus();
      return false;
    }).finally(() => { if (my === S.cseq) S.catalogPromise = null; });
    return S.catalogPromise;
  }

  function retry() {
    S.msg = ""; S.msgBad = false;
    if (!S.catalog) { S.cseq += 1; S.catalogPromise = null; S.catalogKey = ""; }
    if (!S.catalog) { activate(); return; }
    loadUsers(S.page || 1);
  }

  /* ---------------------------------------------------------------- activate */

  function ensureData() {
    return (async () => {
      const ok = await ensureCatalog();
      if (!ok) return false;
      if (!canView() || !routeIsUsers() || !tabActive()) return false;
      if (S.usersState === "idle") loadUsers(S.page || 1);
      else paintUsers();
      if (S.userId && !S.view && S.viewState === "idle" && !saveForTarget(S.userId)) loadView(S.userId);
      return true;
    })();
  }

  function activate() {
    const key = viewerKey();
    if (S.bootPromise && S.bootViewer === key) return S.bootPromise;
    if (S.booting) return Promise.resolve(false);
    S.booting = true;
    try {
      if (!mount()) return Promise.resolve(false);
      if (!canView() || !routeIsUsers() || !tabActive()) return Promise.resolve(false);
      S.bootViewer = key;
      S.bootPromise = ensureData().finally(() => { if (S.bootViewer === key) { S.bootPromise = null; S.bootViewer = ""; } });
      return S.bootPromise;
    } finally {
      S.booting = false;
    }
  }

  function suspend() {
    S.useq += 1;
    if (S.usersState === "loading") S.usersState = S.users.length ? "ready" : "idle";
    // PUT đang chạy vẫn sở hữu khóa và lượt của nó: đổi tab không được mở lại biểu mẫu.
    if (saveInflight()) return;
    S.seq += 1;
    unlock(S.busyOwner);
    if (S.viewState === "loading") S.viewState = S.view ? "ready" : "idle";
  }

  /* ---------------------------------------------------------------- mount */

  function ensureRestored() {
    if (S.restored) return;
    if (!canView() || !routeIsUsers()) return; // thử lại ở lần mount sau
    if (desiredTab() !== TAB) return;
    if (tabActive()) { S.restored = true; return; }
    if (typeof switchUserAdminTab !== "function") return;
    // Chỉ đánh dấu đã khôi phục sau khi app thực hiện thành công, để lần mount sau còn thử lại.
    try { switchUserAdminTab(TAB); S.restored = true; } catch (e) { /* app giữ quyền quyết định */ }
  }

  // Dự phòng cho trường hợp app đổi tab mà không phát event: chỉ theo dõi
  // class/aria-selected do app ghi; module không ghi lại các thuộc tính này.
  function watchNav(nav) {
    if (!nav || S.navEl === nav || typeof MutationObserver !== "function") return;
    S.navEl = nav;
    new MutationObserver(() => {
      if (S.mounting) return;
      if (!canView() || !routeIsUsers() || !tabActive()) return;
      if (!section()) { mount(); return; }
      activate();
    }).observe(nav, { attributes: true, attributeFilter: ["class", "aria-selected"], subtree: true });
  }

  function mount() {
    const v = viewEl();
    const nav = v ? v.querySelector("nav.user-admin-tabs") : null;
    if (!v || !nav) return false;
    if (!canView()) { teardown(); return false; }
    // Người đăng nhập đã đổi: dọn cache cũ đúng một lần tại đây.
    if (S.catalogKey && S.catalogKey !== viewerKey()) resetViewerState();
    if (S.mounting) return !!section();
    S.mounting = true;
    try {
      let btn = nav.querySelector(`[data-user-admin-tab="${TAB}"]`);
      if (!btn) {
        btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ghost-button";
        btn.setAttribute("aria-controls", "businessUserAccessPanel");
        btn.setAttribute("aria-selected", "false");
        btn.setAttribute("data-user-admin-tab", TAB);
        btn.textContent = "Phân quyền theo nhân sự";
        nav.appendChild(btn);
      }
      let sec = section();
      if (!sec) {
        sec = document.createElement("section");
        sec.id = "businessUserAccessPanel";
        sec.className = "user-admin-panel user-admin-tab-panel is-hidden";
        sec.setAttribute("data-user-admin-panel", TAB);
        sec.setAttribute("aria-label", "Phân quyền theo nhân sự");
        v.appendChild(sec);
      }
      if (!sec.dataset.buaBuilt) { build(sec); sec.dataset.buaBuilt = "1"; }
      ensureRestored();
      watchNav(nav);
      paintUsers(); renderEditor(); paintStatus();
      return true;
    } finally {
      S.mounting = false;
    }
  }

  function teardown() {
    resetViewerState();
    const v = viewEl();
    if (!v) return;
    const nav = v.querySelector("nav.user-admin-tabs");
    const btn = nav ? nav.querySelector(`[data-user-admin-tab="${TAB}"]`) : null;
    if (btn) btn.remove();
    const sec = section();
    if (sec) sec.remove();
  }

  /* ---------------------------------------------------------------- wiring */

  document.addEventListener("click", ev => {
    const btn = ev.target && ev.target.closest ? ev.target.closest("[data-user-admin-tab]") : null;
    if (!btn) return;
    const tab = btn.getAttribute("data-user-admin-tab");
    if (tab !== TAB) { suspend(); return; }
    if (!canView()) return;
    // app.switchUserAdminTab là chủ sở hữu duy nhất của việc ẩn/hiện panel.
    if (typeof switchUserAdminTab !== "function") return;
    switchUserAdminTab(TAB);
    if (!routeIsUsers()) return;
    if (mount()) activate();
  }, true);

  function onTabChange(ev) {
    const tab = ev && ev.detail ? String(ev.detail.tab || "") : "";
    if (tab === TAB) {
      if (!mount()) return;
      if (routeIsUsers() && tabActive()) activate();
      return;
    }
    suspend();
    if (routeIsUsers() && canView()) mount();
  }
  // App phát event trên window; chỉ nghe đúng một nguồn để không xử lý hai lần.
  window.addEventListener(EVT, onTabChange);

  window.addEventListener("hashchange", () => {
    S.restored = false;
    if (!routeIsUsers()) { suspend(); return; }
    if (!mount()) return;
    if (tabActive()) activate();
    else suspend();
  });

  // Chỉ sửa DOM khi nút/section bị gỡ; không gọi API, không lặp vô hạn.
  const shell = document.getElementById("appShell") || document.body;
  if (shell && typeof MutationObserver === "function") {
    new MutationObserver(() => {
      if (S.mounting) return;
      const v = viewEl();
      const nav = v ? v.querySelector("nav.user-admin-tabs") : null;
      if (!v || !nav) return;
      if (!canView()) { if (section() || tabBtn()) teardown(); return; }
      if (section() && tabBtn()) return;
      mount();
    }).observe(shell, { childList: true, subtree: true });
  }

  function boot() {
    if (!canView()) { teardown(); return; }
    if (!mount()) return;
    if (routeIsUsers() && tabActive()) activate();
  }
  // Script nạp sau app.js: mount đồng bộ ngay khi DOM đã có #usersView.
  boot();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
})();