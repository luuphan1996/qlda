import { useMemo, useState } from "react";
import type { ReportField, ReportForm as Form } from "../api";

type Cell = { today: string; total: string; plan: string };
type Issue = { difficulty: string; proposal: string };

const num = (value: string) => (value === "" ? "" : Math.max(0, Number(value) || 0));

// Biểu mẫu báo cáo ngày/tuần theo template của Hộp việc. Backend
// (normalizeReportPayload) là nơi kiểm tra cuối; ô tự động để trống sẽ dùng
// giá trị hệ thống tính.
export function ReportFields({
  form,
  onSubmit,
  saving,
}: {
  form: Extract<Form, { available: true }>;
  onSubmit: (payload: Record<string, unknown>) => void;
  saving: boolean;
}) {
  const metricFields = form.fields.filter((f) => f.key && (f.type === "number" || f.type === "progress"));
  const [cells, setCells] = useState<Record<string, Cell>>(() =>
    Object.fromEntries(
      metricFields.map((f) => {
        const auto = form.autoValues[f.key!] || {};
        return [f.key!, { today: auto.today != null ? String(auto.today) : "", total: auto.total != null ? String(auto.total) : "", plan: auto.plan != null ? String(auto.plan) : "" }];
      }),
    ),
  );
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [issues, setIssues] = useState<Record<string, Issue[]>>({});
  const [extraNote, setExtraNote] = useState("");

  const set = (key: string, part: keyof Cell, value: string) =>
    setCells((all) => ({ ...all, [key]: { ...all[key], [part]: value } }));
  const isAuto = (f: ReportField) => Boolean(f.source && f.source.kind && f.source.kind !== "manual");
  const [y, m, d] = form.reportDate.split("-");

  const payload = useMemo(
    () => ({
      metrics: Object.fromEntries(
        metricFields.map((f) => {
          const c = cells[f.key!];
          return [f.key!, { today: num(c.today), total: num(c.total), ...(f.type === "progress" ? { plan: num(c.plan) } : {}) }];
        }),
      ),
      notes: {
        ...texts,
        ...Object.fromEntries(Object.entries(issues).map(([k, list]) => [k, list.filter((i) => i.difficulty || i.proposal)])),
      },
      extraNote,
    }),
    [cells, texts, issues, extraNote],
  );

  return (
    <form
      className="wk-report"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(payload);
      }}
    >
      <header>
        <b>{form.templateName}</b>
        <small>
          {form.projectName} · ngày {d}/{m}/{y}
        </small>
      </header>
      {form.fields.map((f, index) => {
        if (f.type === "section") return <h4 key={`s${index}`}>{f.label}</h4>;
        if (!f.key) return null;
        const unit = f.unit ? ` (${f.unit})` : "";
        if (f.type === "number" || f.type === "progress") {
          const c = cells[f.key];
          const prev = form.cumulative[f.key];
          const total = f.cumulative && c.total === "" && c.today !== "" && prev != null ? prev + Number(c.today || 0) : null;
          const percent = f.type === "progress" && Number(c.plan) > 0 ? ((Number(c.total || 0) / Number(c.plan)) * 100).toFixed(1) : null;
          return (
            <fieldset key={f.key} className="wk-metric">
              <legend>
                {f.label}
                {unit}
                {isAuto(f) && <span className="wk-auto" title="Hệ thống tự tính, có thể sửa">Tự động</span>}
              </legend>
              <label>
                <span>Hôm nay</span>
                <input type="number" min="0" step="any" value={c.today} onChange={(e) => set(f.key!, "today", e.target.value)} />
              </label>
              {(f.cumulative || f.type === "progress") && (
                <label>
                  <span>Lũy kế</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={c.total}
                    placeholder={total != null ? String(total) : prev != null ? `Trước: ${prev}` : ""}
                    onChange={(e) => set(f.key!, "total", e.target.value)}
                  />
                </label>
              )}
              {f.type === "progress" && (
                <label>
                  <span>Kế hoạch</span>
                  <input type="number" min="0" step="any" value={c.plan} onChange={(e) => set(f.key!, "plan", e.target.value)} />
                </label>
              )}
              {percent && <output className="wk-percent">{percent}%</output>}
            </fieldset>
          );
        }
        if (f.type === "text")
          return (
            <label key={f.key} className="wk-field">
              <span>{f.label}</span>
              <textarea rows={2} value={texts[f.key] || ""} onChange={(e) => setTexts((t) => ({ ...t, [f.key!]: e.target.value }))} />
            </label>
          );
        if (f.type === "issue-list") {
          const list = issues[f.key] || [];
          const update = (next: Issue[]) => setIssues((all) => ({ ...all, [f.key!]: next }));
          return (
            <fieldset key={f.key} className="wk-issues">
              <legend>{f.label}</legend>
              {list.map((issue, i) => (
                <div key={i} className="wk-issue">
                  <input
                    placeholder={`Khó khăn ${i + 1}`}
                    value={issue.difficulty}
                    onChange={(e) => update(list.map((it, j) => (j === i ? { ...it, difficulty: e.target.value } : it)))}
                  />
                  <input
                    placeholder="Đề xuất"
                    value={issue.proposal}
                    onChange={(e) => update(list.map((it, j) => (j === i ? { ...it, proposal: e.target.value } : it)))}
                  />
                  <button type="button" aria-label="Bỏ dòng" onClick={() => update(list.filter((_, j) => j !== i))}>
                    ×
                  </button>
                </div>
              ))}
              <button type="button" className="wk-link" onClick={() => update([...list, { difficulty: "", proposal: "" }])}>
                ＋ Thêm khó khăn
              </button>
              {!list.length && <small>Để trống nếu không có khó khăn.</small>}
            </fieldset>
          );
        }
        return null;
      })}
      <label className="wk-field">
        <span>Ghi chú thêm</span>
        <textarea rows={2} value={extraNote} onChange={(e) => setExtraNote(e.target.value)} />
      </label>
      <button type="submit" className="wk-primary" disabled={saving}>
        {saving ? "Đang nộp…" : "Nộp báo cáo"}
      </button>
    </form>
  );
}
