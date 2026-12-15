import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "@/testing/test-utils";
import { queryLanguage } from "./query-language";
import { CredentialPassword } from "./audit-tables";
import { withServerSearch } from "./server-search";

describe("audit queries and credential password display", () => {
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
  it("displays supplied credential password values with no reveal action", () => {
    const metadata = {
      id: "rec-1",
      target: "fixture.example",
      subdomain: null,
      url: "",
      sensitivity: null,
      status: null,
      discoveredAt: null,
      validatedAt: null,
    };
    renderWithProviders(
      <>
        <CredentialPassword record={{ ...metadata, password: "cred-value-1" }} />
        <CredentialPassword record={metadata} />
      </>,
    );
    expect(screen.getByText("cred-value-1")).toBeVisible();
    expect(screen.getByLabelText("Password unavailable")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Reveal" })).toBeNull();
  });
  it("parses Kibana-style exists and is-empty conditions", () => {
    const cols = {
      business: { label: "Business", type: "string", getValue: (row: { business: string }) => row.business },
    };
    const filled = queryLanguage.parseManualQuery("business: *", cols);
    expect(filled.ok).toBe(true);
    if (filled.ok) {
      expect(filled.ast).toMatchObject({ type: "COND", column: "business", operator: "exists", value: "*" });
      expect(queryLanguage.evaluateManualAst({ business: "Retail" }, filled.ast, cols)).toBe(true);
      expect(queryLanguage.evaluateManualAst({ business: "" }, filled.ast, cols)).toBe(false);
    }
    const missing = queryLanguage.parseManualQuery("business is empty", cols);
    expect(missing.ok).toBe(true);
    if (missing.ok) {
      expect(missing.ast).toMatchObject({ operator: "not_exists" });
      expect(queryLanguage.evaluateManualAst({ business: "" }, missing.ast, cols)).toBe(true);
    }
    const fromRules = queryLanguage.parseManualQuery('business exists "*"', cols);
    expect(fromRules.ok).toBe(true);
    if (fromRules.ok) {
      expect(fromRules.ast).toMatchObject({ operator: "exists" });
    }
    const negated = queryLanguage.parseManualQuery("NOT business: !*", cols);
    expect(negated.ok).toBe(true);
    if (negated.ok) {
      expect(queryLanguage.evaluateManualAst({ business: "Retail" }, negated.ast, cols)).toBe(true);
    }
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
