(function bootstrapUiCatalog(global) {
  const catalog = {
    version: "2026-08-11",
    projectGroups: [
      { key: "overview", label: "Điều hành", icon: "overview" },
      { key: "execution", label: "Thực hiện", icon: "tasks" },
      { key: "resources", label: "Nguồn lực", icon: "users" },
      { key: "more", label: "Quản trị", icon: "settings" },
    ],
    projectSections: [
      { key: "overview", group: "overview", label: "Điều hành", icon: "overview", panelId: "detailOverviewPanel" },
      { key: "tasks", group: "execution", label: "Công việc", icon: "tasks", panelId: "detailTasksPanel" },
      { key: "production", group: "execution", label: "Sản lượng", icon: "chart", panelId: "detailProductionPanel" },
      { key: "timeline", group: "execution", label: "Kế hoạch", icon: "calendar", panelId: "detailTimelinePanel" },
      { key: "risk", group: "execution", label: "Rủi ro", icon: "risk", panelId: "detailRiskPanel", roles: ["department-leadership", "project-admin", "project-manager"] },
      { key: "contracts", group: "more", label: "Hợp đồng", icon: "dollar", panelId: "detailContractsPanel", roles: ["department-leadership", "project-admin", "project-manager"] },
      { key: "acceptance", group: "execution", label: "Nghiệm thu", icon: "done", panelId: "detailAcceptancePanel", roles: ["department-leadership", "project-admin", "project-manager", "project-leader"] },
      { key: "staff", group: "resources", label: "Nhân sự", icon: "users", panelId: "detailStaffPanel" },
      { key: "attendance", group: "resources", label: "Chấm công", icon: "calendar", panelId: "detailAttendancePanel" },
      { key: "equipment", group: "resources", label: "Thiết bị", icon: "tool", panelId: "detailEquipmentPanel" },
      { key: "cost", group: "more", label: "Chi phí", icon: "dollar", panelId: "detailPayrollPanel" },
      { key: "config", group: "more", label: "Cấu hình", icon: "settings", panelId: "detailSetupPanel", roles: ["department-leadership", "project-admin", "project-manager"] },
      { key: "audit", group: "more", label: "Nhật ký", icon: "history", panelId: "detailAuditPanel" },
    ],
    projectRouteAliases: { schedule: "timeline", governance: "timeline" },
    terms: {
      user: "Tài khoản",
      users: "Tài khoản",
      wbs: "Cấu trúc công việc (WBS)",
      charter: "Hồ sơ khởi tạo dự án",
      changeRequest: "Yêu cầu thay đổi (CR)",
      raid: "Sổ rủi ro, giả định, vấn đề và quyết định (RAID)",
      deliverable: "Hạng mục bàn giao",
      tracklist: "Bảng theo dõi công",
    },
    taskStatuses: {
      planned: "Đã lập kế hoạch",
      ready: "Sẵn sàng",
      in_progress: "Đang thực hiện",
      paused: "Tạm dừng",
      completed: "Hoàn thành sản xuất",
      accepted: "Đã nghiệm thu",
      cancelled: "Đã hủy",
    },
    taskActions: {
      start: { label: "Bắt đầu", icon: "play", primary: true },
      pause: { label: "Tạm dừng", icon: "pause", reason: true },
      // reason BẮT BUỘC: backend đặt reasonRequired cho resume. Thiếu cờ này thì UI
      // gửi reason rỗng, API trả 400 và (trước khi có .catch ở handler) lỗi rơi im
      // lặng — người dùng thấy "bấm Tiếp tục không có gì xảy ra, việc dừng hẳn luôn".
      resume: { label: "Tiếp tục", icon: "play", primary: true, reason: true },
      complete: { label: "Hoàn thành", icon: "done", primary: true },
      // "Hoàn trả" chứ không phải "Mở lại": nó gỡ chốt hoàn thành thủ công và trả
      // đầu việc về đúng trạng thái mà dữ liệu (ngày + sản lượng) đang nói.
      reopen: { label: "Hoàn trả công việc", icon: "history", reason: true },
      cancel: { label: "Hủy công việc", icon: "close", danger: true, reason: true },
      restore: { label: "Khôi phục", icon: "history", primary: true, reason: true },
      edit: { label: "Sửa", icon: "edit" },
      delete: { label: "Xóa", icon: "trash", danger: true, reason: true },
    },
    workActions: {
      acknowledge: "Tiếp nhận",
      start: "Bắt đầu",
      block: "Báo vướng",
      submit: "Nộp kết quả",
      approve: "Duyệt",
      return: "Trả lại",
      cancel: "Hủy",
      create_child: "Giao việc hỗ trợ",
      comment: "Trao đổi",
    },
    unknown: "Chưa xác định",
  };

  function label(group, key, fallback = "") {
    const value = catalog[group]?.[key];
    if (typeof value === "string") return value;
    if (value?.label) return value.label;
    if (key && !fallback) console.warn(`[ui-catalog] Chưa có nhãn ${group}.${key}`);
    return fallback || catalog.unknown;
  }

  global.QLDA_UI_CATALOG = Object.freeze(catalog);
  global.qldaUiLabel = label;
  if (typeof module !== "undefined" && module.exports) module.exports = catalog;
})(typeof globalThis !== "undefined" ? globalThis : window);
