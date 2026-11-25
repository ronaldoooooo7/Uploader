import { Button, Card, Checkbox, Empty, Flex, Input, Modal, Popover, Select, Space, Table, Tag } from "antd";
import { queryLanguage } from "./query-language";
import type { TableProps, TableColumnsType } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import type { ReactNode } from "react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { paths } from "@/config/paths";

export function TargetLink({ domain }: { domain: string }) {
  return <Link to={paths.app.targets.path + "/" + encodeURIComponent(domain)}>{domain}</Link>;
}

export function Status({ value, count }: { value: string | null; count?: number }) {
  const colors: Record<string, string> = {
    valid: "success",
    invalid: "error",
    running: "processing",
    done: "success",
    queued: "warning",
    High: "volcano",
    Medium: "gold",
    Low: "blue",
  };
  return (
    <Tag color={colors[value ?? ""]}>
      {value || "Not detected"}
      {count !== undefined && " (" + count + ")"}
    </Tag>
  );
}

export function Detail({ label, title, children }: { label: ReactNode; title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="small" onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Modal
        open={open}
        title={title}
        onCancel={() => setOpen(false)}
        footer={<Button onClick={() => setOpen(false)}>Close</Button>}
        destroyOnHidden
      >
        {children}
      </Modal>
    </>
  );
}

export function FilterSelect({ label, values, name }: { label: string; values: string[]; name: string }) {
  const [params, set] = useSearchParams();
  return (
    <label className="grid-filter-field">
      <span className="grid-filter-label">{label}</span>
      <Select
        aria-label={label}
        placeholder={"All " + label.toLowerCase()}
        allowClear
        showSearch
        value={params.get(name) || undefined}
        options={[...new Set(values.filter(Boolean))].sort().map((value) => ({ value, label: value }))}
        onChange={(value) =>
          set((current) => {
            const next = new URLSearchParams(current);
            if (value) next.set(name, value);
            else next.delete(name);
            next.delete("page");
            return next;
          })
        }
      />
    </label>
  );
}

type Field<Row> = {
  title: string;
  value: (r: Row) => string | number;
  render?: (r: Row) => ReactNode;
  width?: number;
};
const operations = [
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
] as const;
type Rule = {
  field: string;
  operation: (typeof operations)[number];
  term: string;
  end?: string;
  not?: boolean;
  join?: "AND" | "OR";
};
const columnKey = (label: string) =>
  ({
    "Target (domain)": "domain",
    "Audit status": "status",
    Records: "record_count",
    "Technology categories": "tech_categories",
  })[label] ?? label.toLowerCase().replace(/ +/g, "_");
function renderQuery(rules: Rule[]) {
  return rules
    .map(
      (r, i) =>
        (i ? (r.join || "AND") + " " : "") +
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
export function AuditGrid<Row extends object>({
  title,
  rows,
  fields,
  rowKey,
  filters,
  extra,
  selection,
  scope = "",
  extraFields = [],
  initialSort,
  pageSize = 10,
}: {
  title: string;
  rows: Row[];
  fields: Field<Row>[];
  rowKey: (r: Row) => string;
  filters?: ReactNode;
  extra?: ReactNode;
  selection?: React.ComponentProps<typeof Table<Row>>["rowSelection"];
  scope?: string;
  extraFields?: Field<Row>[];
  initialSort?: [string, "ascend" | "descend"];
  pageSize?: number;
}) {
  const [params, setParams] = useSearchParams();
  const [hidden, setHidden] = useState<string[]>([]);
  const searchKey = scope + "q";
  const ruleKey = scope + "rule";
  const manualKey = scope + "query";
  const allFields = [...fields, ...extraFields];
  const meta = Object.fromEntries(
    allFields.map((f) => {
      const isList = ["Technologies", "Technology categories", "Subdomains", "Login pages"].includes(f.title);
      const type =
        f.title === "Technology categories"
          ? "multiselect"
          : isList
            ? "list"
            : rows.length && typeof f.value(rows[0]) === "number"
              ? "number"
              : "string";
      return [
        columnKey(f.title),
        {
          label: f.title,
          type,
          getValue: (r: Row) =>
            isList
              ? String(f.value(r))
                  .split(",")
                  .map((s) => s.trim())
              : f.value(r),
        },
      ];
    }),
  );
  const search = params.get(searchKey) ?? "";
  const rules = params.getAll(ruleKey).flatMap((encoded) => {
    try {
      const r = JSON.parse(encoded) as Rule;
      return r &&
        allFields.some((f) => f.title === r.field) &&
        operations.includes(r.operation) &&
        typeof r.term === "string"
        ? [r]
        : [];
    } catch {
      return [];
    }
  });
  const [editing, setEditing] = useState(false);
  const [field, setField] = useState(fields[0].title);
  const [operation, setOperation] = useState<Rule["operation"]>("contains");
  const [term, setTerm] = useState("");
  const [ruleIndex, editRule] = useState<number | null>(null);
  const [negated, setNegated] = useState(false);
  const [join, setJoin] = useState<"AND" | "OR">("AND");
  const [end, setEnd] = useState("");
  const source = params.get(manualKey) ?? renderQuery(rules);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const parsed = queryLanguage.parseManualQuery(source, meta);

  function writeRules(next: Rule[]) {
    const p = new URLSearchParams(params);
    p.delete(ruleKey);
    p.delete(manualKey);
    setDraft(null);
    setError("");
    next.forEach((r) => p.append(ruleKey, JSON.stringify(r)));
    setParams(p);
  }
  const visible = fields.filter((f) => !hidden.includes(f.title));
  const columnFilters = fields.flatMap((f) => {
    const term = params.get(scope + "column." + f.title)?.toLowerCase();
    return term ? [{ f, term }] : [];
  });
  const filtered = rows.filter((r) => {
    if (
      !columnFilters.every(({ f, term }) => {
        if (f.title === "Login pages") {
          try {
            return new RegExp(term, "i").test(String(f.value(r)));
          } catch {
            return true;
          }
        }
        return String(f.value(r)).toLowerCase().includes(term);
      })
    )
      return false;
    if (search && !fields.some((f) => String(f.value(r)).toLowerCase().includes(search.toLowerCase())))
      return false;
    return parsed.ok && queryLanguage.evaluateManualAst(r, parsed.ast, meta);
  });
  const columns: TableColumnsType<Row> = visible.map((f) => ({
    title: f.title,
    key: f.title,
    defaultSortOrder: initialSort?.[0] === f.title ? initialSort[1] : undefined,
    width: f.width ?? 160,
    filterIcon: (active) => (
      <SearchOutlined aria-label={"Filter " + f.title} style={{ color: active ? "#2563eb" : undefined }} />
    ),
    filteredValue: params.get(scope + "column." + f.title)
      ? [params.get(scope + "column." + f.title)!]
      : null,
    filterDropdown: ({ selectedKeys, setSelectedKeys, close }) => {
      const apply = (term: string) => {
        const next = new URLSearchParams(params);
        const name = scope + "column." + f.title;
        if (term.trim()) next.set(name, term.trim());
        else next.delete(name);
        setParams(next);
        close();
      };
      return (
        <Space orientation="vertical" style={{ padding: 12 }} onKeyDown={(e) => e.stopPropagation()}>
          <Input
            aria-label={"Search " + f.title}
            value={String(selectedKeys[0] ?? "")}
            onChange={(e) => setSelectedKeys(e.target.value ? [e.target.value] : [])}
            onPressEnter={() => apply(String(selectedKeys[0] ?? ""))}
          />
          <Space>
            <Button size="small" type="primary" onClick={() => apply(String(selectedKeys[0] ?? ""))}>
              Apply
            </Button>
            <Button size="small" onClick={() => apply("")}>
              Reset
            </Button>
          </Space>
        </Space>
      );
    },
    sorter: (a, b) => String(f.value(a)).localeCompare(String(f.value(b)), undefined, { numeric: true }),
    render: (_, r) => (f.render ? f.render(r) : String(f.value(r) ?? "-")),
  }));
  return (
    <Card
      title={title}
      extra={
        <Space wrap>
          {extra}
          <ColumnsButton titles={fields.map((f) => f.title)} hidden={hidden} change={setHidden} />
        </Space>
      }
    >
      <Flex className="grid-filter-bar" align="end" wrap="wrap" gap={12}>
        <label className="grid-filter-field">
          <span className="grid-filter-label">Search</span>
          <Input
            allowClear
            value={search}
            onChange={(e) => {
              const n = new URLSearchParams(params);
              if (e.target.value) n.set(searchKey, e.target.value);
              else n.delete(searchKey);
              n.delete("page");
              setParams(n, { replace: true });
            }}
          />
        </label>
        {filters}
        <Button aria-expanded={editing} onClick={() => setEditing(!editing)}>
          Advanced filters
        </Button>
        <Button
          onClick={() => {
            const next = new URLSearchParams(params);
            if (scope)
              Array.from(next.keys())
                .filter((k) => k.startsWith(scope))
                .forEach((k) => next.delete(k));
            else for (const k of Array.from(next.keys())) if (!k.startsWith("subdomains.")) next.delete(k);
            setParams(next);
            editRule(null);
            setTerm("");
            setDraft(null);
            setError("");
          }}
        >
          Reset filters
        </Button>
      </Flex>
      {editing && (
        <Flex gap={8} wrap="wrap" className="grid-filter-bar" align="center">
          <Select
            aria-label="Rule conjunction"
            value={join}
            options={[{ value: "AND" }, { value: "OR" }]}
            onChange={setJoin}
          />
          <Checkbox checked={negated} onChange={(e) => setNegated(e.target.checked)}>
            NOT
          </Checkbox>
          <Select
            aria-label="Filter column"
            value={field}
            onChange={setField}
            options={allFields.map((f) => ({ value: f.title }))}
          />
          <Select
            aria-label="Comparison"
            value={operation}
            onChange={setOperation}
            options={operations.map((value) => ({ value }))}
          />
          <Input
            aria-label="Filter value"
            placeholder="Value"
            style={{ width: 160 }}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
          {operation === "between" && (
            <Input
              style={{ width: 140 }}
              aria-label="Upper bound"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          )}
          <Button
            disabled={!term.trim()}
            onClick={() => {
              const rule = { field, operation, term, not: negated, join, end };
              writeRules(
                ruleIndex === null ? [...rules, rule] : rules.map((r, i) => (i === ruleIndex ? rule : r)),
              );
              editRule(null);
              setTerm("");
            }}
          >
            {ruleIndex === null ? "Add rule" : "Update rule"}
          </Button>
          <Input.TextArea
            aria-label="Manual query"
            placeholder="Enter a boolean query or add a rule above"
            maxLength={3000}
            value={draft ?? source}
            onChange={(e) => setDraft(e.target.value)}
            autoSize={{ minRows: 2, maxRows: 5 }}
          />
          <Button onClick={() => setDraft(renderQuery(rules))}>Sync from rules</Button>
          <Button
            onClick={() => {
              const text = draft ?? source;
              const result = queryLanguage.parseManualQuery(text, meta);
              if (!result.ok) {
                setError(result.error);
                return;
              }
              setError("");
              const p = new URLSearchParams(params);
              p.set(manualKey, text);
              setParams(p);
            }}
          >
            Apply query
          </Button>
          {error && <span role="alert">{error}</span>}
        </Flex>
      )}
      {!!rules.length && (
        <Space wrap className="grid-filter-bar">
          {rules.map((r, i) => (
            <Tag
              key={i}
              closable
              onClose={(e) => {
                e.preventDefault();
                editRule(null);
                writeRules(rules.filter((_, j) => i !== j));
              }}
            >
              {i > 0 && r.join} {r.not && "NOT"} {r.field} {r.operation} {r.term}{" "}
              {r.operation === "between" && r.end}{" "}
              <Button
                type="link"
                size="small"
                aria-label={"Edit rule " + (i + 1)}
                onClick={() => {
                  setEditing(true);
                  editRule(i);
                  setField(r.field);
                  setOperation(r.operation);
                  setTerm(r.term);
                  setEnd(r.end ?? "");
                  setNegated(!!r.not);
                  setJoin(r.join ?? "AND");
                }}
              >
                Edit
              </Button>
            </Tag>
          ))}
        </Space>
      )}
      <Table<Row>
        rowKey={rowKey}
        size="middle"
        showSorterTooltip={false}
        columns={columns}
        dataSource={filtered}
        rowSelection={selection}
        scroll={{ x: visible.reduce((w, f) => w + (f.width ?? 160), 0) }}
        locale={{ emptyText: <Empty description="No matching rows" /> }}
        pagination={{ defaultPageSize: pageSize, showSizeChanger: true, showTotal: (n) => n + " results" }}
      />
    </Card>
  );
}

function ColumnsButton({
  titles,
  hidden,
  change,
}: {
  titles: string[];
  hidden: string[];
  change: (next: string[]) => void;
}) {
  return (
    <Popover
      trigger="click"
      title="Visible columns"
      content={
        <Flex vertical>
          <Button size="small" onClick={() => change([])}>
            Show all
          </Button>
          {titles.map((title) => (
            <Checkbox
              key={title}
              checked={!hidden.includes(title)}
              disabled={hidden.length === titles.length - 1 && !hidden.includes(title)}
              onChange={(e) =>
                change(e.target.checked ? hidden.filter((h) => h !== title) : [...hidden, title])
              }
            >
              {title}
            </Checkbox>
          ))}
        </Flex>
      }
    >
      <Button>Columns</Button>
    </Popover>
  );
}
export function DetailTable<Row extends object>({ columns = [], ...props }: TableProps<Row>) {
  const [hidden, setHidden] = useState<string[]>([]);
  const names = columns.map((c) => String(c.title));
  return (
    <>
      <Flex justify="end" style={{ marginBottom: 8 }}>
        <ColumnsButton titles={names} hidden={hidden} change={setHidden} />
      </Flex>
      <Table<Row> {...props} columns={columns.filter((c) => !hidden.includes(String(c.title)))} />
    </>
  );
}
