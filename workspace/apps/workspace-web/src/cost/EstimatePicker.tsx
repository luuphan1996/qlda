import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { assignEstimates, CostModel, emptyStore, estimateOptionLabel, money, type CostLine, type CostStore, type EstimatePick } from "./model";

// Ngữ cảnh dự toán của dự án để Admin gán mục khi duyệt: các mục ở mọi phiên bản và số đã chi.
export function useEstimateContext(projectId: string, enabled: boolean, initialStore?: CostStore) {
  const [store, setStore] = useState<CostStore | undefined>(initialStore);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!enabled || initialStore) return;
    let alive = true;
    api
      .costStore(projectId)
      .then((res) => alive && setStore(emptyStore(res.state)))
      .catch((reason) => alive && setError(reason instanceof Error ? reason.message : "Không tải được dự toán"));
    return () => {
      alive = false;
    };
  }, [projectId, enabled, initialStore]);
  return useMemo(() => {
    const current = initialStore || store;
    if (!current) return { ready: false, error, options: [], spent: () => new Map<string, number>(), equipmentRowId: "" };
    const view = CostModel.materializeEstimateVersions(current);
    const equipmentRowId = CostModel.equipmentEstimateRowId(CostModel.estimateRowsForVersion(view, view.activeVersionId));
    return {
      ready: true,
      error,
      options: CostModel.estimateOptionRows(view),
      spent: (excludeId: string) => CostModel.estimateSpentMap(current, excludeId, equipmentRowId),
      equipmentRowId,
    };
  }, [store, initialStore, error]);
}
export type EstimateContext = ReturnType<typeof useEstimateContext>;

export const initialPicks = (lines: CostLine[], fallbackRowId = ""): EstimatePick[] =>
  lines.map((line) => ({ estimateRowId: line.estimateRowId || fallbackRowId, explanation: line.approvalExplanation || "" }));

// Ô gán mục dự toán cho một dòng chi phí: chọn mục, xem còn lại sau duyệt, giải trình nếu âm.
export function EstimatePickerRow({
  ctx,
  pick,
  remaining,
  onChange,
  disabled,
}: {
  ctx: EstimateContext;
  pick: EstimatePick;
  remaining: number;
  onChange: (pick: EstimatePick) => void;
  disabled?: boolean;
}) {
  const negative = Boolean(pick.estimateRowId) && remaining < 0;
  return (
    <div className="ep-row">
      <label>
        <span>Mục dự toán</span>
        <select value={pick.estimateRowId} disabled={disabled} onChange={(e) => onChange({ ...pick, estimateRowId: e.target.value })}>
          <option value="">Chọn mục dự toán</option>
          {ctx.options.map((row) => (
            <option key={row.id} value={row.id}>
              {estimateOptionLabel(row)}
            </option>
          ))}
        </select>
      </label>
      <span className={`ep-remaining${negative ? " is-negative" : ""}`}>Còn lại sau duyệt: {pick.estimateRowId ? money(remaining) : "—"}</span>
      <textarea
        rows={1}
        value={pick.explanation}
        disabled={disabled}
        placeholder={negative ? "Bắt buộc giải trình: dòng này làm âm mục dự toán" : "Giải trình (nếu có)"}
        className={negative && !pick.explanation.trim() ? "is-required" : ""}
        onChange={(e) => onChange({ ...pick, explanation: e.target.value })}
      />
    </div>
  );
}

// Áp kết quả gán vào dòng gửi lên server (estimateRowId/Label, giải trình, còn lại sau duyệt).
export function withEstimate(line: CostLine, assignment: ReturnType<typeof assignEstimates>[number]): CostLine {
  return {
    ...line,
    estimateRowId: assignment.estimateRowId,
    estimateRowLabel: assignment.estimateRowLabel,
    approvalExplanation: assignment.approvalExplanation,
    remainingAfterApproval: assignment.remainingAfterApproval,
  };
}
