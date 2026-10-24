import { useCallback, useEffect, useMemo, useState } from "react";
import { api, downloadFile, type Bootstrap, type ControlRoom, type Project, type ProjectHealth, type ProjectIntelligence } from "../api";
import { saveBlob } from "../export";
import { hasFullCostAccess, isCostAdminRole } from "../cost/model";
import {
  deliveryCards,
  fmtDate,
  fmtNum,
  fmtVnd,
  Operations,
  SCurve,
  scurveGeometry,
  SCURVE_BOX,
  toCsv,
  type BudgetVsActual,
  type CostCurveModel,
  type CostCurveRow,
  type CostEntry,
  type CostSnapshot,
  type DeliveryMetrics,
  type ProgressRow,
  type SCurvePoint,
  type StageForecast,
  type TriageGroup,
  type TriageItem,
} from "./overview-model";

// Các khối phân tích của tab Tổng quan, cùng nguồn và quy tắc với QLDA (app.js:
// renderOperationsTriage, renderProductIntelligence, renderDeliveryMetrics, renderSCurveChart).

// Bảng chi phí + đề nghị thanh toán / công tác phí — chỉ người xem được toàn bộ chi phí (loadControlRoom).
async function loadCostSnapshot(projectId: string): Promise<CostSnapshot> {
  const [store, travel, payments] = await Promise.all([api.costStore(projectId), api.costRequests(projectId, "leader"), api.costRequests(projectId, "payments")]);
  const flat = (rows: typeof travel) => rows.map((r) => ({ ...(r.payload || {}), id: r.id, status: r.status, amount: r.amount }));
  return { ...(store.state || {}), leader: flat(travel), payments: flat(payments) } as CostSnapshot;
}

export function useOverviewInsights(project: Project, boot: Bootstrap) {
  const costAllowed = hasFullCostAccess(boot.actor.role, project.access.role);
  const [intelligence, setIntelligence] = useState<ProjectIntelligence | null>();
  const [tasks, setTasks] = useState<unknown[]>([]);
  const [cost, setCost] = useState<CostSnapshot | null>();
  const reloadCost = useCallback(() => {
    if (!costAllowed) return Promise.resolve();
    return loadCostSnapshot(project.id)
      .then(setCost)
      .catch(() => setCost(null));
  }, [project.id, costAllowed]);
  useEffect(() => {
    setIntelligence(undefined);
    setCost(undefined);
    api.projectIntelligence(project.id).then(setIntelligence, () => setIntelligence(null));
    api.wbsTasks(project.id).then(setTasks, () => setTasks([]));
    void reloadCost();
  }, [project.id, reloadCost]);
  return { intelligence, tasks, cost, costAllowed, reloadCost };
}

// ---------- Việc cần xử lý ----------
const GROUP_TAG: Record<TriageGroup, string> = { data: "DỮ LIỆU", schedule: "TIẾN ĐỘ", cost: "CHI PHÍ" };

export function Triage({
  project,
  control,
  health,
  insights,
  onOpen,
}: {
  project: Project;
  control?: ControlRoom;
  health?: ProjectHealth;
  insights: ReturnType<typeof useOverviewInsights>;
  onOpen: (tab: string) => void;
}) {
  const [filter, setFilter] = useState<"all" | TriageGroup>("all");
  const diagnosis = useMemo(
    () =>
      Operations.build({
        project,
        control,
        intelligence: insights.intelligence || undefined,
        tasks: insights.tasks,
        checklist: health?.checklist || [],
        cost: insights.cost,
        costAllowed: insights.costAllowed,
      }),
    [project, control, health, insights.intelligence, insights.tasks, insights.cost, insights.costAllowed],
  );
  const loading = !control || insights.intelligence === undefined || (insights.costAllowed && insights.cost === undefined);
  const rows = diagnosis.items.filter((x) => filter === "all" || x.group === filter);
  const level = { ok: ["Ổn định", "ok"], watch: ["Theo dõi", "warn"], risk: ["Rủi ro", "danger"] }[diagnosis.level];
  const row = (item: TriageItem) => (
    <article key={item.id} className={`ov-triage-row sev-${item.severity}`}>
      <div>
        <span className="ov-tag">{GROUP_TAG[item.group]}</span>
        <b>{item.title}</b>
        <p>{item.evidence}</p>
        <small>
          Phụ trách: {item.owner} · {item.severity === "high" ? "Ưu tiên xử lý hôm nay" : "Cần xác minh / bổ sung"}
        </small>
      </div>
      <div>
        <ol>
          {item.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <button type="button" className="wk-link" onClick={() => onOpen(item.actionTab)}>
          Mở nơi xử lý →
        </button>
      </div>
    </article>
  );
  return (
    <section className="pj-card-box ov-triage">
      <header>
        <h3>Việc cần xử lý</h3>
        {!loading && <span className={`ov-level tone-${level[1]}`}>{level[0]}</span>}
      </header>
      {loading ? (
        <p className="wc-muted-text">Đang tổng hợp từ WBS, sản lượng, nghiệm thu và chi phí…</p>
      ) : (
        <>
          <div className="ov-filters" role="group" aria-label="Lọc vấn đề">
            {(
              [
                ["all", "Tất cả", diagnosis.items.length],
                ["data", "Thiếu / lỗi dữ liệu", diagnosis.counts.data],
                ["schedule", "Chậm / đang vướng", diagnosis.counts.schedule],
                ["cost", "Vượt tiền / ngày công", diagnosis.counts.cost],
              ] as const
            ).map(([key, label, count]) => (
              <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
                {label} <b>{count}</b>
              </button>
            ))}
          </div>
          <p className="ov-note">
            {control?.generatedAt ? `Cập nhật ${new Date(control.generatedAt).toLocaleString("vi-VN")}. ` : ""}
            Số đếm là vấn đề, một việc có thể vừa thiếu dữ liệu vừa chậm.{" "}
            {insights.costAllowed ? "Tiền đối chiếu từng dòng dự toán; quỹ công được theo dõi riêng." : "Số tiền chi phí ẩn theo quyền truy cập."}
          </p>
          {!rows.length && <p className="pj-ok">✓ Không phát hiện vấn đề trong nhóm này từ dữ liệu đã tải.</p>}
          {rows.slice(0, 5).map(row)}
          {rows.length > 5 && (
            <details className="ov-more">
              <summary>Xem thêm {rows.length - 5} vấn đề</summary>
              {rows.slice(5).map(row)}
            </details>
          )}
        </>
      )}
    </section>
  );
}

// ---------- Phân tích dự án ----------
export function Intelligence({ data }: { data?: ProjectIntelligence | null }) {
  if (data === undefined) return null;
  if (!data)
    return (
      <section className="pj-card-box">
        <header>
          <h3>Phân tích dự án</h3>
        </header>
        <p className="wc-muted-text">Phân tích dự án chưa sẵn sàng ở phiên máy chủ hiện tại.</p>
      </section>
    );
  const quality = data.dataQuality || {};
  const cost = data.costControl || {};
  const acceptance = data.acceptanceToCash || {};
  const blocked = data.releaseReadiness?.status === "blocked";
  const first = (data.forecastScenarios || [])[0];
  const costValue =
    cost.visibility === "aggregate"
      ? cost.estimateAtCompletion === null || cost.estimateAtCompletion === undefined
        ? "Chưa đủ dữ liệu"
        : `${fmtVnd(cost.estimateAtCompletion)} đ`
      : "Ẩn theo quyền";
  const kpis: [string, string, string, string][] = [
    [
      "Điểm dữ liệu",
      `${quality.score ?? 0}/100 · ${quality.grade || "—"}`,
      `${quality.blockingCount || 0} blocker · ${quality.issueCount || 0} vấn đề`,
      quality.status === "blocked" ? "bad" : quality.status === "attention" ? "warn" : "good",
    ],
    [
      "Dự báo hiện tại",
      first?.forecastDate ? fmtDate(first.forecastDate) : "Chưa đủ dữ liệu",
      (first?.varianceDays || 0) > 0 ? `Trễ ${first!.varianceDays} ngày` : "Trong hạn mục tiêu",
      first?.status === "late" ? "bad" : "good",
    ],
    [
      "Tổng chi phí dự kiến",
      costValue,
      cost.visibility === "aggregate" ? `Thực tế ${fmtVnd(cost.actual || 0)} đ · độ tin cậy ${cost.confidence || "thấp"}` : "Không hiển thị số tiền ngoài quyền",
      (cost.varianceAtCompletion || 0) < 0 ? "bad" : "neutral",
    ],
    [
      "Đủ điều kiện thanh toán",
      `${fmtNum(acceptance.eligibleForPayment || 0)} ${acceptance.unit || ""}`,
      `${fmtNum(acceptance.blockedVolume || 0)} đang bị chặn`,
      acceptance.blockers?.length ? "warn" : "good",
    ],
  ];
  return (
    <section className="pj-card-box">
      <header>
        <h3>Phân tích dự án</h3>
        <span className={`ov-level tone-${blocked ? "danger" : "ok"}`}>{blocked ? "Chặn phát hành báo cáo" : "Sẵn sàng để rà soát"}</span>
      </header>
      <div className="ov-kpis">
        {kpis.map(([label, value, note, tone]) => (
          <article key={label} className={`ov-kpi t-${tone}`}>
            <span>{label}</span>
            <b>{value}</b>
            <small>{note}</small>
          </article>
        ))}
      </div>
      <div className="ov-split">
        <div>
          <h4>Kịch bản hoàn thành</h4>
          {!(data.forecastScenarios || []).length && <p className="wc-muted-text">Chưa đủ dữ liệu để lập kịch bản.</p>}
          <ul className="ov-list">
            {(data.forecastScenarios || []).map((s, i) => (
              <li key={s.key || i} className={s.status === "late" ? "is-bad" : ""}>
                <span>
                  <b>{s.name || s.key || "Kịch bản"}</b>
                  <small>
                    {fmtNum(s.effectiveFte || 0)} FTE hiệu dụng · {fmtNum(s.remainingManDays || 0)} ngày công còn lại · {fmtNum(s.effortWorkDays || 0)} ngày làm việc
                  </small>
                </span>
                <b>{s.forecastDate ? fmtDate(s.forecastDate) : "Chưa đủ dữ liệu"}</b>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h4>Việc cần làm sạch dữ liệu</h4>
          {!(quality.issues || []).length && <p className="pj-ok">✓ Không có vấn đề chất lượng dữ liệu ở snapshot này.</p>}
          <ul className="ov-list">
            {(quality.issues || []).slice(0, 6).map((issue, i) => (
              <li key={i} className={issue.severity === "critical" || issue.severity === "error" ? "is-bad" : ""}>
                <span>
                  <b>{issue.message || "Dữ liệu chưa đầy đủ"}</b>
                  <small>{issue.impact}</small>
                </span>
                <small>{issue.owner || "PM"}</small>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

// ---------- Chỉ số giao hàng ----------
export function Delivery({
  project,
  boot,
  control,
  insights,
  onReload,
  onOpen,
}: {
  project: Project;
  boot: Bootstrap;
  control?: ControlRoom;
  insights: ReturnType<typeof useOverviewInsights>;
  onReload: () => Promise<void>;
  onOpen: (tab: string) => void;
}) {
  if (!control) return null;
  const metrics = control.deliveryMetrics;
  const source = control.sourceStatus?.deliveryMetrics;
  const failed = source?.status === "error";
  return (
    <section className="pj-card-box ov-delivery">
      <header>
        <h3>Năng suất, giá thành và quỹ ngày công</h3>
        <small>{failed ? "Nguồn chỉ số đang lỗi" : metrics ? `${fmtNum(metrics.labor?.totalManDays || 0)} công đã ghi` : "Chưa đủ dữ liệu"}</small>
      </header>
      {failed ? (
        <div className="ov-error" role="alert">
          <b>Không tải được Chỉ số giao hàng.</b> {source?.error || "Không tải được nguồn chỉ số giao hàng."}
          <button type="button" className="cr-btn ghost" onClick={() => void onReload()}>
            Tải lại
          </button>
        </div>
      ) : (
        metrics && <MetricGrid metrics={metrics} />
      )}
      <SCurvePanel project={project} control={control} insights={insights} onOpen={onOpen} />
      <div className="ov-split">
        <LaborBudget project={project} boot={boot} budget={failed ? undefined : metrics?.budgetVsActual} failed={failed} onReload={onReload} />
        <StageTable forecast={control.stageForecast || undefined} />
      </div>
      <Pipeline metrics={failed ? undefined : metrics || undefined} failed={failed} />
    </section>
  );
}

function MetricGrid({ metrics }: { metrics: DeliveryMetrics }) {
  const { cards, notes } = deliveryCards(metrics);
  return (
    <>
      <div className="ov-kpis is-five">
        {cards.map((c) => (
          <article key={c.label} className={`ov-kpi t-${c.tone}`}>
            <span>{c.label}</span>
            <b>{c.value}</b>
            <small>{c.note}</small>
          </article>
        ))}
      </div>
      {notes.length > 0 && (
        <div className="ov-notes">
          {notes.map((n, i) => (
            <span key={i} className={n.warn ? "is-warn" : ""}>
              {n.text}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

function LaborBudget({ project, boot, budget, failed, onReload }: { project: Project; boot: Bootstrap; budget?: BudgetVsActual; failed: boolean; onReload: () => Promise<void> }) {
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState<{ text: string; bad?: boolean }>();
  // Server: Admin/BLĐ, PM phụ trách hoặc người phụ trách chấm công.
  const canSync = isCostAdminRole(boot.actor.role) || project.access.manage || project.access.attendance;
  async function sync() {
    setBusy("sync");
    setMessage(undefined);
    try {
      const r = await api.syncLeaderAttendance(project.id);
      const added = r.created.length + r.updated.length;
      setMessage({
        text: added
          ? `Đã thêm ${fmtNum(r.manDaysAdded)} ngày công cho ${r.leader} — ${r.created.length} ngày mới, ${r.updated.length} ngày cập nhật.`
          : `Không có ngày công mới. API trả ${r.matchedRowCount} dòng của ${r.leader}, đều đã có hoặc chưa chấm ra.`,
      });
      await onReload();
    } catch (reason) {
      setMessage({ text: reason instanceof Error ? reason.message : "Không lấy được công Leader", bad: true });
    } finally {
      setBusy("");
    }
  }
  async function exportFile() {
    setBusy("export");
    setMessage(undefined);
    try {
      await downloadFile(`/api/projects/${project.id}/leader-attendance/export`, `cong-leader-${project.id}.xlsx`);
    } catch (reason) {
      setMessage({ text: reason instanceof Error ? reason.message : "Không xuất được công Leader", bad: true });
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="ov-block">
      <div className="ov-block-head">
        <h4>Quỹ ngày công · dự toán vs đã dùng theo khâu</h4>
        <div className="cs-actions">
          {canSync && (
            <button type="button" className="cr-btn ghost" disabled={!!busy} title="Lấy ngày công của Leader từ API chấm công và gắn vào đầu việc Leader" onClick={() => void sync()}>
              {busy === "sync" ? "Đang lấy…" : "Lấy công Leader"}
            </button>
          )}
          <button type="button" className="cr-btn ghost" disabled={!!busy} onClick={() => void exportFile()}>
            {busy === "export" ? "Đang xuất…" : "⤓ Xuất công Leader"}
          </button>
        </div>
      </div>
      {message && <output className={message.bad ? "cr-error" : "ov-ok"}>{message.text}</output>}
      {failed ? (
        <p className="ov-bad">Nguồn deliveryMetrics đang lỗi; quỹ ngày công chưa được tải.</p>
      ) : !budget?.hasEstimate ? (
        <p className="wc-muted-text">Dự toán chưa khai số người × số ngày nên chưa đối chiếu được quỹ ngày công.</p>
      ) : (
        <div className="ov-table-wrap">
          <table className="ov-table">
            <thead>
              <tr>
                <th>Khâu</th>
                <th className="num">Dự toán</th>
                <th className="num">Đã dùng</th>
                <th className="num">%</th>
              </tr>
            </thead>
            <tbody>
              {budget.items.map((item) => (
                <tr key={item.name} className={item.overspent ? "is-bad" : ""}>
                  <td>
                    {item.name}
                    {item.actualGroup && item.actualGroup !== item.name && <small>chấm công ghi: {item.actualGroup}</small>}
                  </td>
                  <td className="num">{fmtNum(item.plannedManDays)}</td>
                  <td className="num">{fmtNum(item.actualManDays)}</td>
                  <td className="num">{item.consumedShare === null ? "—" : `${item.consumedShare}%`}</td>
                </tr>
              ))}
              {budget.notStarted.map((item) => (
                <tr key={`ns-${item.name}`} className="is-muted">
                  <td>
                    {item.name} <small>chưa chạy</small>
                  </td>
                  <td className="num">{fmtNum(item.plannedManDays)}</td>
                  <td className="num">0</td>
                  <td className="num">0%</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th>Tổng{budget.laborSectionName ? ` · ${budget.laborSectionName}` : ""}</th>
                <th className="num">{fmtNum(budget.plannedManDays)}</th>
                <th className="num">{fmtNum(budget.actualManDays)}</th>
                <th className="num">{budget.consumedShare === null ? "—" : `${budget.consumedShare}%`}</th>
              </tr>
            </tfoot>
          </table>
          {budget.unmatchedActual.length > 0 && (
            <p className="ov-note">Chưa khớp dòng dự toán nào: {budget.unmatchedActual.map((i) => `${i.name} (${fmtNum(i.manDays)} công)`).join(", ")}.</p>
          )}
        </div>
      )}
    </div>
  );
}

function Pipeline({ metrics, failed }: { metrics?: DeliveryMetrics; failed: boolean }) {
  const groups = metrics?.pipeline?.groups || [];
  const labor = metrics?.labor;
  return (
    <div className="ov-block">
      <div className="ov-block-head">
        <h4>Cân đối dây chuyền · ngày công theo khâu</h4>
      </div>
      {failed ? (
        <p className="ov-bad">Nguồn deliveryMetrics đang lỗi; bảng công đoạn chưa được tải.</p>
      ) : !groups.length ? (
        <p className="wc-muted-text">{metrics?.dataQuality?.attendanceRows === 0 ? "Chưa phát sinh chấm công." : "Không có dữ liệu công đoạn trong phạm vi đang xem."}</p>
      ) : (
        <div className="ov-table-wrap">
          <table className="ov-table">
            <thead>
              <tr>
                <th>Khâu</th>
                <th className="num">Sản lượng</th>
                <th className="num">Công</th>
                <th className="num">Năng suất</th>
                <th className="num">Định mức</th>
                <th className="num">Hiệu suất</th>
                <th className="num">Chi phí trực tiếp</th>
                <th className="num">Giá thành khâu</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.name} className={g.linked ? "" : "is-warn"}>
                  <td>
                    {g.name}
                    {!g.linked && <small>chưa gắn đầu việc</small>}
                  </td>
                  <td className="num">{g.quantity > 0 ? `${fmtNum(g.quantity)} ${g.unit || ""}` : "—"}</td>
                  <td className="num">{fmtNum(g.manDays)}</td>
                  <td className="num">{g.ratePerManDay === null ? "—" : fmtNum(g.ratePerManDay)}</td>
                  <td className="num">{g.targetRate > 0 ? fmtNum(g.targetRate) : "—"}</td>
                  <td className="num">{g.efficiency === null ? "—" : `${g.efficiency}%`}</td>
                  <td className="num">{fmtVnd(g.laborCost || 0)}</td>
                  <td className="num">{g.costPerUnit === null ? "—" : `${fmtNum(g.costPerUnit)} đ/${g.unit || "đv"}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(labor?.unlinkedManDays || 0) > 0 && (
            <p className="ov-note is-warn">
              {fmtNum(labor!.unlinkedManDays)} công ({labor!.unlinkedShare}%) chưa gắn đầu việc nào — gắn vào đầu việc ngoài (trọng số 0) để gom được giá thành mà không
              ảnh hưởng tiến độ.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function StageTable({ forecast }: { forecast?: StageForecast }) {
  return (
    <div className="ov-block">
      <div className="ov-block-head">
        <h4>Dự báo về đích theo từng công đoạn</h4>
      </div>
      {!forecast?.stages?.length ? (
        <p className="wc-muted-text">Chưa có công việc tính khối lượng để dự báo.</p>
      ) : (
        <div className="ov-table-wrap">
          <table className="ov-table">
            <thead>
              <tr>
                <th>Công đoạn</th>
                <th className="num">Đã làm / KL</th>
                <th className="num">Tốc độ/ngày</th>
                <th className="num">Về đích</th>
              </tr>
            </thead>
            <tbody>
              {forecast.stages.map((s) => (
                <tr key={s.taskId} className={s.taskId === forecast.criticalStageId ? "is-bad" : ""}>
                  <td>
                    {s.name}
                    {s.usedTargetRate && <small>ước tính theo định mức, chưa có sản lượng</small>}
                  </td>
                  <td className="num">
                    {fmtNum(s.producedVolume)} / {fmtNum(s.baselineVolume)}
                  </td>
                  <td className="num">{s.dailyRate ? fmtNum(s.dailyRate) : "—"}</td>
                  <td className="num">{s.forecastDate ? fmtDate(s.forecastDate) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {forecast.criticalStageName && (
            <p className="ov-note">
              Công đoạn quyết định ngày về đích: <b>{forecast.criticalStageName}</b>
              {forecast.status === "estimated" ? " (ước tính theo định mức vì chưa có sản lượng thực tế)" : ""}.
            </p>
          )}
          {(forecast.backlogs || []).map((b, i) => (
            <p key={i} className={`ov-note ${b.successorStarted ? "is-warn" : "is-bad"}`}>
              Tồn {fmtNum(b.waitingVolume)} đơn vị giữa "{b.fromName}" và "{b.toName}"{b.successorStarted ? "" : " — khâu sau chưa chạy đơn vị nào"}.
            </p>
          ))}
          {!(forecast.backlogs || []).length && forecast.stages.length > 1 && (
            <p className="ov-note">Chưa khai ràng buộc nối tiếp giữa các công đoạn nên chưa phát hiện được tồn kho giữa khâu.</p>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- Đường S ----------
type Mode = "progress" | "cost";
type View =
  | { error: string }
  | {
      error?: undefined;
      items: { id: string; name: string }[];
      series: SCurvePoint[];
      summary: string;
      notes: string;
      rows?: ProgressRow[];
      costRows?: CostCurveRow[];
      model?: CostCurveModel;
    };

function SCurvePanel({
  project,
  control,
  insights,
  onOpen,
}: {
  project: Project;
  control: ControlRoom;
  insights: ReturnType<typeof useOverviewInsights>;
  onOpen: (tab: string) => void;
}) {
  const today = SCurve.todayVN();
  const [mode, setMode] = useState<Mode>("progress");
  const [date, setDate] = useState(today);
  const [itemId, setItemId] = useState("");
  const [versionId, setVersionId] = useState("");
  const [phase, setPhase] = useState<Record<string, { start: string; end: string }>>({});
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState("");
  const [message, setMessage] = useState<{ text: string; bad?: boolean }>();
  const detail = control.sCurveDetail;
  const cost = insights.cost;

  const view = useMemo((): View => {
    if (mode === "progress") {
      if (!detail) return { error: "Chưa tải được chi tiết đường S. Tải lại dự án để lấy dữ liệu mới." } ;
      const model = SCurve.progress(detail);
      const rows = model.snapshot(date);
      let series: SCurvePoint[] = model.series;
      if (itemId)
        series = series.map((p) => {
          const row = model.snapshot(p.date).find((r) => r.id === itemId);
          return { date: p.date, plannedProgress: row?.plannedPercent ?? null, actualProgress: row?.actualPercent ?? null };
        });
      return {
        items: model.items,
        series,
        rows: itemId ? rows.filter((r) => r.id === itemId) : rows,
        summary: `${rows.length} công việc · ${rows.filter((r) => r.missing.length).length} mục cần bổ sung · trọng số ${fmtNum(model.weightTotal)}%`,
        notes: [
          detail.sourceNote,
          ...model.issues,
          "Không cộng khối lượng khác đơn vị. Việc ngoài/làm lại/hủy được liệt kê riêng và không tính đường tổng. Không suy ngược 100% từ trạng thái hoàn thành hiện tại.",
        ]
          .filter(Boolean)
          .join(" "),
      } ;
    }
    if (!insights.costAllowed) return { error: "Bạn chưa có quyền xem số tiền chi phí dự án." } ;
    if (cost === undefined) return { error: "Đang tải chi phí…" } ;
    if (!cost) return { error: "Chưa tải được chi phí. Không thể kết luận ngân sách hoặc chi thực tế bằng 0." } ;
    const model = SCurve.costs({ store: cost, asOf: date, versionId });
    let series = model.series;
    if (itemId) {
      const row = model.items.find((r) => r.id === itemId);
      series = SCurve.costs({ store: { ...cost, estimateRows: (cost.estimateRows || []).filter((r) => r.id === row?.id) }, asOf: date, versionId: model.versionId }).series;
    }
    const money = (v: number | null | undefined) => (v === null || v === undefined ? "Chưa đủ dữ liệu" : `${fmtVnd(v)} đ`);
    return {
      model,
      items: model.items,
      series,
      costRows: itemId ? model.items.filter((r) => r.id === itemId) : model.items,
      summary: model.items.length
        ? `Ngân sách mục con ${money(model.budget)} · ghi nhận có ngày ${money(model.actual)} · thiếu ngày ${money(model.undated)} · chưa duyệt ${money(model.pending)}`
        : "Chưa có dòng dự toán cho phiên bản này; chưa thể đối chiếu ngân sách.",
      notes:
        "Đối chiếu từng phiên bản, không cộng ngân sách mục cha và con. Đường kế hoạch tiền chỉ có khi từng mục có ngày bắt đầu/kết thúc (phân bổ đều theo ngày lịch, không phải kế hoạch dòng tiền đã duyệt). Thực tế là chi phí ghi nhận, gồm thiết bị; chưa đồng nghĩa đã thanh toán. Khoản thiếu ngày không được tự gán vào lịch sử. Số liệu dựa trên trạng thái chứng từ hiện tại, không tái dựng lịch sử duyệt.",
    } ;
  }, [mode, detail, date, itemId, versionId, cost, insights.costAllowed]);

  const geo = view.error === undefined ? scurveGeometry(view.series, mode) : undefined;
  const switchMode = (m: Mode) => {
    setMode(m);
    setItemId("");
    setMessage(undefined);
  };

  async function savePhase(rowId: string, fallback: { start: string; end: string }) {
    const value = phase[rowId] || fallback;
    if (!value.start || !value.end || value.start > value.end) {
      setMessage({ text: "Nhập ngày bắt đầu và kết thúc hợp lệ cho khoản dự toán.", bad: true });
      return;
    }
    setBusy(rowId);
    setMessage(undefined);
    try {
      // Như QLDA: đọc bản mới nhất rồi chỉ đổi ngày của dòng đó; chỉ gửi nhóm estimateRows.
      const current = await api.costStore(project.id);
      const rows = current.state.estimateRows || [];
      if (!rows.some((r) => r.id === rowId)) throw new Error("Dòng dự toán đã thay đổi. Tải lại dự án trước khi lưu.");
      await api.patchCostStore(project.id, {
        estimateRows: rows.map((r) => (r.id === rowId ? { ...r, startDate: value.start, endDate: value.end } : r)),
      });
      setMessage({ text: "Đã lưu kỳ phân bổ ngân sách; đường kế hoạch dùng phân bổ đều theo ngày." });
      setEditing("");
      await insights.reloadCost();
    } catch (reason) {
      setMessage({ text: reason instanceof Error ? reason.message : "Không lưu được phân kỳ", bad: true });
    } finally {
      setBusy("");
    }
  }

  function exportCsv() {
    let rows: (string | number)[][] = [];
    if (view.error === undefined && view.rows) {
      rows = [
        ["Công việc / phụ trách", "Kỳ kế hoạch", "Trọng số", "Đơn vị", "Khối lượng gốc", "KH lũy kế", "Thực tế lũy kế", "KH %", "TT %", "Lệch điểm %", "Dữ liệu cần bổ sung"],
        ...view.rows.map((r) => [
          `${r.name} ${r.owner || "Chưa phân công"}${r.excluded ? " · Không tính đường tổng" : ""}`,
          `${r.start || "—"} → ${r.end || "—"}`,
          `${fmtNum(r.weight)}%`,
          r.unit || "—",
          num(r.baseline),
          num(r.plannedQuantity),
          num(r.actualQuantity),
          num(r.plannedPercent),
          num(r.actualPercent),
          num(r.variance),
          r.missing.join("; ") || "Đủ dữ liệu đối chiếu",
        ]),
      ];
    } else if (view.error === undefined && view.costRows) {
      rows = [
        ["Khoản mục", "Phân kỳ ngân sách", "Dự toán", "Ghi nhận đến ngày chọn", "Vượt (+) / còn (-)", "Thiếu ngày", "Chưa duyệt", "Cần bổ sung"],
        ...view.costRows.map((r) => [
          `${r.code} ${r.name}${r.parent ? " (mục cha)" : ""}`,
          `${r.start || "—"} → ${r.end || "—"}`,
          `${fmtVnd(r.budget)} đ`,
          `${fmtVnd(r.actual)} đ`,
          `${fmtVnd(r.variance)} đ`,
          `${fmtVnd(r.undated)} đ`,
          `${fmtVnd(r.pending)} đ`,
          r.missing.join("; ") || "—",
        ]),
      ];
    }
    saveBlob(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }), `scurve-${project.id}-${mode}-${date}.csv`);
  }

  return (
    <div className="ov-block ov-scurve">
      <div className="ov-block-head">
        <h4>Đường cong S · kế hoạch vs thực tế</h4>
      </div>
      <div className="ov-controls">
        <label>
          <span>Theo dõi</span>
          <select value={mode} onChange={(e) => switchMode(e.target.value as Mode)}>
            <option value="progress">Tiến độ từng công việc</option>
            <option value="cost">Chi phí từng khoản</option>
          </select>
        </label>
        <label>
          <span>Đối chiếu đến ngày</span>
          <input type="date" value={date} max={today} onChange={(e) => e.target.value && e.target.value <= today && setDate(e.target.value)} />
        </label>
        {view.error === undefined && view.model && (
          <label>
            <span>Phiên bản dự toán</span>
            <select
              value={view.model.versionId}
              onChange={(e) => {
                setVersionId(e.target.value);
                setItemId("");
              }}
            >
              {view.model.versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name || v.id}
                </option>
              ))}
            </select>
          </label>
        )}
        {view.error === undefined && (
          <label>
            <span>Hạng mục</span>
            <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
              <option value="">Tất cả</option>
              {view.items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" className="cr-btn ghost" disabled={view.error !== undefined} onClick={exportCsv}>
          ⤓ CSV
        </button>
      </div>
      {view.error !== undefined ? (
        <p className="wc-muted-text">{view.error}</p>
      ) : (
        <>
          <p className="ov-note">{view.summary}</p>
          <details className="ov-more">
            <summary>Cách đọc số liệu</summary>
            <p className="ov-note">{view.notes}</p>
          </details>
          <button type="button" className="wk-link" onClick={() => onOpen(mode === "progress" ? "tasks" : "cost")}>
            Mở {mode === "progress" ? "công việc để bổ sung kế hoạch" : "chi phí để kiểm tra dự toán / chứng từ"} →
          </button>
          {geo?.hasData ? (
            <>
              <svg viewBox={`0 0 ${SCURVE_BOX.W} ${SCURVE_BOX.H}`} className="ov-svg" role="img" aria-label="Đường S kế hoạch và thực tế">
                {geo.grid.map((g) => (
                  <g key={g.label}>
                    <line x1={SCURVE_BOX.L} y1={g.y} x2={SCURVE_BOX.W - SCURVE_BOX.R} y2={g.y} className="ov-grid" />
                    <text x={SCURVE_BOX.L - 5} y={g.y + 4} textAnchor="end" className="ov-axis">
                      {g.label}
                    </text>
                  </g>
                ))}
                {geo.planned.map((pts, i) => (
                  <polyline key={`p${i}`} points={pts} className="ov-line is-planned" />
                ))}
                {geo.actual.map((pts, i) => (
                  <polyline key={`a${i}`} points={pts} className="ov-line is-actual" />
                ))}
                {geo.labels.map((l) => (
                  <text key={l.text + l.x} x={l.x} y={SCURVE_BOX.H - 8} textAnchor={l.anchor as "start" | "middle" | "end"} className="ov-axis">
                    {l.text}
                  </text>
                ))}
              </svg>
              <div className="ov-legend">
                <span>
                  <i className="is-planned" />
                  Kế hoạch
                </span>
                <span>
                  <i className="is-actual" />
                  Thực tế
                </span>
              </div>
            </>
          ) : (
            <p className="wc-muted-text">Chưa đủ dữ liệu theo ngày để vẽ đường S.</p>
          )}
          {message && <output className={message.bad ? "cr-error" : "ov-ok"}>{message.text}</output>}
          <div className="ov-table-wrap">
            {view.rows && (
              <table className="ov-table">
                <thead>
                  <tr>
                    <th>Công việc / phụ trách</th>
                    <th>Kỳ kế hoạch</th>
                    <th className="num">Trọng số</th>
                    <th>Đơn vị</th>
                    <th className="num">KL gốc</th>
                    <th className="num">KH lũy kế</th>
                    <th className="num">TT lũy kế</th>
                    <th className="num">KH %</th>
                    <th className="num">TT %</th>
                    <th className="num">Lệch %</th>
                    <th>Cần bổ sung</th>
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <button type="button" className="wk-link" onClick={() => setItemId(r.id)}>
                          {r.name}
                        </button>
                        <small>
                          {r.owner || "Chưa phân công"}
                          {r.excluded ? " · Không tính đường tổng" : ""}
                        </small>
                      </td>
                      <td>
                        {r.start ? fmtDate(r.start) : "—"} → {r.end ? fmtDate(r.end) : "—"}
                      </td>
                      <td className="num">{fmtNum(r.weight)}%</td>
                      <td>{r.unit || "—"}</td>
                      <td className="num">{num(r.baseline)}</td>
                      <td className="num">{num(r.plannedQuantity)}</td>
                      <td className="num">{num(r.actualQuantity)}</td>
                      <td className="num">{num(r.plannedPercent)}</td>
                      <td className="num">{num(r.actualPercent)}</td>
                      <td className={`num${(r.variance || 0) < 0 ? " is-neg" : ""}`}>{num(r.variance)}</td>
                      <td>{r.missing.join("; ") || "Đủ dữ liệu đối chiếu"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {view.costRows && (
              <table className="ov-table">
                <thead>
                  <tr>
                    <th>Khoản mục</th>
                    <th>Phân kỳ ngân sách</th>
                    <th className="num">Dự toán</th>
                    <th className="num">Ghi nhận đến ngày chọn</th>
                    <th className="num">Vượt (+) / còn (-)</th>
                    <th className="num">Thiếu ngày</th>
                    <th className="num">Chưa duyệt</th>
                    <th>Cần bổ sung</th>
                  </tr>
                </thead>
                <tbody>
                  {view.costRows.map((r) => {
                    const value = phase[r.id] || { start: r.start, end: r.end };
                    return (
                      <tr key={r.id}>
                        <td>
                          <button type="button" className="wk-link" onClick={() => setItemId(r.id)}>
                            {r.code} {r.name}
                          </button>
                          {r.parent && <small>mục cha</small>}
                        </td>
                        <td>
                          {!r.parent && insights.costAllowed && editing === r.id ? (
                            <span className="ov-phase">
                              <input
                                type="date"
                                aria-label="Từ ngày"
                                value={value.start}
                                onChange={(e) => setPhase({ ...phase, [r.id]: { ...value, start: e.target.value } })}
                              />
                              <input type="date" aria-label="Đến ngày" value={value.end} onChange={(e) => setPhase({ ...phase, [r.id]: { ...value, end: e.target.value } })} />
                              <button type="button" className="cr-btn" disabled={!!busy} onClick={() => void savePhase(r.id, value)}>
                                {busy === r.id ? "Đang lưu…" : "Lưu"}
                              </button>
                              <button type="button" className="cr-btn ghost" disabled={!!busy} onClick={() => setEditing("")}>
                                Hủy
                              </button>
                            </span>
                          ) : (
                            <span className="ov-phase">
                              {r.start ? fmtDate(r.start) : "—"} → {r.end ? fmtDate(r.end) : "—"}
                              {!r.parent && insights.costAllowed && (
                                <button type="button" className="wk-link" disabled={!!busy} onClick={() => setEditing(r.id)}>
                                  Sửa
                                </button>
                              )}
                            </span>
                          )}
                        </td>
                        <td className="num">{fmtVnd(r.budget)} đ</td>
                        <td className="num">{fmtVnd(r.actual)} đ</td>
                        <td className={`num${r.variance > 0 ? " is-neg" : ""}`}>{fmtVnd(r.variance)} đ</td>
                        <td className="num">{fmtVnd(r.undated)} đ</td>
                        <td className="num">{fmtVnd(r.pending)} đ</td>
                        <td>{r.missing.join("; ") || "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          {view.error === undefined && view.model && (
            <>
              <CostEntries title="Chứng từ / dòng chi" entries={(view.costRows || []).flatMap((r) => r.entries)} />
              <CostEntries title="Chưa khớp phiên bản dự toán đang xem" entries={view.model.unmatched} />
            </>
          )}
        </>
      )}
    </div>
  );
}

const num = (v: number | null | undefined) => (v === null || v === undefined ? "—" : fmtNum(v));

function CostEntries({ title, entries }: { title: string; entries: CostEntry[] }) {
  return (
    <details className="ov-more">
      <summary>
        {title} ({entries.length} dòng)
      </summary>
      <div className="ov-table-wrap">
        <table className="ov-table">
          <thead>
            <tr>
              <th>Chứng từ / dòng</th>
              <th>Nhóm</th>
              <th>Ngày / căn cứ</th>
              <th>Trạng thái</th>
              <th className="num">Số tiền</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={`${e.id}-${e.line}`}>
                <td>
                  {e.title} · {e.id || "—"} / {e.line}
                </td>
                <td>{e.group}</td>
                <td>
                  {e.date ? fmtDate(e.date) : "Chưa có ngày"} · {e.dateBasis}
                </td>
                <td>{e.status || "—"}</td>
                <td className="num">{fmtVnd(e.amount)} đ</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
