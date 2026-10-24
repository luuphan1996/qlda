import { useMemo, useState } from "react";
import { api, type Project, type StaffMember } from "../api";
import "../cost/cost.css";
import "./attendance-import.css";
import { AttendanceImport as AI, type CompareRow, type ImportContext, type ImportPayload, type TaskLike } from "./attendance-import";

// Nhập chấm công ngày từ bảng Excel của Leader — cùng quy tắc với QLDA vì dùng chung
// services/web-admin/src/attendance-import.js: đọc bảng → rà soát lỗi → đối soát API
// check-in (bắt lý do khi thiếu/lệch) → (ghi đè ngày cũ) → ghi từng dòng.

type Row = ImportPayload & { rowId: number };
type Step =
  | { kind: "paste" }
  | { kind: "loading" }
  | { kind: "review"; ctx: ImportContext; existing: ImportPayload[]; existingIds: string[]; workDate: string; totalRows: number; duplicates: number };

const HINT = "STT | Họ tên | Dòng công việc | Thời gian (giờ) | Loại (CC, NS, CC.OT, NS.OT) | Nội dung công việc | Khối lượng";
const fmt = (n: number) => Number(n || 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 });
const vnDate = (d: string) => d.split("-").reverse().join("/");

export function AttendanceImportDialog({
  project,
  date,
  canAddStaff,
  onClose,
  onDone,
}: {
  project: Project;
  date: string;
  // Thêm nhân sự dự án: chỉ Admin/BLĐ hoặc PM phụ trách (server chặn Leader).
  canAddStaff: boolean;
  onClose: () => void;
  onDone: (workDate: string) => void;
}) {
  const [step, setStep] = useState<Step>({ kind: "paste" });
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [overwrite, setOverwrite] = useState(false);
  const [newStaff, setNewStaff] = useState<Record<string, { code: string; name: string }>>({});
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");

  async function loadContext(staff?: StaffMember[], tasks?: TaskLike[]): Promise<Pick<ImportContext, "staff" | "tasks" | "leader">> {
    return {
      staff: staff || (await api.projectStaff(project.id)),
      tasks: tasks || ((await api.projectTasks(project.id)) as unknown as TaskLike[]),
      leader: project.leader || "",
    };
  }

  async function review() {
    setError("");
    if (!text.trim()) return setError("Dán bảng chấm công từ Excel trước khi rà soát.");
    setStep({ kind: "loading" });
    try {
      const base = await loadContext();
      const parsed = AI.parsePaste(text, { ...base, checkinRows: [], checkinAllRows: [], checkinMeta: null }, date);
      if (!parsed.payloads.length) throw new Error("Không đọc được dòng chấm công hợp lệ. Cần đủ các cột: " + HINT + ".");
      const workDate = parsed.workDate;
      // API check-in lỗi vẫn cho rà soát: mọi người thành "Thiếu API" và phải có lý do.
      let checkin: Pick<ImportContext, "checkinRows" | "checkinAllRows" | "checkinMeta">;
      try {
        const [mine, all] = await Promise.all([api.checkinAttendance(project.id, workDate), api.checkinAttendance(project.id, workDate, true)]);
        checkin = { checkinRows: mine.rows || [], checkinAllRows: all.rows || [], checkinMeta: { ...mine, query: { date: workDate } } };
      } catch (reason) {
        checkin = { checkinRows: [], checkinAllRows: [], checkinMeta: { query: { date: workDate }, apiLoadError: reason instanceof Error ? reason.message : "Không tải được API chấm công" } };
      }
      const ctx: ImportContext = { ...base, ...checkin };
      const existingAll = (await api.attendance(project.id, workDate)) as unknown as (ImportPayload & { id: string })[];
      const existing = AI.filterDaily(ctx, existingAll);
      const { unique, duplicates } = AI.dedupePayloads(parsed.payloads);
      const daily = AI.filterDaily(ctx, unique);
      if (!daily.length) throw new Error("Không còn dòng cần nhập sau khi bỏ nhân sự công ty (mã NV).");
      setRows(daily.map((p, i) => ({ ...p, rowId: i })));
      setReasons({});
      setOverwrite(false);
      setStep({ kind: "review", ctx, existing, existingIds: existing.map((r) => (r as { id?: string }).id || "").filter(Boolean), workDate, totalRows: parsed.payloads.length, duplicates });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không rà soát được");
      setStep({ kind: "paste" });
    }
  }

  const ctx = step.kind === "review" ? step.ctx : null;
  const validated = useMemo(() => {
    if (step.kind !== "review") return [] as Row[];
    return AI.validateRows(step.ctx, rows, overwrite ? [] : step.existing).map((v, i) => ({ ...v, rowId: rows[i].rowId }));
  }, [step, rows, overwrite]);
  const comparison = useMemo(() => (ctx ? AI.compareWithCheckin(ctx, validated) : null), [ctx, validated]);

  // Nhóm theo người (giữ thứ tự dán) để hiện một ô đối soát API cho mỗi người.
  const groups = useMemo(() => {
    const map = new Map<string, { id: string; rows: Row[]; compare?: CompareRow }>();
    validated.forEach((row) => {
      const id = row.employeeCode || row.fullName || row.unmatchedName || `row-${row.rowId}`;
      if (!map.has(id)) map.set(id, { id, rows: [] });
      map.get(id)!.rows.push(row);
    });
    for (const g of map.values()) g.compare = ctx && comparison ? AI.comparisonRowFor(ctx, comparison.rows, g.rows[0]) : undefined;
    return [...map.values()];
  }, [validated, ctx, comparison]);
  const apiOnly = (comparison?.rows || []).filter((r) => r.status === "missing-excel");
  const errorRows = validated.filter((r) => r.previewErrors?.length).length;
  const missingReasons = (comparison?.rows || []).filter((r) => AI.needsReason(r.status) && !reasons[r.key]?.trim()).length;
  const needOverwrite = step.kind === "review" && step.existing.length > 0 && !overwrite;
  const canConfirm = step.kind === "review" && !errorRows && !missingReasons && !needOverwrite && !progress;

  const update = (rowId: number, patch: Partial<ImportPayload>) => setRows((list) => list.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  const updateGroup = (group: { rows: Row[] }, patch: Partial<ImportPayload>) => {
    const ids = new Set(group.rows.map((r) => r.rowId));
    setRows((list) => list.map((r) => (ids.has(r.rowId) ? { ...r, ...patch } : r)));
  };
  function pullApi(group: { rows: Row[]; compare?: CompareRow }) {
    if (!group.compare) return;
    const next = AI.distributeApiHours(group.rows.map((r) => Number(r.workHours || 0)), group.compare.apiHours);
    const byId = new Map(group.rows.map((r, i) => [r.rowId, next[i]]));
    setRows((list) => list.map((r) => (byId.has(r.rowId) ? { ...r, workHours: byId.get(r.rowId)! } : r)));
  }
  const pullAll = () => groups.filter((g) => g.compare && AI.canPullApiHours(g.compare)).forEach(pullApi);

  async function quickAdd(group: { id: string; rows: Row[] }) {
    if (step.kind !== "review") return;
    const draft = newStaff[group.id] || { code: "", name: group.rows[0].unmatchedName || group.rows[0].fullName };
    if (!draft.code.trim() || !draft.name.trim()) return setError("Cần nhập đủ Mã NV và Họ tên trước khi thêm nhanh nhân sự.");
    setError("");
    try {
      await api.addProjectStaff(project.id, {
        employeeCode: draft.code.trim(),
        fullName: draft.name.trim(),
        employeeType: "",
        role: "member",
        baseSalaryDay: 0,
        startDate: project.startDate || step.workDate,
        endDate: "",
        status: "active",
        note: "Thêm nhanh từ rà soát chấm công Excel (Workspace)",
      });
      const base = await loadContext(undefined, step.ctx.tasks);
      setStep({ ...step, ctx: { ...step.ctx, staff: base.staff } });
      updateGroup(group, { employeeCode: draft.code.trim(), fullName: draft.name.trim(), unmatchedName: "" });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thêm được nhân sự");
    }
  }

  async function confirm() {
    if (step.kind !== "review" || !comparison || !canConfirm) return;
    setError("");
    try {
      let done = 0;
      if (overwrite) {
        for (const id of step.existingIds) {
          setProgress(`Đang xóa dòng cũ ${++done}/${step.existingIds.length}…`);
          await api.deleteAttendance(project.id, id, `Ghi đè chấm công ngày ${vnDate(step.workDate)} từ bảng rà soát (Workspace)`);
        }
      }
      done = 0;
      for (const row of validated) {
        setProgress(`Đang ghi ${++done}/${validated.length} dòng…`);
        const compare = AI.comparisonRowFor(step.ctx, comparison.rows, row);
        const { rowId: _rowId, ...payload } = row;
        void _rowId;
        await api.createAttendance(project.id, AI.buildImportPayload(payload, compare, (compare && reasons[compare.key]) || ""));
      }
      onDone(step.workDate);
    } catch (reason) {
      setError(`${reason instanceof Error ? reason.message : "Không ghi được"} — đã dừng ở dòng đang ghi; mở lại ngày để kiểm tra.`);
      setProgress("");
    }
  }

  const tasks = ctx?.tasks || [];
  const staff = ctx?.staff || [];
  return (
    <div className="modal-backdrop" role="presentation">
      <div className="ai-dialog" role="dialog" aria-label="Nhập chấm công từ Excel">
        <header>
          <div>
            <small>{project.name}</small>
            <h2>{step.kind === "review" ? `Rà soát chấm công ${vnDate(step.workDate)}` : "Nhập chấm công từ Excel"}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose} disabled={Boolean(progress)}>
            ×
          </button>
        </header>

        {step.kind !== "review" ? (
          <>
            <p className="ai-hint">
              Chọn vùng bảng công trong Excel (kể cả dòng tiêu đề có ngày dd/mm/yyyy) rồi dán vào đây. Cột: {HINT}. Không có ngày trong bảng thì lấy ngày {vnDate(date)}.
            </p>
            <textarea className="ai-paste" value={text} onChange={(e) => setText(e.target.value)} placeholder="Dán bảng chấm công (Ctrl+V)…" rows={12} autoFocus />
            {error && <output className="cr-error">{error}</output>}
            <footer className="cr-foot">
              <button type="button" className="cr-btn ghost" onClick={onClose}>
                Hủy
              </button>
              <button type="button" className="cr-btn" disabled={step.kind === "loading"} onClick={() => void review()}>
                {step.kind === "loading" ? "Đang đối soát API…" : "Rà soát"}
              </button>
            </footer>
          </>
        ) : (
          <>
            <p className="ai-summary">
              Đọc được {step.totalRows} dòng, sẽ nhập {validated.length} dòng
              {step.duplicates ? `, bỏ ${step.duplicates} dòng trùng trong bảng dán` : ""}
              {errorRows ? `, còn ${errorRows} dòng cần sửa` : ""}. {comparison?.summary}
            </p>
            {step.existing.length > 0 && (
              <label className={`ai-overwrite${overwrite ? "" : " is-required"}`}>
                <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
                Ngày {vnDate(step.workDate)} đã có {step.existing.length} dòng chấm công. Ghi đè bằng dữ liệu vừa dán.
              </label>
            )}
            <div className="ai-groups">
              {groups.map((group) => {
                const first = group.rows[0];
                const cmp = group.compare;
                const meta = cmp ? AI.ISSUE_META[cmp.status] : undefined;
                const unmatched = !AI.findStaffByCodeOrName(step.ctx, first.employeeCode, first.fullName);
                const draft = newStaff[group.id] || { code: "", name: first.unmatchedName || first.fullName };
                return (
                  <section key={group.id} className={`ai-person status-${cmp?.status || "none"}`}>
                    <header>
                      <div>
                        <b>{first.fullName || first.unmatchedName}</b>
                        <small>{first.employeeCode || "chưa có mã NV"}</small>
                      </div>
                      {cmp && (
                        <div className="ai-compare">
                          <em>{meta?.[0]}</em>
                          <small>
                            {cmp.apiStatus === "NO_API"
                              ? `${cmp.label} · Excel ${fmt(cmp.excelHours)}h`
                              : `API ${fmt(cmp.apiHours)}h (${cmp.checkIn || "--:--"}–${cmp.checkOut || "--:--"}${cmp.apiStatus ? ` · ${cmp.apiStatus}` : ""}) · Excel ${fmt(cmp.excelHours)}h · lệch ${fmt(cmp.diff)}h`}
                          </small>
                        </div>
                      )}
                      {cmp && AI.canPullApiHours(cmp) && (
                        <button type="button" className="cr-btn small ghost" onClick={() => pullApi(group)}>
                          Lấy giờ API
                        </button>
                      )}
                    </header>
                    {unmatched && (
                      <div className="ai-unmatched">
                        <select
                          value=""
                          onChange={(e) => {
                            const s = staff.find((x) => x.employeeCode === e.target.value);
                            if (s) updateGroup(group, { employeeCode: s.employeeCode, fullName: s.fullName, unmatchedName: "" });
                          }}
                          aria-label="Chọn nhân sự trong dự án"
                        >
                          <option value="">Chọn nhân sự trong dự án…</option>
                          {staff.map((s) => (
                            <option key={s.employeeCode} value={s.employeeCode}>
                              {s.fullName} ({s.employeeCode})
                            </option>
                          ))}
                        </select>
                        {canAddStaff ? (
                          <>
                            <span>hoặc thêm mới:</span>
                            <input value={draft.code} onChange={(e) => setNewStaff({ ...newStaff, [group.id]: { ...draft, code: e.target.value } })} placeholder="Mã NV" />
                            <input value={draft.name} onChange={(e) => setNewStaff({ ...newStaff, [group.id]: { ...draft, name: e.target.value } })} placeholder="Họ tên" />
                            <button type="button" className="cr-btn small ghost" onClick={() => void quickAdd(group)}>
                              Thêm nhanh nhân sự
                            </button>
                          </>
                        ) : (
                          <span>Chưa có trong dự án — nhờ PM thêm nhân sự rồi rà soát lại.</span>
                        )}
                      </div>
                    )}
                    {group.rows.map((row) => (
                      <div key={row.rowId} className={`ai-row${row.previewErrors?.length ? " has-error" : ""}`}>
                        <label>
                          <span>Giờ</span>
                          <input type="number" min="0" step="0.25" inputMode="decimal" value={row.workHours} onChange={(e) => update(row.rowId, { workHours: Number(e.target.value) })} />
                        </label>
                        <label>
                          <span>Loại</span>
                          <select value={row.attendanceType} onChange={(e) => update(row.rowId, { attendanceType: e.target.value })}>
                            {AI.ATTENDANCE_TYPES.map((t) => (
                              <option key={t}>{t}</option>
                            ))}
                          </select>
                        </label>
                        <label className="ai-task">
                          <span>Công việc</span>
                          <select
                            value={row.workTaskId}
                            onChange={(e) => {
                              const t = tasks.find((x) => x.id === e.target.value);
                              update(row.rowId, { workTaskId: e.target.value, workName: t ? `${t.workType} - ${t.workContent}` : row.workName });
                            }}
                          >
                            {!row.workTaskId && <option value="">{AI.workTitle(row.workName)} (chưa khớp WBS)</option>}
                            {tasks.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.taskKind === "external" ? t.workContent : `${t.workType} - ${t.workContent}`}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          <span>Khối lượng</span>
                          <input type="number" min="0" step="any" inputMode="decimal" value={row.quantity} onChange={(e) => update(row.rowId, { quantity: Number(e.target.value) })} />
                        </label>
                        {row.previewErrors?.length ? <p className="ai-error">{row.previewErrors.join("; ")}</p> : null}
                      </div>
                    ))}
                    {cmp && AI.needsReason(cmp.status) && (
                      <input
                        className="ai-reason"
                        value={reasons[cmp.key] || ""}
                        onChange={(e) => setReasons({ ...reasons, [cmp.key]: e.target.value })}
                        placeholder="Lý do/xác nhận (bắt buộc) — VD: quên chấm ra, điện thoại hỏng…"
                      />
                    )}
                  </section>
                );
              })}
              {apiOnly.map((cmp) => (
                <section key={cmp.key} className="ai-person status-missing-excel">
                  <header>
                    <div>
                      <b>{cmp.fullName}</b>
                      <small>{cmp.employeeCode || "—"}</small>
                    </div>
                    <div className="ai-compare">
                      <em>{AI.ISSUE_META["missing-excel"][0]}</em>
                      <small>
                        API {fmt(cmp.apiHours)}h ({cmp.checkIn || "--:--"}–{cmp.checkOut || "--:--"}) nhưng bảng Excel chưa có dòng công việc
                      </small>
                    </div>
                  </header>
                  <input
                    className="ai-reason"
                    value={reasons[cmp.key] || ""}
                    onChange={(e) => setReasons({ ...reasons, [cmp.key]: e.target.value })}
                    placeholder="Bổ sung dòng vào Excel và dán lại, hoặc ghi lý do xác nhận"
                  />
                </section>
              ))}
            </div>
            {error && <output className="cr-error">{error}</output>}
            <footer className="cr-foot">
              <span className="ai-status">
                {progress ||
                  (needOverwrite
                    ? "Cần xác nhận ghi đè ngày đã có công."
                    : errorRows
                      ? `${errorRows} dòng còn lỗi.`
                      : missingReasons
                        ? `${missingReasons} người cần lý do đối soát.`
                        : "Sẵn sàng nhập.")}
              </span>
              <button type="button" className="cr-btn ghost" disabled={Boolean(progress)} onClick={() => setStep({ kind: "paste" })}>
                ‹ Dán lại
              </button>
              <button type="button" className="cr-btn ghost" disabled={Boolean(progress)} onClick={pullAll}>
                Lấy giờ API cho tất cả
              </button>
              <button type="button" className="cr-btn" disabled={!canConfirm} onClick={() => void confirm()}>
                Đồng ý nhập công
              </button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
