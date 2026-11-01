/*
 * Tab "Phân quyền theo nhân sự": cấp quyền bổ sung theo người và dự án.
 * Nạp sau app.js; chỉ dùng các API đã chốt của identity service.
 */
(function () {
  "use strict";
  const TAB = "business-access", VIEW_ROLES = ["project-admin", "department-leadership"], PAGE_SIZE = 20;
  const S = { catalog: null, view: null, users: [], q: "", page: 1, total: 0, userId: "", personName: "", projectId: "", pending: [], reason: "", roleKey: "", msg: "", msgBad: false, busy: false, seq: 0, useq: 0, loadingCatalog: false, scheduled: false };
  const norm = v => String(v == null ? "" : v).trim().toLowerCase().replace(/_/g, "-");
  const esc = v => {
    if (typeof escapeHtml === "function") { try { return escapeHtml(String(v == null ? "" : v)); } catch (e) { /* fallback */ } }
    return String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  };
  const base = () => { try { return String(IDENTITY_BASE_URL || ""); } catch (e) { return ""; } };
  const currentUser = () => { try { const s = typeof session !== "undefined" ? session : null; return (s && s.user) || null; } catch (e) { return null; } };
  const canView = () => { const u = currentUser(); return !!u && VIEW_ROLES.includes(norm(u.roleKey)); };
  const viewEl = () => document.getElementById("usersView");
  const section = () => { const v = viewEl(); return v ? v.querySelector(`.user-admin-panel[data-user-admin-panel="${TAB}"]`) : null; };
  const api = (url, opts) => typeof requestJson === "function" ? requestJson(url, opts || {}) : Promise.reject(new Error("requestJson-unavailable"));
  function errorText(err) {
    const st = err && err.status;
    if (st === 409) return "Dữ liệu đã thay đổi ở nơi khác. Vui lòng tải lại trước khi ghi đè.";
    if (st === 403) return "Bạn không có quyền thực hiện thao tác này.";
    if (st === 404) return "Không tìm thấy nhân sự hoặc cấu hình quyền.";
    if (st === 429) return "Quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.";
    return "Không kết nối được máy chủ hoặc dữ liệu không hợp lệ. Vui lòng thử lại.";
  }
  const statusHtml = () => S.msg ? `<p class="bua-msg" role="status" style="margin:8px 0;color:${S.msgBad ? "var(--danger,#b42318)" : "var(--success,#067647)"}">${esc(S.msg)}</p>` : "";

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

  function build(sec) {
    sec.innerHTML = `<div class="panel"><div class="panel-heading"><div><p class="eyebrow">Quản trị người dùng</p><h3>Phân quyền theo nhân sự</h3><p class="panel-description">Quyền bổ sung chỉ có hiệu lực khi nhân sự có quyền truy cập dự án; không tự cấp membership.</p></div></div><div style="display:flex;flex-wrap:wrap;gap:16px;min-width:0"><div style="flex:1 1 250px;min-width:0"><form data-bua-form style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;min-width:0"><label class="field" style="flex:1 1 150px;min-width:0"><span>Tìm nhân sự</span><input name="q" type="search" placeholder="Tên, mã, tài khoản" autocomplete="off"></label><button class="ghost" type="submit">Tìm</button></form><div data-bua-users style="min-width:0"></div></div><div data-bua-editor style="flex:2 1 340px;min-width:0"></div></div></div>`;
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
      else if (action === "reload") loadView(S.userId);
      else if (action === "clear") {
        if (!window.confirm("Gỡ toàn bộ quyền bổ sung đang chọn? Quyền nền theo vai trò không thay đổi.")) return;
        S.pending = [];
        S.msg = "Đã gỡ các quyền bổ sung khỏi biểu mẫu. Nhấn Lưu để ghi thay đổi.";
        S.msgBad = false;
        renderEditor();
      }
    });
    sec.addEventListener("change", ev => {
      const t = ev.target;
      if (t.hasAttribute("data-bua-user")) selectUser(String(t.value || ""));
      else if (t.hasAttribute("data-bua-role")) { S.roleKey = String(t.value || ""); renderEditor(); }
      else if (t.hasAttribute("data-bua-project")) { S.projectId = String(t.value || ""); renderEditor(); }
      else if (t.hasAttribute("data-bua-perm")) { setGrant(t.getAttribute("data-bua-perm"), S.projectId, !!t.checked); renderEditor(); }
    });
    sec.addEventListener("input", ev => { if (ev.target.hasAttribute("data-bua-reason")) S.reason = String(ev.target.value || ""); });
  }

  function renderUsers() {
    const sec = section(); if (!sec) return;
    const box = sec.querySelector("[data-bua-users]"); if (!box) return;
    const me = currentUser();
    const allowed = roleList().map(r => norm(r.key));
    const rows = S.users.filter(r => r && r.id && !(me && String(r.id) === String(me.id)) && allowed.includes(norm(r.roleKey)));
    const opts = '<option value="">Chọn nhân sự</option>' + rows.map(r => {
      const name = r.fullName || r.username || r.employeeCode || r.id;
      const extra = r.employeeCode && r.fullName ? " · " + r.employeeCode : "";
      return `<option value="${esc(r.id)}"${String(r.id) === String(S.userId) ? " selected" : ""}>${esc(name + extra)}</option>`;
    }).join("");
    const pages = Math.max(1, Math.ceil((Number(S.total) || 0) / PAGE_SIZE));
    box.innerHTML = `<label class="field"><span>Nhân sự (${Number(S.total) || rows.length})</span><select data-bua-user${S.busy ? " disabled" : ""}>${opts}</select></label><div class="panel-actions" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;min-width:0"><button class="ghost" type="button" data-action="prev"${S.page <= 1 || S.busy ? " disabled" : ""}>Trước</button><span class="muted">Trang ${S.page}/${pages}</span><button class="ghost" type="button" data-action="next"${S.page >= pages || S.busy ? " disabled" : ""}>Sau</button></div>${rows.length ? "" : '<p class="muted" style="margin:8px 0">Không có nhân sự phù hợp ở trang này.</p>'}`;
  }

  function renderEditor() {
    const sec = section(); if (!sec) return;
    const box = sec.querySelector("[data-bua-editor]"); if (!box) return;
    const active = box.contains(document.activeElement) ? document.activeElement : null;
    const focusAttr = active && ["data-bua-perm", "data-bua-role", "data-bua-project", "data-action"].find(a => active.hasAttribute(a));
    const focusValue = focusAttr ? active.getAttribute(focusAttr) : null;
    if (focusAttr) queueMicrotask(() => {
      const replacement = [...box.querySelectorAll(`[${focusAttr}]`)].find(e => e.getAttribute(focusAttr) === focusValue);
      replacement?.focus({ preventScroll: true });
    });
    if (!S.userId) { box.innerHTML = `<p class="muted">Chọn một nhân sự ở cột bên trái để xem và chỉnh quyền bổ sung.</p>${statusHtml()}`; return; }
    if (!S.view) { box.innerHTML = `<p class="muted">${S.busy ? "Đang tải quyền của nhân sự…" : "Chưa có dữ liệu quyền."}</p>${statusHtml()}`; return; }
    const v = S.view, projects = Array.isArray(v.availableProjects) ? v.availableProjects : [];
    const roleOpts = roleList().map(r => `<option value="${esc(r.key)}"${norm(r.key) === norm(S.roleKey) ? " selected" : ""}>${esc(r.name || r.key)}</option>`).join("");
    const projOpts = projects.map(p => `<option value="${esc(p.id)}"${String(p.id) === String(S.projectId) ? " selected" : ""}>${esc((p.code ? p.code + " · " : "") + (p.name || p.id))}</option>`).join("");
    const checks = !S.projectId ? "" : permList().map(p => {
      const dis = p.projectScoped === false;
      return `<label style="display:flex;gap:8px;align-items:flex-start;min-width:0"><input type="checkbox" data-bua-perm="${esc(p.key)}"${isGranted(p.key, S.projectId) ? " checked" : ""}${dis || S.busy ? " disabled" : ""}><span>${esc(p.label || p.key)}${dis ? ' <span class="muted">(toàn hệ thống)</span>' : ""}</span></label>`;
    }).join("");
    const baseList = baselineKeys().map(k => `<li>${esc(labelOf(k))}</li>`).join("") || '<li class="muted">Không có quyền nền.</li>';
    const projField = projects.length ? `<label class="field"><span>Dự án</span><select data-bua-project${S.busy ? " disabled" : ""}>${projOpts}</select></label>` : '<p class="muted">Nhân sự chưa có dự án khả dụng.</p>';
    const checkField = checks ? `<div class="field"><span>Quyền bổ sung cho dự án đang chọn</span><div style="display:flex;flex-wrap:wrap;gap:8px 16px;min-width:0">${checks}</div></div>` : "";
    box.innerHTML = `<div class="panel-heading" style="padding:0 0 4px"><div><h3 style="margin:0">${esc(S.personName || S.userId)}</h3><p class="muted" style="margin:4px 0 0">Vai trò hiện tại: ${esc(roleName(v.roleKey))}</p></div></div>${statusHtml()}<label class="field"><span>Vai trò</span><select data-bua-role${S.busy ? " disabled" : ""}>${roleOpts}</select></label><div class="field"><span>Quyền nền theo vai trò (chỉ đọc)</span><ul style="margin:4px 0 0 16px;padding:0">${baseList}</ul></div>${projField}${checkField}<div class="field"><span>Tổng hợp quyền bổ sung (mọi dự án)</span>${summaryHtml()}</div><details><summary>Xem trước hiệu lực</summary>${previewHtml()}</details><label class="field"><span>Lý do thay đổi (bắt buộc)</span><textarea data-bua-reason rows="2" maxlength="500"${S.busy ? " disabled" : ""}>${esc(S.reason)}</textarea></label><div class="panel-actions" style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" class="ghost" data-action="save"${S.busy || !dirty() ? " disabled" : ""}>Lưu</button><button type="button" class="ghost" data-action="reload"${S.busy ? " disabled" : ""}>Cập nhật</button><button type="button" class="ghost" data-action="clear"${S.busy || !S.pending.length ? " disabled" : ""}>Gỡ toàn bộ quyền bổ sung</button></div>`;
  }

  function selectUser(id) {
    id = String(id || "");
    if (id === S.userId) return;
    S.seq += 1;
    S.busy = false;
    S.userId = id;
    S.view = null; S.pending = []; S.projectId = ""; S.reason = ""; S.roleKey = ""; S.msg = ""; S.msgBad = false;
    const row = S.users.find(r => String(r.id) === id);
    S.personName = row ? (row.fullName || row.username || id) : "";
    renderUsers(); renderEditor();
    if (id) loadView(id);
  }

  function loadView(id, keepMsg) {
    if (!id) return;
    const my = ++S.seq;
    S.busy = true;
    if (!keepMsg) { S.msg = ""; S.msgBad = false; }
    renderEditor();
    api(base() + "/users/" + encodeURIComponent(id) + "/business-access", { method: "GET" }).then(v => {
      if (my !== S.seq) return;
      S.busy = false;
      S.view = v && typeof v === "object" ? v : null;
      S.pending = (v && Array.isArray(v.grants) ? v.grants : []).map(g => ({ permission: g.permission, projectId: g.projectId }));
      S.roleKey = (v && v.roleKey) || "";
      const ps = (v && Array.isArray(v.availableProjects)) ? v.availableProjects : [];
      S.projectId = ps.length ? String(ps[0].id) : "";
      S.reason = "";
      renderEditor();
    }).catch(err => {
      if (my !== S.seq) return;
      S.busy = false; S.msg = errorText(err); S.msgBad = true;
      renderEditor();
    });
  }

  function loadUsers(page) {
    const my = ++S.useq;
    S.page = Math.max(1, Number(page) || 1);
    S.busy = true; S.msg = ""; S.msgBad = false;
    renderUsers(); renderEditor();
    api(base() + "/users?q=" + encodeURIComponent(S.q || "") + "&page=" + S.page + "&pageSize=" + PAGE_SIZE, { method: "GET" }).then(res => {
      if (my !== S.useq) return;
      S.busy = false;
      S.users = (res && Array.isArray(res.rows)) ? res.rows : [];
      S.total = (res && Number(res.total)) || S.users.length;
      renderUsers(); renderEditor();
    }).catch(err => {
      if (my !== S.useq) return;
      S.busy = false; S.users = []; S.total = 0;
      S.msg = errorText(err); S.msgBad = true;
      renderUsers(); renderEditor();
    });
  }

  function saveView() {
    if (!S.view || S.busy) return;
    if (S.view.version === undefined || !Number.isSafeInteger(S.view.version) || S.view.version < 0) { S.msg = "Phiên bản dữ liệu không hợp lệ. Hãy tải lại trước khi lưu."; S.msgBad = true; renderEditor(); return; }
    const reason = String(S.reason || "").trim();
    if (!reason) { S.msg = "Vui lòng nhập lý do thay đổi trước khi lưu."; S.msgBad = true; renderEditor(); return; }
    const roleChanged = norm(S.roleKey) !== norm(S.view.roleKey);
    if (roleChanged && !window.confirm("Đổi vai trò sẽ thay đổi toàn bộ quyền nền của nhân sự. Tiếp tục?")) return;
    const body = { roleKey: S.roleKey, grants: S.pending.map(g => ({ permission: g.permission, projectId: g.projectId })), reason: reason, version: S.view.version };
    if (roleChanged) body.confirmRoleChange = true;
    const my = ++S.seq;
    S.busy = true; S.msg = ""; S.msgBad = false;
    renderEditor();
    api(base() + "/users/" + encodeURIComponent(S.userId) + "/business-access", { method: "PUT", body: JSON.stringify(body) }).then(() => {
      if (my !== S.seq) return;
      S.busy = false; S.msg = "Đã lưu quyền bổ sung."; S.msgBad = false;
      loadView(S.userId, true);
    }).catch(err => {
      if (my !== S.seq) return;
      S.busy = false; S.msg = errorText(err); S.msgBad = true;
      renderEditor();
    });
  }

  function activate() {
    if (!mount()) return;
    if (S.catalog) { if (!S.users.length && !S.busy) loadUsers(S.page); return; }
    if (S.loadingCatalog) return;
    const my = ++S.seq;
    S.loadingCatalog = true; S.busy = true;
    renderEditor();
    api(base() + "/business-access/catalog", { method: "GET" }).then(c => {
      if (my !== S.seq || !canView()) return;
      S.loadingCatalog = false; S.busy = false;
      S.catalog = c && typeof c === "object" ? c : null;
      renderUsers(); renderEditor();
      loadUsers(1);
    }).catch(err => {
      if (my !== S.seq || !canView()) return;
      S.loadingCatalog = false; S.busy = false; S.msg = errorText(err); S.msgBad = true;
      renderEditor();
    });
  }

  function mount() {
    const v = viewEl();
    const nav = v ? v.querySelector("nav.user-admin-tabs") : null;
    if (!v || !nav) return false;
    if (!canView()) { teardown(); return false; }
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
    if (!sec.dataset.buaBuilt) { build(sec); sec.dataset.buaBuilt = "1"; renderUsers(); renderEditor(); }
    return true;
  }

  function teardown() {
    S.seq += 1; S.useq += 1;
    S.view = null; S.users = []; S.userId = ""; S.personName = ""; S.projectId = "";
    S.pending = []; S.reason = ""; S.roleKey = ""; S.msg = ""; S.busy = false;
    const v = viewEl();
    if (!v) return;
    const navEl = v.querySelector("nav.user-admin-tabs");
    const btn = navEl ? navEl.querySelector(`[data-user-admin-tab="${TAB}"]`) : null;
    if (btn) btn.remove();
    const sec = section();
    if (sec) sec.remove();
  }

  function schedule() {
    if (S.scheduled) return;
    S.scheduled = true;
    const run = () => { S.scheduled = false; mount(); };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
    else window.setTimeout(run, 16);
  }

  document.addEventListener("click", ev => {
    const t = ev.target;
    const btn = t && t.closest ? t.closest(`[data-user-admin-tab="${TAB}"]`) : null;
    if (!btn) return;
    if (typeof switchUserAdminTab === "function") switchUserAdminTab(TAB);
    schedule();
    activate();
  }, true);
  window.addEventListener("hashchange", () => {
    S.seq += 1; S.useq += 1; S.busy = false; S.loadingCatalog = false;
    schedule();
  });

  const shell = document.getElementById("appShell") || document.body;
  if (shell && typeof MutationObserver === "function") {
    new MutationObserver(() => {
      const v = viewEl();
      const nav = v ? v.querySelector("nav.user-admin-tabs") : null;
      if (!nav) return;
      const sec = section(), btn = v.querySelector(`[data-user-admin-tab="${TAB}"]`);
      if ((!sec || !btn) && canView()) schedule();
      else if ((sec || btn) && !canView()) schedule();
    }).observe(shell, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", schedule);
  else schedule();
})();