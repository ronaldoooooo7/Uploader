import { keepPreviousData, queryOptions, useQuery } from "@tanstack/react-query";

import { env } from "@/config/env";
import { api } from "@/lib/api-client";
import type { QueryConfig } from "@/lib/react-query";
import type { Page, Upload } from "@/types/api";

export interface UploadsPage {
  page: number;
  pageSize: number;
}

export const getUploads = async ({ page, pageSize }: UploadsPage): Promise<Page<Upload>> => {
  const { data } = await api.get<Page<Upload>>("/uploads/", { params: { page, page_size: pageSize } });
  return data;
};

export const uploadsQueryKey = ["uploads"] as const;

export const getUploadsQueryOptions = (page: UploadsPage) =>
  queryOptions({ queryKey: [...uploadsQueryKey, page], queryFn: () => getUploads(page) });

export const useUploads = (page: UploadsPage, queryConfig?: QueryConfig<typeof getUploadsQueryOptions>) =>
  useQuery({
    ...getUploadsQueryOptions(page),
    refetchInterval: env.HISTORY_REFRESH_MS,
    placeholderData: keepPreviousData,
    ...queryConfig,
  });
