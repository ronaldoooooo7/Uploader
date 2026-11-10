import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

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
  it("requires a priority", async () => {
    renderWithProviders(<UploadFileModal open onClose={vi.fn()} onStarted={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: /start upload/i }));
    expect(await screen.findByText("Choose a priority between 0 and 10")).toBeInTheDocument();
    expect(startUpload).not.toHaveBeenCalled();
  });

  it("shows why the server refused the upload", async () => {
    startUpload.mockRejectedValueOnce(
      new ApiError(429, "upload_slots_full", "full", { max_concurrent_uploads: 3 }),
    );
    renderWithProviders(<UploadFileModal open onClose={vi.fn()} onStarted={vi.fn()} />);
    pickFile();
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
    await userEvent.type(screen.getByRole("spinbutton"), "10");
    await userEvent.click(screen.getByRole("button", { name: /start upload/i }));
    await vi.waitFor(() => expect(onStarted).toHaveBeenCalled());
    const [file, meta] = startUpload.mock.calls.at(-1)!;
    expect((file as File).name).toBe("report.csv");
    expect(meta).toEqual({ display_name: "Monthly report", tags: [], priority: 10 });
  });
});
