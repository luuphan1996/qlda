import { api, downloadWorkbookFile, type Project } from "../api";
import { saveBlob } from "../export";
import { AttendanceImport } from "../field/attendance-import";
import { CostModel, type CostStore, type PayrollPeriod } from "./model";

// Xuất bảng lương chi tiết như nút "Xuất bảng lương" của QLDA (exportProjectSalaryExcel):
// sheet "Lương" (CTV) + "Bảng theo dõi công" của tháng kỳ lương. Số liệu tính trong
// cost-model.js dùng chung nên file của hai giao diện giống nhau.
export async function exportSalaryExcel(project: Project, period: PayrollPeriod, salaryConfig: CostStore["salaryConfig"]) {
  const { fromDate, toDate } = period;
  const [staff, tasks, attendance, profiles] = await Promise.all([
    api.projectStaff(project.id),
    api.wbsTasks(project.id),
    api.attendanceRange(project.id, fromDate.slice(0, 10), toDate.slice(0, 10)),
    api.salaryProfiles(project.id),
  ]);
  const ctx = { staff, tasks, leader: project.leader || "", checkinRows: [], checkinAllRows: [], checkinMeta: null };
  const rows = CostModel.salaryExportRows({
    period,
    staff,
    attendance,
    tasks,
    profiles,
    salaryConfig: salaryConfig || {},
    findTask: (workName) => AttendanceImport.findTaskByWorkName(ctx, AttendanceImport.workTitle(workName)),
  });
  const workbook = CostModel.salaryWorkbook({
    project,
    period,
    month: fromDate.slice(0, 7),
    rows,
    staff,
    attendance,
    workTitle: AttendanceImport.workTitle,
  });
  saveBlob(await downloadWorkbookFile(project.id, workbook.filename, workbook.sheets), workbook.filename);
  return rows.length;
}
