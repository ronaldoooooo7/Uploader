import { useEffect } from "react";

import { useUploadJobs } from "../stores/upload-jobs";

/** Ask before closing the tab while an upload runs (it can be resumed later, but must be re-picked). */
export function useLeavePageWarning() {
  const running = useUploadJobs((state) =>
    Object.values(state.jobs).some((job) => job.status === "uploading"),
  );
  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);
}
