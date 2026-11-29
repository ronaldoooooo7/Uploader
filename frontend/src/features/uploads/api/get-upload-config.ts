import { queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import type { ClientConfig } from "@/types/api";

export const getUploadConfig = async (): Promise<ClientConfig> =>
  (await api.get<ClientConfig>("/uploads/config/")).data;

export const getUploadConfigQueryOptions = () =>
  queryOptions({ queryKey: ["upload-config"], queryFn: getUploadConfig });

export const useUploadConfig = (open: boolean) =>
  useQuery({ ...getUploadConfigQueryOptions(), enabled: open });
