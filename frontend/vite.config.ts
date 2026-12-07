import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Environment variables (VITE_*) are read from the repository root .env (rule R13).
// In production nginx serves the build and proxies /api to the backend (same origin).
export default defineConfig({
  plugins: [react()],
  envDir: "..",
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  build: { chunkSizeWarningLimit: 1500 }, // one bundle is fine on the internal network
  worker: { format: "es" },
  server: {
    port: 8080,
    proxy: {
      "/api": { target: "http://localhost:8000", changeOrigin: false },
      "/static": { target: "http://localhost:8000", changeOrigin: false },
      // D45 same-origin file transfer (like the nginx location /uploads/): the signed
      // part-PUT URLs point at this origin, so forward them to MinIO UNCHANGED - same path
      // and same Host header (changeOrigin: false keeps the browser's Host; it is part of
      // the S3 signature). The path is the bucket name (MINIO_BUCKET in .env = uploads);
      // keep the two in sync. Harmless when MINIO_SAME_ORIGIN_BROWSER=false (unused).
      "/uploads": { target: "http://localhost:9000", changeOrigin: false },
    },
  },
  preview: {
    proxy: {
      "/api": { target: "http://localhost:8000", changeOrigin: false },
      "/static": { target: "http://localhost:8000", changeOrigin: false },
      "/uploads": { target: "http://localhost:9000", changeOrigin: false },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/testing/setup-tests.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/testing/**", "src/types/**", "src/**/*.test.*"],
      reporter: ["text", "json-summary"],
      reportsDirectory: "../test_results/frontend/coverage",
    },
  },
});
