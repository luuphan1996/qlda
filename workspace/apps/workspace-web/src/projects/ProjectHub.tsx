import { useEffect, useMemo, useState } from "react";
import { ProductionSection } from "../field/ProductionSection";
import { AttendanceSection } from "../field/AttendanceSection";
import { EquipmentSection } from "../field/EquipmentHub";
import {
  api,
  openInQlda,
  type Bootstrap,
  type ControlRoom,
  type Milestone,
  type NavSummary,
  type Project,
  type ProjectAlert,
  type ProjectHealth,
  type StaffMember,
  type WorkItem,
} from "../api";
import { Avatar } from "../chat/MessageItem";
import { fold } from "../chat/text";
import { navigate } from "../route";
import { dueText, PRIORITY, STATUS } from "../work/shared";
import { projectRoomLabel, projectRoomMeta, sortProjectRooms } from "../chat/project-rooms";
import { Icon } from "../ui/Icon";
import { deadlineText, GROUPS, HEALTH, num, personName, sectionOf, vnDate, visibleSections, type Section } from "./sections";
import { CostSection } from "../cost/CostSheet";
import { StaffSection } from "./StaffSection";
import { AuditSection } from "./AuditSection";
import { TasksSection } from "./TasksSection";
import { AcceptanceSection, RiskSection } from "./GovernanceSections";
import { ContractsSection } from "./ContractsSection";
import { TimelineSection } from "./TimelineSection";
import { ConfigSection } from "./ConfigSection";
import { Delivery, Intelligence, Triage, useOverviewInsights } from "./OverviewInsights";

// Trạng thái dự báo của control-room (forecastCompletionDate): ok | completed |
// insufficient_data | insufficient_wbs. Với "ok" so ngày dự báo với ngày kết thúc.
export function forecastText(status: string, forecastDate: string, endDate: string) {
  if (status === "completed") return "Đã đạt 100% khối lượng";
  if (status === "insufficient_wbs") return "Chưa đủ WBS/khối lượng để dự báo";
  if (status === "insufficient_data") return "Chưa có sản lượng gần đây để dự báo";
  if (!forecastDate) return "—";
  if (!endDate) return "Theo năng suất hiện tại";
  const late = Math.round((Date.parse(forecastDate) - Date.parse(endDate)) / 86_400_000);
  return late > 0 ? `Dự báo trễ ${late} ngày so với kết thúc` : "Kịp ngày kết thúc";
}
const SEVERITY: Record<string, { label: string; tone: string }> = {
  HIGH: { label: "Cao", tone: "danger" },
  MEDIUM: { label: "Trung bình", tone: "warn" },
  LOW: { label: "Thấp", tone: "info" },
};

function Bar({ value, target }: { value: number; target?: number }) {
  return (
    <span className="pj-bar">
      <i style={{ width: `${Math.max(0, Math.min(100, value || 0))}%` }} />
      {target != null && <em style={{ left: `${Math.max(0, Math.min(100, target))}%` }} />}
    </span>
  );
}

function QldaSection({ project, section }: { project: Project; section: Section }) {
  return (
    <div className="pj-qlda">
      <span className="pj-qlda-icon"><Icon name={section.icon} size={22} /></span>
      <h3>{section.label}</h3>
      <p>{section.hint}.</p>
      <p className="wc-muted-text">
        Phân hệ này chưa có trên Workspace. Trong lúc chờ, mở trên web cũ — phiên đăng nhập được giữ nguyên.
      </p>
      <button type="button" className="wk-primary" onClick={() => void openInQlda(`#/qlda/${project.id}?tab=${section.qldaTab}`)}>
        Mở {section.label} trên web cũ ↗
      </button>
    </div>
  );
}

// Tab chạy một phần trên Workspace: nói rõ việc nào vẫn làm trên QLDA (module-rollout.json → qldaOnly).
function QldaMore({ project, section }: { project: Project; section: Section }) {
  if (!section.native || !section.qldaOnly?.length) return null;
  return (
    <div className="pj-qlda-more" role="note">
      <span>
        <b>Chưa có trên Workspace:</b> {section.qldaOnly.join(", ")}.
      </span>
      <button type="button" onClick={() => void openInQlda(`#/qlda/${project.id}?tab=${section.qldaTab || section.key}`)}>
        Làm trên web cũ ↗
      </button>
    </div>
  );
}

function AlertList({ items, onOpen }: { items: ProjectAlert[]; onOpen: (tab: string) => void }) {
  if (!items.length) return <p className="pj-ok">✓ Không có cảnh báo. Dự án đang ổn định.</p>;
  return (
    <ul className="pj-alerts">
      {items.map((a, i) => {
        const s = SEVERITY[a.severity] || SEVERITY.LOW;
        return (
          <li key={`${a.type || a.ruleCode}-${i}`} className={`tone-${s.tone}`}>
            <span className={`pj-sev tone-${s.tone}`}>{s.label}</span>
            <span className="pj-alert-text">
              <b>{a.title}</b>
              <small>{a.message}</small>
            </span>
            {a.actionTab && (
              <button type="button" className="wk-link" onClick={() => onOpen(a.actionTab!)}>
                {a.actionLabel || "Xử lý"} →
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Overview({
  project,
  boot,
  control,
  health,
  milestones,
  onOpen,
  onReload,
}: {
  project: Project;
  boot: Bootstrap;
  control?: ControlRoom;
  health?: ProjectHealth;
  milestones: Milestone[];
  onOpen: (tab: string) => void;
  onReload: () => Promise<void>;
}) {
  const variance = control?.scheduleVariance ?? 0;
  const behind = variance < -5;
  const unit = project.deliveryOutputUnit || "";
  const facts = (health?.facts || {}) as Record<string, number>;
  const insights = useOverviewInsights(project, boot);
  return (
    <div className="pj-overview">
      <section className="pj-metrics">
        <article className="pj-metric is-wide">
          <span>Tiến độ thực tế</span>
          <b>{num(control?.projectProgress ?? project.progress, 1)}%</b>
          <Bar value={control?.projectProgress ?? project.progress} target={control?.baselineProgress} />
          <small className={behind ? "is-behind" : ""}>
            Kế hoạch gốc {num(control?.baselineProgress, 1)}% · {variance >= 0 ? "vượt" : "chậm"} {num(Math.abs(variance), 1)}%
          </small>
        </article>
        <article className="pj-metric">
          <span>Sản lượng lũy kế</span>
          <b>{num(control?.producedTotal)}</b>
          <small>
            / {num(control?.baselineVolume)} {unit} kế hoạch
          </small>
        </article>
        <article className="pj-metric">
          <span>Hôm nay · Tuần này</span>
          <b>{num(control?.producedToday)}</b>
          <small>
            Tuần: {num(control?.producedThisWeek)} {unit}
          </small>
        </article>
        <article className="pj-metric">
          <span>Năng suất / ngày</span>
          <b className={(control?.avgDailyProductivity || 0) < (control?.requiredDailyProductivity || 0) ? "is-behind" : ""}>{num(control?.avgDailyProductivity)}</b>
          <small>Cần đạt {num(control?.requiredDailyProductivity)}</small>
        </article>
        <article className="pj-metric">
          <span>Dự báo hoàn thành</span>
          <b>{control?.forecastDate ? vnDate(control.forecastDate) : "—"}</b>
          <small className={control?.forecastDate && project.endDate && control.forecastDate > project.endDate ? "is-behind" : ""}>
            {control ? forecastText(control.forecastStatus, control.forecastDate, project.endDate) : "—"}
          </small>
        </article>
        <article className="pj-metric">
          <span>Ngày kết thúc</span>
          <b>{vnDate(project.endDate)}</b>
          <small>{deadlineText(project.endDate, project.completed)}</small>
        </article>
      </section>

      <Triage project={project} control={control} health={health} insights={insights} onOpen={onOpen} />

      <div className="pj-columns">
        <section className="pj-card-box">
          <header>
            <h3>Cảnh báo theo quy tắc</h3>
            <small>{health ? `${health.alerts.length} cảnh báo` : "Đang tải…"}</small>
          </header>
          {health && <AlertList items={health.recommendations.length ? health.recommendations : health.alerts} onOpen={onOpen} />}
          {/* Checklist khởi tạo còn thiếu nằm trong "Việc cần xử lý" (nhóm Dữ liệu), như QLDA. */}
        </section>

        <section className="pj-card-box">
          <header>
            <h3>Mốc dự án</h3>
            <small>{milestones.length} mốc</small>
          </header>
          {!milestones.length && <p className="wc-muted-text">Chưa có mốc.</p>}
          <ol className="pj-milestones">
            {milestones.map((m) => {
              const done = m.status === "done" || m.status === "completed" || Boolean(m.actualDate);
              const current = control?.nextMilestone?.id === m.id;
              return (
                <li key={m.id} className={`${done ? "is-done" : ""}${current ? " is-current" : ""}`}>
                  <span className="pj-ms-dot">{done ? "✓" : ""}</span>
                  <span className="pj-ms-body">
                    <span className="pj-ms-line">
                      <b>{m.name}</b>
                      {m.milestoneType === "checkpoint" ? <small className="pj-tag">Checkpoint</small> : m.weight > 0 && <small className="pj-tag">{num(m.weight)}%</small>}
                      {current && <small className="pj-tag is-current">Mốc tiếp theo</small>}
                    </span>
                    {m.milestoneType !== "checkpoint" && <Bar value={m.progress} />}
                    <small>
                      {m.milestoneType !== "checkpoint" && `${num(m.progress, 1)}% · `}
                      KH {vnDate(m.plannedDate || m.endDate)}
                      {m.forecastDate && ` · Dự báo ${vnDate(m.forecastDate)}`}
                      {m.actualDate && ` · Thực tế ${vnDate(m.actualDate)}`}
                    </small>
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      </div>

      <Delivery project={project} boot={boot} control={control} insights={insights} onReload={onReload} onOpen={onOpen} />
      <Intelligence data={insights.intelligence} />

      <div className="pj-columns">
        <section className="pj-card-box">
          <header>
            <h3>Thông tin dự án</h3>
          </header>
          <dl className="wk-meta">
            <dt>Mã dự án</dt>
            <dd>{project.projectCode || "—"}</dd>
            <dt>Chủ đầu tư</dt>
            <dd>{project.investor || "—"}</dd>
            <dt>PM</dt>
            <dd>{personName(project.manager) || "—"}</dd>
            <dt>Leader</dt>
            <dd>{personName(project.leader) || "—"}</dd>
            <dt>Thời gian</dt>
            <dd>
              {vnDate(project.startDate)} → {vnDate(project.endDate)}
            </dd>
            {project.siteLocation && (
              <>
                <dt>Địa điểm</dt>
                <dd>{project.siteLocation}</dd>
              </>
            )}
            <dt>Đơn vị sản lượng</dt>
            <dd>{project.deliveryOutputUnit || "—"}</dd>
          </dl>
        </section>
        <section className="pj-card-box">
          <header>
            <h3>Số liệu nhanh</h3>
          </header>
          <div className="pj-facts">
            <button type="button" onClick={() => onOpen("staff")}>
              <b>{num(facts.activeStaffCount)}</b>
              <span>Nhân sự</span>
            </button>
            <button type="button" onClick={() => onOpen("tasks")}>
              <b>{num(control?.taskCounts?.total ?? facts.taskCount)}</b>
              <span>Đầu mục WBS</span>
            </button>
            <button type="button" className={(control?.taskCounts?.overdue || 0) > 0 ? "is-alert" : ""} onClick={() => onOpen("tasks")}>
              <b>{num(control?.taskCounts?.overdue)}</b>
              <span>WBS quá hạn</span>
            </button>
            <button type="button" onClick={() => onOpen("risk")}>
              <b>{num(control?.openRiskCount)}</b>
              <span>Rủi ro mở</span>
            </button>
            <button type="button" onClick={() => onOpen("acceptance")}>
              <b>{num(control?.pendingAcceptanceCount)}</b>
              <span>Nghiệm thu chờ</span>
            </button>
            <button type="button" onClick={() => onOpen("attendance")}>
              <b>{facts.latestAttendanceDate ? vnDate(String(facts.latestAttendanceDate)) : "—"}</b>
              <span>Chấm công gần nhất</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

function ProjectChat({ boot, projectId }: { boot: Bootstrap; projectId: string }) {
  // Cùng thứ tự với Trao đổi: Báo cáo · Trao đổi chung · Nhận thiết bị · Quản trị lãnh đạo.
  // Dự án đã hoàn thành vẫn xem lại lịch sử được ở đây dù đã ẩn khỏi danh sách phòng.
  const rooms = sortProjectRooms(boot.channels.filter((c) => c.projectId === projectId));
  if (!rooms.length) return <p className="wc-muted">Bạn chưa ở phòng trao đổi nào của dự án này.</p>;
  return (
    <div className="pj-rooms">
      {rooms.map((c) => (
        <button key={c.id} type="button" className="pj-room" onClick={() => navigate("chat", { channel: c.id })}>
          <span className="wc-room-icon">{projectRoomMeta(c)?.icon || (c.membershipMode === "restricted" ? "🔒" : "#")}</span>
          <span className="pj-room-text">
            <b>{projectRoomLabel(c)}</b>
            <small>{c.lastMessage ? `${c.lastMessage.actorName}: ${c.lastMessage.body}` : "Chưa có tin nhắn"}</small>
          </span>
          {c.unreadCount > 0 && <b className="pj-unread">{c.unreadCount}</b>}
        </button>
      ))}
    </div>
  );
}

function ProjectWork({ projectId }: { projectId: string }) {
  const [rows, setRows] = useState<WorkItem[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    api
      .workItems({ view: "all", projectId })
      .then((result) => setRows(result.rows.filter((r) => r.status !== "cancelled")))
      .catch((reason) => setError(reason.message));
  }, [projectId]);
  if (error) return <output className="wc-error">{error}</output>;
  if (!rows) return <p className="wc-muted">Đang tải…</p>;
  if (!rows.length) return <p className="wc-muted">Dự án chưa có đầu việc trong Hộp việc.</p>;
  return (
    <div className="wk-list">
      {rows.map((item) => {
        const s = STATUS[item.status];
        return (
          <button key={item.id} type="button" className="wk-list-row" onClick={() => navigate("work", { item: item.id })}>
            <span className="wk-list-title">
              <small>{item.code}</small>
              <b>
                {item.priority !== "normal" && <span className={`wk-priority is-${item.priority}`}>{PRIORITY[item.priority]}</span>} {item.title}
              </b>
            </span>
            <span>
              <span className={`wk-status tone-${s.tone}`}>{s.label}</span>
            </span>
            <span className="wk-people">
              {item.assignees.slice(0, 3).map((a) => (
                <Avatar key={a.id} id={a.id} name={a.name} size="xs" />
              ))}
              <small>{item.assignees.map((a) => a.name).join(", ")}</small>
            </span>
            <span className={`wk-due${item.overdue ? " is-overdue" : ""}`}>{dueText(item)}</span>
          </button>
        );
      })}
    </div>
  );
}

export function ProjectHub({ boot, projectId, tab }: { boot: Bootstrap; projectId: string; tab: string }) {
  const role = boot.actor.role;
  const section = sectionOf(tab, role);
  const [project, setProject] = useState<Project>();
  const [control, setControl] = useState<ControlRoom>();
  const [health, setHealth] = useState<ProjectHealth>();
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [nav, setNav] = useState<NavSummary>({});
  const [error, setError] = useState("");

  const reloadProject = () => api.project(projectId, true).then(setProject).catch((reason) => setError(reason.message));
  // Sau "Lấy công Leader" hay "Tải lại" chỉ số: tải lại control-room (quỹ công, đường S).
  const reloadControl = () => api.projectControlRoom(projectId).then(setControl, () => undefined);
  useEffect(() => {
    setProject(undefined);
    setControl(undefined);
    setHealth(undefined);
    setError("");
    api.project(projectId, true).then(setProject).catch((reason) => setError(reason.message));
    // Nguồn phụ: lỗi riêng lẻ không chặn cả hub.
    api.projectControlRoom(projectId).then(setControl).catch(() => undefined);
    api.projectHealth(projectId).then(setHealth).catch(() => undefined);
    api.projectMilestones(projectId).then(setMilestones).catch(() => setMilestones([]));
    api.projectNav(projectId).then((r) => setNav(r.items || {})).catch(() => setNav({}));
  }, [projectId]);

  const open = (key: string) => navigate("projects", { id: projectId, tab: key });
  const sections = visibleSections(role);
  const rooms = boot.channels.filter((c) => c.projectId === projectId);
  const unread = rooms.reduce((sum, c) => sum + (c.muted ? 0 : c.unreadCount), 0);

  if (error)
    return (
      <div className="wc-empty-room">
        <b>Không mở được dự án</b>
        <span>{error}</span>
        <button type="button" className="wk-link" onClick={() => navigate("projects")}>
          ← Về danh sách dự án
        </button>
      </div>
    );
  if (!project) return <p className="wc-muted">Đang tải dự án…</p>;
  const health_ = HEALTH[project.completed ? "ok" : project.healthLevel || ""];
  const mainRoom = rooms.find((c) => c.type === "project");
  return (
    <div className="pj-hub">
      <header className="pj-hub-head">
        <button type="button" className="pj-back" aria-label="Về danh sách dự án" onClick={() => navigate("projects")}>
          <Icon name="back" size={18} />
        </button>
        <div className="pj-hub-title">
          <small>
            {project.projectCode}
            {project.investor && ` · ${project.investor}`}
          </small>
          <h2>{project.name}</h2>
        </div>
        <span className={`pj-health tone-${project.completed ? "muted" : health_.tone}`}>{project.completed ? "Đã hoàn thành" : health_.label}</span>
        <div className="pj-hub-actions">
          {mainRoom && (
            <button type="button" onClick={() => navigate("chat", { channel: mainRoom.id })}>
              <Icon name="chat" size={16} /> Trao đổi{unread > 0 && <b className="pj-unread">{unread}</b>}
            </button>
          )}
        </div>
      </header>
      {/* Điện thoại: thanh tab quá dài để lướt — chọn phân hệ bằng danh sách. */}
      <label className="pj-tab-select">
        <span>Phân hệ</span>
        <select value={section.key} onChange={(e) => open(e.target.value)} aria-label="Chọn phân hệ dự án">
          {GROUPS.map((g) => {
            const items = sections.filter((s) => s.group === g.key);
            if (!items.length) return null;
            return (
              <optgroup key={g.key} label={g.label}>
                {items.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                    {nav[s.key]?.count ? ` · ${nav[s.key]!.count}` : ""}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
      </label>
      <nav className="pj-tabs" aria-label="Phân hệ dự án">
        {GROUPS.map((g) => {
          const items = sections.filter((s) => s.group === g.key);
          if (!items.length) return null;
          return (
            <div key={g.key} className="pj-tab-group" role="group" aria-label={g.label} title={g.label}>
              <small>{g.label}</small>
              <div>
                {items.map((s) => {
                  const badge = s.key === "chat" ? (unread ? { count: unread, severity: "info" } : undefined) : nav[s.key];
                  return (
                    <button
                      key={s.key}
                      type="button"
                      className={`${section.key === s.key ? "is-on" : ""}${s.native ? "" : " is-legacy"}`}
                      title={s.native ? s.hint : `${s.hint} — đang mở trên QLDA`}
                      onClick={() => open(s.key)}
                    >
                      <Icon name={s.icon} size={16} /> {s.label}
                      {!s.native && <i className="pj-legacy-mark">↗</i>}
                      {badge && badge.count > 0 && <b className={`pj-badge sev-${badge.severity}`}>{badge.count}</b>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>
      <div className="pj-hub-body">
        <QldaMore project={project} section={section} />
        {section.key === "overview" && (
          <Overview project={project} boot={boot} control={control} health={health} milestones={milestones} onOpen={open} onReload={reloadControl} />
        )}
        {section.key === "chat" && <ProjectChat boot={boot} projectId={projectId} />}
        {section.key === "work" && <ProjectWork projectId={projectId} />}
        {section.key === "staff" && <StaffSection project={project} boot={boot} />}
        {section.key === "production" && <ProductionSection project={project} boot={boot} />}
        {section.key === "attendance" && <AttendanceSection project={project} boot={boot} />}
        {section.key === "equipment" && <EquipmentSection project={project} actor={boot.actor} />}
        {section.key === "cost" && <CostSection project={project} boot={boot} />}
        {section.key === "audit" && <AuditSection project={project} />}
        {section.key === "tasks" && <TasksSection project={project} boot={boot} />}
        {section.key === "risk" && <RiskSection project={project} boot={boot} />}
        {section.key === "acceptance" && <AcceptanceSection project={project} boot={boot} />}
        {section.key === "contracts" && <ContractsSection project={project} boot={boot} />}
        {section.key === "timeline" && <TimelineSection project={project} boot={boot} />}
        {section.key === "config" && <ConfigSection project={project} boot={boot} onOpen={open} onChanged={() => void reloadProject()} />}
        {!section.native && <QldaSection project={project} section={section} />}
      </div>
    </div>
  );
}
