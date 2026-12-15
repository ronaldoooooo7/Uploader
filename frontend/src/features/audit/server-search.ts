import { queryLanguage } from "./query-language";

export const operations = [
  "contains",
  "not_contains",
  "equals",
  "not_equals",
  "starts_with",
  "ends_with",
  "regex",
  ">",
  ">=",
  "<",
  "<=",
  "between",
  "any_of",
  "none_of",
  "exists",
  "not_exists",
] as const;

export type Rule = {
  field: string;
  operation: (typeof operations)[number];
  term: string;
  end?: string;
  not?: boolean;
  join?: "AND" | "OR";
};

export const columnKey = (label: string) =>
  ({
    "Target (domain)": "domain",
    "Audit status": "status",
    Records: "record_count",
    "Record Count": "record_count",
    "Technology categories": "tech_categories",
  })[label] ?? label.toLowerCase().replace(/ +/g, "_");

export function columnType(key: string) {
  if (key === "tech_categories") return "multiselect";
  if (["technologies", "subdomains", "login_pages"].includes(key)) return "list";
  if (key === "record_count" || key.startsWith("sensitivity_")) return "number";
  return "string";
}

export function readRules(encoded: string[], fields: string[]) {
  return encoded.flatMap((entry) => {
    try {
      const r = JSON.parse(entry) as Rule;
      return r && fields.includes(r.field) && operations.includes(r.operation) && typeof r.term === "string"
        ? [r]
        : [];
    } catch {
      return [];
    }
  });
}

export function renderQuery(rules: Rule[]) {
  return rules
    .map(
      (r, i) =>
        (i ? (r.join === "OR" ? "OR" : "AND") + " " : "") +
        (r.not ? "NOT " : "") +
        columnKey(r.field) +
        " " +
        r.operation +
        " " +
        JSON.stringify(r.term) +
        (r.operation === "between" ? " AND " + JSON.stringify(r.end ?? "") : ""),
    )
    .join(" ");
}

const shared = [
  "Target (domain)",
  "Sensitivity",
  "Business",
  "Company",
  "Nationality",
  "Language",
  "Suffix",
  "Login pages",
  "Technology categories",
];
const fields = {
  targets: [
    ...shared,
    "Record Count",
    "Subdomains",
    "Technologies",
    "Sensitivity high",
    "Sensitivity medium",
    "Sensitivity low",
    "Sensitivity not_detected",
  ],
  records: [...shared, "URL", "Username", "Audit status", "Subdomain", "Port", "Modified"],
};

const condition = (column: string, operator: string, value: string, value2?: string) => ({
  type: "COND",
  column,
  operator,
  value,
  value2,
});

function numericColumn(column: string, text: string) {
  const range = /^(\d+)\s*-\s*(\d+)$/.exec(text.trim());
  if (range) return condition(column, "between", range[1], range[2]);
  const match = /^(>=|<=|>|<|=)?\s*(\d+)$/.exec(text.trim());
  const operator = match && ({ ">=": "gte", "<=": "lte", ">": "gt", "<": "lt", "=": "eq" }[match[1]] ?? "eq");
  return match && operator ? condition(column, operator, match[2]) : condition(column, "lt", "0");
}

function sensitivityColumn(text: string) {
  const aliases: Record<string, string> = {
    high: "high",
    h: "high",
    medium: "medium",
    med: "medium",
    m: "medium",
    low: "low",
    l: "low",
    "not detected": "not_detected",
    nd: "not_detected",
    "n/d": "not_detected",
    not_detected: "not_detected",
    unknown: "not_detected",
  };
  return text
    .toLowerCase()
    .split(",")
    .map((part) => {
      const match = /^\s*([a-z_ /]+)(.*)$/.exec(part.trim());
      const level = match && aliases[match[1].trim()];
      return level && match
        ? numericColumn("sensitivity_" + level, match[2] || ">0")
        : condition("record_count", "lt", "0");
    });
}

export function withServerSearch(params: URLSearchParams, view: "targets" | "records") {
  const request = new URLSearchParams(params);
  request.delete("advanced");
  const labels = fields[view];
  const rules = readRules(params.getAll("rule"), labels);
  const text = params.get("query") ?? renderQuery(rules);
  const meta = Object.fromEntries(
    labels.map((label) => {
      const key = columnKey(label);
      return [key, { label, type: columnType(key), getValue: () => "" }];
    }),
  );
  const parsed = queryLanguage.parseManualQuery(text, meta);
  let tree = parsed.ok ? parsed.ast : null;
  const append = (next: unknown) => {
    tree = tree ? { type: "AND", left: tree, right: next } : next;
  };
  for (const [key, value] of params) {
    if (!key.startsWith("column.") || !value.trim()) continue;
    const label = key.slice(7);
    if (!labels.includes(label)) continue;
    const column = columnKey(label);
    if (view === "targets" && column === "sensitivity") sensitivityColumn(value).forEach(append);
    else if (column === "record_count") append(numericColumn(column, value));
    else append(condition(column, column === "login_pages" ? "regex" : "contains", value));
  }
  if (view === "records" && params.get("loginRegex"))
    append(condition("login_pages", "regex", params.get("loginRegex")!));
  if (tree) request.set("advanced", JSON.stringify(tree));
  for (const key of [...request.keys()])
    if (key === "query" || key === "rule" || key === "loginRegex" || key.startsWith("column."))
      request.delete(key);
  return request;
}
