import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-error";
import { renderWithProviders } from "@/testing/test-utils";

import { UploadFileModal } from "./upload-file-modal";

const startUpload = vi.fn();
vi.mock("../utils/upload-runner", () => ({ startUpload: (...args: unknown[]) => startUpload(...args) }));

function pickFile(name = "data.csv") {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(["a,b\n1,2\n"], name, { type: "text/csv" })] } });
}

describe("UploadFileModal", () => {
  beforeEach(() => {
    startUpload.mockClear();
  });

  it("starts with the default priority 1 (no input needed)", async () => {
    startUpload.mockResolvedValueOnce({});
    renderWithProviders(<UploadFileModal open onClose={vi.fn()} onStarted={vi.fn()} />);
    pickFile();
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
    pickFile();
    await userEvent.clear(screen.getByRole("spinbutton"));
    await userEvent.type(screen.getByRole("spinbutton"), "7");
    await userEvent.click(screen.getByRole("button", { name: /start upload/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("3 uploads are already running");
  });

  it("starts the upload with the metadata", async () => {
    startUpload.mockResolvedValueOnce({});
    const onStarted = vi.fn();
    renderWithProviders(<UploadFileModal open onClose={vi.fn()} onStarted={onStarted} />);
    pickFile("report.csv");
    await userEvent.type(screen.getByLabelText("Name (optional)"), "Monthly report");
    await userEvent.clear(screen.getByRole("spinbutton"));
    await userEvent.type(screen.getByRole("spinbutton"), "10");
    await userEvent.click(screen.getByRole("button", { name: /start upload/i }));
    await vi.waitFor(() => expect(onStarted).toHaveBeenCalled());
    const [file, meta] = startUpload.mock.calls.at(-1)!;
    expect((file as File).name).toBe("report.csv");
    expect(meta).toEqual({ display_name: "Monthly report", tags: [], priority: 10 });
  });
});
