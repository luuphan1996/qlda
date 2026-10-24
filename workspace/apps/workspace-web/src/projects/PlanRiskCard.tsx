import { useEffect, useState } from "react";
import { api, type Project } from "../api";
import { vnDate } from "../export";
import { navigate } from "../route";
import { feasibility, pendingFixes, toDraft } from "./plan";

// Rủi ro tiến độ của kế hoạch (như khối "Cảnh báo kế hoạch" trên tab Rủi ro của QLDA):
// chỉ cảnh báo và dẫn về tab Kế hoạch — không tự tạo phiếu rủi ro/CR.
export function PlanRiskCard({ project }: { project: Project }) {
  const [state, setState] = useState<{ version: number; status: string; late: number; linked: number; maxSlip: number; fixes: number; planEnd: string; forecastEnd: string } | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([api.constructionPlans(project.id), api.wbsTasks(project.id), api.progressDetail(project.id).catch(() => null), api.projectControlRoom(project.id).catch(() => null)])
      .then(([plans, tasks, detail, control]) => {
        const plan = plans.find((p) => p.status === "draft" || p.status === "submitted") || plans.find((p) => p.status === "active");
        if (!alive || !plan) return;
        const items = toDraft(plan.items);
        const f = feasibility(items, detail, tasks);
        setState({ version: plan.version, status: f.status, late: f.rows.length, linked: f.linked, maxSlip: f.maxSlip, fixes: pendingFixes(control?.planWbsCheck?.fixes || [], items, detail, tasks).length, planEnd: f.planEnd, forecastEnd: f.forecastEnd });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [project.id]);
  if (!state || (["ok", "no_data"].includes(state.status) && !state.fixes)) return null;
  const bad = state.status === "not_feasible";
  return (
    <div className={`cf-card pl-feas ${bad ? "tone-bad" : "tone-warn"}`}>
      <header>
        <h3>
          {state.status === "not_feasible"
            ? `Kế hoạch V${state.version} KHÔNG đảm bảo cho tiến độ đang chạy`
            : state.status === "at_risk"
              ? `Kế hoạch V${state.version} đang sát nút`
              : `Kế hoạch V${state.version} có thông số cần xem lại`}
        </h3>
        <button type="button" className="cr-btn ghost" onClick={() => navigate("projects", { id: project.id, tab: "timeline" })}>
          Mở tab Kế hoạch để xử lý →
        </button>
      </header>
      <p className="cr-muted">
        {state.late ? `${state.late}/${state.linked} dòng gắn WBS không kịp hạn, chậm nhất ${state.maxSlip} ngày` : ""}
        {state.late && state.forecastEnd > state.planEnd ? ` (hạn ${vnDate(state.planEnd)} → dự báo ${vnDate(state.forecastEnd)})` : ""}
        {state.late && state.fixes ? " · " : ""}
        {state.fixes ? `${state.fixes} thông số kế hoạch cần xem lại so với danh mục đầu việc` : ""}. Cảnh báo tự động, không tự tạo phiếu rủi ro hay yêu cầu thay đổi.
      </p>
    </div>
  );
}
