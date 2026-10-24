// Lớp bọc kiểu cho services/web-admin/src/attendance-import.js — module nhập/đối soát
// chấm công dùng chung với web QLDA (một nguồn tính, hai giao diện).
import * as personnelModule from "../../../../services/web-admin/src/attendance-personnel.js";
import * as importModule from "../../../../services/web-admin/src/attendance-import.js";

export type StaffLike = { employeeCode: string; fullName: string; employeeType?: string; role?: string; isActive?: boolean; status?: string };
export type TaskLike = { id: string; workType: string; workContent: string; taskKind?: string; productivityHours?: number; volumeUnit?: string };
export type CheckinRow = {
  employeeCode: string;
  fullName: string;
  hoursWorked: number;
  checkIn?: string;
  checkOut?: string;
  status?: string;
  department?: string;
  project?: { code?: string };
};
export type ImportContext = {
  staff: StaffLike[];
  tasks: TaskLike[];
  leader: string;
  checkinRows: CheckinRow[];
  checkinAllRows: CheckinRow[];
  checkinMeta: { query?: { date?: string }; apiLoadError?: string } | null;
};
export type ImportPayload = {
  employeeCode: string;
  fullName: string;
  unmatchedName?: string;
  workDate: string;
  taskSlot: number;
  workHours: number;
  attendanceType: string;
  workTaskId: string;
  workName: string;
  quantity: number;
  checkResult?: string;
  isValid?: boolean;
  note?: string;
  previewErrors?: string[];
};
export type CompareStatus = "match" | "minor-diff" | "api-exempt" | "missing-api" | "api-invalid" | "missing-excel" | "hour-diff";
export type CompareRow = {
  key: string;
  employeeCode: string;
  fullName: string;
  excelHours: number;
  apiHours: number;
  diff: number;
  checkIn: string;
  checkOut: string;
  apiStatus: string;
  apiProjectCode: string;
  exempt: boolean;
  status: CompareStatus;
  label: string;
};
export type Comparison = { loaded: boolean; rows: CompareRow[]; mismatch?: number; blocking?: number; summary: string };

type AttendanceImportApi = {
  ATTENDANCE_TYPES: string[];
  ISSUE_META: Record<CompareStatus, [string, string]>;
  normalize(value: unknown): string;
  workTitle(workName: string): string;
  findStaffByCodeOrName(ctx: ImportContext, code: string, name: string): StaffLike | undefined;
  findTaskByWorkName(ctx: ImportContext, workName: string): TaskLike | null;
  parsePaste(text: string, ctx: ImportContext, fallbackDate: string): { workDate: string; payloads: ImportPayload[] };
  filterDaily<T>(ctx: ImportContext, rows: T[]): T[];
  dedupeKey(entry: Partial<ImportPayload>): string;
  dedupePayloads(payloads: ImportPayload[]): { unique: ImportPayload[]; duplicates: number };
  personKey(code: string, name: string): string;
  compareWithCheckin(ctx: ImportContext, payloads: ImportPayload[]): Comparison;
  comparisonRowFor(ctx: ImportContext, rows: CompareRow[], payload: ImportPayload): CompareRow | undefined;
  validateRows(ctx: ImportContext, payloads: ImportPayload[], existingRows: Partial<ImportPayload>[]): ImportPayload[];
  needsReason(status: string): boolean;
  canPullApiHours(row: CompareRow): boolean;
  distributeApiHours(currentHours: number[], apiHours: number): number[];
  buildImportPayload(payload: ImportPayload, compareRow: CompareRow | undefined, reason: string): Record<string, unknown>;
};

// Bundler xử lý file UMD như CommonJS (có default) hoặc như script gắn biến toàn cục.
type Loaded = { default?: unknown };
const globals = globalThis as unknown as { QldaAttendanceImport?: AttendanceImportApi; QldaAttendancePersonnel?: unknown };
void ((personnelModule as Loaded).default ?? globals.QldaAttendancePersonnel);
export const AttendanceImport = ((importModule as Loaded).default ?? globals.QldaAttendanceImport) as AttendanceImportApi;
