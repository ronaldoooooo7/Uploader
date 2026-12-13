import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/testing/test-utils";

import { QueueDialog } from "./audit-dialogs";
import { LoginPages, TechGroups } from "./audit-tables";
import type { ConsoleData, Job, Target } from "./inventory";

const apiPost = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ api: { post: (...args: unknown[]) => apiPost(...args) } }));

const consoleState = vi.hoisted(() => ({
  data: { source: "elastic", targets: [], audits: [], records: [], comments: {} } as ConsoleData,
}));
vi.mock("./use-audit-sample", () => ({
  useAuditSample: () => ({ data: consoleState.data, isAdmin: true, editSubdomain: vi.fn() }),
}));

const target: Target = {
  domain: "example.com",
  suffix: "com",
  enriched: true,
  business: null,
  company: null,
  nationality: null,
  language: null,
  discoveredAt: null,
  subdomains: [
    {
      subdomain: "www.example.com",
      loginPage: "https://www.example.com/login",
      sensitivity: "Medium",
      technologies: [],
    },
    {
      subdomain: "api.example.com",
      loginPage: "https://api.example.com/sso",
      sensitivity: "Low",
      technologies: [],
    },
  ],
  technologies: [
    { name: "Nginx", version: "1.25", category: "Web server", count: 3 },
    { name: "Vue.js", version: null, category: "JavaScript frameworks", count: 2 },
  ],
  loginPages: ["https://www.example.com/login", "https://api.example.com/sso"],
};

const audit: Job = {
  id: "job-1",
  target: "example.com",
  subdomain: "www.example.com",
  loginPage: "https://www.example.com/login",
  sensitivity: "Medium",
  stage: "done",
  priority: 7,
  total: 10,
  checked: 10,
  valid: 8,
  createdAt: "2026-12-01T00:00:00Z",
  startedAt: "2026-12-01T00:00:00Z",
  endedAt: null,
  screenshots: [],
};

beforeEach(() => {
  consoleState.data = {
    source: "elastic",
    targets: [target],
    audits: [audit],
    records: [],
    comments: {},
  };
  apiPost.mockReset();
  apiPost.mockResolvedValue({ data: "Request completed." });
});

describe("Target List modal updates", () => {
  it("shows technology version in its own column, not joined to the name", () => {
    renderWithProviders(<TechGroups target={target} preview />);
    fireEvent.click(screen.getByRole("button", { name: /Nginx/ }));

    expect(screen.getAllByRole("columnheader", { name: "Technology" })[0]).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader", { name: "Version" })[0]).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader", { name: "Count" })[0]).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Nginx" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "1.25" })).toBeInTheDocument();
    expect(screen.queryByText(/Nginx 1\.25/)).toBeNull();
  });

  it("groups login URLs under their subdomains and filters by either", () => {
    renderWithProviders(<LoginPages target={target} />);
    fireEvent.click(screen.getByRole("button", { name: /www\.example\.com\/login/ }));

    expect(screen.getByText("www.example.com")).toBeInTheDocument();
    expect(screen.getByText("api.example.com")).toBeInTheDocument();
    expect(screen.getByText("https://api.example.com/sso")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search subdomains or login URLs"), {
      target: { value: "api" },
    });
    expect(screen.queryByText("www.example.com")).toBeNull();
    expect(screen.getByText("api.example.com")).toBeInTheDocument();
  });

  it("inherits domain priority from existing audit jobs, with searchable collapsible domains", () => {
    renderWithProviders(<QueueDialog targets={[target]} label="Send to Audit" />);
    fireEvent.click(screen.getByRole("button", { name: "Send to Audit" }));

    expect(screen.getByLabelText("Priority for example.com")).toHaveValue("7");
    expect(screen.getByLabelText("Priority for www.example.com (https://www.example.com/login)")).toHaveValue(
      "7",
    );
    expect(screen.getByLabelText("Priority for api.example.com (https://api.example.com/sso)")).toHaveValue(
      "7",
    );
    expect(screen.getByText("Inherited P7")).toBeInTheDocument();
    const wwwChild = () =>
      screen.queryByRole("checkbox", { name: /www\.example\.com \(0 rec\)/, hidden: true });
    expect(wwwChild()).toBeInTheDocument();

    // Collapse the domain, then expand it again.
    const header = document.querySelector(".ant-collapse-header")!;
    expect(header).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "true");

    // Search narrows the visible subdomains.
    fireEvent.change(screen.getByLabelText("Search targets, subdomains or login pages"), {
      target: { value: "api" },
    });
    expect(wwwChild()).toBeNull();
    expect(screen.getByRole("checkbox", { name: /api\.example\.com \(0 rec\)/ })).toBeInTheDocument();
  });

  it("cascades parent priority and status changes to children and submits per-entry values", async () => {
    apiPost.mockResolvedValue({
      data: { results: [{ subdomainId: 1, status: "sent_to_bruteforce", bruteforceId: 10 }] },
    });
    renderWithProviders(<QueueDialog targets={[target]} label="Send to Audit" />);
    fireEvent.click(screen.getByRole("button", { name: "Send to Audit" }));

    const allStatuses = within(screen.getByRole("group", { name: "Statuses for all" }));
    const domainStatuses = within(screen.getByRole("group", { name: "Statuses for example.com" }));
    const wwwStatuses = within(
      screen.getByRole("group", { name: "Statuses for www.example.com (https://www.example.com/login)" }),
    );
    const apiStatuses = within(
      screen.getByRole("group", { name: "Statuses for api.example.com (https://api.example.com/sso)" }),
    );

    expect(allStatuses.getByRole("checkbox", { name: "uncheck" })).toBeChecked();
    expect(domainStatuses.getByRole("checkbox", { name: "uncheck" })).toBeChecked();
    expect(wwwStatuses.getByRole("checkbox", { name: "uncheck" })).toBeChecked();

    // Override child priority and status, then verify parent cascade resets children.
    const domainPriority = screen.getByLabelText("Priority for example.com");
    const wwwPriority = screen.getByLabelText("Priority for www.example.com (https://www.example.com/login)");
    const apiPriority = screen.getByLabelText("Priority for api.example.com (https://api.example.com/sso)");

    fireEvent.change(wwwPriority, { target: { value: "2" } });
    expect(wwwPriority).toHaveValue("2");
    fireEvent.change(domainPriority, { target: { value: "9" } });
    expect(wwwPriority).toHaveValue("9");
    expect(apiPriority).toHaveValue("9");

    // Global priority change cascades to domain and all children.
    fireEvent.change(screen.getByLabelText(/Fallback Queue Priority \(0-10\)/), { target: { value: "4" } });
    expect(domainPriority).toHaveValue("4");
    expect(wwwPriority).toHaveValue("4");
    expect(apiPriority).toHaveValue("4");

    // Child status override followed by domain cascade, then a targeted child override.
    fireEvent.click(wwwStatuses.getByRole("checkbox", { name: "valid" }));
    expect(wwwStatuses.getByRole("checkbox", { name: "valid" })).toBeChecked();

    fireEvent.click(domainStatuses.getByRole("checkbox", { name: "failed" }));
    expect(domainStatuses.getByRole("checkbox", { name: "failed" })).toBeChecked();
    expect(wwwStatuses.getByRole("checkbox", { name: "failed" })).toBeChecked();
    expect(wwwStatuses.getByRole("checkbox", { name: "valid" })).not.toBeChecked();
    expect(apiStatuses.getByRole("checkbox", { name: "failed" })).toBeChecked();

    // Global status update cascades across everything, then set one subdomain override.
    fireEvent.click(allStatuses.getByRole("checkbox", { name: "valid" }));
    expect(domainStatuses.getByRole("checkbox", { name: "valid" })).toBeChecked();
    expect(domainStatuses.getByRole("checkbox", { name: "failed" })).not.toBeChecked();

    fireEvent.click(apiStatuses.getByRole("checkbox", { name: "failed" }));
    fireEvent.change(apiPriority, { target: { value: "8" } });

    fireEvent.click(screen.getByRole("button", { name: /Confirm & Enqueue 2 Subdomains/ }));

    expect(apiPost).toHaveBeenCalledWith("/audit/queue/", {
      entries: [
        {
          target: "example.com",
          subdomain: "www.example.com",
          loginPage: "https://www.example.com/login",
          priority: 4,
          selectedStatuses: ["uncheck", "valid"],
        },
        {
          target: "example.com",
          subdomain: "api.example.com",
          loginPage: "https://api.example.com/sso",
          priority: 8,
          selectedStatuses: ["uncheck", "failed", "valid"],
        },
      ],
      selectedStatuses: ["uncheck", "valid"],
    });
  });
});
