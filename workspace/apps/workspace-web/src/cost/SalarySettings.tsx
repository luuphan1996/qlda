import { useCallback, useEffect, useRef, useState } from "react";
import { confirmAction } from "../ui/dialogs";
import { api, type Project } from "../api";
import { money, normalizeSalaryConfig, normalizeSalaryProfile, profileDateError, vnDate, type CostStore, type SalaryProfile } from "./model";

// Profile lương CTV theo giai đoạn + quy tắc chuyên cần của tab Lương (QLDA: salaryProfileBox).
// Chỉ Admin/BLĐ và PM phụ trách (canManageSalaryConfig) — trùng với người thấy tab Lương.
export function SalarySettings({ project, config, onChanged }: { project: Project; config: CostStore["salaryConfig"]; onChanged: () => void }) {
  const [profiles, setProfiles] = useState<SalaryProfile[]>();
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<SalaryProfile | "new">();
  // Tự mở khi dự án chưa có profile (chưa tính được lương); sau đó để người dùng tự gập/mở.
  const [open, setOpen] = useState(false);
  const loaded = useRef(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const list = (await api.salaryProfiles(project.id)).map(normalizeSalaryProfile);
      if (!loaded.current && !list.length) setOpen(true);
      loaded.current = true;
      setProfiles(list);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được profile lương");
    }
  }, [project.id]);
  useEffect(() => {
    void load();
  }, [load]);

  async function remove(profile: SalaryProfile) {
    if (!(await confirmAction(`Xóa profile lương "${profile.name}"?`, { ok: "Xóa", danger: true }))) return;
    try {
      await api.deleteSalaryProfile(project.id, profile.id);
      await load();
      onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không xóa được profile");
    }
  }

  return (
    <details className="cs-settings" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        Profile lương &amp; chuyên cần
        <small>{profiles === undefined ? "Đang tải…" : profiles.length ? `${profiles.length} profile` : "Chưa có profile — chưa tính được lương"}</small>
      </summary>
      {error && <output className="cr-error">{error}</output>}
      <div className="cs-settings-head">
        <b>Profile lương dự án</b>
        <button type="button" className="cr-btn small" onClick={() => setEditing("new")}>
          ＋ Thêm profile
        </button>
      </div>
      {profiles && !profiles.length && <p className="cr-empty">Thêm profile để áp mức lương CTV theo giai đoạn dự án.</p>}
      <ul className="cs-profiles">
        {profiles?.map((p) => (
          <li key={p.id}>
            <span className="cr-main">
              <b>{p.name}</b>
              <small>
                {vnDate(p.startDate)} – {p.endDate ? vnDate(p.endDate) : "chưa kết thúc"}
              </small>
              <small>
                Lương CTV {money(p.projectSalaryDay)}/ngày · OT {p.otRateWeekday} · CN {p.otRateSunday}
              </small>
              {p.note && <small>{p.note}</small>}
            </span>
            <span className="cs-row-actions">
              <button type="button" className="cr-btn small ghost" onClick={() => setEditing(p)}>
                Sửa
              </button>
              <button type="button" className="cr-btn small ghost danger-text" onClick={() => void remove(p)}>
                Xóa
              </button>
            </span>
          </li>
        ))}
      </ul>
      <AttendanceBonusForm projectId={project.id} config={config} onSaved={onChanged} />
      {editing && profiles && (
        <SalaryProfileDialog
          project={project}
          profile={editing === "new" ? undefined : editing}
          profiles={profiles}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            void load();
            onChanged();
          }}
        />
      )}
    </details>
  );
}

function AttendanceBonusForm({ projectId, config, onSaved }: { projectId: string; config: CostStore["salaryConfig"]; onSaved: () => void }) {
  const current = normalizeSalaryConfig(config);
  const [day, setDay] = useState(String(current.attendanceBonusDay));
  const [hours, setHours] = useState(String(current.attendanceBonusMinHours));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  useEffect(() => {
    setDay(String(current.attendanceBonusDay));
    setHours(String(current.attendanceBonusMinHours));
  }, [current.attendanceBonusDay, current.attendanceBonusMinHours]);

  async function save() {
    setBusy(true);
    setStatus("");
    try {
      await api.patchCostStore(projectId, { salaryConfig: normalizeSalaryConfig({ attendanceBonusDay: Number(day), attendanceBonusMinHours: Number(hours) }) });
      setStatus("Đã lưu quy tắc chuyên cần.");
      onSaved();
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : "Không lưu được");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cs-bonus">
      <b>Quy tắc chuyên cần</b>
      <label className="cr-field">
        <span>Mức chuyên cần/ngày</span>
        <input type="number" min="0" step="1000" inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value)} />
      </label>
      <label className="cr-field">
        <span>Số giờ tối thiểu</span>
        <input type="number" min="0" step="0.5" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />
      </label>
      <button type="button" className="cr-btn ghost" disabled={busy} onClick={() => void save()}>
        {busy ? "Đang lưu…" : "Lưu quy tắc"}
      </button>
      {status && <small className="cr-muted">{status}</small>}
    </div>
  );
}

function SalaryProfileDialog({
  project,
  profile,
  profiles,
  onClose,
  onSaved,
}: {
  project: Project;
  profile?: SalaryProfile;
  profiles: SalaryProfile[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(() => normalizeSalaryProfile(profile || { name: "Giai đoạn lương CTV", startDate: project.startDate || "" }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (patch: Partial<SalaryProfile>) => setForm((f) => ({ ...f, ...patch }));
  const dateError = profileDateError(profiles, form.startDate, form.endDate, profile?.id);

  async function save() {
    if (dateError) return setError(dateError);
    setBusy(true);
    setError("");
    try {
      const { id: _id, ...body } = form;
      await api.saveSalaryProfile(project.id, { ...body, name: body.name.trim() }, profile?.id);
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được profile");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form" onSubmit={(e) => (e.preventDefault(), void save())}>
        <header>
          <div>
            <small>{project.name}</small>
            <h2>{profile ? "Sửa profile lương" : "Thêm profile lương"}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="cs-form-grid">
          <label className="cr-field">
            <span>Tên profile</span>
            <input value={form.name} maxLength={160} onChange={(e) => set({ name: e.target.value })} required />
          </label>
          <label className="cr-field">
            <span>Lương dự án CTV/ngày</span>
            <input
              type="number"
              min="0"
              step="10000"
              inputMode="numeric"
              value={form.projectSalaryDay}
              onChange={(e) => set({ projectSalaryDay: Number(e.target.value) })}
            />
          </label>
          <label className="cr-field">
            <span>Hệ số OT thường</span>
            <input
              type="number"
              min="0"
              step="0.1"
              inputMode="decimal"
              value={form.otRateWeekday}
              onChange={(e) => set({ otRateWeekday: Number(e.target.value) })}
            />
          </label>
          <label className="cr-field">
            <span>Hệ số OT Chủ nhật</span>
            <input
              type="number"
              min="0"
              step="0.1"
              inputMode="decimal"
              value={form.otRateSunday}
              onChange={(e) => set({ otRateSunday: Number(e.target.value) })}
            />
          </label>
          <label className="cr-field">
            <span>Ngày bắt đầu</span>
            <input type="date" value={form.startDate} onChange={(e) => set({ startDate: e.target.value })} required />
          </label>
          <label className="cr-field">
            <span>Ngày kết thúc</span>
            <input type="date" value={form.endDate} onChange={(e) => set({ endDate: e.target.value })} />
          </label>
        </div>
        <label className="cr-field">
          <span>Ghi chú</span>
          <input value={form.note} onChange={(e) => set({ note: e.target.value })} />
        </label>
        <p className="cr-muted">Profile chỉ áp dụng khi tính lương cho CTV/nhân sự không phải Leader. Leader dùng hồ sơ/công tác phí riêng.</p>
        <p className={dateError ? "cr-reject" : "cr-muted"}>{dateError || "Khoảng ngày có thể sử dụng."}</p>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button type="submit" className="cr-btn" disabled={busy || Boolean(dateError)}>
            {busy ? "Đang lưu…" : "Lưu profile"}
          </button>
        </footer>
      </form>
    </div>
  );
}
