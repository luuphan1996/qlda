(function sanitizeSensitiveLocation() {
  const sensitiveKey = /^(?:user(?:name)?|password|pass|passwd|pwd|token|access_token|refresh_token)$/i;
  const url = new URL(window.location.href);
  let changed = false;

  [...url.searchParams.keys()].forEach((key) => {
    if (!sensitiveKey.test(key)) return;
    url.searchParams.delete(key);
    changed = true;
  });

  if (changed) {
    const search = url.searchParams.toString();
    window.history.replaceState(window.history.state, "", `${url.pathname}${search ? `?${search}` : ""}${url.hash}`);
  }
}());

// Nút đăng nhập để disabled trong HTML và chỉ được app.js mở sau khi gắn
// handler submit, nhằm chặn submit form kiểu native (gửi urlencoded tới
// /api/identity/login). Nếu app.js lỗi hoặc bị proxy/CDN chặn thì nút sẽ khoá
// mãi, nên cần nói rõ cho người dùng thay vì để họ bấm mà không có phản hồi.
(function warnIfAppScriptNeverLoaded() {
  const CHECK_DELAY_MS = 4000;
  if (typeof document === "undefined" || typeof window.setTimeout !== "function") return;
  const check = () => window.setTimeout(() => {
    const button = document.querySelector("#loginSubmitBtn");
    if (!button || !button.disabled) return;
    const error = document.querySelector("#loginError");
    if (error) {
      error.textContent = "Không tải được ứng dụng. Vui lòng tải lại trang (Ctrl+F5); nếu vẫn lỗi hãy báo quản trị hệ thống.";
    }
    console.error("[security-bootstrap] app.js chưa gắn được handler đăng nhập");
  }, CHECK_DELAY_MS);

  if (document.readyState === "complete") check();
  else window.addEventListener("load", check, { once: true });
}());
