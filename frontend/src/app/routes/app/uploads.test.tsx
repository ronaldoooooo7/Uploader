import { screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-error";
import { renderWithProviders } from "@/testing/test-utils";

import { UploadsRoute } from "./uploads";

const post = vi.fn();
vi.mock("@/lib/api-client", () => ({ api: { post: (...args: unknown[]) => post(...args) } }));
vi.mock("@/features/dashboard/components/summary-cards", () => ({ SummaryCards: () => <div>Summary</div> }));
vi.mock("@/features/uploads/components/uploads-table", () => ({
  UploadsTable: () => <div>Upload table</div>,
}));

describe("Reader status on Upload History entry", () => {
  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({ data: { result: "reading" } });
  });

  it("checks once in StrictMode and refreshes both cached views after completion", async () => {
    let resolve!: (value: unknown) => void;
    post.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const { queryClient, rerender } = renderWithProviders(
      <StrictMode>
        <UploadsRoute />
      </StrictMode>,
    );
    queryClient.setQueryData(["uploads", "page"], { old: true });
    queryClient.setQueryData(["stats"], { old: true });
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith("/uploads/refresh-reader-status/");
    resolve({ data: { result: "reading" } });
    await waitFor(() => expect(queryClient.getQueryState(["stats"])?.isInvalidated).toBe(true));
    expect(queryClient.getQueryState(["uploads", "page"])?.isInvalidated).toBe(true);
    rerender(
      <StrictMode>
        <UploadsRoute />
      </StrictMode>,
    );
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    rerender(<div>Another page</div>);
    rerender(
      <StrictMode>
        <UploadsRoute />
      </StrictMode>,
    );
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
  });

  it("keeps the page usable and shows a warning if the refresh request fails", async () => {
    post.mockRejectedValue(new ApiError(503, "unavailable", "Server unavailable"));
    renderWithProviders(<UploadsRoute />);
    expect(await screen.findByText("Unable to refresh Reader status")).toBeInTheDocument();
    expect(screen.getByText("Upload table")).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
  });
});
