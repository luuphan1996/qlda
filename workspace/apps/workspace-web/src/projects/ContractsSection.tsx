import React, { useCallback, useEffect, useState } from "react";
import { api, type Bootstrap, type Project } from "../api";
import "../cost/cost.css";
import { vnDate } from "../export";
import {
  CONTRACT_STATUS,
  contractItems,
  itemsPayload,
  REVIEW_STATUS,
  reviewRows,
  weekRange,
  type Charter,
  type Contract,
  type ContractAppendix,
  type ContractItem,
  type ContractsState,
} from "./contracts";
import { governanceRights } from "./governance";
import type { WbsTask } from "./tasks";

const num = (n?: number) => Number(n || 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 });

// Tab Hợp đồng — thay tab Hợp đồng của QLDA. Ghi: Admin/BLĐ hoặc PM phụ trách (như server).
export function ContractsSection({ project, boot }: { project: Project; boot: Bootstrap }) {
  const canWrite = governanceRights(boot.actor.role, project.access).change;
  const [state, setState] = useState<ContractsState>();
  const [tasks, setTasks] = useState<WbsTask[]>([]);
  const [charter, setCharter] = useState<Charter>({});
  const [tab, setTab] = useState<"info" | "review">("info");
  const [editing, setEditing] = useState<{ seed: boolean } | null>(null);
  const [appendix, setAppendix] = useState<ContractAppendix | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const [s, t, c] = await Promise.all([api.contracts(project.id), api.wbsTasks(project.id), api.charter(project.id).catch(() => ({}) as Charter)]);
    setState(s);
    setTasks(t);
    setCharter(c || {});
  }, [project.id]);
  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : "Không tải được hợp đồng"));
  }, [load]);
  if (!state) return <p className="wc-muted">Đang tải…</p>;
  const contract = state.contracts?.[0] || null;
  const items = contractItems(contract, tasks);
  const s = state.summary || {};
  const done = (message: string) => {
    setNotice(message);
    setError("");
    void load();
  };

  return (
    <section className="gv-page">
      <div className="eq-kpis tk-rail ct-kpis">
        <article>
          <span>Hợp đồng</span>
          <b>{num(s.totalContracts)}</b>
          <small>{num(s.totalItems)} hạng mục</small>
        </article>
        <article>
          <span>KL hợp đồng</span>
          <b>{num(s.contractQuantity)}</b>
        </article>
        <article>
          <span>WBS confirmed</span>
          <b>{num(s.confirmedWbsQuantity)}</b>
        </article>
        <article>
          <span>% gợi ý</span>
          <b>{num(s.wbsSuggestedPercent)}%</b>
          <small>{s.latestReview ? `PM rà tuần ${vnDate(s.latestReview.weekStart)}` : "Chưa có rà soát tuần"}</small>
        </article>
      </div>
      <div className="tk-bar">
        <div className="fd-viewtabs" role="tablist">
          <button type="button" className={tab === "info" ? "is-on" : ""} onClick={() => setTab("info")}>
            Thông tin HĐ
          </button>
          <button type="button" className={tab === "review" ? "is-on" : ""} onClick={() => setTab("review")}>
            Rà soát tuần (PM)
          </button>
        </div>
        {canWrite && tab === "info" && (
          <span className="tk-actions">
            <button type="button" className="cr-btn ghost" onClick={() => setEditing({ seed: true })} title="Dựng lại hạng mục từ WBS hiện tại">
              Tạo mẫu từ WBS
            </button>
            <button type="button" className="cr-btn" onClick={() => setEditing({ seed: false })}>
              {contract ? "Sửa thông tin HĐ" : "Thêm thông tin HĐ"}
            </button>
            <button type="button" className="cr-btn ghost" disabled={!contract} title={contract ? "" : "Cần lưu thông tin HĐ trước"} onClick={() => setAppendix(null)}>
              ＋ Phụ lục
            </button>
          </span>
        )}
      </div>
      {error && <output className="cr-error">{error}</output>}
      {notice && <output key={notice} className="pj-staff-notice">{notice}</output>}

      {tab === "info" ? (
        <>
          <div className="cf-card">
            <dl className="cf-grid">
              {[
                ["Số HĐ", contract?.contractNo || "Chưa nhập"],
                ["Tên HĐ", contract?.contractName || project.name || "Hợp đồng dự án"],
                ["Khách hàng", contract?.customerName || project.investor || "—"],
                ["Ngày ký", vnDate(contract?.signedDate) || "—"],
                ["Hiệu lực", `${vnDate(contract?.effectiveDate) || "—"} → ${vnDate(contract?.endDate) || "—"}`],
                ["Giá trị", `${num(contract?.contractValue)} VND`],
                ["Trạng thái", CONTRACT_STATUS[contract?.status || "active"] || contract?.status || "—"],
                ["Ghi chú", contract?.note || "—"],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="cf-card">
            <header>
              <h3>Hạng mục hợp đồng</h3>
              {!contract && items.length > 0 && <small className="cr-muted">Đang hiện mẫu dựng từ WBS — bấm "Thêm thông tin HĐ" để lưu.</small>}
            </header>
            <div className="cr-table-wrap">
              <table className="cr-table">
                <thead>
                  <tr>
                    <th>Mã</th>
                    <th>Hạng mục</th>
                    <th>Đơn vị</th>
                    <th>KL HĐ</th>
                    <th>Gắn WBS</th>
                    <th>Confirmed</th>
                    <th>% gợi ý</th>
                    <th>Ghi chú</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 && (
                    <tr>
                      <td colSpan={8}>Chưa có WBS để tạo hợp đồng. Tạo WBS trước rồi bấm "Tạo mẫu từ WBS".</td>
                    </tr>
                  )}
                  {items.map((i, k) => (
                    <tr key={i.id || k}>
                      <td>{i.itemCode}</td>
                      <td>{i.itemName}</td>
                      <td>{i.unit}</td>
                      <td>{num(i.contractQuantity)}</td>
                      <td>{i.linkedTaskName || "Chưa gắn"}</td>
                      <td>{num(i.confirmedWbsQuantity)}</td>
                      <td>
                        <b>{num(i.suggestedPercent)}%</b>
                      </td>
                      <td>{i.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="cf-card">
            <header>
              <h3>Phụ lục hợp đồng</h3>
            </header>
            <ul className="cf-list">
              {(contract?.appendices || []).length === 0 && <li className="cf-ok">Chưa có phụ lục.</li>}
              {(contract?.appendices || []).map((a) => (
                <li key={a.id}>
                  <span>
                    <b>
                      {a.appendixNo || "Phụ lục"}: {a.appendixName}
                    </b>
                    <small>
                      Ký {vnDate(a.signedDate) || "—"} · Hiệu lực {vnDate(a.effectiveDate) || "—"} · Giá trị {num(a.valueDelta)} VND · KL {num(a.quantityDelta)}
                      {a.note ? ` · ${a.note}` : ""}
                    </small>
                  </span>
                  <em>{CONTRACT_STATUS[a.status || "active"] || a.status}</em>
                  {canWrite && (
                    <span className="gv-actions">
                      <button type="button" onClick={() => setAppendix(a)}>
                        Sửa
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <CharterCard project={project} charter={charter} canWrite={canWrite} onSaved={(c) => (setCharter(c), setNotice("Đã lưu thông tin hợp đồng và phạm vi."))} />
        </>
      ) : (
        <WeeklyReview project={project} contract={contract} items={items} canWrite={canWrite} onSaved={() => done("Đã lưu rà soát hợp đồng tuần.")} onError={setError} />
      )}

      {editing && (
        <ContractDialog
          project={project}
          contract={editing.seed ? null : contract}
          keepId={contract?.id}
          items={editing.seed ? contractItems(null, tasks) : items}
          tasks={tasks}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            done("Đã lưu hợp đồng.");
          }}
        />
      )}
      {appendix !== undefined && contract && (
        <AppendixDialog
          project={project}
          contractId={contract.id}
          appendix={appendix}
          onClose={() => setAppendix(undefined)}
          onSaved={() => {
            setAppendix(undefined);
            done("Đã lưu phụ lục hợp đồng.");
          }}
        />
      )}
    </section>
  );
}

function CharterCard({ project, charter, canWrite, onSaved }: { project: Project; charter: Charter; canWrite: boolean; onSaved: (c: Charter) => void }) {
  const [f, setF] = useState<Charter>(charter);
  const [error, setError] = useState("");
  useEffect(() => setF(charter), [charter]);
  const set = (k: keyof Charter) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: k === "contractValue" ? Number(e.target.value) : e.target.value });
  async function save() {
    try {
      onSaved(await api.saveCharter(project.id, { ...f, contractValue: Number(f.contractValue || 0) }));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không lưu được");
    }
  }
  return (
    <details className="cf-card ct-charter">
      <summary>
        <b>Thông tin hợp đồng và phạm vi</b> <small className="cr-muted">{charter.contractValue ? "" : "· chưa có giá trị hợp đồng (cần để tính lãi/lỗ)"}</small>
      </summary>
      <div className="st-grid">
        <label className="cr-field">
          <span>Giá trị hợp đồng (đ)</span>
          <input type="number" min="0" value={f.contractValue || ""} onChange={set("contractValue")} disabled={!canWrite} />
        </label>
        <label className="cr-field st-wide-2">
          <span>Cam kết bàn giao</span>
          <input value={f.sla || ""} onChange={set("sla")} disabled={!canWrite} placeholder="VD: bàn giao trong 5 ngày sau khi scan xong" />
        </label>
        <label className="cr-field st-wide">
          <span>Mục tiêu dự án</span>
          <textarea rows={2} value={f.objectives || ""} onChange={set("objectives")} disabled={!canWrite} />
        </label>
        <label className="cr-field st-wide">
          <span>Đầu mối khách hàng</span>
          <input value={f.customerContact || ""} onChange={set("customerContact")} disabled={!canWrite} placeholder="Họ tên · chức vụ · liên hệ" />
        </label>
        <label className="cr-field st-wide">
          <span>Trong phạm vi</span>
          <textarea rows={2} value={f.inScope || ""} onChange={set("inScope")} disabled={!canWrite} />
        </label>
        <label className="cr-field st-wide">
          <span>Ngoài phạm vi</span>
          <textarea rows={2} value={f.outScope || ""} onChange={set("outScope")} disabled={!canWrite} placeholder="Ghi rõ để tránh tranh cãi khi nghiệm thu" />
        </label>
      </div>
      {error && <output className="cr-error">{error}</output>}
      {canWrite && (
        <footer className="cr-foot">
          <button type="button" className="cr-btn" onClick={() => void save()}>
            Lưu thông tin phạm vi
          </button>
        </footer>
      )}
    </details>
  );
}

function ContractDialog({
  project,
  contract,
  keepId,
  items: initialItems,
  tasks,
  onClose,
  onSaved,
}: {
  project: Project;
  contract: Contract | null;
  keepId?: string;
  items: ContractItem[];
  tasks: WbsTask[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const d10 = (v?: string) => (v ? v.slice(0, 10) : "");
  const [f, setF] = useState({
    contractNo: contract?.contractNo || "",
    contractName: contract?.contractName || project.name || "Hợp đồng dự án",
    customerName: contract?.customerName || project.investor || "",
    signedDate: d10(contract?.signedDate),
    effectiveDate: d10(contract?.effectiveDate || project.startDate),
    endDate: d10(contract?.endDate || project.endDate),
    contractValue: Number(contract?.contractValue || 0),
    status: contract?.status || "active",
    note: contract?.note || "",
  });
  const [items, setItems] = useState<ContractItem[]>(initialItems);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: k === "contractValue" ? Number(e.target.value) : e.target.value });
  const setItem = (i: number, patch: Partial<ContractItem>) => setItems((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const official = tasks.filter((t) => String(t.taskKind || "normal") !== "external");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      // "Tạo mẫu từ WBS" vẫn lưu vào hợp đồng đang có (giữ id) — chỉ thay danh sách hạng mục.
      const id = contract?.id || keepId || "";
      await api.saveContract(project.id, { id, ...f, items: itemsPayload(items) }, id || undefined);
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được hợp đồng");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form ct-dialog" onSubmit={save}>
        <header>
          <div>
            <small>{project.name}</small>
            <h2>Thông tin hợp đồng</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="st-grid">
          <label className="cr-field">
            <span>Số HĐ</span>
            <input value={f.contractNo} onChange={set("contractNo")} />
          </label>
          <label className="cr-field st-wide-2">
            <span>Tên HĐ</span>
            <input value={f.contractName} onChange={set("contractName")} />
          </label>
          <label className="cr-field st-wide-2">
            <span>Khách hàng</span>
            <input value={f.customerName} onChange={set("customerName")} />
          </label>
          <label className="cr-field">
            <span>Trạng thái</span>
            <select value={f.status} onChange={set("status")}>
              {Object.entries(CONTRACT_STATUS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="cr-field">
            <span>Ngày ký</span>
            <input type="date" value={f.signedDate} onChange={set("signedDate")} />
          </label>
          <label className="cr-field">
            <span>Hiệu lực từ</span>
            <input type="date" value={f.effectiveDate} onChange={set("effectiveDate")} />
          </label>
          <label className="cr-field">
            <span>Đến</span>
            <input type="date" value={f.endDate} onChange={set("endDate")} />
          </label>
          <label className="cr-field">
            <span>Giá trị (VND)</span>
            <input type="number" min="0" value={f.contractValue || ""} onChange={set("contractValue")} />
          </label>
          <label className="cr-field st-wide-2">
            <span>Ghi chú</span>
            <input value={f.note} onChange={set("note")} />
          </label>
        </div>
        <h3 className="eq-h">Hạng mục ({items.length})</h3>
        <div className="cr-table-wrap">
          <table className="cr-table ct-edit">
            <thead>
              <tr>
                <th>Mã</th>
                <th>Hạng mục</th>
                <th>Đơn vị</th>
                <th>KL HĐ</th>
                <th>Gắn WBS</th>
                <th>Ghi chú</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((i, k) => (
                <tr key={k}>
                  <td>
                    <input value={i.itemCode} onChange={(e) => setItem(k, { itemCode: e.target.value })} />
                  </td>
                  <td>
                    <input value={i.itemName} onChange={(e) => setItem(k, { itemName: e.target.value })} />
                  </td>
                  <td>
                    <input value={i.unit} onChange={(e) => setItem(k, { unit: e.target.value })} />
                  </td>
                  <td>
                    <input type="number" min="0" step="0.01" value={i.contractQuantity} onChange={(e) => setItem(k, { contractQuantity: Number(e.target.value) })} />
                  </td>
                  <td>
                    {i.linkedWbsRules?.length ? (
                      <span className="cr-chip">{i.linkedTaskName || "Quy đổi WBS"}</span>
                    ) : (
                      <select value={i.linkedTaskId} onChange={(e) => setItem(k, { linkedTaskId: e.target.value })}>
                        <option value="">Chưa gắn</option>
                        {official.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.workType || t.workContent}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td>
                    <input value={i.note || ""} onChange={(e) => setItem(k, { note: e.target.value })} />
                  </td>
                  <td>
                    <button type="button" className="cr-remove" onClick={() => setItems((list) => list.filter((_, j) => j !== k))}>
                      Bỏ
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button
          type="button"
          className="cr-btn small ghost"
          onClick={() => setItems((list) => [...list, { itemCode: `HD-${String(list.length + 1).padStart(2, "0")}`, itemName: "", unit: "", contractQuantity: 0, linkedTaskId: "" }])}
        >
          ＋ Thêm hạng mục
        </button>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn" disabled={busy}>
            {busy ? "Đang lưu…" : "Lưu hợp đồng"}
          </button>
        </footer>
      </form>
    </div>
  );
}

function AppendixDialog({ project, contractId, appendix, onClose, onSaved }: { project: Project; contractId: string; appendix: ContractAppendix | null; onClose: () => void; onSaved: () => void }) {
  const d10 = (v?: string) => (v ? v.slice(0, 10) : "");
  const [f, setF] = useState({
    appendixNo: appendix?.appendixNo || "",
    appendixName: appendix?.appendixName || "Phụ lục hợp đồng",
    signedDate: d10(appendix?.signedDate),
    effectiveDate: d10(appendix?.effectiveDate),
    valueDelta: Number(appendix?.valueDelta || 0),
    quantityDelta: Number(appendix?.quantityDelta || 0),
    status: appendix?.status || "active",
    note: appendix?.note || "",
  });
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: k === "valueDelta" || k === "quantityDelta" ? Number(e.target.value) : e.target.value });
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.saveContractAppendix(project.id, { id: appendix?.id || "", contractId, ...f }, appendix?.id);
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được phụ lục");
    }
  }
  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form" onSubmit={save}>
        <header>
          <div>
            <small>{project.name}</small>
            <h2>{appendix ? "Sửa phụ lục" : "Thêm phụ lục hợp đồng"}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="st-grid">
          <label className="cr-field">
            <span>Số phụ lục</span>
            <input value={f.appendixNo} onChange={set("appendixNo")} />
          </label>
          <label className="cr-field st-wide-2">
            <span>Tên phụ lục</span>
            <input value={f.appendixName} onChange={set("appendixName")} />
          </label>
          <label className="cr-field">
            <span>Ngày ký</span>
            <input type="date" value={f.signedDate} onChange={set("signedDate")} />
          </label>
          <label className="cr-field">
            <span>Hiệu lực</span>
            <input type="date" value={f.effectiveDate} onChange={set("effectiveDate")} />
          </label>
          <label className="cr-field">
            <span>Trạng thái</span>
            <select value={f.status} onChange={set("status")}>
              <option value="active">Đang hiệu lực</option>
              <option value="draft">Nháp</option>
              <option value="completed">Hoàn thành</option>
            </select>
          </label>
          <label className="cr-field">
            <span>Giá trị +/− (VND)</span>
            <input type="number" value={f.valueDelta} onChange={set("valueDelta")} />
          </label>
          <label className="cr-field">
            <span>Khối lượng +/−</span>
            <input type="number" value={f.quantityDelta} onChange={set("quantityDelta")} />
          </label>
          <label className="cr-field st-wide">
            <span>Ghi chú</span>
            <input value={f.note} onChange={set("note")} />
          </label>
        </div>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn">Lưu phụ lục</button>
        </footer>
      </form>
    </div>
  );
}

function WeeklyReview({
  project,
  contract,
  items,
  canWrite,
  onSaved,
  onError,
}: {
  project: Project;
  contract: Contract | null;
  items: ContractItem[];
  canWrite: boolean;
  onSaved: () => void;
  onError: (m: string) => void;
}) {
  const week = weekRange();
  const [f, setF] = useState({ weekStart: week.start, weekEnd: week.end, reviewStatus: "draft", summaryNote: "", riskNote: "", nextAction: "" });
  const [rows, setRows] = useState(() => reviewRows(items));
  useEffect(() => setRows(reviewRows(items)), [items]);
  const setRow = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((list) => list.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function save() {
    if (!contract?.id) return onError("Cần lưu thông tin HĐ (tab Thông tin HĐ) trước khi rà soát tuần.");
    try {
      await api.saveContractReview(project.id, {
        contractId: contract.id,
        ...f,
        items: rows
          .filter((r) => r.itemId)
          .map((r) => ({
            contractItemId: r.itemId,
            linkedTaskId: r.linkedTaskId,
            plannedQuantity: r.planned,
            confirmedWbsQuantity: r.confirmed,
            pmCompletedQuantity: r.pm,
            pmCompletedPercent: r.percent,
            note: r.note,
          })),
      });
      onSaved();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Không lưu được rà soát");
    }
  }

  return (
    <>
      <div className="cf-card">
        <header>
          <h3>Rà soát khối lượng hợp đồng tuần này</h3>
        </header>
        <div className="st-grid">
          <label className="cr-field">
            <span>Từ ngày</span>
            <input type="date" value={f.weekStart} onChange={(e) => setF({ ...f, weekStart: e.target.value })} disabled={!canWrite} />
          </label>
          <label className="cr-field">
            <span>Đến ngày</span>
            <input type="date" value={f.weekEnd} onChange={(e) => setF({ ...f, weekEnd: e.target.value })} disabled={!canWrite} />
          </label>
          <label className="cr-field">
            <span>Trạng thái</span>
            <select value={f.reviewStatus} onChange={(e) => setF({ ...f, reviewStatus: e.target.value })} disabled={!canWrite}>
              {Object.entries(REVIEW_STATUS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="cr-table-wrap">
          <table className="cr-table ct-edit">
            <thead>
              <tr>
                <th>Mã</th>
                <th>Hạng mục</th>
                <th>KL HĐ</th>
                <th>Confirmed</th>
                <th>PM hoàn thành</th>
                <th>%</th>
                <th>Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7}>Chưa có hạng mục HĐ. Mở Thông tin HĐ để tạo hợp đồng/hạng mục trước.</td>
                </tr>
              )}
              {rows.map((r, i) => (
                <tr key={r.itemId || i}>
                  <td>{r.code}</td>
                  <td>{r.name}</td>
                  <td>{num(r.planned)}</td>
                  <td>{num(r.confirmed)}</td>
                  <td>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={r.pm}
                      disabled={!canWrite}
                      onChange={(e) => {
                        const pm = Number(e.target.value);
                        setRow(i, { pm, percent: r.planned ? Math.round((pm / r.planned) * 10000) / 100 : 0 });
                      }}
                    />
                  </td>
                  <td>
                    <input type="number" min="0" max="100" step="0.01" value={r.percent} disabled={!canWrite} onChange={(e) => setRow(i, { percent: Number(e.target.value) })} />
                  </td>
                  <td>
                    <input value={r.note} disabled={!canWrite} onChange={(e) => setRow(i, { note: e.target.value })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="st-grid">
          <label className="cr-field st-wide">
            <span>Tóm tắt tuần</span>
            <input value={f.summaryNote} onChange={(e) => setF({ ...f, summaryNote: e.target.value })} disabled={!canWrite} />
          </label>
          <label className="cr-field st-wide-2">
            <span>Rủi ro</span>
            <input value={f.riskNote} onChange={(e) => setF({ ...f, riskNote: e.target.value })} disabled={!canWrite} />
          </label>
          <label className="cr-field">
            <span>Việc tiếp theo</span>
            <input value={f.nextAction} onChange={(e) => setF({ ...f, nextAction: e.target.value })} disabled={!canWrite} />
          </label>
        </div>
        {canWrite && (
          <footer className="cr-foot">
            <button type="button" className="cr-btn" onClick={() => void save()}>
              Lưu rà soát tuần
            </button>
          </footer>
        )}
      </div>
      <div className="cf-card">
        <header>
          <h3>Lịch sử rà soát</h3>
        </header>
        <ul className="cf-list">
          {(contract?.reviews || []).length === 0 && <li className="cf-ok">Chưa có rà soát tuần.</li>}
          {(contract?.reviews || []).slice(0, 8).map((r) => (
            <li key={r.id}>
              <span>
                <b>
                  {vnDate(r.weekStart)} → {vnDate(r.weekEnd)}
                </b>
                <small>{r.summaryNote || "Không có ghi chú"}</small>
              </span>
              <em>{REVIEW_STATUS[r.reviewStatus] || r.reviewStatus}</em>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
