import { useContext, useEffect, useState } from "react";
import { confirmAction } from "../ui/dialogs";
import { api, type ProgressLine, type ProgressStatus } from "../api";
import { RefreshTick } from "./WorkCards";

const fmt = (n: number) => Number(n || 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 });
const dmy = (iso: string) => iso.split("-").reverse().join("/");
const UNIT: Record<string, string> = { trang: "trang", file: "file", hop: "hộp", "ho so": "hồ sơ", quyen: "quyển", met: "mét", bo: "bộ" };
const unitText = (unit: string) => unit.split(" ").map((u) => UNIT[u] || u.toUpperCase()).join(" ");

// Thẻ "Tiến độ" dưới tin báo cáo: dòng nào đã cộng vào sản lượng, dòng nào bỏ qua (đã có số
// chấm công, là số lũy kế hay dòng chi tiết), dòng nào cần chọn công việc; kèm nút Hoàn tác.
export function ProgressCard({ messageId }: { messageId: string }) {
  const tick = useContext(RefreshTick);
  const [data, setData] = useState<ProgressStatus>();
  const [choices, setChoices] = useState<Record<number, string>>({});
  const [showSkipped, setShowSkipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = () =>
    api.progressStatus(messageId).then(setData).catch((e) => setError(e instanceof Error ? e.message : "Không tải được tiến độ"));
  useEffect(() => void load(), [messageId, tick]);

  if (error && !data) return <div className="wc-progress is-muted">{error}</div>;
  if (!data) return <div className="wc-progress is-muted">Đang tải tiến độ…</div>;

  const skipped = data.lines.filter((l) => l.status === "cumulative" || l.status === "detail");
  const daily = data.lines.filter((l) => !skipped.includes(l));
  const ready = daily.filter((l) => !l.imported && l.status === "matched").length;
  const chosen = Object.values(choices).filter(Boolean).length;
  const total = daily.filter((l) => l.imported?.status === "active").reduce((sum, l) => sum + (l.imported?.quantity || 0), 0);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      setChoices({});
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Thao tác không thành công");
    } finally {
      setBusy(false);
    }
  }

  const options = (line: ProgressLine) => {
    const top = line.candidates.map((c) => ({ id: c.taskId, label: c.quantity != null ? `${c.label} (+${fmt(c.quantity)})` : c.label }));
    const rest = data.tasks.filter((t) => !line.candidates.some((c) => c.taskId === t.id)).map((t) => ({ id: t.id, label: t.label }));
    return { top, rest };
  };

  return (
    <div className="wc-progress">
      <header>
        <strong>
          📈 Tiến độ ngày {dmy(data.date)}
          {total > 0 && <small> · đã cộng {fmt(total)}</small>}
        </strong>
        {data.canImport && data.hasActive && (
          <button
            type="button"
            className="ghost"
            disabled={busy}
            onClick={async () => (await confirmAction("Hoàn tác phần sản lượng đã nhập từ tin này?", { ok: "Hoàn tác", danger: true })) && void run(() => api.undoProgress(messageId))}
          >
            ↩ Hoàn tác
          </button>
        )}
      </header>
      {daily.length === 0 ? (
        <p className="wc-progress-note">Không có dòng sản lượng trong ngày để cộng.</p>
      ) : (
        <ul>
          {daily.map((line) => {
            const imported = line.imported;
            const { top, rest } = options(line);
            return (
              <li key={line.index} className={imported ? (imported.status === "active" ? "is-done" : "is-super") : line.status === "matched" ? "" : "is-pending"}>
                <span className="wc-progress-raw" title={line.raw}>{line.raw}</span>
                {imported ? (
                  <b>
                    {imported.status === "active" ? "✓" : "≈"} {imported.label} +{fmt(imported.quantity)}
                    {imported.status === "superseded" && <small> · đã thay bằng số chấm công</small>}
                  </b>
                ) : data.canImport && line.status !== "matched" ? (
                  <select
                    aria-label={`Chọn công việc cho “${line.raw}”`}
                    value={choices[line.index] || ""}
                    onChange={(e) => setChoices({ ...choices, [line.index]: e.target.value })}
                  >
                    <option value="">
                      {line.status === "ambiguous" ? "— Chọn công việc —" : `— Chưa nhận ra (${fmt(line.quantity)} ${unitText(line.unit)}) —`}
                    </option>
                    {top.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                    {top.length > 0 && rest.length > 0 && <option disabled>──────────</option>}
                    {rest.map((t) => <option key={`all-${t.id}`} value={t.id}>{t.label}</option>)}
                  </select>
                ) : (
                  <small>
                    {line.status === "matched"
                      ? `Sẵn sàng · ${line.candidates.find((c) => c.taskId === line.taskId)?.label || ""} +${fmt(line.quantity)}${line.via === "alias" ? " (đã nhớ)" : ""}`
                      : "Chưa nhận ra công việc"}
                  </small>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {skipped.length > 0 && (
        <div className="wc-progress-skipped">
          <button type="button" className="link" onClick={() => setShowSkipped(!showSkipped)} aria-expanded={showSkipped}>
            {showSkipped ? "▾" : "▸"} Không cộng: {skipped.filter((l) => l.status === "cumulative").length} dòng lũy kế ·{" "}
            {skipped.filter((l) => l.status === "detail").length} dòng chi tiết
          </button>
          {showSkipped && (
            <ul>
              {skipped.map((l) => (
                <li key={l.index}>
                  <span className="wc-progress-raw" title={l.raw}>{l.raw}</span>
                  <small>{l.status === "cumulative" ? "Số tổng/lũy kế" : "Chi tiết của dòng trên"}</small>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {data.canImport && (ready > 0 || chosen > 0) && (
        <footer>
          <button type="button" disabled={busy} onClick={() => void run(() => api.importProgress(messageId, choices))}>
            {busy ? "Đang nhập…" : chosen ? `Nhập ${chosen + ready} dòng` : `Nhập ${ready} dòng sẵn sàng`}
          </button>
        </footer>
      )}
      {data.canImport && daily.some((l) => !l.imported && l.status === "ambiguous") && (
        <p className="wc-progress-note">Chọn công việc một lần — bot sẽ nhớ cho các báo cáo sau của dự án.</p>
      )}
      {error && <output>{error}</output>}
    </div>
  );
}
