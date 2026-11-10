import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { statsQueryKey } from "@/features/dashboard/api/get-stats";
import { SummaryCards } from "@/features/dashboard/components/summary-cards";
import { UploadsTable } from "@/features/uploads/components/uploads-table";

/** Upload History page: features are composed here, at the app level (they never import each other). */
export function UploadsRoute() {
  const queryClient = useQueryClient();
  const refreshStats = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: statsQueryKey }),
    [queryClient],
  );
  return (
    <>
      <SummaryCards />
      <UploadsTable onChanged={refreshStats} />
    </>
  );
}
