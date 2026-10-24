// Đề nghị thanh toán và công tác phí — cùng máy trạng thái với tab Chi phí của QLDA
// (services/project-service/src/server.js: saveCostRequest / transitionCostRequest):
// Nháp → (gửi) Chờ PM duyệt → Chờ Admin duyệt → Đã duyệt; PM hoặc Admin có thể trả lại.
// PM/Admin lập hồ sơ thì gửi thẳng lên bước Admin. Quy tắc hiển thị nút giữ đúng app.js.

export type CostKind = "payments" | "leader";
export type CostStatus = "draft" | "pending" | "pending_pm" | "pending_admin" | "approved" | "rejected";

export type EvidenceFile = { id: string; name: string; type: string; size: number; url?: string };

type LineApproval = {
  pmApproved?: boolean;
  pmApprovedByName?: string;
  adminApproved?: boolean;
  adminApprovedByName?: string;
};
export type PaymentLine = LineApproval & {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  note: string;
  evidence: EvidenceFile[];
};
export type TravelType = "deputy" | "stay" | "day";
export type TravelLine = LineApproval & {
  fromDate: string;
  toDate: string;
  type: TravelType;
  days: number;
  unitPrice: number;
  amount: number;
};

export type CostRequest = {
  id: string;
  kind: CostKind;
  status: CostStatus;
  month: string;
  amount: number;
  title?: string;
  description?: string;
  note?: string;
  lines: (PaymentLine | TravelLine)[];
  evidence?: EvidenceFile[];
  leaderId?: string;
  leaderName?: string;
  fromDate?: string;
  toDate?: string;
  createdByName?: string;
  createdByCode?: string;
  createdByUsername?: string;
  createdAt?: string;
  updatedAt?: string;
  rejectReason?: string;
  rejectStage?: string;
  rejectedByName?: string;
  pmApprovedByName?: string;
  approvedByName?: string;
  // Có khi lấy từ hàng chờ Phê duyệt (nhiều dự án).
  projectId?: string;
  projectName?: string;
  projectCode?: string;
  stage?: "pm" | "admin";
};

export const KIND_LABEL: Record<CostKind, string> = { payments: "Đề nghị thanh toán", leader: "Công tác phí" };
export const KIND_ROUTE: Record<CostKind, string> = { payments: "payment-requests", leader: "travel-cost-requests" };
export const TRAVEL_RATE: Record<TravelType, number> = { deputy: 200_000, stay: 150_000, day: 100_000 };
export const TRAVEL_TYPE_SHORT: Record<TravelType, string> = { deputy: "Phó bộ phận", stay: "Ở lại", day: "Không ở lại" };
export const TRAVEL_TYPE_LABEL: Record<TravelType, string> = {
  deputy: "200.000đ/ngày - Phó bộ phận",
  stay: "150.000đ/ngày - ở lại",
  day: "100.000đ/ngày - không ở lại",
};

// Bản ghi API /projects/:id/{payment|travel-cost}-requests → hồ sơ phẳng.
export function fromRecord(
  record: { id: string; status: string; amount: number; month: string; payload?: Record<string, unknown> },
  kind: CostKind,
): CostRequest {
  const payload = (record.payload || {}) as Partial<CostRequest>;
  return {
    ...payload,
    id: record.id,
    kind,
    status: record.status as CostStatus,
    amount: Number(record.amount || 0),
    month: record.month || payload.month || "",
    lines: Array.isArray(payload.lines) ? payload.lines : [],
  };
}

// Số ngày tính cả hai đầu; ngày kết thúc trước ngày bắt đầu thì 0.
export function inclusiveDays(fromDate: string, toDate: string) {
  const start = Date.parse(`${fromDate}T00:00:00Z`);
  const end = Date.parse(`${toDate}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return Math.round((end - start) / 86_400_000) + 1;
}

export function travelLine(fromDate: string, toDate: string, type: TravelType): TravelLine {
  const days = inclusiveDays(fromDate, toDate);
  return { fromDate, toDate, type, days, unitPrice: TRAVEL_RATE[type], amount: days * TRAVEL_RATE[type] };
}

export function travelRange(lines: TravelLine[]) {
  const dates = lines.flatMap((l) => [l.fromDate, l.toDate]).filter(Boolean).sort();
  return { fromDate: dates[0] || "", toDate: dates[dates.length - 1] || "" };
}

export const linesTotal = (lines: { amount: number }[]) => lines.reduce((sum, l) => sum + Number(l.amount || 0), 0);

export function requestTitle(request: CostRequest) {
  if (request.kind === "leader") return `Công tác phí · ${request.leaderName || request.createdByName || ""}`.trim();
  return request.title || request.description || "Đề nghị thanh toán";
}

// Hồ sơ cũ không có rejectStage: đã có PM duyệt thì là Admin trả lại.
export function rejectStage(request: CostRequest) {
  if (request.status !== "rejected") return "";
  return request.rejectStage || (request.pmApprovedByName ? "admin" : "pm");
}

export function statusLabel(request: CostRequest) {
  switch (request.status) {
    case "approved":
      return "Đã duyệt";
    case "pending_admin":
      return "Chờ Admin duyệt";
    case "pending":
    case "pending_pm":
      return "Chờ PM duyệt";
    case "rejected":
      return rejectStage(request) === "admin" ? "Admin trả lại PM" : "Bị trả lại";
    default:
      return "Nháp";
  }
}

export function statusTone(status: CostStatus) {
  if (status === "approved") return "ok";
  if (status === "rejected") return "danger";
  if (status === "pending_admin" || status === "pending_pm" || status === "pending") return "warn";
  return "muted";
}

// Ngữ cảnh quyền: vai trò hệ thống + quyền trong dự án (access.role "manager" = PM phụ trách).
export type CostActor = { role: string; username?: string; employeeCode?: string; name?: string };
export type CostAccess = { role?: string; view?: boolean };

export const isCostAdmin = (actor: CostActor) => actor.role === "project-admin" || actor.role === "department-leadership";
const isPm = (access: CostAccess) => access.role === "manager";

export function isOwner(request: CostRequest, actor: CostActor) {
  const mine = [actor.username, actor.employeeCode].filter(Boolean).map((v) => String(v).trim().toLowerCase());
  const theirs = [request.createdByUsername, request.createdByCode].filter(Boolean).map((v) => String(v).trim().toLowerCase());
  return theirs.some((v) => mine.includes(v));
}

export function canCreate(actor: CostActor, access: CostAccess) {
  return isCostAdmin(actor) || isPm(access) || (["project-manager", "project-leader"].includes(actor.role) && access.view !== false);
}

export function permissions(request: CostRequest, actor: CostActor, access: CostAccess) {
  const admin = isCostAdmin(actor);
  const pm = isPm(access);
  const owner = isOwner(request, actor);
  const stage = rejectStage(request);
  const pmStage = request.status === "pending" || request.status === "pending_pm" || (request.status === "rejected" && stage === "admin");
  let edit = false;
  if (request.status !== "approved") {
    if (admin) edit = request.status !== "rejected";
    else if (request.status === "rejected") edit = stage === "admin" ? pm : owner;
    else if (pm) edit = true;
    else edit = owner && request.status === "draft";
  }
  return {
    edit,
    submit: (request.status === "draft" || (request.status === "rejected" && stage !== "admin")) && (admin || pm || owner),
    // Admin chỉ duyệt bước cuối, giống isPaymentAdmin() trên QLDA.
    pmReview: !admin && pm && pmStage,
    adminReview: admin && request.status === "pending_admin",
    remove: admin && request.status === "rejected",
  };
}

// Dòng còn thiếu chứng từ (server từ chối gửi/duyệt đề nghị thanh toán khi thiếu).
export function linesMissingEvidence(lines: PaymentLine[]) {
  return lines.map((line, index) => ({ index, ok: line.evidence?.some((f) => f.id) })).filter((x) => !x.ok).map((x) => x.index + 1);
}

export const money = (value: number) => `${Math.round(value || 0).toLocaleString("vi-VN")} đ`;

export function currentMonth(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

// Nút "Xuất Excel" phần Thanh toán của QLDA (buildCostRecordRows / exportPaymentsExcel):
// sheet tổng theo phiếu + sheet chi tiết từng dòng; trạng thái theo getCostStatusLabel.
const exportStatus = (status: CostStatus) => (status === "approved" ? "Đã duyệt" : status === "rejected" ? "Từ chối" : status === "draft" ? "Nháp" : "Chờ duyệt");
// Như QLDA: tổng phiếu dùng getLineAmount (amount ?? SL×ĐG), dòng chi tiết dùng amount || SL×ĐG.
type Amounts = { amount?: number; quantity?: number; unitPrice?: number };
const lineAmount = (line: Amounts) => Number(line.amount ?? Number(line.quantity || 0) * Number(line.unitPrice || 0));
const detailAmount = (line: Amounts) => Number(line.amount || Number(line.quantity || 0) * Number(line.unitPrice || 0));

export function paymentExportRows(requests: CostRequest[]) {
  const summaryHeader = ["STT", "Tiêu đề/Diễn giải", "Số tiền", "Trạng thái", "Ghi chú"];
  const detailHeader = ["STT phiếu", "Tiêu đề phiếu", "Dòng", "Diễn giải chi tiết", "Số lượng", "Đơn giá", "Thành tiền", "Ghi chú"];
  const summaryRows: (string | number)[][] = [];
  const detailRows: (string | number)[][] = [];
  requests
    .filter((r) => r.kind === "payments")
    .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")))
    .forEach((item, index) => {
      const title = item.title || item.description || "-";
      const lines = (item.lines.length ? item.lines : [{ description: item.description, quantity: 0, unitPrice: 0, amount: item.amount, note: item.note }]) as Partial<PaymentLine>[];
      summaryRows.push([index + 1, title, lines.reduce((sum, line) => sum + lineAmount(line), 0), exportStatus(item.status), item.note || ""]);
      lines.forEach((line, lineIndex) => {
        detailRows.push([index + 1, title, lineIndex + 1, line.description || "", Number(line.quantity || 0), Number(line.unitPrice || 0), detailAmount(line), line.note || ""]);
      });
    });
  return { summaryHeader, detailHeader, summaryRows, detailRows };
}

// Tên file ZIP đối chiếu toàn kỳ như exportPaymentZip của QLDA (tháng theo giờ Việt Nam).
export function paymentZipName(projectLabel: string, now = new Date()) {
  const throughMonth = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit" }).format(now);
  const base = `doi-chieu-chi-phi-toan-ky-${projectLabel}-den-${throughMonth}`.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  return `${base}.zip`;
}
