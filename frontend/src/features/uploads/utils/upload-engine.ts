// Resumable multipart upload, browser -> MinIO (D1, D38). Pure logic: the API and the part PUT
// are injected, so the same code runs in the browser and in unit tests.
import { ApiError } from "@/lib/api-error";
import type { ClientConfig, FileIdentity, PartUrl, StoredPart } from "@/types/api";

export interface FileLike {
  name: string;
  size: number;
  lastModified: number;
  slice(start: number, end: number): Blob;
}

export interface EngineApi {
  resume(
    id: string,
    identity: FileIdentity,
  ): Promise<{ uploaded_parts: StoredPart[]; client_config: ClientConfig }>;
  partUrls(id: string, partNumbers: number[]): Promise<PartUrl[]>;
  progress(id: string, uploadedBytes: number): Promise<void>;
  complete(id: string): Promise<unknown>;
}

export type PutPart = (
  url: string,
  body: Blob,
  onProgress: (loaded: number) => void,
  signal?: AbortSignal,
) => Promise<void>;

export interface UploadPlan {
  uploadId: string;
  partSize: number;
  totalParts: number;
  done: StoredPart[]; // parts already stored in MinIO (from resume)
  config: ClientConfig;
}

export interface EngineOptions {
  parallel?: number;
  maxPartRetries?: number;
  maxApiRetries?: number;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
  onProgress?: (uploadedBytes: number) => void;
  /** A part failed and will be tried again (the UI shows why instead of a silent 0 %). */
  onRetry?: (error: unknown, attempt: number) => void;
  /** A part was stored (clears a retry warning). */
  onPartDone?: (partNumber: number) => void;
}

export const identityOf = (file: FileLike): FileIdentity => ({
  filename: file.name,
  size: file.size,
  last_modified: file.lastModified,
});

export function expectedPartSize(partNumber: number, partSize: number, totalParts: number, size: number) {
  return partNumber < totalParts ? partSize : size - partSize * (totalParts - 1);
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Network problems and 5xx are worth retrying; other API errors are final. */
export function isRetryable(error: unknown): boolean {
  return error instanceof ApiError ? error.isRetryable : true;
}

export function backoffMs(attempt: number): number {
  return Math.min(60_000, 1000 * 2 ** Math.min(attempt, 6));
}

/**
 * Upload every missing part, then complete. Resolves when the file is stored; rejects with the
 * error that stopped it (the upload stays resumable on the server).
 */
export async function runUpload(
  api: EngineApi,
  putPart: PutPart,
  file: FileLike,
  plan: UploadPlan,
  options: EngineOptions = {},
) {
  const parallel = options.parallel ?? 2;
  const maxPartRetries = options.maxPartRetries ?? 20;
  const maxApiRetries = options.maxApiRetries ?? 8;
  const signal = options.signal;
  const throwIfAborted = () => {
    if (signal?.aborted) throw new DOMException("Upload aborted", "AbortError");
  };
  const sleep = (ms: number) => {
    if (options.sleep) return options.sleep(ms);
    if (!signal) return defaultSleep(ms);
    if (signal.aborted) return Promise.reject(new DOMException("Upload aborted", "AbortError"));
    return new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException("Upload aborted", "AbortError"));
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      signal.addEventListener("abort", onAbort, { once: true });
    });
  };
  const { uploadId, partSize, totalParts } = plan;
  const expected = (n: number) => expectedPartSize(n, partSize, totalParts, file.size);

  let done = new Map<number, number>();
  const setDone = (parts: StoredPart[]) => {
    done = new Map(
      parts.filter((p) => p.size === expected(p.part_number)).map((p) => [p.part_number, p.size]),
    );
  };
  setDone(plan.done);
  const inFlight = new Map<number, number>();
  const uploadedBytes = () =>
    Math.min(
      file.size,
      [...done.values(), ...inFlight.values()].reduce((sum, value) => sum + value, 0),
    );
  const report = () => options.onProgress?.(uploadedBytes());

  async function callApi<T>(fn: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      throwIfAborted();
      try {
        return await fn();
      } catch (error) {
        if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) throw error;
        if (error instanceof ApiError && error.code === "upload_paused") {
          // the server paused us (missed heartbeats): take the slot back and continue
          const resumed = await api.resume(uploadId, identityOf(file));
          setDone(resumed.uploaded_parts);
          continue;
        }
        if (!isRetryable(error) || attempt >= maxApiRetries) throw error;
        await sleep(backoffMs(attempt));
      }
    }
  }

  let stopped = false;
  const heartbeat = setInterval(
    () => {
      if (!stopped && !signal?.aborted) api.progress(uploadId, uploadedBytes()).catch(() => undefined);
    },
    Math.max(1, plan.config.heartbeat_seconds) * 1000,
  );

  async function sendPart(n: number) {
    for (let attempt = 0; ; attempt++) {
      throwIfAborted();
      const [part] = await callApi(() => api.partUrls(uploadId, [n])); // fresh URL each attempt
      throwIfAborted();
      const start = (n - 1) * partSize;
      try {
        inFlight.set(n, 0);
        await putPart(
          part.url,
          file.slice(start, start + part.size),
          (loaded) => {
            inFlight.set(n, loaded);
            report();
          },
          signal,
        );
        throwIfAborted();
        inFlight.delete(n);
        done.set(n, part.size);
        report();
        options.onPartDone?.(n);
        return;
      } catch (error) {
        inFlight.delete(n);
        report();
        if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) throw error;
        if (attempt >= maxPartRetries) throw error;
        options.onRetry?.(error, attempt + 1);
        await sleep(backoffMs(attempt));
      }
    }
  }

  try {
    throwIfAborted();
    const queue = Array.from({ length: totalParts }, (_, i) => i + 1).filter((n) => !done.has(n));
    let failure: unknown = null;
    const worker = async () => {
      while (queue.length && failure === null && !signal?.aborted) {
        const n = queue.shift()!;
        if (done.has(n)) continue;
        try {
          await sendPart(n);
        } catch (error) {
          failure = error;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, parallel) }, worker));
    throwIfAborted();
    if (failure !== null) throw failure;
    await callApi(() => api.progress(uploadId, file.size));
    return await callApi(() => api.complete(uploadId));
  } finally {
    stopped = true;
    clearInterval(heartbeat);
  }
}
