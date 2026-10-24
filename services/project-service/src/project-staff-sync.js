'use strict';
const code = (value) => String(value || '').normalize('NFC').trim().toUpperCase();
function scopedAttendanceRows(project, rows) {
  const projectCode = code(project.project_code);
  if (!projectCode) throw Object.assign(new Error('Dự án chưa có mã HCNS; cần khai báo mã trước khi lấy nhân sự/chấm công.'), { statusCode: 400 });
  return rows.filter((row) => code(row.project?.code) === projectCode);
}
function staffSyncCandidates(project, staff, existing = []) {
  const byCode = new Map(existing.map((row) => [code(row.employee_code), row]));
  return staff.filter((row) => row.employeeCode && row.fullName).map((row) => {
    const current = byCode.get(code(row.employeeCode));
    const excluded = current?.hr_profile?.projectMembership?.status === 'excluded';
    const locked = current?.status === 'locked';
    const departmentMatches = code(row.department) === code(project.project_code);
    return { ...row, existing: Boolean(current), excluded, locked,
      departmentMatches,
      membershipNote: excluded ? 'Đã xác nhận không thuộc dự án — không đồng bộ lại'
        : locked ? 'Đã khóa tại dự án — giữ nguyên'
        : departmentMatches ? 'Mã đơn vị khớp dự án; cần xác nhận phân công'
        : 'Đơn vị khác hoặc chưa rõ — cần xác nhận phân công, chấm công tại địa điểm chưa đủ căn cứ',
    };
  });
}
function selectStaffForSync(candidates, requestedCodes) {
  if (requestedCodes === undefined) return candidates.filter((row) => !row.excluded && !row.locked);
  if (!Array.isArray(requestedCodes) || !requestedCodes.length) throw Object.assign(new Error('Chọn và xác nhận nhân sự thuộc dự án trước khi cập nhật danh sách.'), { statusCode: 400 });
  const selected = new Set(requestedCodes.map(code));
  const byCode = new Map(candidates.map((row) => [code(row.employeeCode), row]));
  for (const key of selected) {
    const row = byCode.get(key);
    if (!row || row.excluded || row.locked) throw Object.assign(new Error(`Nhân sự ${key} không có trong nguồn hợp lệ hoặc đã bị loại/khóa tại dự án. Tải lại danh sách đối chiếu.`), { statusCode: 409 });
  }
  return [...selected].map((key) => byCode.get(key));
}
module.exports = { scopedAttendanceRows, staffSyncCandidates, selectStaffForSync };
