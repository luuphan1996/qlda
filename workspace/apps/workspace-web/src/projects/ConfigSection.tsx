import { useCallback, useEffect, useState } from "react";
import { askText } from "../ui/dialogs";
import { api, type Bootstrap, type ChecklistItem, type Project, type ProjectHealth } from "../api";
import { vnDate } from "../export";
import { navigate } from "../route";
import { PROJECT_STATUS, projectStatusOf } from "./project-form";
import { ProjectForm } from "./ProjectForm";

const SEVERITY: Record<string, string> = { HIGH: "Cao", MEDIUM: "Trung bình", LOW: "Thấp" };

// Tab Cấu hình (Thông tin dự án) — như QLDA: thông tin, sửa dự án (Admin/BLĐ/PM phụ trách),
// khóa/mở khóa Leader (Admin/BLĐ), rà soát sức khỏe và checklist "Thiếu dữ liệu gì?".
export function ConfigSection({ project, boot, onOpen, onChanged }: { project: Project; boot: Bootstrap; onOpen: (tab: string) => void; onChanged: () => void }) {
  const role = boot.actor.role;
  const isAdmin = ["project-admin", "department-leadership"].includes(role);
  const canEdit = isAdmin || project.access?.role === "manager";
  const [health, setHealth] = useState<ProjectHealth>();
  const [checklist, setChecklist] = useState<ChecklistItem[]>();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const review = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const [h, c] = await Promise.all([api.projectHealth(project.id), api.projectChecklist(project.id)]);
      setHealth(h);
      setChecklist(c);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không rà soát được dự án");
    } finally {
      setBusy(false);
    }
  }, [project.id]);
  useEffect(() => void review(), [review]);

  async function toggleLock() {
    const locked = !project.leaderLocked;
    const reason = await askText(`${locked ? "Khóa" : "Mở khóa"} Leader "${project.leader}" trong dự án này? Nhập lý do:`, {
      defaultValue: locked ? "Leader kết thúc phạm vi công việc" : "Leader quay lại hỗ trợ dự án",
    });
    if (!reason?.trim()) return;
    try {
      await api.leaderLock(project.id, locked, reason.trim());
      setNotice(locked ? "Đã khóa Leader." : "Đã mở khóa Leader.");
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không đổi được trạng thái Leader");
    }
  }

  const status = PROJECT_STATUS.find(([v]) => v === projectStatusOf(project))?.[1];
  const missing = (checklist || []).filter((i) => i.status !== "done" && i.status !== "completed");
  const facts: [string, string][] = [
    ["Mã dự án", project.projectCode || "—"],
    ["Trạng thái", status || "—"],
    ["PM phụ trách", project.manager || "Chưa phân công"],
    ["Leader", `${project.leader || "Chưa phân công"}${project.leaderLocked ? " (đã khóa)" : ""}`],
    ["Leader tham gia", project.leaderStartDate ? `${vnDate(project.leaderStartDate)} – ${vnDate(project.leaderEndDate)}` : "—"],
    ["Thời gian dự án", `${vnDate(project.startDate)} – ${vnDate(project.endDate)}`],
    ["Chủ đầu tư", project.investor || "—"],
    ["Vị trí dự án", project.siteLocation || "—"],
    ["Đơn vị sản lượng bàn giao", project.deliveryOutputUnit || "—"],
  ];

  return (
    <section className="cf-page">
      <div className="cf-card">
        <header>
          <h3>{project.name}</h3>
          <span className="cf-actions">
            {canEdit && (
              <button type="button" className="cr-btn ghost" onClick={() => setEditing(true)}>
                Sửa thông tin dự án
              </button>
            )}
            {isAdmin && project.leader && (
              <button type="button" className="cr-btn ghost" onClick={() => void toggleLock()}>
                {project.leaderLocked ? "🔓 Mở khóa Leader" : "🔒 Khóa Leader"}
              </button>
            )}
          </span>
        </header>
        <dl className="cf-grid">
          {facts.map(([k, val]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{val}</dd>
            </div>
          ))}
        </dl>
        {project.note && <p className="cf-note">{project.note}</p>}
      </div>
      {error && <output className="cr-error">{error}</output>}
      {notice && <output key={notice} className="pj-staff-notice">{notice}</output>}
      <div className="cf-card">
        <header>
          <h3>Checklist sức khỏe & khuyến nghị</h3>
          <button type="button" className="cr-btn" disabled={busy} onClick={() => void review()}>
            {busy ? "Đang rà soát…" : "Rà soát dự án"}
          </button>
        </header>
        {health && (
          <ul className="cf-list">
            {[...health.alerts, ...health.recommendations].length === 0 && <li className="cf-ok">✓ Không có cảnh báo.</li>}
            {[...health.alerts, ...health.recommendations].map((a, i) => (
              <li key={i} className={`sev-${a.severity}`}>
                <span>
                  <b>{a.title}</b>
                  <small>{a.message}</small>
                </span>
                <em>{SEVERITY[a.severity] || a.severity}</em>
                {a.actionTab && (
                  <button type="button" className="wk-link" onClick={() => onOpen(a.actionTab!)}>
                    {a.actionLabel || "Xử lý"} →
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="cf-card">
        <header>
          <h3>Thiếu dữ liệu gì?</h3>
          <span className="cr-muted">{checklist ? `${missing.length}/${checklist.length} mục chưa xong` : ""}</span>
        </header>
        <ul className="cf-list">
          {(checklist || []).map((item) => {
            const done = item.status === "done" || item.status === "completed";
            return (
              <li key={item.id} className={done ? "is-done" : `sev-${item.severity}`}>
                <span>
                  <b>
                    {done ? "✓ " : ""}
                    {item.title}
                  </b>
                  <small>{item.description}</small>
                  {item.manualOverride && <small>Ghi đè thủ công: {item.overrideReason || "Chưa ghi lý do"}</small>}
                </span>
                {!done && item.actionTab && (
                  <button type="button" className="wk-link" onClick={() => onOpen(item.actionTab)}>
                    Làm ngay →
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {isAdmin && (
        <div className="cf-card cf-danger">
          <header>
            <h3>Xóa dự án</h3>
            <button
              type="button"
              className="cr-btn danger"
              onClick={async () => {
                const reason = await askText(`Xóa dự án "${project.name}"? Thao tác không hoàn tác được. Nhập lý do:`, { defaultValue: "Dự án tạo nhầm hoặc không còn triển khai" });
                if (!reason?.trim()) return;
                api
                  .deleteProject(project.id, reason.trim())
                  .then(() => navigate("projects"))
                  .catch((e) => setError(e instanceof Error ? e.message : "Không xóa được dự án"));
              }}
            >
              Xóa dự án
            </button>
          </header>
          <p className="cr-muted">Chỉ Admin/BLĐ. Dùng cho dự án tạo nhầm hoặc không còn triển khai; bắt buộc ghi lý do vào nhật ký.</p>
        </div>
      )}
      {editing && (
        <ProjectForm
          project={project}
          role={role}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setNotice("Đã cập nhật thông tin dự án.");
            onChanged();
            void review();
          }}
        />
      )}
    </section>
  );
}
