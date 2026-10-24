import { useCallback, useEffect, useRef, useState } from "react";
import { confirmAction } from "../ui/dialogs";
import { api, type Bootstrap, type Project } from "../api";
import { shipmentSlipHtml } from "./equipment";
import { QrScanner } from "./QrScanner";
import { CONDITIONS, receivePayload, scanQr, type Condition, type Shipment } from "./receive";
import "./field.css";

// Nhận phiếu chuyển thiết bị bằng QR trên điện thoại — cùng API và quy tắc với QLDA.
// Là nhóm "Chờ nhận" của tab Thiết bị (EquipmentHub.tsx).
export function PendingShipments({ project, actor, onChanged }: { project: Project; actor: Bootstrap["actor"]; onChanged?: () => void }) {
  const role = actor.role;
  const [shipments, setShipments] = useState<Shipment[]>();
  const [error, setError] = useState("");
  // Khớp kiểm quyền của project-service: Admin tài sản, hoặc PM/Leader của dự án.
  const canReceive = role === "project-admin" || ["manager", "leader"].includes(project.access?.role || "");

  const load = useCallback(() => {
    setError("");
    api.pendingShipments(project.id).then(setShipments).catch((e) => {
      setError(e instanceof Error ? e.message : "Không tải được phiếu chờ nhận");
      setShipments([]);
    });
  }, [project.id]);
  useEffect(() => load(), [load]);

  return (
    <section className="fd-page">
      <header className="fd-head">
        <div>
          <h3 className="fd-title">Phiếu thiết bị chờ nhận</h3>
          <small className="fd-muted">Quét QR từng thiết bị khi nhận. Thiết bị chưa quét sẽ ghi nhận là thiếu.</small>
        </div>
        <div className="fd-head-actions">
          <button type="button" className="fd-btn ghost" onClick={() => load()}>↻</button>
        </div>
      </header>
      {error && <output className="fd-error">{error}</output>}
      {!shipments ? (
        <p className="wc-muted">Đang tải…</p>
      ) : shipments.length === 0 ? (
        <div className="fd-empty">Không có phiếu nào đang chờ dự án nhận.</div>
      ) : (
        shipments.map((s) => (
          <ShipmentCard
            key={s.id}
            shipment={s}
            actor={actor}
            canReceive={Boolean(canReceive)}
            onDone={() => {
              load();
              onChanged?.();
            }}
          />
        ))
      )}
    </section>
  );
}

function ShipmentCard({ shipment, actor, canReceive, onDone }: { shipment: Shipment; actor: Bootstrap["actor"]; canReceive: boolean; onDone: () => void }) {
  const [scanned, setScannedState] = useState<Set<string>>(new Set());
  const scannedRef = useRef(scanned);
  const setScanned = (next: Set<string>) => {
    scannedRef.current = next;
    setScannedState(next);
  };
  const [conditions, setConditions] = useState<Record<string, Condition>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [manual, setManual] = useState("");
  const [camera, setCamera] = useState(false);
  const [message, setMessage] = useState<{ tone: string; text: string }>();
  const [busy, setBusy] = useState(false);
  const pending = shipment.items.filter((i) => !i.receivedFlag);
  const received = shipment.items.length - pending.length;

  const add = useCallback(
    (raw: string) => {
      const result = scanQr(shipment, scannedRef.current, raw);
      setMessage({ tone: result.status === "success" ? "ok" : "warn", text: result.message });
      if (result.status === "success" && result.qr) setScanned(new Set(scannedRef.current).add(result.qr));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shipment],
  );

  async function confirm() {
    const missing = pending.filter((i) => !scanned.has(i.deviceQr)).length;
    if (!(await confirmAction(`Xác nhận nhận phiếu ${shipment.shipmentCode}?${missing ? ` ${missing} thiết bị chưa quét sẽ ghi nhận là THIẾU.` : ""}`, { ok: "Nhận phiếu", danger: missing > 0 }))) return;
    setBusy(true);
    try {
      setCamera(false);
      await api.receiveShipment(shipment.id, receivePayload(shipment, scanned, conditions, notes), actor);
      onDone();
    } catch (e) {
      setMessage({ tone: "danger", text: e instanceof Error ? e.message : "Không xác nhận được phiếu" });
      setBusy(false);
    }
  }

  return (
    <article className="fd-card fd-shipment">
      <header>
        <div>
          <strong>{shipment.shipmentCode}</strong>
          <small>
            {shipment.fromProjectName || shipment.fromHolderType || "Kho"} → dự án · {shipment.items.length} thiết bị
            {received > 0 && ` · đã nhận ${received}`}
            {shipment.assignedReceiverName && ` · người nhận: ${shipment.assignedReceiverName}`}
          </small>
        </div>
        <b className="fd-chip warn">{scanned.size}/{pending.length} đã quét</b>
      </header>
      {shipment.note && <p className="fd-muted">{shipment.note}</p>}

      {canReceive ? (
        <>
          <div className="fd-scanrow">
            <button type="button" className="fd-btn" onClick={() => setCamera(!camera)}>{camera ? "Tắt camera" : "📷 Quét QR"}</button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                add(manual);
                setManual("");
              }}
            >
              <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Hoặc nhập mã QR" aria-label="Nhập mã QR" />
              <button type="submit" className="fd-btn ghost">Thêm</button>
            </form>
          </div>
          {camera && <QrScanner onScan={add} onClose={() => setCamera(false)} />}
          {message && <output className={`fd-scanmsg tone-${message.tone}`}>{message.text}</output>}
        </>
      ) : (
        <p className="fd-muted">Chỉ PM hoặc Leader dự án được xác nhận nhận phiếu.</p>
      )}

      <ul className="fd-items">
        {shipment.items.map((item) => {
          const done = item.receivedFlag;
          const isScanned = scanned.has(item.deviceQr);
          return (
            <li key={item.id} className={done ? "is-done" : isScanned ? "is-scanned" : ""}>
              <span>
                <strong>{item.deviceQr}</strong>
                <small>{item.assetName || item.assetCode}{done ? " · đã nhận trước đó" : isScanned ? "" : " · chưa quét"}</small>
              </span>
              {!done && isScanned && canReceive && (
                <>
                  <select
                    aria-label={`Tình trạng ${item.deviceQr}`}
                    value={conditions[item.id] || "GOOD"}
                    onChange={(e) => setConditions({ ...conditions, [item.id]: e.target.value as Condition })}
                  >
                    {CONDITIONS.filter((c) => c.key !== "MISSING").map((c) => (
                      <option key={c.key} value={c.key}>{c.label}</option>
                    ))}
                  </select>
                  {(conditions[item.id] || "GOOD") !== "GOOD" && (
                    <input aria-label={`Ghi chú ${item.deviceQr}`} placeholder="Ghi chú lỗi" value={notes[item.id] || ""} onChange={(e) => setNotes({ ...notes, [item.id]: e.target.value })} />
                  )}
                  <button
                    type="button"
                    className="fd-btn small ghost"
                    aria-label={`Bỏ quét ${item.deviceQr}`}
                    onClick={() => {
                      const next = new Set(scannedRef.current);
                      next.delete(item.deviceQr);
                      setScanned(next);
                    }}
                  >
                    ×
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <footer>
        <button
          type="button"
          className="fd-btn ghost"
          onClick={() => {
            const win = window.open("", "_blank", "width=980,height=720");
            if (!win) return;
            win.document.write(shipmentSlipHtml(shipment));
            win.document.close();
          }}
        >
          🖨 In biên bản
        </button>
        {canReceive && pending.length > 0 && (
          <button type="button" className="fd-btn" disabled={busy} onClick={() => void confirm()}>
            {busy ? "Đang xác nhận…" : `Xác nhận nhận phiếu`}
          </button>
        )}
      </footer>
    </article>
  );
}
