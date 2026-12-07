import type { WorkerHashResult } from "./file-sha256.worker";
import { hashFileSha256 } from "./hash-file-stream";

function formatReadError(detail?: string): Error {
  const suffix = detail ? ` (${detail})` : "";
  return new Error(`Could not read the file to check for duplicates${suffix}. Choose it again and retry.`);
}

function hashInWorker(file: File, signal: AbortSignal): Promise<WorkerHashResult> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    let worker: Worker;
    try {
      worker = new Worker(new URL("./file-sha256.worker.ts", import.meta.url), { type: "module" });
    } catch (error) {
      reject(error);
      return;
    }

    const cleanup = () => {
      signal.removeEventListener("abort", abort);
      worker.terminate();
    };
    const abort = () => {
      cleanup();
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });

    worker.onmessage = ({ data }: MessageEvent<WorkerHashResult | string | null>) => {
      cleanup();
      if (typeof data === "string") {
        resolve({ ok: true, digest: data });
      } else if (data && typeof data === "object" && "ok" in data) {
        resolve(data);
      } else {
        reject(new Error("Unexpected worker response"));
      }
    };
    worker.onerror = (event: ErrorEvent) => {
      cleanup();
      reject(new Error(event.message || "Worker execution failed"));
    };

    try {
      worker.postMessage(file);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

export async function fileSha256(file: File, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  try {
    const result = await hashInWorker(file, signal);
    if (result.ok) return result.digest;
    console.error("File SHA-256 worker error:", result.error);
    if (result.error.name === "NotReadableError") {
      throw formatReadError(`${result.error.name}: ${result.error.message}`);
    }
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    if (error instanceof Error && error.message.startsWith("Could not read the file")) {
      throw error;
    }
    console.warn("SHA-256 worker failed, falling back to main-thread hashing:", error);
  }

  try {
    return await hashFileSha256(file, signal, true);
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    console.error("Main-thread SHA-256 hashing failed:", error);
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    throw formatReadError(detail);
  }
}
