// Nhân sự dự án — cùng quy tắc với tab Nhân sự của QLDA (app.js: renderProjectStaff,
// staffHrSections, exportProjectStaffExcel).
import type { StaffMember } from "../api";
import { sheet, vnDate } from "../export";

// Người đã được xác nhận "không thuộc dự án" không tính vào danh sách.
export const isExcluded = (s: StaffMember) => s.hrProfile?.projectMembership?.status === "excluded";
// "Đang tham gia" theo trạng thái QLDA; isActive (từ API chấm công) không phản ánh việc khóa.
export const isParticipating = (s: StaffMember) => !isExcluded(s) && (s.status ? s.status === "active" : s.isActive);

export const STAFF_ROLES: [string, string][] = [
  ["member", "Nhân sự"],
  ["scanner", "Scan"],
  ["inputter", "Nhập liệu"],
  ["qc", "QC"],
];

export type HrField = [key: string, label: string, type?: "date" | "number"];
export const HR_SECTIONS: { key: string; title: string; fields: HrField[] }[] = [
  {
    key: "personal",
    title: "Thông tin cá nhân",
    fields: [
      ["gender", "Giới tính"],
      ["dateOfBirth", "Ngày sinh", "date"],
      ["identityNumber", "CMND/CCCD"],
      ["identityIssueDate", "Ngày cấp", "date"],
      ["identityIssuePlace", "Nơi cấp"],
      ["permanentAddress", "Địa chỉ thường trú"],
      ["currentAddress", "Địa chỉ hiện nay"],
    ],
  },
  {
    key: "bank",
    title: "Ngân hàng",
    fields: [
      ["bankAccount", "Số tài khoản"],
      ["bankBeneficiary", "Người thụ hưởng"],
      ["bankName", "Tên ngân hàng"],
    ],
  },
  {
    key: "documents",
    title: "Hồ sơ đã thu",
    fields: [
      ["cccd", "CCCD"],
      ["syll", "Sơ yếu lý lịch"],
      ["ttct", "Thông tin cư trú"],
      ["hdhv", "HĐ học việc"],
      ["hdtv", "HĐ thử việc"],
      ["hdld3", "HĐLĐ 3 tháng"],
      ["hdld12", "HĐLĐ 12 tháng"],
    ],
  },
  {
    key: "contracts",
    title: "Hợp đồng",
    fields: [
      ["internContractNo", "Số HĐHV"],
      ["internStartDate", "Ngày HĐHV bắt đầu", "date"],
      ["internEndDate", "Ngày HĐHV kết thúc", "date"],
      ["internProjectCode", "Mã dự án HV"],
      ["trialContractNo", "Số HĐTV"],
      ["trialStartDate", "Ngày HĐTV bắt đầu", "date"],
      ["trialEndDate", "Ngày HĐTV kết thúc", "date"],
      ["trialSalary", "Mức lương HĐTV", "number"],
      ["trialProjectCode", "Mã dự án HĐTV"],
      ["labor3No", "Số HĐLĐ3-PART"],
      ["labor3Term", "Thời hạn HĐLĐ3-PART"],
      ["labor3StartDate", "Ngày HĐLĐ3-PART bắt đầu", "date"],
      ["labor3EndDate", "Ngày HĐLĐ3-PART kết thúc", "date"],
      ["labor3Salary", "Mức lương HĐLĐ3-PART", "number"],
      ["labor3ProjectCode", "Mã dự án HĐLĐ3-PART"],
      ["labor3FullActualDate", "Ngày làm HĐLĐ3-FULL thực tế", "date"],
      ["labor12No", "Số HĐLĐ12-PART"],
      ["labor12Term", "Thời hạn HĐLĐ12-PART"],
      ["labor12StartDate", "Ngày HĐLĐ12-PART bắt đầu", "date"],
      ["labor12EndDate", "Ngày HĐLĐ12-PART kết thúc", "date"],
      ["labor12Salary", "Mức lương HĐLĐ12-PART", "number"],
      ["labor12ProjectCode", "Mã dự án HĐLĐ12-PART"],
    ],
  },
  {
    key: "socialInsurance",
    title: "Bảo hiểm xã hội",
    fields: [
      ["socialInsuranceNo", "Số sổ BHXH"],
      ["hasOtherLaborContract", "Đang ký HĐLĐ ở nơi khác"],
      ["hasOtherSocialInsurance", "Đang đóng BHXH ở nơi khác"],
      ["receivedOneTimeAllowance", "Nhận trợ cấp 1 lần"],
      ["unemploymentBenefitUntil", "Đang hưởng BHTN đến tháng"],
      ["bhxhReturnAddress", "Địa chỉ nhận tờ rời BHXH"],
      ["mailReceiverName", "Họ tên người nhận thư"],
      ["mailReceiverPhone", "Số điện thoại người nhận thư"],
      ["registeredHospital", "Bệnh viện đã đăng ký"],
    ],
  },
  {
    key: "household",
    title: "Hộ gia đình / NPT",
    fields: [
      ["householdHeadName", "Họ tên chủ hộ"],
      ["householdHeadBhxh", "Mã số BHXH của chủ hộ"],
      ["householdHeadGender", "Giới tính chủ hộ"],
      ["householdHeadBirthDate", "Ngày sinh chủ hộ", "date"],
      ["householdHeadEthnicity", "Dân tộc chủ hộ"],
      ["relationshipToHead", "Quan hệ với chủ hộ"],
      ["householdHeadIdentity", "CCCD chủ hộ"],
      ["householdAddress", "Hộ khẩu chủ hộ"],
      ["dependents", "Người phụ thuộc"],
    ],
  },
];

// Có ít nhất một trường hồ sơ khác rỗng. Giống hasHrProfileData của QLDA: tính mọi mục trong hrProfile.
export function hasHrProfile(profile: StaffMember["hrProfile"]) {
  return Object.values(profile || {}).some((section) =>
    section && typeof section === "object" ? Object.values(section).some((v) => String(v ?? "").trim() !== "") : String(section ?? "").trim() !== "",
  );
}

export function staffSummary(staff: StaffMember[]) {
  const roster = staff.filter((s) => !isExcluded(s));
  const withHr = roster.filter((s) => hasHrProfile(s.hrProfile)).length;
  return { total: roster.length, active: roster.filter((s) => s.status === "active").length, withHr, missingHr: Math.max(roster.length - withHr, 0) };
}

export function staffStatusLabel(s: StaffMember) {
  if (isExcluded(s)) return "Không thuộc dự án";
  return s.status === "active" ? "Đang tham gia" : "Đã khóa";
}

export function staffExportSheet(staff: StaffMember[]) {
  return sheet(
    "Nhân sự dự án",
    ["STT", "Mã nhân viên", "Họ tên", "Vai trò", "Lương cơ bản/ngày", "Bắt đầu", "Kết thúc", "Trạng thái"],
    staff.map((s, i) => [
      i + 1,
      s.employeeCode || "",
      s.fullName || "",
      s.role || "",
      Number(s.baseSalaryDay || 0),
      vnDate(s.startDate),
      vnDate(s.endDate),
      s.status === "active" ? "Đang tham gia" : "Đã khóa",
    ]),
  );
}
