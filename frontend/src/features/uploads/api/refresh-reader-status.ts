import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";

export const refreshReaderStatus = async () => (await api.post("/uploads/refresh-reader-status/")).data;

export function useRefreshReaderStatus() {
  // A page visit requests fresh Reader state once. Share the in-flight request
  // across StrictMode mounts; background table refetches do not repeat this call.
  return useQuery({
    queryKey: ["reader-page-refresh"],
    queryFn: refreshReaderStatus,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
