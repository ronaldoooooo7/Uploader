// Starts / resumes uploads and keeps the job store up to date.
import { env } from "@/config/env";
import { describeError } from "@/lib/api-error";
import type { ClientConfig, StoredPart, Upload, UploadMeta } from "@/types/api";

import {
  completeUpload,
  getPartUrls,
  reportProgress,
  resumeUpload as resumeRequest,
  startUpload as startRequest,
} from "../api/upload-session";
import { useUploadJobs } from "../stores/upload-jobs";

import { putPart } from "./put-part";
import { identityOf, runUpload, type EngineApi } from "./upload-engine";

const engineApi: EngineApi = {
  resume: resumeRequest,
  partUrls: getPartUrls,
  progress: reportProgress,
  complete: completeUpload,
};

function run(file: File, upload: Upload, done: StoredPart[], config: ClientConfig) {
  const { put, update } = useUploadJobs.getState();
  put({
    uploadId: upload.id,
    name: upload.display_name,
    size: file.size,
    uploadedBytes: upload.uploaded_bytes,
    status: "uploading",
    error: "",
  });
  void runUpload(
    engineApi,
    putPart,
    file,
    { uploadId: upload.id, partSize: upload.part_size, totalParts: upload.total_parts, done, config },
    {
      parallel: env.UPLOAD_PARALLEL_PARTS,
      onProgress: (uploadedBytes) => update(upload.id, { uploadedBytes }),
      onRetry: (error, attempt) =>
        update(upload.id, { error: `${describeError(error)} Retrying (attempt ${attempt})\u2026` }),
      onPartDone: () => {
        if (useUploadJobs.getState().jobs[upload.id]?.error) update(upload.id, { error: "" });
      },
    },
  ).then(
    () => update(upload.id, { status: "done", uploadedBytes: file.size, error: "" }),
    (error: unknown) =>
      update(upload.id, {
        status: "error",
        error: `${describeError(error)} You can resume it from the history.`,
      }),
  );
}

/** Start a new upload. Resolves once the server accepted it (slot + space); rejects with an ApiError. */
export async function startUpload(file: File, meta: UploadMeta, sha256?: string): Promise<Upload> {
  const { upload, client_config } = await startRequest({
    ...identityOf(file),
    content_type: file.type,
    ...(sha256 ? { sha256 } : {}),
    ...meta,
  });
  run(file, upload, [], client_config);
  return upload;
}

/** Continue an unfinished upload with the same file picked again. */
export async function resumeUpload(upload: Upload, file: File): Promise<Upload> {
  const result = await resumeRequest(upload.id, identityOf(file));
  run(file, result.upload, result.uploaded_parts, result.client_config);
  return result.upload;
}
