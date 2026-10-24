// Nhật ký dự án — nhãn và cách đọc chi tiết giữ nguyên app.js của QLDA (auditActionLabels,
// auditEntityLabels, auditFieldLabels, auditValueLabels, auditChangeEntries…). Trích tự động từ app.js.
import { vnDate } from "../export";

export const ACTION: Record<string, string> = {
  create: "Thêm mới",
  create_revision: "Tạo điều chỉnh",
  update: "Cập nhật",
  upsert: "Cập nhật",
  delete: "Xóa",
  import: "Import Excel",
  restore: "Khôi phục",
  restore_import: "Khôi phục từ file",
  progress_update: "Nạp tiến độ",
  progress_update_delete: "Xóa dòng tiến độ",
  upload: "Tải hồ sơ",
  export: "Xuất dữ liệu",
  calculate: "Tính lương",
  scan: "Quét QR",
  sync: "Đồng bộ",
  approve: "Duyệt",
  "pm-review": "PM duyệt",
  "admin-review": "Admin duyệt cuối",
  reject: "Từ chối",
  submit: "Gửi duyệt",
  review: "Rà soát",
  verify: "Đối chiếu",
  confirm: "Xác nhận",
  cancel: "Hủy",
  comment: "Ghi nhận xét",
  attach: "Đính kèm",
  convert: "Chuyển thành tài sản",
  return: "Trả thiết bị",
  damage: "Báo hỏng",
  maintenance_resolve: "Xử lý xong bảo trì",
  request_edit: "Xin mở quyền sửa",
  dispatch: "Xuất/chuyển đi",
  receive: "Nhận về",
  start: "Bắt đầu",
  run: "Chạy tác vụ",
  read: "Xem dữ liệu",
  login: "Đăng nhập",
  logout: "Đăng xuất",
  reauthenticate: "Xác thực lại",
  change_password: "Đổi mật khẩu",
  rotate_password: "Cấp lại mật khẩu",
  rotate_pending_passwords: "Cấp lại mật khẩu chờ nhận",
  backfill: "Bù dữ liệu",
  acknowledge: "Đã tiếp nhận",
  repair_unicode_filename: "Sửa tên tệp lỗi font",
  // Thao tác do script vận hành ghi — giữ nguyên mã nhưng có nhãn tiếng Việt.
  "project.leader-attendance.sync": "Đồng bộ công Leader",
  "project.plan-wbs.sync-dates": "Đồng bộ ngày kế hoạch sang WBS",
  "project.acceptance-milestones.sync": "Đồng bộ mốc nghiệm thu từ kế hoạch",
};

export const ENTITY: Record<string, string> = {
  project: "Dự án",
  project_metadata: "Thông tin dự án",
  project_charter: "Thông tin hợp đồng & phạm vi",
  project_task: "Công việc",
  project_tasks: "Danh sách công việc",
  project_task_dependency: "Quan hệ công việc",
  project_milestone: "Mốc dự án",
  project_milestones: "Danh sách mốc dự án",
  project_checklist_item: "Mục checklist khởi tạo",
  project_pipeline: "Dây chuyền sản xuất",
  project_baseline: "Kế hoạch gốc (đã bỏ)", // giữ nhãn để nhật ký cũ vẫn đọc được
  project_change_request: "Phiếu đề nghị thay đổi",
  project_register_item: "Sổ rủi ro/vấn đề",
  project_deliverable: "Hạng mục bàn giao",
  project_acceptance_round: "Đợt nghiệm thu",
  project_rework_task: "Việc làm lại",
  construction_plan: "Kế hoạch thi công",
  daily_progress: "Tiến độ hằng ngày",
  task_production_entry: "Dòng sản lượng",
  task_production_entries: "Sổ sản lượng",
  attendance_entry: "Chấm công/tiến độ",
  attendance_entries: "Danh sách chấm công",
  attendance_daily_review: "Đối soát chấm công ngày",
  attendance_edit_request: "Yêu cầu mở sửa chấm công",
  attendance_qr_session: "Phiên quét QR chấm công",
  project_staff: "Nhân sự dự án",
  project_leader_lock: "Khóa Leader",
  project_salary_settings: "Cấu hình lương",
  project_salary_profile: "Profile lương",
  salary_period: "Kỳ lương",
  hr_payroll_integration: "Kết nối lương HCNS",
  travel_cost_request: "Đề nghị công tác phí",
  project_cost_state: "Chi phí dự án",
  project_cost_salary: "Kỳ lương dự án",
  project_cost_equipment: "Chi phí thuê thiết bị",
  project_cost_payments: "Khoản thanh toán",
  payment_request: "Đề nghị thanh toán",
  project_contract: "Hợp đồng",
  project_contract_appendix: "Phụ lục hợp đồng",
  project_contract_weekly_review: "Rà soát hợp đồng tuần",
  asset: "Tài sản công ty",
  asset_shipment: "Phiếu chuyển thiết bị",
  project_external_equipment: "Thiết bị thuê/mượn",
  project_external_equipment_batch: "Lô thiết bị thuê/mượn",
  handbook_document: "Tài liệu phòng TKDA",
  operational_work_item: "Đầu việc điều hành",
  operational_work_template: "Mẫu việc điều hành",
  operational_report_field_template: "Mẫu trường báo cáo",
  notification: "Thông báo",
  file_attachment: "Hồ sơ đính kèm",
  workbook: "File Excel",
  export_job: "Tác vụ xuất Excel",
  system_backup: "Sao lưu hệ thống",
  identity_user: "Tài khoản người dùng",
  identity_session: "Phiên đăng nhập",
  identity_employee_codes: "Mã nhân viên",
  project_governance: "Quản trị dự án",
  project_cost_leader: "Công tác phí Leader",
  attendance_period_review: "Đối soát chấm công kỳ",
  attendance_task_links: "Gắn chấm công với công việc",
};

export const FIELD: Record<string, string> = {
  // Kho tài liệu phòng TKDA
  scope: "Phân vùng", projectId: "Dự án", project_id: "Dự án",
  attachmentName: "Tệp đính kèm", attachment_name: "Tệp đính kèm",
  // Dự án
  name: "Tên", projectName: "Tên dự án", projectCode: "Mã dự án", project_code: "Mã dự án",
  manager: "PM phụ trách", leader: "Leader phụ trách",
  leaderStartDate: "Ngày bắt đầu Leader", leader_start_date: "Ngày bắt đầu Leader",
  leaderEndDate: "Ngày kết thúc Leader", leader_end_date: "Ngày kết thúc Leader",
  leaderLocked: "Trạng thái khóa Leader", leader_locked: "Trạng thái khóa Leader",
  investor: "Chủ đầu tư", siteLocation: "Vị trí dự án", site_location: "Vị trí dự án",
  dailyRate: "Đơn giá ngày", daily_rate: "Đơn giá ngày",
  startDate: "Ngày bắt đầu", start_date: "Ngày bắt đầu",
  endDate: "Ngày kết thúc", end_date: "Ngày kết thúc",
  status: "Trạng thái", completed: "Đã hoàn thành", progress: "Tiến độ",
  note: "Ghi chú", description: "Mô tả", reason: "Lý do", title: "Tiêu đề",
  // Công việc / WBS / mốc
  workType: "Loại công việc", workContent: "Tên công việc", workName: "Tên công việc",
  assignee: "Người phụ trách", workVolume: "Khối lượng kế hoạch", volumeUnit: "Đơn vị khối lượng",
  weight: "Tỉ trọng", milestoneCode: "Mốc/WBS", code: "Mã", dueDate: "Hạn",
  predecessor: "Tiền nhiệm", dependencyType: "Quan hệ", lagDays: "Lag (ngày)",
  version: "Phiên bản", revisionReason: "Lý do điều chỉnh",
  // Chấm công / sản lượng
  employeeCode: "Mã nhân viên", fullName: "Nhân sự", workDate: "Ngày công",
  workTaskId: "Mã công việc", quantity: "Số lượng", workHours: "Số giờ",
  attendanceType: "Loại công", source: "Nguồn ghi nhận",
  // Thiết bị
  dailyCost: "Đơn giá/ngày", daily_cost: "Đơn giá/ngày",
  brokenQuantity: "Số máy hỏng/không sử dụng", broken_quantity: "Số máy hỏng/không sử dụng",
  rentalCost: "Chi phí thuê", batchName: "Tên lô thiết bị", temporaryCode: "Mã tạm",
  sourceType: "Nguồn thiết bị", providerName: "Đơn vị cung cấp", providerContact: "Liên hệ đơn vị",
  conditionOnReceive: "Tình trạng khi nhận", conditionOnReturn: "Tình trạng khi trả",
  billingStartDate: "Ngày bắt đầu tính tiền", expectedReturnDate: "Ngày dự kiến trả",
  actualReturnDate: "Ngày trả thực tế", documentUrl: "Hồ sơ/biên bản", imageUrl: "Ảnh hợp đồng",
  assetCode: "Mã tài sản", deviceQr: "Mã QR thiết bị", deviceType: "Loại thiết bị",
  serial: "Serial", location: "Vị trí", warrantyUntil: "Bảo hành đến",
  purchaseDate: "Ngày mua", vendorName: "Nhà cung cấp", isActive: "Đang hoạt động",
  currentHolderType: "Nơi đang giữ", currentProjectId: "Dự án đang dùng",
  currentProjectName: "Dự án đang dùng",
  // Hợp đồng
  contractNo: "Số hợp đồng", contractName: "Tên hợp đồng", customer: "Khách hàng",
  signedDate: "Ngày ký", effectiveDate: "Ngày hiệu lực", value: "Giá trị hợp đồng",
  valueDelta: "Giá trị +/-", quantityDelta: "Khối lượng +/-",
  // Lương / chi phí
  personnelCost: "Chi phí nhân sự", totalSalary: "Tổng lương", staffCount: "Số nhân sự",
  salaryProfileNames: "Profile lương", fromDate: "Từ ngày", toDate: "Đến ngày",
  amount: "Thành tiền", unitPrice: "Đơn giá", month: "Tháng chi phí",
  // Mốc dự án
  plannedDate: "Ngày kế hoạch", actualDate: "Ngày thực tế", forecastDate: "Ngày dự báo",
  targetProgress: "Tiến độ mục tiêu", milestoneType: "Loại mốc", checkpointType: "Loại checkpoint",
  acceptanceRequired: "Cần nghiệm thu", sortOrder: "Thứ tự", taskCount: "Số công việc",
  taskWeight: "Tỉ trọng công việc", completedAt: "Thời điểm hoàn tất",
  changeRequestId: "Phiếu đề nghị thay đổi", adjustmentReason: "Lý do điều chỉnh",
  ownerId: "Người phụ trách", updatedBy: "Người cập nhật", type: "Loại",
  // Thông tin hợp đồng & phạm vi (charter)
  objectives: "Mục tiêu dự án", inScope: "Trong phạm vi", outScope: "Ngoài phạm vi",
  assumptions: "Giả định", constraints: "Ràng buộc", stakeholders: "Bên liên quan",
  notes: "Ghi chú", sla: "Cam kết bàn giao", contractValue: "Giá trị hợp đồng",
  contractStartDate: "Hợp đồng từ ngày", contractEndDate: "Hợp đồng đến ngày",
  customerContact: "Đầu mối khách hàng", pmContact: "Liên hệ PM", leaderContact: "Liên hệ Leader",
  inputData: "Dữ liệu đầu vào", outputProducts: "Sản phẩm đầu ra",
  handoverCriteria: "Tiêu chí bàn giao", acceptanceCriteria: "Tiêu chí nghiệm thu",
  commitmentMilestones: "Mốc cam kết", targetProductivity: "Năng suất mục tiêu",
};

export const VALUE: Record<string, string> = {
  // Trạng thái công việc / dự án
  active: "Đang thực hiện", paused: "Tạm dừng", completed: "Hoàn thành",
  not_started: "Chưa bắt đầu", in_progress: "Đang thực hiện", done: "Hoàn thành",
  // Trạng thái duyệt chi phí
  approved: "Đã duyệt", pending: "Chờ duyệt", rejected: "Từ chối", draft: "Nháp",
  // Nguồn ghi nhận chấm công
  manual: "Nhập thủ công", system: "Hệ thống", import: "Nhập từ Excel", qr: "Quét QR",
  // Loại chấm công
  NS: "Năng suất", CC: "Chấm công", NSOT: "Năng suất (OT)", CCOT: "Chấm công (OT)",
  // Trạng thái kế hoạch thi công / nghiệm thu
  submitted: "Đã gửi duyệt", blocked: "Đang vướng", cancelled: "Đã hủy",
  archived: "Lưu trữ", inactive: "Ngừng dùng",
  // Trạng thái tài sản công ty
  AVAILABLE: "Sẵn sàng", IN_USE: "Đang sử dụng", REPAIR: "Đang sửa",
  BROKEN: "Hỏng", LOST: "Mất", RETIRED: "Thanh lý", RETURNED: "Đã trả",
  CONVERTED: "Đã chuyển thành tài sản", WAREHOUSE: "Kho tài sản phòng", PROJECT: "Dự án",
  // Nguồn thiết bị thuê/mượn
  THUE_NGOAI: "Thuê ngoài", MUON_DON_VI_KHAC: "Mượn đơn vị khác",
  CHU_DAU_TU_CAP: "Chủ đầu tư cấp", NHA_THAU_PHU_CAP: "Nhà thầu phụ cấp",
  DOI_DU_AN_TU_CAP: "Đội dự án tự cấp", KHAC: "Khác",
  // Tình trạng thiết bị khi nhận/trả
  NEW: "Mới", GOOD: "Tốt", USED_GOOD: "Đã qua sử dụng - còn tốt",
  NEEDS_CHECK: "Cần kiểm tra", DAMAGED: "Có hư hỏng",
  // Trạng thái mốc / nguồn ghi nhận còn lại
  planned: "Đã lên kế hoạch", upcoming: "Sắp tới", checkpoint: "Mốc kiểm tra",
  internal: "Nội bộ", attendance: "Từ chấm công", check: "Kiểm tra",
  // Phân vùng kho tài liệu phòng TKDA
  handbook: "Sổ tay triển khai", department: "Tài liệu Phòng",
  survey: "Báo cáo khảo sát", project: "Tài liệu dự án",
  "dept-internal": "Nội bộ phòng", "dept-hr": "Nhân sự", "dept-finance": "Tài chính",
  "dept-other": "Khác", "survey-report": "Báo cáo khảo sát",
  "survey-field": "Dữ liệu hiện trường", "survey-other": "Khác",
  "project-report": "Báo cáo", "project-doc": "Văn bản - tài liệu",
  "project-letter": "Công văn liên quan", "project-drawing": "Bản vẽ - hồ sơ kỹ thuật",
  "project-other": "Khác",
};

export const SNAPSHOT_FIELDS: string[] = [
  "name", "workContent", "workType", "fullName", "employeeCode", "temporaryCode",
  "batchName", "quantity", "dailyCost", "assetCode", "deviceQr", "status",
  "sourceType", "providerName", "startDate", "endDate", "weight", "workVolume",
  "volumeUnit", "assignee", "contractNo", "value", "fromDate", "toDate",
];

const DIFF_SKIP = new Set<string>([
  "id", "createdAt", "updatedAt", "created_at", "updated_at",
  "projectId", "project_id", "batchId", "batch_id", "clientKey",
]);

export type AuditLog = {
  id: string;
  action: string;
  entityType: string;
  entityId?: string;
  actorId?: string;
  actorName?: string;
  actorRole?: string;
  ipAddress?: string;
  createdAt: string;
  details?: AuditDetails;
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AuditDetails = Record<string, any>;

const num = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);

export const actionLabel = (log: AuditLog) => ACTION[log.action] || log.action || "Thao tác";
export const entityLabel = (log: AuditLog) => ENTITY[log.entityType] || log.entityType || "Dữ liệu";
export const fieldLabel = (field: string) => FIELD[field] || field;

export function valueText(value: unknown) {
  if (value === true) return "Có";
  if (value === false) return "Không";
  if (value === null || value === undefined || value === "") return "Trống";
  if (typeof value === "number") return num(value);
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return vnDate(text);
  return VALUE[text] || VALUE[text.toUpperCase()] || text;
}

export function objectName(details: AuditDetails = {}) {
  const item = details.after || details.before || details.sau || details.truoc || {};
  return (
    item.workContent || item.workType || item.workName || item.fullName || item.temporaryCode || item.batchName || item.assetCode || item.deviceQr ||
    item.contractNo || item.title || item.name || item.projectName || item.code || details.batchName || details.temporaryCode || details.projectName ||
    details.projectCode || ""
  );
}

// Trường đã đổi: dạng chuẩn `changes`, hoặc so hai bản ghi before/after (bỏ trường kỹ thuật, trường object).
export function changeEntries(details: AuditDetails = {}) {
  if (details.changes && Object.keys(details.changes).length)
    return Object.entries(details.changes as Record<string, { before?: unknown; after?: unknown }>).map(([field, v]) => ({ field, before: v?.before, after: v?.after }));
  const before = details.before ?? details.truoc;
  const after = details.after ?? details.sau;
  if (!isRecord(before) || !isRecord(after)) return [];
  const entries: { field: string; before: unknown; after: unknown }[] = [];
  new Set([...Object.keys(before), ...Object.keys(after)]).forEach((field) => {
    if (DIFF_SKIP.has(field)) return;
    const from = before[field];
    const to = after[field];
    if ((typeof from === "object" && from !== null) || (typeof to === "object" && to !== null)) return;
    if (JSON.stringify(from ?? null) === JSON.stringify(to ?? null)) return;
    entries.push({ field, before: from, after: to });
  });
  return entries;
}

// Bản ghi thêm mới/xóa (chỉ một phía): liệt kê tối đa 8 trường chính.
export function snapshotEntries(details: AuditDetails = {}) {
  const record = details.after ?? details.before ?? details.sau ?? details.truoc;
  if (!isRecord(record)) return [];
  return SNAPSHOT_FIELDS.filter((f) => record[f] !== undefined && record[f] !== null && record[f] !== "").slice(0, 8).map((f) => ({ field: f, value: record[f] }));
}

export type AuditFilter = { actor: string; action: string; entityType: string; keyword: string };
export function filterLogs(logs: AuditLog[], f: AuditFilter) {
  const keyword = f.keyword.trim().toLowerCase();
  return logs.filter((log) => {
    if (f.actor && (log.actorName || log.actorId || "") !== f.actor) return false;
    if (f.action && log.action !== f.action) return false;
    if (f.entityType && log.entityType !== f.entityType) return false;
    if (!keyword) return true;
    return [log.actorName, log.actorId, actionLabel(log), entityLabel(log), objectName(log.details || {}), JSON.stringify(log.details || {})]
      .join(" ")
      .toLowerCase()
      .includes(keyword);
  });
}

export const uniqueSorted = (values: (string | undefined)[]) => [...new Set(values.filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, "vi"));
