import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Bootstrap, type Project } from "../api";
import { exportWorkbook } from "../export";
import { projectsExportSheet } from "./project-form";
import { ProjectForm } from "./ProjectForm";
import { fold } from "../chat/text";
import { navigate, type Route } from "../route";
import { ProjectHub } from "./ProjectHub";
import { daysUntil, deadlineText, HEALTH, num, personName, vnDate } from "./sections";
import "../chat/chat.css";
import "../chat/live.css";
import "../work/work.css";
import "./projects.css";

type Scope = "active" | "completed" | "all";
type Sort = "attention" | "deadline" | "progress" | "name";
const HEALTH_RANK: Record<string, number> = { risk: 0, watch: 1, "": 2, ok: 3 };

function remember(key: string, value?: string) {
  try {
    if (value === undefined) return localStorage.getItem(key) || "";
    localStorage.setItem(key, value);
  } catch {
    /* tiện ích ghi nhớ */
  }
  return "";
}

function Progress({ value, baseline }: { value: number; baseline?: number }) {
  const v = Math.max(0, Math.min(100, value || 0));
  const b = baseline == null ? null : Math.max(0, Math.min(100, baseline));
  return (
    <span className="pj-bar" title={b == null ? `${num(v, 1)}%` : `Thực tế ${num(v, 1)}% · Kế hoạch ${num(b, 1)}%`}>
      <i style={{ width: `${v}%` }} />
      {b != null && <em style={{ left: `${b}%` }} />}
    </span>
  );
}

export function ProjectsPage({ boot, route }: { boot: Bootstrap; route: Route }) {
  const projectId = route.params.get("id") || "";
  if (projectId) return <ProjectHub boot={boot} projectId={projectId} tab={route.params.get("tab") || "overview"} />;
  return <ProjectList boot={boot} />;
}

function ProjectList({ boot }: { boot: Bootstrap }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [summaries, setSummaries] = useState<Record<string, Partial<Project>>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<Scope>(() => (remember("pj.scope") as Scope) || "active");
  const [sort, setSort] = useState<Sort>(() => (remember("pj.sort") as Sort) || "attention");
  const [layout, setLayout] = useState<"cards" | "table">(() => (remember("pj.layout") as "cards" | "table") || "cards");
  const alive = useRef(true);
  const pendingCount = projects.filter((p) => !p.completed && !summaries[p.id] && !failed[p.id]).length;

  useEffect(() => {
    alive.current = true;
    api
      .projectList()
      .then((rows) => {
        if (!alive.current) return;
        setProjects(rows);
        setLoading(false);
        // Sức khỏe/tiến độ thực tế tính riêng từng dự án: tải dần, 4 dự án một lượt.
        const queue = rows.filter((p) => !p.completed).map((p) => p.id);
        const worker = async () => {
          while (queue.length && alive.current) {
            const id = queue.shift()!;
            const detail = await api.project(id, true).catch(() => null);
            if (!alive.current) return;
            if (detail) setSummaries((all) => ({ ...all, [id]: detail }));
            else setFailed((all) => ({ ...all, [id]: true }));
          }
        };
        void Promise.all([worker(), worker(), worker(), worker()]);
      })
      .catch((reason) => {
        setError(reason instanceof Error ? reason.message : "Không tải được danh sách dự án");
        setLoading(false);
      });
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    remember("pj.scope", scope);
    remember("pj.sort", sort);
    remember("pj.layout", layout);
  }, [scope, sort, layout]);

  const rows = useMemo(() => {
    const merged = projects.map((p) => ({ ...p, ...(summaries[p.id] || {}) }) as Project);
    const query = fold(q);
    const filtered = merged.filter((p) => {
      if (scope === "active" && p.completed) return false;
      if (scope === "completed" && !p.completed) return false;
      return !query || fold(`${p.name} ${p.projectCode} ${p.investor} ${p.manager} ${p.leader}`).includes(query);
    });
    const progress = (p: Project) => p.actualProgress ?? p.progress ?? 0;
    // Sức khỏe/tiến độ tải dần; nếu sắp xếp theo chúng ngay thì các thẻ đảo
    // chỗ liên tục và người dùng bấm nhầm dự án. Chỉ dùng khi đã tải đủ.
    const settled = pendingCount === 0;
    return filtered.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name, "vi");
      if (sort === "deadline" || !settled) return (daysUntil(a.endDate) ?? 9999) - (daysUntil(b.endDate) ?? 9999) || a.name.localeCompare(b.name, "vi");
      if (sort === "progress") return progress(a) - progress(b);
      return (
        HEALTH_RANK[a.healthLevel || ""] - HEALTH_RANK[b.healthLevel || ""] ||
        (b.todayActionCount || 0) - (a.todayActionCount || 0) ||
        (daysUntil(a.endDate) ?? 9999) - (daysUntil(b.endDate) ?? 9999)
      );
    });
  }, [projects, summaries, q, scope, sort, pendingCount]);

  const active = projects.filter((p) => !p.completed);
  const kpis = [
    { label: "Đang thực hiện", value: active.length, tone: "info" },
    { label: "Cần xử lý", value: active.filter((p) => summaries[p.id]?.healthLevel === "risk").length, tone: "danger" },
    { label: "Sắp kết thúc (≤ 14 ngày)", value: active.filter((p) => { const d = daysUntil(p.endDate); return d != null && d >= 0 && d <= 14; }).length, tone: "warn" },
    { label: "Trễ hạn kết thúc", value: active.filter((p) => (daysUntil(p.endDate) ?? 0) < 0).length, tone: "danger" },
  ];
  const canCreate = ["project-admin", "department-leadership", "project-manager"].includes(boot.actor.role);
  const [creating, setCreating] = useState(false);

  return (
    <div className="pj-page">
      <section className="pj-kpis">
        {kpis.map((k) => (
          <article key={k.label} className={`pj-kpi tone-${k.tone}`}>
            <b>{k.value}</b>
            <span>{k.label}</span>
          </article>
        ))}
      </section>
      {creating && (
        <ProjectForm
          role={boot.actor.role}
          onClose={() => setCreating(false)}
          onSaved={(p) => {
            setCreating(false);
            navigate("projects", { id: p.id, tab: "config" });
          }}
        />
      )}
      <section className="pj-list">
        <header className="pj-toolbar">
          <nav className="wk-tabs" role="tablist">
            {(
              [
                ["active", "Đang thực hiện"],
                ["completed", "Đã hoàn thành"],
                ["all", "Tất cả"],
              ] as [Scope, string][]
            ).map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={scope === key} className={scope === key ? "is-on" : ""} onClick={() => setScope(key)}>
                {label}
              </button>
            ))}
          </nav>
          <div className="pj-tools">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm tên, mã, chủ đầu tư, PM…" aria-label="Tìm dự án" />
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sắp xếp">
              <option value="attention">Cần xử lý trước</option>
              <option value="deadline">Sắp kết thúc trước</option>
              <option value="progress">Tiến độ thấp trước</option>
              <option value="name">Tên A–Z</option>
            </select>
            <div className="wk-layout" role="group" aria-label="Kiểu hiển thị">
              <button type="button" className={layout === "cards" ? "is-on" : ""} onClick={() => setLayout("cards")}>
                ▦ Thẻ
              </button>
              <button type="button" className={layout === "table" ? "is-on" : ""} onClick={() => setLayout("table")}>
                ☰ Bảng
              </button>
            </div>
            <button
              type="button"
              className="cr-btn ghost"
              disabled={!rows.length}
              onClick={() =>
                void exportWorkbook(null, `danh-sach-du-an-${new Date().toISOString().slice(0, 10)}`, [projectsExportSheet(rows)]).catch((e) =>
                  setError(e instanceof Error ? e.message : "Không xuất được Excel"),
                )
              }
            >
              ⤓ Excel
            </button>
            {canCreate && (
              <button type="button" className="wk-primary" onClick={() => setCreating(true)}>
                ＋ Dự án mới
              </button>
            )}
          </div>
        </header>
        {error && <output className="wc-error">{error}</output>}
        {loading ? (
          <p className="wc-muted">Đang tải dự án…</p>
        ) : !rows.length ? (
          <div className="wc-empty-room">
            <b>{projects.length ? "Không có dự án phù hợp" : "Chưa được phân công dự án nào"}</b>
            <span>{projects.length ? "Thử đổi bộ lọc." : "Liên hệ PM hoặc Admin để được thêm vào dự án."}</span>
          </div>
        ) : layout === "cards" ? (
          <div className="pj-cards">
            {rows.map((p) => {
              const health = HEALTH[p.completed ? "ok" : p.healthLevel || ""];
              const late = !p.completed && (daysUntil(p.endDate) ?? 0) < 0;
              return (
                <button key={p.id} type="button" className={`pj-card tone-${p.completed ? "muted" : health.tone}`} onClick={() => navigate("projects", { id: p.id })}>
                  <span className="pj-card-top">
                    <small>{p.projectCode || "—"}</small>
                    <span className={`pj-health tone-${p.completed ? "muted" : health.tone}`}>{p.completed ? "Đã hoàn thành" : health.label}</span>
                  </span>
                  <b className="pj-name">{p.name}</b>
                  {p.investor && <small className="pj-investor">{p.investor}</small>}
                  <span className="pj-progress">
                    <Progress value={p.actualProgress ?? p.progress} baseline={p.baselineProgress} />
                    <b>{num(p.actualProgress ?? p.progress, 1)}%</b>
                  </span>
                  {p.scheduleVariance != null && !p.completed && (
                    <small className={p.scheduleVariance < -5 ? "pj-variance is-behind" : "pj-variance"}>
                      {p.scheduleVariance >= 0 ? "Vượt" : "Chậm"} {num(Math.abs(p.scheduleVariance), 1)}% so với kế hoạch gốc
                    </small>
                  )}
                  <span className="pj-people">
                    <span>PM: {personName(p.manager) || "—"}</span>
                    <span>Leader: {personName(p.leader) || "—"}</span>
                  </span>
                  <span className="pj-card-bottom">
                    <small className={late ? "is-late" : ""}>
                      📅 {vnDate(p.endDate)} · {deadlineText(p.endDate, p.completed)}
                    </small>
                    {!p.completed && (p.todayActionCount || 0) > 0 && <small className="pj-todo">{p.todayActionCount} việc cần làm</small>}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="pj-table" role="table">
            <div className="pj-row pj-head" role="row">
              <span>Dự án</span>
              <span>Tình trạng</span>
              <span>Tiến độ</span>
              <span>PM / Leader</span>
              <span>Kết thúc</span>
            </div>
            {rows.map((p) => {
              const health = HEALTH[p.completed ? "ok" : p.healthLevel || ""];
              return (
                <button key={p.id} type="button" role="row" className="pj-row" onClick={() => navigate("projects", { id: p.id })}>
                  <span className="pj-cell-name">
                    <b>{p.name}</b>
                    <small>
                      {p.projectCode}
                      {p.investor && ` · ${p.investor}`}
                    </small>
                  </span>
                  <span>
                    <span className={`pj-health tone-${p.completed ? "muted" : health.tone}`}>{p.completed ? "Đã hoàn thành" : health.label}</span>
                  </span>
                  <span className="pj-progress">
                    <Progress value={p.actualProgress ?? p.progress} baseline={p.baselineProgress} />
                    <b>{num(p.actualProgress ?? p.progress, 1)}%</b>
                  </span>
                  <span className="pj-cell-people">
                    <small>{personName(p.manager) || "—"}</small>
                    <small>{personName(p.leader) || "—"}</small>
                  </span>
                  <span className={!p.completed && (daysUntil(p.endDate) ?? 0) < 0 ? "is-late" : ""}>
                    {vnDate(p.endDate)}
                    <small>{deadlineText(p.endDate, p.completed)}</small>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
