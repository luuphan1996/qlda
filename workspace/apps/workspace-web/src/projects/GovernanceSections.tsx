import React, { useCallback, useEffect, useState } from "react";
import { askText } from "../ui/dialogs";
import { api, type AcceptanceRound, type Bootstrap, type ChangeImpact, type ChangeRequest, type Deliverable, type Project, type RegisterItem } from "../api";
import "../cost/cost.css";
import { vnDate } from "../export";
import { ACCEPTANCE_STATUS, acceptanceStatus, CHANGE_STATUS, DELIVERABLE_STATUS, governanceRights, isClosed, PRIORITY, RAID_STATUS, RAID_TYPE } from "./governance";
import { PlanRiskCard } from "./PlanRiskCard";
import { displayName, type WbsTask } from "./tasks";

const num = (n?: number) => Number(n || 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 });
const money = (n: number) => `${Math.round(n).toLocaleString("vi-VN")} đ`;

function useNotice() {
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function run<T>(fn: () => Promise<T>, message: string, after?: () => unknown) {
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(message);
      await after?.();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Thao tác thất bại");
      return false;
    }
  }
  const banner = (
    <>
      {error && <output className="cr-error">{error}</output>}
      {notice && <output key={notice} className="pj-staff-notice">{notice}</output>}
    </>
  );
  return { run, banner, setError };
}

// ---------- Rủi ro / Vấn đề + Yêu cầu thay đổi (CR) ----------
export function RiskSection({ project, boot }: { project: Project; boot: Bootstrap }) {
  const rights = governanceRights(boot.actor.role, project.access);
  const [items, setItems] = useState<RegisterItem[]>();
  const [changes, setChanges] = useState<ChangeRequest[]>([]);
  const [impacts, setImpacts] = useState<Record<string, ChangeImpact>>({});
  const [reg, setReg] = useState({ id: "", itemType: "risk", title: "", ownerId: "", dueDate: "", priority: "medium" });
  const [cr, setCr] = useState({ id: "", title: "", description: "" });
  const { run, banner, setError } = useNotice();

  const load = useCallback(async () => {
    const [r, c] = await Promise.all([api.registerItems(project.id), api.changeRequests(project.id)]);
    setItems(r);
    setChanges(c);
  }, [project.id]);
  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : "Không tải được dữ liệu"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  if (!items) return <p className="wc-muted">Đang tải…</p>;

  async function saveReg(e: React.FormEvent) {
    e.preventDefault();
    if (!reg.title.trim()) return setError("Vui lòng nhập việc cần ghi nhận.");
    const current = items!.find((i) => i.id === reg.id);
    const ok = await run(
      () =>
        api.saveRegisterItem(
          project.id,
          { itemType: reg.itemType, priority: reg.priority, dueDate: reg.dueDate || null, title: reg.title, ownerId: reg.ownerId, description: current?.description || "", status: current?.status || "open" },
          reg.id || undefined,
        ),
      "Đã lưu ghi nhận rủi ro/vấn đề.",
      load,
    );
    if (ok) setReg({ id: "", itemType: "risk", title: "", ownerId: "", dueDate: "", priority: "medium" });
  }
  async function saveCr(e: React.FormEvent) {
    e.preventDefault();
    if (!cr.title.trim()) return setError("Vui lòng nhập tiêu đề Yêu cầu thay đổi (CR).");
    const current = changes.find((c) => c.id === cr.id);
    const ok = await run(
      () =>
        api.saveChangeRequest(
          project.id,
          { title: cr.title, description: cr.description, scheduleImpactDays: current?.scheduleImpactDays || 0, costImpact: current?.costImpact || 0, version: current?.version },
          cr.id || undefined,
        ),
      "Đã lưu Yêu cầu thay đổi (CR).",
      load,
    );
    if (ok) setCr({ id: "", title: "", description: "" });
  }
  async function crAction(c: ChangeRequest, action: "submit" | "approve" | "reject") {
    const reason =
      action === "submit"
        ? "Gửi duyệt Yêu cầu thay đổi (CR)"
        : await askText(`${action === "approve" ? "Duyệt" : "Từ chối"} Yêu cầu thay đổi (CR) này? Nhập lý do:`, { defaultValue: "Rà soát Yêu cầu thay đổi (CR)", danger: action === "reject" });
    if (!reason) return;
    void run(() => api.changeAction(project.id, c.id, action, reason, c.version), "Đã cập nhật Yêu cầu thay đổi (CR).", load);
  }

  return (
    <section className="gv-page">
      {banner}
      <PlanRiskCard project={project} />
      <div className="cf-card">
        <header>
          <h3>Rủi ro / Vấn đề</h3>
        </header>
        {rights.register && (
          <form className="gv-form" onSubmit={saveReg}>
            <select value={reg.itemType} onChange={(e) => setReg({ ...reg, itemType: e.target.value })} aria-label="Loại">
              <option value="risk">Rủi ro</option>
              <option value="issue">Vấn đề</option>
            </select>
            <input className="gv-main" value={reg.title} onChange={(e) => setReg({ ...reg, title: e.target.value })} placeholder="Nội dung, VD: Chưa nhận đủ hồ sơ" />
            <input value={reg.ownerId} onChange={(e) => setReg({ ...reg, ownerId: e.target.value })} placeholder="Người xử lý" />
            <input type="date" value={reg.dueDate} onChange={(e) => setReg({ ...reg, dueDate: e.target.value })} aria-label="Hạn xử lý" />
            <select value={reg.priority} onChange={(e) => setReg({ ...reg, priority: e.target.value })} aria-label="Mức độ">
              {Object.entries(PRIORITY).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <button className="cr-btn">{reg.id ? "Lưu sửa" : "Ghi nhận"}</button>
            {reg.id && (
              <button type="button" className="cr-btn ghost" onClick={() => setReg({ id: "", itemType: "risk", title: "", ownerId: "", dueDate: "", priority: "medium" })}>
                Hủy sửa
              </button>
            )}
          </form>
        )}
        <ul className="cf-list">
          {items.length === 0 && <li className="cf-ok">Chưa có ghi nhận. Ghi rủi ro, vấn đề hoặc quyết định để Trung tâm điều hành cảnh báo đúng.</li>}
          {items.map((i) => (
            <li key={i.id} className={isClosed(i.status) ? "is-done" : i.priority === "high" ? "sev-HIGH" : "sev-MEDIUM"}>
              <span>
                <b>{i.title}</b>
                <small>
                  {RAID_TYPE[i.itemType] || i.itemType}
                  {i.ownerId ? ` · ${i.ownerId}` : ""} · {vnDate(i.dueDate) || "Chưa có hạn"} · {PRIORITY[i.priority] || i.priority}
                </small>
              </span>
              <em>{RAID_STATUS[i.status] || i.status || "Đang mở"}</em>
              {rights.register && (
                <span className="gv-actions">
                  <button
                    type="button"
                    onClick={() => setReg({ id: i.id, itemType: i.itemType || "risk", title: i.title, ownerId: i.ownerId || "", dueDate: (i.dueDate || "").slice(0, 10), priority: i.priority || "medium" })}
                  >
                    Sửa
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void run(
                        () => api.saveRegisterItem(project.id, { ...i, status: isClosed(i.status) ? "open" : "closed" }, i.id),
                        isClosed(i.status) ? "Đã mở lại rủi ro/vấn đề." : "Đã đóng rủi ro/vấn đề.",
                        load,
                      )
                    }
                  >
                    {isClosed(i.status) ? "Mở lại" : "Đóng"}
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="cf-card">
        <header>
          <h3>Yêu cầu thay đổi (CR)</h3>
          <small className="cr-muted">Chỉ dùng khi thay đổi vượt phạm vi đã ký (khối lượng, chi phí, thời hạn hợp đồng). Sửa ngày kế hoạch thì làm ở tab Kế hoạch.</small>
        </header>
        {rights.change && (
          <form className="gv-form" onSubmit={saveCr}>
            <input className="gv-main" value={cr.title} onChange={(e) => setCr({ ...cr, title: e.target.value })} placeholder="Nội dung thay đổi, VD: Gia hạn bàn giao thêm 3 ngày" />
            <input className="gv-main" value={cr.description} onChange={(e) => setCr({ ...cr, description: e.target.value })} placeholder="Lý do ngắn gọn" />
            <button className="cr-btn">{cr.id ? "Lưu sửa" : "Lập phiếu"}</button>
            {cr.id && (
              <button type="button" className="cr-btn ghost" onClick={() => setCr({ id: "", title: "", description: "" })}>
                Hủy sửa
              </button>
            )}
          </form>
        )}
        <ul className="cf-list">
          {changes.length === 0 && <li className="cf-ok">Chưa có Yêu cầu thay đổi (CR).</li>}
          {changes.map((c) => {
            const impact = impacts[c.id];
            return (
              <li key={c.id} className={c.status === "approved" ? "is-done" : c.status === "rejected" ? "sev-HIGH" : "sev-MEDIUM"}>
                <span>
                  <b>
                    {c.code || "CR"} - {c.title}
                  </b>
                  <small>
                    {CHANGE_STATUS[c.status] || "Bản nháp"}
                    {c.description ? ` · ${c.description}` : ""}
                  </small>
                  {impact && (
                    <small>
                      Tác động {impact.overall || "none"} · hạn dự báo {impact.projectedForecastDate ? vnDate(impact.projectedForecastDate) : "chưa đủ dữ liệu"}
                      {impact.projectedEstimateAtCompletion == null ? "" : ` · EAC ${money(impact.projectedEstimateAtCompletion)}`}
                      {impact.blockers?.length ? ` · ${impact.blockers.length} vướng` : ""}
                    </small>
                  )}
                </span>
                <span className="gv-actions">
                  {rights.change && ["draft", "rejected"].includes(c.status) && (
                    <button type="button" onClick={() => setCr({ id: c.id, title: c.title, description: c.description || "" })}>
                      Sửa
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void run(
                        async () => {
                          const r = await api.changeImpact(project.id, c.id);
                          setImpacts((m) => ({ ...m, [c.id]: r }));
                        },
                        "Đã phân tích tác động.",
                      )
                    }
                  >
                    Phân tích tác động
                  </button>
                  {rights.change && c.status === "draft" && (
                    <button type="button" onClick={() => crAction(c, "submit")}>
                      Gửi duyệt
                    </button>
                  )}
                  {rights.review && c.status === "submitted" && (
                    <>
                      <button type="button" onClick={() => crAction(c, "approve")}>
                        Duyệt
                      </button>
                      <button type="button" className="danger" onClick={() => crAction(c, "reject")}>
                        Từ chối
                      </button>
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

// ---------- Bàn giao & Nghiệm thu ----------
export function AcceptanceSection({ project, boot }: { project: Project; boot: Bootstrap }) {
  const rights = governanceRights(boot.actor.role, project.access);
  const [deliverables, setDeliverables] = useState<Deliverable[]>();
  const [rounds, setRounds] = useState<AcceptanceRound[]>([]);
  const [tasks, setTasks] = useState<WbsTask[]>([]);
  const [dlv, setDlv] = useState({ id: "", code: "", name: "", requiredVolume: 0, unit: "" });
  const empty = { id: "", code: "", name: "", feedback: "", taskId: "", submitted: 0, accepted: 0, rejected: 0 };
  const [acc, setAcc] = useState(empty);
  const { run, banner, setError } = useNotice();

  const load = useCallback(async () => {
    const [d, a, t] = await Promise.all([api.deliverables(project.id), api.acceptances(project.id), api.wbsTasks(project.id)]);
    setDeliverables(d);
    setRounds(a);
    setTasks(t);
  }, [project.id]);
  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : "Không tải được dữ liệu"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  if (!deliverables) return <p className="wc-muted">Đang tải…</p>;

  async function saveDlv(e: React.FormEvent) {
    e.preventDefault();
    if (!dlv.name.trim()) return setError("Vui lòng nhập tên hạng mục bàn giao.");
    const ok = await run(
      () => api.saveDeliverable(project.id, { code: dlv.code, name: dlv.name, requiredVolume: Number(dlv.requiredVolume || 0), unit: dlv.unit }, dlv.id || undefined),
      "Đã lưu hạng mục bàn giao.",
      load,
    );
    if (ok) setDlv({ id: "", code: "", name: "", requiredVolume: 0, unit: "" });
  }
  async function saveAcc(e: React.FormEvent) {
    e.preventDefault();
    if (!acc.name.trim() || !acc.taskId) return setError("Vui lòng nhập tên đợt nghiệm thu và chọn WBS.");
    const task = tasks.find((t) => t.id === acc.taskId);
    // Biểu mẫu một dòng kết quả như QLDA; sửa đợt nhiều dòng sẽ ghi lại theo dòng đầu.
    const ok = await run(
      () =>
        api.saveAcceptance(
          project.id,
          {
            code: acc.code,
            name: acc.name,
            sentDate: new Date().toISOString().slice(0, 10),
            status: acceptanceStatus(acc.submitted, acc.accepted, acc.rejected),
            feedback: acc.feedback,
            items: [{ taskId: acc.taskId, submittedVolume: acc.submitted, acceptedVolume: acc.accepted, rejectedVolume: acc.rejected, unit: task?.volumeUnit || "", feedback: acc.feedback }],
          },
          acc.id || undefined,
        ),
      "Đã lưu nghiệm thu.",
      load,
    );
    if (ok) setAcc(empty);
  }
  const n = (v: string) => Number(v || 0);

  return (
    <section className="gv-page">
      {banner}
      <div className="cf-card">
        <header>
          <h3>Hạng mục bàn giao</h3>
        </header>
        {rights.acceptance && (
          <form className="gv-form" onSubmit={saveDlv}>
            <input value={dlv.code} onChange={(e) => setDlv({ ...dlv, code: e.target.value })} placeholder="Mã (tùy chọn)" />
            <input className="gv-main" value={dlv.name} onChange={(e) => setDlv({ ...dlv, name: e.target.value })} placeholder="Tên hạng mục bàn giao" />
            <input type="number" min="0" step="any" value={dlv.requiredVolume || ""} onChange={(e) => setDlv({ ...dlv, requiredVolume: n(e.target.value) })} placeholder="Khối lượng" />
            <input value={dlv.unit} onChange={(e) => setDlv({ ...dlv, unit: e.target.value })} placeholder="Đơn vị" />
            <button className="cr-btn">{dlv.id ? "Lưu sửa" : "Thêm"}</button>
          </form>
        )}
        <ul className="cf-list">
          {deliverables.length === 0 && <li className="cf-ok">Chưa có hạng mục bàn giao. Khai báo sản phẩm bàn giao trước khi ghi nghiệm thu.</li>}
          {deliverables.map((d) => (
            <li key={d.id} className={d.status === "completed" ? "is-done" : ""}>
              <span>
                <b>
                  {d.code || "DLV"} - {d.name}
                </b>
                <small>
                  {num(d.requiredVolume)} {d.unit} · {DELIVERABLE_STATUS[d.status] || d.status}
                </small>
              </span>
              {rights.acceptance && (
                <span className="gv-actions">
                  <button type="button" onClick={() => setDlv({ id: d.id, code: d.code || "", name: d.name, requiredVolume: Number(d.requiredVolume || 0), unit: d.unit || "" })}>
                    Sửa
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="cf-card">
        <header>
          <h3>Đợt nghiệm thu</h3>
        </header>
        {rights.acceptance && (
          <form className="gv-form" onSubmit={saveAcc}>
            <input value={acc.code} onChange={(e) => setAcc({ ...acc, code: e.target.value })} placeholder="Mã (tùy chọn)" />
            <input className="gv-main" value={acc.name} onChange={(e) => setAcc({ ...acc, name: e.target.value })} placeholder="Tên đợt nghiệm thu" />
            <select className="gv-main" value={acc.taskId} onChange={(e) => setAcc({ ...acc, taskId: e.target.value })} aria-label="WBS nghiệm thu">
              <option value="">Chọn WBS…</option>
              {tasks
                .filter((t) => String(t.taskKind || "normal") !== "external")
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {displayName(t)} {t.workContent && t.workContent !== t.workType ? `- ${t.workContent}` : ""}
                  </option>
                ))}
            </select>
            <label>
              <span>Gửi</span>
              <input type="number" min="0" step="any" value={acc.submitted || ""} onChange={(e) => setAcc({ ...acc, submitted: n(e.target.value) })} />
            </label>
            <label>
              <span>Đạt</span>
              <input type="number" min="0" step="any" value={acc.accepted || ""} onChange={(e) => setAcc({ ...acc, accepted: n(e.target.value) })} />
            </label>
            <label>
              <span>Không đạt</span>
              <input type="number" min="0" step="any" value={acc.rejected || ""} onChange={(e) => setAcc({ ...acc, rejected: n(e.target.value) })} />
            </label>
            <input className="gv-main" value={acc.feedback} onChange={(e) => setAcc({ ...acc, feedback: e.target.value })} placeholder="Ý kiến/nhận xét của bên nghiệm thu" />
            <button className="cr-btn">{acc.id ? "Lưu sửa" : "Ghi nghiệm thu"}</button>
            {acc.id && (
              <button type="button" className="cr-btn ghost" onClick={() => setAcc(empty)}>
                Hủy sửa
              </button>
            )}
          </form>
        )}
        <ul className="cf-list">
          {rounds.length === 0 && <li className="cf-ok">Chưa có đợt nghiệm thu. Ghi kết quả để tách khối lượng đạt/không đạt.</li>}
          {rounds.map((r) => (
            <li key={r.id} className={r.status === "completed" ? "is-done" : r.status === "partially_accepted" ? "sev-MEDIUM" : ""}>
              <span>
                <b>
                  {r.code || "ACC"} - {r.name}
                </b>
                <small>
                  {ACCEPTANCE_STATUS[r.status] || r.status} · {vnDate(r.sentDate) || "chưa gửi"}
                  {r.feedback ? ` · ${r.feedback}` : ""}
                </small>
                {(r.items || []).map((it) => {
                  const t = tasks.find((x) => x.id === it.taskId);
                  return (
                    <small key={it.id} className="gv-item">
                      {t ? displayName(t) : "WBS"} · gửi {num(it.submittedVolume)} · đạt {num(it.acceptedVolume)} · không đạt {num(it.rejectedVolume)} {it.unit}
                      {rights.acceptance && it.rejectedVolume > 0 && !it.reworkTaskId && (
                        <button type="button" onClick={() => void run(() => api.createRework(project.id, r.id, it.id), "Đã tạo WBS làm lại.", load)}>
                          Tạo việc làm lại
                        </button>
                      )}
                      {it.reworkTaskId && " · đã tạo việc làm lại"}
                    </small>
                  );
                })}
              </span>
              {rights.acceptance && (
                <span className="gv-actions">
                  <button
                    type="button"
                    onClick={() => {
                      const first = (r.items || [])[0];
                      setAcc({
                        id: r.id,
                        code: r.code || "",
                        name: r.name,
                        feedback: r.feedback || "",
                        taskId: first?.taskId || "",
                        submitted: first?.submittedVolume || 0,
                        accepted: first?.acceptedVolume || 0,
                        rejected: first?.rejectedVolume || 0,
                      });
                    }}
                  >
                    Sửa
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
