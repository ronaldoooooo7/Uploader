import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// In production nginx serves the build and proxies /api to the backend (same origin).
// `npm run dev` proxies /api to a backend on localhost:8000.
export default defineConfig({
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1500 }, // one bundle is fine on the internal network
  server: {
    port: 8080,
    proxy: { "/api": "http://localhost:8000", "/static": "http://localhost:8000" },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
