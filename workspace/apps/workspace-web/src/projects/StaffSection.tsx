import React, { useCallback, useEffect, useMemo, useState } from "react";
import { askText } from "../ui/dialogs";
import { api, type Bootstrap, type Project, type StaffMember } from "../api";
import { Avatar } from "../chat/MessageItem";
import "../cost/cost.css";
import { exportWorkbook, safeFileName, vnDate } from "../export";
import { HR_SECTIONS, hasHrProfile, isExcluded, isParticipating, STAFF_ROLES, staffExportSheet, staffStatusLabel, staffSummary } from "./staff";

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase();
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

// Tab Nhân sự của hub dự án. Ghi (thêm/sửa/xóa/đồng bộ/hồ sơ) chỉ Admin/BLĐ hoặc PM phụ trách,
// giống canUpdateProjectInformation của QLDA (server cũng chặn như vậy).
export function StaffSection({ project, boot }: { project: Project; boot: Bootstrap }) {
  const canManage = ["project-admin", "department-leadership"].includes(boot.actor.role) || project.access?.role === "manager";
  const [rows, setRows] = useState<StaffMember[]>();
  const [q, setQ] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState<StaffMember | null>();
  const [profile, setProfile] = useState<StaffMember>();

  const load = useCallback(() => {
    api.projectStaff(project.id).then(setRows).catch((reason) => setError(reason.message));
  }, [project.id]);
  useEffect(() => load(), [load]);

  const shown = useMemo(
    () =>
      (rows || []).filter(
        (s) => (showAll || isParticipating(s)) && (!q || fold(`${s.fullName} ${s.employeeCode} ${s.role} ${s.phone} ${s.email}`).includes(fold(q))),
      ),
    [rows, q, showAll],
  );
  if (!rows && !error) return <p className="wc-muted">Đang tải…</p>;
  const summary = staffSummary(rows || []);

  async function run(label: string, fn: () => Promise<string | void>) {
    setBusy(label);
    setError("");
    setNotice("");
    try {
      const message = await fn();
      if (message) setNotice(message);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Thao tác thất bại");
    } finally {
      setBusy("");
    }
  }
  // Như QLDA: lấy check-in 30 ngày gần nhất (không trước ngày bắt đầu dự án) để cập nhật danh sách.
  const sync = () =>
    run("sync", async () => {
      const to = new Date();
      const from = new Date(to);
      from.setDate(from.getDate() - 30);
      const start = project.startDate ? new Date(project.startDate) : null;
      const result = await api.syncCheckinStaff(project.id, isoDate(start && start > from ? start : from), isoDate(to));
      load();
      return `Đã đồng bộ ${result.synced?.length || 0} nhân sự từ check-in/HCNS.`;
    });
  const exportExcel = () => run("export", () => exportWorkbook(project.id, `nhan-su-${safeFileName(project.name)}`, [staffExportSheet(rows || [])]));
  const remove = async (s: StaffMember) => {
    const reason = await askText(`Xóa nhân sự "${s.fullName}" khỏi dự án? Nhập lý do:`, { defaultValue: "Điều chỉnh phân công nhân sự dự án" });
    if (!reason?.trim()) return;
    void run("remove", async () => {
      await api.deleteProjectStaff(project.id, s.id, reason.trim());
      load();
      return `Đã xóa nhân sự "${s.fullName}".`;
    });
  };

  return (
    <div className="pj-staff">
      <div className="pj-staff-summary">
        <article>
          <span>Đang tham gia</span>
          <b>{summary.active}</b>
        </article>
        <article>
          <span>Tổng danh sách</span>
          <b>{summary.total}</b>
        </article>
        <article>
          <span>Đã có hồ sơ HCNS</span>
          <b>{summary.withHr}</b>
        </article>
        <article className={summary.missingHr ? "is-warn" : ""}>
          <span>Cần bổ sung hồ sơ</span>
          <b>{summary.missingHr}</b>
        </article>
      </div>
      <div className="pj-staff-tools">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm tên, mã NV, vai trò, SĐT…" aria-label="Tìm nhân sự" />
        <label className="wc-check-row">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Hiện cả người đã khóa / không thuộc dự án
        </label>
        <span className="pj-staff-actions">
          {canManage && (
            <button type="button" className="cr-btn ghost" disabled={Boolean(busy)} onClick={() => void sync()} title="Lấy nhân sự từ check-in/HCNS 30 ngày gần nhất">
              {busy === "sync" ? "Đang lấy danh sách…" : "↻ Cập nhật danh sách"}
            </button>
          )}
          <button type="button" className="cr-btn ghost" disabled={Boolean(busy) || !rows?.length} onClick={() => void exportExcel()}>
            ⤓ Xuất Excel
          </button>
          {canManage && (
            <button type="button" className="cr-btn" onClick={() => setEditing(null)}>
              ＋ Nhân sự
            </button>
          )}
        </span>
      </div>
      {error && <output className="cr-error">{error}</output>}
      {notice && <output key={notice} className="pj-staff-notice">{notice}</output>}
      <div className="pj-staff-grid">
        {shown.map((s) => (
          <article key={s.id} className={isParticipating(s) ? "" : "is-inactive"}>
            <Avatar id={s.id} name={s.fullName} />
            <span>
              <b>{s.fullName}</b>
              <small>
                {s.employeeCode}
                {s.legacyEmployeeCode && ` (mã cũ ${s.legacyEmployeeCode})`}
                {(s.externalRole || s.role) && ` · ${s.externalRole || s.role}`}
                {s.employeeType && ` · ${s.employeeType}`}
              </small>
              {s.phone && <small>☎ {s.phone}</small>}
              <small>
                {s.startDate ? `Từ ${vnDate(s.startDate)}` : ""}
                {s.endDate ? ` đến ${vnDate(s.endDate)}` : ""}
              </small>
              <small className="pj-staff-badges">
                <i className={hasHrProfile(s.hrProfile) ? "ok" : "warn"}>{hasHrProfile(s.hrProfile) ? "Đã có hồ sơ" : "Thiếu hồ sơ"}</i>
                {!isParticipating(s) && <i className="danger">{isExcluded(s) ? "Không thuộc dự án" : staffStatusLabel(s)}</i>}
              </small>
              <span className="pj-staff-row-actions">
                <button type="button" onClick={() => setProfile(s)}>
                  Hồ sơ HCNS
                </button>
                {canManage && (
                  <>
                    <button type="button" onClick={() => setEditing(s)}>
                      Sửa
                    </button>
                    <button type="button" className="danger" onClick={() => remove(s)}>
                      Xóa
                    </button>
                  </>
                )}
              </span>
            </span>
          </article>
        ))}
      </div>
      {rows && !shown.length && <p className="cr-empty">Không có nhân sự phù hợp.</p>}
      {editing !== undefined && (
        <StaffForm
          project={project}
          staff={editing}
          onClose={() => setEditing(undefined)}
          onSaved={(message) => {
            setEditing(undefined);
            setNotice(message);
            load();
          }}
        />
      )}
      {profile && (
        <HrProfileDialog
          project={project}
          staff={profile}
          readOnly={!canManage}
          onClose={() => setProfile(undefined)}
          onSaved={() => {
            setProfile(undefined);
            setNotice(`Đã lưu hồ sơ HCNS của ${profile.fullName}.`);
            load();
          }}
        />
      )}
    </div>
  );
}

// Thêm/sửa nhân sự: gửi lại toàn bộ bản ghi cũ (trừ các trường lương dự án cũ) như QLDA.
function StaffForm({ project, staff, onClose, onSaved }: { project: Project; staff: StaffMember | null; onClose: () => void; onSaved: (message: string) => void }) {
  const [form, setForm] = useState({
    employeeCode: staff?.employeeCode || "",
    fullName: staff?.fullName || "",
    employeeType: staff?.employeeType || "",
    role: staff?.role || "member",
    baseSalaryDay: Number(staff?.baseSalaryDay || 0),
    startDate: staff?.startDate?.slice(0, 10) || project.startDate?.slice(0, 10) || "",
    endDate: staff?.endDate?.slice(0, 10) || "",
    status: staff?.status || "active",
    note: staff?.note || "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [key]: key === "baseSalaryDay" ? Number(e.target.value) : e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!form.employeeCode.trim() || !form.fullName.trim()) return setError("Cần mã nhân viên và họ tên.");
    if (!form.startDate) return setError("Cần ngày bắt đầu tham gia dự án.");
    setBusy(true);
    try {
      const { projectSalaryDay: _a, otRateWeekday: _b, otRateSunday: _c, ...existing } = (staff || {}) as StaffMember & Record<string, unknown>;
      void _a;
      void _b;
      void _c;
      await api.saveProjectStaff(project.id, { ...existing, ...form, employeeCode: form.employeeCode.trim(), fullName: form.fullName.trim(), employeeType: form.employeeType.trim(), note: form.note.trim() });
      onSaved(staff ? "Đã cập nhật thông tin nhân sự." : "Đã thêm nhân sự dự án.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form" onSubmit={save}>
        <header>
          <div>
            <small>{project.name}</small>
            <h2>{staff ? "Sửa thông tin nhân sự" : "Thêm nhân sự"}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="st-grid">
          <label className="cr-field">
            <span>Mã nhân viên</span>
            <input value={form.employeeCode} onChange={set("employeeCode")} disabled={Boolean(staff)} required />
          </label>
          <label className="cr-field">
            <span>Họ và tên</span>
            <input value={form.fullName} onChange={set("fullName")} required />
          </label>
          <label className="cr-field">
            <span>Loại nhân sự</span>
            <input value={form.employeeType} onChange={set("employeeType")} placeholder="VD: FSI, thời vụ, CTV" />
          </label>
          <label className="cr-field">
            <span>Vai trò</span>
            <select value={form.role} onChange={set("role")}>
              {STAFF_ROLES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
              {!STAFF_ROLES.some(([v]) => v === form.role) && <option value={form.role}>{form.role}</option>}
            </select>
          </label>
          <label className="cr-field">
            <span>Lương cơ bản/ngày</span>
            <input type="number" min="0" step="10000" value={form.baseSalaryDay} onChange={set("baseSalaryDay")} />
          </label>
          <label className="cr-field">
            <span>Trạng thái</span>
            <select value={form.status} onChange={set("status")}>
              <option value="active">Đang tham gia</option>
              <option value="locked">Đã khóa</option>
            </select>
          </label>
          <label className="cr-field">
            <span>Từ ngày</span>
            <input type="date" value={form.startDate} onChange={set("startDate")} required />
          </label>
          <label className="cr-field">
            <span>Đến ngày</span>
            <input type="date" value={form.endDate} min={form.startDate} onChange={set("endDate")} />
          </label>
          <label className="cr-field st-wide">
            <span>Ghi chú</span>
            <textarea rows={2} value={form.note} onChange={set("note")} />
          </label>
        </div>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn" disabled={busy}>
            {busy ? "Đang lưu…" : "Lưu nhân sự"}
          </button>
        </footer>
      </form>
    </div>
  );
}

function HrProfileDialog({
  project,
  staff,
  readOnly,
  onClose,
  onSaved,
}: {
  project: Project;
  staff: StaffMember;
  readOnly: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [profile, setProfile] = useState<Record<string, Record<string, string>>>(() => structuredClone((staff.hrProfile || {}) as Record<string, Record<string, string>>));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const value = (section: string, field: string) => profile[section]?.[field] ?? "";
  const setValue = (section: string, field: string, v: string) => setProfile((p) => ({ ...p, [section]: { ...(p[section] || {}), [field]: v } }));

  async function save() {
    setBusy(true);
    setError("");
    try {
      const trimmed = Object.fromEntries(
        Object.entries(profile).map(([k, v]) => [k, v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([f, x]) => [f, typeof x === "string" ? x.trim() : x])) : v]),
      );
      await api.saveProjectStaff(project.id, { ...staff, hrProfile: trimmed });
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được hồ sơ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <div className="cr-dialog" role="dialog" aria-label="Hồ sơ HCNS">
        <header>
          <div>
            <small>{readOnly ? "Xem hồ sơ nhân sự" : "Hồ sơ HCNS"}</small>
            <h2>
              {staff.fullName} · {staff.employeeCode}
            </h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="cr-facts">
          <span>SĐT: {staff.phone || "—"}</span>
          <span>Email: {staff.email || "—"}</span>
          <span>Phòng ban: {staff.department || "—"}</span>
          <span>{staff.status === "active" ? "Đang tham gia" : "Đã khóa"}</span>
        </div>
        {HR_SECTIONS.map((section) => (
          <fieldset key={section.key} className="st-section">
            <legend>{section.title}</legend>
            <div className="st-grid">
              {section.fields.map(([field, label, type]) => (
                <label key={field} className="cr-field">
                  <span>{label}</span>
                  <input type={type || "text"} value={value(section.key, field)} disabled={readOnly} onChange={(e) => setValue(section.key, field, e.target.value)} />
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Đóng
          </button>
          {!readOnly && (
            <button type="button" className="cr-btn" disabled={busy} onClick={() => void save()}>
              {busy ? "Đang lưu…" : "Lưu hồ sơ"}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
