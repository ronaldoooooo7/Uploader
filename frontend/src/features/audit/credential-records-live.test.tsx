import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { renderWithProviders } from "@/testing/test-utils";

import { RecordList } from "./audit-tables";

const apiGet = vi.fn();
vi.mock("@/lib/api-client", () => ({ api: { get: (...args: unknown[]) => apiGet(...args) } }));
vi.mock("@/lib/auth", () => ({ useUser: () => ({ data: { id: 1, is_superuser: true } }) }));
vi.mock("./use-audit-console", () => ({
  useAuditConsole: () => ({ data: { targets: [], source: "elastic" } }),
}));

it("sends the advanced-search AST to the Elastic records endpoint", async () => {
  apiGet.mockResolvedValue({ data: { source: "elastic", count: 0, results: [] } });
  const rule = JSON.stringify({
    field: "Target (domain)",
    operation: "contains",
    term: "sbi",
  });
  renderWithProviders(<RecordList />, { route: "/?" + new URLSearchParams({ rule }) });
  expect(await screen.findByRole("button", { name: "Advanced Search" })).toBeInTheDocument();
  await screen.findByText("No credential records found");
  const params = (apiGet.mock.calls.at(-1)![1] as { params: URLSearchParams }).params;
  expect(JSON.parse(params.get("advanced")!)).toMatchObject({
    type: "COND",
    column: "domain",
    operator: "contains",
    value: "sbi",
  });
});

it("shows live username and password from the Elastic connector", async () => {
  apiGet.mockResolvedValue({
    data: {
      source: "elastic",
      count: 1,
      elapsedMs: 4,
      results: [
        {
          id: "doc-1",
          target: "example.test",
          subdomain: "www",
          url: "https://example.test/login",
          sensitivity: null,
          status: null,
          username: "alice",
          password: "s3cret",
          discoveredAt: "2026-11-28T10:00:00Z",
          validatedAt: null,
        },
      ],
    },
  });
  renderWithProviders(<RecordList />);
  expect(await screen.findByText("alice")).toBeInTheDocument();
  expect(screen.getByText("s3cret")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Copy password" })).toBeInTheDocument();
});
