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
  server: {
    port: 8080,
    proxy: { "/api": "http://localhost:8000", "/static": "http://localhost:8000" },
  },
  preview: {
    proxy: { "/api": "http://localhost:8000", "/static": "http://localhost:8000" },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/testing/setup-tests.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
  },
});
