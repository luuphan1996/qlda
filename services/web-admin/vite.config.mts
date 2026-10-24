import { defineConfig } from "vite";
import { cpSync, copyFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const configDir = fileURLToPath(new URL(".", import.meta.url));
const sourceDir = resolve(configDir, "src");
const outputDir = resolve(configDir, "dist");
const legacyScripts = [
  "security-bootstrap.js",
  "ui-catalog.js",
  "data-coordinator.js",
  "plan-cpm.js",
  "permission-matrix.js",
  "attendance-personnel.js",
  "project-scurve.js",
  "operations-cockpit.js",
  "app.js",
  "plan-builder-ui.js",
  "plan-wizard-model.js",
  "plan-phase-wizard.js",
];

export default defineConfig({
  root: sourceDir,
  plugins: [{
    name: "copy-qlda-legacy-runtime",
    closeBundle() {
      mkdirSync(outputDir, { recursive: true });
      ["recovery.html", "recovery.js", "recovery.css"].forEach((filename) => copyFileSync(resolve(sourceDir, filename), resolve(outputDir, filename)));
      legacyScripts.forEach((filename) => copyFileSync(resolve(sourceDir, filename), resolve(outputDir, filename)));
      cpSync(resolve(sourceDir, "vendor"), resolve(outputDir, "vendor"), { recursive: true });
    },
  }],
  build: {
    outDir: outputDir,
    emptyOutDir: true,
    sourcemap: true,
  },
});
