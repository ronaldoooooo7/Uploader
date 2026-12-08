import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderWithProviders } from "@/testing/test-utils";
import type { Stats } from "@/types/api";

import { SummaryCardsView } from "./summary-cards";

const STATS: Stats = {
  files: { total: 6, uploading: 1, paused: 1, queued: 2, reading: 1, read_done: 1, expired: 0 },
  stored: { files: 4, bytes: 3 * 1024 ** 3 },
  uploads: { slots_max: 3, slots_in_use: 1, pending_bytes: 1024 ** 3 },
  reading: {
    lines_read: 1100,
    lines_accepted: 1040,
    current: {
      id: "1",
      display_name: "customers.csv",
      lines_read: 100,
      lines_accepted: 90,
      reading_started_at: null,
      reader_status_at: null,
      reader_error: "",
    },
  },
  storage: {
    total_bytes: 100 * 1024 ** 3,
    free_bytes: 80 * 1024 ** 3,
    used_bytes: 20 * 1024 ** 3,
    used_percent: 20,
  },
  storage_error: "",
  generated_at: "2026-11-09T00:00:00Z",
};

describe("SummaryCardsView", () => {
  it("shows the numbers of every card", () => {
    renderWithProviders(<SummaryCardsView stats={STATS} loading={false} />);
    expect(screen.getByText("3.00 GB")).toBeInTheDocument();
    expect(screen.getByText("80.0 GB")).toBeInTheDocument();
    expect(screen.getByText("customers.csv")).toBeInTheDocument();
    expect(screen.getByText("1.1k lines")).toBeInTheDocument();
    expect(screen.getByText("1k accepted")).toBeInTheDocument();
    expect(screen.getByTitle("1,100")).toBeInTheDocument();
    expect(screen.getByTitle("1,040")).toBeInTheDocument();
  });

  it("explains when the storage cannot be reached", () => {
    renderWithProviders(
      <SummaryCardsView
        stats={{ ...STATS, storage: null, storage_error: "The file storage is not reachable right now." }}
        loading={false}
      />,
    );
    expect(screen.getByText(/not reachable right now/)).toBeInTheDocument();
  });
});
