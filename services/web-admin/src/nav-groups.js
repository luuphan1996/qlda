/* Gom menu chính còn 5 mục: Hôm nay · Dự án · Việc & duyệt · Tài liệu · Quản trị (phương án UAT 29/10, Đợt 2).
   - Chỉ sắp xếp/gom DOM; KHÔNG đổi route, KHÔNG quyết định quyền.
   - Quyền vẫn do app.js bật/tắt class "is-hidden" trên từng mục (có chỗ chạy bất đồng bộ),
     nên file này quan sát .nav-list và tính lại sau mỗi thay đổi.
   - Nạp SAU app.js. */
(function () {
  "use strict";
  var ADMIN_VIEWS = ["users", "assets", "settings", "report-templates", "attendance-export"];
  var PROJECT_SUB_VIEWS = ["plan-builder"];
  var STORE_KEY = "tkda.nav.adminOpen";
  var RENAME = { management: "Dự án", handbook: "Tài liệu" };
  // Icon Lucide ở giao diện mới (tkdaIconV3 trả "" khi classic → dùng SVG bánh răng cũ).
  var GEAR_V3 = typeof window.tkdaIconV3 === "function" ? window.tkdaIconV3("settings", { size: 18 }) : "";
  var CARET_V3 = typeof window.tkdaIconV3 === "function" ? window.tkdaIconV3("chevron-down", { size: 14 }) : "";
  var GEAR = GEAR_V3 || '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
  var CARET = CARET_V3 || "▾";

  var busy = false;
  var userToggled = null; // null = theo localStorage/route

  function item(list, view) { return list.querySelector('.nav-item[data-view="' + view + '"]'); }
  function visible(el) { return !!el && !el.classList.contains("is-hidden"); }
  function readOpen() { try { return localStorage.getItem(STORE_KEY) === "1"; } catch (e) { return false; } }
  function writeOpen(v) { try { localStorage.setItem(STORE_KEY, v ? "1" : "0"); } catch (e) { /* bỏ qua */ } }

  // Đi tới mục menu: giữ nguyên cách cũ khi href là hash; nếu app đổi href sang
  // pathname thì để chính app điều hướng (không tự ghép URL ở đây).
  function go(el) {
    var href = el.getAttribute("href") || "";
    if (href.charAt(0) === "#") { window.location.hash = href; return; }
    el.click();
  }

  function ensureHeader(list) {
    var head = list.querySelector(".nav-group-toggle[data-nav-group=admin]");
    if (head) return head;
    head = document.createElement("button");
    head.type = "button";
    head.className = "nav-item nav-group-toggle";
    head.dataset.navGroup = "admin";
    head.dataset.tooltip = "Quản trị";
    head.setAttribute("aria-expanded", "false");
    head.setAttribute("aria-controls", "navGroupAdmin");
    head.innerHTML = '<span class="nav-icon" aria-hidden="true">' + GEAR + '</span><span class="nav-label">Quản trị</span><span class="nav-group-caret" aria-hidden="true">' + CARET + '</span>';
    head.addEventListener("click", function () {
      var open = head.getAttribute("aria-expanded") !== "true";
      userToggled = open;
      writeOpen(open);
      // Thanh bên thu nhỏ chỉ còn icon, hoặc khung v3 (menu ngang): bấm "Quản trị" thì mở mục đầu tiên được phép;
      // các mục con hiện ở cột ngữ cảnh bên trái.
      var shell = document.querySelector(".app-shell");
      if (shell && (shell.classList.contains("sidebar-collapsed") || document.documentElement.classList.contains("v3-desktop"))) {
        var first = ADMIN_VIEWS.map(function (v) { return item(list, v); }).filter(visible)[0];
        if (first) { go(first); return; }
      }
      apply();
    });
    var group = document.createElement("div");
    group.className = "nav-group";
    group.id = "navGroupAdmin";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Quản trị");
    list.appendChild(head);
    list.appendChild(group);
    return head;
  }

  function apply() {
    var list = document.querySelector(".nav-list");
    if (!list || busy) return;
    busy = true;
    try {
      // 1. Nhãn ngắn.
      Object.keys(RENAME).forEach(function (view) {
        var el = item(list, view);
        var label = el && el.querySelector(".nav-label");
        if (label && label.textContent !== RENAME[view]) label.textContent = RENAME[view];
        if (el && el.dataset.tooltip !== RENAME[view]) el.dataset.tooltip = RENAME[view];
      });

      // 2. Thứ tự cấp 1: Hôm nay · Dự án (+ Lập kế hoạch) · Việc & duyệt · Tài liệu · Quản trị.
      var order = ["summary", "management"].concat(PROJECT_SUB_VIEWS, ["work-items", "handbook"]);
      var anchor = null;
      order.forEach(function (view) {
        var el = item(list, view);
        if (!el) return;
        var next = anchor ? anchor.nextSibling : list.firstChild;
        if (el !== next) list.insertBefore(el, next);
        anchor = el;
      });
      PROJECT_SUB_VIEWS.forEach(function (view) {
        var el = item(list, view);
        if (el) el.classList.add("nav-sub");
      });

      // 3. Nhóm Quản trị.
      var head = ensureHeader(list);
      var group = list.querySelector("#navGroupAdmin");
      if (head.previousSibling !== anchor && anchor) list.insertBefore(head, anchor.nextSibling);
      if (head.nextSibling !== group) list.insertBefore(group, head.nextSibling);
      var admins = ADMIN_VIEWS.map(function (v) { return item(list, v); }).filter(Boolean);
      admins.forEach(function (el) {
        if (el.parentNode !== group) group.appendChild(el);
        el.classList.add("nav-sub");
      });
      var allowed = admins.filter(visible);
      var activeInside = allowed.some(function (el) { return el.classList.contains("active"); });
      var open = activeInside || (userToggled !== null ? userToggled : readOpen());
      head.classList.toggle("is-hidden", allowed.length === 0);
      group.classList.toggle("is-hidden", allowed.length === 0 || !open);
      head.classList.toggle("has-active-child", activeInside);
      head.setAttribute("aria-expanded", open ? "true" : "false");

      // 4. Mục khác (nếu sau này app thêm) giữ trước nhóm Quản trị để không lọt vào cuối.
      Array.prototype.slice.call(list.children).forEach(function (el) {
        if (el === head || el === group) return;
        if (el.compareDocumentPosition(head) & Node.DOCUMENT_POSITION_PRECEDING) list.insertBefore(el, head);
      });
    } finally {
      // apply() idempotent: lần chạy kế tiếp do mutation của chính nó không đổi gì thêm.
      busy = false;
    }
  }

  function start() {
    var list = document.querySelector(".nav-list");
    if (!list) return;
    apply();
    var pending = false;
    new MutationObserver(function () {
      if (busy || pending) return;
      pending = true;
      requestAnimationFrame(function () { pending = false; apply(); });
    }).observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    // Đổi route (hash cũ hoặc pathname: app phát qlda:routechange) → mở lại nhóm theo route.
    var onRoute = function () { userToggled = null; setTimeout(apply, 0); };
    window.addEventListener("hashchange", onRoute);
    window.addEventListener("qlda:routechange", onRoute);
  }

  window.NavGroups = { apply: apply };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
