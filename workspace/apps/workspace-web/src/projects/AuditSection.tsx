import { useEffect, useMemo, useState } from "react";
import { api, type Project } from "../api";
import { roleLabel } from "../roles";
import { actionLabel, changeEntries, entityLabel, fieldLabel, filterLogs, objectName, snapshotEntries, uniqueSorted, valueText, ACTION, ENTITY, type AuditFilter, type AuditLog } from "./audit";

const time = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString("vi-VN")} ${d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`;
};

// Nhật ký thao tác của dự án (200 dòng gần nhất), cùng nguồn và cách đọc với QLDA.
export function AuditSection({ project }: { project: Project }) {
  const [logs, setLogs] = useState<AuditLog[]>();
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<AuditFilter>({ actor: "", action: "", entityType: "", keyword: "" });
  const load = () => {
    setError("");
    api.auditLogs(project.id).then(setLogs).catch((e) => setError(e instanceof Error ? e.message : "Không tải được nhật ký"));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [project.id]);
  const shown = useMemo(() => filterLogs(logs || [], filter), [logs, filter]);
  const set = (key: keyof AuditFilter) => (e: { target: { value: string } }) => setFilter({ ...filter, [key]: e.target.value });
  if (!logs && !error) return <p className="wc-muted">Đang tải…</p>;

  return (
    <section className="au-page">
      <div className="au-filters">
        <label>
          <span>Người thực hiện</span>
          <select value={filter.actor} onChange={set("actor")}>
            <option value="">Tất cả</option>
            {uniqueSorted((logs || []).map((l) => l.actorName || l.actorId)).map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Thao tác</span>
          <select value={filter.action} onChange={set("action")}>
            <option value="">Tất cả</option>
            {uniqueSorted((logs || []).map((l) => l.action)).map((v) => (
              <option key={v} value={v}>
                {ACTION[v] || v}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Đối tượng</span>
          <select value={filter.entityType} onChange={set("entityType")}>
            <option value="">Tất cả</option>
            {uniqueSorted((logs || []).map((l) => l.entityType)).map((v) => (
              <option key={v} value={v}>
                {ENTITY[v] || v}
              </option>
            ))}
          </select>
        </label>
        <label className="au-search">
          <span>Tìm nhanh</span>
          <input type="search" value={filter.keyword} onChange={set("keyword")} placeholder="Tên đầu việc, mã thiết bị…" />
        </label>
        <button type="button" className="cr-btn ghost" onClick={load}>
          ↻
        </button>
      </div>
      {error && <output className="cr-error">{error}</output>}
      <p className="cr-muted">
        {shown.length}/{logs?.length || 0} dòng nhật ký gần nhất
      </p>
      {logs && !shown.length && <p className="cr-empty">{logs.length ? "Không có nhật ký khớp bộ lọc." : "Dự án chưa có nhật ký."}</p>}
      <ul className="au-list">
        {shown.map((log) => {
          const d = log.details || {};
          const name = objectName(d);
          const changes = changeEntries(d);
          const snapshot = changes.length ? [] : snapshotEntries(d);
          return (
            <li key={log.id} className={`au-action-${log.action}`}>
              <header>
                <span className="au-chip">{actionLabel(log)}</span>
                <b>
                  {entityLabel(log)}
                  {name && ` · ${name}`}
                </b>
                <time>{time(log.createdAt)}</time>
              </header>
              <small className="au-actor">
                <strong>{log.actorName || log.actorId || "Hệ thống"}</strong>
                {log.actorRole && ` · ${roleLabel(log.actorRole)}`}
                {d.client === "workspace" && " · từ Workspace"}
              </small>
              {d.reason && <p className="au-note">Lý do: {String(d.reason)}</p>}
              {d.impact && <p className="au-note">{String(d.impact)}</p>}
              {(d.progressBefore !== undefined || d.progressAfter !== undefined) && (
                <p className="au-progress">
                  Tiến độ {valueText(d.progressBefore ?? "")}% → <b>{valueText(d.progressAfter ?? "")}%</b>
                </p>
              )}
              {(changes.length > 0 || snapshot.length > 0) && (
                <dl className="au-grid">
                  {changes.slice(0, 20).map((c) => (
                    <div key={c.field}>
                      <dt>{fieldLabel(c.field)}</dt>
                      <dd>
                        {valueText(c.before)} → <b>{valueText(c.after)}</b>
                      </dd>
                    </div>
                  ))}
                  {snapshot.map((c) => (
                    <div key={c.field}>
                      <dt>{fieldLabel(c.field)}</dt>
                      <dd>{valueText(c.value)}</dd>
                    </div>
                  ))}
                  {changes.length > 20 && <em>Còn {changes.length - 20} trường khác</em>}
                </dl>
              )}
              {Array.isArray(d.tasks) && d.tasks.length > 0 && (
                <p className="au-items">
                  {d.tasks
                    .slice(0, 12)
                    .map((t: Record<string, unknown>) => `${t.workContent || t.workType || "Công việc"} (${valueText(t.status)} · ${valueText(t.weight)}%)`)
                    .join("; ")}
                  {d.tasks.length > 12 && ` · còn ${d.tasks.length - 12} dòng`}
                </p>
              )}
              {Array.isArray(d.items) && d.items.length > 0 && (
                <p className="au-items">
                  {d.items
                    .slice(0, 10)
                    .map((i: Record<string, unknown>) => `${i.name || i.workContent || "Dòng"} ${valueText(i.quantity ?? "")}`)
                    .join("; ")}
                  {d.items.length > 10 && ` · còn ${d.items.length - 10} dòng`}
                </p>
              )}
              {Array.isArray(d.staff) && d.staff.length > 0 && (
                <p className="au-items">
                  {d.staff.length} nhân sự: {d.staff.slice(0, 5).map((r: Record<string, string>) => r.fullName || r.employeeCode).join(", ")}
                  {d.staff.length > 5 ? "…" : ""}
                </p>
              )}
              {d.imported !== undefined && Number.isFinite(Number(d.imported)) && <p className="au-items">Đã nhập {valueText(Number(d.imported))} dòng</p>}
              {(d.sourceFile || d.sourceBackup) && <p className="au-items">Nguồn: {String(d.sourceFile || d.sourceBackup).split(/[\\/]/).pop()}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
