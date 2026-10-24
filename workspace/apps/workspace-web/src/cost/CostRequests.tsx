import React, { useCallback, useEffect, useMemo, useState } from "react";
import { api, downloadFile, type Bootstrap, type Project, type StaffMember } from "../api";
import { exportWorkbook, safeFileName, sheet } from "../export";
import { FileViewer, type ViewerFile } from "../chat/FileViewer";
import {
  KIND_LABEL,
  TRAVEL_TYPE_LABEL,
  TRAVEL_TYPE_SHORT,
  canCreate,
  currentMonth,
  fromRecord,
  linesMissingEvidence,
  linesTotal,
  money,
  paymentExportRows,
  paymentZipName,
  permissions,
  rejectStage,
  requestTitle,
  statusLabel,
  statusTone,
  travelLine,
  travelRange,
  type CostAccess,
  type CostActor,
  type CostKind,
  type CostRequest,
  type EvidenceFile,
  type PaymentLine,
  type TravelLine,
  type TravelType,
} from "./requests";
import "./cost.css";
import { EstimatePickerRow, initialPicks, useEstimateContext, withEstimate } from "./EstimatePicker";
import { assignEstimates, type CostLine, type EstimatePick } from "./model";

const MAX_FILE = 10 * 1024 * 1024;
const today = () => new Date().toISOString().slice(0, 10);
const vnDate = (d?: string) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");

export function costActor(boot: Bootstrap): CostActor {
  return {
    role: boot.actor.role,
    username: boot.actor.username,
    employeeCode: boot.actor.employeeCode,
    name: boot.actor.name,
  };
}

// ---------- Tab Chi phí của hub dự án: đề nghị thanh toán + công tác phí ----------
// `month` có khi nằm trong bảng Chi phí (tháng do bảng chọn); `onChanged` báo bảng tổng hợp tải lại.
export function CostRequestsSection({ project, boot, month: fixedMonth, onChanged }: { project: Project; boot: Bootstrap; month?: string; onChanged?: () => void }) {
  const actor = costActor(boot);
  const access: CostAccess = project.access;
  const [items, setItems] = useState<CostRequest[]>();
  const [error, setError] = useState("");
  const [ownMonth, setMonth] = useState(currentMonth());
  const month = fixedMonth ?? ownMonth;
  const [kind, setKind] = useState<"" | CostKind>("");
  const [editing, setEditing] = useState<{
    kind: CostKind;
    request?: CostRequest;
  }>();
  const [openId, setOpenId] = useState("");
  const [exporting, setExporting] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [payments, travel] = await Promise.all([api.costRequests(project.id, "payments"), api.costRequests(project.id, "leader")]);
      setItems([...payments.map((r) => fromRecord(r, "payments")), ...travel.map((r) => fromRecord(r, "leader"))]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được đề nghị chi phí");
    }
  }, [project.id]);
  useEffect(() => {
    void load();
  }, [load]);
  const refresh = () => {
    void load();
    onChanged?.();
  };

  const months = useMemo(() => [...new Set([currentMonth(), ...(items || []).map((i) => i.month).filter(Boolean)])].sort().reverse(), [items]);
  const shown = (items || [])
    .filter((i) => (!month || i.month === month) && (!kind || i.kind === kind))
    .sort((a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")));
  const opened = items?.find((i) => i.id === openId);
  const total = linesTotal(shown);
  const creatable = canCreate(actor, access);
  const projectLabel = safeFileName(project.name || project.id || "du-an");

  async function runExport(what: "excel" | "zip") {
    setExporting(what);
    setError("");
    try {
      if (what === "excel") {
        const { summaryHeader, detailHeader, summaryRows, detailRows } = paymentExportRows(items || []);
        await exportWorkbook(project.id, `thanh-toan-${projectLabel}`, [
          sheet("Thanh toán", summaryHeader, summaryRows),
          sheet("Chi tiết thanh toán", detailHeader, detailRows),
        ]);
      } else {
        await downloadFile(`/api/projects/${project.id}/payment-export-zip`, paymentZipName(projectLabel));
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không xuất được tệp");
    } finally {
      setExporting("");
    }
  }

  return (
    <section className="cr-page">
      <header className="cr-head">
        <div className="cr-filters">
          {fixedMonth === undefined && (
            <label>
              <span>Tháng</span>
              <select value={month} onChange={(e) => setMonth(e.target.value)}>
                <option value="">Tất cả</option>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {m.split("-").reverse().join("/")}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="cr-chips" role="tablist" aria-label="Loại đề nghị">
            {(["", "payments", "leader"] as const).map((k) => (
              <button key={k || "all"} type="button" role="tab" aria-selected={kind === k} className={kind === k ? "is-on" : ""} onClick={() => setKind(k)}>
                {k ? KIND_LABEL[k] : "Tất cả"}
              </button>
            ))}
          </div>
        </div>
        <div className="cr-actions">
          <button type="button" className="cr-btn ghost" disabled={!items || !!exporting} title="Toàn bộ đề nghị thanh toán bạn xem được, mọi tháng" onClick={() => void runExport("excel")}>
            {exporting === "excel" ? "Đang xuất…" : "⤓ Excel thanh toán"}
          </button>
          <button
            type="button"
            className="cr-btn ghost"
            disabled={!!exporting}
            title="Dự toán + chi phí từng tháng + hóa đơn/chứng từ, từ đầu dự án đến tháng hiện tại"
            onClick={() => void runExport("zip")}
          >
            {exporting === "zip" ? "Đang tạo ZIP…" : "⤓ ZIP toàn kỳ"}
          </button>
        </div>
        {creatable && (
          <div className="cr-actions">
            <button type="button" className="cr-btn" onClick={() => setEditing({ kind: "payments" })}>
              ＋ Đề nghị thanh toán
            </button>
            <button type="button" className="cr-btn ghost" onClick={() => setEditing({ kind: "leader" })}>
              ＋ Công tác phí
            </button>
          </div>
        )}
      </header>
      {error && <output className="cr-error">{error}</output>}
      {!items && !error && <p className="cr-muted">Đang tải…</p>}
      {items && (
        <p className="cr-muted">
          {shown.length} hồ sơ · tổng {money(total)}
          {!["project-admin", "department-leadership"].includes(actor.role) && access.role !== "manager" && " · bạn chỉ thấy hồ sơ do mình lập"}
        </p>
      )}
      {items && !shown.length && <p className="cr-empty">Chưa có đề nghị nào trong tháng này.</p>}
      <ul className="cr-list">
        {shown.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => setOpenId(item.id)}>
              <span className={`cr-kind kind-${item.kind}`}>{item.kind === "payments" ? "Thanh toán" : "Công tác"}</span>
              <span className="cr-main">
                <b>{requestTitle(item)}</b>
                <small>
                  {item.createdByName || "—"} · {item.lines.length} dòng
                  {item.kind === "leader" && item.fromDate ? ` · ${vnDate(item.fromDate)} – ${vnDate(item.toDate)}` : ""}
                </small>
                {item.status === "rejected" && item.rejectReason && <small className="cr-reject">Lý do trả lại: {item.rejectReason}</small>}
              </span>
              <span className="cr-amount">{money(item.amount)}</span>
              <span className={`cr-status tone-${statusTone(item.status)}`}>{statusLabel(item)}</span>
            </button>
          </li>
        ))}
      </ul>
      {editing && (
        <RequestEditor
          project={project}
          kind={editing.kind}
          request={editing.request}
          month={month || currentMonth()}
          actor={actor}
          access={access}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            refresh();
          }}
        />
      )}
      {opened && !editing && (
        <RequestDetail
          request={opened}
          projectId={project.id}
          actor={actor}
          access={access}
          onClose={() => setOpenId("")}
          onChanged={refresh}
          onEdit={() => setEditing({ kind: opened.kind, request: opened })}
        />
      )}
    </section>
  );
}

// ---------- Chi tiết + duyệt (dùng cả ở tab Chi phí lẫn màn Phê duyệt) ----------
export function RequestDetail({
  request,
  projectId,
  actor,
  access,
  onClose,
  onChanged,
  onEdit,
}: {
  request: CostRequest;
  projectId: string;
  actor: CostActor;
  access: CostAccess;
  onClose: () => void;
  onChanged: (removed?: boolean) => void;
  onEdit?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [rejecting, setRejecting] = useState<"" | "reject" | "delete">("");
  const [reason, setReason] = useState("");
  const [viewer, setViewer] = useState<ViewerFile>();
  const can = permissions(request, actor, access);
  const stage = can.adminReview ? "admin" : can.pmReview ? "pm" : "";
  const action = stage === "admin" ? "admin-review" : "pm-review";

  async function run(fn: () => Promise<unknown>, removed = false) {
    setBusy(true);
    setError("");
    try {
      await fn();
      onChanged(removed);
      if (removed) onClose();
    } catch (reason_) {
      setError(reason_ instanceof Error ? reason_.message : "Thao tác thất bại");
    } finally {
      setBusy(false);
    }
  }
  // Bước Admin: mỗi dòng phải gán mục dự toán (âm ngân sách thì bắt buộc giải trình) như QLDA.
  const estimate = useEstimateContext(projectId, stage === "admin");
  const [picks, setPicks] = useState<EstimatePick[]>(() => initialPicks(request.lines as CostLine[]));
  useEffect(() => setPicks(initialPicks(request.lines as CostLine[])), [request]);
  const lines = request.lines as CostLine[];
  const spent = useMemo(() => estimate.spent(request.id), [estimate, request.id]);
  const isDone = (line: CostLine) => Boolean(line.adminApproved) || request.status === "approved";
  const assignments = assignEstimates(lines, picks, estimate.options, spent, isDone);
  const approveAll = () => {
    if (stage !== "admin")
      return run(() =>
        api.costRequestAction(projectId, request.kind, request.id, action, {
          decision: "approve",
        }),
      );
    const failed = assignments.find((a) => !isDone(lines[a.index]) && a.error);
    if (failed) return setError(failed.error);
    const next = lines.map((line, index) => (isDone(line) ? line : withEstimate(line, assignments[index])));
    return run(() =>
      api.costRequestAction(projectId, request.kind, request.id, action, {
        decision: "approve",
        lines: next,
      }),
    );
  };
  const approveLine = (lineIndex: number) => {
    if (stage !== "admin") {
      return run(() =>
        api.costRequestAction(projectId, request.kind, request.id, action, {
          decision: "approve",
          lineIndex,
          line: request.lines[lineIndex],
        }),
      );
    }
    // Duyệt lẻ: chỉ tính dòng này cùng các dòng Admin đã duyệt trước đó (approvePaymentApprovalLine).
    const only = picks.map((p, i) => (i === lineIndex ? p : { estimateRowId: "", explanation: "" }));
    const one = assignEstimates(lines, only, estimate.options, spent, (line) => Boolean(line.adminApproved))[lineIndex];
    if (one.error) return setError(one.error);
    return run(() =>
      api.costRequestAction(projectId, request.kind, request.id, action, {
        decision: "approve",
        lineIndex,
        line: withEstimate(lines[lineIndex], one),
      }),
    );
  };
  const pickerRow = (index: number, colSpan: number) =>
    stage === "admin" && !isDone(lines[index]) ? (
      <tr className="cr-estimate" key={`e${index}`}>
        <td colSpan={colSpan}>
          {estimate.ready ? (
            <EstimatePickerRow
              ctx={estimate}
              pick={picks[index] || { estimateRowId: "", explanation: "" }}
              remaining={assignments[index]?.remainingAfterApproval || 0}
              onChange={(pick) => setPicks((all) => all.map((p, i) => (i === index ? pick : p)))}
            />
          ) : (
            <small className="cr-muted">{estimate.error || "Đang tải dự toán…"}</small>
          )}
        </td>
      </tr>
    ) : null;
  const submit = () => run(() => api.costRequestAction(projectId, request.kind, request.id, "submit"));
  function confirmReason() {
    if (!reason.trim()) return setError("Cần nhập lý do.");
    if (rejecting === "delete") void run(() => api.deleteCostRequest(projectId, request.kind, request.id, reason.trim()), true);
    else
      void run(() =>
        api.costRequestAction(projectId, request.kind, request.id, action, {
          decision: "reject",
          reason: reason.trim(),
        }),
      );
    setRejecting("");
    setReason("");
  }
  const lineApproved = (line: { pmApproved?: boolean; adminApproved?: boolean }) => (stage === "admin" ? line.adminApproved : line.pmApproved);

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div className="cr-dialog" role="dialog" aria-label={requestTitle(request)} onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <small>
              {KIND_LABEL[request.kind]}
              {request.projectName ? ` · ${request.projectName}` : ""} · tháng {request.month.split("-").reverse().join("/")}
            </small>
            <h2>{requestTitle(request)}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="cr-facts">
          <span className={`cr-status tone-${statusTone(request.status)}`}>{statusLabel(request)}</span>
          <span>Người lập: {request.createdByName || "—"}</span>
          {request.pmApprovedByName && <span>PM duyệt: {request.pmApprovedByName}</span>}
          {request.approvedByName && <span>Admin duyệt: {request.approvedByName}</span>}
          <b>{money(request.amount)}</b>
        </div>
        {request.status === "rejected" && (
          <p className="cr-reject">
            {rejectStage(request) === "admin" ? "Admin" : "PM"} trả lại
            {request.rejectedByName ? ` (${request.rejectedByName})` : ""}: {request.rejectReason || "—"}
          </p>
        )}
        {request.note && <p className="cr-muted">Ghi chú: {request.note}</p>}

        <div className="cr-table-wrap">
          <table className="cr-table">
            <thead>
              {request.kind === "payments" ? (
                <tr>
                  <th>#</th>
                  <th>Nội dung</th>
                  <th>SL</th>
                  <th>Đơn giá</th>
                  <th>Thành tiền</th>
                  <th>Chứng từ</th>
                  <th>Duyệt</th>
                </tr>
              ) : (
                <tr>
                  <th>#</th>
                  <th>Từ ngày</th>
                  <th>Đến ngày</th>
                  <th>Số ngày</th>
                  <th>Mức</th>
                  <th>Thành tiền</th>
                  <th>Duyệt</th>
                </tr>
              )}
            </thead>
            <tbody>
              {request.lines.map((raw, index) => {
                const approval = (
                  <td className="cr-approval">
                    {raw.pmApproved && <span title={raw.pmApprovedByName}>PM ✓</span>}
                    {raw.adminApproved && <span title={raw.adminApprovedByName}>Admin ✓</span>}
                    {stage && !lineApproved(raw) && (
                      <button type="button" className="cr-btn small ghost" disabled={busy} onClick={() => void approveLine(index)}>
                        Duyệt dòng
                      </button>
                    )}
                  </td>
                );
                if (request.kind === "payments") {
                  const line = raw as PaymentLine;
                  return (
                    <React.Fragment key={index}>
                      <tr>
                        <td>{index + 1}</td>
                        <td>
                          {line.description}
                          {line.note && <small>{line.note}</small>}
                        </td>
                        <td>{line.quantity}</td>
                        <td>{money(line.unitPrice)}</td>
                        <td>{money(line.amount)}</td>
                        <td>
                          {(line.evidence || []).map((f) => (
                            <button key={f.id} type="button" className="cr-file" onClick={() => setViewer({ ...f, source: "project" })}>
                              📎 {f.name}
                            </button>
                          ))}
                          {!line.evidence?.length && <small className="cr-reject">Thiếu</small>}
                        </td>
                        {approval}
                      </tr>
                      {pickerRow(index, 7)}
                    </React.Fragment>
                  );
                }
                const line = raw as TravelLine;
                return (
                  <React.Fragment key={index}>
                    <tr>
                      <td>{index + 1}</td>
                      <td>{vnDate(line.fromDate)}</td>
                      <td>{vnDate(line.toDate)}</td>
                      <td>{line.days}</td>
                      <td>{TRAVEL_TYPE_SHORT[line.type] || line.type}</td>
                      <td>{money(line.amount)}</td>
                      {approval}
                    </tr>
                    {pickerRow(index, 7)}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {error && <output className="cr-error">{error}</output>}
        {rejecting ? (
          <div className="cr-reason">
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={rejecting === "delete" ? "Lý do xóa hồ sơ" : "Lý do trả lại (người lập sẽ thấy)"}
              rows={2}
              autoFocus
            />
            <div>
              <button type="button" className="cr-btn ghost" onClick={() => setRejecting("")}>
                Hủy
              </button>
              <button type="button" className="cr-btn danger" disabled={busy} onClick={confirmReason}>
                {rejecting === "delete" ? "Xóa hồ sơ" : "Trả lại"}
              </button>
            </div>
          </div>
        ) : (
          <footer className="cr-foot">
            {can.remove && (
              <button type="button" className="cr-btn ghost danger-text" onClick={() => setRejecting("delete")}>
                Xóa
              </button>
            )}
            {can.edit && onEdit && (
              <button type="button" className="cr-btn ghost" onClick={onEdit}>
                Sửa
              </button>
            )}
            {can.submit && (
              <button type="button" className="cr-btn" disabled={busy} onClick={() => void submit()}>
                Gửi duyệt
              </button>
            )}
            {stage && (
              <>
                <button type="button" className="cr-btn ghost danger-text" onClick={() => setRejecting("reject")}>
                  Trả lại
                </button>
                <button type="button" className="cr-btn" disabled={busy} onClick={() => void approveAll()}>
                  {stage === "admin" ? "Admin duyệt toàn bộ" : request.status === "rejected" ? "Duyệt lại, gửi Admin" : "PM duyệt toàn bộ"}
                </button>
              </>
            )}
          </footer>
        )}
        {viewer && <FileViewer file={viewer} onClose={() => setViewer(undefined)} />}
      </div>
    </div>
  );
}

// ---------- Lập / sửa hồ sơ ----------
type PaymentDraft = Omit<PaymentLine, "amount"> & { files: File[] };
const emptyPayment = (): PaymentDraft => ({
  description: "",
  quantity: 1,
  unitPrice: 0,
  note: "",
  evidence: [],
  files: [],
});

function RequestEditor({
  project,
  kind,
  request,
  month,
  actor,
  access,
  onClose,
  onSaved,
}: {
  project: Project;
  kind: CostKind;
  request?: CostRequest;
  month: string;
  actor: CostActor;
  access: CostAccess;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(request?.title || "");
  const [note, setNote] = useState(request?.note || "");
  const [payLines, setPayLines] = useState<PaymentDraft[]>(() =>
    kind === "payments" && request?.lines.length
      ? (request.lines as PaymentLine[]).map((l) => ({
          ...l,
          evidence: l.evidence || [],
          files: [],
        }))
      : [emptyPayment()],
  );
  const [travelLines, setTravelLines] = useState<{ fromDate: string; toDate: string; type: TravelType }[]>(() =>
    kind === "leader" && request?.lines.length
      ? (request.lines as TravelLine[]).map((l) => ({
          fromDate: l.fromDate,
          toDate: l.toDate,
          type: l.type,
        }))
      : [{ fromDate: today(), toDate: today(), type: "stay" }],
  );
  const [participant, setParticipant] = useState(request?.leaderId || "");
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (kind === "leader")
      api
        .projectStaff(project.id)
        .then(setStaff)
        .catch(() => setStaff([]));
  }, [kind, project.id]);

  // Người tham gia: PM, Leader dự án và nhân sự chính thức (không phải CTV), như QLDA.
  const participants = useMemo(() => {
    const seen = new Set<string>();
    const list: { value: string; label: string; name: string }[] = [];
    const add = (value: string, label: string, name: string) => {
      const key = name.trim().toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      list.push({ value, label, name });
    };
    for (const person of [project.manager, project.leader].filter(Boolean)) {
      const name = person.replace(/\s*\([^)]*\)\s*$/, "").trim();
      add(person, person, name);
    }
    for (const s of staff) {
      const ctv = s.employeeCode?.toUpperCase().startsWith("CTV") || [s.employeeType, s.role].some((v) => String(v || "").toUpperCase() === "CTV");
      if (ctv || !s.isActive) continue;
      add(s.employeeCode || s.fullName, `${s.fullName}${s.employeeCode ? ` (${s.employeeCode})` : ""}`, s.fullName);
    }
    return list;
  }, [project.manager, project.leader, staff]);

  const travel = travelLines.map((l) => travelLine(l.fromDate, l.toDate, l.type));
  const payAmounts = payLines.map((l) => Number(l.quantity || 0) * Number(l.unitPrice || 0));
  const total = kind === "payments" ? payAmounts.reduce((a, b) => a + b, 0) : linesTotal(travel);

  async function save(send: boolean) {
    setError("");
    setBusy(true);
    try {
      let payload: Record<string, unknown>;
      if (kind === "payments") {
        if (!title.trim()) throw new Error("Nhập tiêu đề thanh toán.");
        const used = payLines.filter((l) => l.description.trim() || l.unitPrice > 0 || l.evidence.length || l.files.length);
        if (!used.length) throw new Error("Nhập ít nhất một dòng chi tiết.");
        // Tải chứng từ tuần tự (giống QLDA) để lỗi ở tệp nào báo đúng tệp đó.
        const lines: PaymentLine[] = [];
        for (const l of used) {
          const uploaded: EvidenceFile[] = [];
          for (const file of l.files) {
            if (file.size > MAX_FILE) throw new Error(`Tệp ${file.name} vượt quá 10MB.`);
            try {
              const saved = await api.uploadProjectFile(project.id, file, "payment");
              // Giữ nguyên bản ghi tệp server trả về (như QLDA), không kèm base64.
              uploaded.push({
                ...saved,
                name: saved.name || file.name,
                dataUrl: undefined,
              } as EvidenceFile);
            } catch (reason) {
              throw new Error(`Không tải lên được chứng từ ${file.name}: ${reason instanceof Error ? reason.message : ""}`);
            }
          }
          const { files: _files, ...rest } = l;
          void _files;
          lines.push({
            ...rest,
            quantity: Number(l.quantity || 0),
            unitPrice: Number(l.unitPrice || 0),
            amount: Number(l.quantity || 0) * Number(l.unitPrice || 0),
            evidence: [...l.evidence, ...uploaded],
          });
        }
        if (send) {
          const missing = linesMissingEvidence(lines);
          if (missing.length) throw new Error(`Thiếu chứng từ ở dòng: ${missing.join(", ")}. Có thể lưu nháp rồi bổ sung sau.`);
        }
        payload = {
          month: request?.month || month,
          title: title.trim(),
          description: title.trim(),
          lines,
          amount: linesTotal(lines),
          evidence: lines.flatMap((l) => l.evidence),
          note: lines
            .map((l) => l.note)
            .filter(Boolean)
            .join("; "),
        };
      } else {
        const lines = travel.filter((l) => l.fromDate && l.toDate && l.days > 0);
        if (!lines.length) throw new Error("Nhập ít nhất một dòng công tác phí hợp lệ (đến ngày ≥ từ ngày).");
        const person = participants.find((p) => p.value === participant);
        if (!person && !request?.leaderName) throw new Error("Chọn người đi công tác.");
        payload = {
          month: request?.month || month,
          ...travelRange(lines),
          lines,
          leaderId: person?.value || request?.leaderId || "",
          leaderName: person?.name || request?.leaderName || "",
          note: note.trim(),
        };
      }
      const saved = await api.saveCostRequest(project.id, kind, payload, request?.id);
      const status = (saved as { status?: string }).status || request?.status || "draft";
      if (send && ["draft", "rejected"].includes(status)) await api.costRequestAction(project.id, kind, saved.id, "submit");
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được");
    } finally {
      setBusy(false);
    }
  }

  const canSend = !request || permissions(request, actor, access).submit;
  const updatePay = (i: number, patch: Partial<PaymentDraft>) => setPayLines((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const updateTravel = (i: number, patch: Partial<{ fromDate: string; toDate: string; type: TravelType }>) =>
    setTravelLines((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form" onSubmit={(e) => (e.preventDefault(), void save(true))}>
        <header>
          <div>
            <small>{project.name}</small>
            <h2>
              {request ? "Sửa" : "Lập"} {KIND_LABEL[kind].toLowerCase()}
            </h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>

        {kind === "payments" ? (
          <>
            <label className="cr-field">
              <span>Tiêu đề</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Thanh toán chi phí công tác tháng 9" required />
            </label>
            <div className="cr-lines">
              {payLines.map((line, i) => (
                <fieldset key={i} className="cr-line">
                  <legend>Dòng {i + 1}</legend>
                  <input
                    className="cr-wide"
                    value={line.description}
                    onChange={(e) => updatePay(i, { description: e.target.value })}
                    placeholder="Nội dung chi"
                  />
                  <label>
                    <span>SL</span>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      inputMode="decimal"
                      value={line.quantity}
                      onChange={(e) => updatePay(i, { quantity: Number(e.target.value) })}
                    />
                  </label>
                  <label>
                    <span>Đơn giá</span>
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      inputMode="numeric"
                      value={line.unitPrice || ""}
                      onChange={(e) => updatePay(i, { unitPrice: Number(e.target.value) })}
                    />
                  </label>
                  <b className="cr-line-amount">{money(payAmounts[i])}</b>
                  <input
                    className="cr-wide"
                    value={line.note}
                    onChange={(e) => updatePay(i, { note: e.target.value })}
                    placeholder="Ghi chú (không bắt buộc)"
                  />
                  <div className="cr-wide cr-evidence">
                    {line.evidence.map((f, j) => (
                      <span key={f.id} className="cr-chip">
                        📎 {f.name}
                        <button
                          type="button"
                          aria-label={`Bỏ ${f.name}`}
                          onClick={() =>
                            updatePay(i, {
                              evidence: line.evidence.filter((_, k) => k !== j),
                            })
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    {line.files.map((f, j) => (
                      <span key={`${f.name}-${j}`} className="cr-chip is-new">
                        ⤒ {f.name}
                        <button
                          type="button"
                          aria-label={`Bỏ ${f.name}`}
                          onClick={() =>
                            updatePay(i, {
                              files: line.files.filter((_, k) => k !== j),
                            })
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    <label className="cr-btn small ghost cr-upload">
                      ＋ Chứng từ / chụp ảnh
                      <input
                        type="file"
                        multiple
                        accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx"
                        onChange={(e) => {
                          const files = Array.from(e.target.files || []).slice(0, 6);
                          updatePay(i, { files: [...line.files, ...files] });
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                  {payLines.length > 1 && (
                    <button
                      type="button"
                      className="cr-remove"
                      aria-label={`Xóa dòng ${i + 1}`}
                      onClick={() => setPayLines((rows) => rows.filter((_, j) => j !== i))}
                    >
                      Xóa dòng
                    </button>
                  )}
                </fieldset>
              ))}
            </div>
            <button type="button" className="cr-btn small ghost" onClick={() => setPayLines((rows) => [...rows, emptyPayment()])}>
              ＋ Thêm dòng
            </button>
          </>
        ) : (
          <>
            <label className="cr-field">
              <span>Người đi công tác</span>
              <select value={participant} onChange={(e) => setParticipant(e.target.value)} required={!request?.leaderName}>
                <option value="">{request?.leaderName ? `${request.leaderName} (giữ nguyên)` : "Chọn PM/Leader/nhân sự dự án"}</option>
                {participants.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="cr-lines">
              {travelLines.map((line, i) => (
                <fieldset key={i} className="cr-line">
                  <legend>Đợt {i + 1}</legend>
                  <label>
                    <span>Từ ngày</span>
                    <input type="date" value={line.fromDate} onChange={(e) => updateTravel(i, { fromDate: e.target.value })} required />
                  </label>
                  <label>
                    <span>Đến ngày</span>
                    <input type="date" value={line.toDate} min={line.fromDate} onChange={(e) => updateTravel(i, { toDate: e.target.value })} required />
                  </label>
                  <label className="cr-wide">
                    <span>Mức</span>
                    <select value={line.type} onChange={(e) => updateTravel(i, { type: e.target.value as TravelType })}>
                      <option value="deputy">{TRAVEL_TYPE_LABEL.deputy}</option>
                      <option value="stay">{TRAVEL_TYPE_LABEL.stay}</option>
                      <option value="day">{TRAVEL_TYPE_LABEL.day}</option>
                    </select>
                  </label>
                  <b className="cr-line-amount">
                    {travel[i].days} ngày · {money(travel[i].amount)}
                  </b>
                  {travelLines.length > 1 && (
                    <button type="button" className="cr-remove" onClick={() => setTravelLines((rows) => rows.filter((_, j) => j !== i))}>
                      Xóa đợt
                    </button>
                  )}
                </fieldset>
              ))}
            </div>
            <button
              type="button"
              className="cr-btn small ghost"
              onClick={() => setTravelLines((rows) => [...rows, { fromDate: today(), toDate: today(), type: "stay" }])}
            >
              ＋ Thêm đợt
            </button>
            <label className="cr-field">
              <span>Ghi chú</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          </>
        )}

        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <b>Tổng: {money(total)}</b>
          <button type="button" className="cr-btn ghost" disabled={busy} onClick={() => void save(false)}>
            {request && request.status !== "draft" ? "Lưu thay đổi" : "Lưu nháp"}
          </button>
          {canSend && (
            <button type="submit" className="cr-btn" disabled={busy}>
              {busy ? "Đang lưu…" : "Lưu & gửi duyệt"}
            </button>
          )}
        </footer>
      </form>
    </div>
  );
}
