import { hashFileSha256 } from "./hash-file-stream";

export type WorkerHashResult =
  { ok: true; digest: string } | { ok: false; error: { name: string; message: string } };

self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  try {
    const digest = await hashFileSha256(file);
    const result: WorkerHashResult = { ok: true, digest };
    self.postMessage(result);
  } catch (error) {
    const serialized =
      error instanceof Error
        ? { name: error.name || "Error", message: error.message }
        : { name: "Error", message: String(error) };
    const result: WorkerHashResult = { ok: false, error: serialized };
    self.postMessage(result);
  }
};
