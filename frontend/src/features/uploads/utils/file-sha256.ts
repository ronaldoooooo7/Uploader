export function fileSha256(file: File, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL("./file-sha256.worker.ts", import.meta.url), { type: "module" });
    const cleanup = () => {
      signal.removeEventListener("abort", abort);
      worker.terminate();
    };
    const abort = () => {
      cleanup();
      reject(signal.reason);
    };
    const fail = () => {
      cleanup();
      reject(new Error("Could not read the file to check for duplicates. Choose it again and retry."));
    };
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<string | null>) => {
      if (data === null) {
        fail();
        return;
      }
      cleanup();
      resolve(data);
    };
    worker.onerror = fail;
    try {
      worker.postMessage(file);
    } catch {
      fail();
    }
  });
}
