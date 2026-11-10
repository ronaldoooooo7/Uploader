import { keepPreviousData, queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import type { QueryConfig } from "@/lib/react-query";
import type { ElasticRecords } from "@/types/api";

export interface RecordsPage {
  page: number;
  pageSize: number;
}

export const getRecords = async ({ page, pageSize }: RecordsPage): Promise<ElasticRecords> =>
  (await api.get<ElasticRecords>("/elastic/records/", { params: { page, page_size: pageSize } })).data;

export const getRecordsQueryOptions = (page: RecordsPage) =>
  queryOptions({ queryKey: ["elastic-records", page], queryFn: () => getRecords(page) });

export const useRecords = (page: RecordsPage, queryConfig?: QueryConfig<typeof getRecordsQueryOptions>) =>
  useQuery({ ...getRecordsQueryOptions(page), placeholderData: keepPreviousData, ...queryConfig });
