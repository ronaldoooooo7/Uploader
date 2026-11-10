// Uploads running in this browser tab. Lives outside the component tree, so an upload keeps
// going while the user switches pages.
import { create } from "zustand";

export type JobStatus = "uploading" | "done" | "error";

export interface UploadJob {
  uploadId: string;
  name: string;
  size: number;
  uploadedBytes: number;
  status: JobStatus;
  /** Retry reason while uploading, or the final error. */
  error: string;
}

interface UploadJobsState {
  jobs: Record<string, UploadJob>; // key: upload id
  put: (job: UploadJob) => void;
  update: (uploadId: string, patch: Partial<UploadJob>) => void;
  remove: (uploadId: string) => void;
}

export const useUploadJobs = create<UploadJobsState>()((set) => ({
  jobs: {},
  put: (job) => set((state) => ({ jobs: { ...state.jobs, [job.uploadId]: job } })),
  update: (uploadId, patch) =>
    set((state) => {
      const job = state.jobs[uploadId];
      return job ? { jobs: { ...state.jobs, [uploadId]: { ...job, ...patch } } } : state;
    }),
  remove: (uploadId) =>
    set((state) => {
      const { [uploadId]: _removed, ...rest } = state.jobs;
      return { jobs: rest };
    }),
}));

export const isRunning = (job: UploadJob | undefined): boolean => job?.status === "uploading";
