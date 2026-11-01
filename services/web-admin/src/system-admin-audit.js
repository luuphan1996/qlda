/* Nhật ký hệ thống (chỉ đọc) cho Admin hệ thống.
 * Dùng API audit toàn cục /api/projects/audit-logs, không cần quyền dự án.
 * Chỉ tải khi: system-admin + route #/settings + panel đang mở. */
(function () {
  "use strict";

  const LIMIT = 20;
  const ROLE_LABELS = {
    "system-admin": "Admin hệ thống", "project-admin": "Admin dự án", "project-manager": "Quản lý dự án",
    "department-leadership": "Lãnh đạo phòng", "project-member": "Thành viên dự án",
    "project-leader": "Leader dự án", "project-support": "Support dự án",
  };
  const ACTION_LABELS = {
    create: "Tạo mới", update: "Cập nhật", delete: "Xóa", login: "Đăng nhập", logout: "Đăng xuất",
    restore: "Phục hồi", export: "Xuất dữ liệu", import: "Nhập dữ liệu",
  };
  const state = { seq: 0, offset: 0, total: 0, hasMore: false, loading: false, error: "" };
  const isAdmin = () => typeof isSystemAdmin === "function" && isSystemAdmin();
  const sessionKey = () => `${session?.user?.id || ""}:${session?.user?.roleKey || ""}`;
  const onSettingsRoute = () => /^#\/settings\/?$/.test(String(location.hash || ""));
  const roleLabel = (role) => ROLE_LABELS[role] || role || "—";
  const actionLabel = (action) => {
    const raw = String(action || "");
    return raw ? (ACTION_LABELS[raw.split(/[.:/]/).pop()] || raw) : "—";
  };
  const entityLabel = (item) => String(item?.entityName || "").trim() || String(item?.entityType || "").trim() || "—";
  const formatTime = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("vi-VN", { hour12: false });
  };

  function buildPanel() {
    const details = document.createElement("details");
    details.id = "systemAdminAudit";
    details.className = "system-settings-shell";
    details.style.marginTop = "16px";
    details.innerHTML = `
      <summary>Nhật ký hệ thống <span class="muted-text">chỉ đọc</span></summary>
      <div class="panel-heading">
        <div>
          <p class="eyebrow">Truy vết toàn hệ thống</p>
          <h3>Nhật ký hệ thống</h3>
          <p class="panel-description">Hoạt động gần nhất trên toàn hệ thống, không phụ thuộc quyền truy cập dự án.</p>
        </div>
        <div class="panel-actions">
          <button class="ghost-button" id="systemAdminAuditRefresh" type="button">Làm mới</button>
        </div>
      </div>
      <p class="muted-text" id="systemAdminAuditStatus" role="status" aria-live="polite"></p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th scope="col">Thời gian</th><th scope="col">Người thực hiện</th><th scope="col">Vai trò</th><th scope="col">Hành động</th><th scope="col">Đối tượng</th></tr>
          </thead>
          <tbody id="systemAdminAuditBody"></tbody>
        </table>
      </div>
      <div class="table-pager">
        <span class="muted-text" id="systemAdminAuditTotal"></span>
        <div class="table-pager-nav">
          <button class="small-button" id="systemAdminAuditPrev" type="button">Trang trước</button><button class="small-button" id="systemAdminAuditNext" type="button">Trang sau</button>
        </div>
      </div>`;
    return details;
  }

  function setText(id, value) { const node = document.getElementById(id); if (node) node.textContent = value; }

  function renderRows(items) {
    const body = document.getElementById("systemAdminAuditBody");
    if (!body) return;
    body.replaceChildren();
    if (!items.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 5;
      td.textContent = state.loading ? "Đang tải nhật ký…" : (state.error ? "Không tải được dữ liệu nhật ký." : "Chưa có bản ghi nhật ký.");
      tr.appendChild(td);
      body.appendChild(tr);
    } else {
      items.forEach((item) => {
        const tr = document.createElement("tr");
        [formatTime(item?.createdAt), item?.actorName || "—", roleLabel(item?.actorRole), actionLabel(item?.action), entityLabel(item)]
          .forEach((text) => {
            const td = document.createElement("td");
            td.textContent = text;
            tr.appendChild(td);
          });
        body.appendChild(tr);
      });
    }
    setText("systemAdminAuditTotal", state.total ? `Tổng ${state.total} bản ghi` : "");
    setText("systemAdminAuditStatus", state.error || (state.loading ? "Đang tải nhật ký…" : ""));
    const prev = document.getElementById("systemAdminAuditPrev");
    const next = document.getElementById("systemAdminAuditNext");
    if (prev) prev.disabled = state.loading || state.offset <= 0;
    if (next) next.disabled = state.loading || !state.hasMore;
  }

  async function load(offset) {
    const details = document.getElementById("systemAdminAudit");
    if (!details || !details.open || !isAdmin() || !onSettingsRoute() || state.loading) return;
    const key = sessionKey();
    const seq = ++state.seq;
    const nextOffset = Math.max(0, Number(offset) || 0);
    state.loading = true;
    state.error = "";
    renderRows([]);
    try {
      const params = new URLSearchParams({ envelope: "1", limit: String(LIMIT), offset: String(nextOffset) });
      const payload = await requestJson(`${API_BASE_URL}/audit-logs?${params.toString()}`);
      if (seq !== state.seq || key !== sessionKey() || !isAdmin()) return;
      const items = Array.isArray(payload) ? payload : (Array.isArray(payload?.items) ? payload.items : []);
      const total = Number(payload?.total);
      state.total = Number.isFinite(total) ? Math.max(0, total) : items.length;
      state.offset = Number.isFinite(Number(payload?.offset)) ? Math.max(0, Number(payload.offset)) : nextOffset;
      state.hasMore = Boolean(payload?.hasMore);
      state.loading = false;
      renderRows(items);
    } catch (error) {
      if (seq !== state.seq || key !== sessionKey() || !isAdmin()) return;
      state.loading = false;
      state.total = 0;
      state.hasMore = false;
      state.error = "Không tải được nhật ký hệ thống. Vui lòng thử lại.";
      renderRows([]);
    }
  }

  function wire(details) {
    details.addEventListener("toggle", () => {
      if (details.open) load(state.offset);
    });
    details.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button || !details.contains(button)) return;
      if (button.id === "systemAdminAuditRefresh") load(state.offset);
      else if (button.id === "systemAdminAuditPrev") load(Math.max(0, state.offset - LIMIT));
      else if (button.id === "systemAdminAuditNext") load(state.offset + LIMIT);
    });
  }

  function mount() {
    const host = document.getElementById("systemSettingsView");
    if (!host) return;
    const existing = document.getElementById("systemAdminAudit");
    if (!isAdmin()) {
      // Đăng xuất hoặc đổi vai trò: bỏ panel, dữ liệu cũ và vô hiệu phản hồi đang chờ.
      if (existing) existing.remove();
      state.seq += 1;
      Object.assign(state, { offset: 0, total: 0, hasMore: false, loading: false, error: "" });
      return;
    }
    if (existing) return;
    const panel = buildPanel();
    host.appendChild(panel);
    wire(panel);
  }

  let scheduled = false;
  function scheduleMount() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      mount();
    });
  }

  function start() {
    mount();
    window.addEventListener("hashchange", scheduleMount);
    const shell = document.getElementById("appShell") || document.body;
    // Chỉ quan sát cấu trúc; mount() không ghi DOM khi panel đã có nên observer không lặp.
    new MutationObserver(() => {
      if (document.getElementById("systemSettingsView")) scheduleMount();
    }).observe(shell, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();