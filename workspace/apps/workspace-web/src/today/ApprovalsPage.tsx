import { useCallback, useEffect, useState } from "react";
import { api, type ApprovalsData, type Bootstrap } from "../api";
import { costActor, RequestDetail } from "../cost/CostRequests";
import { KIND_LABEL, money, requestTitle, statusLabel, statusTone } from "../cost/requests";
import "../cost/cost.css";
import { OperationRow } from "./TodayPage";
import "./today.css";

// Hàng chờ phê duyệt: đề nghị thanh toán / công tác phí (duyệt ngay tại đây) và các mục
// từ Phòng điều hành (sản lượng, CR, chấm công, nghiệm thu, thiết bị) mở đúng màn xử lý.
export function ApprovalsPage({ boot }: { boot: Bootstrap }) {
  const [data, setData] = useState<ApprovalsData>();
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await api.approvals());
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được hàng chờ phê duyệt");
    }
  }, []);
  useEffect(() => void load(), [load]);

  if (!data)
    return (
      <section className="td-page">
        <div className={`td-empty${error ? " is-error" : ""}`}>
          {error || "Đang tải hàng chờ…"}
          {error && <button type="button" className="td-btn" onClick={() => void load()}>Thử lại</button>}
        </div>
      </section>
    );

  return (
    <section className="td-page">
      <header className="td-head">
        <div>
          <span className="eyebrow">HÀNG CHỜ CỦA BẠN</span>
          <h2>Phê duyệt</h2>
          <p>Mỗi mục mở đúng màn xử lý. Quyền duyệt và nhật ký được hệ thống kiểm tra như nhau.</p>
        </div>
        <button type="button" className="td-btn ghost" onClick={() => void load()}>↻ Làm mới</button>
      </header>
      <section className="td-card">
        <header>
          <h3>Đề nghị thanh toán / công tác phí</h3>
          <span className="td-count">{data.costRequests.length}</span>
        </header>
        {!data.costRequestsAvailable ? (
          <p className="cr-error">Chưa lấy được hồ sơ chi phí chờ duyệt. Thử làm mới sau ít phút.</p>
        ) : data.costRequests.length === 0 ? (
          <p className="cr-muted">Không có hồ sơ chi phí nào đang chờ bạn duyệt.</p>
        ) : (
          <ul className="cr-list">
            {data.costRequests.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => setOpenId(item.id)}>
                  <span className={`cr-kind kind-${item.kind}`}>{item.kind === "payments" ? "Thanh toán" : "Công tác"}</span>
                  <span className="cr-main">
                    <b>{requestTitle(item)}</b>
                    <small>
                      {item.projectCode || item.projectName} · {item.createdByName || "—"} · {KIND_LABEL[item.kind]}
                    </small>
                  </span>
                  <span className="cr-amount">{money(item.amount)}</span>
                  <span className={`cr-status tone-${statusTone(item.status)}`}>{statusLabel(item)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {(() => {
        const opened = data.costRequests.find((item) => item.id === openId);
        // Hàng chờ đã lọc đúng người duyệt: bước PM nghĩa là người xem là PM phụ trách dự án đó.
        return opened ? (
          <RequestDetail
            request={opened}
            projectId={opened.projectId || ""}
            actor={costActor(boot)}
            access={{ role: opened.stage === "pm" ? "manager" : "", view: true }}
            onClose={() => setOpenId("")}
            // Duyệt từng dòng: giữ hộp thoại mở; hồ sơ rời hàng chờ thì hộp thoại tự đóng.
            onChanged={() => void load()}
          />
        ) : null;
      })()}
      {!data.operationsAvailable ? (
        <div className="td-empty is-error">Chưa lấy được dữ liệu Phòng điều hành. Thử làm mới sau ít phút.</div>
      ) : data.operations.length === 0 ? (
        <div className="td-empty">Không có sản lượng, CR, chấm công hay nghiệm thu nào đang chờ.</div>
      ) : (
        <section className="td-card">
          <ul className="td-list">
            {data.operations.map((item) => <OperationRow key={item.id} item={item} />)}
          </ul>
        </section>
      )}
    </section>
  );
}
