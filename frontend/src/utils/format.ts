import dayjs from "dayjs";

const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"];

// Display characters are written as escapes so the source stays ASCII: Prettier measures
// "ambiguous width" characters differently per platform, which made formatting checks flaky.
/** Separator between items in one line of text: space, middle dot (U+00B7), space. */
export const SEP = " \u00b7 ";

/** 1024-based sizes: 1536 -> "1.50 KB". */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return "\u2014";
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${UNITS[unit]}`;
}

/** 3725 -> "1h 2m"; under a minute -> "< 1m". */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return "\u2014";
  if (seconds < 60) return "< 1m";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function formatNumber(value: number | null | undefined): string {
  return value === null || value === undefined ? "\u2014" : value.toLocaleString("en-US");
}

const COUNT_SCALES: [number, string][] = [
  [1_000_000_000, "b"],
  [1_000_000, "m"],
  [1_000, "k"],
];

/** Compact counts: 1100 -> "1.1k", 8700000 -> "8.7m", 3100000000 -> "3.1b". */
export function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "\u2014";
  const magnitude = Math.abs(value);
  for (const [size, suffix] of COUNT_SCALES) {
    if (magnitude >= size) return (value / size).toFixed(1).replace(/\.0$/, "") + suffix;
  }
  return String(value);
}

export function formatDate(value: string | null | undefined): string {
  return value ? dayjs(value).format("YYYY-MM-DD HH:mm") : "\u2014";
}
