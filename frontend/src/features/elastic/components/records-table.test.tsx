import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-error";
import { renderWithProviders } from "@/testing/test-utils";
import type { ElasticRecords } from "@/types/api";

import { RecordsTable } from "./records-table";

const apiGet = vi.fn();
vi.mock("@/lib/api-client", () => ({ api: { get: (...args: unknown[]) => apiGet(...args) } }));

const SAMPLE: ElasticRecords = {
  source: "sample",
  columns: [
    { key: "timestamp", label: "Timestamp" },
    { key: "source", label: "Source" },
    { key: "event", label: "Event" },
    { key: "count", label: "Count" },
  ],
  count: 250,
  count_is_lower_bound: false,
  page: 1,
  page_size: 20,
  results: [{ timestamp: "2026-11-01T00:00:00Z", source: "reader", event: "file_read", count: 42 }],
};

describe("RecordsTable", () => {
  it("renders the columns the API sends and marks sample data", async () => {
    apiGet.mockResolvedValue({ data: SAMPLE });
    renderWithProviders(<RecordsTable />);
    expect(await screen.findByText("file_read")).toBeInTheDocument();
    for (const label of ["Timestamp", "Source", "Event", "Count"]) {
      expect(screen.getByRole("columnheader", { name: label })).toBeInTheDocument();
    }
    expect(screen.getByText("Sample data")).toBeInTheDocument();
    expect(screen.getByText("250 records")).toBeInTheDocument();
    expect(apiGet).toHaveBeenCalledWith("/elastic/records/", { params: { page: 1, page_size: 20 } });
  });

  it("shows the reason when Elasticsearch is not available", async () => {
    apiGet.mockRejectedValue(new ApiError(503, "elastic_unavailable", "Elasticsearch returned HTTP 401"));
    renderWithProviders(<RecordsTable />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Elasticsearch returned HTTP 401");
  });
});
