export type Tech = { name: string; version: string | null; category: string };
export type Subdomain = {
  subdomain: string;
  loginPage: string | null;
  sensitivity: string | null;
  technologies: Tech[];
  technology?: string;
  /** Records behind this login page (live Elastic mode); null/undefined until loaded. */
  recordCount?: number | null;
};

const countryNames = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });

export function countryLabel(value: string) {
  const code = value.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return value;
  const name = countryNames.of(code);
  return name ? code + " - " + name : value;
}

const timestamp = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
export function auditTimestamp(value: string | null | undefined) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? timestamp.format(date) : "\u2014";
}
export type Target = {
  domain: string;
  recordCount?: number | null;
  suffix: string;
  enriched: boolean;
  business: string | null;
  company: string | null;
  nationality: string | null;
  language: string | null;
  discoveredAt: string | null;
  subdomains: Subdomain[];
  technologies: (Tech & { count: number })[];
  loginPages: (string | null)[];
};
export type CredentialRecord = {
  id: string;
  target: string;
  subdomain: string | null;
  url: string;
  sensitivity: string | null;
  username?: string;
  password?: string;
  status: string | null;
  discoveredAt: string | null;
  validatedAt: string | null;
  suffix?: string | null;
  port?: string | null;
  modifiedAt?: string | null;
};
export type Job = {
  id: string;
  jobId?: string | null;
  loginPage: string;
  sensitivity: string;
  target: string;
  subdomain: string;
  stage: string;
  priority: number;
  selectedStatuses?: string[];
  createdAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  screenshots: { id: string; username: string; capturedAt: string }[];
  total?: number;
  checked?: number;
  unchecked?: number;
  valid?: number;
  invalid?: number;
};
export type AuditJob = {
  jobId: string;
  totalCount: number;
  processedCount: number;
  validCount: number;
  status: string;
  domainCount: number;
  subdomainCount: number;
  domains: string[];
  priority: number;
  createdAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  stageCounts?: Record<string, number>;
};
export type SubdomainComment = {
  id: string;
  author: string;
  timestamp: string;
  text: string;
};
export type ConsoleData = {
  source: "elastic";
  targets: Target[];
  audits: Job[];
  counts?: { targets: number; records: number | null; jobs: number; stages: Record<string, number> };
};

export function href(path: string, filters: Record<string, string> = {}) {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString();
  return query ? path + "?" + query : path;
}

export function inPeriod(value: string | null, from: string | null, until: string | null) {
  if (!from && !until) return true;
  return !!value && (!from || value >= from) && (!until || value < until);
}

export function processingTime(job: Job) {
  return job.endedAt ?? job.startedAt ?? job.createdAt;
}

export function stageAt(job: Job, instant: string) {
  if (!job.createdAt || job.createdAt >= instant) return null;
  if (!job.startedAt || job.startedAt >= instant) return "queued";
  if (!job.endedAt || job.endedAt >= instant) return "running";
  return "done";
}
export function matchCount(value: number, term: string) {
  const range = /^(\d+)\s*-\s*(\d+)$/.exec(term);
  if (range) return value >= Number(range[1]) && value <= Number(range[2]);
  const comparison = /^(>=|<=|>|<|=)?\s*(\d+)$/.exec(term);
  if (!comparison) return false;
  const limit = Number(comparison[2]);
  switch (comparison[1]) {
    case ">=":
      return value >= limit;
    case "<=":
      return value <= limit;
    case ">":
      return value > limit;
    case "<":
      return value < limit;
    default:
      return value === limit;
  }
}
