import React, { useCallback, useEffect, useState } from "react";
import { askFields, askText } from "../ui/dialogs";
import { api, type AssetLog, type Bootstrap, type Project } from "../api";
import "../cost/cost.css";
import { exportWorkbook, safeFileName, vnDate } from "../export";
import { PendingShipments } from "./EquipmentSection";
import {
  ASSET_STATUS,
  EXTERNAL_CONDITION,
  EXTERNAL_SOURCE,
  EXTERNAL_STATUS,
  HISTORY_REF,
  SHIPMENT_STATUS,
  assetWarning,
  batchError,
  equipmentExportSheet,
  equipmentKpis,
  equipmentRows,
  externalWarning,
  type BatchItem,
  type CompanyAsset,
  type ExternalEquipment,
} from "./equipment";
import type { Shipment } from "./receive";
import "./field.css";

type Segment = "all" | "company" | "external" | "pending" | "attention";
const SEGMENTS: [Segment, string][] = [
  ["all", "Tất cả"],
  ["company", "Tài sản công ty"],
  ["external", "Thuê/mượn"],
  ["pending", "Chờ nhận"],
  ["attention", "Cần xử lý"],
];
const money = (n: number) => `${Math.round(Number(n || 0)).toLocaleString("vi-VN")} đ`;

// Tab Thiết bị của hub dự án — thay toàn bộ tab Thiết bị của QLDA (quyền giữ đúng server):
// báo hỏng: Admin hoặc PM/Leader dự án; bảo trì xong / chuyển thành tài sản: Admin tài sản;
// khai báo, sửa, trả thiết bị thuê/mượn: Admin/BLĐ hoặc PM phụ trách.
export function EquipmentSection({ project, actor }: { project: Project; actor: Bootstrap["actor"] }) {
  const role = actor.role;
  const projectRole = project.access?.role || "";
  const isAssetAdmin = role === "project-admin";
  const canDamage = isAssetAdmin || ["manager", "leader"].includes(projectRole);
  const canExternal = ["project-admin", "department-leadership"].includes(role) || projectRole === "manager";
  const [data, setData] = useState<{ company: CompanyAsset[]; external: ExternalEquipment[]; shipments: Shipment[] }>();
  const [segment, setSegment] = useState<Segment>("all");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<CompanyAsset>();
  const [editing, setEditing] = useState<ExternalEquipment | null>();
  const [image, setImage] = useState<string>();

  const load = useCallback(async () => {
    setError("");
    try {
      const state = await api.equipmentState(project.id);
      setData({ company: state.inProject || [], external: state.external || [], shipments: state.inTransit || [] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được thiết bị");
      setData({ company: [], external: [], shipments: [] });
    }
  }, [project.id]);
  useEffect(() => void load(), [load]);

  async function act(fn: () => Promise<unknown>, message: string) {
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(message);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Thao tác thất bại");
    }
  }
  const ask = (question: string, fallback: string) => askText(question, { defaultValue: fallback });

  if (!data) return <p className="wc-muted">Đang tải…</p>;
  const k = equipmentKpis(data.company, data.external, data.shipments);
  const rows = equipmentRows(data.company, data.external, data.shipments);
  const company = segment === "attention" ? data.company.filter((a) => assetWarning(a) !== "Ổn định") : data.company;
  const external = segment === "attention" ? data.external.filter((i) => externalWarning(i) !== "Ổn định") : data.external;

  return (
    <section className="fd-page eq-page">
      <div className="eq-kpis">
        {[
          ["Tổng thiết bị", k.total],
          ["Tài sản công ty", k.company],
          ["Đang vận chuyển", k.inTransit],
          ["Thuê/mượn", k.external],
          ["Cần xử lý", k.attention],
          ["Thiếu hồ sơ", k.missingDocs],
          ["Chi phí thuê", money(k.cost)],
        ].map(([label, value]) => (
          <article key={label as string} className={label === "Cần xử lý" && Number(value) > 0 ? "is-warn" : ""}>
            <span>{label}</span>
            <b>{value}</b>
          </article>
        ))}
      </div>
      <div className="eq-bar">
        <div className="fd-viewtabs" role="tablist" aria-label="Nhóm thiết bị">
          {SEGMENTS.map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={segment === key} className={segment === key ? "is-on" : ""} onClick={() => setSegment(key)}>
              {label}
              {key === "pending" && k.inTransit > 0 ? ` (${k.inTransit})` : ""}
            </button>
          ))}
        </div>
        <span className="eq-actions">
          <button type="button" className="cr-btn ghost" onClick={() => void load()}>
            ↻
          </button>
          <button
            type="button"
            className="cr-btn ghost"
            disabled={!rows.length}
            onClick={() => void act(() => exportWorkbook(project.id, `thiet-bi-du-an-${safeFileName(project.name)}`, [equipmentExportSheet(rows)]), "Đã tạo file Excel thiết bị.")}
          >
            ⤓ Xuất Excel
          </button>
          {canExternal && (
            <button type="button" className="cr-btn" onClick={() => setEditing(null)}>
              ＋ Thuê/mượn
            </button>
          )}
        </span>
      </div>
      {error && <output className="cr-error">{error}</output>}
      {notice && <output key={notice} className="pj-staff-notice">{notice}</output>}

      {segment === "all" && (
        <ul className="eq-list">
          {rows.length === 0 && <li className="fd-empty">Dự án chưa có thiết bị.</li>}
          {rows.map((r, i) => (
            <li key={`${r.code}-${i}`}>
              <span className="eq-source">{r.source}</span>
              <span className="eq-main">
                <b>{r.name}</b>
                <small>
                  {r.code}
                  {r.subCode && ` · ${r.subCode}`} · {r.meta}
                </small>
                <small>
                  {r.location}
                  {r.provider && ` · ${r.provider}`} · {r.term}
                </small>
              </span>
              <span className="eq-side">
                <b>{r.quantity > 1 ? `×${r.quantity}` : ""}</b>
                <small>{r.statusLabel}</small>
                {r.cost !== "-" && <small>{r.cost}</small>}
                <i className={r.warning === "Ổn định" ? "ok" : "warn"}>{r.warning}</i>
              </span>
            </li>
          ))}
        </ul>
      )}

      {(segment === "company" || segment === "attention") && (
        <section className="eq-group">
          {segment === "attention" && <h3>Tài sản công ty cần xử lý</h3>}
          <ul className="eq-list">
            {company.length === 0 && <li className="fd-empty">Không có tài sản công ty {segment === "attention" ? "cần xử lý" : "tại dự án"}.</li>}
            {company.map((a) => (
              <li key={a.id}>
                <span className="eq-main">
                  <b>{a.name}</b>
                  <small>
                    {a.deviceQr} · {a.assetCode} · {a.deviceType || "Chưa phân loại"} · {a.serial || "Không serial"}
                  </small>
                  <small>{a.location || (project.siteLocation ? `${project.siteLocation} (theo vị trí dự án)` : "Chưa cập nhật vị trí")}</small>
                </span>
                <span className="eq-side">
                  <small>{ASSET_STATUS[a.status] || a.status}</small>
                  <i className={assetWarning(a) === "Ổn định" ? "ok" : "warn"}>{assetWarning(a)}</i>
                  <span className="eq-row-actions">
                    <button type="button" onClick={() => setHistory(a)}>
                      Lịch sử
                    </button>
                    {isAssetAdmin && ["BROKEN", "REPAIR"].includes(a.status) && (
                      <button
                        type="button"
                        onClick={async () => {
                          const reason = await ask("Xác nhận tài sản đã xử lý bảo trì? Nhập ghi chú:", "Thiết bị đã kiểm tra, hoạt động ổn định và có thể đưa lại vào sử dụng");
                          if (reason) void act(() => api.resolveAssetMaintenance(a.id, reason), "Đã đóng phiếu bảo trì và cập nhật trạng thái tài sản.");
                        }}
                      >
                        Đã xử lý
                      </button>
                    )}
                    {canDamage && !["BROKEN", "REPAIR"].includes(a.status) && (
                      <button
                        type="button"
                        className="danger"
                        onClick={async () => {
                          const reason = await ask(`Báo hỏng ${a.name}? Mô tả tình trạng:`, "Thiết bị hỏng hoặc cần bảo trì, dừng sử dụng để xử lý");
                          if (reason) void act(() => api.reportAssetDamage(a.id, reason, actor.employeeCode || actor.username || ""), `Đã báo hỏng ${a.name}.`);
                        }}
                      >
                        Báo hỏng
                      </button>
                    )}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(segment === "external" || segment === "attention") && (
        <section className="eq-group">
          {segment === "attention" && <h3>Thuê/mượn cần xử lý</h3>}
          <ul className="eq-list">
            {external.length === 0 && <li className="fd-empty">Không có thiết bị thuê/mượn {segment === "attention" ? "cần xử lý" : ""}.</li>}
            {external.map((i) => (
              <li key={i.id}>
                <span className="eq-main">
                  <b>
                    {i.temporaryCode} · {i.name}
                  </b>
                  <small>
                    {i.batchName || "Chưa đặt tên lô"} ·{" "}
                    {i.brokenQuantity ? `${i.effectiveQuantity}/${i.quantity || 1} hoạt động` : `${i.quantity || 1} thiết bị`} · {EXTERNAL_SOURCE[i.sourceType] || i.sourceType} ·{" "}
                    {i.providerName || "Chưa có đơn vị"}
                  </small>
                  <small>
                    {vnDate(i.startDate)} – {i.expectedReturnDate ? vnDate(i.expectedReturnDate) : "Chưa chốt"} · tính tiền từ {vnDate(i.billingEffectiveStartDate || i.billingStartDate)}
                    {i.billingEndDate ? ` đến ${vnDate(i.billingEndDate)}` : ""}
                  </small>
                  <small>
                    Tình trạng nhận: {EXTERNAL_CONDITION[i.conditionOnReceive || ""] || i.conditionOnReceive || "Chưa ghi nhận"}
                    {i.brokenQuantity ? ` · ${i.brokenQuantity} máy hỏng/không dùng` : ""}
                  </small>
                </span>
                <span className="eq-side">
                  <b>{money(i.dailyCost)}/ngày</b>
                  <small>
                    {i.billableDays || 0} ngày · {money(i.accruedCost || 0)}
                  </small>
                  <small>{EXTERNAL_STATUS[i.status] || i.status}</small>
                  <i className={externalWarning(i) === "Ổn định" ? "ok" : "warn"}>{externalWarning(i)}</i>
                  <span className="eq-row-actions">
                    {i.imageUrl && (
                      <button type="button" onClick={() => setImage(i.imageUrl)}>
                        Ảnh HĐ
                      </button>
                    )}
                    {canExternal && !["RETURNED", "CONVERTED", "CANCELLED"].includes(i.status) && (
                      <>
                        <button type="button" onClick={() => setEditing(i)}>
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const v = await askFields(`Xác nhận trả ${i.temporaryCode}?`, [
                              { key: "reason", label: "Lý do", defaultValue: "Hoàn tất sử dụng tại dự án và bàn giao lại cho đơn vị cung cấp" },
                              { key: "condition", label: "Tình trạng khi trả", defaultValue: "Tốt" },
                            ]);
                            if (v) void act(() => api.returnExternalEquipment(i.id, v.reason.trim(), v.condition.trim()), `Đã trả ${i.temporaryCode}.`);
                          }}
                        >
                          Trả
                        </button>
                      </>
                    )}
                    {isAssetAdmin && !["RETURNED", "CONVERTED", "CANCELLED"].includes(i.status) && (
                      <button
                        type="button"
                        onClick={async () => {
                          const v = await askFields(`Chuyển ${i.temporaryCode} thành tài sản công ty?`, [
                            { key: "reason", label: "Lý do", defaultValue: "Thiết bị được mua lại/nhập kho nội bộ sau thời gian thuê mượn" },
                            { key: "assetCode", label: "Mã tài sản công ty" },
                            { key: "deviceQr", label: "Device QR nội bộ" },
                          ], { danger: false });
                          if (v) void act(() => api.convertExternalEquipment(i.id, v.assetCode.trim(), v.deviceQr.trim(), v.reason.trim()), `Đã chuyển ${i.temporaryCode} thành tài sản công ty.`);
                        }}
                      >
                        Chuyển TS
                      </button>
                    )}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(segment === "pending" || segment === "attention") && <PendingShipments project={project} actor={actor} onChanged={() => void load()} />}

      {history && <HistoryDialog asset={history} onClose={() => setHistory(undefined)} />}
      {editing !== undefined && (
        <ExternalForm
          project={project}
          item={editing}
          actorName={actor.name}
          onClose={() => setEditing(undefined)}
          onSaved={(message) => {
            setEditing(undefined);
            setNotice(message);
            void load();
          }}
        />
      )}
      {image && (
        <div className="modal-backdrop" role="presentation" onClick={() => setImage(undefined)}>
          <img className="eq-image" src={image} alt="Ảnh hợp đồng thuê/mượn" />
        </div>
      )}
    </section>
  );
}

export function HistoryDialog({ asset, onClose }: { asset: CompanyAsset; onClose: () => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.assetHistory>>>();
  const [error, setError] = useState("");
  useEffect(() => {
    api.assetHistory(asset.id).then(setData).catch((e) => setError(e instanceof Error ? e.message : "Không tải được lịch sử"));
  }, [asset.id]);
  const current = data?.asset || asset;
  const logs: AssetLog[] = data?.statusLogs || data?.logs || [];
  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div className="cr-dialog" role="dialog" aria-label="Lịch sử thiết bị" onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <small>Lịch sử thiết bị</small>
            <h2>{current.name || current.deviceQr}</h2>
            <small>
              {current.deviceQr}
              {current.serial ? ` · Serial ${current.serial}` : ""} · {ASSET_STATUS[current.status] || current.status}
            </small>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        {error && <output className="cr-error">{error}</output>}
        {!data && !error && <p className="cr-muted">Đang tải…</p>}
        {data && (
          <>
            <h3 className="eq-h">Log trạng thái</h3>
            {logs.length === 0 && <p className="cr-muted">Chưa có log trạng thái.</p>}
            <ul className="eq-history">
              {logs.map((log, i) => (
                <li key={i}>
                  <b>
                    {ASSET_STATUS[log.oldStatus || ""] || log.oldStatus || "Mới"} → {ASSET_STATUS[log.newStatus || ""] || log.newStatus || "-"}
                  </b>
                  <small>
                    {HISTORY_REF[log.refType || ""] || log.refType || "Hệ thống"}
                    {log.refId ? ` · ${log.refId}` : ""} · {vnDate(log.changedAt)}
                  </small>
                  <p>{log.reason || "Không ghi lý do"}</p>
                </li>
              ))}
            </ul>
            <h3 className="eq-h">Phiếu chuyển</h3>
            {(data.shipments || []).length === 0 && <p className="cr-muted">Chưa có phiếu chuyển.</p>}
            <ul className="eq-history">
              {(data.shipments || []).map((s) => (
                <li key={s.id}>
                  <b>
                    {s.shipmentCode || s.id} · {SHIPMENT_STATUS[s.status] || s.status}
                  </b>
                  <small>
                    {s.fromProjectName || s.fromHolderType || "Kho"} → {s.toProjectName || "Đích nhận"} · tạo {vnDate(s.createdAt)}
                    {s.receivedAt ? ` · nhận ${vnDate(s.receivedAt)}` : ""}
                  </small>
                  {(s.exceptionType || s.exceptionNote) && <p>{[s.exceptionType, s.exceptionNote].filter(Boolean).join(" - ")}</p>}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

// Ảnh hợp đồng: nén JPEG như QLDA (cạnh dài ≤1400px, giảm dần tới khi < ~700KB).
async function compressImage(file: File) {
  if (!file.type.startsWith("image/")) throw new Error("Vui lòng chọn đúng tệp ảnh.");
  if (file.size > 8_000_000) throw new Error("Ảnh gốc vượt quá 8 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Không đọc được ảnh."));
      img.src = url;
    });
    let maxEdge = 1400;
    let quality = 0.78;
    let result = "";
    while (!result || (result.length > 700_000 && maxEdge >= 600)) {
      const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      result = canvas.toDataURL("image/jpeg", quality);
      maxEdge = Math.round(maxEdge * 0.8);
      quality = Math.max(0.55, quality - 0.07);
    }
    if (result.length > 780_000) throw new Error("Không thể nén ảnh đủ nhỏ. Vui lòng chọn ảnh khác.");
    return result;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Màn Tài sản mở form không gắn dự án: truyền `projects` để chọn dự án sử dụng (QLDA: #externalEquipmentProject).
export function ExternalForm({
  project: fixed,
  projects,
  item,
  actorName,
  onClose,
  onSaved,
}: {
  project?: Pick<Project, "id" | "name" | "startDate">;
  projects?: Pick<Project, "id" | "name" | "projectCode" | "startDate">[];
  item: ExternalEquipment | null;
  actorName: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [projectId, setProjectId] = useState(fixed?.id || "");
  const project = fixed || projects?.find((p) => p.id === projectId);
  const start = project?.startDate?.slice(0, 10) || "";
  const [form, setForm] = useState({
    batchName: item?.batchName || item?.name || "",
    sourceType: item?.sourceType || "THUE_NGOAI",
    conditionOnReceive: item?.conditionOnReceive || "GOOD",
    providerName: item?.providerName || "",
    startDate: item?.startDate?.slice(0, 10) || start,
    billingStartDate: (item?.billingStartDate || item?.startDate || start).slice(0, 10),
    expectedReturnDate: item?.expectedReturnDate?.slice(0, 10) || "",
    documentUrl: item?.documentUrl || "",
    note: item?.note || "",
  });
  const [items, setItems] = useState<BatchItem[]>(() =>
    item ? [{ name: item.name, quantity: item.quantity || 1, brokenQuantity: item.brokenQuantity || 0, dailyCost: item.dailyCost || 0 }] : [{ name: "", quantity: 1, brokenQuantity: 0, dailyCost: 0 }],
  );
  const [photo, setPhoto] = useState(item?.imageUrl || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });
  const setItem = (i: number, patch: Partial<BatchItem>) => setItems((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const used = items.map((x) => ({ ...x, name: x.name.trim() })).filter((x) => x.name || x.quantity > 1 || x.dailyCost > 0);
    if (!project) return setError("Vui lòng chọn dự án sử dụng thiết bị thuê/mượn.");
    const problem = batchError(form.batchName, used);
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    const payload = {
      ...form,
      batchName: form.batchName.trim(),
      providerName: form.providerName.trim(),
      documentUrl: form.documentUrl.trim(),
      note: form.note.trim(),
      items: used,
      status: "IN_USE",
      contractImageData: photo,
      createdBy: actorName,
    };
    try {
      // PUT sửa đúng một dòng thiết bị; phải gửi kèm dailyCost (server ghi daily_cost = payload.dailyCost || 0).
      if (item)
        await api.updateExternalEquipment(item.id, {
          ...payload,
          name: used[0].name,
          quantity: used[0].quantity,
          brokenQuantity: used[0].brokenQuantity,
          dailyCost: used[0].dailyCost,
          equipmentType: item.equipmentType || "",
          imageUrl: photo,
        });
      else await api.createExternalBatch(project.id, payload);
      onSaved(item ? `Đã cập nhật ${item.temporaryCode}.` : `Đã khai báo lô "${payload.batchName}".`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form" onSubmit={save}>
        <header>
          <div>
            <small>{project?.name || "Thiết bị thuê/mượn toàn phòng"}</small>
            <h2>{item ? `Sửa ${item.temporaryCode}` : "Thêm lô thiết bị thuê/mượn"}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="st-grid">
          {!fixed && projects && (
            <label className="cr-field st-wide">
              <span>Dự án sử dụng</span>
              <select
                value={projectId}
                required
                onChange={(e) => {
                  const next = projects.find((p) => p.id === e.target.value);
                  setProjectId(e.target.value);
                  // Như QLDA: chọn dự án thì ngày nhận/tính tiền mặc định là ngày bắt đầu dự án.
                  const d = next?.startDate?.slice(0, 10);
                  if (d && !item) setForm((f) => ({ ...f, startDate: d, billingStartDate: d }));
                }}
              >
                <option value="">Chọn dự án sử dụng</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectCode ? `${p.projectCode} - ` : ""}
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="cr-field st-wide">
            <span>Tên lô</span>
            <input value={form.batchName} onChange={set("batchName")} placeholder="VD: Máy scan thuê tháng 10" required />
          </label>
          <label className="cr-field">
            <span>Nguồn</span>
            <select value={form.sourceType} onChange={set("sourceType")}>
              {Object.entries(EXTERNAL_SOURCE).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="cr-field">
            <span>Tình trạng khi nhận</span>
            <select value={form.conditionOnReceive} onChange={set("conditionOnReceive")}>
              {Object.entries(EXTERNAL_CONDITION).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="cr-field">
            <span>Đơn vị cung cấp</span>
            <input value={form.providerName} onChange={set("providerName")} />
          </label>
          <label className="cr-field">
            <span>Ngày nhận</span>
            <input type="date" value={form.startDate} onChange={set("startDate")} />
          </label>
          <label className="cr-field">
            <span>Tính tiền từ</span>
            <input type="date" value={form.billingStartDate} onChange={set("billingStartDate")} />
          </label>
          <label className="cr-field">
            <span>Dự kiến trả</span>
            <input type="date" value={form.expectedReturnDate} min={form.startDate} onChange={set("expectedReturnDate")} />
          </label>
        </div>
        <div className="cr-lines">
          {items.map((x, i) => (
            <fieldset key={i} className="cr-line">
              <legend>Thiết bị {i + 1}</legend>
              <input className="cr-wide" value={x.name} onChange={(e) => setItem(i, { name: e.target.value })} placeholder="Tên thiết bị" />
              <label>
                <span>Số lượng</span>
                <input type="number" min="1" step="1" value={x.quantity} onChange={(e) => setItem(i, { quantity: Number(e.target.value) })} />
              </label>
              <label>
                <span>Hỏng/không dùng</span>
                <input type="number" min="0" step="1" value={x.brokenQuantity} onChange={(e) => setItem(i, { brokenQuantity: Number(e.target.value) })} />
              </label>
              <label>
                <span>Chi phí/ngày</span>
                <input type="number" min="0" step="1000" value={x.dailyCost} onChange={(e) => setItem(i, { dailyCost: Number(e.target.value) })} />
              </label>
              {!item && items.length > 1 && (
                <button type="button" className="cr-remove" onClick={() => setItems((list) => list.filter((_, j) => j !== i))}>
                  Bỏ thiết bị {i + 1}
                </button>
              )}
            </fieldset>
          ))}
        </div>
        {!item && (
          <button type="button" className="cr-btn small ghost" onClick={() => setItems((list) => [...list, { name: "", quantity: 1, brokenQuantity: 0, dailyCost: 0 }])}>
            ＋ Thêm thiết bị trong lô
          </button>
        )}
        <div className="st-grid">
          <label className="cr-field st-wide">
            <span>Link hồ sơ/hợp đồng</span>
            <input value={form.documentUrl} onChange={set("documentUrl")} placeholder="Đường dẫn hợp đồng, biên bản bàn giao…" />
          </label>
          <div className="cr-field st-wide">
            <span>Ảnh hợp đồng</span>
            <div className="eq-photo">
              {photo && <img src={photo} alt="Ảnh hợp đồng" />}
              <label className="cr-btn small ghost cr-upload">
                {photo ? "Chụp/chọn lại" : "📷 Chụp/chọn ảnh hợp đồng"}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    try {
                      setPhoto(await compressImage(file));
                    } catch (reason) {
                      setError(reason instanceof Error ? reason.message : "Không xử lý được ảnh");
                    }
                  }}
                />
              </label>
              {photo && (
                <button type="button" className="cr-btn small ghost" onClick={() => setPhoto("")}>
                  Bỏ ảnh
                </button>
              )}
            </div>
          </div>
          <label className="cr-field st-wide">
            <span>Ghi chú</span>
            <textarea rows={2} value={form.note} onChange={set("note")} />
          </label>
        </div>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn" disabled={busy}>
            {busy ? "Đang lưu…" : "Lưu"}
          </button>
        </footer>
      </form>
    </div>
  );
}
