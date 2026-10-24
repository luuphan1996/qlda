(function(root) {
  const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g,'d').replace(/Đ/g,'D').trim().toUpperCase();
  function isCompanyStaff(person = {}) {
    const code = norm(person.employeeCode || person.employee_code || person.externalEmployeeCode);
    if (/^CTV/.test(code)) return false;
    if (/^NV[\s_-]*\d/.test(code)) return true;
    const types = [person.employeeType, person.employee_type].map(norm);
    if (types.some((v) => ['CTV', 'CONG TAC VIEN', 'COLLABORATOR'].includes(v))) return false;
    if (types.some((v) => ['INTERNAL','EMPLOYEE','STAFF','NHAN VIEN','NHAN VIEN CONG TY','NHAN SU CONG TY','CHINH THUC'].includes(v))) return true;
    return [person.role, person.externalRole, person.external_role].map(norm).some((v) => ['EMPLOYEE','DEPLOY_STAFF','DEPUTY','TEAM_LEAD','ADMIN','PROJECT-ADMIN','DEPARTMENT-LEADERSHIP','PROJECT-MANAGER','PROJECT-LEADER'].includes(v));
  }
  function isCompanyAttendance(row = {}, staff = []) {
    const employeeCode = norm(row.employeeCode || row.employee_code);
    const matches = employeeCode
      ? staff.filter((p) => norm(p.employeeCode || p.employee_code) === employeeCode)
      : staff.filter((p) => norm(p.fullName || p.full_name) === norm(row.fullName || row.full_name) && norm(row.fullName || row.full_name));
    // Names alone are not enough when different people share the same name.
    return isCompanyStaff(row) || (matches.length > 0 && matches.every(isCompanyStaff));
  }
  const api = { isCompanyStaff, isCompanyAttendance };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QldaAttendancePersonnel = api;
})(typeof window !== 'undefined' ? window : globalThis);
