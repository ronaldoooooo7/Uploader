import { screen } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { AuditJobDetailRoute, MonitorRoute, RecordsRoute } from "@/app/routes/app/audit-console";
import { api } from "@/lib/api-client";
import { renderWithProviders } from "@/testing/test-utils";

vi.mock("@/lib/api-client", () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/lib/auth", () => ({ useUser: () => ({ data: { id: 1, is_superuser: true } }) }));

const elasticRecords = {
  source: "elastic",
  count: 1,
  next: null,
  previous: null,
  elapsedMs: 12,
  results: [
    {
      id: "rec-1",
      target: "elastic-only.example",
      subdomain: "auth.elastic-only.example",
      url: "https://auth.elastic-only.example/login",
      sensitivity: "high",
      username: "synthetic-user",
      password: "synthetic-value",
      status: "valid",
      discoveredAt: "2026-12-01T00:00:00Z",
      validatedAt: "2026-12-02T00:00:00Z",
    },
  ],
};

describe("RecordsRoute without Engine", () => {
  it("renders Elastic credential records even when /audit/console/ fails", async () => {
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url.startsWith("/audit/console/")) {
        return Promise.reject(new Error("Engine unavailable"));
      }
      if (url.startsWith("/audit/records/")) {
        return Promise.resolve({ data: elasticRecords });
      }
      return Promise.resolve({ data: { results: [], count: 0 } });
    });

    renderWithProviders(<RecordsRoute />, { route: "/audit/records" });

    expect(await screen.findByText("https://auth.elastic-only.example/login")).toBeInTheDocument();
    expect(screen.getByText("synthetic-user")).toBeInTheDocument();
    expect(screen.queryByText(/Could not load audit data/i)).not.toBeInTheDocument();
  });

  it("renders Elastic metadata tag and records when console returns empty Engine tables", async () => {
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url.startsWith("/audit/console/")) {
        return Promise.resolve({
          data: {
            source: "elastic",
            targets: [],
            audits: [],
            counts: { targets: 0, records: 42, jobs: 0, stages: {} },
          },
        });
      }
      if (url.startsWith("/audit/records/")) {
        return Promise.resolve({ data: elasticRecords });
      }
      return Promise.resolve({ data: { results: [], count: 0 } });
    });

    renderWithProviders(<RecordsRoute />, { route: "/audit/records" });

    expect(await screen.findByText("https://auth.elastic-only.example/login")).toBeInTheDocument();
    expect(await screen.findByText("Elastic metadata")).toBeInTheDocument();
  });

  it("renders MonitorRoute without description banner, Elastic metadata tag, or tabs", async () => {
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url.startsWith("/audit/console/")) {
        return Promise.resolve({
          data: {
            source: "elastic",
            targets: [],
            audits: [],
            counts: { targets: 0, records: 0, jobs: 0, stages: {} },
          },
        });
      }
      return Promise.resolve({
        data: { results: [], count: 0, stages: { queued: 0, running: 0, done: 0, all: 0 } },
      });
    });

    renderWithProviders(<MonitorRoute />, { route: "/audit-management/audits" });

    expect(await screen.findByText("Audit jobs (by Job ID)")).toBeInTheDocument();
    expect(screen.queryByText(/Monitor audit job batches/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Elastic metadata")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });

  it("renders AuditJobDetailRoute without Elastic metadata tag", async () => {
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url.startsWith("/audit/console/")) {
        return Promise.resolve({
          data: {
            source: "elastic",
            targets: [],
            audits: [],
            counts: { targets: 0, records: 0, jobs: 0, stages: {} },
          },
        });
      }
      return Promise.resolve({
        data: {
          job: {
            jobId: "11111111-2222-3333-4444-555555555555",
            totalCount: 10,
            processedCount: 5,
            validCount: 1,
            status: "running",
            domainCount: 1,
            subdomainCount: 1,
            createdAt: "2026-12-16T08:00:00Z",
            startedAt: "2026-12-16",
            endedAt: null,
            stageCounts: { queued: 0, running: 1, done: 0 },
          },
          results: [],
          count: 0,
          stages: { queued: 0, running: 1, done: 0, all: 1 },
        },
      });
    });

    renderWithProviders(
      <Routes>
        <Route path="/audit-management/audits/:jobId" element={<AuditJobDetailRoute />} />
      </Routes>,
      {
        route: "/audit-management/audits/11111111-2222-3333-4444-555555555555",
      },
    );

    expect(await screen.findByText(/11111111-2222-3333-4444-555555555555/)).toBeInTheDocument();
    expect(screen.queryByText("Elastic metadata")).not.toBeInTheDocument();
  });
});
