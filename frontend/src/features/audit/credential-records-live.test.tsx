import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { renderWithProviders } from "@/testing/test-utils";

import { RecordList } from "./audit-tables";

const apiGet = vi.fn();
vi.mock("@/lib/api-client", () => ({ api: { get: (...args: unknown[]) => apiGet(...args) } }));
vi.mock("@/lib/auth", () => ({ useUser: () => ({ data: { id: 1, is_superuser: true } }) }));
vi.mock("./use-audit-sample", () => ({
  useAuditSample: () => ({ data: { targets: [], source: "elastic" } }),
}));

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
