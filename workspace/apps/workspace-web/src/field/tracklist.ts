// Tracklist tháng (bảng theo dõi công) — cùng bố cục và file xuất với QLDA (app.js:
// renderFullTracklistRows / exportAttendanceMonthExcel): mỗi nhân sự 4 dòng "Công việc 1–4",
// mỗi ngày 4 cột Thời gian · Loại · Nội dung · Khối lượng.
import { AttendanceImport as AI } from "./attendance-import";

export type TrackRow = { employeeCode: string; fullName: string; workDate: string; taskSlot?: number; workHours: number; attendanceType: string; workName: string; quantity: number };
export type TrackStaff = { employeeCode: string; fullName: string };
export type TrackGroup = { code: string; name: string; byDay: Map<string, TrackRow[]> };

export const SLOTS = 4;

export function monthDays(month: string) {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return [] as string[];
  const count = new Date(y, m, 0).getDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

export function monthRange(month: string) {
  const days = monthDays(month);
  return { fromDate: days[0] || "", toDate: days[days.length - 1] || "" };
}

const byName = (a: string, b: string) => a.localeCompare(b, "vi");

// Mọi nhân sự dự án có một nhóm (kể cả chưa có công), cộng người có công nhưng không còn trong danh sách.
export function tracklistGroups(staff: TrackStaff[], rows: TrackRow[]): TrackGroup[] {
  const groups = new Map<string, { staff: TrackStaff | null; rows: TrackRow[] }>();
  [...staff]
    .sort((a, b) => byName(a.fullName || a.employeeCode || "", b.fullName || b.employeeCode || ""))
    .forEach((s) => {
      const key = s.employeeCode || s.fullName;
      if (key) groups.set(key, { staff: s, rows: [] });
    });
  [...rows]
    .sort(
      (a, b) =>
        byName(a.fullName || a.employeeCode || "", b.fullName || b.employeeCode || "") ||
        a.workDate.localeCompare(b.workDate) ||
        Number(a.taskSlot || 0) - Number(b.taskSlot || 0),
    )
    .forEach((row) => {
      const s = staff.find((x) => x.employeeCode === row.employeeCode);
      const key = s?.employeeCode || row.employeeCode || row.fullName || "unknown";
      if (!groups.has(key)) groups.set(key, { staff: s || null, rows: [] });
      groups.get(key)!.rows.push(row);
    });
  return [...groups.values()].map(({ staff: s, rows: list }) => {
    const byDay = new Map<string, TrackRow[]>();
    for (const row of list) {
      if (!byDay.has(row.workDate)) byDay.set(row.workDate, []);
      byDay.get(row.workDate)!.push(row);
    }
    for (const day of byDay.values()) day.sort((a, b) => Number(a.taskSlot || 0) - Number(b.taskSlot || 0));
    return { code: list[0]?.employeeCode || s?.employeeCode || "-", name: list[0]?.fullName || s?.fullName || "Chưa rõ nhân sự", byDay };
  });
}

export const typeLabel = (type: string) => {
  const value = String(type || "").toUpperCase();
  if (value.startsWith("NS")) return "NS";
  if (value.startsWith("CC")) return "CC";
  return value;
};
const num = (n: number) => Number(n || 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 });
const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// Ô của một người · một ngày · một dòng công việc (rỗng nếu không có).
export function cell(group: TrackGroup, day: string, slot: number) {
  const entry = group.byDay.get(day)?.[slot];
  if (!entry) return null;
  return { hours: `${num(entry.workHours)} giờ`, type: typeLabel(entry.attendanceType), work: AI.workTitle(entry.workName), quantity: num(entry.quantity) };
}

export function exportTitle(month: string, projectName: string) {
  const [y, m] = month.split("-");
  return `Bảng Công Tháng ${Number(m)} năm ${y} dự án ${projectName || "Dự án"}`;
}

// File .xls dạng bảng HTML, giống hệt file QLDA xuất (Excel mở trực tiếp).
export function tracklistExcelHtml(month: string, projectName: string, groups: TrackGroup[]) {
  const days = monthDays(month);
  const head1 = days.map((d) => `<th class="full-tracklist-day-header" colspan="4"><span>${d.split("-").reverse().join("/")}</span></th>`).join("");
  const head2 = days
    .map(
      () =>
        '<th class="full-tracklist-day-start full-tracklist-time-col">Thời gian thực hiện</th><th>Loại Chấm Công</th><th>Nội Dung Công Việc</th><th class="full-tracklist-day-end full-tracklist-quantity-col">Khối Lượng Hoàn Thành</th>',
    )
    .join("");
  const body = groups
    .map((g) =>
      Array.from({ length: SLOTS }, (_, slot) => {
        const fixed =
          slot === 0
            ? `<td class="full-tracklist-fixed-col full-tracklist-name-col" rowspan="4"><strong>${esc(g.name)}</strong></td><td class="full-tracklist-fixed-col full-tracklist-code-col" rowspan="4">${esc(g.code)}</td>`
            : "";
        const cells = days
          .map((day) => {
            const c = cell(g, day, slot);
            return `<td class="full-tracklist-day-start full-tracklist-time-col"><span>${c ? esc(c.hours) : ""}</span></td><td>${c ? esc(c.type) : ""}</td><td>${c ? esc(c.work) : ""}</td><td class="full-tracklist-day-end full-tracklist-quantity-col">${c ? esc(c.quantity) : ""}</td>`;
          })
          .join("");
        return `<tr class="full-tracklist-staff-work-row">${fixed}<td class="full-tracklist-fixed-col full-tracklist-role-col">Công việc ${slot + 1}</td>${cells}</tr>`;
      }).join(""),
    )
    .join("");
  const title = exportTitle(month, projectName);
  return `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="UTF-8">
        <!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>BangCongThang</x:Name><x:WorksheetOptions><x:FreezePanes/><x:FrozenNoSplit/><x:SplitHorizontal>2</x:SplitHorizontal/><x:TopRowBottomPane>2</x:TopRowBottomPane/><x:ActivePane>2</x:ActivePane></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
        <style>
          body { font-family: "Times New Roman", Times, serif; font-size: 13pt; }
          table { border-collapse: collapse; font-family: "Times New Roman", Times, serif; font-size: 13pt; }
          th, td { border: 1px solid #cbd5e1; padding: 6px 8px; vertical-align: middle; mso-number-format:"\\@"; }
          th { background: #f8fafc; color: #334155; font-weight: 700; text-align: center; white-space: normal; }
          .full-tracklist-day-header { background: #dffcf8; color: #0e7490; font-weight: 700; border-left: 2px solid #94a3b8; border-right: 1px solid #cbd5e1; }
          .full-tracklist-name-col { background: #ffffff; min-width: 160px; font-weight: 700; }
          .full-tracklist-code-col { background: #ffffff; min-width: 95px; text-align: center; }
          .full-tracklist-role-col { background: #ffffff; min-width: 90px; text-align: center; }
          .full-tracklist-day-start { border-left: 2px solid #cbd5e1; text-align: center; width: 72px; }
          .full-tracklist-day-end { border-right: 1px solid #cbd5e1; text-align: center; width: 82px; }
          .full-tracklist-time-col, .full-tracklist-quantity-col { text-align: center; width: 76px; }
          .full-tracklist-staff-work-row:nth-child(4n + 1) td { border-top: 2px solid #99f6e4; }
        </style>
      </head>
      <body>
        <h3>${esc(title)}</h3>
        <table class="full-tracklist-work-table"><thead><tr><th class="full-tracklist-fixed-col full-tracklist-name-col" rowspan="2">Họ tên</th><th class="full-tracklist-fixed-col full-tracklist-code-col" rowspan="2">Mã nhân viên</th><th class="full-tracklist-fixed-col full-tracklist-role-col" rowspan="2">Công việc</th>${head1}</tr><tr>${head2}</tr></thead><tbody>${body}</tbody></table>
      </body>
    </html>
  `;
}

export const fileName = (title: string) => `${title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()}.xls`;
