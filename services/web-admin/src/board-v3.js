/* Giao diện v3 — chữ ký "bảng khởi hành": dòng nào MỚI hoặc VỪA THAY ĐỔI kể từ lần
   người dùng xem trước thì sáng lên (.is-changed) và giữ nguyên cho tới khi người dùng mở dòng đó.
   - Đọc data-board-key / data-board-sig do app.js gắn vào dòng; không gọi API, không đổi dữ liệu.
   - Trạng thái "đã thấy" chỉ lưu ở trình duyệt (localStorage, tách theo người dùng, tối đa 600 mục).
   - Lần đầu dùng: ghi nhận toàn bộ là "đã thấy" để không sáng hàng loạt.
   Nạp sau app.js. */
(function () {
  "use strict";
  var LISTS = ["#operationsTodayList", "#workItemList", "#workApprovalList"];
  var MAX = 600;
  var store = null, storeKey = "", pending = false;

  function userId() {
    try { return (typeof session !== "undefined" && session && session.user && (session.user.id || session.user.username)) || ""; } catch (e) { return ""; }
  }
  function load() {
    var uid = userId();
    if (!uid) return null;
    var key = "tkda.v3.seen." + uid;
    if (store && storeKey === key) return store;
    storeKey = key;
    try { store = JSON.parse(localStorage.getItem(key) || "null"); } catch (e) { store = null; }
    if (!store || typeof store !== "object" || !store.m) store = { init: false, m: {} };
    return store;
  }
  function save() {
    if (!store) return;
    var keys = Object.keys(store.m);
    if (keys.length > MAX) {
      keys.sort(function (a, b) { return store.m[a][1] - store.m[b][1]; });
      keys.slice(0, keys.length - MAX).forEach(function (k) { delete store.m[k]; });
    }
    try { localStorage.setItem(storeKey, JSON.stringify(store)); } catch (e) { /* đầy bộ nhớ: bỏ qua */ }
  }

  function scan() {
    pending = false;
    var st = load();
    if (!st) return;
    var rows = [];
    LISTS.forEach(function (sel) {
      var list = document.querySelector(sel);
      if (list) rows = rows.concat(Array.prototype.slice.call(list.querySelectorAll("[data-board-key]")));
    });
    if (!rows.length) return;
    var now = Date.now(), dirty = false;
    rows.forEach(function (row) {
      var k = row.getAttribute("data-board-key"), sig = row.getAttribute("data-board-sig") || "";
      var rec = st.m[k];
      if (!st.init) { st.m[k] = [sig, now]; dirty = true; return; }
      var changed = !rec || rec[0] !== sig;
      row.classList.toggle("is-changed", changed);
      if (changed && !row.querySelector(".board-flag")) {
        var flag = document.createElement("span");
        flag.className = "board-flag";
        flag.textContent = rec ? "Vừa đổi" : "Mới";
        row.appendChild(flag);
      }
      if (!changed && rec) { var f = row.querySelector(".board-flag"); if (f) f.remove(); }
    });
    if (!st.init) { st.init = true; dirty = true; }
    if (dirty) save();
  }
  function schedule() { if (!pending) { pending = true; requestAnimationFrame(scan); } }

  function markSeen(row) {
    var st = load();
    if (!st || !row) return;
    st.m[row.getAttribute("data-board-key")] = [row.getAttribute("data-board-sig") || "", Date.now()];
    save();
    row.classList.remove("is-changed");
    var f = row.querySelector(".board-flag");
    if (f) f.remove();
  }

  function start() {
  if (document.documentElement.classList.contains("ui-classic")) return;  // đang dùng giao diện cũ (ui-mode.js)
    // capture: ghi nhận trước khi app.js vẽ lại danh sách sau cú bấm.
    document.addEventListener("click", function (e) {
      var row = e.target.closest && e.target.closest("[data-board-key]");
      if (row) markSeen(row);
    }, true);
    var obs = new MutationObserver(schedule);
    var hook = function () {
      LISTS.forEach(function (sel) {
        var el = document.querySelector(sel);
        if (el && !el.dataset.v3Board) { el.dataset.v3Board = "1"; obs.observe(el, { childList: true }); }
      });
      schedule();
    };
    hook();
    // Route pathname không đổi hash: app phát qlda:routechange sau khi vẽ lại danh sách.
    var onRoute = function () { setTimeout(hook, 300); };
    window.addEventListener("hashchange", onRoute);
    window.addEventListener("qlda:routechange", onRoute);
    setInterval(hook, 5000);
  }

  window.BoardV3 = { scan: schedule };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
