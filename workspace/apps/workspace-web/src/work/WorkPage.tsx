import { useEffect, useMemo, useRef, useState } from "react";
import { api, workspaceEventStream, type Bootstrap, type ProjectLite, type WorkItem, type WorkSummary } from "../api";
import { Avatar } from "../chat/MessageItem";
import { navigate, type Route } from "../route";
import { CreateWork } from "./CreateWork";
import { WorkDetail } from "./WorkDetail";
import { COLUMNS, dropAction, dueText, isOpen, PRIORITY, STATUS, WORK_TYPE } from "./shared";
import "../chat/chat.css";
import "../chat/live.css";
import "./work.css";

const CREATORS = ["project-admin", "department-leadership", "project-manager"];
type Tab = "mine" | "created" | "all";
type Quick = "" | "today" | "overdue" | "blocked";

function remember(key: string, value?: string) {
  try {
    if (value === undefined) return localStorage.getItem(key) || "";
    localStorage.setItem(key, value);
  } catch {
    /* tiện ích ghi nhớ, bỏ qua nếu bị chặn */
  }
  return "";
}

function Card({ item, onOpen, draggable }: { item: WorkItem; onOpen: () => void; draggable?: boolean }) {
  const status = STATUS[item.status];
  return (
    // div thay vì button: Firefox không cho kéo phần tử <button draggable>.
    <div
      role="button"
      tabIndex={0}
      className={`wk-card tone-${status.tone}${item.overdue ? " is-overdue" : ""}`}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/work-item", item.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <span className="wk-card-top">
        <small>{item.code}</small>
        {item.workType !== "standard" && <span className="wk-type">{WORK_TYPE[item.workType]}</span>}
        {item.priority !== "normal" && <span className={`wk-priority is-${item.priority}`}>{PRIORITY[item.priority]}</span>}
      </span>
      <b>{item.title}</b>
      {item.projectName && <small className="wk-project">▦ {item.projectName}</small>}
      <span className="wk-card-bottom">
        <span className="wk-people">
          {item.assignees.slice(0, 3).map((a) => (
            <Avatar key={a.id} id={a.id} name={a.name} size="xs" />
          ))}
          <small>{item.assignees.map((a) => a.name.split(" ").at(-1)).join(", ")}</small>
        </span>
        <small className={`wk-due${item.overdue ? " is-overdue" : ""}`}>{dueText(item)}</small>
      </span>
    </div>
  );
}

export function WorkPage({ boot, route }: { boot: Bootstrap; route: Route }) {
  const me = boot.actor;
  const canCreate = CREATORS.includes(me.role);
  const [tab, setTab] = useState<Tab>(() => (remember("wk.tab") as Tab) || "mine");
  const [layout, setLayout] = useState<"board" | "list">(() => (remember("wk.layout") as "board" | "list") || "board");
  const [rows, setRows] = useState<WorkItem[]>([]);
  const [summary, setSummary] = useState<WorkSummary>();
  const [projects, setProjects] = useState<ProjectLite[]>([]);
  const [projectId, setProjectId] = useState("");
  const [priority, setPriority] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [quick, setQuick] = useState<Quick>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [dropTarget, setDropTarget] = useState("");
  const [panel, setPanel] = useState<"" | "block" | "submit">("");
  const seq = useRef(0);
  const selected = route.params.get("item") || "";

  const load = async () => {
    const id = ++seq.current;
    try {
      const result = await api.workItems({ view: tab, projectId, priority, status, q: search.trim() });
      if (id !== seq.current) return;
      setRows(result.rows);
      setSummary(result.summary);
      // Không xóa lỗi ở đây: lần làm mới nền (SSE) sẽ làm thông báo biến mất
      // trước khi người dùng kịp đọc. Lỗi chỉ đóng khi bấm ×.
    } catch (reason) {
      if (id === seq.current) setError(reason instanceof Error ? reason.message : "Không tải được Hộp việc");
    } finally {
      if (id === seq.current) setLoading(false);
    }
  };
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    api.projects().then(setProjects).catch(() => setProjects([]));
  }, []);
  useEffect(() => {
    remember("wk.tab", tab);
    remember("wk.layout", layout);
  }, [tab, layout]);
  useEffect(() => {
    setLoading(true);
    const timer = setTimeout(() => void load(), search ? 250 : 0);
    return () => clearTimeout(timer);
  }, [tab, projectId, priority, status, search]);
  // Làm mới khi có thay đổi (SSE "change") và mỗi phút.
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    (async () => {
      while (!controller.signal.aborted) {
        await workspaceEventStream(
          {
            change: () => {
              window.clearTimeout(timer);
              timer = window.setTimeout(() => void loadRef.current(), 400);
            },
          },
          controller.signal,
        ).catch(() => undefined);
        if (controller.signal.aborted) break;
        await new Promise((r) => setTimeout(r, 5000));
      }
    })();
    const poll = window.setInterval(() => void loadRef.current(), 60000);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearInterval(poll);
    };
  }, []);

  const today = new Date().toDateString();
  // Việc đã hủy chỉ hiện khi lọc đúng trạng thái "Đã hủy".
  const active = useMemo(() => rows.filter((item) => status === "cancelled" || item.status !== "cancelled"), [rows, status]);
  const shown = useMemo(
    () =>
      active.filter((item) => {
        if (quick === "today") return isOpen(item) && new Date(item.effectiveDueAt).toDateString() === today;
        if (quick === "overdue") return item.overdue;
        if (quick === "blocked") return item.status === "blocked";
        return true;
      }),
    [active, quick],
  );

  function open(id: string, nextPanel: "" | "block" | "submit" = "") {
    setPanel(nextPanel);
    navigate("work", { item: id });
  }

  async function drop(columnKey: string, id: string) {
    setDropTarget("");
    const item = rows.find((r) => r.id === id);
    if (!item) return;
    const action = dropAction(item, columnKey);
    if (action === null) return;
    if (!action) {
      setError(`Không chuyển ${item.code} sang “${COLUMNS.find((c) => c.key === columnKey)?.label}” được: bạn không có quyền hoặc trạng thái hiện tại không cho phép.`);
      return;
    }
    // Báo vướng / nộp kết quả cần nhập thông tin → mở chi tiết với form tương ứng.
    if (action === "block" || action === "submit") return open(item.id, action);
    try {
      await api.workAction(item.id, action as never);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không chuyển được trạng thái");
    }
  }

  const tabs: [Tab, string][] = [
    ["mine", "Được giao cho tôi"],
    ...(canCreate ? ([["created", "Tôi đã giao"]] as [Tab, string][]) : []),
    ["all", "Tất cả trong phạm vi"],
  ];
  const chips: [Quick, string, number][] = [
    ["", "Tất cả", active.length],
    ["today", "Đến hạn hôm nay", summary?.dueToday || 0],
    ["overdue", "Quá hạn", summary?.overdue || 0],
    ["blocked", "Đang vướng", summary?.blocked || 0],
  ];

  return (
    <div className={`wk-page${selected ? " has-detail" : ""}`}>
      <section className="wk-main">
        <header className="wk-toolbar">
          <nav className="wk-tabs" role="tablist">
            {tabs.map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "is-on" : ""} onClick={() => setTab(key)}>
                {label}
              </button>
            ))}
          </nav>
          <div className="wk-tools">
            <div className="wk-layout" role="group" aria-label="Kiểu hiển thị">
              <button type="button" className={layout === "board" ? "is-on" : ""} onClick={() => setLayout("board")}>
                ▥ Kanban
              </button>
              <button type="button" className={layout === "list" ? "is-on" : ""} onClick={() => setLayout("list")}>
                ☰ Danh sách
              </button>
            </div>
            {canCreate && (
              <button type="button" className="wk-primary" onClick={() => setCreating(true)}>
                ＋ Giao việc
              </button>
            )}
          </div>
        </header>
        <div className="wk-filters">
          <div className="wk-chips">
            {chips.map(([key, label, count]) => (
              <button key={key || "all"} type="button" className={`wc-chip${quick === key ? " is-on" : ""}${key === "overdue" && count ? " is-alert" : ""}`} onClick={() => setQuick(key)}>
                {label} <small>{count}</small>
              </button>
            ))}
          </div>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm mã, tiêu đề, nội dung…" aria-label="Tìm đầu việc" />
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Lọc dự án">
            <option value="">Mọi dự án</option>
            <option value="internal">Việc chung của phòng</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Lọc ưu tiên">
            <option value="">Mọi mức ưu tiên</option>
            {Object.entries(PRIORITY).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          {layout === "list" && (
            <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Lọc trạng thái">
              <option value="">Mọi trạng thái</option>
              {Object.entries(STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          )}
        </div>
        {error && (
          <output className="wc-error">
            {error}
            <button type="button" aria-label="Đóng" onClick={() => setError("")}>
              ×
            </button>
          </output>
        )}
        {loading && !rows.length ? (
          <p className="wc-muted">Đang tải Hộp việc…</p>
        ) : !shown.length ? (
          <div className="wc-empty-room">
            <b>{rows.length ? "Không có đầu việc phù hợp bộ lọc" : tab === "mine" ? "Bạn chưa có đầu việc nào" : "Chưa có đầu việc"}</b>
            <span>{tab === "mine" ? "Đầu việc được giao cho bạn sẽ hiện ở đây." : "Thử đổi bộ lọc hoặc tab."}</span>
          </div>
        ) : layout === "board" ? (
          <div className="wk-board">
            {COLUMNS.map((column) => {
              const items = shown.filter((i) => column.statuses.includes(i.status));
              return (
                <section
                  key={column.key}
                  className={`wk-column${dropTarget === column.key ? " is-drop" : ""}`}
                  onDragOver={(e) => {
                    if (!e.dataTransfer.types.includes("text/work-item")) return;
                    e.preventDefault();
                    setDropTarget(column.key);
                  }}
                  onDragLeave={() => setDropTarget((t) => (t === column.key ? "" : t))}
                  onDrop={(e) => {
                    e.preventDefault();
                    void drop(column.key, e.dataTransfer.getData("text/work-item"));
                  }}
                >
                  <h4>
                    {column.label} <small>{items.length}</small>
                  </h4>
                  <div className="wk-column-body">
                    {items.map((item) => (
                      <Card key={item.id} item={item} draggable={isOpen(item)} onOpen={() => open(item.id)} />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="wk-list" role="table">
            <div className="wk-list-head" role="row">
              <span>Đầu việc</span>
              <span>Trạng thái</span>
              <span>Người nhận</span>
              <span>Hạn</span>
            </div>
            {shown.map((item) => {
              const s = STATUS[item.status];
              return (
                <button key={item.id} type="button" role="row" className={`wk-list-row${selected === item.id ? " is-on" : ""}`} onClick={() => open(item.id)}>
                  <span className="wk-list-title">
                    <small>
                      {item.code}
                      {item.projectName && ` · ${item.projectName}`}
                    </small>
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
        )}
      </section>
      {selected && (
        <WorkDetail
          id={selected}
          initialPanel={panel}
          onClose={() => {
            setPanel("");
            navigate("work");
          }}
          onChanged={() => void load()}
        />
      )}
      {creating && (
        <CreateWork
          projects={projects}
          onClose={() => setCreating(false)}
          onCreated={(ids) => {
            setCreating(false);
            setTab("created");
            void load();
            if (ids[0]) open(ids[0]);
          }}
        />
      )}
    </div>
  );
}
