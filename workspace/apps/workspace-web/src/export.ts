import { downloadWorkbookFile } from "./api";

// Xuất Excel qua project-service (POST /projects/:id/exports/workbook hoặc /projects/workbook),
// cùng định dạng sheet với web QLDA (buildExportSheet / getWorkbookColumnWidths).
export type Sheet = { name: string; rows: (string | number)[][]; cols: { wch: number }[] };

export function columnWidths(rows: (string | number)[][]) {
  const count = Math.max(...rows.map((r) => r.length), 1);
  return Array.from({ length: count }, (_, i) => {
    const max = rows.reduce((m, r) => Math.max(m, String(r[i] ?? "").length), 8);
    return { wch: Math.min(Math.max(max + 2, i < 3 ? 14 : 10), i < 3 ? 28 : 22) };
  });
}

export function sheet(name: string, header: string[], rows: (string | number)[][]): Sheet {
  const all = [header, ...rows];
  return { name, rows: all, cols: columnWidths(all) };
}

export const safeFileName = (value: string) => String(value || "download").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
export const vnDate = (d?: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");

export async function exportWorkbook(projectId: string | null, filename: string, sheets: Sheet[]) {
  if (!sheets.some((s) => s.rows.length > 1)) throw new Error("Chưa có dữ liệu để xuất Excel.");
  const name = safeFileName(filename);
  const file = name.toLowerCase().endsWith(".xlsx") ? name : `${name}.xlsx`;
  saveBlob(await downloadWorkbookFile(projectId, file, sheets), file);
}

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
