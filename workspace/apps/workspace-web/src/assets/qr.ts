// Sinh ảnh QR tại trình duyệt bằng vendor/qrcode.js của web QLDA (cùng origin, hợp CSP, không cần internet)
// và in tem 4 nhãn/A4 ngang như printAssetQr của QLDA.
type QrFactory = (type: number, level: string) => { addData: (s: string) => void; make: () => void; getModuleCount: () => number; createDataURL: (cell: number, margin: number) => string };
declare global {
  interface Window {
    qrcode?: QrFactory;
  }
}

let loading: Promise<void> | undefined;
export function loadQrLib() {
  if (window.qrcode) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/vendor/qrcode.js?v=1.4.4";
    script.onload = () => resolve();
    script.onerror = () => {
      loading = undefined;
      reject(new Error("Không tải được bộ tạo QR"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export function qrDataUrl(value: string, size = 180) {
  const text = value.trim();
  if (!text || !window.qrcode) return "";
  try {
    const qr = window.qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const margin = 4;
    return qr.createDataURL(Math.max(2, Math.round(size / (qr.getModuleCount() + margin * 2))), margin);
  } catch {
    return "";
  }
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export type QrLabel = { deviceQr: string; assetCode?: string; name?: string; deviceType?: string; serial?: string };
export function qrLabelsHtml(asset: QrLabel) {
  const img = qrDataUrl(asset.deviceQr, 220);
  const label = `<section class="label"><div class="qr-code"><img src="${img}" alt="QR ${esc(asset.deviceQr)}"><strong>${esc(asset.deviceQr)}</strong></div>
<div><div class="kicker">TKDA ASSET QR</div><h1>${esc(asset.name || "Thiết bị công ty")}</h1><p>Mã tài sản: <strong>${esc(asset.assetCode || "-")}</strong></p>
<p>Loại: ${esc(asset.deviceType || "-")}</p><p>Serial: ${esc(asset.serial || "-")}</p><p>Quét QR để xuất kho, nhận dự án, báo hỏng và tra cứu lịch sử.</p></div></section>`;
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>In QR ${esc(asset.deviceQr)}</title><style>
* { box-sizing: border-box; }
@page { size: A4 landscape; margin: 8mm; }
html, body { width: 297mm; min-height: 210mm; }
body { margin: 0; font-family: Arial, sans-serif; color: #0f172a; background: #f8fafc; }
.sheet { width: 281mm; height: 194mm; display: grid; grid-template-columns: repeat(2, 132mm); grid-template-rows: repeat(2, 86mm); gap: 8mm; align-content: center; justify-content: center; }
.label { width: 132mm; height: 86mm; border: 1px solid #0f172a; border-radius: 5mm; background: #fff; display: grid; grid-template-columns: 50mm 1fr; align-items: center; gap: 7mm; padding: 8mm; break-inside: avoid; overflow: hidden; }
.label img { width: 46mm; height: 46mm; display: block; }
.qr-code { display: grid; gap: 3mm; justify-items: center; text-align: center; }
.kicker { font-size: 10px; font-weight: 800; letter-spacing: .02em; color: #0e7490; text-transform: uppercase; }
h1 { margin: 2mm 0 3mm; font-size: 18px; line-height: 1.18; }
p { margin: 1.8mm 0; font-size: 12px; line-height: 1.3; }
strong { font-size: 13px; }
@media print { html, body { width: auto; min-height: auto; background: #fff; } .sheet { width: 100%; height: calc(210mm - 16mm); } }
</style></head><body><main class="sheet">${label.repeat(4)}</main><script>window.onload = () => { window.print(); };</script></body></html>`;
}

export async function printQrLabels(asset: QrLabel) {
  if (!asset.deviceQr.trim()) throw new Error("Vui lòng nhập hoặc tạo Device QR trước khi in.");
  // Mở cửa sổ trước khi await để trình duyệt không chặn popup.
  const win = window.open("", "_blank", "width=1120,height=820");
  if (!win) throw new Error("Trình duyệt chặn cửa sổ in. Hãy cho phép popup.");
  await loadQrLib();
  win.document.write(qrLabelsHtml(asset));
  win.document.close();
}
