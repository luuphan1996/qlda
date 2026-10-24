/* Standalone recovery page: no app session, analytics or third-party resources. */
window.addEventListener("hashchange", () => { if (location.hash) location.reload(); });
(async function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const hash = location.hash.slice(1);
  const matched = /^(reset|verify)=([a-f0-9]{64})$/.exec(hash);
  let token = matched?.[2] || "";
  const mode = matched?.[1] || (hash === "verify-request" ? "verify-request" : "request");
  // Keep token only in memory. It is never sent in a URL, referrer or storage.
  history.replaceState(null, "", location.pathname);
  const invalidLink = !matched && /^(reset|verify)=/.test(hash);
  const tokenMode = mode === "reset" || mode === "verify";
  $("identifierField").hidden = tokenMode;
  $("identifier").required = !tokenMode;
  $("currentField").hidden = mode !== "verify-request";
  $("currentPassword").required = mode === "verify-request";
  $("newField").hidden = $("confirmField").hidden = mode !== "reset";
  $("newPassword").required = $("confirmPassword").required = mode === "reset";
  $("verifyHelp").hidden = mode !== "request";
  const labels = {request:["Quên mật khẩu","Nhập tài khoản hoặc email đã xác minh để nhận liên kết đặt lại mật khẩu.","Gửi liên kết"],
    "verify-request":["Xác minh email","Dùng tài khoản và mật khẩu đăng nhập QLDA để xác minh email nhận thư trong hồ sơ cá nhân. Đây không phải mật khẩu Gmail hoặc mật khẩu ứng dụng Google.","Gửi email xác minh"],
    reset:["Đặt lại mật khẩu","Nhập mật khẩu mới. Sau khi đổi thành công, các phiên đăng nhập cũ sẽ bị thu hồi.","Lưu mật khẩu mới"],
    verify:["Xác minh email","Bấm xác nhận để dùng email này khôi phục tài khoản QLDA.","Xác nhận email"]};
  [$("title").textContent,$("description").textContent,$("submit").textContent] = labels[mode];
  $("verifyLink").onclick=(event)=>{event.preventDefault();location.hash="verify-request";location.reload();};
  let ready = false;
  try {
    const response=await fetch("/api/identity/recovery/status",{cache:"no-store"});
    if(!response.ok)throw Error();
    ready=Boolean((await response.json()).enabled);
    $("status").textContent=invalidLink?"Liên kết không hợp lệ. Vui lòng yêu cầu liên kết mới.":ready?"Liên kết có hiệu lực 15 phút và chỉ dùng một lần.":"Khôi phục qua email chưa được kích hoạt. Vui lòng liên hệ quản trị viên.";
  } catch {$("status").textContent="Chưa kết nối được dịch vụ. Vui lòng tải lại trang hoặc liên hệ quản trị viên.";}
  $("submit").disabled=!ready||invalidLink;
  let cooldownUntil = 0;
  let cooldownTimer;
  function cooldown(seconds) {
    cooldownUntil = Date.now() + Math.max(1, Number(seconds) || 60) * 1000;
    clearInterval(cooldownTimer);
    const update = () => {
      const remaining = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      $("submit").disabled = remaining > 0;
      $("submit").textContent = remaining > 0 ? `Gửi lại sau ${remaining} giây` : labels[mode][2];
      if (!remaining) clearInterval(cooldownTimer);
    };
    update(); cooldownTimer = setInterval(update, 1000);
  }
  $("recoveryForm").onsubmit=async(event)=>{
    event.preventDefault(); if(!ready||$("submit").disabled)return;
    if(mode==="reset" && $("newPassword").value.trim()!==$("confirmPassword").value.trim()) {$("status").textContent="Hai mật khẩu chưa khớp.";return;}
    $("submit").disabled=true;
    $("status").textContent="Đang xử lý…";
    try {
      const response=await fetch(`/api/identity/recovery/${mode}`,{method:"POST",headers:{"content-type":"application/json"},cache:"no-store",
        body:JSON.stringify({identifier:$("identifier").value,password:$("currentPassword").value,token,newPassword:$("newPassword").value,confirmPassword:$("confirmPassword").value})});
      const result=await response.json();
      if(response.status === 429 && result.retryAfterSeconds) cooldown(result.retryAfterSeconds);
      if(!response.ok)throw Error(result.error||"Không xử lý được yêu cầu.");
      $("status").textContent=result.message;
      $("currentPassword").value=$("newPassword").value=$("confirmPassword").value="";
      if(tokenMode){token="";$("recoveryForm").hidden=true;}
      else if(response.status === 202) cooldown(60);
    }catch(error){$("status").textContent=error.message||"Chưa kết nối được dịch vụ.";}
    finally{$("submit").disabled=Date.now() < cooldownUntil;}
  };
})();
