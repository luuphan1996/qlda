// Rủi ro/CR và Nghiệm thu — nhãn và quy tắc giữ như QLDA (app.js: raidTypeLabels,
// changeStatusLabels, saveAcceptanceRound…).
export const RAID_TYPE: Record<string, string> = { risk: "Rủi ro", assumption: "Giả định", issue: "Vấn đề", decision: "Quyết định" };
export const RAID_STATUS: Record<string, string> = { open: "Đang mở", in_progress: "Đang xử lý", resolved: "Đã xử lý", closed: "Đã đóng", done: "Hoàn thành" };
export const PRIORITY: Record<string, string> = { medium: "Bình thường", high: "Khẩn", low: "Thấp" };
export const CHANGE_STATUS: Record<string, string> = { draft: "Bản nháp", submitted: "Chờ duyệt", approved: "Đã duyệt", rejected: "Từ chối" };
export const DELIVERABLE_STATUS: Record<string, string> = { preparing: "Đang chuẩn bị", sent: "Đã gửi", partially_accepted: "Nghiệm thu một phần", completed: "Hoàn thành" };
export const ACCEPTANCE_STATUS: Record<string, string> = { draft: "Bản nháp", sent: "Đã gửi", partially_accepted: "Nghiệm thu một phần", completed: "Hoàn thành" };

export const isClosed = (status: string) => ["closed", "resolved", "done"].includes(status);

// Trạng thái đợt nghiệm thu suy từ kết quả: có khối lượng không đạt → một phần; đạt đủ → hoàn thành.
export function acceptanceStatus(submitted: number, accepted: number, rejected: number) {
  if (rejected > 0) return "partially_accepted";
  return submitted > 0 && accepted >= submitted ? "completed" : "sent";
}

// Quyền theo server: RAID — Admin/BLĐ hoặc PM/Leader dự án; CR, bàn giao, nghiệm thu — Admin/BLĐ hoặc PM phụ trách.
export function governanceRights(role: string, access: { role?: string; manage?: boolean } | undefined) {
  const admin = ["project-admin", "department-leadership"].includes(role);
  const pm = access?.role === "manager";
  return { register: admin || Boolean(access?.manage), change: admin || pm, review: admin || pm, acceptance: admin || pm };
}
