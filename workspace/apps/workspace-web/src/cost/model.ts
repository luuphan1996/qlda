// Lớp bọc kiểu cho services/web-admin/src/cost-model.js — mô hình chi phí dùng chung với
// tab Chi phí của QLDA (tổng hợp theo tháng, dự toán nhiều phiên bản, đã chi theo mục dự toán,
// bản ghi lương/thuê thiết bị dẫn xuất). Workspace không tự tính lại để hai bên không lệch số.
import * as costModule from "../../../../services/web-admin/src/cost-model.js";

export type CostLine = {
  description?: string;
  quantity?: number;
  unitPrice?: number;
  amount?: number;
  note?: string;
  fromDate?: string;
  toDate?: string;
  type?: string;
  estimateRowId?: string;
  estimateRowLabel?: string;
  approvalExplanation?: string;
  remainingAfterApproval?: number;
  pmApproved?: boolean;
  adminApproved?: boolean;
};

export type CostItem = {
  id: string;
  projectId?: string;
  month: string;
  title?: string;
  status: string;
  source?: string;
  sourceId?: string;
  periodId?: string;
  reviewId?: string;
  fromDate?: string;
  toDate?: string;
  staffCount?: number;
  equipmentName?: string;
  temporaryCode?: string;
  providerName?: string;
  quantity?: number;
  dailyCost?: number;
  billableDays?: number;
  manualOverride?: boolean;
  lines?: CostLine[];
  approvedByName?: string;
  approvedAt?: string;
  approvalReason?: string;
  rejectReason?: string;
  rejectedByName?: string;
  leaderName?: string;
  description?: string;
};

export type EstimateRow = {
  id: string;
  versionId?: string;
  stt?: string;
  content?: string;
  unit?: string;
  quantity?: number;
  unitPrice?: number;
  days?: number;
  amount?: number;
  note?: string;
  level?: "section" | "item";
  hierarchyDepth?: number;
  virtual?: boolean;
  versionName?: string;
  sttAutoFilled?: boolean;
};
export type EstimateVersion = { id: string; name: string; note?: string; sortOrder?: number; isActive?: boolean; estimateType: "pilot" | "mass_rollout" };
export type EstimateView = { versions: EstimateVersion[]; rows: EstimateRow[]; activeVersionId: string };

export type CostStore = {
  salary: CostItem[];
  equipment: CostItem[];
  leader: CostItem[];
  payments: CostItem[];
  estimate?: Record<string, { amount?: number; note?: string }>;
  estimateRows?: EstimateRow[];
  estimateVersions?: EstimateVersion[];
  activeEstimateVersionId?: string;
  deletedEstimateVersionIds?: string[];
  deletedEstimateRowIds?: string[];
  deletedSalaryIds?: string[];
  salaryConfig?: { attendanceBonusDay?: number; attendanceBonusMinHours?: number };
};

export type SalaryResult = {
  id: string;
  employeeCode: string;
  fullName: string;
  employeeType?: string;
  salaryProfileNames?: string;
  normalHours: number;
  otHours: number;
  totalQuantity: number;
  baseAmount: number;
  projectAmount: number;
  otAmount: number;
  attendanceSalary: number;
  totalSalary: number;
};
export type PayrollPeriod = {
  id: string;
  projectId: string;
  fromDate: string;
  toDate: string;
  status: string;
  source: string;
  reviewId?: string;
  results: SalaryResult[];
  personnelCost: number;
  equipmentCost: number;
  totalProjectCost: number;
};
export type ExternalEquipmentCostSource = {
  id: string;
  name?: string;
  batchName?: string;
  batchId?: string;
  providerName?: string;
  temporaryCode?: string;
  quantity?: number;
  dailyCost?: number;
  billableDays?: number;
  accruedCost?: number;
  billingStartDate?: string;
  startDate?: string;
  expectedReturnDate?: string;
  returnDate?: string;
};

export type CostSummary = {
  salary: number;
  equipment: number;
  leader: number;
  payments: number;
  estimateTotal: number;
  estimateSpent: number;
  estimateRemaining: number;
};

type CostModelApi = {
  isFinalStatus(status: string): boolean;
  lineAmount(line: CostLine): number;
  linesAmount(item: { lines?: CostLine[] }): number;
  isAccruedExternalEquipment(item: CostItem): boolean;
  isRecognizedEquipment(item: CostItem): boolean;
  normalizeEstimateRow(row: EstimateRow): EstimateRow;
  estimateRowsTotal(rows: EstimateRow[]): number;
  materializeEstimateVersions(store: CostStore, legacyRows?: EstimateRow[]): EstimateView;
  estimateRowsForVersion(view: EstimateView, versionId: string): EstimateRow[];
  estimateOptionRows(view: EstimateView): EstimateRow[];
  equipmentEstimateRowId(activeRows: EstimateRow[]): string;
  estimateSpentMap(store: CostStore, excludeId: string, equipmentRowId: string): Map<string, number>;
  estimateSpentTotal(store: CostStore, excludeId: string): number;
  costSummary(store: CostStore, month: string, projectId: string): CostSummary;
  approvalWindow(month: string): { start: Date; end: Date } | null;
  inApprovalWindow(month: string, date?: Date): boolean;
  syncDerivedCostRecords(
    store: CostStore,
    periods: PayrollPeriod[],
    external: ExternalEquipmentCostSource[],
    projectId: string,
    now?: Date,
  ): { salary: CostItem[]; equipment: CostItem[] };
  normalizeMonthlyPayrollPeriods(periods: PayrollPeriod[], now?: Date): PayrollPeriod[];
  monthDateRange(month: string): { fromDate: string; toDate: string };
  newEstimateRowId(): string;
  parseEstimateTsv(text: string): EstimateRow[];
  validateEstimateRow(row: EstimateRow): string[];
  suggestEstimateVersionName(estimateType: EstimateType, view: EstimateView): string;
  diffEstimateVersions(baseRows: EstimateRow[], nextRows: EstimateRow[]): EstimateDiffEntry[];
  isPilotCostRow(row: EstimateRow): boolean;
  withPilotCostRow(rows: EstimateRow[], versionId: string, view: EstimateView): EstimateRow[];
  applyEstimateImport(
    view: EstimateView,
    rows: EstimateRow[],
    options: { estimateType: EstimateType; name: string; mode: "merge" | "separate"; compareVersionId: string },
  ): { patch: Partial<CostStore>; touchedVersionId: string; importedCount: number };
  setActiveEstimatePatch(view: EstimateView, versionId: string): Partial<CostStore>;
  renameEstimatePatch(view: EstimateView, versionId: string, name: string): Partial<CostStore>;
  deleteEstimatePatch(store: CostStore, view: EstimateView, versionId: string): Partial<CostStore>;
  salaryExportRows(input: {
    period: PayrollPeriod;
    staff: SalaryExportStaff[];
    attendance: SalaryExportAttendance[];
    tasks: { id: string; productivityHours?: number }[];
    profiles: SalaryProfile[];
    salaryConfig: CostStore["salaryConfig"];
    findTask?: (workName: string) => { productivityHours?: number } | null;
  }): SalaryExportRow[];
  salaryWorkbook(input: {
    project: { id: string; name: string; projectCode?: string };
    period: PayrollPeriod;
    month: string;
    rows: SalaryExportRow[];
    staff: SalaryExportStaff[];
    attendance: SalaryExportAttendance[];
    workTitle?: (workName: string) => string;
  }): { filename: string; sheets: { name: string; rows: (string | number)[][]; cols: { wch: number }[] }[] };
};

// Bảng lương xuất Excel (buildProjectSalaryExportRows của QLDA → CostModel.salaryExportRows).
export type SalaryExportStaff = { employeeCode: string; fullName: string; employeeType?: string; role?: string; externalRole?: string; baseSalaryDay?: number };
export type SalaryExportAttendance = {
  employeeCode: string;
  fullName: string;
  workDate: string;
  taskSlot?: number;
  workHours: number;
  attendanceType: string;
  workTaskId?: string | null;
  workName: string;
  quantity: number;
};
export type SalaryExportRow = { stt: number; fullName: string; total: number } & Record<string, number | string>;

export type EstimateType = "pilot" | "mass_rollout";
export type EstimateDiffEntry = {
  key: string;
  stt: string;
  content: string;
  base: EstimateRow | null;
  next: EstimateRow | null;
  status: "unchanged" | "changed" | "new" | "removed";
};

export const CostModel = ((costModule as { default?: unknown }).default ??
  (globalThis as unknown as { QldaCostModel: CostModelApi }).QldaCostModel) as CostModelApi;

export const money = (value: number) => `${Math.round(value || 0).toLocaleString("vi-VN")} đ`;
export const vnDate = (value?: string) => (value ? value.slice(0, 10).split("-").reverse().join("/") : "");
export const monthLabel = (month: string) => (month ? `Tháng ${Number(month.split("-")[1])}/${month.split("-")[0]}` : "");

export function emptyStore(state: Partial<CostStore> = {}): CostStore {
  return {
    ...state,
    salary: state.salary || [],
    equipment: state.equipment || [],
    leader: state.leader || [],
    payments: state.payments || [],
    estimateRows: state.estimateRows || [],
    estimateVersions: state.estimateVersions || [],
  };
}

// Quyền xem chi phí như QLDA: Admin/BLĐ và PM phụ trách thấy toàn bộ; người còn lại chỉ có
// đề nghị thanh toán / công tác phí của mình (getAllowedCostTabs).
export const isCostAdminRole = (role: string) => role === "project-admin" || role === "department-leadership";
export const hasFullCostAccess = (role: string, accessRole: string) => isCostAdminRole(role) || accessRole === "manager";

// Lương và thuê thiết bị: chỉ Admin/BLĐ duyệt, và chỉ từ ngày 01–05 tháng kế tiếp.
export function approvalBlock(item: CostItem, role: string, label: string, now = new Date()) {
  if (!isCostAdminRole(role)) return `Chỉ Admin dự án hoặc BLĐ/Phó phòng được duyệt ${label}.`;
  if (CostModel.inApprovalWindow(item.month, now)) return "";
  const window = CostModel.approvalWindow(item.month);
  const fmt = (d: Date) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  return `${label[0].toUpperCase()}${label.slice(1)} chỉ được duyệt trong thời gian ${window ? `${fmt(window.start)} - ${fmt(window.end)}` : "ngày 01-05 của tháng kế tiếp"}.`;
}

export function costStatusLabel(item: CostItem) {
  if (item.source === "external_equipment" && CostModel.isAccruedExternalEquipment(item) && !CostModel.isFinalStatus(item.status))
    return "Đã phát sinh · Chờ duyệt";
  if (item.status === "approved") return "Đã duyệt";
  if (item.status === "rejected") return "Từ chối";
  return item.status === "draft" ? "Nháp" : "Chờ duyệt";
}
export const costStatusTone = (status: string) => (status === "approved" ? "ok" : status === "rejected" ? "danger" : status === "draft" ? "" : "warn");

export const isReviewDrivenSalary = (item: CostItem) => item.source === "attendance_review" || item.id.startsWith("salary-review-");
export const salarySourceLabel = (item: CostItem) =>
  item.source === "attendance_review" ? "Chốt từ đối soát chấm công" : item.source === "attendance_draft" ? "Tự tính từ chấm công CTV" : "";

// ---------- Gán mục dự toán khi duyệt (renderPaymentApprovalRows / confirmPaymentApproval) ----------
export type EstimatePick = { estimateRowId: string; explanation: string };
export type EstimateAssignment = {
  index: number;
  amount: number;
  estimateRowId: string;
  estimateRowLabel: string;
  approvalExplanation: string;
  remainingAfterApproval: number;
  error: string;
};

// Còn lại sau duyệt của từng dòng = dự toán mục − đã chi (trừ chính hồ sơ) − các dòng phía trên
// cùng mục trong lượt duyệt này − dòng này. Âm ngân sách thì bắt buộc giải trình.
export function assignEstimates(
  lines: CostLine[],
  picks: EstimatePick[],
  options: EstimateRow[],
  spent: Map<string, number>,
  alreadyApproved: (line: CostLine, index: number) => boolean = () => false,
): EstimateAssignment[] {
  const draftAdds = new Map<string, number>();
  lines.forEach((line, index) => {
    if (alreadyApproved(line, index) && line.estimateRowId)
      draftAdds.set(line.estimateRowId, (draftAdds.get(line.estimateRowId) || 0) + CostModel.lineAmount(line));
  });
  return lines.map((line, index) => {
    const pick = picks[index] || { estimateRowId: "", explanation: "" };
    const amount = CostModel.lineAmount(line);
    const rowId = pick.estimateRowId;
    if (!alreadyApproved(line, index) && rowId) draftAdds.set(rowId, (draftAdds.get(rowId) || 0) + amount);
    const row = options.find((item) => item.id === rowId);
    const remaining = row ? Number(row.amount || 0) - Number(spent.get(rowId) || 0) - Number(draftAdds.get(rowId) || 0) : 0;
    let error = "";
    if (!rowId) error = `Vui lòng chọn mục dự toán cho dòng ${index + 1}.`;
    else if (remaining < 0 && !pick.explanation.trim()) error = `Dòng ${index + 1} làm âm mục dự toán. Vui lòng nhập giải trình.`;
    return {
      index,
      amount,
      estimateRowId: rowId,
      estimateRowLabel: row ? `${row.stt || ""} - ${row.content || ""}` : "",
      approvalExplanation: pick.explanation.trim(),
      remainingAfterApproval: remaining,
      error,
    };
  });
}

export const estimateOptionLabel = (row: EstimateRow) =>
  `${row.stt || ""} - ${row.content || ""} (${money(Number(row.amount || 0))})${row.versionName ? ` · ${row.versionName}` : ""}`;

// ---------- Profile lương & quy tắc chuyên cần (openSalaryProfileModal / normalizeSalaryConfig) ----------
export type SalaryProfile = {
  id: string;
  name: string;
  projectSalaryDay: number;
  otRateWeekday: number;
  otRateSunday: number;
  startDate: string;
  endDate: string;
  note: string;
};

export function normalizeSalaryProfile(profile: Partial<SalaryProfile> = {}): SalaryProfile {
  return {
    id: profile.id || "",
    name: profile.name || "Profile lương CTV",
    projectSalaryDay: Number(profile.projectSalaryDay || 0),
    otRateWeekday: Number(profile.otRateWeekday || 1.5),
    otRateSunday: Number(profile.otRateSunday || 2),
    startDate: (profile.startDate || "").slice(0, 10),
    endDate: (profile.endDate || "").slice(0, 10),
    note: profile.note || "",
  };
}

// Hai giai đoạn không được giao nhau; thiếu ngày kết thúc = không giới hạn.
export function overlappingProfile(profiles: SalaryProfile[], startDate: string, endDate: string, excludeId = "") {
  if (!startDate) return undefined;
  const end = endDate || "9999-12-31";
  return profiles.find((p) => p.id !== excludeId && p.startDate && p.startDate <= end && (p.endDate || "9999-12-31") >= startDate);
}

export function profileDateError(profiles: SalaryProfile[], startDate: string, endDate: string, excludeId = "") {
  if (!startDate) return "Nhập ngày bắt đầu.";
  if (endDate && endDate < startDate) return "Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.";
  const hit = overlappingProfile(profiles, startDate, endDate, excludeId);
  return hit ? `Khoảng ngày bị trùng với profile “${hit.name}” (${vnDate(hit.startDate)} - ${hit.endDate ? vnDate(hit.endDate) : "không giới hạn"}).` : "";
}

export function normalizeSalaryConfig(config: CostStore["salaryConfig"] = {}) {
  const day = Number(config?.attendanceBonusDay ?? 10000);
  const hours = Number(config?.attendanceBonusMinHours ?? 160);
  return {
    attendanceBonusDay: Number.isFinite(day) && day >= 0 ? day : 10000,
    attendanceBonusMinHours: Number.isFinite(hours) && hours >= 0 ? hours : 160,
  };
}
