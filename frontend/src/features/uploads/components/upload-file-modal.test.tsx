import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "@/lib/api-client";
import { ApiError } from "@/lib/api-error";
import { renderWithProviders } from "@/testing/test-utils";

import { UploadFileModal } from "./upload-file-modal";

const startUpload = vi.fn();
vi.mock("../utils/upload-runner", () => ({ startUpload: (...args: unknown[]) => startUpload(...args) }));
const fileSha256 = vi.hoisted(() => vi.fn());
vi.mock("../utils/file-sha256", () => ({ fileSha256 }));
const digest = "a".repeat(64);

async function pickFile(name = "data.csv") {
  const input = await waitFor(() => {
    const picker = document.querySelector<HTMLInputElement>('input[type="file"]:not([disabled])');
    expect(picker).not.toBeNull();
    return picker!;
  });
  fireEvent.change(input, { target: { files: [new File(["a,b\n1,2\n"], name, { type: "text/csv" })] } });
  return input;
}

describe("UploadFileModal", () => {
  beforeEach(() => {
    startUpload.mockReset();
    fileSha256.mockReset().mockResolvedValue(digest);
    vi.spyOn(api, "get").mockResolvedValue({ data: { allowed_extensions: null } });
  });
  afterEach(() => vi.restoreAllMocks());

  it("starts with the default priority 1 (no input needed)", async () => {
    startUpload.mockResolvedValueOnce({});
    renderWithProviders(<UploadFileModal open onClose={vi.fn()} onStarted={vi.fn()} />);
    const input = await pickFile();
    expect(input.accept).toBe("");
    expect(screen.getByRole("spinbutton")).toHaveValue("1");
    await userEvent.click(screen.getByRole("button", { name: /start upload/i }));
    await vi.waitFor(() => expect(startUpload).toHaveBeenCalled());
    const [, meta] = startUpload.mock.calls.at(-1)!;
    expect(meta.priority).toBe(1);
  });

  it("shows why the server refused the upload", async () => {
    startUpload.mockRejectedValueOnce(
      new ApiError(429, "upload_slots_full", "full", { max_concurrent_uploads: 3 }),
    );
    renderWithProviders(<UploadFileModal open onClose={vi.fn()} onStarted={vi.fn()} />);
    await pickFile();
    await userEvent.clear(screen.getByRole("spinbutton"));
    await userEvent.type(screen.getByRole("spinbutton"), "7");
    await userEvent.click(screen.getByRole("button", { name: /start upload/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("3 uploads are already running");
  });

  it("starts the upload with the metadata", async () => {
    startUpload.mockResolvedValueOnce({});
    const onStarted = vi.fn();
    renderWithProviders(<UploadFileModal open onClose={vi.fn()} onStarted={onStarted} />);
    await pickFile("report.csv");
    await userEvent.type(screen.getByLabelText("Name (optional)"), "Monthly report");
    await userEvent.clear(screen.getByRole("spinbutton"));
    await userEvent.type(screen.getByRole("spinbutton"), "10");
    await userEvent.click(screen.getByRole("button", { name: /start upload/i }));
    await vi.waitFor(() => expect(onStarted).toHaveBeenCalled());
    const [file, meta, hash] = startUpload.mock.calls.at(-1)!;
    expect((file as File).name).toBe("report.csv");
    expect(meta).toEqual({ display_name: "Monthly report", tags: [], priority: 10 });
    expect(hash).toBe(digest);
  });

  it("uses the server's extension list and refuses a file picked outside the OS filter", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { allowed_extensions: ["csv", "txt"] } });
    startUpload.mockResolvedValueOnce({});
    renderWithProviders(<UploadFileModal open onClose={vi.fn()} onStarted={vi.fn()} />);
    const input = await pickFile("ignored.csv.exe");
    expect(api.get).toHaveBeenCalledWith("/uploads/config/");
    expect(input).toHaveAttribute("accept", ".csv,.txt");
    expect(await screen.findByRole("alert")).toHaveTextContent("This file type is not allowed");
    expect(fileSha256).not.toHaveBeenCalled();
    await pickFile("report.CSV");
    await userEvent.click(screen.getByRole("button", { name: /start upload/i }));
    await waitFor(() => expect(startUpload).toHaveBeenCalledTimes(1));
  });

  it("shows the duplicate error and keeps the selected file visible", async () => {
    startUpload.mockRejectedValueOnce(
      new ApiError(409, "duplicate_upload", "Same contents already submitted."),
    );
    const onStarted = vi.fn();
    renderWithProviders(<UploadFileModal open onClose={vi.fn()} onStarted={onStarted} />);
    await pickFile();
    await userEvent.click(screen.getByRole("button", { name: /start upload/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Same contents already submitted.");
    expect(screen.getByText("data.csv")).toBeVisible();
    expect(onStarted).not.toHaveBeenCalled();
  });

  it("skips client hashing when duplicate_hash_checker is disabled", async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { allowed_extensions: null, duplicate_hash_checker: false },
    });
    startUpload.mockResolvedValueOnce({});
    const onStarted = vi.fn();
    renderWithProviders(<UploadFileModal open onClose={vi.fn()} onStarted={onStarted} />);
    await pickFile("huge.txt");
    await userEvent.click(screen.getByRole("button", { name: /start upload/i }));
    await waitFor(() => expect(onStarted).toHaveBeenCalled());
    expect(fileSha256).not.toHaveBeenCalled();
    const [, , hash] = startUpload.mock.calls.at(-1)!;
    expect(hash).toBeUndefined();
  });
});
