import { useEffect, useMemo, useState } from "react";
import { api, type Project, type StaffMember } from "../api";
import type { AttendanceRow } from "./attendance";
import { cell, exportTitle, fileName, monthDays, monthRange, SLOTS, tracklistExcelHtml, tracklistGroups } from "./tracklist";

const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

// Bảng theo dõi công tháng (như "Tracklist tháng" của QLDA) + xuất Excel cùng mẫu.
export function TracklistMonth({ project, month, onMonth, onOpenDay }: { project: Project; month: string; onMonth: (m: string) => void; onOpenDay: (date: string) => void }) {
  const [rows, setRows] = useState<AttendanceRow[]>();
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const { fromDate, toDate } = monthRange(month);
    setRows(undefined);
    setError("");
    Promise.all([api.attendanceRange(project.id, fromDate, toDate), api.projectStaff(project.id)])
      .then(([list, people]) => {
        setRows(list);
        setStaff(people);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Không tải được công tháng"));
  }, [project.id, month]);

  const days = monthDays(month);
  const groups = useMemo(() => tracklistGroups(staff, rows || []), [staff, rows]);
  const key = q.trim().toLowerCase();
  const shown = key ? groups.filter((g) => `${g.name} ${g.code}`.toLowerCase().includes(key)) : groups;
  const totalHours = (rows || []).reduce((s, r) => s + Number(r.workHours || 0), 0);

  function exportExcel() {
    const html = tracklistExcelHtml(month, project.name, groups);
    const url = URL.createObjectURL(new Blob(["﻿", html], { type: "application/vnd.ms-excel;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName(exportTitle(month, project.name));
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="tl-month">
      <div className="tl-bar">
        <label>
          <span>Tháng</span>
          <input type="month" value={month} onChange={(e) => e.target.value && onMonth(e.target.value)} />
        </label>
        <label className="tl-search">
          <span>Lọc nhân sự</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Họ tên hoặc mã NV" />
        </label>
        <small>
          {rows ? `${new Set(rows.map((r) => r.workDate)).size} ngày có công · ${rows.length} dòng · ${totalHours.toLocaleString("vi-VN")} giờ` : "Đang tải…"}
        </small>
        <button type="button" className="fd-btn ghost" disabled={!rows} onClick={exportExcel}>
          ⤓ Xuất Excel tháng
        </button>
      </div>
      {error && <output className="fd-error">{error}</output>}
      {rows && (
        <div className="tl-wrap">
          <table className="tl-table">
            <thead>
              <tr>
                <th className="tl-fix tl-name" rowSpan={2}>
                  Họ tên
                </th>
                <th className="tl-fix tl-slot" rowSpan={2}>
                  Việc
                </th>
                {days.map((d) => (
                  <th key={d} colSpan={4} className="tl-day">
                    <button type="button" onClick={() => onOpenDay(d)} title="Mở ngày công này">
                      {WEEKDAY[new Date(`${d}T00:00:00`).getDay()]} {d.slice(8)}/{d.slice(5, 7)}
                    </button>
                  </th>
                ))}
              </tr>
              <tr>
                {days.map((d) => [
                  <th key={`${d}h`} className="tl-sub tl-start">Giờ</th>,
                  <th key={`${d}t`} className="tl-sub">Loại</th>,
                  <th key={`${d}w`} className="tl-sub">Nội dung</th>,
                  <th key={`${d}q`} className="tl-sub">KL</th>,
                ])}
              </tr>
            </thead>
            <tbody>
              {shown.map((g) =>
                Array.from({ length: SLOTS }, (_, slot) => (
                  <tr key={`${g.code}-${slot}`} className={slot === 0 ? "tl-first" : ""}>
                    {slot === 0 && (
                      <th className="tl-fix tl-name" rowSpan={SLOTS} scope="rowgroup">
                        <b>{g.name}</b>
                        <small>{g.code}</small>
                      </th>
                    )}
                    <td className="tl-fix tl-slot">{slot + 1}</td>
                    {days.map((d) => {
                      const c = cell(g, d, slot);
                      return [
                        <td key={`${d}h`} className="tl-start">{c?.hours.replace(" giờ", "h") || ""}</td>,
                        <td key={`${d}t`}>{c?.type || ""}</td>,
                        <td key={`${d}w`} className="tl-work">{c?.work || ""}</td>,
                        <td key={`${d}q`}>{c && c.quantity !== "0" ? c.quantity : ""}</td>,
                      ];
                    })}
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
