import { queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { useUser } from "@/lib/auth";
import type { AuditJob, ConsoleData, CredentialRecord, Job, SubdomainComment, Target } from "../inventory";
import { withServerSearch } from "../server-search";

type MetadataRank = { domain: string; records: number; valid: number; checked: number };
export type MetadataSummary = {
  total: number;
  valid: number;
  invalid: number;
  untried: number;
  unknown: number;
  periods: { current: number; previous: number; valid_current: number; valid_previous: number };
  timeline: { processed: number; valid: number }[];
  top_records: MetadataRank[];
  top_valid: MetadataRank[];
};

export function useMetadataSummary(params: URLSearchParams, enabled: boolean) {
  const id = useUser().data?.id;
  return useQuery({
    queryKey: ["audit-metadata-summary", id, params.toString()],
    enabled: enabled && id !== undefined,
    queryFn: async ({ signal }) =>
      (await api.get<MetadataSummary>("/audit/metadata-summary/", { params, signal })).data,
  });
}

export const getConsole = async (signal?: AbortSignal) =>
  (await api.get<ConsoleData>("/audit/console/", { signal })).data;

export const consoleOptions = (id?: number) =>
  queryOptions({
    queryKey: ["audit-console", id],
    queryFn: ({ signal }) => getConsole(signal),
    enabled: id !== undefined,
    staleTime: 15_000,
  });

export function useAuditRecords(params: URLSearchParams, enabled: boolean) {
  const id = useUser().data?.id;
  // The backend compiles the AST into an Elasticsearch query.
  const request = withServerSearch(params, "records");
  for (const [key, alias] of [
    ["from", "start"],
    ["until", "end"],
  ]) {
    const value = request.get(key);
    if (value) request.set(alias, value);
    request.delete(key);
  }
  return useQuery({
    queryKey: ["audit-records", id, request.toString()],
    enabled: enabled && id !== undefined,
    queryFn: async ({ signal }) =>
      (
        await api.get<{
          source: ConsoleData["source"];
          count: number;
          results: CredentialRecord[];
          elapsedMs?: number;
        }>("/audit/records/", { params: request, signal })
      ).data,
  });
}

export function useAuditTarget(domain: string) {
  const id = useUser().data?.id;
  return useQuery({
    queryKey: ["audit-target", id, domain],
    enabled: id !== undefined,
    queryFn: async ({ signal }) =>
      (
        await api.get<{ target: Target; audits: Job[] }>(
          "/audit/targets/" + encodeURIComponent(domain) + "/",
          { signal },
        )
      ).data,
  });
}

export function useAuditPage<Row extends Target | Job>(
  kind: "targets" | "jobs",
  params: URLSearchParams,
  enabled: boolean,
  size: number,
) {
  const id = useUser().data?.id;
  const query = kind === "targets" ? withServerSearch(params, kind) : new URLSearchParams(params);
  if (!query.has("page_size")) query.set("page_size", String(size));
  const search = query.get("q");
  if (search) query.set("search", search);
  return useQuery({
    queryKey: ["audit-page", id, kind, query.toString()],
    enabled: enabled && id !== undefined,
    queryFn: async ({ signal }) =>
      (
        await api.get<{
          count: number;
          results: Row[];
          stages?: Record<string, number>;
          elapsedMs?: number;
          source?: ConsoleData["source"];
        }>("/audit/" + kind + "/", { params: query, signal })
      ).data,
  });
}

export function useAuditJobs(params: URLSearchParams, enabled: boolean, size: number) {
  const id = useUser().data?.id;
  const query = new URLSearchParams(params);
  if (!query.has("page_size")) query.set("page_size", String(size));
  const search = query.get("q");
  if (search) query.set("search", search);
  return useQuery({
    queryKey: ["audit-jobs", id, query.toString()],
    enabled: enabled && id !== undefined,
    queryFn: async ({ signal }) =>
      (
        await api.get<{
          count: number;
          results: AuditJob[];
          stages?: Record<string, number>;
          elapsedMs?: number;
        }>("/audit/audit-jobs/", { params: query, signal })
      ).data,
  });
}

export function useAuditJobDetail(jobId: string, params: URLSearchParams, enabled: boolean, size: number) {
  const id = useUser().data?.id;
  const query = new URLSearchParams(params);
  if (!query.has("page_size")) query.set("page_size", String(size));
  const search = query.get("q");
  if (search) query.set("search", search);
  return useQuery({
    queryKey: ["audit-job-detail", id, jobId, query.toString()],
    enabled: enabled && id !== undefined && Boolean(jobId),
    queryFn: async ({ signal }) =>
      (
        await api.get<{
          job: AuditJob;
          count: number;
          results: Job[];
          stages?: Record<string, number>;
          elapsedMs?: number;
        }>("/audit/audit-jobs/" + encodeURIComponent(jobId) + "/", { params: query, signal })
      ).data,
  });
}

export function useSubdomainComments(hostname: string, enabled: boolean) {
  const id = useUser().data?.id;
  return useQuery({
    queryKey: ["audit-comments", id, hostname],
    enabled: enabled && id !== undefined,
    queryFn: async ({ signal }) =>
      (
        await api.get<{ results: SubdomainComment[] }>(
          "/audit/subdomains/" + encodeURIComponent(hostname) + "/comments/",
          { signal },
        )
      ).data,
  });
}
