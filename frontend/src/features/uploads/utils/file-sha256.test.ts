import { afterEach, describe, expect, it, vi } from "vitest";

import { fileSha256 } from "./file-sha256";
import { hashFileSha256 } from "./hash-file-stream";

// SHA-256 of "hello world"
const HELLO_SHA256 = "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9";

describe("hashFileSha256", () => {
  it("computes SHA-256 via stream when available", async () => {
    const file = new File(["hello world"], "hello.txt", { type: "text/plain" });
    await expect(hashFileSha256(file)).resolves.toBe(HELLO_SHA256);
  });

  it("falls back to FileReader when stream throws", async () => {
    const data = new TextEncoder().encode("hello world");
    const fakeFile = {
      size: data.byteLength,
      stream: () => ({
        getReader: () => ({
          read: async () => {
            throw new TypeError("Error in input stream");
          },
          cancel: async () => {},
          releaseLock: () => {},
        }),
      }),
      slice: (start?: number, end?: number) => new Blob([data.slice(start ?? 0, end ?? data.byteLength)]),
    } as unknown as File;
    await expect(hashFileSha256(fakeFile)).resolves.toBe(HELLO_SHA256);
  });

  it("falls back to chunked slice.arrayBuffer when stream and FileReader fail", async () => {
    const data = new TextEncoder().encode("hello world");
    const fakeFile = {
      size: data.byteLength,
      slice: (start?: number, end?: number) => ({
        arrayBuffer: async () => data.slice(start ?? 0, end ?? data.byteLength).buffer,
      }),
    } as unknown as File;
    await expect(hashFileSha256(fakeFile)).resolves.toBe(HELLO_SHA256);
  });
});

describe("fileSha256", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("uses the worker result when the worker succeeds", async () => {
    class MockWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      postMessage() {
        queueMicrotask(() => {
          this.onmessage?.({ data: { ok: true, digest: HELLO_SHA256 } } as MessageEvent);
        });
      }
      terminate() {}
    }
    vi.stubGlobal("Worker", MockWorker);

    const file = new File(["hello world"], "hello.txt");
    await expect(fileSha256(file, new AbortController().signal)).resolves.toBe(HELLO_SHA256);
  });

  it("falls back to main-thread hashing when the worker fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    class FailingWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      postMessage() {
        queueMicrotask(() => {
          this.onerror?.(new ErrorEvent("error", { message: "worker load failed" }));
        });
      }
      terminate() {}
    }
    vi.stubGlobal("Worker", FailingWorker);

    const file = new File(["hello world"], "hello.txt");
    await expect(fileSha256(file, new AbortController().signal)).resolves.toBe(HELLO_SHA256);
  });

  it("surfaces detailed read error when both worker and main-thread hashing fail", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    class UnreadableWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      postMessage() {
        queueMicrotask(() => {
          this.onmessage?.({
            data: {
              ok: false,
              error: { name: "NotReadableError", message: "The requested file could not be read." },
            },
          } as MessageEvent);
        });
      }
      terminate() {}
    }
    vi.stubGlobal("Worker", UnreadableWorker);

    const brokenFile = {
      size: 11,
      slice: () => ({
        arrayBuffer: async () => {
          throw new DOMException("The requested file could not be read.", "NotReadableError");
        },
      }),
    } as unknown as File;
    await expect(fileSha256(brokenFile, new AbortController().signal)).rejects.toThrow(
      /NotReadableError: The requested file could not be read\./,
    );
  });
});
