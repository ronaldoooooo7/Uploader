import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/api-error";
import type { PartUrl, StoredPart } from "@/types/api";

import {
  backoffMs,
  expectedPartSize,
  runUpload,
  type EngineApi,
  type FileLike,
  type PutPart,
} from "./upload-engine";

const MB = 1024 * 1024;
const config = { heartbeat_seconds: 3600, part_url_expiry_seconds: 3600, max_part_urls_per_request: 100 };
const noSleep = async () => undefined;

function fakeFile(size: number): FileLike {
  const bytes = new Uint8Array(size).map((_, i) => i % 251);
  return {
    name: "data.bin",
    size,
    lastModified: 1,
    slice: (start, end) => new Blob([bytes.slice(start, end)]),
  };
}

class FakeServer implements EngineApi {
  stored = new Map<number, number>();
  progressCalls: number[] = [];
  completed = 0;
  pauseOnNextUrl = false;
  resumes = 0;
  urlCalls = 0;
  constructor(
    public partSize: number,
    public totalParts: number,
    public size: number,
  ) {}
  async resume() {
    this.resumes++;
    return {
      uploaded_parts: [...this.stored].map(([part_number, size]) => ({ part_number, size })),
      client_config: config,
    };
  }
  async partUrls(_id: string, numbers: number[]): Promise<PartUrl[]> {
    this.urlCalls++;
    if (this.pauseOnNextUrl) {
      this.pauseOnNextUrl = false;
      throw new ApiError(409, "upload_paused", "paused");
    }
    return numbers.map((n) => ({
      part_number: n,
      size: expectedPartSize(n, this.partSize, this.totalParts, this.size),
      url: `http://minio/part/${n}`,
    }));
  }
  async progress(_id: string, bytes: number) {
    this.progressCalls.push(bytes);
  }
  async complete() {
    this.completed++;
    return {};
  }
}

function plan(server: FakeServer, done: StoredPart[] = []) {
  return { uploadId: "u1", partSize: server.partSize, totalParts: server.totalParts, done, config };
}

function recordingPut(server: FakeServer, failures: Record<number, number> = {}) {
  const sent: number[] = [];
  let active = 0;
  let maxActive = 0;
  const put: PutPart = async (url, body, onProgress) => {
    const n = Number(url.split("/").pop());
    active++;
    maxActive = Math.max(maxActive, active);
    try {
      await new Promise((resolve) => setTimeout(resolve, 1));
      if ((failures[n] ?? 0) > 0) {
        failures[n]--;
        throw new Error("network");
      }
      onProgress(body.size);
      server.stored.set(n, body.size);
      sent.push(n);
    } finally {
      active--;
    }
  };
  return { put, sent, maxActive: () => maxActive };
}

describe("runUpload", () => {
  it("sends every part with the right size and completes", async () => {
    const size = 10 * MB + 5;
    const server = new FakeServer(4 * MB, 3, size);
    const { put, sent } = recordingPut(server);
    const reported: number[] = [];
    await runUpload(server, put, fakeFile(size), plan(server), {
      sleep: noSleep,
      onProgress: (b) => reported.push(b),
    });
    expect([...sent].sort()).toEqual([1, 2, 3]);
    expect(server.stored.get(3)).toBe(2 * MB + 5);
    expect(server.completed).toBe(1);
    expect(server.progressCalls.at(-1)).toBe(size);
    expect(reported.at(-1)).toBe(size);
  });

  it("skips parts that are already stored (resume)", async () => {
    const size = 12 * MB;
    const server = new FakeServer(4 * MB, 3, size);
    const { put, sent } = recordingPut(server);
    await runUpload(server, put, fakeFile(size), plan(server, [{ part_number: 1, size: 4 * MB }]), {
      sleep: noSleep,
    });
    expect([...sent].sort()).toEqual([2, 3]);
  });

  it("re-sends a stored part whose size is wrong", async () => {
    const size = 12 * MB;
    const server = new FakeServer(4 * MB, 3, size);
    const { put, sent } = recordingPut(server);
    await runUpload(server, put, fakeFile(size), plan(server, [{ part_number: 1, size: 100 }]), {
      sleep: noSleep,
    });
    expect([...sent].sort()).toEqual([1, 2, 3]);
  });

  it("retries a failing part with a fresh URL", async () => {
    const size = 8 * MB;
    const server = new FakeServer(4 * MB, 2, size);
    const { put, sent } = recordingPut(server, { 2: 3 });
    await runUpload(server, put, fakeFile(size), plan(server), { sleep: noSleep });
    expect([...sent].sort()).toEqual([1, 2]);
    expect(server.urlCalls).toBe(2 + 3);
  });

  it("reports each retry and each stored part (so the UI can explain a stuck upload)", async () => {
    const size = 8 * MB;
    const server = new FakeServer(4 * MB, 2, size);
    const { put } = recordingPut(server, { 1: 2 });
    const retries: number[] = [];
    const done: number[] = [];
    await runUpload(server, put, fakeFile(size), plan(server), {
      sleep: noSleep,
      parallel: 1,
      onRetry: (_error, attempt) => retries.push(attempt),
      onPartDone: (n) => done.push(n),
    });
    expect(retries).toEqual([1, 2]);
    expect(done).toEqual([1, 2]);
  });

  it("gives up after the retry limit and does not complete", async () => {
    const size = 8 * MB;
    const server = new FakeServer(4 * MB, 2, size);
    const { put } = recordingPut(server, { 1: 100 });
    await expect(
      runUpload(server, put, fakeFile(size), plan(server), { sleep: noSleep, maxPartRetries: 2 }),
    ).rejects.toThrow("network");
    expect(server.completed).toBe(0);
  });

  it("resumes by itself when the server paused the upload", async () => {
    const size = 8 * MB;
    const server = new FakeServer(4 * MB, 2, size);
    server.pauseOnNextUrl = true;
    const { put, sent } = recordingPut(server);
    await runUpload(server, put, fakeFile(size), plan(server), { sleep: noSleep, parallel: 1 });
    expect(server.resumes).toBe(1);
    expect([...sent].sort()).toEqual([1, 2]);
    expect(server.completed).toBe(1);
  });

  it("stops on a final API error (e.g. slots full while resuming)", async () => {
    const size = 8 * MB;
    const server = new FakeServer(4 * MB, 2, size);
    server.pauseOnNextUrl = true;
    server.resume = async () => {
      throw new ApiError(429, "upload_slots_full", "full");
    };
    const { put } = recordingPut(server);
    await expect(
      runUpload(server, put, fakeFile(size), plan(server), { sleep: noSleep }),
    ).rejects.toMatchObject({
      code: "upload_slots_full",
    });
  });

  it("retries API calls on network errors", async () => {
    const size = 4 * MB;
    const server = new FakeServer(4 * MB, 1, size);
    let failures = 2;
    const original = server.complete.bind(server);
    server.complete = async () => {
      if (failures-- > 0) throw new ApiError(0, "network_error", "offline");
      return original();
    };
    const { put } = recordingPut(server);
    await runUpload(server, put, fakeFile(size), plan(server), { sleep: noSleep });
    expect(server.completed).toBe(1);
  });

  it("never sends more parts at once than allowed", async () => {
    const size = 40 * MB;
    const server = new FakeServer(4 * MB, 10, size);
    const tracker = recordingPut(server);
    await runUpload(server, tracker.put, fakeFile(size), plan(server), { sleep: noSleep, parallel: 2 });
    expect(tracker.maxActive()).toBe(2);
    expect(tracker.sent.length).toBe(10);
  });
});

describe("helpers", () => {
  it("last part is the remainder", () => {
    expect(expectedPartSize(1, 10, 3, 25)).toBe(10);
    expect(expectedPartSize(3, 10, 3, 25)).toBe(5);
  });
  it("backoff grows and is capped at a minute", () => {
    expect(backoffMs(0)).toBe(1000);
    expect(backoffMs(3)).toBe(8000);
    expect(backoffMs(20)).toBe(60_000);
  });
});
