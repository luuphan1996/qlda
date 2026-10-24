import { useEffect, useMemo, useState } from "react";
import { api, type Project } from "../api";
import { navigate } from "../route";
import { deadlineBuckets, niceMax, pmWorkload, portfolioStats, priorityProjects, progressOf, recommendations, signalOf, statusBreakdown, byPriority } from "./portfolio";
import "./portfolio.css";

const dmy = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split("-").reverse().join("/") : "—");
const openProject = (id: string) => navigate("projects", { id });

// Tổng quan danh mục — thay trang tổng hợp (#/summary) của QLDA: thẻ thống kê, phân bổ trạng thái,
// dự án đến hạn theo tháng, khối lượng theo PM, dự án ưu tiên, khuyến nghị và toàn bộ dự án.
// Số liệu theo danh sách dự án người dùng được xem (server lọc như QLDA).
export function Portfolio() {
  const [projects, setProjects] = useState<Project[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    api
      .projectList()
      .then(setProjects)
      .catch((e) => setError(e instanceof Error ? e.message : "Không tải được danh sách dự án"));
  }, []);
  const now = useMemo(() => new Date(), [projects]);
  if (error) return <div className="td-empty is-error">{error}</div>;
  if (!projects) return <div className="td-empty">Đang tổng hợp danh mục…</div>;
  const stats = portfolioStats(projects, now);
  const { attention, items } = priorityProjects(projects, now);
  return (
    <div className="pf">
      <div className="pf-stats" role="list">
        {(
          [
            ["Tổng dự án", stats.total, ""],
            ["Đang thực hiện", stats.active, ""],
            ["Sắp đến hạn", stats.dueSoon, stats.dueSoon ? "is-warn" : ""],
            ["Quá hạn", stats.overdue, stats.overdue ? "is-danger" : ""],
            ["Hoàn thành", stats.completed, ""],
            ["Tiến độ trung bình", `${stats.avgProgress}%`, ""],
          ] as [string, number | string, string][]
        ).map(([label, value, tone]) => (
          <div key={label} role="listitem" className={`pf-stat ${tone}`}>
            <b>{value}</b>
            <span>{label}</span>
          </div>
        ))}
      </div>

      <div className="pf-charts">
        <StatusCard projects={projects} now={now} />
        <DeadlineCard projects={projects} now={now} />
        <PmCard projects={projects} now={now} />
      </div>

      <div className="pf-two">
        <section className="td-card">
          <header>
            <h3>Dự án ưu tiên xử lý</h3>
            <span className="td-count">{attention.length} việc</span>
          </header>
          {items.length ? (
            <ul className="pf-priority">
              {items.map((p) => {
                const s = signalOf(p, now);
                const pct = progressOf(p);
                return (
                  <li key={p.id}>
                    <button type="button" onClick={() => openProject(p.id)}>
                      <span className="pf-pri-main">
                        <i className={`pf-sig sig-${s.key}`}>{s.label}</i>
                        <b>{p.name}</b>
                        <small>
                          {p.manager || "Chưa gán PM"}
                          {p.investor ? ` · ${p.investor}` : ""}
                        </small>
                      </span>
                      <span className="pf-progress" aria-label={`Tiến độ ${pct}%`}>
                        <small>{pct}%</small>
                        <span className="pf-track">
                          <span className={`sig-fill-${s.key}`} style={{ width: `${pct}%` }} />
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="td-muted">Chưa có dữ liệu. Tạo dự án để dashboard bắt đầu phân tích.</p>
          )}
        </section>
        <section className="td-card">
          <header>
            <h3>Hành động tiếp theo</h3>
          </header>
          <ol className="pf-reco">
            {recommendations(projects, now).map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ol>
        </section>
      </div>

      <section className="td-card">
        <header>
          <h3>Toàn bộ dự án</h3>
          <span className="td-count">{projects.length} dự án</span>
        </header>
        {projects.length ? (
          <ul className="pf-all">
            {byPriority(projects, now).map((p) => {
              const s = signalOf(p, now);
              const pct = progressOf(p);
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => openProject(p.id)}>
                    <span className={`pf-dot sig-dot-${s.key}`} aria-hidden />
                    <span className="pf-all-name">
                      <b>{p.name}</b>
                      <small>{p.investor || "—"}</small>
                    </span>
                    <span className="pf-all-pm">
                      <b>{p.manager || "Chưa gán"}</b>
                      <small>{p.projectCode ? `Mã: ${p.projectCode}` : ""}</small>
                    </span>
                    <span className="pf-all-dates">
                      {dmy(p.startDate)} → {dmy(p.endDate)}
                    </span>
                    <span className="pf-progress" aria-label={`Tiến độ ${pct}%`}>
                      <small>{pct}%</small>
                      <span className="pf-track">
                        <span className={`sig-fill-${s.key}`} style={{ width: `${pct}%` }} />
                      </span>
                    </span>
                    <i className={`pf-sig sig-${s.key}`}>{s.label}</i>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="td-muted">Chưa có dự án. Tạo dự án để theo dõi tại đây.</p>
        )}
      </section>
    </div>
  );
}

function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="pf-table">
      <summary>Bảng số liệu</summary>
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={String(r[0])}>
              {r.map((c, i) => (
                <td key={i}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function StatusCard({ projects, now }: { projects: Project[]; now: Date }) {
  const rows = statusBreakdown(projects, now);
  return (
    <section className="td-card pf-chart">
      <header>
        <h3>Phân bổ danh mục</h3>
        <span className="td-count">{projects.length} dự án</span>
      </header>
      <ul className="pf-breakdown">
        {rows.map((r) => (
          <li key={r.key} title={`${r.label}: ${r.count} dự án (${r.percent}%)`}>
            <span className="pf-bd-label">
              <span className={`pf-dot sig-dot-${r.key}`} aria-hidden />
              {r.label}
            </span>
            <b>{r.count}</b>
            <span className="pf-track">
              <span className={`sig-fill-${r.key}`} style={{ width: `${r.percent}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function DeadlineCard({ projects, now }: { projects: Project[]; now: Date }) {
  const buckets = deadlineBuckets(projects, now);
  const max = niceMax(Math.max(...buckets.map((b) => b.total), 0));
  const [hover, setHover] = useState<number | null>(null);
  const ticks = [max, max / 2, 0];
  const h = hover !== null ? buckets[hover] : null;
  return (
    <section className="td-card pf-chart">
      <header>
        <h3>Dự án đến hạn theo tháng</h3>
        <span className="td-count">6 tháng tới</span>
      </header>
      <div className="pf-legend">
        <span>
          <i className="pf-key k-risk" /> Cần chú ý
        </span>
        <span>
          <i className="pf-key k-safe" /> Còn thời gian
        </span>
      </div>
      <div className="pf-readout" aria-live="polite">
        {h ? (
          <>
            <b>{h.label}</b> · {h.total} dự án ({h.risk} cần chú ý, {h.safe} còn thời gian)
          </>
        ) : (
          "Rê chuột hoặc chọn một cột để xem số liệu."
        )}
      </div>
      <div className="pf-cols" onMouseLeave={() => setHover(null)}>
        <div className="pf-yaxis" aria-hidden>
          {ticks.map((t) => (
            <span key={t}>{Number.isInteger(t) ? t : ""}</span>
          ))}
        </div>
        <div className="pf-plot">
          <div className="pf-grid" aria-hidden>
            <span />
            <span />
            <span />
          </div>
          {buckets.map((b, i) => (
            <button
              key={b.label}
              type="button"
              className={`pf-col${hover === i ? " is-on" : ""}`}
              aria-label={`${b.label}: ${b.total} dự án, ${b.risk} cần chú ý`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
            >
              <span className="pf-col-stack">
                {b.safe > 0 && <span className="k-safe" style={{ height: `${(b.safe / max) * 100}%` }} />}
                {b.risk > 0 && <span className="k-risk" style={{ height: `${(b.risk / max) * 100}%` }} />}
              </span>
              <small>{b.label}</small>
            </button>
          ))}
        </div>
      </div>
      <DataTable head={["Tháng", "Cần chú ý", "Còn thời gian", "Tổng"]} rows={buckets.map((b) => [b.label, b.risk, b.safe, b.total])} />
    </section>
  );
}

function PmCard({ projects, now }: { projects: Project[]; now: Date }) {
  const rows = pmWorkload(projects, now);
  const max = Math.max(...rows.map((r) => r.total), 1);
  return (
    <section className="td-card pf-chart">
      <header>
        <h3>Khối lượng theo PM</h3>
        <span className="td-count">Top {rows.length}</span>
      </header>
      <div className="pf-legend">
        <span>
          <i className="pf-key k-pmrisk" /> Quá hạn / sắp hạn / tạm dừng
        </span>
        <span>
          <i className="pf-key k-safe" /> Còn lại
        </span>
      </div>
      {rows.length ? (
        <ul className="pf-hbars">
          {rows.map((r) => (
            <li key={r.pm} title={`${r.pm}: ${r.total} dự án chưa xong, ${r.risk} cần chú ý`}>
              <span className="pf-hb-name">{r.pm}</span>
              <span className="pf-hb-bar" style={{ width: `${(r.total / max) * 100}%` }}>
                {r.risk > 0 && <span className="k-pmrisk" style={{ flexGrow: r.risk }} />}
                {r.total - r.risk > 0 && <span className="k-safe" style={{ flexGrow: r.total - r.risk }} />}
              </span>
              <b>
                {r.total}
                {r.risk ? <small> · {r.risk} cần chú ý</small> : null}
              </b>
            </li>
          ))}
        </ul>
      ) : (
        <p className="td-muted">Chưa có dự án đang chạy.</p>
      )}
      <DataTable head={["PM", "Dự án chưa xong", "Cần chú ý"]} rows={rows.map((r) => [r.pm, r.total, r.risk])} />
    </section>
  );
}
