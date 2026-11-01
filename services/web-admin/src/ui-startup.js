/* Chạy trong head trước CSS: chỉ chuẩn bị giao diện, không xác thực/cấp quyền. */
(function () {
  'use strict';
  const root = document.documentElement;
  let pending = false;
  try { root.dataset.theme = localStorage.getItem('tkda-theme') === 'dark' ? 'dark' : 'light'; }
  catch (_) { root.dataset.theme = 'light'; }
  function begin() {
    pending = true;
    root.classList.remove('ui-startup-failed');
    root.classList.add('ui-session-pending');
    const message = document.querySelector('#appStartupMessage');
    if (message) message.textContent = 'Đang kiểm tra phiên đăng nhập…';
  }
  function finish() {
    pending = false;
    root.classList.remove('ui-session-pending', 'ui-startup-failed');
  }
  function fail() {
    if (!pending) return;
    root.classList.add('ui-startup-failed');
    const text = document.querySelector('#appStartupMessage');
    if (text) text.textContent = 'Không tải được ứng dụng. Vui lòng tải lại trang.';
  }
  window.QLDA_STARTUP = Object.freeze({ begin, finish });
  try {
    const stored = JSON.parse(sessionStorage.getItem('tkda-session') || 'null');
    const publicPage = new URLSearchParams(location.search).has('tracklist');
    // Dấu hiệu có phiên chỉ đổi loading UI; app.js vẫn phải xác minh /me trước reveal.
    if (!publicPage && stored?.token && stored?.user) begin();
  } catch (_) { /* Storage bị chặn/hỏng: giữ trang đăng nhập bình thường. */ }
  window.addEventListener('error', event => {
    const src = event.target?.src || event.filename || '';
    if (/(?:^|\/)app\.js(?:\?|$)/.test(src)) fail();
  }, true);
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelector('#appStartupReload')?.addEventListener('click', () => location.reload());
    if (root.classList.contains('ui-startup-failed')) fail();
  }, { once: true });
  // Fallback lỗi tải script, không phải thời gian trì hoãn reveal: finish() bỏ ngay khi sẵn sàng.
  setTimeout(() => {
    if (pending && document.querySelector('#loginSubmitBtn')?.disabled) fail();
  }, 12000);
})();
