import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { crx } from "@crxjs/vite-plugin";
import manifest from "./manifest.config.ts";
import { fileURLToPath } from "node:url";
const resolve = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  plugins: [react(), crx({ manifest })],
  resolve: {
    alias: {
      "@": resolve("../src"),
      "~": resolve("./src"),
      "@mediapipe/tasks-vision": resolve(
        "./node_modules/@mediapipe/tasks-vision/vision_bundle.mjs",
      ),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: { input: { runner: resolve("./src/analysis/runner.html") } },
  },
  worker: { format: "iife" },
  server: { port: 5173, strictPort: true },
});
