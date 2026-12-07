import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

const CHUNK_BYTES = 4 * 1024 * 1024;

const yieldToMain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Compute a lowercase hex SHA-256 digest of `file` using sequential streaming when available. */
export async function hashFileSha256(
  file: File,
  signal?: AbortSignal,
  yieldEachChunk = false,
): Promise<string> {
  signal?.throwIfAborted();
  const hash = sha256.create();

  if (typeof file.stream === "function") {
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

  for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
    signal?.throwIfAborted();
    const chunk = await file.slice(offset, offset + CHUNK_BYTES).arrayBuffer();
    hash.update(new Uint8Array(chunk));
    if (yieldEachChunk) await yieldToMain();
  }
  signal?.throwIfAborted();
  return bytesToHex(hash.digest());
}
