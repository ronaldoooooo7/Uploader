import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api-client";
import { renderWithProviders } from "@/testing/test-utils";
import { inventory } from "./inventory";
import { queryLanguage } from "./query-language";
import { advanceSample } from "./use-audit-sample";
import { SamplePassword } from "./audit-tables";

describe("reference filters and sample outcomes", () => {
  const columns = {
    name: { label: "Name", type: "string", getValue: (r: { name: string; count: number }) => r.name },
    count: { label: "Count", type: "number", getValue: (r: { name: string; count: number }) => r.count },
  };
  it("evaluates nested boolean queries, regexes, negation and numeric ranges", () => {
    const query = queryLanguage.parseManualQuery(
      'NOT (name regex "^test" OR count between 2 AND 5) AND count >= 1',
      columns,
    );
    expect(query.ok).toBe(true);
    if (query.ok) {
      expect(queryLanguage.evaluateManualAst({ name: "Alpha", count: 6 }, query.ast, columns)).toBe(true);
      expect(queryLanguage.evaluateManualAst({ name: "Test Fixture", count: 6 }, query.ast, columns)).toBe(
        false,
      );
      expect(queryLanguage.evaluateManualAst({ name: "Alpha", count: 3 }, query.ast, columns)).toBe(false);
    }
    expect(queryLanguage.parseManualQuery("name !", columns).ok).toBe(false);
    expect(queryLanguage.parseManualQuery("unknown = 1", columns).ok).toBe(false);
  });
  it("advances only seeded sample outcomes and preserves the source fixture", () => {
    const before = inventory.records.map((r) => r.status);
    const after = advanceSample(inventory);
    expect(after.records.filter((r) => r.status === "untried").length).toBeLessThan(
      before.filter((s) => s === "untried").length,
    );
    expect(inventory.records.map((r) => r.status)).toEqual(before);
    expect(after.records.map((r) => r.id)).toEqual(inventory.records.map((r) => r.id));
  });
  it("waits for a successful audit entry before displaying a fixture password", async () => {
    const record = inventory.records[0];
    const post = vi
      .spyOn(api, "post")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ data: {} });
    try {
      renderWithProviders(<SamplePassword record={record} />);
      fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
      expect(await screen.findByText("Could not record the reveal. Try again.")).toBeVisible();
      expect(screen.queryByText(record.password)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
      expect(await screen.findByText(record.password)).toBeVisible();
      expect(post).toHaveBeenCalledWith("/audit/sample/reveals/", {
        sample_id: record.id,
        target: record.target,
        login_page: record.url,
      });
      fireEvent.click(screen.getByRole("button", { name: "Hide" }));
      await waitFor(() => expect(screen.queryByText(record.password)).toBeNull());
    } finally {
      post.mockRestore();
    }
  });
});
