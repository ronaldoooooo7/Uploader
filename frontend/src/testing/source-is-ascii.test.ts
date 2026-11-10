// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

// Run 5 (2026-11-09): Prettier measured "ambiguous width" characters (middle dot) differently on
// Windows and in the Linux container, so `format:check` passed locally and failed in Docker.
// Keep the source ASCII; write display characters as escapes (middle dot: see SEP in utils/format.ts).
const SRC = join(process.cwd(), "src"); // vitest runs from frontend/

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

it("frontend source files contain only ASCII characters", () => {
  const offenders = sourceFiles(SRC).flatMap((file) =>
    readFileSync(file, "utf-8")
      .split("\n")
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => [...line].some((char) => char.charCodeAt(0) > 127))
      .map(({ index }) => `${file.slice(SRC.length)}:${index + 1}`),
  );
  expect(offenders).toEqual([]);
});
