import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { api } from "../api";
import { columnName, viewerKind } from "./live";
import { fileSize } from "./text";

export type ViewerFile = {
  id: string;
  name: string;
  type: string;
  size: number;
  actorName?: string;
  createdAt?: string;
  // "project": tệp của Hộp việc/QLDA (API /api/projects/files); mặc định là tệp chat.
  source?: "workspace" | "project";
};

function blobOf(file: ViewerFile) {
  return file.source === "project" ? api.fetchProjectFile(file.id) : api.fetchAttachmentBlob(file.id);
}

async function download(file: ViewerFile) {
  const url = URL.createObjectURL(await blobOf(file));
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const MAX_ROWS = 1000;
const MAX_COLS = 60;
const MAX_TEXT = 512 * 1024;
const MAX_PDF_PAGES = 50;

type Sheet = { name: string; rows: string[][]; totalRows: number; totalCols: number };
type Loaded =
  | { kind: "image"; url: string }
  | { kind: "pdf"; url: string; pdf: PDFDocumentProxy }
  | { kind: "word"; html: string; warnings: number }
  | { kind: "sheet"; sheets: Sheet[] }
  | { kind: "text"; text: string; truncated: boolean }
  | { kind: "unsupported" };

// Thư viện Word/Excel nặng nên chỉ tải khi mở đúng loại file (Vite tách chunk).
async function render(file: ViewerFile, blob: Blob): Promise<Loaded> {
  const kind = viewerKind(file.name, file.type);
  if (kind === "image") return { kind, url: URL.createObjectURL(blob) };
  if (kind === "pdf") {
    // pdf.js vẽ từng trang ra canvas: chạy cả trên Chrome Android/Safari iOS,
    // nơi PDF trong iframe không hiển thị. Bản 6 tự dò eval nên vẫn hợp CSP.
    const [pdfjs, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const data = new Uint8Array(await blob.arrayBuffer());
    const pdf = await pdfjs.getDocument({ data: data.slice() }).promise;
    return { kind, pdf, url: URL.createObjectURL(new Blob([data], { type: "application/pdf" })) };
  }
  if (kind === "word") {
    const [{ default: mammoth }, { default: DOMPurify }] = await Promise.all([
      import("mammoth/mammoth.browser.js"),
      import("dompurify"),
    ]);
    const result = await mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() });
    // HTML từ tệp người dùng tải lên: luôn làm sạch trước khi hiển thị.
    const html = DOMPurify.sanitize(result.value, { USE_PROFILES: { html: true }, FORBID_TAGS: ["style", "form", "input"] });
    return { kind, html, warnings: result.messages.length };
  }
  if (kind === "sheet") {
    const XLSX = await import("xlsx");
    const book = XLSX.read(await blob.arrayBuffer(), { type: "array", cellDates: true, dense: true });
    // Định dạng ngày dựng sẵn của Excel (mã 14/22, "m/d/yy") hiển thị theo
    // ngôn ngữ máy; trên máy tiếng Việt là dd/mm/yyyy. Định dạng tự đặt giữ nguyên.
    const pad = (n: number) => String(n).padStart(2, "0");
    for (const name of book.SheetNames)
      for (const row of (book.Sheets[name]["!data"] || []) as ({ t?: string; v?: unknown; z?: unknown; w?: string } | undefined)[][])
        for (const cell of row || []) {
          const builtin = /^m\/d\/yy( h:mm)?$/.exec(String(cell?.z ?? "m/d/yy"));
          if (!cell || cell.t !== "d" || !(cell.v instanceof Date) || !builtin) continue;
          const d = cell.v;
          cell.w = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}${builtin[1] ? ` ${pad(d.getHours())}:${pad(d.getMinutes())}` : ""}`;
        }
    const sheets = book.SheetNames.map((name) => {
      const all = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], {
        header: 1,
        raw: false,
        defval: "",
        blankrows: true,
        dateNF: "dd/mm/yyyy",
      });
      const totalCols = all.reduce((max, row) => Math.max(max, row.length), 0);
      return {
        name,
        totalRows: all.length,
        totalCols,
        rows: all.slice(0, MAX_ROWS).map((row) => row.slice(0, MAX_COLS).map((cell) => String(cell ?? ""))),
      };
    });
    return { kind, sheets };
  }
  if (kind === "text") {
    const text = await blob.slice(0, MAX_TEXT).text();
    return { kind, text, truncated: blob.size > MAX_TEXT };
  }
  return { kind: "unsupported" };
}

function PdfPage({ pdf, number }: { pdf: PDFDocumentProxy; number: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let task: { cancel: () => void } | undefined;
    let alive = true;
    pdf.getPage(number).then((page) => {
      const el = canvas.current;
      if (!alive || !el) return;
      const width = Math.min(el.parentElement?.clientWidth || 900, 900);
      const base = page.getViewport({ scale: 1 });
      const ratio = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale: (width / base.width) * ratio });
      el.width = viewport.width;
      el.height = viewport.height;
      el.style.width = `${viewport.width / ratio}px`;
      const rendering = page.render({ canvas: el, viewport });
      task = rendering;
      rendering.promise.catch(() => undefined);
    });
    return () => {
      alive = false;
      task?.cancel();
    };
  }, [pdf, number]);
  return <canvas ref={canvas} aria-label={`Trang ${number}`} />;
}

export function FileViewer({ file, onClose }: { file: ViewerFile; onClose: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [error, setError] = useState("");
  const [sheetIndex, setSheetIndex] = useState(0);

  useEffect(() => {
    let alive = true;
    let url = "";
    let pdf: PDFDocumentProxy | undefined;
    setLoaded(undefined);
    setError("");
    blobOf(file)
      .then((blob) => render(file, blob))
      .then((result) => {
        if ("url" in result) url = result.url;
        if (result.kind === "pdf") pdf = result.pdf;
        if (alive) setLoaded(result);
        else {
          if (url) URL.revokeObjectURL(url);
          void pdf?.loadingTask.destroy();
        }
      })
      .catch((reason) => alive && setError(reason instanceof Error ? reason.message : "Không mở được tệp"));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
      void pdf?.loadingTask.destroy();
    };
  }, [file.id]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  const ext = file.name.split(".").pop()?.toUpperCase().slice(0, 4) || "FILE";
  const sheet = loaded?.kind === "sheet" ? loaded.sheets[sheetIndex] : undefined;
  return (
    <div className="wc-viewer" role="dialog" aria-modal="true" aria-label={`Xem ${file.name}`}>
      <header>
        <span className="wc-ext">{ext}</span>
        <span className="wc-viewer-title">
          <b title={file.name}>{file.name}</b>
          <small>
            {file.size > 0 && fileSize(file.size)}
            {file.actorName && `${file.size > 0 ? " · " : ""}${file.actorName}`}
            {file.createdAt && ` · ${new Date(file.createdAt).toLocaleString("vi-VN")}`}
          </small>
        </span>
        {loaded && "url" in loaded && (
          <a className="wc-viewer-btn" href={loaded.url} target="_blank" rel="noopener noreferrer">
            ↗ Mở tab mới
          </a>
        )}
        <button type="button" className="wc-viewer-btn" onClick={() => void download(file)}>
          ⬇ Tải xuống
        </button>
        <button type="button" className="wc-viewer-close" aria-label="Đóng" onClick={onClose}>
          ×
        </button>
      </header>
      <div className={`wc-viewer-body kind-${loaded?.kind || "loading"}`}>
        {error && <p className="wc-viewer-note">Không mở được tệp: {error}</p>}
        {!loaded && !error && <p className="wc-viewer-note">Đang mở tệp…</p>}
        {loaded?.kind === "image" && <img src={loaded.url} alt={file.name} />}
        {loaded?.kind === "pdf" && (
          <div className="wc-pdf">
            {Array.from({ length: Math.min(loaded.pdf.numPages, MAX_PDF_PAGES) }, (_, i) => (
              <PdfPage key={i} pdf={loaded.pdf} number={i + 1} />
            ))}
            {loaded.pdf.numPages > MAX_PDF_PAGES && (
              <p className="wc-viewer-note">
                Đang hiển thị {MAX_PDF_PAGES}/{loaded.pdf.numPages} trang. Bấm “Mở tab mới” hoặc tải xuống để xem toàn bộ.
              </p>
            )}
          </div>
        )}
        {loaded?.kind === "word" && (
          <article className="wc-doc">
            {loaded.warnings > 0 && (
              <p className="wc-doc-note">Bản xem trước có thể khác bản gốc về định dạng. Tải xuống để xem đầy đủ.</p>
            )}
            <div dangerouslySetInnerHTML={{ __html: loaded.html }} />
          </article>
        )}
        {loaded?.kind === "sheet" && sheet && (
          <div className="wc-sheet">
            <div className="wc-sheet-scroll">
              <table>
                <thead>
                  <tr>
                    <th />
                    {Array.from({ length: Math.min(sheet.totalCols, MAX_COLS) }, (_, i) => (
                      <th key={i}>{columnName(i)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sheet.rows.map((row, r) => (
                    <tr key={r}>
                      <th>{r + 1}</th>
                      {Array.from({ length: Math.min(sheet.totalCols, MAX_COLS) }, (_, c) => (
                        <td key={c} title={row[c] || undefined}>
                          {row[c]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {sheet.totalRows === 0 && <p className="wc-viewer-note">Trang tính trống.</p>}
            </div>
            {(sheet.totalRows > MAX_ROWS || sheet.totalCols > MAX_COLS) && (
              <p className="wc-sheet-note">
                Đang hiển thị {Math.min(sheet.totalRows, MAX_ROWS)}/{sheet.totalRows} dòng và {Math.min(sheet.totalCols, MAX_COLS)}/
                {sheet.totalCols} cột. Tải xuống để xem toàn bộ.
              </p>
            )}
            <nav className="wc-sheet-tabs">
              {loaded.sheets.map((s, i) => (
                <button key={s.name} type="button" className={i === sheetIndex ? "is-on" : ""} onClick={() => setSheetIndex(i)}>
                  {s.name}
                </button>
              ))}
            </nav>
          </div>
        )}
        {loaded?.kind === "text" && (
          <pre className="wc-text-view">
            {loaded.text}
            {loaded.truncated && "\n\n… (đã cắt bớt, tải xuống để xem toàn bộ)"}
          </pre>
        )}
        {loaded?.kind === "unsupported" && (
          <div className="wc-viewer-note">
            <p>Chưa xem trước được định dạng .{ext.toLowerCase()} trong trình duyệt.</p>
            <p>Hỗ trợ: Word (.docx), Excel (.xlsx, .xls, .csv), PDF, ảnh và tệp văn bản.</p>
            <button type="button" className="wc-viewer-btn" onClick={() => void download(file)}>
              ⬇ Tải xuống để mở
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
