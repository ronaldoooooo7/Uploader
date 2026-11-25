import sample from "./sample/inventory.json";

export type Tech = { name: string; version: string | null; category: string };
export type Subdomain = {
  subdomain: string;
  loginPage: string | null;
  sensitivity: string | null;
  technologies: Tech[];
};
export type Target = {
  domain: string;
  suffix: string;
  enriched: boolean;
  business: string | null;
  company: string | null;
  nationality: string | null;
  language: string | null;
  discoveredAt: string;
  subdomains: Subdomain[];
  technologies: (Tech & { count: number })[];
  loginPages: (string | null)[];
};
export type SampleRecord = (typeof sample.records)[number];
export type Job = {
  id: string;
  loginPage: string;
  sensitivity: string;
  target: string;
  subdomain: string;
  stage: string;
  priority: number;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  screenshots: { id: string; username: string; capturedAt: string }[];
};
export type Inventory = {
  targets: Target[];
  records: SampleRecord[];
  audits: Job[];
  comments: Record<string, { id: string; author: string; timestamp: string; text: string }[]>;
};
export const inventory: Inventory = sample;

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
  if (job.createdAt >= instant) return null;
  if (!job.startedAt || job.startedAt >= instant) return "queued";
  if (!job.endedAt || job.endedAt >= instant) return "running";
  return "done";
}
