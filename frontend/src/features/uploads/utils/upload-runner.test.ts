import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, storageClient } from "@/lib/api-client";
import { ApiError } from "@/lib/api-error";
import { makeUpload } from "@/testing/upload-fixture";

import { useLeavePageWarning } from "../hooks/use-leave-page-warning";
import { useUploadJobs } from "../stores/upload-jobs";
import { putPart } from "./put-part";
import { abortUpload, resumeUpload, startUpload } from "./upload-runner";

const file = new File(["abcd"], "tiny.bin", { type: "application/octet-stream", lastModified: 42 });
const upload = makeUpload({
  id: "abc",
  display_name: "Tiny",
  original_filename: "tiny.bin",
  state: "paused",
  size_bytes: 4,
  part_size: 2,
  total_parts: 2,
  uploaded_bytes: 2,
});
const config = { heartbeat_seconds: 60 };
const meta = { display_name: "Tiny", priority: 3, tags: ["test"] };
const job = () => useUploadJobs.getState().jobs.abc;

beforeEach(() => useUploadJobs.setState({ jobs: {} }));
afterEach(() => vi.restoreAllMocks());

it("resumes only missing bytes, updates the job and removes the leave warning on completion", async () => {
  const post = vi.spyOn(api, "post").mockImplementation(async (url) => {
    if (url.endsWith("/resume/"))
      return { data: { upload, uploaded_parts: [{ part_number: 1, size: 2 }], client_config: config } };
    if (url.endsWith("/parts/"))
      return { data: { parts: [{ part_number: 2, size: 2, url: "https://storage.test/part2" }] } };
    return { data: { upload } };
  });
  let finish!: () => void;
  const put = vi.spyOn(storageClient, "put").mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ data: null });
      }),
  );
  renderHook(() => useLeavePageWarning());
  await act(async () => {
    await resumeUpload(upload, file);
  });
  expect(post).toHaveBeenCalledWith("/uploads/abc/resume/", {
    filename: "tiny.bin",
    size: 4,
    last_modified: 42,
  });
  expect(post).toHaveBeenCalledWith("/uploads/abc/parts/", { part_numbers: [2] });
  expect(put.mock.calls[0][1]).toHaveProperty("size", 2);
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
  await act(async () => {
    finish();
  });
  await waitFor(() => expect(job()).toMatchObject({ status: "done", uploadedBytes: 4, error: "" }));
  expect(post).toHaveBeenCalledWith("/uploads/abc/progress/", { uploaded_bytes: 4 });
  expect(post).toHaveBeenCalledWith("/uploads/abc/complete/");
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
});

it("surfaces a final API refusal on the job without completing or sending file bytes", async () => {
  const post = vi
    .spyOn(api, "post")
    .mockResolvedValueOnce({ data: { upload, client_config: config } })
    .mockRejectedValue(new ApiError(401, "not_authenticated", "Session expired"));
  const put = vi.spyOn(storageClient, "put");
  await startUpload(file, meta);
  expect(post).toHaveBeenCalledWith("/uploads/", {
    ...meta,
    filename: file.name,
    size: 4,
    last_modified: 42,
    content_type: file.type,
  });
  await waitFor(() =>
    expect(job()).toMatchObject({ status: "error", error: expect.stringContaining("Session expired") }),
  );
  expect(post.mock.calls.map(([path]) => path)).not.toContain("/uploads/abc/complete/");
  expect(put).not.toHaveBeenCalled();
});

it("does not start the engine when the server rejects a duplicate upload", async () => {
  const error = new ApiError(409, "duplicate_upload", "Already submitted");
  const post = vi.spyOn(api, "post").mockRejectedValue(error);
  const put = vi.spyOn(storageClient, "put");
  await expect(startUpload(file, meta)).rejects.toBe(error);
  expect(post).toHaveBeenCalledTimes(1);
  expect(put).not.toHaveBeenCalled();
  expect(job()).toBeUndefined();
});

it.each([
  [{ isAxiosError: true, response: { status: 403 } }, "HTTP 403"],
  [new Error("offline"), "https://storage.test"],
])("reports storage failures without displaying signed query parameters", async (error, detail) => {
  vi.spyOn(storageClient, "put").mockRejectedValue(error);
  const result = putPart("https://storage.test/part?signature=private", file, vi.fn());
  await expect(result).rejects.toThrow(String(detail));
  await expect(result).rejects.not.toThrow("signature=private");
});

it("aborts an in-flight upload without error status or completion", async () => {
  let capturedSignal: AbortSignal | undefined;
  const post = vi
    .spyOn(api, "post")
    .mockResolvedValueOnce({ data: { upload, client_config: config } })
    .mockResolvedValueOnce({ data: { parts: [{ part_number: 1, size: 2, url: "https://storage.test/1" }] } });
  vi.spyOn(storageClient, "put").mockImplementation(
    (_url, _body, opts) =>
      new Promise((_resolve, reject) => {
        capturedSignal = opts?.signal as AbortSignal | undefined;
        capturedSignal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      }),
  );

  await startUpload(file, meta);
  await waitFor(() => expect(capturedSignal).toBeDefined());
  expect(job()?.status).toBe("uploading");

  act(() => abortUpload("abc"));
  await waitFor(() => expect(job()).toBeUndefined());
  expect(capturedSignal?.aborted).toBe(true);
  expect(post.mock.calls.map(([path]) => path)).not.toContain("/uploads/abc/complete/");
});
