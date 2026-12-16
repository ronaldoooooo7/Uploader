import { fireEvent, screen } from "@testing-library/react";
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
  domainCount: 1,
  subdomainCount: 2,
  domains: ["cedar.test"],
  priority: 8,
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
  sensitivity: "",
  stage: "running",
  priority: 8,
  selectedStatuses: ["uncheck", "failed"],
  createdAt: "2026-12-16T08:00:00Z",
  startedAt: "2026-12-16",
  endedAt: null,
  screenshots: [],
  total: 40,
  checked: 16,
  valid: 3,
};

beforeEach(() => {
  apiGet.mockReset();
});

describe("Audit Monitor & Single Audit Job Detail", () => {
  it("shows Audit Jobs grouped by jobId and switches to Login-Page Runs", async () => {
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
      if (url === "/audit/jobs/") {
        return {
          data: {
            count: 1,
            results: [runRow],
            stages: { queued: 0, running: 1, done: 0, all: 1 },
          },
        };
      }
      throw new Error("Unexpected GET " + url);
    });

    renderWithProviders(<JobList />);

    expect(await screen.findByText(/11111111/)).toBeInTheDocument();
    const detailLink = screen.getByRole("link", { name: /View details/ });
    expect(detailLink).toHaveAttribute("href", "/audit-management/audits/" + JOB_ID);
    expect(screen.getByRole("link", { name: "cedar.test" })).toHaveAttribute(
      "href",
      "/audit-management/targets/cedar.test",
    );

    fireEvent.click(screen.getByRole("tab", { name: "Login-Page Runs" }));
    expect(await screen.findByText("https://www.cedar.test/sign-in")).toBeInTheDocument();
    expect(screen.getByText("uncheck")).toBeInTheDocument();
    expect(screen.getByText("failed")).toBeInTheDocument();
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
  });
});
