import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Bootstrap, type Operation, type OperationQueue, type TodayData } from "../api";
import { openLink } from "../links";
import { canOpen } from "../nav-catalog";
import { navigate, type Route } from "../route";
import { championCode, levelOf, monthLabel, monthRoute, type SurveyBoard } from "../handbook/model";
import { Portfolio } from "./Portfolio";
import type { Capabilities } from "../api";
import { QUEUES, SEVERITY, relativeTime, vnLongDate } from "./shared";
import { meetingHost, meetingWhen } from "../meetings/format";
import "./today.css";

// Vai trò nộp báo cáo nhanh hằng ngày (được nhắc khi chưa nộp).
const REPORTERS = new Set(["project-leader", "project-support"]);

export function TodayPage({ boot, caps, route }: { boot: Bootstrap; caps: Capabilities | null; route?: Route }) {
  const tab = route?.params.get("tab") === "portfolio" ? "portfolio" : "today";
  const [data, setData] = useState<TodayData>();
  const [board, setBoard] = useState<SurveyBoard | null>(null);
  const [error, setError] = useState("");
  const [queue, setQueue] = useState<OperationQueue | "all">("all");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.today());
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được dữ liệu hôm nay");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Bảng xếp hạng khảo sát (trang chủ QLDA): lỗi không chặn màn Hôm nay.
    api
      .surveyChampion()
      .then(setBoard)
      .catch(() => setBoard(null));
  }, []);

  useEffect(() => {
    void load();
    // Phòng điều hành tính lại sức khỏe dự án theo dữ liệu mới; 2 phút là đủ tươi.
    const timer = window.setInterval(() => void load(), 120_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const items = data?.operations.items || [];
  // Bộ đếm lấy từ tổng của Phòng điều hành (trước khi cắt 40 mục), danh sách thì đã cắt.
  const counts = useMemo(() => {
    const out: Record<string, number> = { ...(data?.operations.totals?.queues || {}) };
    if (!data?.operations.totals) for (const item of items) out[item.queue] = (out[item.queue] || 0) + 1;
    return out;
  }, [data, items]);
  const shown = queue === "all" ? items : items.filter((item) => item.queue === queue);

  const tabs = (
    <div className="td-tabs" role="tablist" aria-label="Hôm nay">
      {(
        [
          ["today", "Việc hôm nay"],
          ["portfolio", "Danh mục dự án"],
        ] as const
      ).map(([key, label]) => (
        <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "is-on" : ""} onClick={() => navigate("today", { tab: key === "today" ? undefined : key })}>
          {label}
        </button>
      ))}
    </div>
  );
  if (tab === "portfolio")
    return (
      <section className="td-page">
        <header className="td-head">
          <div>
            <span className="eyebrow">{data ? vnLongDate(data.date) : "Tổng quan"}</span>
            <h2>Danh mục dự án</h2>
            {data && <p>{data.scopeMode === "all" ? "Toàn phòng TKDA" : "Các dự án bạn được phân công"}</p>}
          </div>
        </header>
        {tabs}
        <Portfolio />
      </section>
    );

  if (!data && error)
    return (
      <section className="td-page">
        <div className="td-empty is-error">
          <p>{error}</p>
          <button type="button" className="td-btn" onClick={() => void load()}>Thử lại</button>
        </div>
      </section>
    );
  if (!data) return <section className="td-page"><div className="td-empty">Đang tổng hợp việc hôm nay…</div></section>;

  const canReview = canOpen("approvals", caps, boot.actor.role);
  const needReport = REPORTERS.has(boot.actor.role) && !data.progressReport?.reportedToday;
  const approvalCount = (data.operations.totals?.queues?.awaitingApproval || 0) + (data.costApprovals || 0);


  return (
    <section className="td-page">
      <header className="td-head">
        <div>
          <span className="eyebrow">{vnLongDate(data.date)}</span>
          <h2>Chào {boot.actor.name}, đây là việc cần chú ý hôm nay</h2>
          <p>{data.scopeMode === "all" ? "Toàn phòng TKDA" : "Các dự án và đầu việc bạn được phân công"}</p>
        </div>
        <button type="button" className="td-btn ghost" disabled={loading} onClick={() => void load()}>
          {loading ? "Đang làm mới…" : "↻ Làm mới"}
        </button>
      </header>

      {tabs}

      {needReport && (
        <div className="td-banner">
          <span>Hôm nay chưa có báo cáo tiến độ nào của bạn được nhập. Gửi báo cáo dạng text trong phòng dự án, ví dụ: “Báo cáo: scan A4 1.200 trang, check scan 800 trang”.</span>
          <button type="button" className="td-btn" onClick={() => navigate("chat")}>Mở Trao đổi</button>
        </div>
      )}

      <div className="td-stats" role="list">
        {QUEUES.map((q) => (
          <button
            key={q.key}
            type="button"
            role="listitem"
            className={`td-stat tone-${q.tone}${queue === q.key ? " is-on" : ""}`}
            onClick={() => setQueue(queue === q.key ? "all" : q.key)}
          >
            <strong>{counts[q.key] || 0}</strong>
            <span>{q.label}</span>
          </button>
        ))}
        <button type="button" role="listitem" className="td-stat tone-info" onClick={() => navigate("chat")}>
          <strong>{data.mentions.length}</strong>
          <span>Nhắc đến bạn</span>
        </button>
      </div>

      <div className="td-grid">
        <section className="td-card td-main">
          <header>
            <h3>Cần xử lý{queue !== "all" && ` · ${QUEUES.find((q) => q.key === queue)?.label}`}</h3>
            {queue !== "all" && (
              <button type="button" className="td-link" onClick={() => setQueue("all")}>Xem tất cả</button>
            )}
          </header>
          {!data.operations.available ? (
            <p className="td-muted">Chưa lấy được dữ liệu Phòng điều hành. Thử làm mới sau ít phút.</p>
          ) : shown.length === 0 ? (
            <p className="td-muted">{queue === "all" ? "Không có việc gấp. Mọi thứ đang ổn." : "Không có mục nào trong nhóm này."}</p>
          ) : (
            <ul className="td-list">
              {groupOperations(shown).map((group) =>
                group.items.length === 1 ? (
                  <OperationRow key={group.items[0].id} item={group.items[0]} />
                ) : (
                  <OperationGroup key={group.key} group={group} />
                ),
              )}
            </ul>
          )}
          {data.operations.limited && <p className="td-muted small">Chỉ hiện 40 mục ưu tiên nhất.</p>}
        </section>

        <aside className="td-side">
          <SurveyRank board={board} me={boot.actor.employeeCode || ""} />
          {data.meetings?.length > 0 && (
            <section className="td-card">
              <header>
                <h3>Lịch họp hôm nay</h3>
                <span className="td-count">{data.meetings.length}</span>
              </header>
              <ul className="td-mini">
                {data.meetings.map((m) => (
                  <li key={m.id}>
                    <button type="button" onClick={() => navigate("chat", { channel: m.channelId, message: m.messageId || undefined })}>
                      <b className="td-avatar" aria-hidden>📅</b>
                      <span>
                        <strong>{m.title}</strong>
                        <em>{meetingWhen(m.startsAt, m.endsAt)}{m.meetingUrl ? ` · ${meetingHost(m.meetingUrl)}` : ""}</em>
                        <small>{m.channelName}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {canReview && approvalCount > 0 && (
            <section className="td-card">
              <header>
                <h3>Chờ phê duyệt</h3>
                <span className="td-count">{approvalCount}</span>
              </header>
              <button type="button" className="td-link" onClick={() => navigate("approvals")}>Mở hàng chờ phê duyệt →</button>
            </section>
          )}

          <section className="td-card">
            <header>
              <h3>Nhắc đến bạn</h3>
            </header>
            {data.mentions.length === 0 ? (
              <p className="td-muted">Không có tin nhắc tên chưa đọc.</p>
            ) : (
              <ul className="td-mini">
                {data.mentions.map((m) => (
                  <li key={m.id}>
                    <button type="button" onClick={() => navigate("chat", { channel: m.channelId, message: m.id })}>
                      <b className="td-avatar" aria-hidden>{m.actorName.slice(0, 1)}</b>
                      <span>
                        <strong>{m.actorName}</strong> · {m.channelName}
                        <em>{m.body}</em>
                        <small>{relativeTime(m.createdAt)}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
      {error && <p className="td-muted small">Lần làm mới gần nhất lỗi: {error}</p>}
    </section>
  );
}

// Cùng một loại cảnh báo ở nhiều dự án ("Phiếu chuyển chờ nhận quá lâu" × 5) gom thành
// một dòng mở rộng được — danh sách ngắn, dễ quét hơn.
type OperationGroupData = { key: string; title: string; severity: Operation["severity"]; items: Operation[] };
export function groupOperations(items: Operation[]): OperationGroupData[] {
  const groups = new Map<string, OperationGroupData>();
  for (const item of items) {
    const key = item.category === "work-items" ? item.id : item.type;
    const group = groups.get(key) || { key, title: item.title, severity: item.severity, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

function OperationGroup({ group }: { group: OperationGroupData }) {
  const [open, setOpen] = useState(false);
  const sev = SEVERITY[group.severity] || SEVERITY.LOW;
  return (
    <li className={`td-group sev-${group.severity}${open ? " is-open" : ""}`}>
      <button type="button" className="td-row td-group-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <b className="td-sev" title={sev.label} aria-label={sev.label} />
        <div>
          <strong>{group.title}</strong>
          <span className="td-meta">
            {group.items.length} dự án: {group.items.slice(0, 3).map((i) => i.projectName).join(", ")}
            {group.items.length > 3 && "…"}
          </span>
        </div>
        <span className="td-group-count">{open ? "Thu gọn ▴" : `Xem ${group.items.length} ▾`}</span>
      </button>
      {open && (
        <ul className="td-list td-group-items">
          {group.items.map((item) => <OperationRow key={item.id} item={item} compact />)}
        </ul>
      )}
    </li>
  );
}

export function OperationRow({ item, compact = false }: { item: Operation; compact?: boolean }) {
  const sev = SEVERITY[item.severity] || SEVERITY.LOW;
  return (
    <li className={`td-row sev-${item.severity}`}>
      <b className="td-sev" title={sev.label} aria-label={sev.label} />
      <div>
        <strong>{compact ? item.projectName : item.title}</strong>
        <span className="td-meta">
          {compact ? item.message : item.projectName}
          {!compact && item.message && <> · {item.message}</>}
        </span>
        {item.evidence && item.evidence !== item.message && <small>{item.evidence}</small>}
      </div>
      <button type="button" className="td-btn small" onClick={() => openLink(item.link, navigate)}>
        {item.actionLabel}
      </button>
    </li>
  );
}

// Bảng xếp hạng khảo sát tháng này (renderSurveyLeaderboard của QLDA, rút gọn 5 người đầu).
function SurveyRank({ board, me }: { board: SurveyBoard | null; me: string }) {
  const ranking = (board?.ranking || []).filter((e) => e.employeeCode && e.count > 0);
  if (!board || !ranking.length) return null;
  const champion = championCode(board);
  const mine = me.toUpperCase();
  return (
    <section className="td-card">
      <header>
        <h3>Ông trùm khảo sát {monthLabel(board.monthKey)}</h3>
        <button type="button" className="td-link" onClick={() => navigate("handbook", { tab: "work", sub: "survey" })}>
          Xem →
        </button>
      </header>
      <ol className="td-rank">
        {ranking.slice(0, 5).map((e, i) => {
          const level = levelOf(board, e.employeeCode);
          const code = e.employeeCode.toUpperCase();
          return (
            <li key={e.ownerKey} className={code === mine ? "is-me" : ""}>
              <button type="button" onClick={() => navigate("handbook", { tab: "work", sub: "survey", person: e.employeeCode, month: monthRoute(board.monthKey) })}>
                <span aria-label={`Hạng ${i + 1}`}>{["🥇", "🥈", "🥉"][i] || i + 1}</span>
                <span>
                  <b>
                    {e.name}
                    {code === champion ? " 🏆" : ""}
                  </b>
                  <small>
                    {e.employeeCode}
                    {level ? ` · ${level.levelIcon || ""} ${level.levelName}` : ""}
                  </small>
                </span>
                <em>{e.count} file</em>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
