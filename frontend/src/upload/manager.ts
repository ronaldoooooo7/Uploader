// Keeps uploads running while the user moves between pages (outside the React tree).
import { api, ApiError, describeError } from "../api/client";
import type { ClientConfig, StartInput, StoredPart, Upload } from "../api/types";
import { identityOf, runUpload, type EngineApi, type PutPart } from "./engine";

const engineApi: EngineApi = {
  resume: api.resumeUpload,
  partUrls: api.partUrls,
  progress: api.progress,
  complete: api.complete,
};

export type JobStatus = "starting" | "uploading" | "completing" | "done" | "error";

export interface Job {
  uploadId: string | null;
  name: string;
  size: number;
  uploadedBytes: number;
  status: JobStatus;
  error: string;
  startedAt: number;
}

export const xhrPutPart: PutPart = (url, body, onProgress) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.upload.onprogress = (event) => onProgress(event.loaded);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`The file storage answered HTTP ${xhr.status}.`));
    // status 0: connection refused, wrong address, or blocked by CORS (the browser hides which)
    xhr.onerror = () =>
      reject(
        new Error(
          `The browser cannot send data to the file storage at ${new URL(url).origin}. ` +
            "Check that this address is reachable and that MINIO_CORS_ALLOW_ORIGIN allows this page.",
        ),
      );
    xhr.onabort = () => reject(new Error("Part upload aborted"));
    xhr.send(body);
  });

class UploadManager {
  private jobs = new Map<string, Job>(); // key: local id
  private listeners = new Set<() => void>();
  private counter = 0;

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("beforeunload", (event) => {
        if (this.active().length) {
          event.preventDefault();
          event.returnValue = ""; // browser shows "leave site?"; the upload can be resumed later
        }
      });
    }
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  list(): Job[] {
    return [...this.jobs.values()];
  }

  active(): Job[] {
    return this.list().filter((job) => job.status !== "done" && job.status !== "error");
  }

  /** The job of this browser tab for a server upload, if any. */
  forUpload(uploadId: string): Job | undefined {
    return this.list().find((job) => job.uploadId === uploadId);
  }

  private emit() {
    this.listeners.forEach((listener) => listener());
  }

  private update(key: string, patch: Partial<Job>) {
    const job = this.jobs.get(key);
    if (job) {
      this.jobs.set(key, { ...job, ...patch });
      this.emit();
    }
  }

  dismiss(key: string) {
    this.jobs.delete(key);
    this.emit();
  }

  keyOf(job: Job) {
    return [...this.jobs.entries()].find(([, value]) => value === job)?.[0];
  }

  /** Start a new upload. Resolves after the server accepted it (slot + space); rejects with a message. */
  async start(file: File, meta: Pick<StartInput, "display_name" | "tags" | "priority">) {
    const { upload, client_config } = await api.startUpload({
      ...identityOf(file),
      content_type: file.type,
      ...meta,
    });
    const key = this.add(file, upload);
    void this.run(key, file, upload, [], client_config);
    return upload;
  }

  /** Continue an unfinished upload with the same file picked again. */
  async resume(upload: Upload, file: File) {
    const result = await api.resumeUpload(upload.id, identityOf(file));
    const existing = this.forUpload(upload.id);
    if (existing) this.dismiss(this.keyOf(existing)!);
    const key = this.add(file, result.upload);
    void this.run(key, file, result.upload, result.uploaded_parts, result.client_config);
    return result.upload;
  }

  private add(file: File, upload: Upload) {
    const key = `job-${++this.counter}`;
    this.jobs.set(key, {
      uploadId: upload.id,
      name: upload.display_name,
      size: file.size,
      uploadedBytes: upload.uploaded_bytes,
      status: "uploading",
      error: "",
      startedAt: Date.now(),
    });
    this.emit();
    return key;
  }

  private async run(key: string, file: File, upload: Upload, done: StoredPart[], config: ClientConfig) {
    try {
      await runUpload(
        engineApi,
        xhrPutPart,
        file,
        { uploadId: upload.id, partSize: upload.part_size, totalParts: upload.total_parts, done, config },
        {
          onProgress: (uploadedBytes) => this.update(key, { uploadedBytes }),
          onRetry: (err, attempt) =>
            this.update(key, {
              error: `${err instanceof Error ? err.message : "A part failed."} Retrying (attempt ${attempt})…`,
            }),
          onPartDone: () => this.jobs.get(key)?.error && this.update(key, { error: "" }),
        },
      );
      this.update(key, { status: "done", uploadedBytes: file.size });
    } catch (err) {
      const message =
        err instanceof ApiError || err instanceof Error ? describeError(err) : "The upload stopped.";
      this.update(key, { status: "error", error: `${message} You can resume it from the history.` });
    }
  }
}

export const uploads = new UploadManager();
