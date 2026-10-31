"use strict";

// ============================================================================
// Công tắc tạm ngưng trung tâm điều hành (kill-switch, bật lại được).
//
// Một biến môi trường duy nhất: OPERATIONAL_CENTER_PAUSED.
//   - Mặc định (không set): TẠM NGƯNG -> cả 4 tính năng điều hành trả false.
//   - Chỉ giá trị "0" (sau khi trim) mới BẬT LẠI toàn bộ, giữ nguyên hành vi cũ.
//   - Mọi giá trị khác ("1", "true", "on", rỗng, ...) đều là tạm ngưng.
//
// Giá trị được đọc MỘT LẦN lúc nạp module để hành vi trong suốt vòng đời tiến
// trình là nhất quán (không đọc lại giữa các request). Muốn đổi phải restart
// service — đúng chủ ý của kill-switch vận hành.
//
// Dữ liệu cũ KHÔNG bị xoá: module này chỉ quyết định ẩn/không phát sinh mới.
// ============================================================================

const PAUSED_CODE = "OPERATIONAL_CENTER_PAUSED";
const PAUSED_WORK_ERROR = "Chức năng đầu việc điều hành đang tạm ngưng";
const PAUSED_NOTIFICATION_ERROR = "Chức năng thông báo đang tạm ngưng";

function parsePaused(rawValue) {
  const normalized = String(rawValue === undefined || rawValue === null ? "" : rawValue).trim();
  return normalized !== "0";
}

const operationalCenterPaused = parsePaused(process.env.OPERATIONAL_CENTER_PAUSED);

function isOperationalCenterPaused() {
  return operationalCenterPaused;
}

// Contract ĐÃ CHỐT với frontend — giữ đúng 4 khoá boolean, không thêm bớt.
// Khi tạm ngưng: cả 4 = false. Khi bật lại: cả 4 = true (hành vi trước đây).
function getRuntimeFeatures() {
  const enabled = !operationalCenterPaused;
  return {
    operationalNotificationsEnabled: enabled,
    workInboxEnabled: enabled,
    recurringWorkEnabled: enabled,
    operationsCenterEnabled: enabled,
  };
}

module.exports = {
  PAUSED_CODE,
  PAUSED_WORK_ERROR,
  PAUSED_NOTIFICATION_ERROR,
  getRuntimeFeatures,
  isOperationalCenterPaused,
  parsePaused,
};