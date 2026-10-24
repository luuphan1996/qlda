"use strict";

const HR_SALARY_COLUMNS = [
  ["projectCode", "Mã dự án"],
  ["projectName", "Tên dự án"],
  ["periodFrom", "Từ ngày"],
  ["periodTo", "Đến ngày"],
  ["periodStatus", "Trạng thái kỳ lương"],
  ["periodSource", "Nguồn kỳ lương"],
  ["employeeCode", "Mã nhân viên"],
  ["fullName", "Họ và tên"],
  ["employeeType", "FSI / thời vụ"],
  ["salaryProfileNames", "Profile lương áp dụng"],
  ["salaryProfileConfigured", "Đủ cấu hình profile"],
  ["missingProfileDates", "Ngày thiếu profile"],
  ["baseRate", "LCB mức/ngày"],
  ["baseNormalDays", "LCB số ngày công thường"],
  ["baseNormalAmount", "LCB thành tiền thường"],
  ["baseOtDays", "LCB số ngày công OT"],
  ["baseOtAmount", "LCB thành tiền OT"],
  ["projectRate", "LDA mức/ngày"],
  ["projectProductivity", "LDA năng suất"],
  ["projectAttendance", "LDA chấm công"],
  ["projectProductivityOt", "LDA năng suất OT"],
  ["projectAttendanceOt", "LDA chấm công OT"],
  ["attendanceBonusDays", "Số ngày tính chuyên cần"],
  ["attendanceBonusRate", "Mức chuyên cần/ngày"],
  ["attendanceBonus", "Phụ cấp chuyên cần"],
  ["increaseContent", "Nội dung phát sinh tăng"],
  ["increaseAmount", "Giá trị phát sinh tăng"],
  ["totalSalary", "Tổng cộng"],
];

const HR_PROFILE_COLUMNS = [
  ["projectCode", "Mã dự án"],
  ["projectName", "Tên dự án"],
  ["profileName", "Tên profile"],
  ["projectSalaryDay", "Lương dự án/ngày"],
  ["otRateWeekday", "Hệ số OT ngày thường"],
  ["otRateSunday", "Hệ số OT Chủ nhật"],
  ["startDate", "Ngày bắt đầu"],
  ["endDate", "Ngày kết thúc"],
  ["note", "Ghi chú"],
];

const HR_ATTENDANCE_COLUMNS = [
  ["projectCode", "Mã dự án"],
  ["projectName", "Tên dự án"],
  ["workDate", "Ngày công"],
  ["employeeCode", "Mã nhân viên"],
  ["fullName", "Họ và tên"],
  ["taskSlot", "Công việc số"],
  ["workHours", "Thời gian thực hiện (giờ)"],
  ["attendanceType", "Loại chấm công"],
  ["workName", "Nội dung công việc"],
  ["quantity", "Khối lượng hoàn thành"],
  ["checkResult", "Kết quả kiểm tra"],
  ["isValid", "Hợp lệ"],
  ["apiHours", "Giờ API"],
  ["leaderHours", "Giờ Leader"],
  ["approvedHours", "Giờ được duyệt"],
  ["apiCheckStatus", "Trạng thái đối chiếu API"],
  ["approvalReason", "Lý do duyệt/điều chỉnh"],
  ["pmApprovalStatus", "Trạng thái PM duyệt"],
  ["pmApprovedByName", "PM duyệt"],
  ["pmApprovedAt", "Thời điểm PM duyệt"],
  ["pmApprovalReason", "Lý do PM duyệt"],
  ["source", "Nguồn dữ liệu"],
  ["note", "Ghi chú"],
];

function normalizeText(value = "") {
  return String(value || "")
    .normalize("NFD")
    .replace(/\u0111/g, "d")
    .replace(/\u0110/g, "D")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function employeeKey(value = "") {
  return String(value || "").trim().toUpperCase();
}

function isCtvStaff(staff = {}) {
  const values = [staff.employee_type, staff.employeeType, staff.role, staff.external_role, staff.externalRole]
    .map((value) => normalizeText(value).toUpperCase());
  return employeeKey(staff.employee_code || staff.employeeCode).startsWith("CTV")
    || values.some((value) => value === "CTV" || value.includes("CONG TAC VIEN"));
}

function isLeaderStaff(staff = {}) {
  const role = normalizeText(staff.role || staff.external_role || staff.externalRole);
  return ["leader", "project-leader", "pm", "project-manager", "manager"].includes(role)
    || role.includes("leader")
    || role.includes("project manager");
}

function dateValue(value) {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(value);
  }
  return String(value).slice(0, 10);
}

function profileForDate(profiles = [], workDate = "") {
  const date = dateValue(workDate);
  if (!date) return null;
  return profiles.find((profile) => {
    const start = dateValue(profile.start_date || profile.startDate);
    const end = dateValue(profile.end_date || profile.endDate);
    return start && date >= start && (!end || date <= end);
  }) || null;
}

function isSunday(value = "") {
  const date = dateValue(value);
  if (!date) return false;
  return new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
}

function number(value = 0) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function rounded(value = 0, fractionDigits = 2) {
  return Number(number(value).toFixed(fractionDigits));
}

function resultValue(result = {}, camel, snake) {
  return result[camel] ?? result[snake] ?? 0;
}

// Mọi đầu việc ngoài đều mang cùng loại việc "Công việc ngoài", nên nhãn này
// không phân biệt được việc nào và phải bị loại khỏi bảng tra theo tên — nếu
// không, công của Support có thể bị tính sang Leader chỉ vì tên trùng nhãn.
const GENERIC_EXTERNAL_WORK_NAME = normalizeText("Công việc ngoài");

function taskLookup(tasks = []) {
  const byId = new Map();
  const byName = new Map();
  tasks.forEach((task) => {
    if (task.id) byId.set(String(task.id), task);
    [task.work_type, task.workType, task.work_content, task.workContent]
      .map(normalizeText)
      .filter(Boolean)
      .filter((name) => name !== GENERIC_EXTERNAL_WORK_NAME)
      .forEach((name) => byName.set(name, task));
  });
  return { byId, byName };
}

function resolveTask(entry = {}, lookup = {}) {
  const taskId = entry.work_task_id || entry.workTaskId;
  if (taskId && lookup.byId?.has(String(taskId))) return lookup.byId.get(String(taskId));
  const workName = normalizeText(entry.work_name || entry.workName);
  if (!workName) return null;
  if (lookup.byName?.has(workName)) return lookup.byName.get(workName);
  for (const [name, task] of lookup.byName || []) {
    if (workName.includes(name) || name.includes(workName)) return task;
  }
  return null;
}

function splitProjectSalary(entries = [], staff = {}, tasks = [], profiles = [], expectedNormal = 0, expectedOt = 0) {
  const lookup = taskLookup(tasks);
  const split = {
    projectProductivity: 0,
    projectAttendance: 0,
    projectProductivityOt: 0,
    projectAttendanceOt: 0,
  };
  entries.filter((entry) => entry.is_valid !== false && entry.isValid !== false).forEach((entry) => {
    const type = String(entry.attendance_type || entry.attendanceType || "").toUpperCase();
    const ot = type.includes("OT");
    const productivityLine = type.startsWith("NS");
    const task = resolveTask(entry, lookup);
    const productivityHours = number(task?.productivity_hours ?? task?.productivityHours);
    const profile = isLeaderStaff(staff) ? null : profileForDate(profiles, entry.work_date || entry.workDate);
    const rate = number(profile?.project_salary_day ?? profile?.projectSalaryDay);
    const hours = number(entry.work_hours ?? entry.workHours);
    const quantity = number(entry.quantity);
    const base = productivityLine && productivityHours > 0
      ? (quantity / productivityHours) * rate
      : (hours / 8) * rate;
    const amount = ot
      ? base * number(isSunday(entry.work_date || entry.workDate)
        ? (profile?.ot_rate_sunday ?? profile?.otRateSunday ?? 2)
        : (profile?.ot_rate_weekday ?? profile?.otRateWeekday ?? 1.5))
      : base;
    const field = productivityLine
      ? (ot ? "projectProductivityOt" : "projectProductivity")
      : (ot ? "projectAttendanceOt" : "projectAttendance");
    split[field] += amount;
  });

  // Kỳ lương đã materialize là nguồn số tiền chính thức. Phần chênh do dữ liệu
  // task/profile cũ được dồn vào cột chấm công để bốn cột LDA luôn khớp kỳ lương.
  split.projectAttendance += number(expectedNormal) - split.projectProductivity - split.projectAttendance;
  split.projectAttendanceOt += number(expectedOt) - split.projectProductivityOt - split.projectAttendanceOt;
  Object.keys(split).forEach((key) => {
    split[key] = rounded(split[key]);
  });
  return split;
}

function salaryProfileCoverage(entries = [], staff = {}, profiles = []) {
  if (isLeaderStaff(staff)) {
    return { names: [], breakdown: [], missingDates: [] };
  }
  const applied = new Map();
  const missingDates = new Set();
  entries
    .filter((entry) => entry.is_valid !== false && entry.isValid !== false)
    .forEach((entry) => {
      const workDate = dateValue(entry.work_date || entry.workDate);
      if (!workDate) return;
      const profile = profileForDate(profiles, workDate);
      if (!profile) {
        missingDates.add(workDate);
        return;
      }
      const key = String(profile.id || profile.name || `${dateValue(profile.start_date || profile.startDate)}:${dateValue(profile.end_date || profile.endDate)}`);
      if (!applied.has(key)) {
        applied.set(key, {
          id: profile.id || "",
          name: profile.name || "",
          projectSalaryDay: rounded(profile.project_salary_day ?? profile.projectSalaryDay),
          otRateWeekday: rounded(profile.ot_rate_weekday ?? profile.otRateWeekday ?? 1.5),
          otRateSunday: rounded(profile.ot_rate_sunday ?? profile.otRateSunday ?? 2),
          startDate: dateValue(profile.start_date || profile.startDate),
          endDate: dateValue(profile.end_date || profile.endDate),
        });
      }
    });
  const breakdown = [...applied.values()];
  return {
    names: [...new Set(breakdown.map((profile) => profile.name).filter(Boolean))],
    breakdown,
    missingDates: [...missingDates].sort(),
  };
}

function buildSalaryRows({ project = {}, period = {}, staff = [], attendance = [], tasks = [], profiles = [], settings = {} } = {}) {
  const resultByEmployee = new Map((period.results || []).map((result) => [
    employeeKey(result.employeeCode || result.employee_code),
    result,
  ]));
  const attendanceByEmployee = new Map();
  attendance.forEach((entry) => {
    const key = employeeKey(entry.employee_code || entry.employeeCode);
    if (!attendanceByEmployee.has(key)) attendanceByEmployee.set(key, []);
    attendanceByEmployee.get(key).push(entry);
  });

  return staff
    .filter(isCtvStaff)
    .sort((left, right) => String(left.full_name || left.fullName || "").localeCompare(String(right.full_name || right.fullName || ""), "vi"))
    .map((staffRow) => {
      const code = employeeKey(staffRow.employee_code || staffRow.employeeCode);
      const result = resultByEmployee.get(code) || {};
      const employeeEntries = attendanceByEmployee.get(code) || [];
      const normalHours = number(resultValue(result, "normalHours", "normal_hours"));
      const otHours = number(resultValue(result, "otHours", "ot_hours"));
      const baseRate = number(staffRow.base_salary_day ?? staffRow.baseSalaryDay ?? resultValue(result, "baseSalaryDay", "base_salary_day"));
      const expectedProject = number(resultValue(result, "projectAmount", "project_amount"));
      const expectedProjectOt = number(resultValue(result, "otAmount", "ot_amount"));
      const split = splitProjectSalary(employeeEntries, staffRow, tasks, profiles, expectedProject, expectedProjectOt);
      const profileCoverage = salaryProfileCoverage(employeeEntries, staffRow, profiles);
      const resultProfileBreakdown = result.salaryProfileBreakdown || result.salary_profile_breakdown;
      const resultMissingProfileDates = result.missingProfileDates || result.missing_profile_dates;
      const profileBreakdown = Array.isArray(resultProfileBreakdown) ? resultProfileBreakdown : profileCoverage.breakdown;
      const missingProfileDates = Array.isArray(resultMissingProfileDates)
        ? resultMissingProfileDates.map(dateValue).filter(Boolean).sort()
        : profileCoverage.missingDates;
      const salaryProfileNames = result.salaryProfileNames
        || result.salary_profile_names
        || profileCoverage.names.join(", ");
      const attendanceBonus = number(resultValue(result, "attendanceSalary", "attendance_salary"));
      const bonusRate = attendanceBonus > 0 ? number(settings.attendance_bonus_day ?? settings.attendanceBonusDay) : 0;
      const baseNormalAmount = rounded((normalHours / 8) * baseRate);
      const expectedBase = number(resultValue(result, "baseAmount", "base_amount"));
      const baseOtAmount = rounded(expectedBase - baseNormalAmount);
      return {
        projectCode: project.project_code || project.projectCode || "",
        projectName: project.name || "",
        periodFrom: dateValue(period.from_date || period.fromDate),
        periodTo: dateValue(period.to_date || period.toDate),
        periodStatus: period.status || "",
        periodSource: period.source || "manual",
        salaryPeriodId: period.id || "",
        reviewId: period.review_id || period.reviewId || "",
        employeeCode: staffRow.employee_code || staffRow.employeeCode || result.employeeCode || result.employee_code || "",
        fullName: staffRow.full_name || staffRow.fullName || result.fullName || result.full_name || "",
        employeeType: staffRow.employee_type || staffRow.employeeType || result.employeeType || result.employee_type || "",
        salaryProfileNames,
        salaryProfileBreakdown: profileBreakdown,
        salaryProfileConfigured: missingProfileDates.length === 0,
        missingProfileDates: missingProfileDates.join(", "),
        baseRate: rounded(baseRate),
        baseNormalDays: rounded(normalHours / 8),
        baseNormalAmount,
        baseOtDays: rounded(otHours / 8),
        baseOtAmount,
        projectRate: rounded(resultValue(result, "projectSalaryDay", "project_salary_day")),
        ...split,
        attendanceBonusDays: bonusRate > 0 ? rounded(attendanceBonus / bonusRate) : 0,
        attendanceBonusRate: rounded(bonusRate),
        attendanceBonus: rounded(attendanceBonus),
        increaseContent: "",
        increaseAmount: 0,
        totalSalary: rounded(resultValue(result, "totalSalary", "total_salary")),
      };
    });
}

function buildProfileRows(project = {}, profiles = []) {
  return profiles
    .slice()
    .sort((left, right) => dateValue(left.start_date || left.startDate).localeCompare(dateValue(right.start_date || right.startDate)))
    .map((profile) => ({
      projectCode: project.project_code || project.projectCode || "",
      projectName: project.name || "",
      profileId: profile.id || "",
      profileName: profile.name || "",
      projectSalaryDay: rounded(profile.project_salary_day ?? profile.projectSalaryDay),
      otRateWeekday: rounded(profile.ot_rate_weekday ?? profile.otRateWeekday),
      otRateSunday: rounded(profile.ot_rate_sunday ?? profile.otRateSunday),
      startDate: dateValue(profile.start_date || profile.startDate),
      endDate: dateValue(profile.end_date || profile.endDate),
      note: profile.note || "",
    }));
}

function buildAttendanceRows(project = {}, attendance = []) {
  return attendance
    .slice()
    .sort((left, right) => (
      dateValue(left.work_date || left.workDate).localeCompare(dateValue(right.work_date || right.workDate))
      || String(left.full_name || left.fullName || "").localeCompare(String(right.full_name || right.fullName || ""), "vi")
      || number(left.task_slot ?? left.taskSlot) - number(right.task_slot ?? right.taskSlot)
    ))
    .map((entry) => ({
      projectCode: project.project_code || project.projectCode || "",
      projectName: project.name || "",
      workDate: dateValue(entry.work_date || entry.workDate),
      employeeCode: entry.employee_code || entry.employeeCode || "",
      fullName: entry.full_name || entry.fullName || "",
      taskSlot: number(entry.task_slot ?? entry.taskSlot) || 1,
      workHours: rounded(entry.work_hours ?? entry.workHours),
      attendanceType: entry.attendance_type || entry.attendanceType || "",
      workTaskId: entry.work_task_id || entry.workTaskId || "",
      workName: entry.work_name || entry.workName || "",
      quantity: rounded(entry.quantity),
      checkResult: entry.check_result || entry.checkResult || "",
      isValid: entry.is_valid !== false && entry.isValid !== false,
      apiHours: entry.api_hours === null || entry.apiHours === null ? null : rounded(entry.api_hours ?? entry.apiHours),
      leaderHours: entry.leader_hours === null || entry.leaderHours === null ? null : rounded(entry.leader_hours ?? entry.leaderHours),
      approvedHours: entry.approved_hours === null || entry.approvedHours === null ? null : rounded(entry.approved_hours ?? entry.approvedHours),
      apiCheckStatus: entry.api_check_status || entry.apiCheckStatus || "",
      approvalReason: entry.approval_reason || entry.approvalReason || "",
      pmApprovalStatus: entry.pm_approval_status || entry.pmApprovalStatus || "draft",
      pmApprovedByName: entry.pm_approved_by_name || entry.pmApprovedByName || "",
      pmApprovedAt: entry.pm_approved_at || entry.pmApprovedAt || "",
      pmApprovalReason: entry.pm_approval_reason || entry.pmApprovalReason || "",
      source: entry.source || "attendance",
      note: entry.note || "",
    }));
}

function rowsToSheet(columns, rows) {
  return [
    columns.map(([, label]) => label),
    ...rows.map((row) => columns.map(([key]) => row[key] ?? "")),
  ];
}

function columnWidths(columns = []) {
  return columns.map(([, label], index) => ({
    wch: Math.min(Math.max(String(label).length + 2, index < 9 ? 14 : 12), 32),
  }));
}

module.exports = {
  HR_SALARY_COLUMNS,
  HR_ATTENDANCE_COLUMNS,
  HR_PROFILE_COLUMNS,
  buildSalaryRows,
  buildAttendanceRows,
  buildProfileRows,
  rowsToSheet,
  columnWidths,
};
