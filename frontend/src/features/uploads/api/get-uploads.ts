import { keepPreviousData, queryOptions, useQuery } from "@tanstack/react-query";

import { env } from "@/config/env";
import { api } from "@/lib/api-client";
import type { QueryConfig } from "@/lib/react-query";
import type { Page, Upload, UploadState } from "@/types/api";

/**
 * Sort + filters for the history table (all server-side, so they apply to every page, not
 * just the loaded one). Empty/absent values are not sent.
 */
export interface UploadsQuery {
  page: number;
  pageSize: number;
  /** `name` | `size` | `tags` | `priority` | `state` | `lines` | `user` | `started`, `-` prefix = descending. */
  ordering: string;
  name: string;
  /** Tags the row must have any of (any-of match server-side). */
  tags: string[];
  user: string;
  states: UploadState[];
  sizeMinMb: number | null;
  sizeMaxMb: number | null;
  priorityMin: number | null;
  priorityMax: number | null;
  startedAfter: string | null; // YYYY-MM-DD
  startedBefore: string | null; // YYYY-MM-DD
}

export const getUploads = async (query: UploadsQuery): Promise<Page<Upload>> => {
  const params: Record<string, string | number> = {
    page: query.page,
    page_size: query.pageSize,
    ordering: query.ordering,
  };
  if (query.name.trim()) params.name = query.name.trim();
  // Normalize: trim each tag, drop empties, re-join. (Handles stray spaces / blank entries.)
  const tags = query.tags
    .flatMap((t) => t.split(","))
    .map((t) => t.trim())
    .filter(Boolean);
  if (tags.length) params.tags = tags.join(",");
  if (query.user.trim()) params.user = query.user.trim();
  if (query.states.length) params.state = query.states.join(",");
  if (query.sizeMinMb !== null) params.size_min = query.sizeMinMb;
  if (query.sizeMaxMb !== null) params.size_max = query.sizeMaxMb;
  if (query.priorityMin !== null) params.priority_min = query.priorityMin;
  if (query.priorityMax !== null) params.priority_max = query.priorityMax;
  if (query.startedAfter) params.started_after = query.startedAfter;
  if (query.startedBefore) params.started_before = query.startedBefore;
  const { data } = await api.get<Page<Upload>>("/uploads/", { params });
  return data;
};

export const uploadsQueryKey = ["uploads"] as const;

export const getUploadsQueryOptions = (query: UploadsQuery) =>
  queryOptions({ queryKey: [...uploadsQueryKey, query], queryFn: () => getUploads(query) });

export const useUploads = (query: UploadsQuery, queryConfig?: QueryConfig<typeof getUploadsQueryOptions>) =>
  useQuery({
    ...getUploadsQueryOptions(query),
    refetchInterval: env.HISTORY_REFRESH_MS,
    placeholderData: keepPreviousData,
    ...queryConfig,
  });
