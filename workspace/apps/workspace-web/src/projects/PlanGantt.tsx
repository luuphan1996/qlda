import { useEffect, useMemo, useRef } from "react";
import {
  addDays,
  Cpm,
  DEPENDENCY,
  dependencyOf,
  durationDays,
  ganttColumns,
  groupColumns,
  itemKey,
  offsetFor,
  parseDay,
  predecessorOf,
  rowKind,
  stageOf,
  STAGES,
  UNIT_WIDTH,
  type GanttScale,
  type PlanItem,
} from "./plan";

const LABEL = 300;
const ROW = 34;
const HEAD = 46;
const vn = (v: string) => v.slice(0, 10).split("-").reverse().join("/");

// Gantt kế hoạch thi công (như renderConstructionGanttRows của QLDA): đường găng tính trên
// chính các dòng đang hiển thị nên bản nháp chưa lưu cũng thấy ngay chuỗi không còn dư địa.
export function PlanGantt({ items, scale, todayText }: { items: PlanItem[]; scale: GanttScale; todayText: string }) {
  const host = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => items.filter((i) => i.startDate && i.endDate), [items]);
  const model = useMemo(() => {
    if (!rows.length) return null;
    const start = parseDay([...rows.map((r) => r.startDate)].sort()[0]);
    const end = parseDay([...rows.map((r) => r.endDate)].sort().at(-1)!);
    const cols = ganttColumns(start, end, scale);
    const unit = UNIT_WIDTH[scale];
    const cpm = Cpm.computeCriticalPath(rows);
    const meta = rows.map((item, index) => {
      const from = offsetFor(cols, unit, parseDay(item.startDate));
      const to = offsetFor(cols, unit, addDays(parseDay(item.endDate), 1));
      return { item, index, key: itemKey(item, index), from, to, y: HEAD + index * ROW + ROW / 2, critical: cpm.criticalKeys.has(itemKey(item, index)) };
    });
    return { cols, unit, cpm, meta, width: LABEL + cols.length * unit };
  }, [rows, scale]);

  // Mở biểu đồ ở vị trí hôm nay.
  useEffect(() => {
    const line = host.current?.querySelector<HTMLElement>(".pg-today");
    if (line && host.current) host.current.scrollLeft = Math.max(0, line.offsetLeft - host.current.clientWidth / 2);
  }, [model]);

  if (!model) return <p className="cr-empty">Chưa có dữ liệu Gantt — nhập đủ ngày bắt đầu và kết thúc.</p>;
  const { cols, unit, cpm, meta, width } = model;
  const byKey = new Map(meta.map((m) => [m.key, m]));
  const today = parseDay(todayText);
  const todayLeft = today >= cols[0].start && today <= cols[cols.length - 1].end ? LABEL + offsetFor(cols, unit, today) : null;
  const arrows = meta
    .map((target) => {
      const source = byKey.get(predecessorOf(target.item));
      if (!source) return null;
      const type = dependencyOf(target.item);
      const sx = LABEL + (["FS", "FF"].includes(type) ? source.to : source.from);
      const tx = LABEL + (["FS", "SS"].includes(type) ? target.from : target.to);
      const mid = Math.max(sx, tx) + 14;
      return { critical: source.critical && target.critical, d: `M ${sx} ${source.y} L ${mid} ${source.y} L ${mid} ${target.y} L ${tx} ${target.y}`, title: `${source.item.itemNo} → ${target.item.itemNo} · ${DEPENDENCY[type]}` };
    })
    .filter((a): a is NonNullable<typeof a> => Boolean(a))
    .sort((a, b) => Number(a.critical) - Number(b.critical));
  const height = HEAD + rows.length * ROW + 24;
  const used = STAGES.filter((s) => rows.some((r) => stageOf(items, r) === s.code));
  let cursor = 0;

  return (
    <>
      <div className="pg-wrap" ref={host}>
        <div className="pg-canvas" style={{ width, height }}>
          <div className="pg-axis">
            <strong style={{ width: LABEL }}>Tên công việc</strong>
            {groupColumns(cols).map((g, i) => {
              const left = LABEL + cursor * unit;
              cursor += g.span;
              return (
                <b key={i} className="pg-group" style={{ left, width: g.span * unit }}>
                  {g.label}
                </b>
              );
            })}
            {cols.map((c, i) => (
              <u key={i} className={`pg-unit${c.weekend ? " is-weekend" : ""}`} style={{ left: LABEL + i * unit, width: unit }}>
                {c.label}
                {c.sub && <em>{c.sub}</em>}
              </u>
            ))}
          </div>
          {cols.map((c, i) => (
            <i key={i} className={`pg-line${c.weekend ? " is-weekend" : ""}${i === 0 || cols[i - 1].group !== c.group ? " is-group" : ""}`} style={{ left: LABEL + i * unit, width: c.weekend ? unit : undefined, top: HEAD }} />
          ))}
          {arrows.length > 0 && (
            <svg className="pg-deps" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-label="Quan hệ phụ thuộc công việc">
              <defs>
                <marker id="pgArrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M0,0 L8,4 L0,8 Z" />
                </marker>
                <marker id="pgArrowCritical" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto">
                  <path d="M0,0 L9,4.5 L0,9 Z" />
                </marker>
              </defs>
              {arrows.map((a, i) => (
                <path key={i} className={a.critical ? "is-critical" : ""} d={a.d} markerEnd={`url(#${a.critical ? "pgArrowCritical" : "pgArrow"})`}>
                  <title>{a.title}</title>
                </path>
              ))}
            </svg>
          )}
          {todayLeft != null && (
            <div className="pg-today" style={{ left: todayLeft, top: HEAD - 6, height: height - HEAD }}>
              <b>Hôm nay {vn(todayText)}</b>
            </div>
          )}
          {meta.map(({ item, key, from, to, critical, index }) => {
            const level = rowKind(item.itemNo).level;
            const stage = stageOf(items, item);
            const duration = durationDays(item.startDate, item.endDate);
            const analysis = cpm.byKey.get(key);
            const w = Math.max(3, to - from);
            const milestone = stage === "MILESTONE" && duration <= 1;
            const floatText = analysis ? (analysis.totalFloat <= 0 ? "Găng · dư địa 0 ngày" : `Dư địa ${analysis.totalFloat} ngày`) : "";
            return (
              <div key={key} className={`pg-row level-${level}${critical ? " is-critical" : ""}`} style={{ top: HEAD + index * ROW, height: ROW }}>
                <span className="pg-label" style={{ width: LABEL }} title={item.content}>
                  <span className="pg-name">
                    <b>{item.itemNo}</b> {item.content}
                  </span>
                  <small>
                    {duration} ngày{floatText ? ` · ${floatText}` : ""}
                  </small>
                </span>
                <i
                  className={`pg-bar level-${level}${critical ? " is-critical" : ""}${milestone ? " is-milestone" : ""}${stage ? ` stage-${stage}` : ""}`}
                  style={{ left: LABEL + from, width: w }}
                  title={`${vn(item.startDate)} → ${vn(item.endDate)} · ${duration} ngày${floatText ? ` · ${floatText}` : ""}`}
                >
                  {analysis && analysis.totalFloat > 0 && w >= 56 && <u>+{analysis.totalFloat}n</u>}
                </i>
              </div>
            );
          })}
        </div>
      </div>
      <div className="pg-legend">
        {used.map((s) => (
          <span key={s.code} className={`stage-${s.code}`}>
            {s.label}
          </span>
        ))}
        <span className="is-critical">Đường găng (dư địa 0 ngày)</span>
        <span>+Nn = số ngày còn dư địa trượt</span>
        {cpm.hasCycle && <span className="is-warn">Quan hệ công việc có vòng lặp — chưa tính được đường găng.</span>}
      </div>
    </>
  );
}
