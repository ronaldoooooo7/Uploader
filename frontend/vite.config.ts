import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";
import { parseEnv } from "node:util";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localEnvPath = path.resolve(__dirname, "..", ".env.local");

export function loadLocalEnv(
  envPath = localEnvPath,
  targetEnv: Record<string, string | undefined> = process.env,
) {
  if (!fs.existsSync(envPath)) return;
  const parsed = parseEnv(fs.readFileSync(envPath, "utf-8"));
  for (const [key, value] of Object.entries(parsed)) {
    if (value !== undefined && targetEnv[key] === undefined) {
      targetEnv[key] = value;
    }
  }
}

// Local dev/preview reads .env.local exclusively (never .env) by disabling Vite's built-in
// envDir discovery; Docker builds inject VITE_* from .env.docker via build args.
export default defineConfig(({ mode }) => {
  if (mode !== "test") {
    loadLocalEnv();
  }
  const frontendPort = Number(process.env.FRONTEND_PORT || 8080);
  const backendPort = process.env.BACKEND_PORT || "8000";
  const minioPort = process.env.MINIO_API_PORT || "9000";
  const minioBucket = (process.env.MINIO_BUCKET || "uploads").replace(/^\/+|\/+$/g, "") || "uploads";
  const proxy = {
    "/api": { target: `http://localhost:${backendPort}`, changeOrigin: false },
    "/static": { target: `http://localhost:${backendPort}`, changeOrigin: false },
    // D45 same-origin file transfer (like the nginx location /uploads/): the signed
    // part-PUT URLs point at this origin, so forward them to MinIO UNCHANGED - same path
    // and same Host header (changeOrigin: false keeps the browser's Host; it is part of
    // the S3 signature). Harmless when MINIO_SAME_ORIGIN_BROWSER=false (unused).
    [`/${minioBucket}`]: { target: `http://localhost:${minioPort}`, changeOrigin: false },
  };
  return {
    plugins: [react()],
    envDir: false,
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    build: { chunkSizeWarningLimit: 1500 }, // one bundle is fine on the internal network
    server: {
      port: frontendPort,
      proxy,
    },
    preview: {
      proxy,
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
  };
});
