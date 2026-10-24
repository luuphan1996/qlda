import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  base: "/workspace/",
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        // Gateway không biết MIME của ".mjs" (trả octet-stream) nên trình duyệt
        // từ chối nạp worker của pdf.js. Xuất thành ".js" để dùng MIME sẵn có.
        assetFileNames: (asset) =>
          (asset.names?.[0] || asset.name || "").endsWith(".mjs")
            ? "assets/[name]-[hash].js"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
});
