/* project-hub-v3.js — tăng cường menu chi tiết dự án cho giao diện v3 (chỉ desktop).
   ==========================================================================
   Vì sao có file này: app.js tự dựng #mobileProjectHub (renderMobileProjectHub,
   app.js:2626-2692) và ghi lại innerHTML mỗi lần đổi nhóm/tab, nên mọi thứ
   "động" (nền trượt của segmented control, badge đếm tab phụ, hiệu ứng xuất
   hiện) phải do một lớp phụ trách riêng, không sửa app.js.

   Phạm vi:
   · Chỉ chạy khi html KHÔNG có .ui-classic và CÓ .v3 + .v3-desktop (≥933px,
     shell-v3.js:11). Mobile ≤932px giữ nguyên 100% hành vi cũ.
   · Không đổi nhãn, thứ tự, quyền, không bắt sự kiện click: điều hướng vẫn do
     app.js (activateProjectHubGroup/switchDetailTab, phím mũi tên vẫn chạy).

   Việc làm:
   1. Chèn .ph3-indicator vào hàng nhóm (chỉ khi thiếu) rồi đo nút đang chọn,
      đặt width/height + translate3d → CSS lo animation 280ms.
   2. Gắn badge .ph3-count = số tab phụ hiển thị thật của từng nhóm, lấy từ
      window.getMobileProjectSections() (hàm top-level của app.js, đã lọc
      quyền) — không tự đoán quyền.
   3. Gắn cờ --ph3-i cho tab phụ để CSS chạy stagger khi nhóm đổi (nút mới do
      app.js render lại nên animation tự chạy).
   4. Icon: giữ svg app.js đã render; chỉ bổ sung khi thiếu, dùng
      window.tkdaIconV3(name) nếu Worker icon đã nạp (icons-v3.js).

   Chống vòng lặp observer: cờ state.writing bọc mọi lần ta sửa DOM, callback
   MutationObserver bỏ qua bản ghi chỉ gồm indicator của chính ta, và mọi lần
   đo đều gộp vào 1 khung hình bằng requestAnimationFrame.
   ========================================================================== */
(function () {
  "use strict";

  var root = document.documentElement;
  var HUB_ID = "mobileProjectHub";
  var IND_CLASS = "ph3-indicator";
  var COUNT_CLASS = "ph3-count";
  var HUB_V3_CLASS = "hub-v3";
  var DESKTOP = window.matchMedia("(min-width: 933px)");

  // Tên icon gợi ý cho bộ icon v3; thử lần lượt, dừng ở tên đầu tiên có kết quả.
  var GROUP_ICONS = {
    overview: ["overview", "home", "dashboard", "layout"],
    execution: ["tasks", "clipboard-check", "check-square", "list-checks"],
    resources: ["users", "briefcase", "wallet", "coins"],
  };

  var state = {
    hub: null,
    observer: null,
    resize: null,
    rootObserver: null,
    writing: false,
    raf: 0,
    retry: 0,
  };

  function isClassic() {
    return root.classList.contains("ui-classic");
  }

  function isDesktopV3() {
    return !isClassic() && root.classList.contains("v3") && root.classList.contains("v3-desktop") && DESKTOP.matches;
  }

  /* Gộp nhiều yêu cầu đo vào một khung hình. */
  function schedule() {
    if (state.raf) return;
    state.raf = window.requestAnimationFrame(function () {
      state.raf = 0;
      try {
        measure();
      } catch (error) {
        // Lỗi đo không được làm sập app.js; chỉ bỏ qua khung hình này.
        if (window.console && console.warn) console.warn("[hub-v3] bỏ qua lần đo:", error && error.message);
      }
    });
  }

  /* Bọc các lần ta sửa DOM để MutationObserver không coi đó là thay đổi của app.js. */
  function safeWrite(fn) {
    state.writing = true;
    try {
      fn();
    } finally {
      window.queueMicrotask(function () {
        state.writing = false;
      });
    }
  }

  function ensureHub() {
    var hub = document.getElementById(HUB_ID);
    if (!hub) return null;
    if (hub === state.hub && state.observer) return hub;
    detachHub();
    state.hub = hub;
    state.observer = new MutationObserver(onHubMutated);
    // app.js render lại innerHTML của 2 <nav>; aria-selected/class đổi khi chọn nhóm.
    state.observer.observe(hub, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "aria-selected"],
    });
    if (window.ResizeObserver) {
      state.resize = new ResizeObserver(schedule);
      state.resize.observe(hub);
      var groups = hub.querySelector(".project-hub__groups");
      if (groups) state.resize.observe(groups);
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule).catch(function () {});
    return hub;
  }

  function detachHub() {
    if (state.observer) state.observer.disconnect();
    if (state.resize) state.resize.disconnect();
    if (state.hub) state.hub.removeEventListener("scroll", schedule, true);
    state.observer = null;
    state.resize = null;
    state.hub = null;
  }

  function onHubMutated(records) {
    if (state.writing) return;
    // Bản ghi chỉ chứa indicator do chính ta vừa chèn → không cần đo lại.
    var selfOnly = records.length > 0 && records.every(function (record) {
      if (record.type !== "childList") return false;
      var nodes = [].concat(
        [].slice.call(record.addedNodes || []),
        [].slice.call(record.removedNodes || []),
      );
      if (!nodes.length) return false;
      return nodes.every(function (node) {
        return node.nodeType === 1 && node.classList && node.classList.contains(IND_CLASS);
      });
    });
    if (selfOnly) return;
    schedule();
  }

  /* Số tab phụ hiển thị thật của từng nhóm (đã lọc quyền bởi app.js). */
  function groupCounts() {
    var sections = null;
    try {
      if (typeof window.getMobileProjectSections === "function") sections = window.getMobileProjectSections();
    } catch (error) {
      sections = null;
    }
    var counts = {};
    if (Array.isArray(sections) && sections.length) {
      sections.forEach(function (item) {
        if (!item || !item.group) return;
        counts[item.group] = (counts[item.group] || 0) + 1;
      });
      return counts;
    }
    // Dự phòng khi không đọc được hàm của app.js: chỉ biết nhóm đang mở.
    var host = state.hub && state.hub.querySelector(".project-hub__sections");
    var activeGroup = state.hub && state.hub.querySelector('.project-hub__groups > [aria-selected="true"]');
    if (host && activeGroup) {
      counts[activeGroup.dataset.mobileProjectGroup] = host.querySelectorAll("[data-mobile-project-tab]").length;
    }
    return counts;
  }

  function applyCounts(hub, counts) {
    var buttons = hub.querySelectorAll(".project-hub__groups > [data-mobile-project-group]");
    Array.prototype.forEach.call(buttons, function (button) {
      var key = button.dataset.mobileProjectGroup;
      var total = counts[key] || 0;
      var badge = button.querySelector("." + COUNT_CLASS);
      if (!total) {
        if (badge) badge.remove();
        return;
      }
      if (!badge) {
        badge = document.createElement("b");
        badge.className = COUNT_CLASS;
        badge.setAttribute("aria-hidden", "true");
        // app.js lấy nhãn bằng querySelector(":scope > span") nên badge phải là <b> ở cuối.
        button.appendChild(badge);
      }
      var text = String(total);
      if (badge.textContent !== text) badge.textContent = text;
      var title = total + " tab phụ";
      if (badge.title !== title) badge.title = title;
    });
  }

  /* Icon chỉ bổ sung khi nút chưa có svg (app.js đã render iconSvg sẵn). */
  function applyIcons(hub) {
    var iconFn = window.tkdaIconV3;
    if (typeof iconFn !== "function") return;
    var groups = hub.querySelectorAll(".project-hub__groups > [data-mobile-project-group]");
    Array.prototype.forEach.call(groups, function (button) {
      if (button.querySelector("svg")) return;
      var names = GROUP_ICONS[button.dataset.mobileProjectGroup] || [];
      var markup = "";
      for (var i = 0; i < names.length && !markup; i += 1) {
        try {
          var value = iconFn(names[i]);
          if (typeof value === "string" && value.indexOf("<svg") !== -1) markup = value;
        } catch (error) {
          markup = "";
        }
      }
      if (!markup) return;
      var box = document.createElement("span");
      box.className = "ph3-ico";
      box.setAttribute("aria-hidden", "true");
      box.innerHTML = markup; // markup do bộ icon nội bộ (icons-v3.js) sinh ra, không phải dữ liệu người dùng.
      button.insertBefore(box, button.firstChild);
    });
  }

  /* Đặt nền trượt trùng khít nút đang chọn. */
  function placeIndicator(hub) {
    var host = hub.querySelector(".project-hub__groups");
    if (!host) return;
    var indicator = host.querySelector("." + IND_CLASS);
    if (!indicator) {
      safeWrite(function () {
        indicator = document.createElement("span");
        indicator.className = IND_CLASS;
        indicator.setAttribute("aria-hidden", "true");
        host.appendChild(indicator);
      });
      if (!indicator) return;
    }
    var active = host.querySelector(':scope > [aria-selected="true"]')
      || host.querySelector(":scope > button.active");
    if (!active) {
      indicator.style.opacity = "0";
      return;
    }
    var hostRect = host.getBoundingClientRect();
    var activeRect = active.getBoundingClientRect();
    // Toạ độ tương đối gốc nội dung (đã cộng phần đã cuộn) để indicator trôi theo hàng khi cuộn.
    var x = activeRect.left - hostRect.left - host.clientLeft + host.scrollLeft;
    var y = activeRect.top - hostRect.top - host.clientTop + host.scrollTop;
    indicator.style.width = activeRect.width + "px";
    indicator.style.height = activeRect.height + "px";
    indicator.style.transform = "translate3d(" + x + "px," + y + "px,0)";
    if (!indicator.classList.contains("is-ready")) {
      window.requestAnimationFrame(function () {
        indicator.classList.add("is-ready");
      });
    }
  }

  /* Tab phụ: gắn bậc trễ để CSS chạy stagger khi nhóm vừa đổi. */
  function markSections(hub) {
    var host = hub.querySelector("#projectHubSections") || hub.querySelector(".project-hub__sections");
    if (!host) return;
    var buttons = host.querySelectorAll(":scope > button");
    Array.prototype.forEach.call(buttons, function (button, index) {
      if (button.dataset.ph3In === "1") return;
      button.dataset.ph3In = "1";
      button.style.setProperty("--ph3-i", String(Math.min(index, 8)));
      button.classList.add("ph3-in");
    });
  }

  function measure() {
    if (!isDesktopV3()) {
      cleanup();
      return;
    }
    var hub = ensureHub();
    if (!hub) return;
    // Hub đang ẩn (view khác) → chưa đo được; sẽ đo lại khi app.js bỏ .is-hidden.
    if (hub.classList.contains("is-hidden") || !hub.getBoundingClientRect().width) return;
    hub.classList.add(HUB_V3_CLASS);
    if (state.observer && state.hub && !state.boundScroll) {
      // Cuộn ngang hàng nhóm/tab: indicator trôi theo nội dung nên chỉ cần đo lại.
      state.hub.addEventListener("scroll", schedule, true);
      state.boundScroll = true;
    }
    var counts = groupCounts();
    safeWrite(function () {
      applyCounts(hub, counts);
      applyIcons(hub);
      placeIndicator(hub);
      markSections(hub);
    });
  }

  /* Rời desktop / sang giao diện cũ: trả DOM về đúng như app.js render. */
  function cleanup() {
    var hub = state.hub;
    state.boundScroll = false;
    if (!hub) return;
    hub.classList.remove(HUB_V3_CLASS);
    var indicator = hub.querySelector("." + IND_CLASS);
    if (indicator) indicator.remove();
    var badges = hub.querySelectorAll("." + COUNT_CLASS);
    Array.prototype.forEach.call(badges, function (badge) { badge.remove(); });
    var marked = hub.querySelectorAll(".ph3-in");
    Array.prototype.forEach.call(marked, function (button) {
      button.classList.remove("ph3-in");
      delete button.dataset.ph3In;
      button.style.removeProperty("--ph3-i");
    });
    hub.querySelectorAll(".ph3-ico").forEach(function (box) { box.remove(); });
  }

  function watchRoot() {
    if (state.rootObserver || !window.MutationObserver) return;
    state.rootObserver = new MutationObserver(function () {
      if (isClassic()) {
        cleanup();
        detachHub();
        return;
      }
      schedule();
    });
    state.rootObserver.observe(root, { attributes: true, attributeFilter: ["class"] });
  }

  /* app.js dựng hub trong bootstrap (chạy sau khi DOM sẵn) → thử lại vài nhịp đầu. */
  function waitForHub(attempt) {
    if (isClassic()) return;
    if (document.getElementById(HUB_ID)) {
      schedule();
      return;
    }
    if (attempt > 60) return;
    state.retry = window.setTimeout(function () { waitForHub(attempt + 1); }, 250);
  }

  function start() {
    if (isClassic()) return; // giao diện cũ: không nạp hiệu ứng (yêu cầu f)
    watchRoot();
    if (DESKTOP.addEventListener) DESKTOP.addEventListener("change", schedule);
    else if (DESKTOP.addListener) DESKTOP.addListener(schedule);
    window.addEventListener("resize", schedule, { passive: true });
    window.addEventListener("hashchange", schedule);
    // Route pathname không đổi hash: app phát qlda:routechange sau khi hub được vẽ lại.
    window.addEventListener("qlda:routechange", schedule);
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () { waitForHub(0); });
    } else {
      waitForHub(0);
    }
    // Trang đã render xong mà hub còn ẩn → vẫn giữ hàm sẵn sàng cho lần mở dự án.
    schedule();
  }

  state.boundScroll = false;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }

  // Công cụ gỡ lỗi/kiểm thử: đo lại thủ công.
  window.ProjectHubV3 = { refresh: schedule, cleanup: cleanup };
})();