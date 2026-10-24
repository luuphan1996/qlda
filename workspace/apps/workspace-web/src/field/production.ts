// Nhập sản lượng theo "lũy kế đúng" — chép đúng thuật toán của web QLDA
// (renderDailyProductionEditor + handleSaveProduction trong web-admin/src/app.js)
// để hai nơi nhập ra cùng một dữ liệu.

export type ProductionTask = {
  id: string;
  workType: string;
  workContent: string;
  volumeUnit: string;
  assignee: string;
  taskKind?: string;
  status?: string;
  workVolume?: number;
};

export type ProductionEntry = {
  id: string;
  taskId: string;
  workDate: string;
  quantity: number;
  unit: string;
  status: "draft" | "confirmed";
  source: string;
  performerName: string;
  note: string;
  createdAt?: string;
};

export type DailyRow = {
  task: ProductionTask;
  existingId: string;
  existingCount: number;
  dateTotal: number;
  cumulative: number;
  otherDatesTotal: number;
  attendanceQuantity: number | null;
  suggested: number;
};

export type SaveOp =
  | { method: "POST"; body: Record<string, unknown> }
  | { method: "PATCH"; id: string; body: Record<string, unknown> }
  | { method: "DELETE"; id: string; body: { reason: string } };

const round2 = (n: number) => Number(n.toFixed(2));

export function taskLabel(task: Pick<ProductionTask, "workType" | "workContent">) {
  return task.workType || task.workContent || "Công việc";
}

// Công việc nhập sản lượng: bỏ việc ngoài, làm lại và đã hủy (như QLDA).
export function productionTasks(tasks: ProductionTask[]) {
  return tasks.filter((t) => t.taskKind !== "external" && t.taskKind !== "rework" && t.status !== "cancelled");
}

// Tổng khối lượng ghi trong chấm công của ngày, theo công việc.
export function attendanceByTask(rows: { workTaskId?: string; quantity?: number }[]) {
  const map = new Map<string, number>();
  for (const row of rows) {
    const quantity = Number(row.quantity || 0);
    if (!row.workTaskId || quantity <= 0) continue;
    map.set(row.workTaskId, (map.get(row.workTaskId) || 0) + quantity);
  }
  return map;
}

export function dailyRows(tasks: ProductionTask[], entries: ProductionEntry[], date: string, fromAttendance?: Map<string, number>): DailyRow[] {
  return productionTasks(tasks).map((task) => {
    const existing = entries.filter((e) => e.taskId === task.id && e.workDate === date);
    const dateTotal = existing.reduce((sum, e) => sum + Number(e.quantity || 0), 0);
    const cumulative = entries
      .filter((e) => e.taskId === task.id && e.status === "confirmed")
      .reduce((sum, e) => sum + Number(e.quantity || 0), 0);
    const otherDatesTotal = Math.max(cumulative - dateTotal, 0);
    const attendanceQuantity = fromAttendance?.has(task.id) ? Number(fromAttendance.get(task.id) || 0) : null;
    return {
      task,
      existingId: existing.length === 1 ? existing[0].id : "",
      existingCount: existing.length,
      dateTotal,
      cumulative,
      otherDatesTotal,
      attendanceQuantity,
      suggested: attendanceQuantity != null ? otherDatesTotal + attendanceQuantity : cumulative,
    };
  });
}

export function buildProductionSave(
  rows: DailyRow[],
  targets: Record<string, number>,
  date: string,
  user: { employeeCode: string; username: string; name: string },
): { error: string; ops: SaveOp[] } {
  const ambiguous = rows.find((r) => r.existingCount > 1);
  if (ambiguous)
    return { error: "Ngày đang chọn có công việc đã lưu nhiều dòng nguồn. Cần hợp nhất dữ liệu nguồn trên QLDA trước khi cập nhật lũy kế.", ops: [] };
  const target = (r: DailyRow) => Number(targets[r.task.id] ?? r.suggested);
  const invalid = rows.find((r) => target(r) < r.otherDatesTotal);
  if (invalid)
    return {
      error: `Lũy kế của “${taskLabel(invalid.task)}” không thể nhỏ hơn ${invalid.otherDatesTotal} đã ghi ở các ngày trước. Nếu cần giảm thêm, hãy chọn đúng ngày đã nhập sai.`,
      ops: [],
    };
  const ops: SaveOp[] = [];
  for (const r of rows) {
    const cumulativeTarget = target(r);
    const quantity = round2(cumulativeTarget - r.otherDatesTotal);
    if (quantity < 0 || (!r.existingId && quantity === 0)) continue;
    // Không đổi gì so với số đã lưu thì không gửi (QLDA gửi lại cả dòng; ở đây tránh audit thừa).
    if (r.existingId && quantity === round2(r.dateTotal) && r.attendanceQuantity == null) continue;
    if (r.existingId && quantity === 0) {
      ops.push({ method: "DELETE", id: r.existingId, body: { reason: `Cập nhật sản lượng ngày ${date} về 0` } });
      continue;
    }
    const fromAttendance = r.attendanceQuantity != null;
    const body = {
      taskId: r.task.id,
      workDate: date,
      shiftCode: "HC",
      performerType: "person",
      performerId: user.employeeCode || user.username,
      performerName: user.name || user.username,
      quantity,
      unit: r.task.volumeUnit || "",
      // Theo quyết định vận hành: giữ như QLDA — số nhập được tính ngay.
      status: "confirmed",
      source: fromAttendance ? "attendance_daily" : "manual",
      sourceKey: `daily-production:${date}:${r.task.id}`,
      adjustmentReason: `Cập nhật sản lượng ngày ${date}`,
      note: fromAttendance
        ? `Lấy từ chấm công và rà soát lũy kế: ngày ${r.attendanceQuantity}; lũy kế ${cumulativeTarget}`
        : `Cập nhật lũy kế: ${cumulativeTarget}`,
    };
    ops.push(r.existingId ? { method: "PATCH", id: r.existingId, body } : { method: "POST", body });
  }
  return { error: "", ops };
}
