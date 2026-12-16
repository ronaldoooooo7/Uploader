import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/testing/test-utils";

import { AuditJobDetail, JobList } from "./audit-tables";
import type { AuditJob, ConsoleData, Job } from "./inventory";

const apiGet = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ api: { get: (...args: unknown[]) => apiGet(...args) } }));
vi.mock("@/lib/auth", () => ({ useUser: () => ({ data: { id: 1, is_superuser: true } }) }));

const consoleState = vi.hoisted(() => ({
  data: {
    source: "elastic",
    targets: [],
    audits: [],
    counts: { targets: 0, records: 0, jobs: 0, stages: {} },
  } as ConsoleData,
}));
vi.mock("./use-audit-console", () => ({
  useAuditConsole: () => ({ data: consoleState.data, refresh: vi.fn(), isPending: false, isError: false }),
}));

const JOB_ID = "11111111-2222-3333-4444-555555555555";

const auditJob: AuditJob = {
  jobId: JOB_ID,
  totalCount: 40,
  processedCount: 16,
  validCount: 3,
  status: "running",
  domainCount: 7,
  subdomainCount: 12,
  createdAt: "2026-12-16T08:00:00Z",
  startedAt: "2026-12-16",
  endedAt: null,
  stageCounts: { queued: 1, running: 1, done: 0 },
};

const runRow: Job = {
  id: "9",
  jobId: JOB_ID,
  target: "cedar.test",
  subdomain: "www.cedar.test",
  loginPage: "https://www.cedar.test/sign-in",
  stage: "running",
  priority: 8,
  selectedStatuses: ["uncheck", "failed"],
  createdAt: "2026-12-16T08:00:00Z",
  startedAt: "2026-12-16",
  endedAt: null,
  total: 40,
  checked: 16,
  valid: 3,
};

beforeEach(() => {
  apiGet.mockReset();
});

describe("Audit Monitor & Single Audit Job Detail", () => {
  it("shows single Audit Jobs table without tabs, priority, or target names", async () => {
    apiGet.mockImplementation(async (url: string) => {
      if (url === "/audit/audit-jobs/") {
        return {
          data: {
            count: 1,
            results: [auditJob],
            stages: { queued: 0, running: 1, done: 0, all: 1 },
          },
        };
      }
      throw new Error("Unexpected GET " + url);
    });

    renderWithProviders(<JobList />);

    expect(await screen.findByText(/11111111/)).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByText("Login-Page Runs")).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Priority" })).not.toBeInTheDocument();

    const table = screen.getByRole("table");
    expect(within(table).getByRole("columnheader", { name: /Status/ })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: /Targets/ })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: /Subdomains/ })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: /Progress/ })).toBeInTheDocument();
    expect(within(table).queryByRole("columnheader", { name: "Total" })).not.toBeInTheDocument();
    expect(within(table).queryByRole("columnheader", { name: "Processed" })).not.toBeInTheDocument();
    expect(within(table).queryByRole("columnheader", { name: "Valid" })).not.toBeInTheDocument();
    expect(within(table).getByText("7")).toBeInTheDocument();
    expect(within(table).getByText("12")).toBeInTheDocument();
    expect(within(table).getByText("16 / 40 (3 valid)")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "cedar.test" })).not.toBeInTheDocument();

    const detailLink = screen.getByRole("link", { name: /View details/ });
    expect(detailLink).toHaveAttribute("href", "/audit-management/audits/" + JOB_ID);
  });

  it("renders single AuditJobDetail summary and child login-page runs", async () => {
    apiGet.mockImplementation(async (url: string) => {
      if (url === `/audit/audit-jobs/${JOB_ID}/`) {
        return {
          data: {
            job: auditJob,
            count: 1,
            results: [runRow],
            stages: { queued: 1, running: 1, done: 0, all: 2 },
          },
        };
      }
      throw new Error("Unexpected GET " + url);
    });

    renderWithProviders(<AuditJobDetail jobId={JOB_ID} />);

    expect(await screen.findByText(JOB_ID)).toBeInTheDocument();
    expect(screen.getByText("Queued: 1")).toBeInTheDocument();
    expect(screen.getByText("Running: 1")).toBeInTheDocument();
    expect(screen.getByText("Done: 0")).toBeInTheDocument();
    expect(screen.getByText("https://www.cedar.test/sign-in")).toBeInTheDocument();
    expect(screen.getByText("uncheck")).toBeInTheDocument();
    expect(screen.getByText("failed")).toBeInTheDocument();

    const table = screen.getByRole("table");
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent?.trim() ?? "");
    expect(headers).toEqual([
      "Login Page URL",
      "Target (Domain)",
      "Subdomain",
      "Audit status",
      "Priority",
      "Selected credential statuses",
      "Process Start Date",
      "Process End Date",
      "Audit records",
    ]);
    expect(within(table).queryByRole("progressbar")).not.toBeInTheDocument();
    const row = within(table).getAllByRole("row")[1];
    const cells = within(row).getAllByRole("cell");
    expect(cells[0]).toHaveTextContent("https://www.cedar.test/sign-in");
    expect(cells[0]).not.toHaveTextContent("running");
    expect(cells[3]).toHaveTextContent("running");
  });
});
