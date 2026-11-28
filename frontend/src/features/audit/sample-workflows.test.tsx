import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "@/testing/test-utils";
import { queryLanguage } from "./query-language";
import { SamplePassword } from "./audit-tables";
import { withServerSearch } from "./server-search";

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
  it("displays only supplied synthetic sample values and has no reveal action", () => {
    const metadata = {
      id: "sample",
      target: "sample.example",
      subdomain: null,
      url: "",
      sensitivity: null,
      status: null,
      discoveredAt: null,
      validatedAt: null,
    };
    renderWithProviders(
      <>
        <SamplePassword record={{ ...metadata, password: "sample-REC-1" }} />
        <SamplePassword record={metadata} />
      </>,
    );
    expect(screen.getByText("sample-REC-1")).toBeVisible();
    expect(screen.getByLabelText("Password unavailable")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Reveal" })).toBeNull();
  });
  it("sends applied Boolean filters and compound column filters to the paginated API", () => {
    const filters = new URLSearchParams({
      query: 'NOT (domain contains "test" OR record_count < 2)',
      "column.Sensitivity": "high, med>=2",
      "column.Login pages": "^https://",
      page: "2",
    });
    const request = withServerSearch(filters, "targets");
    expect(request.get("page")).toBe("2");
    expect(request.has("query")).toBe(false);
    expect(request.has("column.Sensitivity")).toBe(false);
    const expression = JSON.parse(request.get("advanced")!);
    expect(expression).toMatchObject({
      type: "AND",
      left: {
        type: "AND",
        left: {
          type: "AND",
          left: { type: "NOT", expr: { type: "OR" } },
          right: { column: "sensitivity_high", operator: "gt", value: "0" },
        },
        right: { column: "sensitivity_medium", operator: "gte", value: "2" },
      },
      right: { column: "login_pages", operator: "regex", value: "^https://" },
    });
  });
});
