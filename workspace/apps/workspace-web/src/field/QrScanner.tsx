import { useEffect, useRef, useState } from "react";

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type JsQr = (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null;
declare global {
  interface Window {
    BarcodeDetector?: new (options: { formats: string[] }) => Detector;
    jsQR?: JsQr;
  }
}

// jsQR dùng chung với web QLDA (services/web-admin/src/vendor), cùng origin nên hợp CSP.
function loadJsQr() {
  if (window.jsQR) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/vendor/jsqr.js?v=1.4.0";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Không tải được bộ đọc QR"));
    document.head.appendChild(script);
  });
}

// Camera sau của điện thoại → đọc QR liên tục; gọi onScan mỗi mã mới (cách nhau ≥1,5 giây).
export function QrScanner({ onScan, onClose }: { onScan: (value: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stream: MediaStream | undefined;
    let stopped = false;
    let frame = 0;
    const last = { value: "", at: 0 };
    const canvas = document.createElement("canvas");
    const emit = (value: string) => {
      const now = Date.now();
      if (value === last.value && now - last.at < 1500) return;
      last.value = value;
      last.at = now;
      navigator.vibrate?.(60);
      onScan(value);
    };
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Trình duyệt không cho dùng camera (cần mở qua https).");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const detector = window.BarcodeDetector ? new window.BarcodeDetector({ formats: ["qr_code"] }) : null;
        if (!detector) await loadJsQr();
        const tick = async () => {
          if (stopped || !video.current) return;
          const v = video.current;
          if (v.readyState >= 2) {
            if (detector) {
              const codes = await detector.detect(v).catch(() => []);
              if (codes[0]?.rawValue) emit(codes[0].rawValue);
            } else if (window.jsQR) {
              canvas.width = v.videoWidth;
              canvas.height = v.videoHeight;
              const ctx = canvas.getContext("2d", { willReadFrequently: true });
              if (ctx && canvas.width) {
                ctx.drawImage(v, 0, 0);
                const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const code = window.jsQR(image.data, image.width, image.height);
                if (code?.data) emit(code.data);
              }
            }
          }
          frame = window.setTimeout(() => void tick(), 250);
        };
        void tick();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Không mở được camera");
      }
    })();
    return () => {
      stopped = true;
      window.clearTimeout(frame);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onScan]);

  return (
    <div className="fd-scanner">
      {error ? <p className="fd-error">{error}</p> : <video ref={video} playsInline muted aria-label="Camera quét QR" />}
      <button type="button" className="fd-btn ghost" onClick={onClose}>Tắt camera</button>
    </div>
  );
}
