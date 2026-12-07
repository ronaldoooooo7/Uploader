import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

const CHUNK_BYTES = 4 * 1024 * 1024;

const yieldToMain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface FileReaderSyncLike {
  new (): { readAsArrayBuffer(blob: Blob): ArrayBuffer };
}

function readBlobWithFileReader(blob: Blob): Promise<ArrayBuffer> {
  const SyncReader = (globalThis as { FileReaderSync?: FileReaderSyncLike }).FileReaderSync;
  if (typeof SyncReader === "function") {
    return Promise.resolve(new SyncReader().readAsArrayBuffer(blob));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error("Unexpected FileReader result"));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error("FileReader failed"));
    reader.onabort = () => reject(new DOMException("Aborted", "AbortError"));
    reader.readAsArrayBuffer(blob);
  });
}

async function hashByStream(file: File, signal?: AbortSignal, yieldEachChunk = false): Promise<string> {
  const hash = sha256.create();
  const reader = file.stream().getReader();
  const onAbort = () => {
    void reader.cancel(signal?.reason).catch(() => {});
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        hash.update(value);
      }
      if (yieldEachChunk) await yieldToMain();
    }
    signal?.throwIfAborted();
    return bytesToHex(hash.digest());
  } finally {
    signal?.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }
}

async function hashInChunks(
  file: File,
  readChunk: (blob: Blob) => Promise<ArrayBuffer>,
  signal?: AbortSignal,
  yieldEachChunk = false,
): Promise<string> {
  const hash = sha256.create();
  for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
    signal?.throwIfAborted();
    const chunk = await readChunk(file.slice(offset, offset + CHUNK_BYTES));
    hash.update(new Uint8Array(chunk));
    if (yieldEachChunk) await yieldToMain();
  }
  signal?.throwIfAborted();
  return bytesToHex(hash.digest());
}

/** Compute a lowercase hex SHA-256 digest of `file` with stream, FileReader, and slice fallbacks. */
export async function hashFileSha256(
  file: File,
  signal?: AbortSignal,
  yieldEachChunk = false,
): Promise<string> {
  signal?.throwIfAborted();
  let lastError: unknown;

  if (typeof file.stream === "function") {
    try {
      return await hashByStream(file, signal, yieldEachChunk);
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      lastError = error;
    }
  }

  const hasFileReader =
    typeof (globalThis as { FileReaderSync?: unknown }).FileReaderSync === "function" ||
    typeof FileReader === "function";

  if (hasFileReader) {
    try {
      return await hashInChunks(file, readBlobWithFileReader, signal, yieldEachChunk);
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      lastError = error;
    }
  }

  try {
    return await hashInChunks(file, (blob) => blob.arrayBuffer(), signal, yieldEachChunk);
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    throw error ?? lastError;
  }
}
