import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/testing/test-utils";

import { TargetList, TargetProfile } from "./audit-tables";
import type { Target } from "./inventory";

const targetState = vi.hoisted(() => ({
  target: null as Target | null,
}));

vi.mock("./api/get-console", () => ({
  useAuditTarget: () => ({
    isPending: false,
    isError: false,
    data: targetState.target ? { target: targetState.target, audits: [] } : undefined,
  }),
  useAuditPage: () => ({ data: { results: [], count: 0 }, isFetching: false, isError: false }),
  useAuditRecords: () => ({ data: { results: [], count: 0 }, isFetching: false, isError: false }),
  useSubdomainComments: () => ({ data: { results: [] }, isFetching: false }),
}));

vi.mock("./use-audit-sample", () => ({
  useAuditSample: () => ({
    data: { source: "elastic", targets: [], audits: [], records: [], comments: {} },
    isAdmin: true,
    editTarget: vi.fn(),
  }),
}));

const enrichedTarget: Target = {
  domain: "engine-demo-cedar.test",
  suffix: "test",
  enriched: true,
  business: "Cloud infrastructure",
  company: "Cedar Systems",
  nationality: "DE",
  language: "de",
  discoveredAt: null,
  recordCount: 1420,
  subdomains: [
    {
      subdomain: "portal.engine-demo-cedar.test",
      loginPage: "https://portal.engine-demo-cedar.test/login",
      sensitivity: "High",
      technologies: [],
    },
    {
      subdomain: "docs.engine-demo-cedar.test",
      loginPage: null,
      sensitivity: null,
      technologies: [],
    },
  ],
  technologies: [
    { name: "Nginx", version: "1.25", category: "Web server", count: 4 },
    { name: "React", version: "19", category: "JS framework", count: 3 },
    { name: "PostgreSQL", version: "16", category: "Database", count: 2 },
    { name: "Redis", version: null, category: "Cache", count: 1 },
  ],
  loginPages: ["https://portal.engine-demo-cedar.test/login"],
};

describe("TargetProfile first card redesign", () => {
  it("renders flat header, KPI records box, enriched data columns, sensitivity, and technologies", () => {
    targetState.target = enrichedTarget;
    renderWithProviders(<TargetProfile domain="engine-demo-cedar.test" />);

    expect(screen.getByText(".test")).toBeInTheDocument();
    expect(screen.getByText("Enriched target intelligence shown below.")).toBeInTheDocument();
    expect(screen.getByText("Total Credential Records")).toBeInTheDocument();
    expect(screen.getByText("1.4k")).toBeInTheDocument();
    expect(screen.getByLabelText("View credential records")).toBeInTheDocument();

    expect(screen.getByText("Enriched Data")).toBeInTheDocument();
    expect(screen.getByText("Cloud infrastructure")).toBeInTheDocument();
    expect(screen.getByText("Cedar Systems")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();

    expect(screen.getByText("Sensitivity (Login Pages)")).toBeInTheDocument();
    expect(screen.getByText("High: 1")).toBeInTheDocument();

    expect(screen.getByText("Technologies (Most Frequent)")).toBeInTheDocument();
    expect(screen.getByText("+1 more \u25be")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Show all 4/ }));
    expect(screen.getByText(/All Detected Technologies \(4\)/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Collapse/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Close/ }));
    expect(screen.queryByText(/All Detected Technologies \(4\)/)).toBeNull();
  });

  it("shows empty enriched state and opens inline editor on Add Enriched Data", () => {
    targetState.target = {
      ...enrichedTarget,
      enriched: false,
      business: null,
      company: null,
      nationality: null,
      language: null,
      technologies: [],
    };
    renderWithProviders(<TargetProfile domain="engine-demo-cedar.test" />);

    expect(screen.getAllByText("Enriched metadata is not available for this domain.").length).toBeGreaterThan(
      0,
    );
    expect(screen.getByText("None detected")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add Enriched Data" }));
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });
});

describe("TargetList live sorting", () => {
  it("enables Record Count and Suffix sorting in live mode while keeping Sensitivity gated", () => {
    renderWithProviders(<TargetList />);
    const recordHeader = screen.getByRole("columnheader", { name: /Record Count/i });
    const suffixHeader = screen.getByRole("columnheader", { name: /Suffix/i });
    const sensitivityHeader = screen.getByRole("columnheader", { name: /Sensitivity/i });

    expect(recordHeader).toHaveClass("ant-table-column-has-sorters");
    expect(suffixHeader).toHaveClass("ant-table-column-has-sorters");
    expect(sensitivityHeader).not.toHaveClass("ant-table-column-has-sorters");
  });
});
