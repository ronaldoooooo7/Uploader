// All runtime settings of the UI. Values come from VITE_* keys in the repository root .env
// (rule R13) and are baked in at build time; nothing here is hard-coded per environment.
const read = (key: string): string | undefined => {
  const value = (import.meta.env as Record<string, string | undefined>)[key];
  return value === undefined || value === "" ? undefined : value;
};

const number = (key: string, fallback: number): number => {
  const value = Number(read(key));
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

export const env = {
  /** Base URL of the backend API. Default: same origin, proxied by nginx. */
  API_URL: (read("VITE_API_URL") ?? "/api").replace(/\/+$/, ""),
  /** Upload history refresh interval. */
  HISTORY_REFRESH_MS: number("VITE_HISTORY_REFRESH_MS", 5000),
  /** Summary cards refresh interval. */
  STATS_REFRESH_MS: number("VITE_STATS_REFRESH_MS", 10000),
  /** File parts sent to MinIO at the same time, per upload. */
  UPLOAD_PARALLEL_PARTS: number("VITE_UPLOAD_PARALLEL_PARTS", 2),
} as const;
