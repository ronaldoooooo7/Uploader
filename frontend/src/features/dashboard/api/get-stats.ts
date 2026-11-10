import { queryOptions, useQuery } from "@tanstack/react-query";

import { env } from "@/config/env";
import { api } from "@/lib/api-client";
import type { QueryConfig } from "@/lib/react-query";
import type { Stats } from "@/types/api";

export const getStats = async (): Promise<Stats> => (await api.get<Stats>("/stats/")).data;

export const statsQueryKey = ["stats"] as const;

export const getStatsQueryOptions = () => queryOptions({ queryKey: statsQueryKey, queryFn: getStats });

export const useStats = (queryConfig?: QueryConfig<typeof getStatsQueryOptions>) =>
  useQuery({ ...getStatsQueryOptions(), refetchInterval: env.STATS_REFRESH_MS, ...queryConfig });
