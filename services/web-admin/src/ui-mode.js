/* Chạy song song 2 giao diện: "Mới" (v3 — Bảng khởi hành) và "Cũ" (giao diện đang dùng trước 30/10/2026).
   - Nạp ĐỒNG BỘ trong <head>, ngay sau các <link> CSS, để tắt CSS giao diện mới trước lần vẽ đầu (không nháy).
   - Lựa chọn lưu ở trình duyệt (localStorage "tkda.uiMode" = "new" | "classic"); đổi nhanh bằng ?ui=classic / ?ui=new.
   - Chỉ đổi phần trình bày: dữ liệu, quyền, route, API như nhau ở cả hai giao diện.
   - Nút chuyển nằm trong menu tài khoản (#userMenu). */
(function () {
  "use strict";
  var KEY = "tkda.uiMode";
  var DEFAULT_MODE = "new";
  var root = document.documentElement;

  function read() {
    try {
      var q = /[?&]ui=(classic|new)\b/.exec(location.search) || /[?&]ui=(classic|new)\b/.exec(location.hash);
      if (q) { localStorage.setItem(KEY, q[1]); return q[1]; }
      var v = localStorage.getItem(KEY);
      return v === "classic" || v === "new" ? v : DEFAULT_MODE;
    } catch (e) { return DEFAULT_MODE; }
  }

  var mode = read();
  root.classList.add(mode === "classic" ? "ui-classic" : "ui-new");
  root.dataset.uiMode = mode;
  if (mode === "classic") {
    var links = document.querySelectorAll('link[data-ui="new"]');
    for (var i = 0; i < links.length; i += 1) links[i].disabled = true;
  }

  function addToggle() {
    var menu = document.getElementById("userMenu");
    if (!menu || document.getElementById("uiModeToggle")) return;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "uiModeToggle";
    btn.className = "user-menu-item";
    btn.setAttribute("role", "menuitem");
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><path d="M9 20V9"/></svg> ' +
      (mode === "classic" ? "Dùng giao diện mới" : "Dùng giao diện cũ");
    btn.addEventListener("click", function () {
      try { localStorage.setItem(KEY, mode === "classic" ? "new" : "classic"); } catch (e) { /* bỏ qua */ }
      // Bỏ ?ui= khỏi địa chỉ để lựa chọn vừa lưu có hiệu lực; giữ nguyên trang (hash) đang xem.
      var strip = function (s) { return s.replace(/([?&])ui=(classic|new)(&|$)/, "$1").replace(/[?&]$/, ""); };
      try { history.replaceState(null, "", location.pathname + strip(location.search) + strip(location.hash)); } catch (e) { /* bỏ qua */ }
      location.reload();
    });
    var logout = document.getElementById("logoutBtn");
    menu.insertBefore(btn, logout && logout.parentNode === menu ? logout : null);
  }

  window.UiMode = { mode: mode, isNew: mode !== "classic" };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addToggle); else addToggle();
})();
