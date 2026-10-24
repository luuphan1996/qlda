import { KIND_ROUTE, type CostKind, type CostRequest, type EvidenceFile } from "./cost/requests";
import type { CostItem, CostLine, CostStore, PayrollPeriod, SalaryProfile } from "./cost/model";
import type { CheckinRow } from "./field/attendance-import";
import type { CompanyAsset, ExternalEquipment } from "./field/equipment";
import type { Page, RoomAsset, RoomExternal, RoomShipment } from "./assets/model";
import type { AccountUser, Role, UserPage } from "./users/model";
import type { HandbookDoc, SurveyBoard } from "./handbook/model";
import type { BackupStatus } from "./settings/model";
import type { ReportSchedule, ReportTemplate } from "./report-templates/model";
import type { AuditLog } from "./projects/audit";
import type { WbsTask } from "./projects/tasks";
import type { Charter, Contract, ContractsState } from "./projects/contracts";
import type { ConstructionPlan, PlanItem, PlanWbsCheck, ProgressDetail } from "./projects/plan";
import type { DeliveryMetrics, SCurveDetail, StageForecast } from "./projects/overview-model";
export type Channel = {
  id: string;
  projectId: string | null;
  type: string;
  name: string;
  workGroupKey: string;
  // Kênh "direct": người còn lại trong cuộc trò chuyện 1-1.
  directPeer: { id: string; name: string } | null;
  description: string;
  isReadOnly: boolean;
  membershipMode: "open" | "restricted";
  memberRole: "manager" | "member" | "viewer" | "";
  memberCount: number;
  canManage: boolean;
  unreadCount: number;
  mentionCount: number;
  muted: boolean;
  favorite: boolean;
  // Dự án đã hoàn thành: ẩn khỏi danh sách phòng Trao đổi (vẫn mở từ hub dự án).
  projectCompleted?: boolean;
  hidden: boolean;
  isSystem: boolean;
  lastMessage: { body: string; actorName: string; type: string; createdAt: string } | null;
  createdAt: string;
};
export type WorkspaceBot = {
  id: string;
  code: string;
  name: string;
  runtime: string;
  runtimeVersion: string;
  status: "pending_configuration" | "disabled" | "active" | "error";
  providerConfigured: boolean;
  projectId: string;
  projectCode: string;
  projectName: string;
  channelId: string;
  channelName: string;
  triggerMode: "mention" | "all_messages";
  wakeWords: string[];
  historyEnabled: boolean;
  historyLimit: number;
  basicInstructions: string;
  basicContext: string;
  canManage: boolean;
  updatedAt: string;
};
export type ChannelRole = "manager" | "member" | "viewer";
export type RoomInfo = {
  id: string;
  name: string;
  description: string;
  type: string;
  projectId: string | null;
  projectName: string;
  membershipMode: "open" | "restricted";
  isReadOnly: boolean;
  isSystem: boolean;
  createdAt: string;
  createdBy: string;
  myRole: ChannelRole;
  canManage: boolean;
  canLeave: boolean;
  counts: { members: number; messages: number; pinned: number; files: number };
  prefs: { muted: boolean; favorite: boolean; hidden: boolean };
};
export type FileKind = "image" | "pdf" | "sheet" | "document" | "archive" | "other";
export type ChannelFile = {
  id: string;
  name: string;
  type: string;
  size: number;
  kind: FileKind;
  createdAt: string;
  messageId: string;
  parentMessageId: string | null;
  actorId: string;
  actorName: string;
};
export type ChannelLink = {
  url: string;
  messageId: string;
  parentMessageId: string | null;
  actorName: string;
  createdAt: string;
};
export type WorkspaceUser = {
  id: string;
  username: string;
  name: string;
  role: string;
};
export type ChannelMember = WorkspaceUser & {
  role: "manager" | "member" | "viewer";
};
export type Message = {
  id: string;
  clientId: string;
  channelId: string;
  parentMessageId: string | null;
  actorId: string;
  actorName: string;
  body: string;
  messageType: string;
  status: string;
  pinnedAt: string | null;
  createdAt: string;
  mentions: string[];
  readCount: number;
  replyCount: number;
  editedAt: string | null;
  readByMe: boolean;
  readers: { id: string; name: string }[];
  recalledBy: string;
  metadata: {
    quote?: { messageId: string; actorName: string; excerpt: string };
    workItemIds?: string[];
    kind?: "work_item" | "ops_card" | "meeting" | "progress_import";
    meetingId?: string;
    progressImport?: boolean;
    event?: string;
    source?: string;
    card?: OpsCard;
  };
  attachments: Attachment[];
  reactions: Reaction[];
  tags: MessageTag[];
};
// Bot "Nhập tiến độ" (workspace-progress-bot.js): từng dòng báo cáo đã đọc được.
export type ProgressLine = {
  index: number;
  raw: string;
  quantity: number;
  unit: string;
  // cumulative = dòng "tổng/lũy kế"; detail = dòng chi tiết sau "trong đó" — không bao giờ cộng.
  status: "matched" | "ambiguous" | "unmatched" | "cumulative" | "detail";
  period: "daily" | "cumulative";
  via: "" | "match" | "alias";
  taskId: string | null;
  candidates: { taskId: string; label: string; score: number; quantity: number | null }[];
  imported: { taskId: string; label: string; quantity: number; status: "active" | "superseded"; by: string } | null;
};
export type ProgressStatus = {
  canImport: boolean;
  date: string;
  future: boolean;
  lines: ProgressLine[];
  tasks: { id: string; label: string; unit: string }[];
  hasActive: boolean;
};
export type ProgressImportResult = {
  date: string;
  results: { index: number; result: "imported" | "already" | "attendance" | "ambiguous" | "unmatched" | "cumulative" | "detail" | "unit_mismatch"; taskId?: string; quantity?: number }[];
  status: ProgressStatus;
};
export type Meeting = {
  id: string;
  channelId: string;
  channelName?: string;
  projectId: string | null;
  messageId: string | null;
  title: string;
  agenda: string;
  meetingUrl: string;
  startsAt: string;
  endsAt: string | null;
  status: "scheduled" | "done" | "cancelled";
  summary: string;
  decisions: string;
  minutesAt: string | null;
  createdBy: string;
  createdByName: string;
  attendees: { id: string; name: string }[];
  isAttendee: boolean;
  actions: { id: string; title: string; assigneeId: string | null; assigneeName: string; dueAt: string | null; workItemId: string | null; workItemCode: string }[];
  canManage: boolean;
};
export type MeetingInput = {
  title: string;
  startsAt: string;
  endsAt?: string;
  meetingUrl?: string;
  agenda?: string;
  attendeeIds: string[];
};
export type MinutesInput = {
  summary: string;
  decisions: string;
  actions: { title: string; assigneeId?: string; dueAt?: string }[];
};
// Thẻ của bot nghiệp vụ (workspace-ops-bots.js): chỉ nhắc và đưa nút mở màn xử lý.
export type OpsCard = {
  bot: "health_digest" | "work_due" | "report_reminder" | "meeting_reminder";
  title: string;
  items: { title: string; detail: string; severity: string; actionLabel: string; link: string }[];
  actions?: { label: string; link: string }[];
};
export type OpsBotChannel = {
  channelId: string;
  channelName: string;
  projectId: string;
  projectName: string;
  bots: { key: OpsCard["bot"]; label: string; enabled: boolean }[];
};
export type Attachment = {
  id: string;
  name: string;
  type: string;
  size: number;
  url: string;
};
export type Reaction = {
  emoji: string;
  count: number;
  mine: boolean;
  names: string[];
};
export type WorkAction = "acknowledge" | "start" | "block" | "submit" | "cancel";
export type WorkCard = {
  id: string;
  code: string;
  title: string;
  status: string;
  priority: string;
  dueAt: string;
  overdue: boolean;
  blockerReason: string;
  assignees: { id: string; name: string }[];
  allowedActions: WorkAction[];
};
export type WorkAssignee = WorkspaceUser & { projectRole: string };
export type WorkStatus = "assigned" | "acknowledged" | "in_progress" | "blocked" | "completed" | "approved" | "cancelled";
export type WorkItem = {
  id: string;
  code: string;
  projectId: string | null;
  projectName: string;
  workType: "standard" | "daily_report" | "weekly_report";
  title: string;
  description: string;
  expectedOutput: string;
  sourceType: string;
  sourceReference: string;
  priority: "low" | "normal" | "high" | "urgent";
  status: WorkStatus;
  origin: string;
  assignerId: string | null;
  assignerName: string;
  assignees: { id: string; name: string; roleKey: string }[];
  startAt: string;
  dueAt: string;
  effectiveDueAt: string;
  remainingHours: number | null;
  overdue: boolean;
  blockerReason: string;
  supportNeededFrom: string;
  resolutionPlan: string;
  nextUpdateAt: string | null;
  evidenceRequired: boolean;
  attachmentCount: number;
  latestSubmission: { version: number; resultSummary: string; submittedByName: string; submittedAt: string } | null;
  createdAt: string;
  updatedAt: string;
  allowedActions: string[];
};
export type WorkEvent = {
  id: string;
  eventType: string;
  fromStatus: string;
  toStatus: string;
  actorName: string;
  note: string;
  createdAt: string;
};
export type WorkDetail = WorkItem & {
  events: WorkEvent[];
  submissions: { id: string; version: number; resultSummary: string; submittedByName: string; submittedAt: string }[];
  attachments: {
    id: string;
    attachmentId: string;
    submissionId: string | null;
    purpose: string;
    name: string;
    type: string;
    size: number;
    createdAt: string;
  }[];
};
export type WorkSummary = { total: number; dueToday: number; overdue: number; blocked: number; completed: number };
export type ReportField = {
  key?: string;
  label: string;
  type: "section" | "number" | "progress" | "text" | "issue-list";
  unit?: string;
  cumulative?: boolean;
  group?: string;
  source?: { kind: string };
};
export type ReportForm =
  | { available: false }
  | {
      available: true;
      templateName: string;
      reportDate: string;
      projectName: string;
      fields: ReportField[];
      cumulative: Record<string, number>;
      autoValues: Record<string, { today?: number; total?: number; plan?: number }>;
    };
export type ProjectLite = { id: string; name: string; projectCode: string; status: string; completed: boolean };
export type Project = ProjectLite & {
  manager: string;
  managerUserId?: string | null;
  leader: string;
  leaderStartDate?: string;
  leaderEndDate?: string;
  leaderLocked?: boolean;
  status?: "planned" | "active" | "paused" | "completed" | string;
  investor: string;
  siteLocation: string;
  startDate: string;
  endDate: string;
  deliveryOutputUnit: string;
  progress: number;
  healthLevel: "" | "ok" | "watch" | "risk";
  missingCount: number;
  todayActionCount: number;
  milestoneProgress: number;
  note: string;
  access: { view: boolean; manage: boolean; attendance: boolean; cost: boolean; role: string };
  // Có khi gọi kèm ?summary=1
  baselineProgress?: number;
  actualProgress?: number;
  scheduleVariance?: number;
};
export type ProjectAlert = {
  type?: string;
  ruleCode?: string;
  severity: "HIGH" | "MEDIUM" | "LOW" | string;
  title: string;
  message: string;
  actionTab?: string;
  actionLabel?: string;
};
export type ProjectHealth = {
  level: "ok" | "watch" | "risk";
  facts: Record<string, unknown>;
  alerts: ProjectAlert[];
  recommendations: ProjectAlert[];
  checklist: { id: string; code: string; title: string; description: string; status: string; severity: string; actionTab: string; evidence: string }[];
};
export type Milestone = {
  id: string;
  code: string;
  name: string;
  weight: number;
  status: string;
  milestoneType: string;
  checkpointType: string;
  plannedDate: string;
  forecastDate: string;
  actualDate: string;
  startDate: string;
  endDate: string;
  progress: number;
  targetProgress: number;
  taskCount: number;
};
export type ControlRoom = {
  planWbsCheck?: PlanWbsCheck;
  baselineVolume: number;
  producedTotal: number;
  producedToday: number;
  producedThisWeek: number;
  acceptedVolume: number;
  pendingAcceptanceVolume: number;
  baselineProgress: number;
  actualProgress: number;
  projectProgress: number;
  scheduleVariance: number;
  scheduleVarianceDays: number | null;
  avgDailyProductivity: number;
  requiredDailyProductivity: number;
  forecastDate: string;
  forecastStatus: string;
  taskCounts: { total: number; notStarted: number; overdue: number; paused: number; rework: number };
  openRiskCount: number;
  pendingChangeCount: number;
  pendingAcceptanceCount: number;
  nextMilestone: Milestone | null;
  generatedAt?: string;
  deliveryMetrics?: DeliveryMetrics | null;
  sCurveDetail?: SCurveDetail | null;
  stageForecast?: StageForecast | null;
  sourceStatus?: Record<string, { status: string; error?: string }>;
};
// GET /projects/:id/intelligence — khối "Phân tích dự án" của QLDA (renderProductIntelligence).
export type ProjectIntelligence = {
  dataQuality?: { score?: number; grade?: string; status?: string; blockingCount?: number; issueCount?: number; issues?: { severity?: string; message?: string; owner?: string; impact?: string }[] };
  forecastScenarios?: { key?: string; name?: string; status?: string; effectiveFte?: number; forecastDate?: string; varianceDays?: number; remainingManDays?: number; effortWorkDays?: number }[];
  costControl?: { visibility?: string; estimateAtCompletion?: number | null; actual?: number; confidence?: string; varianceAtCompletion?: number };
  acceptanceToCash?: { eligibleForPayment?: number; unit?: string; blockedVolume?: number; blockers?: unknown[] };
  releaseReadiness?: { status?: string };
};
export type LeaderSyncResult = { leader: string; matchedRowCount: number; manDaysAdded: number; created: unknown[]; updated: unknown[] };
export type NavSummary = Record<string, { count: number; severity: "none" | "info" | "warning" | "danger" | string; label: string }>;
export type StaffMember = {
  id: string;
  employeeCode: string;
  fullName: string;
  employeeType: string;
  role: string;
  email: string;
  phone: string;
  department: string;
  isActive: boolean;
  resignDate: string | null;
  site: string;
  externalEmployeeCode?: string;
  legacyEmployeeCode?: string;
  externalRole?: string;
  baseSalaryDay?: number;
  startDate?: string;
  endDate?: string;
  note?: string;
  // Trạng thái trên QLDA: "active" = đang tham gia, "locked" = đã khóa.
  status?: string;
  hrProfile?: ({ projectMembership?: { status?: string } } & Record<string, Record<string, string> | undefined>) | null;
};
export type AssignPayload = {
  title: string;
  description: string;
  expectedOutput: string;
  dueAt: string;
  priority: string;
  recipient: { type: "project" | "user"; id?: string };
  includeAttachments: boolean;
};
export type MessageTag = { tag: string; kind: "label" | "hashtag" };
export type ChannelTag = MessageTag & { count: number };
export type SendPayload = {
  body: string;
  mentions: string[];
  attachmentIds: string[];
  quoteMessageId?: string;
};
export type Participant = {
  id: string;
  username: string;
  name: string;
  orgRole?: string;
  employeeCode?: string;
  channelRole?: ChannelRole;
  explicit?: boolean;
  joinedAt?: string | null;
};
export type MessageRevision = {
  action: "edit" | "recall";
  actor_id: string;
  previous_body: string;
  created_at: string;
};
import type { ProductionEntry, ProductionTask } from "./field/production";
import type { AttendanceDay, AttendanceRow, EditRequest } from "./field/attendance";
import type { Shipment } from "./field/receive";

export type AppNotification = {
  id: string;
  title: string;
  body: string;
  priority: "normal" | "important" | "urgent" | string;
  link: string | null;
  createdByName: string | null;
  createdAt: string;
  read: boolean;
};
export type AssetLog = { oldStatus?: string; newStatus?: string; refType?: string; refId?: string; changedAt?: string; reason?: string };
export type DirectoryUser = { id: string; employeeCode: string; fullName: string; title?: string; roleKey: string; status: string };
export type ChecklistItem = {
  id: string;
  code: string;
  title: string;
  description: string;
  status: string;
  severity: string;
  actionTab: string;
  manualOverride?: boolean;
  overrideReason?: string;
  evidence?: string;
};
export type HcnsPerson = { fullName?: string; employeeCode?: string };
export type HcnsProjectRequest = {
  requestId?: string;
  projectCode?: string;
  projectName?: string;
  investorName?: string;
  siteLocation?: string;
  operationStatus?: string;
  startDate?: string;
  endDate?: string;
  note?: string;
  leaders?: HcnsPerson[];
  personnel?: HcnsPerson[];
};
export type RegisterItem = { id: string; itemType: string; priority: string; title: string; ownerId?: string; dueDate?: string | null; description?: string; status: string };
export type ChangeRequest = { id: string; code?: string; title: string; description?: string; status: string; version?: number; scheduleImpactDays?: number; costImpact?: number };
export type ChangeImpact = { overall?: string; projectedForecastDate?: string | null; projectedEstimateAtCompletion?: number | null; blockers?: unknown[] };
export type Deliverable = { id: string; code?: string; name: string; requiredVolume?: number; unit?: string; status: string };
export type AcceptanceItem = { id: string; taskId: string; submittedVolume: number; acceptedVolume: number; rejectedVolume: number; unit?: string; reworkTaskId?: string | null };
export type AcceptanceRound = { id: string; code?: string; name: string; status: string; sentDate?: string; feedback?: string; items?: AcceptanceItem[] };
export type PlanImportPreview = {
  valid: boolean;
  rows: PlanItem[];
  errors?: { row: number; message: string }[];
  adjustments?: { itemNo: string; beforeStart: string; beforeEnd: string; afterStart: string; afterEnd: string }[];
};
export type Me = {
  id: string;
  username: string;
  fullName: string;
  email: string;
  phone: string;
  note: string;
  roleKey: string;
  mustChangePassword: boolean;
};
export type Bootstrap = {
  environment: "pilot" | "production";
  workspace: { id: string; name: string };
  actor: { id: string; name: string; role: string; username?: string; employeeCode?: string };
  channels: Channel[];
  counters: { unread: number; mentions: number };
};

// ---- Hôm nay / Phê duyệt (/api/workspace/today, /api/workspace/approvals) ----
export type OperationQueue = "overdue" | "dueToday" | "blocked" | "awaitingApproval" | "attention";
export type Operation = {
  id: string;
  type: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  queue: OperationQueue;
  category: string;
  projectId: string | null;
  projectName: string;
  title: string;
  message: string;
  evidence: string;
  actionLabel: string;
  link: string;
  dueAt: string | null;
};
export type TodayData = {
  generatedAt: string;
  date: string;
  role: string;
  scopeMode: "all" | "assigned";
  operations: {
    available: boolean;
    totals: { all: number; high: number; queues: Partial<Record<OperationQueue, number>> } | null;
    items: Operation[];
    limited: boolean;
  };
  mentions: {
    id: string;
    channelId: string;
    channelName: string;
    projectId: string | null;
    actorName: string;
    body: string;
    createdAt: string;
  }[];
  meetings: Meeting[];
  // Leader đã có báo cáo tiến độ (tin chat) được nhập hôm nay chưa.
  progressReport: { reportedToday: boolean };
  costApprovals?: number;
};
export type ApprovalsData = {
  generatedAt: string;
  operations: Operation[];
  operationsAvailable: boolean;
  costRequests: CostRequest[];
  costRequestsAvailable: boolean;
  totals: { operations: number; costRequests: number };
};
export type CostRecord = { id: string; status: string; amount: number; month: string; payload?: Record<string, unknown> };
export type Capabilities = {
  roleKey: string;
  scopeMode: "all" | "assigned";
  domains: Record<string, { state: "full" | "scoped" | "none"; projectScoped: boolean }>;
  // Quyền khai báo ở identity-service (user:manage, user:manage:subordinate, user:read…).
  permissions?: string[];
};

// Lỗi API kèm mã HTTP: phân biệt hết phiên (401) với lỗi nghiệp vụ mà không dò chuỗi.
export class ApiError extends Error {
  // details: danh sách lỗi chi tiết server trả kèm (vd. các dòng chặn gửi duyệt kế hoạch).
  constructor(
    message: string,
    readonly status: number,
    readonly details: { row?: number; itemNo?: string; message: string }[] = [],
  ) {
    super(message);
  }
}

const tokenKey = "qlda.session.token";
// crypto.randomUUID chỉ có trong secure context; pilot còn được mở qua
// http://<IP-LAN>, khi đó gọi thẳng sẽ làm hỏng nút gửi tin.
function clientId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
// Web QLDA lưu phiên ở sessionStorage["tkda-session"] = {token, user}. Hai app
// cùng origin nên dùng chung phiên: đăng nhập một nơi, mở nơi kia không phải
// đăng nhập lại (trong cùng tab trình duyệt).
const QLDA_SESSION_KEY = "tkda-session";
function qldaToken() {
  try {
    return JSON.parse(sessionStorage.getItem(QLDA_SESSION_KEY) || "null")?.token || "";
  } catch {
    return "";
  }
}
// Thứ tự lấy phiên: tab hiện tại → phiên QLDA của cùng tab (mở từ QLDA sang) →
// phiên Workspace đã ghi nhớ (mở tab mới không phải đăng nhập lại). Server vẫn
// kiểm hạn phiên (identity_sessions.expires_at); hết hạn thì clearSession().
function rememberedToken() {
  try {
    return localStorage.getItem(tokenKey) || "";
  } catch {
    return "";
  }
}
export const sessionToken = () =>
  sessionStorage.getItem(tokenKey) || qldaToken() || rememberedToken();
export function setSession(result: { token: string; user?: unknown }) {
  sessionStorage.setItem(tokenKey, result.token);
  try {
    localStorage.setItem(tokenKey, result.token);
  } catch {
    /* trình duyệt chặn lưu trữ: chỉ giữ trong tab */
  }
}
export async function logout() {
  const token = sessionToken();
  if (token)
    await fetch("/api/identity/logout", { method: "POST", headers: { authorization: `Bearer ${token}`, ...CLIENT_HEADER } }).catch(() => undefined);
  clearSession();
  sessionStorage.removeItem(QLDA_SESSION_KEY);
}
export function clearSession() {
  sessionStorage.removeItem(tokenKey);
  try {
    localStorage.removeItem(tokenKey);
  } catch {
    /* bỏ qua */
  }
}
// "pilot" khi chạy môi trường thử nghiệm tách dữ liệu; lấy từ bootstrap.
let environment = "production";
export function setEnvironment(value: string) {
  environment = value || "production";
}
export const isPilot = () => environment === "pilot";
const workspaceApiPath = (path: string) =>
  path.startsWith("/api/") ? `/workspace-api/${path.slice(5)}` : path;
// Mở một màn của web QLDA trong cùng tab, mang theo phiên hiện tại.
export async function openInQlda(hash: string) {
  if (isPilot() && (location.hostname === "ql-tkda.cloud" || location.hostname === "www.ql-tkda.cloud")) {
    window.alert("Workspace pilot đang tách biệt dữ liệu. Hãy mở QLDA ở tab riêng để tránh trộn phiên đăng nhập.");
    window.open(`/${hash.startsWith("#") ? hash : `#${hash}`}`, "_blank", "noopener,noreferrer");
    return;
  }
  const token = sessionToken();
  if (token && qldaToken() !== token) {
    const response = await fetch("/api/identity/me", { headers: { authorization: `Bearer ${token}` } });
    if (response.ok) sessionStorage.setItem(QLDA_SESSION_KEY, JSON.stringify({ token, user: await response.json() }));
  }
  location.assign(`/${hash.startsWith("#") ? hash : `#${hash}`}`);
}
export function setSessionToken(token: string) {
  setSession({ token });
}
// Gắn vào mọi request để audit_logs ghi được thao tác đến từ Workspace.
const CLIENT_HEADER = { "x-qlda-client": "workspace" };
export type TypingEvent = {
  channelId: string;
  parentMessageId: string | null;
  userId: string;
  name: string;
  at: number;
};
export type PresenceEvent = { userId: string; online: boolean; at: string };
export type StreamHandlers = {
  change?: () => void;
  typing?: (event: TypingEvent) => void;
  presence?: (event: PresenceEvent) => void;
  ready?: () => void;
};

export async function workspaceEventStream(handlers: StreamHandlers, signal: AbortSignal) {
  const response = await fetch(workspaceApiPath("/api/workspace/events"), {
    headers: { ...CLIENT_HEADER, authorization: `Bearer ${sessionToken()}` },
    signal,
  });
  if (!response.ok || !response.body) throw new Error("Realtime unavailable");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  while (!signal.aborted) {
    const { done, value } = await reader.read();
    if (done) break;
    buffered += decoder.decode(value, { stream: true });
    const frames = buffered.split("\n\n");
    buffered = frames.pop() || "";
    for (const frame of frames) {
      const name = /^event: ?(.+)$/m.exec(frame)?.[1]?.trim();
      const data = frame
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .join("\n");
      if (name === "change") handlers.change?.();
      else if (name === "ready") handlers.ready?.();
      else if ((name === "typing" || name === "presence") && data) {
        try {
          const payload = JSON.parse(data);
          if (name === "typing") handlers.typing?.(payload);
          else handlers.presence?.(payload);
        } catch {
          /* khung hỏng: bỏ qua */
        }
      }
    }
  }
}
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = sessionToken();
  const response = await fetch(workspaceApiPath(path), {
    ...init,
    headers: {
      "content-type": "application/json",
      ...CLIENT_HEADER,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.headers || {}),
    },
  });
  if (!response.ok) {
    const body = await response
      .json()
      .catch(() => ({ error: "Yêu cầu thất bại" }));
    throw new ApiError(body.error || `HTTP ${response.status}`, response.status, Array.isArray(body.details) ? body.details : []);
  }
  // DELETE của QLDA trả 204 không có nội dung.
  if (response.status === 204) return {} as T;
  return response.json();
}
// Tải file nhị phân (mẫu/xuất Excel, PDF) từ project-service rồi lưu về máy.
export async function downloadFile(path: string, filename: string) {
  const response = await fetch(workspaceApiPath(path), { headers: { ...CLIENT_HEADER, authorization: `Bearer ${sessionToken()}` } });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    let message = text;
    try {
      message = (JSON.parse(text) as { error?: string }).error || text;
    } catch {
      // Không phải JSON: giữ nguyên nội dung.
    }
    throw new Error(message || `Không tải được tệp (${response.status})`);
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
// Nhập file .xlsx đúng mẫu hệ thống (gửi thẳng nội dung file như uploadXlsx của QLDA).
export async function uploadXlsx<T>(path: string, file: File): Promise<T> {
  if (!file.name.toLowerCase().endsWith(".xlsx")) throw new Error("Vui lòng chọn file .xlsx đúng mẫu đã tải từ hệ thống.");
  const response = await fetch(workspaceApiPath(path), {
    method: "POST",
    headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ...CLIENT_HEADER, authorization: `Bearer ${sessionToken()}` },
    body: await file.arrayBuffer(),
  });
  const data = (response.headers.get("content-type") || "").includes("application/json") ? await response.json() : { error: await response.text() };
  if (!response.ok) throw new Error(data.error || `Tải tệp Excel lên thất bại (${response.status})`);
  return data as T;
}
// Tải file Excel do project-service dựng (cùng endpoint web QLDA dùng).
export async function downloadWorkbookFile(projectId: string | null, filename: string, sheets: unknown[]) {
  const path = projectId ? `/api/projects/${projectId}/exports/workbook` : "/api/projects/workbook";
  const response = await fetch(workspaceApiPath(path), {
    method: "POST",
    headers: { "content-type": "application/json", ...CLIENT_HEADER, authorization: `Bearer ${sessionToken()}` },
    body: JSON.stringify({ filename, sheets }),
  });
  if (!response.ok) throw new Error((await response.text().catch(() => "")) || `Không tải được tệp Excel (${response.status})`);
  return response.blob();
}
export const api = {
  login: (username: string, password: string) =>
    request<{ token: string; user?: unknown }>("/api/identity/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  bootstrap: () => request<Bootstrap>("/api/workspace/bootstrap"),
  // Thông báo dùng chung với web QLDA (/api/notify → project-service /notifications).
  notifications: () => request<AppNotification[]>("/api/notify"),
  unreadNotifications: () => request<{ count: number }>("/api/notify/unread-count"),
  readNotification: (id: string) => request<{ status: string }>(`/api/notify/${id}/read`, { method: "POST" }),
  readAllNotifications: () => request<{ status: string }>("/api/notify/read-all", { method: "POST" }),
  // Soạn & gửi thông báo (như hộp "Gửi thông báo" của QLDA); server kiểm quyền theo phạm vi.
  sendNotification: (payload: Record<string, unknown>) => request<{ id: string; recipients: number }>("/api/notify", { method: "POST", body: JSON.stringify(payload) }),
  // Tài khoản (identity-service, cùng API web QLDA dùng).
  me: () => request<Me>("/api/identity/me"),
  // Xác nhận lại mật khẩu trước thao tác nhạy cảm (mở khóa sửa dự toán như QLDA).
  reauth: (password: string) => request<unknown>("/api/identity/reauth", { method: "POST", body: JSON.stringify({ password }) }),
  changePassword: (userId: string, currentPassword: string, newPassword: string) =>
    request<{ status: string }>(`/api/identity/users/${userId}/password`, {
      method: "PUT",
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  updateProfile: (userId: string, payload: { fullName: string; email: string; phone: string; note: string }) =>
    request<Me>(`/api/identity/users/${userId}/profile`, { method: "PUT", body: JSON.stringify(payload) }),
  bots: () => request<WorkspaceBot[]>("/api/workspace/bots"),
  updateBot: (id: string, payload: Record<string, unknown>) =>
    request<WorkspaceBot>(`/api/workspace/bots/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  createChannel: (payload: Record<string, unknown>) =>
    request<Channel>("/api/workspace/channels", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  users: (projectId = "") =>
    request<WorkspaceUser[]>(
      `/api/workspace/users${projectId ? `?projectId=${projectId}` : ""}`,
    ),
  channelCandidates: (channelId: string) =>
    request<WorkspaceUser[]>(`/api/workspace/users?channelId=${channelId}`),
  channelMembers: (channelId: string) =>
    request<ChannelMember[]>(`/api/workspace/channels/${channelId}/members`),
  replaceChannelMembers: (
    channelId: string,
    members: { userId: string; role: string }[],
  ) =>
    request<ChannelMember[]>(`/api/workspace/channels/${channelId}/members`, {
      method: "PUT",
      body: JSON.stringify({ members }),
    }),
  updateChannel: (channelId: string, payload: Record<string, unknown>) =>
    request<Channel>(`/api/workspace/channels/${channelId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  messages: (
    channelId: string,
    options: {
      q?: string;
      pinned?: boolean;
      parentId?: string;
      tag?: string;
      before?: string;
      limit?: number;
    } = {},
  ) => {
    const query = new URLSearchParams();
    if (options.q) query.set("q", options.q);
    if (options.pinned) query.set("pinned", "1");
    if (options.parentId) query.set("parentId", options.parentId);
    if (options.tag) query.set("tag", options.tag);
    if (options.before) query.set("before", options.before);
    if (options.limit) query.set("limit", String(options.limit));
    return request<Message[]>(
      `/api/workspace/channels/${channelId}/messages${query.size ? `?${query}` : ""}`,
    );
  },
  participants: (channelId: string) =>
    request<Participant[]>(`/api/workspace/channels/${channelId}/participants`),
  send: (channelId: string, payload: SendPayload) =>
    request<Message>(`/api/workspace/channels/${channelId}/messages`, {
      method: "POST",
      body: JSON.stringify({ clientId: clientId(), ...payload }),
    }),
  markRead: (messageId: string) =>
    request<{ marked: number }>(`/api/workspace/messages/${messageId}/read`, {
      method: "POST",
      body: "{}",
    }),
  reply: (messageId: string, payload: SendPayload) =>
    request<Message>(`/api/workspace/messages/${messageId}/replies`, {
      method: "POST",
      body: JSON.stringify({ clientId: clientId(), ...payload }),
    }),
  react: (messageId: string, emoji: string) =>
    request<Message>(`/api/workspace/messages/${messageId}/reactions`, {
      method: "POST",
      body: JSON.stringify({ emoji }),
    }),
  setLabels: (messageId: string, labels: string[]) =>
    request<Message>(`/api/workspace/messages/${messageId}/labels`, {
      method: "PUT",
      body: JSON.stringify({ labels }),
    }),
  channelTags: (channelId: string) =>
    request<ChannelTag[]>(`/api/workspace/channels/${channelId}/tags`),
  presence: () =>
    request<{ online: string[]; lastSeen: Record<string, string> }>("/api/workspace/presence"),
  typing: (channelId: string, parentMessageId?: string) =>
    request(`/api/workspace/channels/${channelId}/typing`, {
      method: "POST",
      body: JSON.stringify({ parentMessageId: parentMessageId || null }),
    }),
  messageReaders: (messageId: string) =>
    request<{
      readers: { id: string; name: string; readAt: string }[];
      unread: { id: string; name: string }[];
    }>(`/api/workspace/messages/${messageId}/readers`),
  hideMessage: (messageId: string) =>
    request(`/api/workspace/messages/${messageId}/hide`, { method: "POST", body: "{}" }),
  channelInfo: (channelId: string) => request<RoomInfo>(`/api/workspace/channels/${channelId}/info`),
  channelFiles: (channelId: string, filters: { kind?: string; q?: string; sender?: string; offset?: number } = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value) query.set(key, String(value));
    return request<{ items: ChannelFile[]; hasMore: boolean; counts: Partial<Record<FileKind, number>> }>(
      `/api/workspace/channels/${channelId}/files${query.size ? `?${query}` : ""}`,
    );
  },
  channelLinks: (channelId: string) => request<ChannelLink[]>(`/api/workspace/channels/${channelId}/links`),
  setPrefs: (channelId: string, prefs: Partial<RoomInfo["prefs"]>) =>
    request<RoomInfo["prefs"]>(`/api/workspace/channels/${channelId}/prefs`, {
      method: "PUT",
      body: JSON.stringify(prefs),
    }),
  leaveChannel: (channelId: string) =>
    request(`/api/workspace/channels/${channelId}/leave`, { method: "POST", body: "{}" }),
  addMembers: (channelId: string, userIds: string[], role: ChannelRole) =>
    request<Participant[]>(`/api/workspace/channels/${channelId}/members`, {
      method: "POST",
      body: JSON.stringify({ userIds, role }),
    }),
  updateMember: (channelId: string, userId: string, role: ChannelRole) =>
    request<Participant[]>(`/api/workspace/channels/${channelId}/members/${userId}`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    }),
  removeMember: (channelId: string, userId: string) =>
    request<Participant[]>(`/api/workspace/channels/${channelId}/members/${userId}`, { method: "DELETE" }),
  convertToWorkItem: (messageId: string, payload: AssignPayload) =>
    request<{ items: { id: string; code: string }[]; message: Message }>(
      `/api/workspace/messages/${messageId}/convert-to-work-item`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  messageWorkItems: (messageId: string) =>
    request<WorkCard[]>(`/api/workspace/messages/${messageId}/work-items`),
  workAssignees: (channelId: string) =>
    request<WorkAssignee[]>(`/api/workspace/work-assignees?channelId=${channelId}`),
  // ---- Hộp việc: dùng thẳng API QLDA (đã có kiểm quyền + audit) ----
  workItems: (filters: Record<string, string>) => {
    const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
    return request<{ rows: WorkItem[]; summary: WorkSummary }>(`/api/projects/work-items?${query}`);
  },
  workItem: (id: string) => request<WorkDetail>(`/api/projects/work-items/${id}`),
  workComment: (id: string, note: string) =>
    request<WorkEvent[]>(`/api/projects/work-items/${id}/comments`, { method: "POST", body: JSON.stringify({ note }) }),
  createWorkItem: (payload: Record<string, unknown>) =>
    request<{ items: WorkItem[] }>("/api/projects/work-items", { method: "POST", body: JSON.stringify(payload) }),
  reportForm: (id: string) => request<ReportForm>(`/api/projects/work-items/${id}/report-form`),
  uploadWorkFile: async (workItemId: string, file: File, purpose: "source" | "result") => {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    return request<{ id: string; name: string }>("/api/projects/files", {
      method: "POST",
      body: JSON.stringify({ name: file.name, type: file.type, dataUrl, workItemId, purpose, kind: "operational-work" }),
    });
  },
  fetchProjectFile: async (attachmentId: string) => {
    const response = await fetch(workspaceApiPath(`/api/projects/files/${attachmentId}/download`), {
      headers: { ...CLIENT_HEADER, authorization: `Bearer ${sessionToken()}` },
    });
    if (!response.ok) throw new Error("Không thể tải file");
    return response.blob();
  },
  // Đề nghị thanh toán / công tác phí (API QLDA, xem cost/requests.ts).
  costRequests: (projectId: string, kind: CostKind) =>
    request<CostRecord[]>(`/api/projects/${projectId}/${KIND_ROUTE[kind]}`),
  saveCostRequest: (projectId: string, kind: CostKind, payload: Record<string, unknown>, id?: string) =>
    request<CostRecord>(`/api/projects/${projectId}/${KIND_ROUTE[kind]}${id ? `/${encodeURIComponent(id)}` : ""}`, {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(payload),
    }),
  costRequestAction: (projectId: string, kind: CostKind, id: string, action: "submit" | "pm-review" | "admin-review", body: Record<string, unknown> = {}) =>
    request<Record<string, unknown>>(`/api/projects/${projectId}/${KIND_ROUTE[kind]}/${encodeURIComponent(id)}/${action}`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteCostRequest: (projectId: string, kind: CostKind, id: string, reason: string) =>
    request<{ ok: boolean }>(`/api/projects/${projectId}/${KIND_ROUTE[kind]}/${encodeURIComponent(id)}`, {
      method: "DELETE",
      body: JSON.stringify({ reason }),
    }),
  // Bảng chi phí dự án (cost-store) và kỳ lương — chỉ đọc; duyệt đi qua API chuyên dụng
  // (costs/salary/:id/review, costs/equipment/:id/approve) như QLDA, không PUT cả cost-store.
  costStore: (projectId: string) => request<{ state: Partial<CostStore>; updatedAt: string | null }>(`/api/projects/${projectId}/cost-store`),
  payroll: (projectId: string) => request<PayrollPeriod[]>(`/api/projects/${projectId}/payroll`),
  // Profile lương CTV theo giai đoạn (QLDA: salary-profiles) và quy tắc chuyên cần.
  salaryProfiles: (projectId: string) => request<SalaryProfile[]>(`/api/projects/${projectId}/salary-profiles`),
  saveSalaryProfile: (projectId: string, body: Omit<SalaryProfile, "id">, id?: string) =>
    request<SalaryProfile>(`/api/projects/${projectId}/salary-profiles${id ? `/${encodeURIComponent(id)}` : ""}`, {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(body),
    }),
  deleteSalaryProfile: (projectId: string, id: string) =>
    request<void>(`/api/projects/${projectId}/salary-profiles/${encodeURIComponent(id)}`, { method: "DELETE" }),
  // Server hợp nhất {...cũ, ...mới} và giữ các nhóm bản ghi không gửi lên, nên chỉ gửi đúng phần đổi.
  patchCostStore: (projectId: string, state: Partial<CostStore>) =>
    request<{ state: Partial<CostStore>; updatedAt: string | null }>(`/api/projects/${projectId}/cost-store`, {
      method: "PUT",
      body: JSON.stringify({ state }),
    }),
  calculatePayroll: (projectId: string, fromDate: string, toDate: string) =>
    request<PayrollPeriod>(`/api/projects/${projectId}/payroll`, { method: "POST", body: JSON.stringify({ fromDate, toDate }) }),
  reviewSalaryCost: (projectId: string, id: string, body: { decision: "approve" | "reject"; reason: string; lines?: CostLine[] }) =>
    request<CostItem>(`/api/projects/${projectId}/costs/salary/${encodeURIComponent(id)}/review`, { method: "POST", body: JSON.stringify(body) }),
  approveEquipmentCost: (projectId: string, id: string, body: { reason: string; lines: CostLine[] }) =>
    request<CostItem>(`/api/projects/${projectId}/costs/equipment/${encodeURIComponent(id)}/approve`, { method: "POST", body: JSON.stringify(body) }),
  // Chứng từ dự án (kind "payment" như QLDA); server nhận tối đa 10MB/tệp.
  uploadProjectFile: async (projectId: string, file: File, kind: string) => {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    return request<EvidenceFile>("/api/projects/files", {
      method: "POST",
      body: JSON.stringify({ projectId, kind, name: file.name, type: file.type, size: file.size, dataUrl }),
    });
  },
  projects: () => request<ProjectLite[]>("/api/projects"),
  projectList: () => request<Project[]>("/api/projects"),
  project: (id: string, summary = false) => request<Project>(`/api/projects/${id}${summary ? "?summary=1" : ""}`),
  projectHealth: (id: string) => request<ProjectHealth>(`/api/projects/${id}/health`),
  projectControlRoom: (id: string) => request<ControlRoom>(`/api/projects/${id}/control-room`),
  projectIntelligence: (id: string) => request<ProjectIntelligence>(`/api/projects/${id}/intelligence`),
  // Lấy công Leader từ API chấm công và gắn vào đầu việc Leader (nút "Lấy công Leader" của QLDA).
  syncLeaderAttendance: (id: string) => request<LeaderSyncResult>(`/api/projects/${id}/leader-attendance/sync`, { method: "POST", body: "{}" }),
  projectMilestones: (id: string) => request<Milestone[]>(`/api/projects/${id}/milestones`),
  projectNav: (id: string) => request<{ items: NavSummary }>(`/api/projects/${id}/navigation-summary`),
  projectStaff: (id: string) => request<StaffMember[]>(`/api/projects/${id}/staff`),
  // Dự án: tạo/sửa/xóa, khóa Leader, checklist khởi tạo (API web QLDA dùng).
  directory: () => request<DirectoryUser[]>("/api/identity/directory"),
  saveProject: (payload: Record<string, unknown>, id?: string) =>
    request<Project>(id ? `/api/projects/${id}` : "/api/projects", { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }),
  deleteProject: (id: string, reason: string) => request<{ ok?: boolean }>(`/api/projects/${id}`, { method: "DELETE", body: JSON.stringify({ reason }) }),
  leaderLock: (id: string, locked: boolean, reason: string) =>
    request<Project>(`/api/projects/${id}/leader-lock`, { method: "PUT", body: JSON.stringify({ locked, reason }) }),
  projectChecklist: (id: string) => request<ChecklistItem[]>(`/api/projects/${id}/checklist`),
  hcnsProjectRequests: (keyword: string, status: string) => {
    const q = new URLSearchParams({ limit: "500", source: "checkin", scope: "all" });
    if (keyword) q.set("keyword", keyword);
    if (status && status !== "all") q.set("status", status);
    return request<{ rows: HcnsProjectRequest[] }>(`/api/projects/integrations/hcns/project-requests?${q}`);
  },
  // Công việc (WBS) — API của tab Công việc QLDA.
  wbsTasks: (projectId: string) => request<WbsTask[]>(`/api/projects/${projectId}/tasks`),
  saveTask: (projectId: string, payload: Record<string, unknown>, id?: string) =>
    request<WbsTask>(`/api/projects/${projectId}/tasks${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }),
  transitionTask: (projectId: string, id: string, action: string, reason: string) =>
    request<WbsTask>(`/api/projects/${projectId}/tasks/${id}/transition`, { method: "POST", body: JSON.stringify({ action, reason }) }),
  deleteTask: (projectId: string, id: string, reason: string) =>
    request(`/api/projects/${projectId}/tasks/${id}`, { method: "DELETE", body: JSON.stringify({ reason }) }),
  bulkDeleteTasks: (projectId: string, taskIds: string[], reason: string) =>
    request<{ deleted: number }>(`/api/projects/${projectId}/tasks/bulk-delete`, { method: "POST", body: JSON.stringify({ taskIds, reason }) }),
  syncPlanDates: (projectId: string) =>
    request<{ applied?: unknown[]; planVersion?: number }>(`/api/projects/${projectId}/plan-wbs-check/apply`, { method: "POST", body: "{}" }),
  deliveryOutputConfig: (projectId: string) =>
    request<{ rows: { taskId: string; taskName: string; volumeUnit: string; deliveryOutputFactor: number }[] }>(`/api/projects/${projectId}/delivery-output-config`),
  saveDeliveryOutputConfig: (projectId: string, rows: { taskId: string; deliveryOutputFactor: number }[]) =>
    request<{ applied?: unknown[] }>(`/api/projects/${projectId}/delivery-output-config`, { method: "PATCH", body: JSON.stringify({ rows }) }),
  // Rủi ro/vấn đề (RAID) và Yêu cầu thay đổi (CR).
  registerItems: (projectId: string) => request<RegisterItem[]>(`/api/projects/${projectId}/register`),
  saveRegisterItem: (projectId: string, payload: Record<string, unknown>, id?: string) =>
    request<RegisterItem>(`/api/projects/${projectId}/register${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }),
  changeRequests: (projectId: string) => request<ChangeRequest[]>(`/api/projects/${projectId}/changes`),
  saveChangeRequest: (projectId: string, payload: Record<string, unknown>, id?: string) =>
    request<ChangeRequest>(`/api/projects/${projectId}/changes${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }),
  changeAction: (projectId: string, id: string, action: "submit" | "approve" | "reject", reason: string, version?: number) =>
    request<ChangeRequest>(`/api/projects/${projectId}/changes/${id}/${action}`, { method: "POST", body: JSON.stringify({ reason, version }) }),
  changeImpact: (projectId: string, id: string) => request<ChangeImpact>(`/api/projects/${projectId}/changes/${id}/impact`),
  // Bàn giao & nghiệm thu.
  deliverables: (projectId: string) => request<Deliverable[]>(`/api/projects/${projectId}/deliverables`),
  saveDeliverable: (projectId: string, payload: Record<string, unknown>, id?: string) =>
    request<Deliverable>(`/api/projects/${projectId}/deliverables${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }),
  acceptances: (projectId: string) => request<AcceptanceRound[]>(`/api/projects/${projectId}/acceptances`),
  saveAcceptance: (projectId: string, payload: Record<string, unknown>, id?: string) =>
    request<AcceptanceRound>(`/api/projects/${projectId}/acceptances${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }),
  createRework: (projectId: string, roundId: string, itemId: string) =>
    request(`/api/projects/${projectId}/acceptances/${roundId}/create-rework`, { method: "POST", body: JSON.stringify({ itemId, note: "Tạo từ kết quả nghiệm thu không đạt" }) }),
  // Hợp đồng + thông tin hợp đồng/phạm vi (charter).
  contracts: (projectId: string) => request<ContractsState>(`/api/projects/${projectId}/contracts`),
  saveContract: (projectId: string, payload: Record<string, unknown>, id?: string) =>
    request<Contract>(`/api/projects/${projectId}/contracts${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }),
  saveContractReview: (projectId: string, payload: Record<string, unknown>) =>
    request(`/api/projects/${projectId}/contracts/reviews`, { method: "POST", body: JSON.stringify(payload) }),
  saveContractAppendix: (projectId: string, payload: Record<string, unknown>, id?: string) =>
    request(`/api/projects/${projectId}/contracts/appendices${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }),
  charter: (projectId: string) => request<Charter>(`/api/projects/${projectId}/charter`),
  saveCharter: (projectId: string, payload: Charter) => request<Charter>(`/api/projects/${projectId}/charter`, { method: "PUT", body: JSON.stringify(payload) }),
  // Kế hoạch thi công (phiên bản, duyệt, nhập/dán, đối chiếu WBS).
  constructionPlans: (projectId: string) => request<ConstructionPlan[]>(`/api/projects/${projectId}/construction-plans`),
  saveConstructionPlan: (projectId: string, payload: Record<string, unknown>, id?: string) =>
    request<ConstructionPlan>(`/api/projects/${projectId}/construction-plans${id ? `/${id}` : ""}`, { method: id ? "PATCH" : "POST", body: JSON.stringify(payload) }),
  planAction: (projectId: string, id: string, action: "submit" | "approve" | "reject" | "create-revision", reason = "") =>
    request<ConstructionPlan>(`/api/projects/${projectId}/construction-plans/${id}/${action}`, { method: "POST", body: JSON.stringify({ reason }) }),
  deleteConstructionPlan: (projectId: string, id: string, reason: string) =>
    request(`/api/projects/${projectId}/construction-plans/${id}`, { method: "DELETE", body: JSON.stringify({ reason }) }),
  planImportPreview: (projectId: string, body: { pastedText?: string; fitParentDates?: boolean; fileBase64?: string }) =>
    request<PlanImportPreview>(`/api/projects/${projectId}/construction-plans/import-preview`, { method: "POST", body: JSON.stringify(body) }),
  progressDetail: (projectId: string) => request<ProgressDetail>(`/api/projects/${projectId}/progress-detail`),
  auditLogs: (projectId: string) =>
    request<AuditLog[] | { rows: AuditLog[] }>(`/api/projects/audit-logs?projectId=${encodeURIComponent(projectId)}&limit=200`).then((r) => (Array.isArray(r) ? r : r.rows || [])),
  // Thêm/sửa nhân sự dự án: POST là upsert theo mã NV (như QLDA).
  saveProjectStaff: (projectId: string, payload: Record<string, unknown>) =>
    request<StaffMember>(`/api/projects/${projectId}/staff`, { method: "POST", body: JSON.stringify(payload) }),
  deleteProjectStaff: (projectId: string, staffId: string, reason: string) =>
    request<{ ok: boolean }>(`/api/projects/${projectId}/staff/${staffId}`, { method: "DELETE", body: JSON.stringify({ reason }) }),
  syncCheckinStaff: (projectId: string, from: string, to: string) =>
    request<{ synced?: unknown[] }>(`/api/projects/${projectId}/checkin-staff-sync?from=${from}&to=${to}&limit=500`, { method: "POST", body: "{}" }),
  locateMessage: (messageId: string) =>
    request<{ messageId: string; channelId: string; parentMessageId: string | null; recalled: boolean }>(
      `/api/workspace/messages/${messageId}/locate`,
    ),
  workAction: (workItemId: string, action: WorkAction, payload: Record<string, unknown> = {}) =>
    request(`/api/projects/work-items/${workItemId}/${action}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  fetchAttachmentBlob: async (attachmentId: string) => {
    const response = await fetch(
      workspaceApiPath(`/api/workspace/attachments/${attachmentId}/download`),
      { headers: { ...CLIENT_HEADER, authorization: `Bearer ${sessionToken()}` } },
    );
    if (!response.ok) throw new Error("Không thể tải file");
    return response.blob();
  },
  pin: (messageId: string) =>
    request<Message>(`/api/workspace/messages/${messageId}/pin`, {
      method: "POST",
      body: "{}",
    }),
  editMessage: (messageId: string, body: string) =>
    request<Message>(`/api/workspace/messages/${messageId}`, {
      method: "PATCH",
      body: JSON.stringify({ body }),
    }),
  recallMessage: (messageId: string) =>
    request<Message>(`/api/workspace/messages/${messageId}`, {
      method: "PATCH",
      body: JSON.stringify({ action: "recall" }),
    }),
  messageHistory: (messageId: string) =>
    request<MessageRevision[]>(`/api/workspace/messages/${messageId}/history`),
  uploadAttachment: async (channelId: string, file: File) => {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    return request<{ id: string; name: string; type: string; size: number }>(
      `/api/workspace/channels/${channelId}/attachments`,
      {
        method: "POST",
        body: JSON.stringify({ name: file.name, type: file.type, dataUrl }),
      },
    );
  },
  downloadAttachment: async (attachmentId: string, name: string) => {
    const response = await fetch(
      workspaceApiPath(`/api/workspace/attachments/${attachmentId}/download`),
      { headers: { ...CLIENT_HEADER, authorization: `Bearer ${sessionToken()}` } },
    );
    if (!response.ok) throw new Error("Không thể tải file");
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  today: () => request<TodayData>("/api/workspace/today"),
  approvals: () => request<ApprovalsData>("/api/workspace/approvals"),
  // ---- Hiện trường: dùng thẳng API QLDA (kiểm quyền + audit ở project-service) ----
  // Nhập chấm công (cùng API web QLDA dùng).
  checkinAttendance: (projectId: string, date: string, all = false) =>
    request<{ rows: CheckinRow[]; query?: { date?: string } }>(
      `/api/projects/${projectId}/checkin-attendance?date=${date}&limit=500${all ? "&scope=all" : ""}`,
    ),
  attendanceRange: (projectId: string, fromDate: string, toDate: string) =>
    request<AttendanceRow[]>(`/api/projects/${projectId}/attendance?fromDate=${fromDate}&toDate=${toDate}`),
  updateAttendance: (projectId: string, id: string, payload: Record<string, unknown>) =>
    request<AttendanceRow>(`/api/projects/${projectId}/attendance/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
  createAttendance: (projectId: string, payload: Record<string, unknown>) =>
    request<AttendanceRow>(`/api/projects/${projectId}/attendance`, { method: "POST", body: JSON.stringify(payload) }),
  addProjectStaff: (projectId: string, payload: Record<string, unknown>) =>
    request<StaffMember>(`/api/projects/${projectId}/staff`, { method: "POST", body: JSON.stringify(payload) }),
  projectTasks: (projectId: string) => request<ProductionTask[]>(`/api/projects/${projectId}/tasks`),
  production: (projectId: string, from = "", to = "") =>
    request<ProductionEntry[]>(`/api/projects/${projectId}/production${from ? `?fromDate=${from}&toDate=${to || from}` : ""}`),
  saveProduction: (projectId: string, op: { method: "POST" | "PATCH" | "DELETE"; id?: string; body: unknown }) =>
    request<ProductionEntry | Record<string, never>>(`/api/projects/${projectId}/production${op.id ? `/${op.id}` : ""}`, {
      method: op.method,
      body: JSON.stringify(op.body),
    }),
  confirmProduction: (projectId: string, id: string) =>
    request<ProductionEntry>(`/api/projects/${projectId}/production/${id}/confirm`, { method: "POST", body: "{}" }),
  attendance: (projectId: string, date: string) =>
    request<AttendanceRow[]>(`/api/projects/${projectId}/attendance?fromDate=${date}&toDate=${date}`),
  deleteAttendance: (projectId: string, id: string, reason: string) =>
    request(`/api/projects/${projectId}/attendance/${id}`, { method: "DELETE", body: JSON.stringify({ reason }) }),
  reviewAttendanceDay: (projectId: string, date: string, status: "pm_approved" | "rejected", reason: string, confirmUnresolvedIssues = false) =>
    request(`/api/projects/${projectId}/attendance/review/${date}/approve`, {
      method: "POST",
      body: JSON.stringify({ status, reason, confirmUnresolvedIssues }),
    }),
  attendanceDays: (projectId: string, from: string, to: string) =>
    request<AttendanceDay[]>(`/api/projects/${projectId}/attendance/review?fromDate=${from}&toDate=${to}`),
  attendanceEditRequests: (projectId: string, date: string) =>
    request<EditRequest[]>(`/api/projects/${projectId}/attendance/edit-requests?fromDate=${date}&toDate=${date}`),
  requestAttendanceEdit: (projectId: string, workDate: string, reason: string) =>
    request<EditRequest>(`/api/projects/${projectId}/attendance/edit-requests`, { method: "POST", body: JSON.stringify({ workDate, reason }) }),
  reviewAttendanceEdit: (projectId: string, id: string, status: "approved" | "rejected", reason: string) =>
    request<EditRequest>(`/api/projects/${projectId}/attendance/edit-requests/${id}/review`, {
      method: "POST",
      body: JSON.stringify({ status, reason }),
    }),
  // Thiết bị dự án (API tài sản của QLDA).
  equipmentState: (projectId: string) =>
    request<{ inProject?: CompanyAsset[]; external?: ExternalEquipment[]; inTransit?: Shipment[] }>(`/api/projects/assets/projects/${projectId}/equipment-state`),
  assetHistory: (assetId: string) =>
    request<{ asset?: CompanyAsset & { currentHolderType?: string }; statusLogs?: AssetLog[]; logs?: AssetLog[]; shipments?: (Shipment & { exceptionType?: string; exceptionNote?: string; receivedAt?: string })[] }>(
      `/api/projects/assets/assets/${assetId}/history`,
    ),
  reportAssetDamage: (assetId: string, reason: string, user: string) =>
    request(`/api/projects/assets/assets/${assetId}/damage`, { method: "POST", body: JSON.stringify({ userId: user, severity: "HIGH", reason, symptomNote: reason }) }),
  resolveAssetMaintenance: (assetId: string, reason: string) =>
    request(`/api/projects/assets/assets/${assetId}/maintenance/resolve`, { method: "POST", body: JSON.stringify({ reason }) }),
  createExternalBatch: (projectId: string, payload: Record<string, unknown>) =>
    request(`/api/projects/assets/projects/${projectId}/external-equipment/batch`, { method: "POST", body: JSON.stringify(payload) }),
  updateExternalEquipment: (id: string, payload: Record<string, unknown>) =>
    request(`/api/projects/assets/external-equipment/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
  returnExternalEquipment: (id: string, reason: string, condition: string) =>
    request(`/api/projects/assets/external-equipment/${id}/return`, {
      method: "POST",
      body: JSON.stringify({ actualReturnDate: new Date().toISOString().slice(0, 10), conditionOnReturn: condition, reason, status: "RETURNED" }),
    }),
  convertExternalEquipment: (id: string, assetCode: string, deviceQr: string, reason: string) =>
    request(`/api/projects/assets/external-equipment/${id}/convert-to-asset`, { method: "POST", body: JSON.stringify({ assetCode, deviceQr, reason }) }),
  pendingShipments: (projectId: string) => request<Shipment[]>(`/api/projects/assets/projects/${projectId}/pending-shipments`),
  // Gửi người nhận giống web QLDA (mã nhân viên + vai trò) để dữ liệu nhận phiếu cùng định dạng.
  receiveShipment: (shipmentId: string, items: unknown[], user: { employeeCode?: string; username?: string; role: string }) =>
    request<Shipment>(`/api/projects/assets/shipments/${shipmentId}/receive`, {
      method: "POST",
      body: JSON.stringify({ userId: user.employeeCode || user.username || "", role: user.role, items }),
    }),
  // Quản lý tài sản phòng (màn #/assets của QLDA; server chỉ cho Admin — isAssetAdmin).
  roomAssets: (query = "") => request<RoomAsset[]>(`/api/projects/assets/assets${query ? `?${query}` : ""}`),
  roomAssetPage: (query: URLSearchParams) => request<Page<RoomAsset>>(`/api/projects/assets/assets?${query}`),
  saveAsset: (payload: Record<string, unknown>, id?: string) =>
    request<RoomAsset>(id ? `/api/projects/assets/assets/${id}` : "/api/projects/assets/assets", { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }),
  roomExternal: (query: URLSearchParams) => request<RoomExternal[] | { rows: RoomExternal[] }>(`/api/projects/assets/external-equipment${query.size ? `?${query}` : ""}`),
  roomExternalSummary: () => request<{ summary?: { active?: number; activeCost?: number } }>("/api/projects/assets/external-equipment?summary=true"),
  roomShipments: (query: URLSearchParams) => request<Page<RoomShipment> | RoomShipment[]>(`/api/projects/assets/shipments?${query}`),
  // Tạo phiếu rồi chuyển ngay (QLDA: handleAssetTransferSubmit gọi POST shipments → dispatch).
  createShipment: (payload: Record<string, unknown>) => request<RoomShipment>("/api/projects/assets/shipments", { method: "POST", body: JSON.stringify(payload) }),
  dispatchShipment: (id: string, userId: string) =>
    request<RoomShipment>(`/api/projects/assets/shipments/${id}/dispatch`, { method: "POST", body: JSON.stringify({ userId }) }),
  cancelShipment: (id: string, reason: string) =>
    request<RoomShipment>(`/api/projects/assets/shipments/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) }),
  // Quản trị tài khoản (identity-service, như màn #/users của QLDA).
  roles: () => request<Role[]>("/api/identity/roles"),
  accountUsers: (query: URLSearchParams) => request<UserPage>(`/api/identity/users?${query}`),
  saveUser: (payload: Record<string, unknown>, id?: string) =>
    request<AccountUser>(id ? `/api/identity/users/${id}` : "/api/identity/users", { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }),
  deleteUser: (id: string, reason: string) => request<unknown>(`/api/identity/users/${id}`, { method: "DELETE", body: JSON.stringify({ reason }) }),
  // Tài liệu phòng TKDA (project-service /handbook, như màn #/handbook của QLDA).
  handbook: () => request<HandbookDoc[]>("/api/projects/handbook"),
  surveyChampion: () => request<SurveyBoard>("/api/projects/handbook/survey-champion"),
  saveHandbookDoc: (payload: Record<string, unknown>, id?: string) =>
    request<HandbookDoc>(id ? `/api/projects/handbook/${id}` : "/api/projects/handbook", { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }),
  deleteHandbookDoc: (id: string, reason: string) => request<unknown>(`/api/projects/handbook/${id}`, { method: "DELETE", body: JSON.stringify({ reason }) }),
  // Biểu mẫu báo cáo và lịch tạo báo cáo (operational-work.js, như màn #/report-templates của QLDA).
  reportTemplates: () => request<ReportTemplate[]>("/api/projects/report-field-templates"),
  saveReportTemplate: (payload: Record<string, unknown>, id?: string) =>
    request<ReportTemplate>(id ? `/api/projects/report-field-templates/${id}` : "/api/projects/report-field-templates", { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }),
  deleteReportTemplate: (id: string) => request<unknown>(`/api/projects/report-field-templates/${id}`, { method: "DELETE" }),
  reportSchedules: () => request<ReportSchedule[]>("/api/projects/work-item-templates"),
  saveReportSchedule: (payload: Record<string, unknown>, id?: string) =>
    request<ReportSchedule>(id ? `/api/projects/work-item-templates/${id}` : "/api/projects/work-item-templates", { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }),
  deleteReportSchedule: (id: string) => request<unknown>(`/api/projects/work-item-templates/${id}`, { method: "DELETE" }),
  // Sao lưu dữ liệu (màn Cấu hình hệ thống của QLDA).
  backupStatus: () => request<BackupStatus>("/api/projects/system/backup"),
  runBackup: (reason: string) => request<{ status: string }>("/api/projects/system/backup", { method: "POST", body: JSON.stringify({ reason }) }),
  verifyBackup: (snapshot: string) =>
    request<{ status?: string; output?: string }>("/api/projects/system/backup/verify", { method: "POST", body: JSON.stringify({ snapshot }) }),
  restoreBackup: (payload: { snapshot: string; reason: string; confirmation: string }) =>
    request<{ status: string }>("/api/projects/system/backup/restore", { method: "POST", body: JSON.stringify(payload) }),
  progressStatus: (messageId: string) => request<ProgressStatus>(`/api/workspace/messages/${messageId}/progress`),
  importProgress: (messageId: string, choices: Record<number, string> = {}) =>
    request<ProgressImportResult>(`/api/workspace/messages/${messageId}/progress`, {
      method: "POST",
      body: JSON.stringify({ choices }),
    }),
  undoProgress: (messageId: string) =>
    request<{ undone: number; superseded: number }>(`/api/workspace/messages/${messageId}/progress/undo`, { method: "POST", body: "{}" }),
  createMeeting: (channelId: string, payload: MeetingInput) =>
    request<Meeting>(`/api/workspace/channels/${channelId}/meetings`, { method: "POST", body: JSON.stringify(payload) }),
  meeting: (id: string) => request<Meeting>(`/api/workspace/meetings/${id}`),
  cancelMeeting: (id: string, reason = "") =>
    request<Meeting>(`/api/workspace/meetings/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) }),
  saveMinutes: (id: string, payload: MinutesInput) =>
    request<Meeting>(`/api/workspace/meetings/${id}/minutes`, { method: "POST", body: JSON.stringify(payload) }),
  directPeople: () => request<WorkspaceUser[]>("/api/workspace/direct/people"),
  openDirect: (userId: string) =>
    request<Channel>("/api/workspace/direct", { method: "POST", body: JSON.stringify({ userId }) }),
  opsBots: () => request<OpsBotChannel[]>("/api/workspace/ops-bots"),
  setOpsBot: (channelId: string, botKey: string, enabled: boolean) =>
    request(`/api/workspace/ops-bots/${channelId}`, { method: "PUT", body: JSON.stringify({ botKey, enabled }) }),
  capabilities: () => request<Capabilities>("/api/identity/capabilities"),
  inbox: () =>
    request<{ mentions: unknown[] }>(
      "/api/workspace/inbox",
    ),
};
