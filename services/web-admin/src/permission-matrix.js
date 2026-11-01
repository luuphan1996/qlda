// Bảng quyền hiển thị trong Quản trị tài khoản → Quyền theo vai trò.
//
// VÌ SAO CÓ FILE NÀY. Trước đây bảng được vẽ từ mảng `permissions` khai báo trong
// identity-service. Nhưng project-service — 18.998 dòng, nơi thực thi mọi quyền —
// KHÔNG đọc mảng đó một lần nào; nó phân quyền hoàn toàn theo `role_key` qua các
// vị từ isCostAdmin / isAssetAdmin / isProjectOperator và `access.role`. Hệ quả:
// bảng lệch thực tế theo cả hai chiều, và sửa mảng `permissions` không thay đổi
// hành vi gì — rất dễ tưởng đã siết quyền trong khi thực tế chưa.
//
// File này mô tả quyền ĐANG THỰC SỰ ĐƯỢC THỰC THI, đối chiếu trực tiếp với
// authorizeRequest. `enforcedBy` neo theo chuỗi định danh route (không theo số
// dòng, vì số dòng trôi) và được regression-check kiểm lại.
//
// Ba trạng thái thay vì hai — đây là thứ bảng cũ không diễn đạt được và là nguồn
// sai lệch lớn nhất:
//   ✓  toàn quyền, không phụ thuộc dự án
//   ◐  chỉ trong dự án mình phụ trách
//   —  không có quyền
(function attach(root) {
  const CATALOG_VERSION = "2026-11-01";
  // system-admin là vai quản trị HỆ THỐNG (tài khoản, sao lưu/phục hồi, nhật ký),
  // tách hẳn khỏi project-admin (quản trị DỰ ÁN). system-admin không có quyền
  // nghiệp vụ dự án nào — cố ý không nằm trong bất kỳ nhóm quyền dự án/chi phí.
  const ROLE_KEYS = ["system-admin", "department-leadership", "project-admin", "project-manager", "project-leader", "project-support"];
  const ADMIN_AND_LEADERSHIP = ["project-admin", "department-leadership"]; // isCostAdmin()
  const ADMIN_ONLY = ["project-admin"];                                    // isAssetAdmin()
  const SYSTEM_ADMIN_ONLY = ["system-admin"];
  const SYSTEM_ADMIN_AND_LEADERSHIP = ["system-admin", "department-leadership"];
  const ACCOUNT_READERS = ["system-admin", "project-admin", "department-leadership"]; // user:read; PM chỉ đọc cấp dưới
  const LEADERSHIP_ONLY = ["department-leadership"];
  const ALL_OPERATORS = ["project-admin", "department-leadership", "project-manager", "project-leader", "project-support"];

  const PERMISSION_DOMAINS = [
    // ===== Dự án =====
    { key: "project:create", label: "Tạo dự án", group: "Dự án", roles: [...ADMIN_AND_LEADERSHIP, "project-manager"], projectScoped: false, enforcedBy: 'method === "POST" && url.pathname === "/projects"' },
    { key: "project:update", label: "Sửa dự án", group: "Dự án", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, enforcedBy: 'parts.length === 2 && method === "PUT"' },
    { key: "project:delete", label: "Xóa dự án", group: "Dự án", roles: ADMIN_AND_LEADERSHIP, projectScoped: false, enforcedBy: 'parts.length === 2 && method === "DELETE"' },
    { key: "staff:manage", label: "Nhân sự dự án", group: "Dự án", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, scopeNote: "PM quản lý; Leader chỉ thêm mới khi API thiếu", enforcedBy: 'parts[2] === "staff"' },

    // ===== Kế hoạch & công việc =====
    { key: "task:manage", label: "Công việc / WBS", group: "Kế hoạch & công việc", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, scopeNote: "PM và Leader phụ trách", enforcedBy: 'parts[2] === "tasks"' },
    { key: "milestone:manage", label: "Mốc dự án", group: "Kế hoạch & công việc", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, enforcedBy: 'parts[2] === "milestones"' },
    { key: "acceptance-milestone:manage", label: "Mốc nghiệm thu", group: "Kế hoạch & công việc", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, enforcedBy: 'parts[2] === "acceptance-milestones"' },
    { key: "task-dependency:manage", label: "Ràng buộc công việc", group: "Kế hoạch & công việc", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, enforcedBy: 'parts[2] === "task-dependencies"' },
    { key: "plan-sync:manage", label: "Đồng bộ ngày theo kế hoạch", group: "Kế hoạch & công việc", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, enforcedBy: 'parts[2] === "plan-wbs-check"' },
    { key: "construction-plan:approve", label: "Duyệt kế hoạch thi công", group: "Kế hoạch & công việc", roles: ADMIN_AND_LEADERSHIP, projectScoped: false, enforcedBy: 'parts[2] === "construction-plans"' },
    { key: "checklist:override", label: "Ghi đè checklist", group: "Kế hoạch & công việc", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, enforcedBy: 'parts[2] === "checklist"' },
    { key: "delivery-output:config", label: "Cấu hình đầu ra giao hàng", group: "Kế hoạch & công việc", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, scopeNote: "PM và Leader phụ trách", enforcedBy: 'parts[2] === "delivery-output-config"' },

    // ===== Nghiệm thu & hồ sơ =====
    { key: "deliverable:manage", label: "Hạng mục bàn giao", group: "Nghiệm thu & hồ sơ", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, enforcedBy: '"deliverables"' },
    { key: "acceptance:manage", label: "Đợt nghiệm thu", group: "Nghiệm thu & hồ sơ", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, enforcedBy: '"acceptances"' },
    { key: "register:manage", label: "Sổ đăng ký RAID", group: "Nghiệm thu & hồ sơ", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, scopeNote: "PM và Leader phụ trách", enforcedBy: '"register"' },
    { key: "handbook:manage", label: "Sổ tay & tài liệu phòng", group: "Nghiệm thu & hồ sơ", roles: ADMIN_AND_LEADERSHIP, projectScoped: false, enforcedBy: "handbookWritePermissionError" },

    // ===== Chấm công =====
    { key: "attendance:update", label: "Chấm công", group: "Chấm công", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, scopeNote: "mọi người trong dự án", enforcedBy: 'parts[2] === "attendance"' },
    { key: "attendance:approve", label: "Duyệt / đối soát công", group: "Chấm công", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, enforcedBy: 'parts[3] === "reviews"' },
    { key: "attendance:edit-request", label: "Duyệt yêu cầu mở sửa công", group: "Chấm công", roles: LEADERSHIP_ONLY, projectScoped: false, enforcedBy: 'parts[3] === "edit-requests"' },
    { key: "leader-attendance:sync", label: "Đồng bộ công Leader", group: "Chấm công", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, scopeNote: "PM và người phụ trách chấm công", enforcedBy: 'parts[2] === "leader-attendance"' },

    // ===== Tiền =====
    { key: "cost:submit", label: "Gửi đề nghị thanh toán / công tác phí", group: "Tiền", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, scopeNote: "mọi người trong dự án", enforcedBy: "COST_REQUEST_KINDS" },
    { key: "cost:update", label: "Sửa chi phí / dự toán", group: "Tiền", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, enforcedBy: "costWritePermissionError" },
    { key: "cost:pending-admin", label: "Chuyển thanh toán sang bước Admin dự án/BLĐ duyệt", group: "Tiền", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, enforcedBy: 'status === "pending_admin"' },
    { key: "cost:approve-final", label: "Duyệt thanh toán bước cuối", group: "Tiền", roles: ADMIN_AND_LEADERSHIP, projectScoped: false, enforcedBy: "FINAL_COST_STATUSES" },
    { key: "payroll:manage", label: "Tính và chốt kỳ lương", group: "Tiền", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, enforcedBy: 'parts[2] === "payroll"' },
    { key: "salary:config", label: "Cấu hình lương dự án", group: "Tiền", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, enforcedBy: "canUpdateSalarySettings" },

    // ===== Tài sản =====
    { key: "asset:manage", label: "Quản lý tài sản", group: "Tài sản", roles: ADMIN_ONLY, projectScoped: false, enforcedBy: "isAssetAdmin" },
    { key: "asset:receive", label: "Nhận / trả thiết bị", group: "Tài sản", roles: ALL_OPERATORS, projectScoped: true, scopeNote: "người trong dự án", enforcedBy: 'parts[2] === "shipments"' },
    { key: "external-equipment:manage", label: "Thiết bị thuê / mượn", group: "Tài sản", roles: ADMIN_AND_LEADERSHIP, projectScoped: true, enforcedBy: "externalEquipmentWritePermissionError" },

    // ===== Vận hành & quản trị =====
    { key: "work-item:manage", label: "Việc ngoài dự án", group: "Vận hành & quản trị", roles: ["project-admin", "department-leadership", "project-manager", "project-leader", "project-support"], projectScoped: false, enforcedBy: '"work-items"' },
    // W2: sao lưu/phục hồi chỉ system-admin; BLĐ giữ quyền sao lưu cũ, project-admin bị thu.
    { key: "system:backup", label: "Quản trị sao lưu", group: "Vận hành & quản trị", roles: SYSTEM_ADMIN_AND_LEADERSHIP, projectScoped: false, enforcedBy: 'parts[2] === "backup"' },
    { key: "system:restore", label: "Phục hồi dữ liệu", group: "Vận hành & quản trị", roles: SYSTEM_ADMIN_ONLY, projectScoped: false, enforcedBy: "canRestoreSystemBackup" },
    // Nhật ký kiểm toán: system-admin, Admin dự án và BLĐ đều đọc được.
    { key: "audit-log:read", label: "Xem nhật ký kiểm toán", group: "Vận hành & quản trị", roles: ["system-admin", ...ADMIN_AND_LEADERSHIP], projectScoped: false, enforcedBy: 'parts[0] === "audit-logs"' },
    { key: "project:settings", label: "Cấu hình dự án", group: "Vận hành & quản trị", roles: ADMIN_AND_LEADERSHIP, projectScoped: false, enforcedBy: 'parts[2] === "settings"' },
    // Tách quyền tài khoản khỏi quyền dự án: system-admin quản trị tài khoản,
    // project-admin chỉ đọc danh mục thành viên để làm nghiệp vụ.
    { key: "user:manage", label: "Quản trị tài khoản", group: "Vận hành & quản trị", roles: SYSTEM_ADMIN_ONLY, projectScoped: false, scopeNote: "PM tạo được Leader/Support", enforcedBy: "canManageUsers" },
    { key: "user:read", label: "Xem danh mục tài khoản", group: "Vận hành & quản trị", roles: ACCOUNT_READERS, projectScoped: false, scopeNote: "chỉ đọc, không sửa", enforcedBy: 'parts[0] === "users" && method === "GET"' },
  ];

  const PERMISSION_GROUPS = [...new Set(PERMISSION_DOMAINS.map((item) => item.group))];

  // ✓ / ◐ / — cho một (miền quyền, vai trò).
  function permissionState(domain, roleKey) {
    if ((domain.roles || []).includes(roleKey)) return "full";
    if (domain.projectScoped && ["project-manager", "project-leader", "project-support"].includes(roleKey)) {
      // Support chỉ đọc và cập nhật phần được giao, không quản trị miền nào.
      if (roleKey === "project-support" && !/attendance|cost:submit|asset:receive|task:manage/.test(domain.key)) return "none";
      if (roleKey === "project-leader" && /^(milestone|acceptance-milestone|task-dependency|plan-sync|deliverable|acceptance|cost:update|cost:pending-admin|payroll|salary|external-equipment|project:update)/.test(domain.key)) return "none";
      return "scoped";
    }
    return "none";
  }

  function roleCapabilities(roleKey) {
    const domains = Object.fromEntries(PERMISSION_DOMAINS.map((domain) => [domain.key, {
      state: permissionState(domain, roleKey),
      projectScoped: Boolean(domain.projectScoped),
    }]));
    return {
      version: CATALOG_VERSION,
      roleKey,
      scopeMode: ["department-leadership", "project-admin"].includes(roleKey) ? "all" : "assigned",
      domains,
    };
  }

  const catalog = { CATALOG_VERSION, ROLE_KEYS, PERMISSION_DOMAINS, PERMISSION_GROUPS, permissionState, roleCapabilities };
  root.QLDA_PERMISSION_MATRIX = catalog;
  if (typeof module !== "undefined" && module.exports) module.exports = catalog;
})(typeof globalThis !== "undefined" ? globalThis : window);
