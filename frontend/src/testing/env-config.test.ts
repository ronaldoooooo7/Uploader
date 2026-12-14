// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vitest";

import viteConfig, { loadLocalEnv } from "../../vite.config";

it("disables Vite .env autoloading and loads .env.local without overwriting existing vars", () => {
  const resolved =
    typeof viteConfig === "function" ? viteConfig({ command: "serve", mode: "test" }) : viteConfig;
  expect(resolved.envDir).toBe(false);

  const dir = mkdtempSync(join(tmpdir(), "uploader-env-"));
  try {
    const localFile = join(dir, ".env.local");
    const ignoredDotEnv = join(dir, ".env");
    writeFileSync(ignoredDotEnv, "VITE_API_URL=http://should-not-load\n");
    writeFileSync(localFile, "VITE_API_URL=/local-api\nVITE_HISTORY_REFRESH_MS=9000\n");

    const env: Record<string, string | undefined> = { VITE_HISTORY_REFRESH_MS: "12000" };
    loadLocalEnv(localFile, env);

    expect(env.VITE_API_URL).toBe("/local-api");
    expect(env.VITE_HISTORY_REFRESH_MS).toBe("12000");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
