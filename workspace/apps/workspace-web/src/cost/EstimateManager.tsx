import { useMemo, useState } from "react";
import { confirmAction } from "../ui/dialogs";
import { api, type Project } from "../api";
import { CostModel, money, type CostStore, type EstimateDiffEntry, type EstimateRow, type EstimateType, type EstimateView } from "./model";

// Quản lý dự toán (QLDA: estimateModal). Mở khóa bằng mật khẩu đăng nhập (identity /reauth) như QLDA;
// mọi thao tác ghi chỉ gửi phần dự toán của cost-store (server hợp nhất phần còn lại).
type Step = { kind: "manage" } | { kind: "preview"; rows: EstimateRow[] } | { kind: "diff"; rows: EstimateRow[]; entries: EstimateDiffEntry[] };

const TYPE_LABEL: Record<EstimateType, string> = { pilot: "Pilot", mass_rollout: "Dự toán V" };
const num = (v?: number) => (v ? Number(v).toLocaleString("vi-VN") : "");

export function EstimateManager({
  project,
  store,
  onChanged,
  onClose,
}: {
  project: Project;
  store: CostStore;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const view = useMemo(() => CostModel.materializeEstimateVersions(store), [store]);
  const [unlocked, setUnlocked] = useState(false);
  const [step, setStep] = useState<Step>({ kind: "manage" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  // Thông số của lượt nhập (giữ khi qua lại giữa các bước).
  const hasPilot = view.versions.some((v) => v.estimateType === "pilot");
  const [estimateType, setEstimateType] = useState<EstimateType>(hasPilot ? "mass_rollout" : "pilot");
  // Tên tự gợi ý theo danh sách hiện tại (Pilot / V{n}) cho tới khi người dùng tự gõ; nhập xong thì gợi ý lại.
  const [typedName, setTypedName] = useState<string | null>(null);
  const name = typedName ?? CostModel.suggestEstimateVersionName(estimateType, view);
  const comparable = view.versions.filter((v) => v.estimateType !== "pilot");
  const defaultCompare = comparable.some((v) => v.id === view.activeVersionId) ? view.activeVersionId : comparable[comparable.length - 1]?.id || "";
  const [compareId, setCompareId] = useState<string>(defaultCompare);
  const [paste, setPaste] = useState("");

  async function save(patch: Partial<CostStore>, message: string) {
    setBusy(true);
    setError("");
    try {
      await api.patchCostStore(project.id, patch);
      await onChanged();
      setNotice(message);
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được dự toán");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function preview() {
    setError("");
    setNotice("");
    const rows = CostModel.parseEstimateTsv(paste);
    if (!rows.length)
      return setError("Không đọc được dữ liệu Excel. Copy cả bảng gồm các cột STT, Nội dung chi phí, ĐVT, Số lượng, Đơn giá, Thời gian, Thành tiền, Ghi chú.");
    setStep({ kind: "preview", rows });
  }

  // Bản Pilot không bao giờ đối chiếu/gộp chéo với bản V.
  const effectiveCompare = estimateType !== "pilot" && compareId && view.versions.find((v) => v.id === compareId)?.estimateType !== "pilot" ? compareId : "";

  async function confirmImport(rows: EstimateRow[], mode: "merge" | "separate" | "auto") {
    const invalid = rows.filter((r) => CostModel.validateEstimateRow(r).length).length;
    if (invalid) return setError(`Còn ${invalid} dòng lỗi. Vui lòng sửa trước khi xác nhận nhập dự toán.`);
    const compareRows = effectiveCompare ? view.rows.filter((r) => r.versionId === effectiveCompare) : [];
    if (mode === "auto" && compareRows.length) {
      const entries = CostModel.diffEstimateVersions(compareRows.map(CostModel.normalizeEstimateRow), rows.map(CostModel.normalizeEstimateRow));
      return setStep({ kind: "diff", rows, entries });
    }
    const finalName = name.trim() || CostModel.suggestEstimateVersionName(estimateType, view);
    const result = CostModel.applyEstimateImport(view, rows, {
      estimateType,
      name: finalName,
      mode: mode === "merge" ? "merge" : "separate",
      compareVersionId: effectiveCompare,
    });
    const target = view.versions.find((v) => v.id === effectiveCompare)?.name || "";
    const ok = await save(
      result.patch,
      mode === "merge" ? `Đã gộp ${result.importedCount} dòng vào "${target}".` : `Đã tạo "${finalName}" với ${result.importedCount} dòng dự toán.`,
    );
    if (ok) {
      setPaste("");
      setTypedName(null);
      setStep({ kind: "manage" });
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <div className="cr-dialog em-dialog" role="dialog" aria-label="Quản lý dự toán">
        <header>
          <div>
            <small>{project.name}</small>
            <h2>{step.kind === "manage" ? "Quản lý dự toán" : step.kind === "preview" ? `Xem trước ${step.rows.length} dòng dự toán` : "Đối chiếu dự toán"}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        {notice && <p className="em-notice">{notice}</p>}
        {!unlocked ? (
          <Unlock onUnlocked={() => setUnlocked(true)} />
        ) : step.kind === "manage" ? (
          <>
            <VersionList store={store} view={view} busy={busy} save={save} />
            <section className="em-import">
              <h3>Nhập dự toán từ Excel</h3>
              <div className="em-grid">
                <label className="cr-field">
                  <span>Loại</span>
                  <select
                    value={estimateType}
                    onChange={(e) => {
                      const t = e.target.value as EstimateType;
                      setEstimateType(t);
                      setTypedName(null);
                    }}
                  >
                    <option value="pilot">Pilot</option>
                    <option value="mass_rollout">Dự toán V (triển khai đồng loạt)</option>
                  </select>
                </label>
                <label className="cr-field">
                  <span>Tên phiên bản</span>
                  <input value={name} onChange={(e) => setTypedName(e.target.value)} />
                </label>
                {estimateType !== "pilot" && (
                  <label className="cr-field">
                    <span>Đối chiếu với bản V</span>
                    <select value={compareId} onChange={(e) => setCompareId(e.target.value)}>
                      <option value="">Không so sánh</option>
                      {comparable.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                          {v.id === view.activeVersionId ? " · Đang áp dụng" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <label className="cr-field">
                <span>Dán bảng từ Excel (STT, Nội dung chi phí, ĐVT, Số lượng, Đơn giá, Thời gian, Thành tiền, Ghi chú)</span>
                <textarea rows={6} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Copy vùng bảng dự toán trong Excel rồi dán vào đây" />
              </label>
              <p className="cr-muted">
                Bản V tự có dòng “Chi phí pilot dự án” lấy từ bản Pilot; dòng này dán tay sẽ được bỏ qua.
                {!view.versions.length && " Phiên bản đầu tiên tự thành phiên bản áp dụng."}
              </p>
              <footer className="cr-foot">
                <button type="button" className="cr-btn" disabled={!paste.trim()} onClick={preview}>
                  Xem trước
                </button>
              </footer>
            </section>
            {comparable.length >= 2 && <CompareVersions view={view} />}
          </>
        ) : step.kind === "preview" ? (
          <PreviewTable
            rows={step.rows}
            busy={busy}
            onChange={(rows) => setStep({ kind: "preview", rows })}
            onBack={() => setStep({ kind: "manage" })}
            onConfirm={() => void confirmImport(step.rows, "auto")}
          />
        ) : (
          <DiffTable
            entries={step.entries}
            baseName={view.versions.find((v) => v.id === effectiveCompare)?.name || ""}
            nextName={name}
            busy={busy}
            onCancel={() => setStep({ kind: "preview", rows: step.rows })}
            onChoose={(mode) => void confirmImport(step.rows, mode)}
          />
        )}
        {error && <output className="cr-error">{error}</output>}
      </div>
    </div>
  );
}

function Unlock({ onUnlocked }: { onUnlocked: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!password) return setError("Vui lòng nhập mật khẩu.");
    setBusy(true);
    setError("");
    try {
      await api.reauth(password);
      onUnlocked();
    } catch {
      setError("Mật khẩu không đúng hoặc tài khoản không hợp lệ.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="em-unlock" onSubmit={(e) => (e.preventDefault(), void submit())}>
      <p className="cr-muted">Sửa dự toán ảnh hưởng tới số đã chi/còn lại của dự án. Nhập lại mật khẩu đăng nhập để mở khóa.</p>
      <label className="cr-field">
        <span>Mật khẩu</span>
        <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
      </label>
      {error && <output className="cr-error">{error}</output>}
      <footer className="cr-foot">
        <button type="submit" className="cr-btn" disabled={busy}>
          {busy ? "Đang kiểm tra…" : "Mở khóa"}
        </button>
      </footer>
    </form>
  );
}

function VersionList({
  store,
  view,
  busy,
  save,
}: {
  store: CostStore;
  view: EstimateView;
  busy: boolean;
  save: (patch: Partial<CostStore>, message: string) => Promise<boolean>;
}) {
  const [renaming, setRenaming] = useState<{ id: string; name: string }>();
  if (!view.versions.length) return <p className="cr-empty">Chưa có phiên bản dự toán nào. Dán dữ liệu Excel bên dưới để tạo phiên bản đầu tiên.</p>;

  async function remove(id: string) {
    const version = view.versions.find((v) => v.id === id);
    if (!version) return;
    const removed = view.rows.filter((r) => r.versionId === id).length;
    const remaining = view.versions.filter((v) => v.id !== id);
    const isActive = id === view.activeVersionId;
    const warning =
      isActive && remaining.length
        ? `\n\n"${remaining[0].name}" sẽ trở thành phiên bản đang áp dụng.`
        : isActive
          ? "\n\nĐây là phiên bản cuối cùng — dự toán của dự án sẽ trống."
          : "";
    if (!(await confirmAction(`Xoá phiên bản dự toán "${version.name}" (${removed} dòng)? Toàn bộ dòng dự toán trong phiên bản này sẽ bị xoá.${warning}`, { ok: "Xoá phiên bản", danger: true }))) return;
    void save(CostModel.deleteEstimatePatch(store, view, id), `Đã xoá phiên bản "${version.name}".`);
  }

  return (
    <ul className="em-versions">
      {view.versions.map((v) => {
        const rows = view.rows.filter((r) => r.versionId === v.id);
        const total = CostModel.estimateRowsTotal(CostModel.withPilotCostRow(rows.map(CostModel.normalizeEstimateRow), v.id, view));
        const active = v.id === view.activeVersionId;
        return (
          <li key={v.id} className={active ? "is-active" : ""}>
            <span className="cr-main">
              {renaming?.id === v.id ? (
                <input
                  aria-label="Tên phiên bản"
                  value={renaming.name}
                  autoFocus
                  onChange={(e) => setRenaming({ id: v.id, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setRenaming(undefined);
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  onBlur={() => {
                    const next = renaming.name.trim();
                    setRenaming(undefined);
                    if (next && next !== v.name) void save(CostModel.renameEstimatePatch(view, v.id, next), `Đã đổi tên thành "${next}".`);
                  }}
                />
              ) : (
                <b>
                  {v.name} <span className="cr-kind">{TYPE_LABEL[v.estimateType]}</span>
                  {active && <span className="cr-status tone-ok">Đang áp dụng</span>}
                </b>
              )}
              <small>
                {rows.length} dòng · {money(total)}
              </small>
            </span>
            <span className="cs-row-actions">
              <button
                type="button"
                className="cr-btn small ghost"
                disabled={busy || active}
                onClick={() => void save(CostModel.setActiveEstimatePatch(view, v.id), `Đã đặt "${v.name}" làm phiên bản dự toán áp dụng.`)}
              >
                Đặt áp dụng
              </button>
              <button type="button" className="cr-btn small ghost" disabled={busy} onClick={() => setRenaming({ id: v.id, name: v.name })}>
                Đổi tên
              </button>
              <button type="button" className="cr-btn small ghost danger-text" disabled={busy} onClick={() => remove(v.id)}>
                Xoá
              </button>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const FIELDS: { key: keyof EstimateRow; label: string; numeric?: boolean }[] = [
  { key: "stt", label: "STT" },
  { key: "content", label: "Nội dung chi phí" },
  { key: "unit", label: "ĐVT" },
  { key: "quantity", label: "Số lượng", numeric: true },
  { key: "unitPrice", label: "Đơn giá", numeric: true },
  { key: "days", label: "Ngày", numeric: true },
  { key: "amount", label: "Thành tiền", numeric: true },
  { key: "note", label: "Ghi chú" },
];

// Bấm một dòng để sửa tại chỗ trước khi nhập (QLDA: openEstimatePastePreview).
function PreviewTable({
  rows,
  busy,
  onChange,
  onBack,
  onConfirm,
}: {
  rows: EstimateRow[];
  busy: boolean;
  onChange: (rows: EstimateRow[]) => void;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const [editing, setEditing] = useState(-1);
  const errors = rows.map((r) => CostModel.validateEstimateRow(r));
  const invalid = errors.filter((e) => e.length).length;
  const autoFilled = rows.filter((r) => r.sttAutoFilled).length;
  const update = (index: number, key: keyof EstimateRow, value: string) => {
    const field = FIELDS.find((f) => f.key === key);
    const patch = { [key]: field?.numeric ? Number(value || 0) : value } as Partial<EstimateRow>;
    onChange(
      rows.map((r, i) => (i === index ? CostModel.normalizeEstimateRow({ ...r, ...patch, sttAutoFilled: key === "stt" ? false : r.sttAutoFilled }) : r)),
    );
  };
  return (
    <>
      <p className={autoFilled ? "cr-reject" : "cr-muted"}>
        Có {rows.length} dòng dự toán{invalid ? `, còn ${invalid} dòng cần sửa` : ""}. Bấm vào dòng để sửa.
        {autoFilled > 0 && ` Excel dán vào không có cột STT nên phần mềm đã tự đánh số ${autoFilled} dòng — kiểm tra lại cột STT và tổng cộng.`}
      </p>
      <div className="cr-table-wrap">
        <table className="cr-table cs-estimate em-preview">
          <thead>
            <tr>
              {FIELDS.map((f) => (
                <th key={f.key}>{f.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) =>
              index === editing ? (
                <tr key={row.id} className="is-editing">
                  {FIELDS.map((f) => (
                    <td key={f.key}>
                      <input
                        aria-label={f.label}
                        type={f.numeric ? "number" : "text"}
                        min={f.numeric ? 0 : undefined}
                        step="any"
                        value={f.numeric ? Number(row[f.key] || 0) : String(row[f.key] ?? "")}
                        onChange={(e) => update(index, f.key, e.target.value)}
                        onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && (e.preventDefault(), setEditing(-1))}
                      />
                    </td>
                  ))}
                </tr>
              ) : (
                <tr
                  key={row.id}
                  className={`${row.level === "section" ? "is-section" : ""} depth-${Math.min(row.hierarchyDepth || 0, 4)}${errors[index].length ? " is-invalid" : ""}`}
                  onClick={() => setEditing(index)}
                  title="Bấm để sửa dòng này"
                >
                  <td>
                    {row.stt}
                    <small>{row.level === "section" ? "Nhóm" : `Cấp ${(row.hierarchyDepth || 0) + 1}`}</small>
                  </td>
                  <td>
                    {row.content || "—"}
                    {errors[index].length > 0 && <small className="cr-reject">{errors[index].join("; ")}</small>}
                  </td>
                  <td>{row.unit}</td>
                  <td>{num(row.quantity)}</td>
                  <td>{row.unitPrice ? money(row.unitPrice) : ""}</td>
                  <td>{num(row.days)}</td>
                  <td>
                    <b>{row.amount ? money(row.amount) : ""}</b>
                  </td>
                  <td className="em-note">{row.note}</td>
                </tr>
              ),
            )}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={6}>Tổng cộng dự toán</th>
              <th>{money(CostModel.estimateRowsTotal(rows))}</th>
              <th />
            </tr>
          </tfoot>
        </table>
      </div>
      <footer className="cr-foot">
        <button type="button" className="cr-btn ghost" onClick={onBack}>
          Quay lại sửa
        </button>
        <button type="button" className="cr-btn" disabled={busy || invalid > 0} onClick={onConfirm}>
          {busy ? "Đang lưu…" : "Xác nhận nhập dự toán"}
        </button>
      </footer>
    </>
  );
}

const DIFF_LABEL: Record<EstimateDiffEntry["status"], string> = { unchanged: "Giữ nguyên", changed: "Điều chỉnh", new: "Phát sinh", removed: "Đã bỏ" };
const DIFF_TONE: Record<EstimateDiffEntry["status"], string> = { unchanged: "", changed: "warn", new: "ok", removed: "danger" };

function DiffTable({
  entries,
  baseName,
  nextName,
  busy,
  onCancel,
  onChoose,
}: {
  entries: EstimateDiffEntry[];
  baseName: string;
  nextName: string;
  busy?: boolean;
  onCancel: () => void;
  onChoose?: (mode: "merge" | "separate") => void;
}) {
  const count = (s: EstimateDiffEntry["status"]) => entries.filter((e) => e.status === s).length;
  const baseTotal = CostModel.estimateRowsTotal(entries.map((e) => e.base).filter((r): r is EstimateRow => Boolean(r)));
  const nextTotal = CostModel.estimateRowsTotal(entries.map((e) => e.next).filter((r): r is EstimateRow => Boolean(r)));
  const delta = nextTotal - baseTotal;
  const amount = (r: EstimateRow | null) => (r ? Number(r.amount || 0) : 0);
  return (
    <>
      <p className="cr-muted">
        {baseName} → {nextName}: {count("changed")} đầu mục điều chỉnh · {count("new")} phát sinh · {count("removed")} đã bỏ
      </p>
      <div className="cr-table-wrap">
        <table className="cr-table cs-estimate">
          <thead>
            <tr>
              <th>STT</th>
              <th>Nội dung chi phí</th>
              <th>Đơn giá {baseName}</th>
              <th>Đơn giá {nextName}</th>
              <th>Thành tiền {baseName}</th>
              <th>Thành tiền {nextName}</th>
              <th>Chênh lệch</th>
              <th>Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e, i) => {
              const d = amount(e.next) - amount(e.base);
              return (
                <tr key={`${e.key}-${i}`}>
                  <td>{e.stt}</td>
                  <td>{e.content || "—"}</td>
                  <td>{e.base?.unitPrice ? money(e.base.unitPrice) : ""}</td>
                  <td>{e.next?.unitPrice ? money(e.next.unitPrice) : ""}</td>
                  <td>{e.base ? money(amount(e.base)) : ""}</td>
                  <td>{e.next ? money(amount(e.next)) : ""}</td>
                  <td className={d > 0 ? "is-negative" : ""}>{d ? `${d > 0 ? "+" : ""}${money(d)}` : ""}</td>
                  <td>
                    <span className={`cr-status tone-${DIFF_TONE[e.status]}`}>{DIFF_LABEL[e.status]}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={4}>Tổng cộng</th>
              <th>{money(baseTotal)}</th>
              <th>{money(nextTotal)}</th>
              <th className={delta > 0 ? "is-negative" : ""}>
                {delta > 0 ? "+" : ""}
                {money(delta)}
              </th>
              <th />
            </tr>
          </tfoot>
        </table>
      </div>
      <footer className="cr-foot">
        {onChoose ? (
          <>
            <button type="button" className="cr-btn ghost" onClick={onCancel}>
              Huỷ
            </button>
            <button type="button" className="cr-btn ghost" disabled={busy} onClick={() => onChoose("merge")}>
              Gộp vào “{baseName}”
            </button>
            <button type="button" className="cr-btn" disabled={busy} onClick={() => onChoose("separate")}>
              Áp dụng thành {nextName}
            </button>
          </>
        ) : (
          <button type="button" className="cr-btn ghost" onClick={onCancel}>
            Đóng
          </button>
        )}
      </footer>
    </>
  );
}

// Xem lại đối chiếu giữa 2 bản V bất kỳ (QLDA: openEstimateVersionComparison, chế độ chỉ xem).
function CompareVersions({ view }: { view: EstimateView }) {
  const mass = view.versions.filter((v) => v.estimateType !== "pilot");
  const [baseId, setBaseId] = useState(mass[mass.length - 2]?.id || "");
  const [nextId, setNextId] = useState(mass[mass.length - 1]?.id || "");
  const [open, setOpen] = useState(false);
  const rowsOf = (id: string) => view.rows.filter((r) => r.versionId === id).map(CostModel.normalizeEstimateRow);
  const nameOf = (id: string) => view.versions.find((v) => v.id === id)?.name || "";
  return (
    <section className="em-import">
      <h3>Đối chiếu hai bản V</h3>
      <div className="em-grid">
        <VersionSelect label="Bản gốc" versions={mass} value={baseId} onChange={setBaseId} />
        <VersionSelect label="Bản so sánh" versions={mass} value={nextId} onChange={setNextId} />
        <button type="button" className="cr-btn ghost" disabled={!baseId || !nextId || baseId === nextId} onClick={() => setOpen(true)}>
          Đối chiếu
        </button>
      </div>
      {open && baseId !== nextId && (
        <DiffTable
          entries={CostModel.diffEstimateVersions(rowsOf(baseId), rowsOf(nextId))}
          baseName={nameOf(baseId)}
          nextName={nameOf(nextId)}
          onCancel={() => setOpen(false)}
        />
      )}
    </section>
  );
}

function VersionSelect({
  label,
  versions,
  value,
  onChange,
}: {
  label: string;
  versions: EstimateView["versions"];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <label className="cr-field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {versions.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
      </select>
    </label>
  );
}
