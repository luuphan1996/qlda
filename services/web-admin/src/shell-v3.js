/* Khung giao diện v3 — "Bảng khởi hành" (sáng).
   - Desktop (≥ 933px): thanh điều hướng ngang trên cùng (chính là .sidebar được trình bày lại),
     cột ngữ cảnh bên trái (#v3Rail) đổi theo khu chức năng, nội dung bên phải.
   - Cột ngữ cảnh CHỈ phản chiếu nút/liên kết đã có và đang hiển thị trong ứng dụng
     (bấm = bấm vào nút gốc), cùng danh sách dự án mà API đã trả cho người dùng.
     Không tự quyết định quyền, không gọi API, không đổi route.
   - Chuyển động: một lần cho mỗi điều hướng thật (pathname+search+hash), chạy WAAPI trên
     topbar/section của .workspace; không animate bảng/panel nên dòng async không nháy.
   Nạp SAU app.js và nav-groups.js. */
(function () {
  "use strict";
  var DESKTOP = window.matchMedia("(min-width: 933px)");
  var root = document.documentElement;
  var RAIL_KEY = "tkda.v3.railCollapsed";   // '1' = đã thu gọn
  var shell, rail, railBody, railToggle, clock, actionsHome, moved = [];
  var renderPending = false, lastKey = "";

  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function shown(el) { return !!el && !el.classList.contains("is-hidden") && !el.hidden && el.getClientRects().length > 0; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  /* ---- Thu gọn cột dự án -------------------------------------------------------
     Chỉ đổi cách TRÌNH BÀY cột ngữ cảnh: không đổi route, không đổi quyền.
     Trạng thái lưu localStorage; phím "[" bật/tắt như một lối tắt tiện dụng. */
  function icon(name) {
    if (typeof window.tkdaIconV3 === "function") {
      var s = "";
      try { s = window.tkdaIconV3(name, { size: 18 }); } catch (e) { s = ""; }
      if (s) return s;
    }
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>' +
      (name === "panel-left-open" ? '<path d="m14 9 3 3-3 3"/>' : '<path d="m16 15-3-3 3-3"/>') + "</svg>";
  }

  function storedCollapsed() {
    try { return localStorage.getItem(RAIL_KEY) === "1"; } catch (e) { return false; }
  }

  function setRailCollapsed(v, save) {
    var collapsed = !!v;
    root.classList.toggle("v3-rail-collapsed", collapsed);
    if (railToggle) {
      var label = collapsed ? "Mở rộng danh sách dự án" : "Thu gọn danh sách dự án";
      railToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
      railToggle.setAttribute("aria-label", label);
      railToggle.title = label + " ( [ )";
      railToggle.innerHTML = icon(collapsed ? "panel-left-open" : "panel-left-close");
    }
    if (save) { try { localStorage.setItem(RAIL_KEY, collapsed ? "1" : "0"); } catch (e) { /* chế độ riêng tư */ } }
  }

  function toggleRail() { setRailCollapsed(!root.classList.contains("v3-rail-collapsed"), true); }

  function isTyping(el) {
    if (!el || el.nodeType !== 1) return false;
    if (/^(INPUT|TEXTAREA|SELECT|OPTION)$/.test(el.tagName)) return true;
    if (el.isContentEditable) return true;
    return !!el.closest('[contenteditable=""], [contenteditable="true"]');
  }

  function onKey(e) {
    if (e.key !== "[" || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (isTyping(e.target)) return;
    var open = $(".app-modal-overlay:not(.is-hidden)");
    if (open && !open.contains(e.target)) return;   // đang mở hộp thoại thì nhường phím
    e.preventDefault();
    toggleRail();
  }

  /* Chữ viết tắt 2 ký tự cho huy hiệu khi thu gọn: "Cải tạo trụ sở" → "CT". */
  function initials(name) {
    var plain = String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
    var words = plain.split(/[^0-9A-Za-zÀ-ỹ]+/).filter(function (w) { return w && !/^(du|an|va|of|the)$/i.test(w); });
    if (!words.length) return "DA";
    var first = words[0].charAt(0);
    var second = words.length > 1 ? words[1].charAt(0) : words[0].charAt(1);
    return (first + (second || "")).toUpperCase();
  }

  /* ---- Đọc route ----------------------------------------------------------------
     App (app.js) là nơi quyết định route: dự án có thể nằm trên pathname theo MÃ
     (/qlda/MA-DA) hoặc hash cũ (#/qlda/<uuid>). Không tự đoán: ưu tiên getRoute()
     của app, chỉ rơi về đọc hash khi helper chưa có (index nạp app.js trước). */
  function readRoute() {
    var route = null;
    try {
      if (typeof window.getRoute === "function") route = window.getRoute();
      else if (typeof getRoute === "function") route = getRoute();   // khai báo bằng let/const toàn cục
    } catch (e) { route = null; }
    if (route && typeof route === "object" && route.section) {
      return { section: String(route.section), id: route.id == null ? "" : String(route.id), params: route.params || null };
    }
    var hash = location.hash || "#/qlda";
    var m = hash.match(/^#\/([^/?]+)\/?([^?]*)(?:\?(.*))?/) || [];
    var id = m[2] || "";
    try { id = decodeURIComponent(id); } catch (e2) { /* giữ nguyên chuỗi đã có */ }
    var params = null;
    try { params = new URLSearchParams(m[3] || ""); } catch (e3) { params = null; }
    return { section: m[1] || "qlda", id: id, params: params };
  }

  /* Khu chức năng suy ra từ route của app, không suy ra từ hình dạng URL. */
  function areaOf(route) {
    var s = route.section;
    if (s === "qlda") return route.id ? "project" : "projects";
    if (s === "work-items") return "work";
    if (s === "handbook") return "docs";
    if (/^(users|assets|settings|report-templates|attendance-export)$/.test(s)) return "admin";
    if (s === "plan-builder") return "projects";
    return "today";
  }

  function norm(v) { return String(v == null ? "" : v).trim().toLowerCase(); }

  function currentProjectId() {
    try { if (typeof selectedProjectId === "string") return selectedProjectId; } catch (e) { /* app.js chưa nạp */ }
    return "";
  }

  /* route.id có thể là MÃ dự án (chưa chắc trùng UUID). Trả về id của dự án đang mở
     để tô sáng mục trong cột: so id rồi so mã (không phân biệt hoa/thường); không
     resolve được (mã chưa có trong danh sách) thì dùng selectedProjectId nếu còn
     trong phạm vi người dùng thấy. */
  function resolveProjectId(routeId) {
    var all = [];
    try { all = (typeof projects !== "undefined" && Array.isArray(projects)) ? projects : []; } catch (e) { all = []; }
    var rid = norm(routeId), i, p;
    if (rid) {
      for (i = 0; i < all.length; i += 1) {
        p = all[i];
        if (p && (norm(p.id) === rid || norm(p.projectCode || p.code) === rid)) return String(p.id);
      }
    }
    var sid = rid ? norm(currentProjectId()) : "";
    if (sid) {
      for (i = 0; i < all.length; i += 1) {
        p = all[i];
        if (p && norm(p.id) === sid) return String(p.id);
      }
    }
    return rid ? String(routeId) : "";
  }

  /* Liên kết dự án do app sinh (mã trên pathname, hash cũ khi chưa hỗ trợ) — không
     tự ghép URL từ UUID nữa. */
  function projectHref(id) {
    try {
      var fn = typeof window.projectDetailHash === "function" ? window.projectDetailHash
        : (typeof projectDetailHash === "function" ? projectDetailHash : null);
      if (fn) return fn(id, "overview");
    } catch (e) { /* rơi về hash cũ */ }
    return "#/qlda/" + encodeURIComponent(id) + "?tab=overview";
  }

  /* ---- Thanh trên: chuyển các nút tài khoản/thông báo/giao diện sáng-tối lên header khi desktop. */
  function placeActions(desktop) {
    var bar = $(".v3-headbar-actions");
    if (!bar) return;
    if (desktop) {
      if (moved.length) {
        // App có thể chuyển nút theme khi nhận diện lại thiết bị. Đưa đúng node
        // trở về dock, giữ nguyên listener và thứ tự theme/thông báo/tài khoản.
        if (moved.some(function (m) { return m.el.parentNode !== bar; })) {
          moved.forEach(function (m) { bar.appendChild(m.el); });
        }
        return;
      }
      var items = [$("#themeToggleBtn")].concat($$(".topbar-actions > .topbar-pop-wrap"));
      items.forEach(function (el) {
        if (!el) return;
        var mark = document.createComment("v3-slot");
        el.parentNode.insertBefore(mark, el);
        moved.push({ el: el, mark: mark });
        bar.appendChild(el);
      });
    } else {
      moved.forEach(function (m) { if (m.mark.parentNode) m.mark.parentNode.insertBefore(m.el, m.mark); m.mark.remove(); });
      moved = [];
    }
  }

  function buildShell() {
    shell = $("#appShell");
    var sidebar = $(".sidebar", shell);
    if (!shell || !sidebar) return false;
    if (!$(".v3-headbar-actions", sidebar)) {
      var tail = document.createElement("div");
      tail.className = "v3-headbar-tail";
      tail.innerHTML = '<time class="v3-clock" aria-live="off"></time><div class="v3-headbar-actions"></div>';
      sidebar.appendChild(tail);
      clock = $(".v3-clock", tail);
    }
    if (!$("#v3Rail")) {
      rail = document.createElement("aside");
      rail.id = "v3Rail";
      rail.className = "v3-rail";
      rail.setAttribute("aria-label", "Điều hướng theo khu chức năng");
      // Đầu cột (nút thu gọn) đứng ngoài .v3-rail-body vì phần thân được render lại liên tục.
      rail.innerHTML = '<div class="v3-rail-head"><button type="button" class="v3-rail-toggle" id="v3RailToggle" aria-controls="v3RailBody" aria-expanded="true" aria-label="Thu gọn danh sách dự án"></button></div><div class="v3-rail-body" id="v3RailBody"></div>';
      shell.insertBefore(rail, $(".workspace", shell));
    } else rail = $("#v3Rail");
    railBody = $("#v3RailBody", rail) || rail;
    railToggle = $("#v3RailToggle", rail);
    if (railToggle && !railToggle.dataset.v3Bound) {
      railToggle.dataset.v3Bound = "1";
      railToggle.addEventListener("click", toggleRail);
    }
    setRailCollapsed(storedCollapsed(), false);
    return true;
  }

  function tick() {
    if (!clock) return;
    var d = new Date();
    var p = function (n) { return String(n).padStart(2, "0"); };
    var hour = p(d.getHours()) + ":" + p(d.getMinutes());
    var day = p(d.getDate()) + "/" + p(d.getMonth() + 1);
    clock.dateTime = d.toISOString();
    clock.setAttribute("aria-label", hour + ", ngày " + day);
    if (!clock.querySelector(".v3-clock-hour")) {
      // Chỉ dựng cấu trúc một lần; các lần tick cập nhật text, không thay node.
      clock.innerHTML = '<span class="v3-clock-hour" aria-hidden="true"></span><span class="v3-clock-date" aria-hidden="true"><span class="v3-clock-day"></span><small class="v3-clock-caption">Ngày / tháng</small></span>';
    }
    clock.querySelector(".v3-clock-hour").textContent = hour;
    clock.querySelector(".v3-clock-day").textContent = day;
  }

  /* ---- Cột ngữ cảnh -------------------------------------------------------------- */
  function mirrorButtons(title, list, labelOf) {
    if (!list.length) return "";
    var html = '<section class="v3-rail-sec"><h6>' + esc(title) + "</h6>";
    list.forEach(function (el, i) {
      var on = el.classList.contains("active") || el.classList.contains("is-active") || el.getAttribute("aria-selected") === "true";
      var count = el.querySelector(".nav-count, .count, .badge");
      html += '<button type="button" class="v3-rail-item' + (on ? " is-on" : "") + '" data-v3-mirror="' + esc(title) + ":" + i + '"' + (on ? ' aria-current="page"' : "") + ">" +
        '<span class="v3-rail-label">' + esc(labelOf ? labelOf(el) : el.textContent.trim()) + "</span>" +
        (count && count.textContent.trim() ? '<span class="v3-rail-count">' + esc(count.textContent.trim()) + "</span>" : "") + "</button>";
    });
    return html + "</section>";
  }

  function projectList(current) {
    var all = [];
    try { all = (typeof projects !== "undefined" && Array.isArray(projects)) ? projects : []; } catch (e) { all = []; }
    var active = all.filter(function (p) { return p && p.status === "active"; });
    if (!active.length) return "";
    active = active.slice().sort(function (a, b) { return String(a.name || "").localeCompare(String(b.name || ""), "vi"); });
    var html = '<section class="v3-rail-sec v3-rail-projects"><h6>Dự án đang thực hiện <span>' + active.length + "</span></h6>";
    active.forEach(function (p) {
      var pct = Number(p.progress);
      var has = Number.isFinite(pct);
      var on = !!current && (String(p.id) === String(current) || norm(p.projectCode || p.code) === norm(current));
      var name = p.name || p.code || "Dự án";
      var pctTxt = has ? Math.round(pct) + "%" : "—";
      var clampPct = Math.max(0, Math.min(100, has ? pct : 0));
      html += '<a class="v3-rail-item v3-rail-project' + (on ? " is-on" : "") + '" href="' + esc(projectHref(p.id)) + '"' +
        (on ? ' aria-current="page"' : "") + ' title="' + esc(name + (has ? " · " + pctTxt : "")) + '">' +
        '<span class="v3-rail-init" aria-hidden="true"' + (has ? ' style="--v3-p:' + clampPct + '%"' : "") + "><i>" + esc(initials(name)) + "</i></span>" +
        '<span class="v3-rail-label">' + esc(name) + "</span>" +
        '<span class="v3-rail-pct">' + pctTxt + "</span>" +
        (has ? '<span class="v3-rail-bar" aria-hidden="true"><i style="width:' + clampPct + '%"></i></span>' : "") + "</a>";
    });
    return html + "</section>";
  }

  var mirrors = {};
  function render() {
    renderPending = false;
    if (!rail || !DESKTOP.matches) return;
    placeActions(true);
    var route = readRoute();
    var a = areaOf(route);
    var pid = a === "project" ? resolveProjectId(route.id) : "";
    var html = "";
    mirrors = {};
    // test: mặc định là "đang hiển thị"; mục con Quản trị bị ẩn khỏi header nên chỉ xét class is-hidden do app.js/nav-groups.js đặt.
    var add = function (title, nodes, labelOf, test) {
      var visible = nodes.filter(test || shown);
      if (!visible.length) return;
      mirrors[title] = visible;
      html += mirrorButtons(title, visible, labelOf);
    };
    var notHidden = function (el) { return !el.classList.contains("is-hidden") && !el.hidden; };
    if (a === "work") {
      add("Xem", $$("#workInboxView [data-work-view]"));
      add("Lọc nhanh", $$("#workInboxView .work-summary-strip > button"), function (el) {
        var s = el.querySelector("span, small"); var n = el.querySelector("strong");
        return (s ? s.textContent.trim() : el.textContent.trim()) + (n ? " · " + n.textContent.trim() : "");
      });
    } else if (a === "docs") {
      add("Tài liệu", $$("#handbookView .handbook-tab"));
    } else if (a === "admin") {
      add("Quản trị", $$("#navGroupAdmin .nav-item"), function (el) { var l = el.querySelector(".nav-label"); return (l || el).textContent.trim(); }, notHidden);
      if (route.section === "users") add("Tài khoản", $$("#usersView .user-admin-tabs > button"));
    } else if (a === "today") {
      add("Lối tắt", $$(".qlda-command-center .command-actions > button, .qlda-command-center .command-actions > a"));
    }
    if (a !== "admin") html += projectList(pid);
    if (a === "projects") html = projectList("") || html;
    if (!html) html = '<p class="v3-rail-empty">Chưa có mục nào.</p>';
    var key = a + "|" + html;
    if (key === lastKey) return;
    lastKey = key;
    (railBody || rail).innerHTML = html;
  }
  function schedule() { if (!renderPending) { renderPending = true; requestAnimationFrame(render); } }

  function onRailClick(e) {
    var btn = e.target.closest("[data-v3-mirror]");
    if (!btn) return;
    var parts = btn.dataset.v3Mirror.split(":");
    var idx = Number(parts.pop());
    var src = (mirrors[parts.join(":")] || [])[idx];
    if (src && document.contains(src)) { src.click(); setTimeout(schedule, 60); }
  }

  /* ---- Chuyển động khi đổi màn --------------------------------------------------------
     "Một điều hướng một lần chuyển cảnh": khoá theo route thực (pathname+search+hash) nên
     hashchange và qlda:routechange của cùng một lần đi chỉ vẽ một chuyển cảnh. Chỉ làm mờ
     phần khung (topbar + section trực tiếp của .workspace), không đụng bảng/panel/ô: nội dung
     render async sau đó không bị giữ ở opacity 0 rồi nháy. Không dùng class + timeout + ép
     reflow (void offsetWidth) như trước; animation chạy một lần với fill "none". */
  var lastRoute = "";
  var calm = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  function routeKey() { return location.pathname + location.search + location.hash; }
  function enter() {
    var ws = $(".workspace");
    if (!ws) return;
    var key = routeKey();
    if (key === lastRoute) return;   // cùng route: đã chuyển cảnh rồi, không chạy lại
    lastRoute = key;
    if (root.classList.contains("ui-session-pending")) return; // first paint tĩnh, không animate sau lớp loading
    if ((calm && calm.matches) || typeof ws.animate !== "function") return;
    var kids = ws.children;
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      if (!el.classList.contains("topbar") && el.tagName !== "SECTION") continue;
      if (el.classList.contains("is-hidden")) continue;
      el.animate(
        [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }],
        { duration: 320, easing: "cubic-bezier(.2,.7,.3,1)", fill: "none" }
      );
    }
  }

  function applyMode() {
    var d = DESKTOP.matches;
    root.classList.toggle("v3-desktop", d);
    placeActions(d);
    lastKey = "";
    schedule();
  }

  function start() {
  if (document.documentElement.classList.contains("ui-classic")) return;  // đang dùng giao diện cũ (ui-mode.js)
    if (!buildShell()) return;
    // Lưới khung áp lần đầu: chặn transition cột để rail không "trượt" vào khi tải trang.
    // Gỡ ngay sau khi khung đã vẽ xong, không để class rò rỉ.
    root.classList.add("v3-shell-init");
    root.classList.add("v3");
    rail.addEventListener("click", onRailClick);
    document.addEventListener("keydown", onKey);
    applyMode();
    requestAnimationFrame(function () { requestAnimationFrame(function () { root.classList.remove("v3-shell-init"); }); });
    if (DESKTOP.addEventListener) DESKTOP.addEventListener("change", applyMode); else DESKTOP.addListener(applyMode);
    tick(); setInterval(tick, 30000);
    // hashchange chỉ đồng bộ cột: app áp route ở lượt sau nên chưa được animate view cũ.
    // qlda:routechange được app phát SAU applyRoute, mới là mốc chuyển cảnh.
    var onRoute = function () { enter(); schedule(); };
    window.addEventListener("hashchange", schedule);
    window.addEventListener("qlda:routechange", onRoute);
    var obsTarget = $(".workspace") || document.body;
    new MutationObserver(schedule).observe(obsTarget, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "aria-selected", "hidden"] });
    var nav = $(".nav-list");
    if (nav) new MutationObserver(schedule).observe(nav, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    lastRoute = routeKey();   // lần vẽ đầu không phải điều hướng: không chạy chuyển cảnh
  }

  window.ShellV3 = { render: schedule };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
