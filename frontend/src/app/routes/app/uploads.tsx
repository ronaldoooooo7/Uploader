import { useQueryClient } from "@tanstack/react-query";
import { Alert } from "antd";
import { useCallback, useEffect } from "react";

import { statsQueryKey } from "@/features/dashboard/api/get-stats";
import { SummaryCards } from "@/features/dashboard/components/summary-cards";
import { uploadsQueryKey } from "@/features/uploads/api/get-uploads";
import { useRefreshReaderStatus } from "@/features/uploads/api/refresh-reader-status";
import { UploadsTable } from "@/features/uploads/components/uploads-table";
import { describeError } from "@/lib/api-error";

/** Upload History page: features are composed here, at the app level (they never import each other). */
export function UploadsRoute() {
  const queryClient = useQueryClient();
  const { isSuccess, dataUpdatedAt, error } = useRefreshReaderStatus();
  useEffect(() => {
    if (!isSuccess) return;
    void queryClient.invalidateQueries({ queryKey: uploadsQueryKey });
    void queryClient.invalidateQueries({ queryKey: statsQueryKey });
  }, [queryClient, isSuccess, dataUpdatedAt]);
  const refreshStats = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: statsQueryKey }),
    [queryClient],
  );
  return (
    <>
      {error && (
        <Alert
          type="warning"
          showIcon
          title="Unable to refresh Reader status"
          description={describeError(error)}
          style={{ marginBottom: 16 }}
        />
      )}
      <SummaryCards />
      <UploadsTable onChanged={refreshStats} />
    </>
  );
}
