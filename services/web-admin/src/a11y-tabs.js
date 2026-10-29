/* ============================================================================
   QLDA · a11y-tabs.js — Chuẩn hoá ARIA cho các dải tab (pattern APG "tabs")
   ----------------------------------------------------------------------------
   API công khai: window.A11yTabs = { enhance(root), enhanceAll(), containers }
   Áp dụng cho: .project-detail-tabs, .cost-tabs,
                #mobileProjectHub [role="tablist"], .work-inbox-tabs
     · container thiếu role → role="tablist"
     · button con → role="tab"
     · aria-selected theo class active thật của app (.active / .is-active)
     · roving tabindex: 0 cho tab đang chọn, -1 cho tab còn lại
     · ArrowLeft/ArrowRight/Home/End: di chuyển focus + click() (giữ nguyên
       hành vi click của app.js). Container đã có xử lý phím riêng
       (#mobileProjectHub → handleProjectHubKeydown) chỉ được cập nhật
       aria-selected/tabindex, KHÔNG gắn thêm keydown.
     · MutationObserver theo dõi class để đồng bộ aria-selected khi app.js đổi tab.
   ========================================================================== */
(function () {
  'use strict';
  if (window.A11yTabs && window.A11yTabs.__qlda) return;

  var SELECTORS = [
    '.project-detail-tabs',
    '.cost-tabs',
    '#mobileProjectHub [role="tablist"]',
    '.work-inbox-tabs',
  ];
  var CONTAINER_SELECTOR = SELECTORS.join(', ');
  var ACTIVE_CLASSES = ['is-active', 'active'];
  var KEYS = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];

  function isHub(container) {
    return !!(container.closest && container.closest('#mobileProjectHub'));
  }

  function tabsOf(container) {
    var list = container.querySelectorAll(':scope > button, :scope > [role="tab"], :scope > a[role="tab"]');
    var out = [];
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].tagName === 'A' && !list[i].hasAttribute('role')) continue;
      out.push(list[i]);
    }
    return out;
  }

  function hasActiveClass(el) {
    for (var i = 0; i < ACTIVE_CLASSES.length; i += 1) {
      if (el.classList.contains(ACTIVE_CLASSES[i])) return true;
    }
    return false;
  }

  function setAttr(el, name, value) {
    if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  }

  function refresh(container) {
    if (!container || !container.querySelectorAll) return;
    if (!container.hasAttribute('role')) container.setAttribute('role', 'tablist');
    if (!container.hasAttribute('aria-orientation') && container.matches('.project-detail-tabs, .cost-tabs, .work-inbox-tabs')) {
      container.setAttribute('aria-orientation', 'horizontal');
    }
    var tabs = tabsOf(container);
    if (!tabs.length) return;

    var active = null;
    var byClass = [];
    var byAria = [];
    for (var i = 0; i < tabs.length; i += 1) {
      var tab = tabs[i];
      if (tab.tagName === 'BUTTON' && tab.getAttribute('role') !== 'tab') tab.setAttribute('role', 'tab');
      if (!tab.hasAttribute('type') && tab.tagName === 'BUTTON') tab.setAttribute('type', 'button');
      if (hasActiveClass(tab)) byClass.push(tab);
      if (tab.getAttribute('aria-selected') === 'true') byAria.push(tab);
    }
    // class .active của app.js là nguồn sự thật; aria-selected chỉ là phương án dự phòng
    active = byClass[0] || byAria[0] || tabs[0];

    for (var k = 0; k < tabs.length; k += 1) {
      var isActive = tabs[k] === active;
      setAttr(tabs[k], 'aria-selected', isActive ? 'true' : 'false');
      var wantTabindex = isActive ? '0' : '-1';
      // Không hạ cấp tab đang được focus hợp lệ (tránh mất điểm dừng bàn phím)
      if (tabs[k] === document.activeElement && !isActive) wantTabindex = '0';
      setAttr(tabs[k], 'tabindex', wantTabindex);
    }

    if (!isHub(container) && !container.__a11yKeys) {
      container.__a11yKeys = true;
      container.addEventListener('keydown', onKeydown);
    }
  }

  function onKeydown(event) {
    if (KEYS.indexOf(event.key) === -1) return;
    var container = event.currentTarget;
    var tab = event.target.closest ? event.target.closest('[role="tab"]') : null;
    if (!tab || !container.contains(tab)) return;
    var tabs = tabsOf(container).filter(function (el) {
      return !el.disabled && !el.closest('.is-hidden, [hidden]');
    });
    if (!tabs.length) return;
    var index = tabs.indexOf(tab);
    if (index === -1) return;
    event.preventDefault();
    var next = index;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else next = (index - 1 + tabs.length) % tabs.length;
    var target = tabs[next];
    try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); }
    if (typeof target.click === 'function') target.click();
    refresh(container);
  }

  function enhance(root) {
    var scope = root && root.querySelectorAll ? root : document;
    var list = [];
    if (scope.nodeType === 1 && scope.matches && scope.matches(CONTAINER_SELECTOR)) list.push(scope);
    var found = scope.querySelectorAll(CONTAINER_SELECTOR);
    for (var i = 0; i < found.length; i += 1) list.push(found[i]);
    for (var j = 0; j < list.length; j += 1) {
      refresh(list[j]);
      observe(list[j]);
    }
    return list.length;
  }

  function enhanceAll() { return enhance(document); }

  var observers = new WeakMap();

  function observe(container) {
    if (observers.has(container)) return;
    var queued = false;
    var obs = new MutationObserver(function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () {
        queued = false;
        refresh(container);
      });
    });
    obs.observe(container, {
      attributes: true, attributeFilter: ['class', 'aria-selected', 'hidden'],
      childList: true, subtree: false,
    });
    observers.set(container, obs);
  }

  // Bắt container mới (app.js dựng #mobileProjectHub / work-inbox sau khi nạp)
  function watchNew() {
    if (!document.body) return;
    var pending = false;
    new MutationObserver(function (records) {
      if (pending) return;
      var relevant = false;
      for (var i = 0; i < records.length && !relevant; i += 1) {
        if (records[i].type === 'childList' && records[i].addedNodes.length) relevant = true;
      }
      if (!relevant) return;
      pending = true;
      requestAnimationFrame(function () {
        pending = false;
        enhance(document);
        wireContainers();
      });
    }).observe(document.body, { childList: true, subtree: true });
    wireContainers();
    // ARIA của nav tab cha
    var navs = document.querySelectorAll('.project-detail-tabs, .work-inbox-tabs, .cost-tabs');
    for (var i = 0; i < navs.length; i += 1) {
      if (navs[i].tagName === 'NAV' && !navs[i].hasAttribute('aria-label') && !navs[i].hasAttribute('aria-labelledby')) {
        navs[i].setAttribute('aria-label', 'Chọn mục nội dung');
      }
    }
  }

  function wireContainers() {
    var navs = document.querySelectorAll(CONTAINER_SELECTOR);
    for (var i = 0; i < navs.length; i += 1) observe(navs[i]);
  }

  function start() {
    enhance(document);
    wireContainers();
    watchNew();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
  window.addEventListener('load', function () { setTimeout(enhanceAll, 600); });

  window.A11yTabs = {
    __qlda: true,
    enhance: enhance,
    enhanceAll: enhanceAll,
    containers: SELECTORS.slice(),
  };
})();