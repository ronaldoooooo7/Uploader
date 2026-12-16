import { ExportOutlined } from "@ant-design/icons";
import { DetailTable } from "./audit-grid";
import {
  Segmented,
  Alert,
  Button,
  Checkbox,
  Collapse,
  Card,
  Flex,
  Input,
  Popover,
  Progress,
  Row,
  Col,
  Space,
  Statistic,
  Table,
  Tabs,
  Tag,
  Typography,
} from "antd";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { paths } from "@/config/paths";
import { describeError } from "@/lib/api-error";
import { formatCount } from "@/utils/format";
import { AuditGrid, Detail, FilterSelect, Status, TargetLink } from "./audit-grid";
import { ResponsiveTable } from "@/components/ui/responsive-table";
import {
  auditTimestamp,
  countryLabel,
  href,
  matchCount,
  type AuditJob,
  type Target,
  type Job,
  type CredentialRecord,
} from "./inventory";

import { Comments, CopyValues, ProfileEditor, QueueDialog, SubdomainEditor } from "./audit-dialogs";
import { useAuditConsole } from "./use-audit-console";
import {
  useAuditJobDetail,
  useAuditJobs,
  useAuditPage,
  useAuditRecords,
  useAuditTarget,
} from "./api/get-console";
import { CopyValue } from "./copy-value";
function recordLink(target: string, status = "", url = "") {
  return href(paths.app.records.path, { target, status, url });
}
const levels = ["High", "Medium", "Low", "Not detected"];
const unique = (a: string[]) => [...new Set(a)];
const sensitivityCounts = (target: Target) =>
  levels.map(
    (level) =>
      target.subdomains.filter((sub) => sub.loginPage && (sub.sensitivity || "Not detected") === level)
        .length,
  );
const sensitivityScore = (target: Target) =>
  sensitivityCounts(target).reduce((score, count, i) => score + count * [100000, 1000, 10, 1][i], 0);
function matchesSensitivity(target: Target, term: string) {
  const aliases = [
    ["high", "h"],
    ["medium", "med", "m"],
    ["low", "l"],
    ["not detected", "nd", "n/d", "not_detected", "unknown"],
  ];
  const counts = sensitivityCounts(target);
  return term.split(",").every((condition) => {
    const match = /^\s*([a-z_ /]+)(.*)$/i.exec(condition.trim());
    if (!match) return false;
    const index = aliases.findIndex((names) => names.includes(match[1].trim()));
    return index >= 0 && (match[2] ? matchCount(counts[index], match[2]) : counts[index] > 0);
  });
}
const date = auditTimestamp;
function Nationality({ value }: { value: string | null }) {
  if (!value) return <span>&mdash;</span>;
  const label = countryLabel(value);
  const flag =
    label === value
      ? ""
      : String.fromCodePoint(
          ...[...value.trim().toUpperCase()].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65),
        );
  return (
    <span title={label}>
      {flag && <span aria-hidden="true">{flag} </span>}
      <Typography.Text code>{value}</Typography.Text>
    </span>
  );
}
const stageOrder: Record<string, number> = { running: 0, queued: 1, done: 2 };
function auditDate(value: string | null) {
  if (!value) return "\u2014";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return <time dateTime={value}>{value}</time>;
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) return "\u2014";
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    <time dateTime={value} title={timestamp.toLocaleString()}>
      {timestamp.getFullYear()}-{pad(timestamp.getMonth() + 1)}-{pad(timestamp.getDate())}{" "}
      {pad(timestamp.getHours())}:{pad(timestamp.getMinutes())}
    </time>
  );
}
function Values({ values, title }: { values: string[]; title: string }) {
  const [search, setSearch] = useState("");
  return values.length ? (
    <Detail label={<CellPreview values={values} />} title={title} buttonClassName="audit-preview-button">
      <Input.Search
        aria-label={"Search " + title}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <ul>
        {values
          .filter((v) => v.toLowerCase().includes(search.toLowerCase()))
          .map((v) => (
            <li key={v}>
              <Typography.Text copyable>{v}</Typography.Text>
            </li>
          ))}
      </ul>
      <CopyValues values={values} />
    </Detail>
  ) : (
    <span>&mdash;</span>
  );
}
function CellPreview({ values }: { values: string[] }) {
  const preview = values.slice(0, 2).join(", ");
  const clipped = values.length > 2 || preview.length > 26;
  return (
    <span className="audit-cell-preview" title={values.join(", ")}>
      <span className="audit-cell-preview-text">
        {preview}
        {values.length > 2 && " \u2026"}
      </span>
      {clipped && <Tag>{values.length}</Tag>}
    </span>
  );
}
/** Login URLs belong to subdomains, so the viewer groups them instead of listing bare URLs. */
export function LoginPages({ target }: { target: Target }) {
  const [search, setSearch] = useState("");
  const pages = target.subdomains
    .filter((sub) => Boolean(sub.loginPage))
    .map((sub) => ({ subdomain: sub.subdomain, url: sub.loginPage! }));
  if (!pages.length) return <span>&mdash;</span>;
  const visible = pages.filter((page) =>
    [page.subdomain, page.url].join(" ").toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <Detail
      buttonClassName="audit-preview-button"
      label={<CellPreview values={pages.map((page) => page.url)} />}
      title={"Login pages / " + target.domain}
    >
      <Input.Search
        aria-label="Search subdomains or login URLs"
        placeholder="Search subdomains or login URLs"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {visible.length ? (
        <Flex vertical gap={8}>
          {visible.map((page) => (
            <Flex vertical gap={2} key={page.subdomain + page.url}>
              <Typography.Text strong>{page.subdomain}</Typography.Text>
              <Typography.Text copyable>{page.url}</Typography.Text>
            </Flex>
          ))}
        </Flex>
      ) : (
        <Typography.Text type="secondary">
          {pages.length
            ? 'No login pages match "' + search + '".'
            : "No login pages recorded for this target."}
        </Typography.Text>
      )}
      <CopyValues values={pages.map((page) => page.url)} />
    </Detail>
  );
}
export function TargetList() {
  const [params, setParams] = useSearchParams();
  const scoped = params.get("loginPages") !== "all";
  const page = useAuditPage<Target>("targets", params, true, 20);
  const targets = page.data?.results ?? [];
  const recordCount = (target: Target) => target.recordCount ?? 0;
  const [selected, setSelected] = useState<Target[]>([]);
  return (
    <>
      {page.isError && (
        <Alert
          type="error"
          title={describeError(page.error)}
          action={<Button onClick={() => void page.refetch()}>Retry</Button>}
        />
      )}
      <AuditGrid<Target>
        title="Target inventory"
        initialRuleField="Business"
        searchPlaceholder="Search target / domain name&hellip;"
        emptyText="No targets match your search"
        initialSort={["Target (domain)", "ascend"]}
        extraFields={[
          {
            title: "Technology categories",
            value: (t) => unique(t.technologies.map((v) => v.category)).join(", "),
          },
        ]}
        rows={targets}
        remote={{
          total: page.data?.count ?? 0,
          elapsedMs: page.data?.elapsedMs,
          loading: page.isFetching,
          ordering: {
            "Target (domain)": "domain",
            "Record Count": "record_count",
            Suffix: "suffix",
            Business: "business",
            Nationality: "nationality",
            Language: "language",
            Subdomains: "first_subdomain",
            "Login pages": "first_login_page",
            Technologies: "technologies__0__name",
          },
        }}
        rowKey={(t) => t.domain}
        selection={{
          selectedRowKeys: selected.map((target) => target.domain),
          preserveSelectedRowKeys: true,
          onChange: (_, rows) => setSelected(rows),
        }}
        extra={
          <Space wrap>
            <QueueDialog targets={selected} label={"Send to Audit Queue (" + selected.length + ")"} />
          </Space>
        }
        filters={
          <>
            {selected.length > 0 && (
              <Space wrap>
                <span>
                  {selected.length} {selected.length === 1 ? "target" : "targets"} selected for audit
                </span>
                <Button onClick={() => setSelected([])}>Clear selection</Button>
                <QueueDialog targets={selected} label="Queue Selected for Audit" />
              </Space>
            )}
            <FilterSelect label="Business" name="business" values={targets.map((t) => t.business ?? "")} />
            {params.get("target") && <Tag>{params.get("target")}</Tag>}
            <Checkbox
              checked={scoped}
              onChange={(e) =>
                setParams((p) => {
                  p.set("loginPages", e.target.checked ? "present" : "all");
                  p.delete("page");
                  return p;
                })
              }
            >
              Has login page <Tag>{page.data?.count ?? 0}</Tag>
            </Checkbox>
            <Checkbox
              checked={params.get("enrichStatus") !== "all"}
              onChange={(e) =>
                setParams((p) => {
                  if (e.target.checked) p.delete("enrichStatus");
                  else p.set("enrichStatus", "all");
                  p.delete("page");
                  return p;
                })
              }
            >
              Enriched data <Tag>{page.data?.count ?? 0}</Tag>
            </Checkbox>
            <CategoryFilter targets={targets} />
            <FilterSelect
              label="Technology"
              name="technology"
              values={targets.flatMap((t) => t.technologies.map((v) => v.name))}
            />
          </>
        }
        fields={[
          {
            title: "Target (domain)",
            value: (t) => t.domain,
            render: (t) => <TargetLink domain={t.domain} />,
            width: 210,
          },
          {
            title: "Record Count",
            searchable: false,
            value: recordCount,
            match: (t, term) => matchCount(recordCount(t), term),
            render: (t) => (
              <Link to={recordLink(t.domain)}>
                {t.recordCount == null ? "View records" : formatCount(recordCount(t)) + " records"} &rarr;
              </Link>
            ),
            width: 140,
          },
          {
            title: "Sensitivity",
            searchable: false,
            value: (t) => unique(t.subdomains.map((s) => s.sensitivity || "Not detected")).join(", "),
            match: matchesSensitivity,
            compare: (a, b) => sensitivityScore(a) - sensitivityScore(b),
            render: () => "\u2014",
          },
          { title: "Business", value: (t) => t.business ?? "", render: (t) => t.business || "\u2014" },
          {
            title: "Subdomains",
            value: (t) => t.subdomains.map((s) => s.subdomain).join(", "),
            render: (t) => <Values values={t.subdomains.map((s) => s.subdomain)} title="Subdomains" />,
          },
          {
            title: "Login pages",
            value: (t) => t.loginPages.filter(Boolean).join(", "),
            render: (t) => <LoginPages target={t} />,
          },
          {
            title: "Technologies",
            value: (t) => t.technologies.map((x) => x.name).join(", "),
            render: (t) => (t.technologies.length ? <TechGroups target={t} preview /> : "\u2014"),
          },
          {
            title: "Nationality",
            value: (t) => t.nationality ?? "",
            render: (t) => <Nationality value={t.nationality} />,
          },
          { title: "Language", value: (t) => t.language ?? "", render: (t) => t.language || "\u2014" },
          {
            title: "Suffix",
            searchable: false,
            value: (t) => t.suffix,
            render: (t) => (t.suffix ? <Tag>{t.suffix}</Tag> : "\u2014"),
          },
        ]}
      />
    </>
  );
}
export function CredentialPassword({
  record,
  label = "Password",
}: {
  record: CredentialRecord;
  label?: string;
}) {
  if (!record.password) return <span aria-label="Password unavailable">&mdash;</span>;
  return <CopyValue label={label} value={record.password} />;
}

export function RecordList() {
  const { targets } = useAuditConsole().data;
  const [p, setParams] = useSearchParams();
  const remote = useAuditRecords(p, true);
  return (
    <>
      {remote.isError && (
        <Alert
          type="error"
          title="Could not load credential records"
          action={<Button onClick={() => void remote.refetch()}>Retry</Button>}
        />
      )}
      <AuditGrid<CredentialRecord>
        title="Credential records"
        advanced
        initialRuleField="Username"
        searchPlaceholder="Search target, url, or username&hellip;"
        searchText={(row) => [row.target, row.url, row.username].join(" ")}
        emptyText="No credential records found"
        initialSort={["Target (domain)", "ascend"]}
        remote={{
          total: remote.data?.count ?? 0,
          elapsedMs: remote.data?.elapsedMs,
          loading: remote.isFetching,
          hideColumnFilters: true,
          ordering: {
            "Target (domain)": "target",
            URL: "url",
            Sensitivity: "sensitivity",
            "Audit status": "status",
            Username: "username",
            Password: "password",
            Created: "discoveredAt",
            Modified: "modifiedAt",
            Suffix: "suffix",
            Subdomain: "subdomain",
            Port: "port",
          },
        }}
        pageSize={20}
        extraFields={[]}
        rows={remote.data?.results ?? []}
        rowKey={(r) => r.id}
        filters={() => (
          <>
            <FilterSelect label="Target" name="target" values={targets.map((t) => t.domain)} />
            <FilterSelect
              label="Audit status"
              name="status"
              values={["all", "valid", "invalid", "unchecked"]}
              formatOption={(value) =>
                value === "all" ? "All" : value.charAt(0).toUpperCase() + value.slice(1)
              }
            />
            <FilterSelect label="Sensitivity" name="sensitivity" values={levels} />
            {(["url", "subdomain"] as const)
              .filter((key) => p.has(key))
              .map((key) => (
                <Tag
                  key={key}
                  closable
                  onClose={() =>
                    setParams((previous) => {
                      const next = new URLSearchParams(previous);
                      next.delete(key);
                      next.delete("page");
                      return next;
                    })
                  }
                >
                  {p.get(key)}
                </Tag>
              ))}
            <PeriodTag />
          </>
        )}
        fields={[
          {
            title: "Target (domain)",
            value: (r) => r.target,
            render: (r) => <TargetLink domain={r.target} />,
          },
          { title: "Subdomain", value: (r: CredentialRecord) => r.subdomain ?? "" },
          {
            title: "URL",
            value: (r) => r.url,
            width: 280,
            render: (r) => (
              <span title={r.url} className="audit-truncate">
                {r.url}
              </span>
            ),
          },
          { title: "Username", value: (r) => r.username ?? "", width: 220 },
          {
            title: "Password",
            value: () => "",
            render: (r) => <CredentialPassword key={r.id} record={r} label="Password" />,
            width: 210,
          },
          {
            title: "Sensitivity",
            value: (r) => r.sensitivity ?? "",
            render: (r) => <Status value={r.sensitivity} />,
          },
          { title: "Audit status", value: (r) => r.status ?? "", render: (r) => <Status value={r.status} /> },
          { title: "Suffix", value: (r: CredentialRecord) => r.suffix ?? "" },
          { title: "Port", value: (r: CredentialRecord) => r.port ?? "", width: 90 },
          {
            title: "Created",
            value: (r: CredentialRecord) => r.discoveredAt ?? "",
            width: 180,
            render: (r: CredentialRecord) => auditTimestamp(r.discoveredAt),
          },
          {
            title: "Modified",
            value: (r: CredentialRecord) => r.modifiedAt ?? "",
            width: 180,
            render: (r: CredentialRecord) => auditTimestamp(r.modifiedAt),
          },
        ]}
      />
    </>
  );
}
export function AuditJobLink({ jobId }: { jobId: string }) {
  return (
    <Link to={paths.app.audits.path + "/" + encodeURIComponent(jobId)} title={jobId}>
      <Typography.Text code>{jobId.slice(0, 8)}&hellip;</Typography.Text>
    </Link>
  );
}

function AuditRunsGrid({
  domain,
  jobId,
  externalPage,
}: {
  domain?: string;
  jobId?: string;
  externalPage?: {
    data?: { count: number; results: Job[]; stages?: Record<string, number>; elapsedMs?: number };
    isFetching: boolean;
    isError: boolean;
    refetch: () => unknown;
  };
}) {
  const {
    data: { audits, counts },
    refresh,
  } = useAuditConsole();
  const [updated, setUpdated] = useState(() => new Date());
  useEffect(() => {
    if (domain || jobId) return;
    const id = setInterval(() => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      refresh();
      setUpdated(new Date());
    }, 60000);
    return () => clearInterval(id);
  }, [domain, jobId, refresh]);
  const [p, setParams] = useSearchParams();
  const jobParams = new URLSearchParams(p);
  if (domain) jobParams.set("target", domain);
  const ownedPage = useAuditPage<Job>("jobs", jobParams, !externalPage, domain ? 10 : 20);
  const page = externalPage ?? ownedPage;
  const scoped = Boolean(domain || jobId);
  return (
    <Flex vertical gap={16}>
      {!externalPage && page.isError && (
        <Alert
          type="error"
          title="Could not load audit jobs"
          action={<Button onClick={() => void page.refetch()}>Retry</Button>}
        />
      )}
      {!scoped && (
        <Row gutter={[12, 12]}>
          {[
            ["Queued Login Pages", "queued", "Ordered by queue priority (0-10)"],
            ["Running Login Pages", "running", "Actively validating credentials"],
            ["Completed Login Pages", "done", "100% of records checked"],
            ["Total Login Page Jobs", "all", "Select any counter or thumbnail to inspect"],
          ].map(([label, stage, helper]) => (
            <Col xs={24} sm={12} lg={6} key={stage}>
              <Card size="small">
                <Statistic
                  title={label}
                  value={
                    stage === "all"
                      ? (counts?.jobs ?? audits.length)
                      : counts
                        ? (counts.stages[stage] ?? 0)
                        : audits.filter((job) => job.stage === stage).length
                  }
                  formatter={(value) => formatCount(Number(value ?? 0))}
                />
                <Typography.Text type="secondary">{helper}</Typography.Text>
              </Card>
            </Col>
          ))}
        </Row>
      )}
      <AuditGrid<Job>
        extra={
          !scoped && (
            <Space wrap>
              <Typography.Text type="secondary">
                Auto-refresh: 1 min &middot; Updated {updated.toLocaleTimeString()}
              </Typography.Text>
              <Link to={paths.app.targets.path}>Queue Targets</Link>
            </Space>
          )
        }
        title={
          domain ? "Per-Login-Page Audit Breakdown" : jobId ? "Login-Page Audit Runs" : "Login-page runs"
        }
        pageSize={domain ? 10 : 20}
        initialSort={["Login Page URL", "ascend"]}
        emptyText={scoped ? "No matching login-page audits" : "No audit jobs in this stage"}
        searchPlaceholder={
          domain
            ? "Filter login URL or subdomain\u2026"
            : "Filter by login URL, target, subdomain, or Job ID\u2026"
        }
        searchText={(job) =>
          [
            job.loginPage,
            job.subdomain,
            job.jobId ?? "",
            ...(!domain ? [job.target, job.sensitivity] : []),
          ].join(" ")
        }
        advanced={false}
        rows={page.data?.results ?? []}
        remote={{
          total: page.data?.count ?? 0,
          elapsedMs: page.data?.elapsedMs,
          loading: page.isFetching,
          ordering: {
            "Job ID": "jobId",
            "Login Page URL": "login_page__url",
            Sensitivity: "login_page__sensitivity",
            "Target (Domain)": "login_page__subdomain__target__domain",
            Subdomain: "login_page__subdomain__hostname",
            Priority: "priority",
            "Process Start Date": "started_at",
            "Process End Date": "ended_at",
            "Audit Records": "total",
            Screenshots: "screenshot_count",
          },
        }}
        rowKey={(j) => j.id}
        filters={
          <>
            <Segmented
              className="audit-stages"
              aria-label="Audit stage"
              value={p.get("stage") || "all"}
              options={["all", "queued", "running", "done"].map((value) => ({
                value,
                label:
                  (value === "all" && !scoped ? "All Runs" : value.charAt(0).toUpperCase() + value.slice(1)) +
                  " (" +
                  (page.data?.stages?.[value] ?? 0) +
                  ")",
              }))}
              onChange={(v) =>
                setParams((n) => {
                  if (v === "all") n.delete("stage");
                  else n.set("stage", v);
                  n.delete("page");
                  return n;
                })
              }
            />
            {!jobId && <PeriodTag />}
            {!jobId && p.get("snapshot") && (
              <Tag>
                {p.get("atStage")} at {date(p.get("snapshot"))}
              </Tag>
            )}
          </>
        }
        fields={[
          {
            title: "Login Page URL",
            value: (j) => j.loginPage,
            width: 280,
            compare: (a, b) =>
              stageOrder[a.stage] - stageOrder[b.stage] ||
              b.priority - a.priority ||
              a.loginPage.localeCompare(b.loginPage),
            render: (job) => (
              <Flex vertical gap={4}>
                <Typography.Text ellipsis={{ tooltip: job.loginPage }}>{job.loginPage}</Typography.Text>
                <span>
                  <Status value={job.stage} />
                </span>
                <div title={"Checked " + (job.checked ?? 0) + "/" + (job.total ?? 0)}>
                  <Progress
                    size="small"
                    percent={(100 * (job.checked ?? 0)) / (job.total || 1)}
                    strokeColor="#be123c"
                    success={{ percent: (100 * (job.valid ?? 0)) / (job.total || 1), strokeColor: "#047857" }}
                    showInfo={false}
                  />
                </div>
              </Flex>
            ),
          },
          ...(!jobId
            ? [
                {
                  title: "Job ID",
                  value: (j: Job) => j.jobId ?? "",
                  width: 155,
                  render: (j: Job) => (j.jobId ? <AuditJobLink jobId={j.jobId} /> : <span>&mdash;</span>),
                },
              ]
            : []),
          {
            title: "Sensitivity",
            value: (j) => j.sensitivity,
            render: (j) => <Status value={j.sensitivity} />,
          },
          ...(!domain
            ? [
                {
                  title: "Target (Domain)",
                  value: (j: Job) => j.target,
                  render: (j: Job) => <TargetLink domain={j.target} />,
                },
              ]
            : []),
          { title: "Subdomain", value: (j) => j.subdomain, width: 200 },
          {
            title: "Priority",
            value: (j) => j.priority,
            width: 95,
            render: (j) => (
              <Tag
                color={j.priority >= 8 ? "red" : j.priority >= 5 ? "gold" : undefined}
                title="Priority 0&ndash;10. Higher runs earlier."
              >
                P{j.priority}
              </Tag>
            ),
          },
          {
            title: "Statuses",
            value: (j) => (j.selectedStatuses ?? []).join(", "),
            render: (j) =>
              j.selectedStatuses?.length ? (
                <Flex gap={4} wrap="wrap">
                  {j.selectedStatuses.map((s) => (
                    <Tag key={s}>{s}</Tag>
                  ))}
                </Flex>
              ) : (
                <span>&mdash;</span>
              ),
          },
          {
            title: "Process Start Date",
            value: (j) => j.startedAt ?? "",
            render: (j) => auditDate(j.startedAt),
          },
          { title: "Process End Date", value: (j) => j.endedAt ?? "", render: (j) => auditDate(j.endedAt) },
          {
            title: "Audit records",
            value: (j) => j.total ?? 0,
            compare: (a, b) => (a.total ?? 0) - (b.total ?? 0) || (a.valid ?? 0) - (b.valid ?? 0),
            width: 260,
            render: (j) => <AuditBuckets job={j} />,
          },
          {
            title: "Screenshots",
            value: (j) => j.screenshots.length,
            render: (j) => <Screenshots job={j} />,
          },
        ]}
      />
    </Flex>
  );
}

function AuditJobsTable() {
  const [p, setParams] = useSearchParams();
  const page = useAuditJobs(p, true, 20);
  const stages = page.data?.stages;
  return (
    <Flex vertical gap={16}>
      {page.isError && (
        <Alert
          type="error"
          title="Could not load audit jobs"
          action={<Button onClick={() => void page.refetch()}>Retry</Button>}
        />
      )}
      <Row gutter={[12, 12]}>
        {[
          ["Queued Jobs", "queued", "Submissions waiting to start"],
          ["Running Jobs", "running", "Active audit submissions"],
          ["Completed Jobs", "done", "All subdomains finished"],
          ["Total Jobs", "all", "Select any Job ID to inspect details"],
        ].map(([label, stage, helper]) => (
          <Col xs={24} sm={12} lg={6} key={stage}>
            <Card size="small">
              <Statistic
                title={label}
                value={stages?.[stage] ?? 0}
                formatter={(value) => formatCount(Number(value ?? 0))}
              />
              <Typography.Text type="secondary">{helper}</Typography.Text>
            </Card>
          </Col>
        ))}
      </Row>
      <AuditGrid<AuditJob>
        extra={<Link to={paths.app.targets.path}>Queue Targets</Link>}
        title="Audit jobs (by Job ID)"
        pageSize={20}
        initialSort={["Created", "descend"]}
        emptyText="No audit jobs match your filters"
        searchPlaceholder="Search by Job ID or target domain\u2026"
        searchText={(j) => [j.jobId, ...j.domains].join(" ")}
        advanced={false}
        rows={page.data?.results ?? []}
        rowKey={(j) => j.jobId}
        remote={{
          total: page.data?.count ?? 0,
          elapsedMs: page.data?.elapsedMs,
          loading: page.isFetching,
          hideColumnFilters: true,
          ordering: {
            "Job ID": "jobId",
            Targets: "domainCount",
            Subdomains: "subdomainCount",
            Priority: "priority",
            Progress: "totalCount",
            Created: "createdAt",
            "Start Date": "startedAt",
            "End Date": "endedAt",
          },
        }}
        filters={
          <Segmented
            className="audit-stages"
            aria-label="Job status"
            value={p.get("stage") || "all"}
            options={["all", "queued", "running", "done"].map((value) => ({
              value,
              label:
                (value === "all" ? "All Jobs" : value.charAt(0).toUpperCase() + value.slice(1)) +
                " (" +
                (stages?.[value] ?? 0) +
                ")",
            }))}
            onChange={(v) =>
              setParams((n) => {
                if (v === "all") n.delete("stage");
                else n.set("stage", v);
                n.delete("page");
                return n;
              })
            }
          />
        }
        fields={[
          {
            title: "Job ID",
            value: (j) => j.jobId,
            width: 220,
            render: (j) => (
              <Flex vertical gap={4}>
                <AuditJobLink jobId={j.jobId} />
                <span>
                  <Status value={j.status} />
                </span>
              </Flex>
            ),
          },
          {
            title: "Targets",
            value: (j) => j.domainCount,
            width: 240,
            render: (j) =>
              j.domains.length ? (
                <Flex wrap="wrap" gap={4} align="center">
                  {j.domains.slice(0, 3).map((d) => (
                    <TargetLink key={d} domain={d} />
                  ))}
                  {j.domains.length > 3 && <Tag>+{j.domains.length - 3}</Tag>}
                </Flex>
              ) : (
                <span>{formatCount(j.domainCount)} targets</span>
              ),
          },
          {
            title: "Subdomains",
            value: (j) => j.subdomainCount,
            width: 110,
            render: (j) => formatCount(j.subdomainCount),
          },
          {
            title: "Priority",
            value: (j) => j.priority,
            width: 95,
            render: (j) => (
              <Tag color={j.priority >= 8 ? "red" : j.priority >= 5 ? "gold" : undefined}>P{j.priority}</Tag>
            ),
          },
          {
            title: "Progress",
            value: (j) => j.totalCount,
            width: 220,
            render: (j) => (
              <Flex vertical gap={4}>
                <span>
                  {formatCount(j.processedCount)} / {formatCount(j.totalCount)} ({formatCount(j.validCount)}{" "}
                  valid)
                </span>
                <Progress
                  size="small"
                  percent={(100 * j.processedCount) / (j.totalCount || 1)}
                  strokeColor="#be123c"
                  success={{ percent: (100 * j.validCount) / (j.totalCount || 1), strokeColor: "#047857" }}
                  showInfo={false}
                />
              </Flex>
            ),
          },
          {
            title: "Created",
            value: (j) => j.createdAt ?? "",
            render: (j) => auditDate(j.createdAt),
          },
          {
            title: "Start Date",
            value: (j) => j.startedAt ?? "",
            render: (j) => auditDate(j.startedAt),
          },
          {
            title: "End Date",
            value: (j) => j.endedAt ?? "",
            render: (j) => auditDate(j.endedAt),
          },
          {
            title: "Details",
            value: (j) => j.jobId,
            render: (j) => (
              <Link to={paths.app.audits.path + "/" + encodeURIComponent(j.jobId)}>View details &rarr;</Link>
            ),
          },
        ]}
      />
    </Flex>
  );
}

export function JobList({ domain }: { domain?: string }) {
  const [p, setParams] = useSearchParams();
  if (domain) return <AuditRunsGrid domain={domain} />;
  const view = p.get("view") === "runs" || p.has("snapshot") || p.has("target") ? "runs" : "jobs";
  return (
    <Tabs
      activeKey={view}
      onChange={(nextKey) =>
        setParams((prev) => {
          const next = new URLSearchParams(prev);
          if (nextKey === "runs") next.set("view", "runs");
          else next.delete("view");
          for (const key of ["page", "ordering", "q", "search", "stage", "snapshot", "atStage"]) {
            next.delete(key);
          }
          return next;
        })
      }
      items={[
        { key: "jobs", label: "Audit Jobs (Job ID)", children: <AuditJobsTable /> },
        { key: "runs", label: "Login-Page Runs", children: <AuditRunsGrid /> },
      ]}
    />
  );
}

export function AuditJobDetail({ jobId }: { jobId: string }) {
  const [p] = useSearchParams();
  const query = useAuditJobDetail(jobId, p, true, 20);
  if (query.isPending) return <Typography.Text>Loading audit job details&hellip;</Typography.Text>;
  if (query.isError && "status" in query.error && query.error.status === 404) {
    return (
      <Card title="Audit Job Not Found">
        <Typography.Paragraph>No audit job found for &quot;{jobId}&quot;.</Typography.Paragraph>
        <Link to={paths.app.audits.path}>Return to Audit Monitor</Link>
      </Card>
    );
  }
  if (query.isError || !query.data?.job) {
    return (
      <Alert
        type="error"
        title="Could not load audit job details"
        action={<Button onClick={() => void query.refetch()}>Retry</Button>}
      />
    );
  }
  const job = query.data.job;
  const stageCounts = job.stageCounts ?? {};
  return (
    <Flex vertical gap={16}>
      <Card>
        <Flex vertical gap={12}>
          <Flex justify="space-between" align="center" wrap="wrap" gap={12}>
            <Flex align="center" gap={8} wrap="wrap">
              <Typography.Text strong>Job ID:</Typography.Text>
              <CopyValue value={job.jobId} label="Job ID" />
              <Status value={job.status} />
              <Tag color={job.priority >= 8 ? "red" : job.priority >= 5 ? "gold" : undefined}>
                P{job.priority}
              </Tag>
            </Flex>
            <Link to={paths.app.audits.path}>Back to Audit Monitor</Link>
          </Flex>
          <div>
            <Typography.Text type="secondary">
              Overall Progress: {formatCount(job.processedCount)} / {formatCount(job.totalCount)} credentials
              checked ({formatCount(job.validCount)} valid)
            </Typography.Text>
            <Progress
              percent={Math.round((100 * job.processedCount) / (job.totalCount || 1))}
              strokeColor="#be123c"
              success={{
                percent: Math.round((100 * job.validCount) / (job.totalCount || 1)),
                strokeColor: "#047857",
              }}
            />
          </div>
          <Row gutter={[12, 12]}>
            {[
              ["Total Credentials", formatCount(job.totalCount)],
              ["Processed", formatCount(job.processedCount)],
              ["Valid", formatCount(job.validCount)],
              ["Targets", formatCount(job.domainCount)],
              ["Subdomains", formatCount(job.subdomainCount)],
              ["Created", auditDate(job.createdAt)],
              ["Started", auditDate(job.startedAt)],
              ["Ended", auditDate(job.endedAt)],
            ].map(([label, val]) => (
              <Col xs={12} sm={8} md={6} lg={3} key={String(label)}>
                <Card size="small">
                  <Typography.Text type="secondary" style={{ display: "block", fontSize: 12 }}>
                    {label}
                  </Typography.Text>
                  <Typography.Text strong>{val}</Typography.Text>
                </Card>
              </Col>
            ))}
          </Row>
          <Flex gap={8} wrap="wrap" align="center">
            <Typography.Text type="secondary">Subdomain stages:</Typography.Text>
            <Tag>Queued: {stageCounts.queued ?? 0}</Tag>
            <Tag color="blue">Running: {stageCounts.running ?? 0}</Tag>
            <Tag color="green">Done: {stageCounts.done ?? 0}</Tag>
            {job.domains.length > 0 && (
              <>
                <Typography.Text type="secondary" style={{ marginInlineStart: 8 }}>
                  Targets:
                </Typography.Text>
                {job.domains.map((d) => (
                  <Tag key={d}>
                    <TargetLink domain={d} />
                  </Tag>
                ))}
              </>
            )}
          </Flex>
        </Flex>
      </Card>
      <AuditRunsGrid jobId={jobId} externalPage={query} />
    </Flex>
  );
}
function AuditBuckets({ job, countOnly = false }: { job: Job; countOnly?: boolean }) {
  const counts = [
    { status: "all", label: "Total", title: "All Records", count: job.total },
    { status: "checked", label: "Checked", title: "Checked Records (Valid + Invalid)", count: job.checked },
    { status: "unchecked", label: "Unchecked", title: "Unchecked Records (Untried)", count: job.unchecked },
    { status: "valid", label: "Valid", title: "Valid Records", count: job.valid },
    { status: "invalid", label: "Invalid", title: "Invalid Records", count: job.invalid },
  ];
  return (
    <Flex wrap="wrap" gap={6}>
      {(countOnly ? counts.slice(0, 1) : counts).map(({ status, label, title, count }) => (
        <Detail
          key={status}
          label={countOnly ? (count ?? 0) : (count ?? 0) + " " + label}
          title={job.subdomain + " \u2014 " + title}
          footerExtra={
            // "More details" button in the modal footer, left of Close (owner,
            // 2026-12-16). No url param: Engine loginUrl uses https:// while ES
            // stores http://, so an exact url filter lands on an empty page.
            <Button
              type="link"
              size="small"
              style={{ padding: 0 }}
              target="_blank"
              rel="noreferrer"
              href={href(paths.app.records.path, {
                target: job.target,
                subdomain: job.subdomain,
                status,
              })}
            >
              More details
            </Button>
          }
        >
          <BucketPreview job={job} status={status} />
        </Detail>
      ))}
    </Flex>
  );
}

function BucketPreview({ job, status }: { job: Job; status: string }) {
  const [page, setPage] = useState(1);
  // Filter by domain + subdomain only: Engine sends loginUrl with https:// while
  // Elasticsearch stores http:// (and paths can differ), so an exact url filter
  // matches nothing. This mirrors the (domain, subdomain) fallback used by the
  // Audit records column counts (attach_login_page_counts).
  const params = new URLSearchParams({
    target: job.target,
    status,
    subdomain: job.subdomain,
    page: String(page),
    page_size: "10",
    ordering: "username",
  });
  const query = useAuditRecords(params, true);
  return (
    <>
      <Flex vertical gap={6} style={{ marginBottom: 12 }}>
        <Flex align="center" gap={6}>
          <Tag color="blue">Login page</Tag>
          <Typography.Text strong>{job.loginPage || "\u2014"}</Typography.Text>
        </Flex>
        <Flex align="center" gap={6}>
          <Tag color="geekblue">Records</Tag>
          <Typography.Text strong>
            {formatCount(query.data?.count ?? 0)} {status === "all" ? "total" : status} records
          </Typography.Text>
        </Flex>
      </Flex>
      {query.isError && <Alert type="error" title="Could not load records in this bucket" />}
      <ResponsiveTable<CredentialRecord>
        rowKey="id"
        size="small"
        loading={query.isFetching}
        locale={{ emptyText: "No records in this bucket." }}
        dataSource={query.data?.results ?? []}
        pagination={{
          current: page,
          pageSize: 10,
          total: query.data?.count ?? 0,
          onChange: (next) => setPage(next),
          showSizeChanger: false,
        }}
        columns={[
          { title: "Username", dataIndex: "username" },
          { title: "Password", render: (_, r: CredentialRecord) => <CredentialPassword record={r} /> },
        ]}
      />
    </>
  );
}
export function Screenshots({ job }: { job?: Job }) {
  const shots = job?.screenshots ?? [];
  if (!job || !shots.length) return <span>&mdash;</span>;
  return <span>{shots.length}</span>;
}

export function TargetProfile({ domain }: { domain: string }) {
  const query = useAuditTarget(domain);
  const [techExpanded, setTechExpanded] = useState(false);
  if (query.isPending) return <Typography.Text>Loading target profile&hellip;</Typography.Text>;
  if (query.isError && !("status" in query.error && query.error.status === 404))
    return (
      <Alert
        type="error"
        title="Could not load target profile"
        action={<Button onClick={() => void query.refetch()}>Retry</Button>}
      />
    );
  const target = query.data?.target;
  if (!target)
    return (
      <Card title="Target Not Found">
        <Typography.Paragraph>No target found for &quot;{domain}&quot;</Typography.Paragraph>
        <Link to={paths.app.targets.path}>Return to Target List</Link>
      </Card>
    );
  const targetJobs = query.data?.audits ?? [];
  const hasRun = targetJobs.some((row) => row.stage === "running" || row.stage === "done");
  const stage = targetJobs.some((row) => row.stage === "running")
    ? "running"
    : targetJobs.some((row) => row.stage === "queued")
      ? "queued"
      : "done";
  const sum = (field: "total" | "checked" | "valid") =>
    targetJobs.reduce((count, row) => count + (row[field] ?? 0), 0);
  const stack = [...target.technologies].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const categories = unique(stack.map((tech) => tech.category));
  const suffixLabel = target.suffix
    ? target.suffix.startsWith(".")
      ? target.suffix
      : "." + target.suffix
    : null;
  return (
    <Flex vertical gap={16}>
      <Card className="target-hero-card">
        <div className="target-hero-header">
          <Flex vertical gap={4}>
            <Flex align="center" gap={8} wrap="wrap">
              <span className="target-hero-domain">{domain}</span>
              {suffixLabel && <Tag className="target-suffix-tag">{suffixLabel}</Tag>}
              <Status value={targetJobs.length ? stage : "Not audited"} />
              <Tag color={target.enriched ? "success" : "default"}>
                {target.enriched ? "Enriched" : "Unenriched"}
              </Tag>
            </Flex>
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>
              {target.enriched
                ? "Enriched target intelligence shown below."
                : "Enriched metadata is not available for this domain."}
            </Typography.Text>
          </Flex>
          <Flex align="center" gap={12} wrap="wrap">
            <div className="target-records-box">
              <div>
                <span className="target-field-label" style={{ marginBottom: 2 }}>
                  Total Credential Records
                </span>
                <span className="target-records-value">
                  {target.recordCount == null ? "\u2014" : formatCount(target.recordCount)}
                </span>
              </div>
              <Link
                className="target-detail-btn"
                aria-label="View credential records"
                target="_blank"
                rel="noreferrer"
                to={recordLink(domain)}
              >
                <span>Detail</span>
                <ExportOutlined aria-hidden="true" />
              </Link>
            </div>
            <QueueDialog targets={[target]} label="Queue for Audit" />
          </Flex>
        </div>
        <Flex vertical gap={16} style={{ paddingTop: 16 }}>
          <div className="target-enriched-section">
            <ProfileEditor target={target} />
            <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
              <Col xs={24} md={12}>
                <div className="target-enriched-item">
                  <span className="target-field-label" style={{ marginBottom: 8 }}>
                    Sensitivity (Login Pages)
                  </span>
                  <Flex wrap="wrap" gap={6}>
                    {levels.map((level) => (
                      <Status
                        key={level}
                        value={level}
                        count={
                          target.subdomains.filter((sub) => sub.loginPage && sub.sensitivity === level).length
                        }
                      />
                    ))}
                  </Flex>
                </div>
              </Col>
              <Col xs={24} md={12}>
                <div className="target-enriched-item">
                  <Flex align="center" justify="space-between" gap={8} style={{ marginBottom: 8 }}>
                    <span className="target-field-label" style={{ marginBottom: 0 }}>
                      Technologies (Most Frequent)
                    </span>
                    {stack.length > 0 && (
                      <Button size="small" onClick={() => setTechExpanded(!techExpanded)}>
                        {techExpanded ? "Collapse \u25b4" : "Show all " + stack.length + " \u25be"}
                      </Button>
                    )}
                  </Flex>
                  {!stack.length && <Typography.Text type="secondary">None detected</Typography.Text>}
                  {stack.length > 0 && (
                    <Flex wrap="wrap" gap={8}>
                      {stack.slice(0, 3).map((tech) => (
                        <span className="target-tech-chip" key={tech.name + tech.version}>
                          <span>{tech.name}</span>
                          {tech.version && <span className="target-tech-version">v{tech.version}</span>}
                          <span className="target-tech-count">&times;{tech.count}</span>
                        </span>
                      ))}
                      {stack.length > 3 && !techExpanded && (
                        <button
                          type="button"
                          className="target-tech-more"
                          onClick={() => setTechExpanded(true)}
                        >
                          +{stack.length - 3} more &#9662;
                        </button>
                      )}
                    </Flex>
                  )}
                </div>
              </Col>
            </Row>
          </div>
          {techExpanded && stack.length > 0 && (
            <ProfileTechnologies
              stack={stack}
              categories={categories}
              onClose={() => setTechExpanded(false)}
            />
          )}
        </Flex>
      </Card>
      <Card title="Audit Results">
        {!targetJobs.length ? (
          <Flex vertical gap={8}>
            <span>
              <Status value="Not audited" />
            </span>
            <Typography.Text strong>Not queued and never audited</Typography.Text>
            <Typography.Text>
              This domain is not in the audit queue and has never started auditing.
            </Typography.Text>
            <span>
              <QueueDialog targets={[target]} label="Queue for Audit" />
            </span>
          </Flex>
        ) : (
          <Flex vertical gap={10}>
            <Space>
              <Status value={stage} />
              <span>{targetJobs.length} audit jobs</span>
            </Space>
            {!hasRun ? (
              <Typography.Text>
                {targetJobs.length} audit jobs queued &middot; Top priority P
                {Math.max(...targetJobs.map((job) => job.priority))}. Results appear once execution begins.
              </Typography.Text>
            ) : (
              <>
                <Typography.Text>
                  {sum("checked")} / {sum("total")} processed
                </Typography.Text>
                <Progress percent={Math.round((100 * sum("checked")) / (sum("total") || 1))} />
                <Row gutter={[12, 12]}>
                  {(["checked", "valid"] as const).map((bucket) => (
                    <Col key={bucket} xs={12} md={6}>
                      <Card size="small">
                        <Statistic
                          title={bucket === "checked" ? "Processed" : "Valid"}
                          value={sum(bucket)}
                          formatter={(value) => formatCount(Number(value ?? 0))}
                        />
                        <Link target="_blank" rel="noreferrer" to={recordLink(domain, bucket)}>
                          More info
                        </Link>
                      </Card>
                    </Col>
                  ))}
                </Row>
              </>
            )}
          </Flex>
        )}
      </Card>
      {targetJobs.length > 0 && (
        <Card title="Audit History">
          <Table<Job>
            rowKey="id"
            dataSource={targetJobs}
            pagination={{ pageSize: 10 }}
            scroll={{ x: 760 }}
            columns={[
              { title: "Subdomain", dataIndex: "subdomain" },
              { title: "Status", render: (_, job) => <Status value={job.stage} /> },
              { title: "Priority", dataIndex: "priority" },
              { title: "Created", render: (_, job) => auditDate(job.createdAt) },
              { title: "Started", render: (_, job) => auditDate(job.startedAt) },
              { title: "Ended", render: (_, job) => auditDate(job.endedAt) },
            ]}
          />
        </Card>
      )}
      <AuditGrid<Target["subdomains"][number]>
        title="Subdomains & Login Pages"
        searchPlaceholder="Filter subdomains, URLs, or tech&hellip;"
        searchText={(sub) =>
          [
            sub.subdomain,
            sub.loginPage,
            sub.sensitivity,
            sub.technology,
            ...sub.technologies.map((tech) => tech.name + " " + (tech.version ?? "")),
          ].join(" ")
        }
        emptyText="No matching subdomains."
        advanced={false}
        scope="subdomains."
        rowKey={(s) => JSON.stringify([s.subdomain, s.loginPage])}
        extra={<Tag>{new Set(target.subdomains.map((row) => row.subdomain)).size} subdomains</Tag>}
        rows={target.subdomains}
        fields={[
          {
            title: "Subdomain",
            value: (s) => s.subdomain,
            render: (s) => <Typography.Text code>{s.subdomain}</Typography.Text>,
          },
          {
            title: "Login page",
            value: (s) => s.loginPage ?? "",
            width: 250,
            render: (s) => (
              <Space wrap>
                {s.loginPage || "No login page"}
                <SubdomainEditor sub={s} kind="url" />
              </Space>
            ),
          },
          {
            title: "Sensitivity",
            value: (s) => s.sensitivity ?? "",
            render: (s) => <Status value={s.sensitivity} />,
          },
          {
            title: "Technologies",
            value: (s) => s.technologies.map((t) => t.name + " " + t.version).join(", "),
            render: (s) => <SubdomainEditor sub={s} kind="tech" />,
          },
          {
            title: "Records",
            value: (s) => s.recordCount ?? 0,
            render: (s) => {
              const job = targetJobs.find((row) => row.loginPage === s.loginPage);
              return (
                <AuditBuckets
                  countOnly
                  job={
                    job ?? {
                      id: s.subdomain,
                      target: domain,
                      subdomain: s.subdomain,
                      loginPage: s.loginPage ?? "",
                      sensitivity: s.sensitivity ?? "",
                      stage: "",
                      priority: 0,
                      createdAt: "",
                      startedAt: null,
                      endedAt: null,
                      screenshots: [],
                      total: s.recordCount ?? 0,
                    }
                  }
                />
              );
            },
          },
          {
            title: "Comments",
            value: () => 0,
            render: (s) => (
              <Flex vertical gap={4} align="start">
                <span className="audit-truncate">No comments</span>
                <Comments target={target} sub={s} />
              </Flex>
            ),
          },
          {
            title: "Audit status",
            value: (s) => targetJobs.find((j) => j.subdomain === s.subdomain)?.stage ?? "",
            render: (s) =>
              s.loginPage ? (
                <Status
                  value={targetJobs.find((row) => row.loginPage === s.loginPage)?.stage ?? "Not audited"}
                />
              ) : (
                "\u2014"
              ),
          },
          {
            title: "Queue for audit",
            value: (s) => s.loginPage ?? "",
            render: (s) => {
              if (!s.loginPage)
                return (
                  <Button disabled title="Add a login page first">
                    Queue for Audit
                  </Button>
                );
              const queued = targetJobs.find(
                (row) => row.loginPage === s.loginPage && row.stage === "queued",
              );
              if (queued) return <Button disabled>In Queue &middot; P{queued.priority}</Button>;
              return <QueueDialog targets={[target]} hostname={s.subdomain} loginPage={s.loginPage} />;
            },
          },
        ]}
      />
    </Flex>
  );
}

function ProfileTechnologies({
  stack,
  categories,
  onClose,
}: {
  stack: Target["technologies"];
  categories: string[];
  onClose: () => void;
}) {
  const maxCount = stack[0]?.count || 1;
  return (
    <div className="target-tech-panel">
      <Flex align="center" justify="space-between" gap={12} style={{ marginBottom: 12 }}>
        <Typography.Text strong>
          All Detected Technologies ({stack.length}) &mdash; Grouped by Category ({categories.length})
        </Typography.Text>
        <Button size="small" onClick={onClose}>
          Close &#9652;
        </Button>
      </Flex>
      <div className="target-tech-grid">
        {categories.map((category) => {
          const items = stack.filter((item) => item.category === category);
          return (
            <div className="target-tech-category" key={category}>
              <Flex align="center" justify="space-between" gap={8}>
                <Typography.Text strong style={{ fontSize: 13 }}>
                  {category}
                </Typography.Text>
                <span className="target-tech-category-count">{items.length}</span>
              </Flex>
              {items.map((item) => (
                <div className="target-tech-row" key={item.name + item.version}>
                  <Flex justify="space-between" align="center" gap={8}>
                    <Flex align="center" gap={6} wrap="wrap">
                      <span className="target-tech-name">{item.name}</span>
                      <span className={item.version ? "target-tech-version" : "target-tech-ver-na"}>
                        {item.version ?? "n/a"}
                      </span>
                    </Flex>
                    <span className="target-tech-count-pill">&times;{item.count}</span>
                  </Flex>
                  <div className="target-tech-bar-track">
                    <div
                      className="target-tech-bar-fill"
                      style={{ width: `${Math.round((100 * item.count) / maxCount)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PeriodTag() {
  const [p] = useSearchParams();
  return p.has("from") && p.has("until") ? (
    <Tag>
      {date(p.get("from"))} to {date(p.get("until"))}
    </Tag>
  ) : null;
}

function CategoryFilter({ targets }: { targets: Target[] }) {
  const [p, set] = useSearchParams();
  const [search, setSearch] = useState("");
  const selected = p.getAll("category");
  const counts = new Map<string, number>();
  for (const target of targets) {
    for (const category of new Set(target.technologies.map((tech) => tech.category)))
      counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const options = [...counts]
    .sort(([a], [b]) => a.localeCompare(b))
    .filter(([name]) => name.toLowerCase().includes(search.toLowerCase()));
  function change(values: string[]) {
    const next = new URLSearchParams(p);
    next.delete("category");
    next.delete("page");
    values.forEach((value) => next.append("category", value));
    set(next);
  }
  return (
    <Popover
      trigger="click"
      title="Tech Categories (match any)"
      content={
        <Flex vertical gap={8} className="audit-queue-tree">
          <Input
            aria-label="Filter categories"
            placeholder="Filter categories&hellip;"
            value={search}
            allowClear
            onChange={(event) => setSearch(event.target.value)}
          />
          {options.map(([name, count]) => (
            <Checkbox
              key={name}
              checked={selected.includes(name)}
              onChange={(event) =>
                change(
                  event.target.checked ? [...selected, name] : selected.filter((value) => value !== name),
                )
              }
            >
              {name} ({count})
            </Checkbox>
          ))}
          {!options.length && <Typography.Text type="secondary">No matching categories.</Typography.Text>}
          {selected.length > 0 && <Button onClick={() => change([])}>Clear</Button>}
        </Flex>
      }
    >
      <Button>Tech Categories{selected.length > 0 ? " (" + selected.length + ")" : ""}</Button>
    </Popover>
  );
}
export function TechGroups({ target, preview = false }: { target: Target; preview?: boolean }) {
  const [search, set] = useState("");
  const techs = target.technologies.filter((t) =>
    [t.name, t.version, t.category].join(" ").toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <Detail
      buttonClassName={preview ? "audit-preview-button" : undefined}
      label={
        preview ? (
          <CellPreview values={target.technologies.map((item) => item.name)} />
        ) : (
          target.technologies.length + " technologies"
        )
      }
      title={"Technologies / " + target.domain}
    >
      <Input.Search
        aria-label="Search technology names, versions or categories"
        value={search}
        onChange={(e) => set(e.target.value)}
      />
      {!techs.length && (
        <Typography.Text type="secondary">
          {target.technologies.length
            ? 'No technologies match "' + search + '".'
            : "No technologies recorded."}
        </Typography.Text>
      )}
      <Collapse
        defaultActiveKey={[...new Set(techs.map((t) => t.category))]}
        items={[...new Set(techs.map((t) => t.category))].map((cat) => ({
          key: cat,
          label: cat,
          children: (
            <DetailTable<(typeof techs)[number]>
              size="small"
              pagination={false}
              rowKey={(t) => [t.name, t.version, t.category].join("|")}
              dataSource={techs.filter((t) => t.category === cat)}
              columns={[
                { title: "Technology", dataIndex: "name", key: "name" },
                {
                  title: "Version",
                  dataIndex: "version",
                  key: "version",
                  render: (version: string | null) => version?.trim() || "\u2014",
                },
                {
                  title: "Count",
                  dataIndex: "count",
                  key: "count",
                  align: "right",
                  render: (count: number) => "\u00d7" + count,
                },
              ]}
            />
          ),
        }))}
      />
      <CopyValues values={techs.map((t) => [t.category, t.name, t.version].filter(Boolean).join(" / "))} />
    </Detail>
  );
}
