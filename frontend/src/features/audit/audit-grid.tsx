import { columnKey, columnType, operations, readRules, renderQuery, type Rule } from "./server-search";
import {
  App,
  Button,
  Card,
  Checkbox,
  Empty,
  Flex,
  Input,
  Modal,
  Popover,
  Select,
  Space,
  Tag,
  Typography,
} from "antd";
import { queryLanguage } from "./query-language";
import type { TableProps, TableColumnsType } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import type { ReactNode } from "react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { paths } from "@/config/paths";
import { ResponsiveTable } from "@/components/ui/responsive-table";

export function TargetLink({ domain }: { domain: string }) {
  return <Link to={paths.app.targets.path + "/" + encodeURIComponent(domain)}>{domain}</Link>;
}

export function Status({ value, count }: { value: string | null; count?: number }) {
  return (
    <Tag className="audit-status" data-tone={count === 0 ? "neutral" : value?.toLowerCase()}>
      {count === undefined && (value === "running" || value === "queued") && (
        <span className="audit-swatch" aria-hidden="true" />
      )}
      {value || "\u2014"}
      {count !== undefined && ": " + count}
    </Tag>
  );
}

export function Detail({
  label,
  title,
  children,
  buttonClassName,
  footerExtra,
}: {
  label: ReactNode;
  title: string;
  children: ReactNode;
  buttonClassName?: string;
  /** Extra node shown at the left of the modal footer (next to the Close button). */
  footerExtra?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="small" className={buttonClassName} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Modal
        open={open}
        title={title}
        onCancel={() => setOpen(false)}
        footer={
          <Flex justify="space-between" align="center">
            <span>{footerExtra}</span>
            <Button onClick={() => setOpen(false)}>Close</Button>
          </Flex>
        }
        destroyOnHidden
      >
        {children}
      </Modal>
    </>
  );
}

export function FilterSelect({
  label,
  values,
  name,
  formatOption = (value) => value,
}: {
  label: string;
  values: string[];
  name: string;
  formatOption?: (value: string) => string;
}) {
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
        options={[...new Set(values.filter(Boolean))]
          .sort()
          .map((value) => ({ value, label: formatOption(value) }))}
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
  searchable?: boolean;
  value: (r: Row) => string | number;
  render?: (r: Row) => ReactNode;
  width?: number;
  compare?: (a: Row, b: Row) => number;
  match?: (row: Row, term: string) => boolean;
};

const sessionColumns = new Map<string, string[]>();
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
  remote,
  emptyText = "No matching rows",
  searchText,
  searchPlaceholder,
  advanced = true,
  initialRuleField,
}: {
  title: string;
  rows: Row[];
  fields: Field<Row>[];
  rowKey: (r: Row) => string;
  filters?:
    | ReactNode
    | ((draft: {
        value: (key: string) => string;
        edit: (key: string, value: string) => void;
        apply: () => void;
      }) => ReactNode);
  extra?: ReactNode;
  selection?: TableProps<Row>["rowSelection"];
  scope?: string;
  extraFields?: Field<Row>[];
  initialSort?: [string, "ascend" | "descend"];
  pageSize?: number;
  remote?: {
    total: number;
    loading: boolean;
    ordering: Record<string, string>;
    hideColumnFilters?: boolean;
    elapsedMs?: number;
  };
  emptyText?: string;
  searchText?: (r: Row) => string;
  searchPlaceholder?: string;
  advanced?: boolean;
  initialRuleField?: string;
}) {
  const [params, setParams] = useSearchParams();
  const [hidden, setHidden] = useState<string[]>(() => sessionColumns.get(title) ?? []);
  const searchKey = scope + "q";
  const ruleKey = scope + "rule";
  const manualKey = scope + "query";
  const allFields = [...fields, ...extraFields].filter(
    (f) => f.title !== "Password" && f.searchable !== false,
  );
  const meta = Object.fromEntries(
    allFields.map((f) => {
      const type = columnType(columnKey(f.title));
      const isList = type === "list" || type === "multiselect";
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
  const rules = readRules(
    params.getAll(ruleKey),
    allFields.map((f) => f.title),
  );
  const [editing, setEditing] = useState(false);
  const [inlineFilters, setInlineFilters] = useState(false);
  const [filterDrafts, setFilterDrafts] = useState<Record<string, { applied: string; value: string }>>({});
  const [field, setField] = useState(initialRuleField ?? fields[0].title);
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
  const parsedDraft = draft === null ? null : queryLanguage.parseManualQuery(draft, meta);
  const ruleType = meta[columnKey(field)]?.type;
  const applicableOperations = operations.filter((value) => {
    if (["exists", "not_exists"].includes(value)) return true;
    if (["equals", "not_equals"].includes(value)) return true;
    if (ruleType === "number") return [">", ">=", "<", "<=", "between"].includes(value);
    if (["any_of", "none_of"].includes(value)) return ruleType === "list" || ruleType === "multiselect";
    return ![">", ">=", "<", "<=", "between"].includes(value);
  });
  const currentOrder = params.get("ordering");
  const remotePage = Math.max(1, Number(params.get("page")) || 1);
  const remotePageSize = Math.max(1, Number(params.get("page_size")) || pageSize);

  function draftValue(key: string) {
    const applied = params.get(key) ?? "";
    const saved = filterDrafts[key];
    return saved?.applied === applied ? saved.value : applied;
  }
  function editFilter(key: string, value: string) {
    setFilterDrafts((previous) => ({ ...previous, [key]: { applied: params.get(key) ?? "", value } }));
  }
  function applyFilters() {
    const next = new URLSearchParams(params);
    for (const [key, saved] of Object.entries(filterDrafts)) {
      if (saved.applied !== (params.get(key) ?? "")) continue;
      if (saved.value.trim()) next.set(key, saved.value.trim());
      else next.delete(key);
    }
    next.delete("page");
    setFilterDrafts({});
    if (next.toString() !== params.toString()) setParams(next);
  }
  function applyRule() {
    const valueLess = operation === "exists" || operation === "not_exists";
    if (!valueLess && !term.trim()) return;
    const rule = { field, operation, term: valueLess ? "*" : term, not: negated, join, end };
    writeRules(
      ruleIndex === null ? [...rules, rule] : rules.map((r, index) => (index === ruleIndex ? rule : r)),
    );
    editRule(null);
    setTerm("");
  }

  function applyManual() {
    const text = draft ?? source;
    const result = queryLanguage.parseManualQuery(text, meta);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    const next = new URLSearchParams(params);
    next.set(manualKey, text);
    next.delete("page");
    setParams(next);
  }

  function writeRules(next: Rule[]) {
    const p = new URLSearchParams(params);
    p.delete(ruleKey);
    p.delete("page");
    if (!p.has(manualKey)) setDraft(null);
    setError("");
    next.forEach((r) => p.append(ruleKey, JSON.stringify(r)));
    setParams(p);
  }
  const visible = fields.filter((f) => !hidden.includes(f.title));
  const ignoredChipKeys = ["page", "page_size", "ordering", "rule", "query", "dateField", "atStage"];
  const chips = [...params].flatMap(([key, value]) => {
    if (!value || !key.startsWith(scope)) return [];
    const name = key.slice(scope.length);
    if (ignoredChipKeys.includes(name) || name.startsWith("subdomains.")) return [];
    const label =
      {
        q: "Search",
        loginRegex: "Login URL pattern",
        loginPages: "Login pages",
        domainContains: "Domain",
        from: "From",
        until: "Until",
      }[name] ?? name.replace(/^column\./, "");
    return [{ key, value, label }];
  });
  function updateColumn(title: string, term: string) {
    const next = new URLSearchParams(params);
    const name = scope + "column." + title;
    if (term.trim()) next.set(name, term);
    else next.delete(name);
    next.delete("page");
    setParams(next, { replace: true });
  }
  const columnFilters = fields.flatMap((f) => {
    const term = params.get(scope + "column." + f.title)?.toLowerCase();
    return term ? [{ f, term }] : [];
  });
  const filtered = remote
    ? rows
    : rows.filter((r) => {
        if (
          !columnFilters.every(({ f, term }) => {
            if (f.match) return f.match(r, term);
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
        if (
          search &&
          !(searchText
            ? searchText(r).toLowerCase().includes(search.toLowerCase())
            : fields.some((f) => String(f.value(r)).toLowerCase().includes(search.toLowerCase())))
        )
          return false;
        return parsed.ok && queryLanguage.evaluateManualAst(r, parsed.ast, meta);
      });
  const columns: TableColumnsType<Row> = visible.map((f) => ({
    title:
      inlineFilters && f.title !== "Password" ? (
        <Flex vertical gap={4}>
          <span>{f.title}</span>
          <Input
            size="small"
            value={draftValue(scope + "column." + f.title)}
            aria-label={"Filter " + f.title}
            allowClear
            placeholder={
              { "Record Count": ">=2 or 1-3", Sensitivity: "high, med>=1", "Login pages": "^https://" }[
                f.title
              ] ?? "Contains"
            }
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
            onPressEnter={applyFilters}
            onChange={(event) => editFilter(scope + "column." + f.title, event.target.value)}
          />
        </Flex>
      ) : (
        f.title
      ),
    key: f.title,
    ...(remote
      ? {
          sortOrder:
            currentOrder && currentOrder.replace(/^-/, "") === remote.ordering[f.title]
              ? currentOrder.startsWith("-")
                ? "descend"
                : "ascend"
              : !currentOrder && initialSort?.[0] === f.title
                ? initialSort[1]
                : null,
        }
      : { defaultSortOrder: initialSort?.[0] === f.title ? initialSort[1] : undefined }),
    width: f.width ?? 160,
    filterIcon:
      remote?.hideColumnFilters || inlineFilters || f.title === "Password" || f.searchable === false
        ? undefined
        : (active) => (
            <SearchOutlined
              aria-label={"Filter " + f.title}
              style={{ color: active ? "#2563eb" : undefined }}
            />
          ),
    filteredValue: params.get(scope + "column." + f.title)
      ? [params.get(scope + "column." + f.title)!]
      : null,
    filterDropdown:
      remote?.hideColumnFilters || inlineFilters || f.title === "Password" || f.searchable === false
        ? undefined
        : ({ selectedKeys, setSelectedKeys, close }) => {
            const apply = (term: string) => {
              updateColumn(f.title, term.trim());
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
    sorter: remote
      ? Boolean(remote.ordering[f.title])
      : (f.compare ??
        ((a, b) => String(f.value(a)).localeCompare(String(f.value(b)), undefined, { numeric: true }))),
    render: (_, r) => (f.render ? f.render(r) : String(f.value(r) ?? "-")),
  }));
  return (
    <Card
      title={title}
      extra={
        <Space wrap>
          {extra}
          <ColumnsButton
            titles={fields.map((f) => f.title)}
            hidden={hidden}
            change={(columns) => {
              sessionColumns.set(title, columns);
              setHidden(columns);
            }}
          />
        </Space>
      }
    >
      <Flex className="grid-filter-bar" align="end" wrap="wrap" gap={12}>
        <label className="grid-filter-field">
          <span className="grid-filter-label">Search</span>
          <Input
            aria-label="Search"
            allowClear
            placeholder={searchPlaceholder}
            value={draftValue(searchKey)}
            onChange={(event) => editFilter(searchKey, event.target.value)}
            onPressEnter={applyFilters}
          />
        </label>
        {typeof filters === "function"
          ? filters({ value: draftValue, edit: editFilter, apply: applyFilters })
          : filters}
        <Button type="primary" onClick={applyFilters}>
          Apply filters
        </Button>
        {!remote?.hideColumnFilters && (
          <Button aria-pressed={inlineFilters} onClick={() => setInlineFilters(!inlineFilters)}>
            Column Filters
          </Button>
        )}
        {advanced && (
          <Button aria-expanded={editing} onClick={() => setEditing(!editing)}>
            Advanced Search
          </Button>
        )}
        <Button
          onClick={() => {
            const next = new URLSearchParams(params);
            if (scope)
              Array.from(next.keys())
                .filter((k) => k.startsWith(scope))
                .forEach((k) => next.delete(k));
            else for (const k of Array.from(next.keys())) if (!k.startsWith("subdomains.")) next.delete(k);
            setParams(next);
            setFilterDrafts({});
            editRule(null);
            setField(initialRuleField ?? fields[0].title);
            setOperation("contains");
            setNegated(false);
            setJoin("AND");
            setTerm("");
            setDraft(null);
            setError("");
          }}
        >
          Reset filters
        </Button>
      </Flex>
      {chips.length > 0 && (
        <Space wrap className="grid-filter-bar" aria-label="Active filters">
          {chips.map(({ key, label, value }, index) => (
            <Tag
              key={key + value + index}
              closable
              onClose={() => {
                const next = new URLSearchParams(params);
                const values = next.getAll(key).filter((item) => item !== value);
                next.delete(key);
                values.forEach((item) => next.append(key, item));
                next.delete("page");
                if (key === "snapshot") next.delete("atStage");
                setParams(next);
              }}
            >
              {label}: {value}
            </Tag>
          ))}
        </Space>
      )}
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
            onChange={(value) => {
              setField(value);
              setOperation(meta[columnKey(value)]?.type === "number" ? "equals" : "contains");
            }}
            options={allFields.map((f) => ({ value: f.title }))}
          />
          <Select
            aria-label="Comparison"
            value={operation}
            onChange={setOperation}
            options={applicableOperations.map((value) => ({ value }))}
          />
          <Input
            aria-label="Filter value"
            placeholder="Value"
            style={{ width: 160 }}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            onPressEnter={applyRule}
          />
          {operation === "between" && (
            <Input
              style={{ width: 140 }}
              aria-label="Upper bound"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              onPressEnter={applyRule}
            />
          )}
          <Button
            disabled={operation !== "exists" && operation !== "not_exists" && !term.trim()}
            onClick={applyRule}
          >
            {ruleIndex === null ? "Add rule" : "Update rule"}
          </Button>
          <Input.TextArea
            aria-label="Manual query"
            placeholder="Enter a boolean query or add a rule above"
            maxLength={3000}
            value={draft ?? source}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                applyManual();
              }
            }}
            autoSize={{ minRows: 2, maxRows: 5 }}
          />
          <Button onClick={() => setDraft(renderQuery(rules))}>Sync from rules</Button>
          <Button onClick={applyManual}>Apply query</Button>
          <Typography.Text type="secondary">Searchable fields {Object.keys(meta).join(", ")}</Typography.Text>
          {parsedDraft && <span role="status">{parsedDraft.ok ? "Valid syntax" : parsedDraft.error}</span>}
          {error && <span role="alert">{error}</span>}
        </Flex>
      )}
      {params.has(manualKey) && (
        <Space wrap className="grid-filter-bar">
          <Tag
            closable
            onClose={(event) => {
              event.preventDefault();
              const next = new URLSearchParams(params);
              next.delete(manualKey);
              next.delete("page");
              setDraft(null);
              setError("");
              setParams(next);
            }}
          >
            Query: {params.get(manualKey)}
          </Tag>
        </Space>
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
      {remote && !remote.loading && (
        <Flex wrap="wrap" justify="space-between" className="grid-filter-bar">
          <span>
            {remote.total
              ? "Showing " +
                ((remotePage - 1) * remotePageSize + 1) +
                "\u2013" +
                Math.min(remote.total, remotePage * remotePageSize) +
                " of " +
                remote.total +
                " records"
              : "0 records"}
          </span>
          {remote.elapsedMs !== undefined && <span>Server-side &middot; {remote.elapsedMs}ms</span>}
        </Flex>
      )}
      <ResponsiveTable<Row>
        rowKey={rowKey}
        size="middle"
        showSorterTooltip={false}
        columns={columns}
        dataSource={remote ? rows : filtered}
        loading={remote?.loading}
        rowSelection={selection}
        scroll={{ x: visible.reduce((w, f) => w + (f.width ?? 160), 0) }}
        locale={{ emptyText: <Empty description={emptyText} /> }}
        onChange={
          remote
            ? (pager, _, sorter, action) => {
                const next = new URLSearchParams(params);
                if (action.action === "paginate") {
                  next.set(
                    "page",
                    String(
                      pager.pageSize !== Number(params.get("page_size") || pageSize)
                        ? 1
                        : (pager.current ?? 1),
                    ),
                  );
                  next.set("page_size", String(pager.pageSize ?? pageSize));
                }
                if (action.action === "sort" && !Array.isArray(sorter)) {
                  next.delete("page");
                  const order = remote.ordering[String(sorter.columnKey)];
                  if (order && sorter.order)
                    next.set("ordering", (sorter.order === "descend" ? "-" : "") + order);
                  else next.delete("ordering");
                }
                setParams(next);
              }
            : undefined
        }
        pagination={{
          defaultPageSize: pageSize,
          ...(remote
            ? {
                total: remote.total,
                current: remotePage,
                pageSize: remotePageSize,
              }
            : {}),
          pageSizeOptions: [10, 20, 50, 100, 200],
          showSizeChanger: true,
          showTotal: remote
            ? undefined
            : (n, [start, end]) =>
                n ? "Showing " + start + "\u2013" + end + " of " + n + " records" : "0 records",
        }}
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
  const { message } = App.useApp();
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
              onChange={(e) => {
                if (!e.target.checked && hidden.length === titles.length - 1) {
                  message.warning("At least one column must remain visible.");
                  return;
                }
                change(e.target.checked ? hidden.filter((h) => h !== title) : [...hidden, title]);
              }}
            >
              {title}
            </Checkbox>
          ))}
        </Flex>
      }
    >
      <Button>
        Columns ({titles.length - hidden.length}/{titles.length})
      </Button>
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
      <ResponsiveTable<Row> {...props} columns={columns.filter((c) => !hidden.includes(String(c.title)))} />
    </>
  );
}
