import { queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { useUser } from "@/lib/auth";
import type { ConsoleData, Inventory, Job, SampleRecord, Target } from "../inventory";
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

export function useAuditRecords(
  params: URLSearchParams,
  enabled: boolean,
  source: ConsoleData["source"] = "sample",
) {
  const id = useUser().data?.id;
  // Both sources use the same AST; the backend compiles it to SQL (sample) or an ES query (elastic).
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
    queryKey: ["audit-records", id, source, request.toString()],
    enabled: enabled && id !== undefined,
    queryFn: async ({ signal }) =>
      (
        await api.get<{
          source: ConsoleData["source"];
          count: number;
          results: SampleRecord[];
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

export function useSubdomainComments(hostname: string, enabled: boolean) {
  const id = useUser().data?.id;
  return useQuery({
    queryKey: ["audit-comments", id, hostname],
    enabled: enabled && id !== undefined,
    queryFn: async ({ signal }) =>
      (
        await api.get<{ results: Inventory["comments"][string] }>(
          "/audit/subdomains/" + encodeURIComponent(hostname) + "/comments/",
          { signal },
        )
      ).data,
  });
}
