import { useSyncExternalStore } from "react";
import { uploads, type Job } from "./manager";

let snapshot: Job[] = uploads.list();
uploads.subscribe(() => {
  snapshot = uploads.list();
});

/** Uploads running in this browser tab; re-renders on every progress event. */
export function useJobs(): Job[] {
  return useSyncExternalStore(
    (listener) => uploads.subscribe(listener),
    () => snapshot,
  );
}
