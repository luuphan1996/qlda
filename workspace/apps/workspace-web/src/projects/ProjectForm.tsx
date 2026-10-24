import React, { useEffect, useState } from "react";
import { api, type DirectoryUser, type HcnsProjectRequest, type Project } from "../api";
import "../cost/cost.css";
import { applyHcns, assignableUsers, assignment, formValues, peopleSummary, PROJECT_STATUS, projectPayload, validateProject, type ProjectFormValues } from "./project-form";

// Tạo dự án (danh sách dự án) hoặc sửa thông tin dự án (tab Cấu hình).
export function ProjectForm({ project, role, onClose, onSaved }: { project?: Project | null; role: string; onClose: () => void; onSaved: (p: Project) => void }) {
  const canPickManager = ["project-admin", "department-leadership"].includes(role);
  const [v, setV] = useState<ProjectFormValues>(() => formValues(project));
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [hcns, setHcns] = useState<{ open: boolean; keyword: string; status: string; rows?: HcnsProjectRequest[]; picked?: HcnsProjectRequest; loading?: boolean }>({
    open: false,
    keyword: "",
    status: "approved",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.directory().then(setUsers).catch(() => setUsers([]));
  }, []);
  const set = (key: keyof ProjectFormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [key]: e.target.value });

  async function loadHcns() {
    setHcns({ ...hcns, loading: true });
    setError("");
    try {
      const data = await api.hcnsProjectRequests(hcns.keyword.trim(), hcns.status);
      setHcns({ ...hcns, rows: data.rows || [], loading: false, picked: undefined });
    } catch (e) {
      setHcns({ ...hcns, rows: [], loading: false });
      setError(e instanceof Error ? e.message : "Không tải được danh sách dự án HCNS");
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const problem = validateProject(v);
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    try {
      const saved = await api.saveProject(projectPayload(v, { existing: project, canPickManager, users, hcnsLeaders: hcns.picked?.leaders }), project?.id);
      onSaved(saved);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được dự án");
    } finally {
      setBusy(false);
    }
  }

  const options = (list: DirectoryUser[], current: string, placeholder: string) => (
    <>
      <option value="">{placeholder}</option>
      {list.map((u) => (
        <option key={u.id} value={assignment(u)}>
          {u.fullName} - {u.employeeCode}
          {u.title ? ` - ${u.title}` : ""}
        </option>
      ))}
      {current && !list.some((u) => assignment(u) === current) && <option value={current}>{current}</option>}
    </>
  );

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form" onSubmit={save}>
        <header>
          <div>
            <small>{project ? project.projectCode : "Phòng Triển khai dự án"}</small>
            <h2>{project ? "Sửa thông tin dự án" : "Tạo dự án mới"}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        {!project && (
          <details className="pf-hcns" open={hcns.open} onToggle={(e) => setHcns({ ...hcns, open: (e.target as HTMLDetailsElement).open })}>
            <summary>Lấy thông tin từ dự án đã duyệt trên HCNS</summary>
            <div className="pf-hcns-row">
              <input value={hcns.keyword} onChange={(e) => setHcns({ ...hcns, keyword: e.target.value })} placeholder="Mã/tên dự án HCNS" />
              <select value={hcns.status} onChange={(e) => setHcns({ ...hcns, status: e.target.value })}>
                <option value="approved">Đã duyệt</option>
                <option value="active">Đang vận hành</option>
                <option value="pending">Chờ duyệt</option>
                <option value="all">Tất cả</option>
              </select>
              <button type="button" className="cr-btn ghost" disabled={hcns.loading} onClick={() => void loadHcns()}>
                {hcns.loading ? "Đang tải…" : "Tải danh sách"}
              </button>
            </div>
            {hcns.rows && (
              <select
                value=""
                onChange={(e) => {
                  const item = hcns.rows![Number(e.target.value)];
                  if (!item) return;
                  setHcns({ ...hcns, picked: item });
                  setV(applyHcns(v, item));
                }}
              >
                <option value="">{hcns.rows.length ? `Chọn 1 trong ${hcns.rows.length} dự án HCNS…` : "Không có dự án phù hợp"}</option>
                {hcns.rows.map((r, i) => (
                  <option key={i} value={i}>
                    {r.projectCode || r.requestId} · {r.projectName}
                  </option>
                ))}
              </select>
            )}
            {hcns.picked && (
              <p className="cr-muted">
                Đã chọn {hcns.picked.projectCode || hcns.picked.requestId}. Leader: {peopleSummary(hcns.picked.leaders)}. Nhân sự tham gia: {peopleSummary(hcns.picked.personnel)}.
              </p>
            )}
          </details>
        )}
        <div className="st-grid">
          <label className="cr-field">
            <span>Mã dự án</span>
            <input value={v.projectCode} onChange={set("projectCode")} />
          </label>
          <label className="cr-field st-wide-2">
            <span>Tên dự án</span>
            <input value={v.name} onChange={set("name")} required />
          </label>
          <label className="cr-field">
            <span>PM phụ trách</span>
            <select value={v.manager} onChange={set("manager")} disabled={!canPickManager} title={canPickManager ? "" : "Chỉ Admin hoặc BLĐ phòng được chọn PM phụ trách dự án."}>
              {options(assignableUsers(users, "project-manager"), v.manager, "Chọn PM dự án (PM hoặc Leader)")}
            </select>
          </label>
          <label className="cr-field">
            <span>Leader dự án</span>
            <select value={v.leader} onChange={set("leader")}>
              {options(assignableUsers(users, "project-leader"), v.leader, "Chọn Leader dự án")}
            </select>
          </label>
          <label className="cr-field">
            <span>Trạng thái</span>
            <select value={v.status} onChange={set("status")}>
              {PROJECT_STATUS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="cr-field">
            <span>Leader từ ngày</span>
            <input type="date" value={v.leaderStartDate} onChange={set("leaderStartDate")} />
          </label>
          <label className="cr-field">
            <span>Leader đến ngày</span>
            <input type="date" value={v.leaderEndDate} onChange={set("leaderEndDate")} />
          </label>
          <label className="cr-field">
            <span>Đơn vị sản lượng bàn giao</span>
            <input value={v.deliveryOutputUnit} onChange={set("deliveryOutputUnit")} placeholder="VD: Trang A4" />
          </label>
          <label className="cr-field">
            <span>Chủ đầu tư</span>
            <input value={v.investor} onChange={set("investor")} required />
          </label>
          <label className="cr-field st-wide-2">
            <span>Vị trí dự án</span>
            <input value={v.siteLocation} onChange={set("siteLocation")} />
          </label>
          <label className="cr-field">
            <span>Ngày bắt đầu</span>
            <input type="date" value={v.startDate} onChange={set("startDate")} required />
          </label>
          <label className="cr-field">
            <span>Ngày kết thúc</span>
            <input type="date" value={v.endDate} min={v.startDate} onChange={set("endDate")} required />
          </label>
          <label className="cr-field st-wide">
            <span>Ghi chú</span>
            <textarea rows={3} value={v.note} onChange={set("note")} />
          </label>
        </div>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn" disabled={busy}>
            {busy ? "Đang lưu…" : project ? "Lưu thay đổi" : "Tạo dự án"}
          </button>
        </footer>
      </form>
    </div>
  );
}
