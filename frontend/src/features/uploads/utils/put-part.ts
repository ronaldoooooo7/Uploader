import { isAxiosError } from "axios";

import { storageClient } from "@/lib/api-client";

import type { PutPart } from "./upload-engine";

/** PUT one part to its presigned MinIO URL with upload progress (axios, no auth header). */
export const putPart: PutPart = async (url, body, onProgress, signal) => {
  try {
    await storageClient.put(url, body, {
      headers: { "Content-Type": "application/octet-stream" },
      signal,
      onUploadProgress: (event) => onProgress(event.loaded),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (isAxiosError(error) && error.response) {
      throw new Error(`The file storage answered HTTP ${error.response.status}.`, { cause: error });
    }
    // no response: connection refused, wrong address, or blocked by CORS (the browser hides which)
    throw new Error(
      `The browser cannot send data to the file storage at ${new URL(url).origin}. ` +
        "Check that this address is reachable and that MINIO_CORS_ALLOW_ORIGIN allows this page.",
      { cause: error },
    );
  }
};
