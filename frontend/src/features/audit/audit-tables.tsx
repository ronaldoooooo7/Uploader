import { DetailTable } from "./audit-grid";
import {
  Segmented,
  App,
  Button,
  Checkbox,
  Collapse,
  Input,
  Select,
  Card,
  Descriptions,
  Flex,
  Image,
  Space,
  Tag,
  Typography,
} from "antd";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "@/lib/api-client";
import { paths } from "@/config/paths";
import { AuditGrid, Detail, FilterSelect, Status, TargetLink } from "./audit-grid";
import {
  href,
  inPeriod,
  processingTime,
  stageAt,
  type Target,
  type Job,
  type SampleRecord,
} from "./inventory";

import { Comments, CopyValues, ProfileEditor, QueueDialog, SubdomainEditor } from "./audit-dialogs";
import { useAuditSample } from "./use-audit-sample";
function recordLink(target: string, status = "", url = "") {
  return href(paths.app.records.path, { target, status, url });
}
const levels = ["High", "Medium", "Low", "Not detected"];
const unique = (a: string[]) => [...new Set(a)];
const date = (v: string | null) => (v ? new Date(v).toLocaleString() : "");
function Values({ values, title }: { values: string[]; title: string }) {
  const [search, setSearch] = useState("");
  return values.length ? (
    <Detail label={values.length} title={title}>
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
    0
  );
}
export function TargetList() {
  const { targets, records } = useAuditSample().data;
  const [params, setParams] = useSearchParams();
  const scoped = params.get("loginPages") !== "all";
  const [keys, setKeys] = useState<React.Key[]>([]);
  const rows = targets.filter(
    (t) =>
      (!params.get("business") || t.business === params.get("business")) &&
      (!scoped ||
        t.subdomains.some(
          (s) => s.loginPage && (!params.get("sensitivity") || s.sensitivity === params.get("sensitivity")),
        )) &&
      (!params.getAll("category").length ||
        t.technologies.some((tech) => params.getAll("category").includes(tech.category))) &&
      (!params.get("technology") ||
        t.technologies.some(
          (tech) =>
            tech.name === params.get("technology") &&
            (!params.get("version") || (tech.version || "Unspecified") === params.get("version")),
        )) &&
      (!params.get("target") || t.domain === params.get("target")) &&
      (!params.get("sensitivity") ||
        t.subdomains.some((s) => (s.sensitivity || "Not detected") === params.get("sensitivity"))),
  );
  return (
    <AuditGrid<Target>
      title="Target inventory"
      initialSort={["Records", "descend"]}
      extraFields={[
        {
          title: "Technology categories",
          value: (t) => unique(t.technologies.map((v) => v.category)).join(", "),
        },
        ...levels.map((level) => ({
          title: "Sensitivity " + level.toLowerCase().replace(" ", "_"),
          value: (t: Target) =>
            t.subdomains.filter((s) => (s.sensitivity ?? "Not detected") === level).length,
        })),
      ]}
      rows={rows}
      rowKey={(t) => t.domain}
      selection={{ selectedRowKeys: keys, preserveSelectedRowKeys: true, onChange: setKeys }}
      extra={
        <Space wrap>
          {keys.length > 0 && <Button onClick={() => setKeys([])}>Clear selection ({keys.length})</Button>}
          <QueueDialog targets={targets.filter((t) => keys.includes(t.domain))} />
        </Space>
      }
      filters={
        <>
          <FilterSelect label="Business" name="business" values={targets.map((t) => t.business ?? "")} />
          {params.get("target") && <Tag>{params.get("target")}</Tag>}
          <Checkbox
            checked={scoped}
            onChange={(e) =>
              setParams((p) => {
                p.set("loginPages", e.target.checked ? "present" : "all");
                return p;
              })
            }
          >
            With login pages only
          </Checkbox>
          <CategoryFilter targets={targets} />
          <FilterSelect label="Sensitivity" name="sensitivity" values={levels} />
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
          title: "Records",
          value: (t) => records.filter((r) => r.target === t.domain).length,
          render: (t) => (
            <Link to={recordLink(t.domain)}>{records.filter((r) => r.target === t.domain).length}</Link>
          ),
          width: 100,
        },
        {
          title: "Sensitivity",
          value: (t) => unique(t.subdomains.map((s) => s.sensitivity || "Not detected")).join(", "),
          render: (t) => (
            <Space wrap>
              {unique(t.subdomains.map((s) => s.sensitivity || "Not detected")).map((v) => (
                <Status
                  key={v}
                  value={v}
                  count={
                    t.subdomains.filter((s) => s.loginPage && (s.sensitivity || "Not detected") === v).length
                  }
                />
              ))}
            </Space>
          ),
        },
        { title: "Business", value: (t) => t.business ?? "" },
        {
          title: "Subdomains",
          value: (t) => t.subdomains.map((s) => s.subdomain).join(", "),
          render: (t) => <Values values={t.subdomains.map((s) => s.subdomain)} title="Subdomains" />,
        },
        {
          title: "Login pages",
          value: (t) => t.loginPages.filter(Boolean).join(", "),
          render: (t) => <Values values={t.loginPages.filter((x): x is string => !!x)} title="Login pages" />,
        },
        {
          title: "Technologies",
          value: (t) => t.technologies.map((x) => x.name).join(", "),
          render: (t) => <TechGroups target={t} />,
        },
        { title: "Nationality", value: (t) => t.nationality ?? "" },
        { title: "Language", value: (t) => t.language ?? "" },
        { title: "Suffix", value: (t) => t.suffix },
      ]}
    />
  );
}
export function SamplePassword({ record }: { record: SampleRecord }) {
  const { message } = App.useApp();
  const [pending, setPending] = useState(false);
  const [show, set] = useState(false);
  return (
    <Space>
      {show ? (
        <Typography.Text code copyable>
          {record.password}
        </Typography.Text>
      ) : (
        <span aria-label="Masked sample password">{"\u2022".repeat(8)}</span>
      )}
      <Button
        size="small"
        loading={pending}
        onClick={async () => {
          if (show) {
            set(false);
            return;
          }
          setPending(true);
          try {
            await api.post("/audit/sample/reveals/", {
              sample_id: record.id,
              target: record.target,
              login_page: record.url,
            });
            set(true);
          } catch {
            message.error("Could not record the reveal. Try again.");
          } finally {
            setPending(false);
          }
        }}
      >
        {show ? "Hide" : "Reveal"}
      </Button>
    </Space>
  );
}
export function RecordList() {
  const { targets, records } = useAuditSample().data;
  const [p] = useSearchParams();
  const [enrich, setEnrich] = useState(false);
  const enrichedKeys = ["business", "company", "nationality", "language"] as const;
  const allowed = new Set(
    targets
      .filter(
        (t) =>
          enrichedKeys.every((k) => !p.get(k) || t[k]?.toLowerCase().includes(p.get(k)!.toLowerCase())) &&
          (!p.getAll("category").length ||
            t.technologies.some((tech) => p.getAll("category").includes(tech.category))) &&
          t.loginPages.concat("").some((url) => regexMatch(url ?? "", p.get("loginRegex"))),
      )
      .map((t) => t.domain),
  );
  const rows = records.filter(
    (r) =>
      allowed.has(r.target) &&
      inPeriod(
        p.get("dateField") === "validated" ? r.validatedAt : r.discoveredAt,
        p.get("from"),
        p.get("until"),
      ) &&
      (p.get("status") === "checked"
        ? r.status !== "untried"
        : !p.get("status") || r.status === p.get("status")) &&
      ["target", "sensitivity", "url", "subdomain"].every(
        (key) => !p.get(key) || r[key as keyof SampleRecord] === p.get(key),
      ),
  );
  return (
    <AuditGrid<SampleRecord>
      title="Credential records"
      initialSort={["Target (domain)", "ascend"]}
      pageSize={20}
      extraFields={[
        ...enrichedKeys.map((k) => ({
          title: k[0].toUpperCase() + k.slice(1),
          value: (r: SampleRecord) => targets.find((t) => t.domain === r.target)?.[k] ?? "",
        })),
        {
          title: "Technology categories",
          value: (r) =>
            unique(
              targets.find((t) => t.domain === r.target)?.technologies.map((t) => t.category) ?? [],
            ).join(", "),
        },
        {
          title: "Login pages",
          value: (r) =>
            targets
              .find((t) => t.domain === r.target)
              ?.loginPages.filter(Boolean)
              .join(", ") ?? "",
        },
      ]}
      rows={rows}
      rowKey={(r) => r.id}
      filters={
        <>
          <FilterSelect label="Target" name="target" values={targets.map((t) => t.domain)} />
          <FilterSelect label="Status" name="status" values={["valid", "invalid", "untried", "checked"]} />
          <FilterSelect label="Sensitivity" name="sensitivity" values={levels} />
          <Button onClick={() => setEnrich(!enrich)} aria-expanded={enrich}>
            Enrichment filters
          </Button>
          {(enrich || enrichedKeys.some((k) => p.has(k)) || p.has("category") || p.has("loginRegex")) && (
            <>
              {enrichedKeys.map((k) => (
                <FilterSelect
                  key={k}
                  label={k[0].toUpperCase() + k.slice(1)}
                  name={k}
                  values={targets.map((t) => t[k] ?? "")}
                />
              ))}
              <CategoryFilter targets={targets} />
              <UrlRegex />
            </>
          )}
          {p.get("url") && <Tag>{p.get("url")}</Tag>}
          {p.get("subdomain") && <Tag>{p.get("subdomain")}</Tag>}
          <PeriodTag />
        </>
      }
      fields={[
        { title: "Target (domain)", value: (r) => r.target, render: (r) => <TargetLink domain={r.target} /> },
        { title: "URL", value: (r) => r.url, width: 280 },
        {
          title: "Sensitivity",
          value: (r) => r.sensitivity,
          render: (r) => <Status value={r.sensitivity} />,
        },
        { title: "Username", value: (r) => r.username, width: 220 },
        {
          title: "Password",
          value: (r) => r.password,
          render: (r) => <SamplePassword key={r.id} record={r} />,
          width: 210,
        },
        { title: "Audit status", value: (r) => r.status, render: (r) => <Status value={r.status} /> },
      ]}
    />
  );
}
export function JobList({ domain }: { domain?: string }) {
  const {
    data: { audits, records },
    refresh,
  } = useAuditSample();
  const [updated, setUpdated] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => {
      refresh();
      setUpdated(new Date());
    }, 60000);
    return () => clearInterval(id);
  }, [refresh]);
  const [p, setParams] = useSearchParams();
  const allRows = audits.filter(
    (j) =>
      inPeriod(
        p.get("dateField") === "processed" ? processingTime(j) : j.createdAt,
        p.get("from"),
        p.get("until"),
      ) &&
      (!p.get("snapshot") || stageAt(j, p.get("snapshot")!) === p.get("atStage")) &&
      (!p.get("sensitivity") || j.sensitivity === p.get("sensitivity")) &&
      (!domain || j.target === domain) &&
      (!p.get("target") || j.target === p.get("target")),
  );
  const rows = allRows.filter((j) => !p.get("stage") || p.get("stage") === j.stage);
  return (
    <AuditGrid<Job>
      extra={
        <Space wrap>
          <Typography.Text type="secondary">Updated {updated.toLocaleTimeString()}</Typography.Text>
          <Button
            onClick={() => {
              refresh();
              setUpdated(new Date());
            }}
          >
            Refresh
          </Button>
        </Space>
      }
      title="Audit jobs"
      pageSize={20}
      initialSort={["Stage", "ascend"]}
      rows={rows}
      rowKey={(j) => j.id}
      filters={
        <>
          {!domain && <FilterSelect label="Target" name="target" values={audits.map((j) => j.target)} />}
          <Segmented
            className="audit-stages"
            aria-label="Audit stage"
            value={p.get("stage") || "all"}
            options={["all", "queued", "running", "done"].map((value) => ({
              value,
              label:
                value +
                " (" +
                (value === "all" ? allRows.length : allRows.filter((j) => j.stage === value).length) +
                ")",
            }))}
            onChange={(v) =>
              setParams((n) => {
                if (v === "all") n.delete("stage");
                else n.set("stage", v);
                return n;
              })
            }
          />
          <FilterSelect label="Sensitivity" name="sensitivity" values={levels} />
          <PeriodTag />
          {p.get("snapshot") && (
            <Tag>
              {p.get("atStage")} at {date(p.get("snapshot"))}
            </Tag>
          )}
        </>
      }
      fields={[
        { title: "Login page", value: (j) => j.loginPage, width: 260 },
        { title: "Target", value: (j) => j.target, render: (j) => <TargetLink domain={j.target} /> },
        { title: "Subdomain", value: (j) => j.subdomain, width: 200 },
        {
          title: "Sensitivity",
          value: (j) => j.sensitivity,
          render: (j) => <Status value={j.sensitivity} />,
        },
        { title: "Stage", value: (j) => j.stage, render: (j) => <Status value={j.stage} /> },
        { title: "Priority", value: (j) => j.priority, width: 95 },
        { title: "Start", value: (j) => j.startedAt ?? "", render: (j) => date(j.startedAt) || "-" },
        { title: "End", value: (j) => j.endedAt ?? "", render: (j) => date(j.endedAt) || "-" },
        {
          title: "Audit records",
          value: (j) => records.filter((r) => r.url === j.loginPage).length,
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
  );
}
function AuditBuckets({ job }: { job: Job }) {
  const { records } = useAuditSample().data;
  const rows = records.filter((r) => r.url === job.loginPage && r.target === job.target);
  return (
    <Flex wrap="wrap" gap={6}>
      {["all", "checked", "untried", "valid", "invalid"].map((status) => {
        const bucket = rows.filter(
          (r) => status === "all" || (status === "checked" ? r.status !== "untried" : r.status === status),
        );
        return (
          <Detail key={status} label={bucket.length + " " + status} title={job.subdomain + " / " + status}>
            <DetailTable
              rowKey="id"
              size="small"
              scroll={{ x: 710 }}
              dataSource={bucket}
              pagination={{ pageSize: 5, showSizeChanger: false }}
              columns={[
                { title: "Login URL", dataIndex: "url" },
                { title: "Sensitivity", render: (_, r) => <Status value={r.sensitivity} /> },
                { title: "Username", dataIndex: "username" },
                { title: "Password", render: (_, r) => <SamplePassword record={r} /> },
                { title: "Status", render: (_, r) => <Status value={r.status} /> },
              ]}
            />
            <Link
              target="_blank"
              rel="noreferrer"
              to={recordLink(job.target, status === "all" ? "" : status, job.loginPage)}
            >
              View credential records
            </Link>
          </Detail>
        );
      })}
    </Flex>
  );
}
export function Screenshots({ job: j }: { job?: Job }) {
  return j?.screenshots.length ? (
    <Detail label={"View (" + j.screenshots.length + ")"} title={j.subdomain}>
      <Image.PreviewGroup>
        {j.screenshots.map((s) => (
          <figure key={s.id} style={{ margin: "0 0 12px" }}>
            <Image
              src={
                s.id.startsWith("SIM-")
                  ? "/audit-sample/simulated-result.svg"
                  : "/audit-sample/screenshots/" + s.id + ".svg"
              }
              alt={"Sample login screen for " + j.subdomain}
            />
            <figcaption>
              {s.username} / {date(s.capturedAt)}
            </figcaption>
          </figure>
        ))}
      </Image.PreviewGroup>
    </Detail>
  ) : (
    0
  );
}

export function TargetProfile({ domain }: { domain: string }) {
  const { targets, records, audits, comments } = useAuditSample().data;
  const target = targets.find((t) => t.domain === domain);
  if (!target)
    return (
      <Card title="Target not found">
        <Link to={paths.app.targets.path}>Return to Target List</Link>
      </Card>
    );
  return (
    <Flex vertical gap={16}>
      <Card
        title={domain}
        extra={
          <Space wrap>
            <Link to={recordLink(domain)}>View credential records</Link>
            <ProfileEditor target={target} />
            <QueueDialog targets={[target]} />
          </Space>
        }
      >
        <Descriptions
          items={["business", "company", "nationality", "language"].map((k) => ({
            key: k,
            label: k[0].toUpperCase() + k.slice(1),
            children: String(target[k as keyof Target] ?? "-"),
          }))}
        />
        <Space wrap>
          <Tag>{target.enriched ? "Enriched" : "Unenriched"}</Tag>
          <TechGroups target={target} />
          {["all", "checked", "untried", "valid", "invalid"].map((st) => {
            const count = records.filter(
              (r) =>
                r.target === domain &&
                (st === "all" || (st === "checked" ? r.status !== "untried" : r.status === st)),
            ).length;
            return (
              <Link key={st} to={recordLink(domain, st === "all" ? "" : st)}>
                {count} {st}
              </Link>
            );
          })}
          <Link to={href(paths.app.audits.path, { target: domain })}>View in Audit Monitor</Link>
        </Space>
      </Card>
      <AuditGrid<Target["subdomains"][number]>
        title="Subdomains"
        scope="subdomains."
        rowKey={(s) => s.subdomain}
        rows={target.subdomains}
        fields={[
          { title: "Subdomain", value: (s) => s.subdomain },
          {
            title: "Login page",
            value: (s) => s.loginPage ?? "",
            width: 250,
            render: (s) => (
              <Space wrap>
                {s.loginPage}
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
            value: (s) => records.filter((r) => r.subdomain === s.subdomain).length,
            render: (s) => (
              <Link to={href(paths.app.records.path, { target: domain, subdomain: s.subdomain })}>
                {records.filter((r) => r.subdomain === s.subdomain).length}
              </Link>
            ),
          },
          {
            title: "Comments",
            value: (s) => comments[domain + "::" + s.subdomain]?.length ?? 0,
            render: (s) => <Comments target={target} sub={s} />,
          },
          {
            title: "Audit status",
            value: (s) => audits.find((j) => j.subdomain === s.subdomain)?.stage ?? "",
            render: (s) => (
              <Status value={audits.find((j) => j.subdomain === s.subdomain)?.stage ?? "No audit"} />
            ),
          },
          {
            title: "Queue for audit",
            value: (s) => s.loginPage ?? "",
            render: (s) => (s.loginPage ? <QueueDialog targets={[target]} hostname={s.subdomain} /> : "-"),
          },
        ]}
      />
      <JobList domain={domain} />
    </Flex>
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

function regexMatch(text: string, expression: string | null) {
  if (!expression) return true;
  try {
    return new RegExp(expression, "i").test(text);
  } catch {
    return true;
  }
}
function UrlRegex() {
  const [p, set] = useSearchParams();
  return (
    <label className="grid-filter-field">
      <span className="grid-filter-label">Login pages (regex)</span>
      <Input
        maxLength={160}
        value={p.get("loginRegex") ?? ""}
        onChange={(e) =>
          set(
            (params) => {
              if (e.target.value) params.set("loginRegex", e.target.value);
              else params.delete("loginRegex");
              return params;
            },
            { replace: true },
          )
        }
      />
    </label>
  );
}
function CategoryFilter({ targets }: { targets: Target[] }) {
  const [p, set] = useSearchParams();
  const vals = [...new Set(targets.flatMap((t) => t.technologies.map((x) => x.category)))].sort();
  return (
    <label className="grid-filter-field">
      <span className="grid-filter-label">Technology categories</span>
      <Select
        aria-label="Technology categories"
        mode="multiple"
        allowClear
        maxTagCount={1}
        placeholder="All categories"
        value={p.getAll("category")}
        options={vals.map((value) => ({ value }))}
        onChange={(values: string[]) =>
          set((params) => {
            params.delete("category");
            values.forEach((v) => params.append("category", v));
            return params;
          })
        }
      />
    </label>
  );
}
function TechGroups({ target }: { target: Target }) {
  const [search, set] = useState("");
  const techs = target.technologies.filter((t) =>
    [t.name, t.version, t.category].join(" ").toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <Detail label={target.technologies.length + " technologies"} title={"Technologies / " + target.domain}>
      <Input.Search
        aria-label="Search technology names, versions or categories"
        value={search}
        onChange={(e) => set(e.target.value)}
      />
      <Collapse
        items={[...new Set(techs.map((t) => t.category))].map((cat) => ({
          key: cat,
          label: cat,
          children: (
            <ul>
              {techs
                .filter((t) => t.category === cat)
                .map((t, i) => (
                  <li key={i}>
                    {t.name} {t.version} ({t.count})
                  </li>
                ))}
            </ul>
          ),
        }))}
      />
      <CopyValues values={techs.map((t) => [t.category, t.name, t.version].filter(Boolean).join(" / "))} />
    </Detail>
  );
}
