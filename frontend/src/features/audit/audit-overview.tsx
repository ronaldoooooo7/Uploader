import { DetailTable } from "./audit-grid";
import {
  Button,
  AutoComplete,
  Card,
  Collapse,
  Typography,
  Space,
  Col,
  Flex,
  Progress,
  Row,
  Select,
  Statistic,
  Table,
  Tag,
  Tabs,
  theme,
} from "antd";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { paths } from "@/config/paths";
import { Detail, FilterSelect, TargetLink } from "./audit-grid";
import { href, inPeriod, processingTime, stageAt } from "./inventory";

import { StatusDonut, TrendChart } from "./trend-chart";
import { SamplePassword, Screenshots } from "./audit-tables";

import { useAuditSample } from "./use-audit-sample";
const day = 86400000;
// Anchor relative ranges to the sample snapshot so they remain useful after deployment.
export function AuditOverview() {
  const {
    data: { records, audits, targets },
    refresh,
  } = useAuditSample();
  const [seconds, setSeconds] = useState(30);
  const [updated, setUpdated] = useState(() => new Date());
  useEffect(() => {
    if (!seconds) return;
    const id = setInterval(() => {
      refresh();
      setUpdated(new Date());
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [seconds, refresh]);
  const end =
    Math.max(
      ...records.map((r) => Date.parse(r.validatedAt ?? r.discoveredAt)),
      ...audits.map((j) => Date.parse(processingTime(j))),
    ) + 1;

  const [params, setParams] = useSearchParams();
  const target = params.get("target") ?? "";
  const sensitivity = params.get("sensitivity") ?? "";
  const { token } = theme.useToken();
  const period = Number(params.get("days"));
  const days = [7, 14, 30, 90].includes(period) ? period : 30;
  const grouping = params.get("group") || "Daily";
  const width = (grouping === "Weekly" ? 7 : days > 30 ? 3 : 1) * day;
  const bucketCount =
    grouping === "Monthly"
      ? Math.max(3, Math.min(6, Math.ceil(days / 30) + 2))
      : grouping === "Weekly"
        ? Math.max(4, Math.ceil(days / 7))
        : Math.ceil((days * day) / width);
  const start = end - days * day;
  const scopedTargets = targets.filter(
    (t) =>
      (!target || t.domain.includes(target.toLowerCase())) &&
      (!sensitivity || t.subdomains.some((s) => (s.sensitivity || "Not detected") === sensitivity)),
  );
  const filtered = records.filter(
    (r) =>
      (!target || r.target.includes(target.toLowerCase())) && (!sensitivity || r.sensitivity === sensitivity),
  );
  const jobs = audits.filter(
    (j) =>
      (!target || j.target.includes(target.toLowerCase())) && (!sensitivity || j.sensitivity === sensitivity),
  );
  const loginPages = scopedTargets.flatMap((t) =>
    t.subdomains
      .filter((s) => !!s.loginPage && (!sensitivity || s.sensitivity === sensitivity))
      .map((s) => ({ domain: t.domain, sensitivity: s.sensitivity })),
  );
  const exactTarget = targets.some((t) => t.domain === target);
  const targetParams = exactTarget ? { target, q: "" } : { target: "", q: target };
  const totals = (status: string) => filtered.filter((r) => r.status === status).length;
  const recordHref = (status: string, extra: Record<string, string> = {}) =>
    href(paths.app.records.path, { ...targetParams, sensitivity, status, ...extra });
  const jobHref = (stage: string, extra: Record<string, string> = {}) =>
    href(paths.app.audits.path, { ...targetParams, sensitivity, stage, ...extra });
  const targetHref = (extra: Record<string, string> = {}) =>
    href(paths.app.targets.path, { ...targetParams, sensitivity, loginPages: "all", ...extra });
  const range = { from: new Date(start).toISOString(), until: new Date(end).toISOString() };
  const valid = filtered.filter((r) => r.status === "valid");
  const latest = [...valid]
    .sort((a, b) => (b.validatedAt ?? "").localeCompare(a.validatedAt ?? ""))
    .slice(0, 5);
  const currentMonth = new Date(end);
  const buckets = Array.from({ length: bucketCount }, (_, i) => {
    const index = i + 1 - bucketCount;
    const month = (offset: number) =>
      Date.UTC(currentMonth.getUTCFullYear(), currentMonth.getUTCMonth() + offset, 1);
    const from = new Date(grouping === "Monthly" ? month(index) : end + (index - 1) * width).toISOString();
    const until = new Date(
      grouping === "Monthly" ? Math.min(end, month(index + 1)) : end + index * width,
    ).toISOString();
    const processed = filtered.filter((r) => inPeriod(r.validatedAt, from, until));
    const at = (stage: string) => jobs.filter((j) => stageAt(j, until) === stage).length;
    return {
      from,
      until,
      processed: processed.length,
      valid: processed.filter((r) => r.status === "valid").length,
      jobs: jobs.filter((j) => inPeriod(processingTime(j), from, until)).length,
      queued: at("queued"),
      running: at("running"),
    };
  });
  const dates = buckets.map((b) => b.from);
  const targetMetrics = scopedTargets.map((t) => ({
    domain: t.domain,
    records: filtered.filter((r) => r.target === t.domain).length,
    valid: valid.filter((r) => r.target === t.domain).length,
    checked: filtered.filter((r) => r.target === t.domain && r.status !== "untried").length,
    pages: loginPages.filter((p) => p.domain === t.domain).length,
    subdomains: t.subdomains.length,
  }));
  function periodChange(times: (string | null)[]) {
    const current = times.filter((t) => inPeriod(t, range.from, range.until)).length;
    const previous = times.filter((t) =>
      inPeriod(t, new Date(start - days * day).toISOString(), range.from),
    ).length;
    const change = previous ? Math.round(((current - previous) * 100) / previous) : current ? 100 : 0;
    return (change > 0 ? "+" : "") + change + "% vs previous period";
  }
  const checked = filtered.length - totals("untried");
  const opened = scopedTargets.map((t) => t.discoveredAt),
    discovered = filtered.map((r) => r.discoveredAt);
  const techVersions = (name: string, category: string) =>
    scopedTargets.flatMap((t) =>
      t.technologies
        .filter((v) => v.category === category && v.name === name)
        .map((v) => ({ domain: t.domain, version: v.version || "Unspecified", count: v.count })),
    );
  const technologies = new Map<string, { category: string; name: string; domains: Set<string> }>();
  for (const t of scopedTargets)
    for (const tech of t.technologies) {
      const key = tech.category + "::" + tech.name;
      const entry = technologies.get(key) ?? {
        category: tech.category,
        name: tech.name,
        domains: new Set<string>(),
      };
      entry.domains.add(t.domain);
      technologies.set(key, entry);
    }
  const techs = [...technologies.values()].sort(
    (a, b) => b.domains.size - a.domains.size || a.name.localeCompare(b.name),
  );
  const categories = [...new Set(techs.map((t) => t.category))];
  return (
    <Flex vertical gap={16}>
      <Card size="small">
        <Flex className="grid-filter-bar" wrap="wrap" align="end" gap={12}>
          <label className="grid-filter-field">
            <span className="grid-filter-label">Reporting period</span>
            <Select
              aria-label="Reporting period"
              value={days}
              options={[7, 14, 30, 90].map((value) => ({ value, label: "Last " + value + " days" }))}
              onChange={(v) =>
                setParams((p) => {
                  p.set("days", String(v));
                  return p;
                })
              }
            />
          </label>
          <label className="grid-filter-field">
            <span className="grid-filter-label">Group by</span>
            <Select
              aria-label="Group by"
              value={grouping}
              options={["Daily", "Weekly", "Monthly"].map((value) => ({ value }))}
              onChange={(v) =>
                setParams((p) => {
                  p.set("group", v);
                  return p;
                })
              }
            />
          </label>
          <label className="grid-filter-field">
            <span className="grid-filter-label">Target</span>
            <AutoComplete
              aria-label="Target"
              value={target}
              allowClear
              placeholder="Filter by domain"
              options={targets
                .filter((t) => t.domain.includes(target.toLowerCase()))
                .map((t) => ({ value: t.domain }))}
              onChange={(v) =>
                setParams(
                  (p) => {
                    if (v) p.set("target", v);
                    else p.delete("target");
                    return p;
                  },
                  { replace: true },
                )
              }
            />
          </label>
          <FilterSelect
            label="Sensitivity"
            name="sensitivity"
            values={["Low", "Medium", "High", "Not detected"]}
          />
          <Button onClick={() => setParams({})}>Reset filters</Button>
          <Tag>Sample data</Tag>
          <Space wrap>
            <Select
              aria-label="Auto-refresh"
              value={seconds}
              options={[0, 15, 30, 60, 300].map((value) => ({
                value,
                label: value ? "Every " + value + "s" : "Auto-refresh off",
              }))}
              onChange={setSeconds}
            />
            <Button
              onClick={() => {
                refresh();
                setUpdated(new Date());
              }}
            >
              Refresh
            </Button>
            <Typography.Text type="secondary">Updated {updated.toLocaleTimeString()}</Typography.Text>
          </Space>
        </Flex>
      </Card>
      <Row gutter={[16, 16]}>
        {[
          {
            label: "Total targets",
            value: scopedTargets.length,
            url: targetHref(),
            delta: periodChange(opened),
            sub: scopedTargets.filter((t) => t.enriched).length + " enriched",
          },
          {
            label: "Credential records",
            value: filtered.length,
            url: recordHref(""),
            delta: periodChange(discovered),
            sub: checked + " checked",
          },
          {
            label: "Valid credentials",
            value: totals("valid"),
            url: recordHref("valid"),
            delta: periodChange(valid.map((r) => r.validatedAt)),
            sub: Math.round((100 * valid.length) / (checked || 1)) + "% of checked",
          },
          {
            label: "Audit jobs",
            value: jobs.length,
            url: jobHref(""),
            delta: periodChange(jobs.map((j) => j.createdAt)),
            sub: jobs.filter((j) => j.stage === "running").length + " running",
          },
          {
            label: "Login page URLs",
            value: loginPages.length,
            url: targetHref({ loginPages: "present" }),
            delta: periodChange(
              loginPages.map((p) => scopedTargets.find((t) => t.domain === p.domain)!.discoveredAt),
            ),
            sub: jobs.filter((j) => j.screenshots.length).length + " with screenshots",
          },
          {
            label: "New this period",
            value: filtered.filter((r) => inPeriod(r.discoveredAt, range.from, range.until)).length,
            url: recordHref("", range),
            delta: periodChange([...opened, ...discovered]),
            sub: opened.filter((t) => inPeriod(t, range.from, range.until)).length + " new targets",
          },
        ].map((k) => (
          <Col key={k.label} xs={12} md={8} xxl={4}>
            <Card size="small">
              <Statistic title={<Link to={k.url}>{k.label}</Link>} value={k.value} />
              <Typography.Text type="secondary">{k.sub}</Typography.Text>
              <div>{k.delta}</div>
            </Card>
          </Col>
        ))}
      </Row>
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={8}>
          <TrendChart
            title="Activity over time"
            dates={dates}
            series={[
              {
                label: "Records checked",
                color: token.colorPrimary,
                values: buckets.map((b) => ({
                  count: b.processed,
                  url: recordHref("checked", { from: b.from, until: b.until, dateField: "validated" }),
                })),
              },
              {
                label: "Audits processed",
                color: token.colorSuccess,
                values: buckets.map((b) => ({
                  count: b.jobs,
                  url: jobHref("", { from: b.from, until: b.until, dateField: "processed" }),
                })),
              },
            ]}
          />
        </Col>
        <Col xs={24} xl={8}>
          <TrendChart
            title="Valid credential discovery"
            dates={dates}
            series={[
              {
                label: "Valid credentials",
                color: token.colorSuccess,
                values: buckets.map((b) => ({
                  count: b.valid,
                  url: recordHref("valid", { from: b.from, until: b.until, dateField: "validated" }),
                })),
              },
            ]}
          />
        </Col>
        <Col xs={24} xl={8}>
          <TrendChart
            title="Queue depth over time"
            dates={dates}
            series={[
              {
                label: "Queued",
                color: token.colorWarning,
                values: buckets.map((b) => ({
                  count: b.queued,
                  url: jobHref("", { snapshot: b.until, atStage: "queued" }),
                })),
              },
              {
                label: "Running",
                color: token.colorPrimary,
                values: buckets.map((b) => ({
                  count: b.running,
                  url: jobHref("", { snapshot: b.until, atStage: "running" }),
                })),
              },
            ]}
          />
        </Col>
      </Row>
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={8}>
          <Card title="Audit status">
            <StatusDonut
              values={["valid", "invalid", "untried"].map((s, i) => ({
                status: s,
                value: totals(s),
                url: recordHref(s),
                color: [token.colorSuccess, token.colorError, token.colorTextQuaternary][i],
              }))}
            />
            {["valid", "invalid", "untried"].map((s) => (
              <Link className="audit-chart-link" key={s} to={recordHref(s)}>
                <Flex justify="space-between">
                  <span>{s}</span>
                  <strong>{totals(s)}</strong>
                </Flex>
                <Progress
                  percent={(100 * totals(s)) / (filtered.length || 1)}
                  showInfo={false}
                  size="small"
                  status={s === "invalid" ? "exception" : s === "valid" ? "success" : "normal"}
                />
              </Link>
            ))}
          </Card>
        </Col>
        <Col xs={24} lg={8}>
          <Card title="Login page sensitivity">
            {["High", "Medium", "Low", "Not detected"].map((level) => {
              const count = loginPages.filter((p) => (p.sensitivity || "Not detected") === level).length;
              return (
                <Link
                  className="audit-chart-link"
                  key={level}
                  to={targetHref({ sensitivity: level, loginPages: "present" })}
                >
                  <Flex justify="space-between">
                    <span>{level}</span>
                    <strong>{count}</strong>
                  </Flex>
                  <Progress
                    size="small"
                    showInfo={false}
                    percent={(100 * count) / (loginPages.length || 1)}
                  />
                </Link>
              );
            })}
          </Card>
        </Col>
        <Col xs={24} lg={8}>
          <Card title="Audit queue">
            {["queued", "running", "done"].map((s) => (
              <Link className="audit-chart-link" key={s} to={jobHref(s)}>
                <Flex justify="space-between">
                  <span>{s}</span>
                  <strong>{jobs.filter((j) => j.stage === s).length}</strong>
                </Flex>
                <Progress
                  size="small"
                  showInfo={false}
                  percent={(100 * jobs.filter((j) => j.stage === s).length) / (jobs.length || 1)}
                />
              </Link>
            ))}
          </Card>
        </Col>
      </Row>
      <Card title="Latest valid credentials">
        <DetailTable
          size="small"
          pagination={false}
          scroll={{ x: 950 }}
          rowKey="id"
          dataSource={latest}
          columns={[
            { title: "Target", render: (_, r) => <TargetLink domain={r.target} /> },
            { title: "Login URL", dataIndex: "url" },
            { title: "Sensitivity", dataIndex: "sensitivity" },
            { title: "Username", dataIndex: "username" },
            { title: "Password", render: (_, r) => <SamplePassword record={r} /> },
            {
              title: "Screenshots",
              render: (_, r) => <Screenshots job={jobs.find((j) => j.loginPage === r.url)} />,
            },
            {
              title: "Validated at",
              render: (_, r) => r.validatedAt && new Date(r.validatedAt).toLocaleString(),
            },
          ]}
        />
      </Card>
      <Card title="Target rankings">
        <Tabs
          items={(
            [
              ["valid", "Valid credentials"],
              ["records", "Credential records"],
              ["pages", "Login pages and subdomains"],
            ] as const
          ).map(([key, label]) => ({
            key,
            label,
            children: (
              <Table
                rowKey="domain"
                size="small"
                pagination={false}
                dataSource={targetMetrics
                  .filter((t) => t[key] > 0)
                  .sort((a, b) => b[key] - a[key] || a.domain.localeCompare(b.domain))
                  .slice(0, 10)}
                columns={[
                  { title: "Target", render: (_, t) => <TargetLink domain={t.domain} /> },
                  {
                    title: key === "pages" ? "Login pages" : label,
                    render: (_, t) =>
                      key === "pages" ? (
                        t.pages
                      ) : (
                        <Link to={recordHref(key === "valid" ? "valid" : "", { target: t.domain })}>
                          {t[key]}
                        </Link>
                      ),
                  },
                  ...(key === "valid"
                    ? [
                        { title: "Checked", dataIndex: "checked" },
                        {
                          title: "Valid rate",
                          render: (_: unknown, t: (typeof targetMetrics)[number]) =>
                            Math.round((100 * t.valid) / (t.checked || 1)) + "%",
                        },
                      ]
                    : []),
                  ...(key === "pages" ? [{ title: "Subdomains", dataIndex: "subdomains" }] : []),
                ]}
              />
            ),
          }))}
        />
      </Card>
      <Card title="Technologies by usage">
        <Collapse
          items={categories.map((category) => ({
            key: category,
            label: category + " (" + techs.filter((t) => t.category === category).length + " technologies)",
            children: (
              <Table
                size="small"
                scroll={{ x: 460 }}
                rowKey={(t) => t.category + "::" + t.name}
                dataSource={techs.filter((t) => t.category === category)}
                pagination={false}
                columns={[
                  {
                    title: "Category",
                    dataIndex: "category",
                    render: (_, t) => <Link to={targetHref({ category: t.category })}>{t.category}</Link>,
                  },
                  {
                    title: "Technology",
                    dataIndex: "name",
                    render: (_, t) => (
                      <Detail label={t.name} title={t.category + " / " + t.name}>
                        <Table
                          rowKey="version"
                          pagination={false}
                          dataSource={Array.from(
                            new Set(techVersions(t.name, t.category).map((v) => v.version)),
                          ).map((version) => ({
                            version,
                            rows: techVersions(t.name, t.category).filter((x) => x.version === version),
                          }))}
                          columns={[
                            { title: "Version", dataIndex: "version" },
                            { title: "Usage", render: (_, v) => v.rows.reduce((sum, r) => sum + r.count, 0) },
                            {
                              title: "Targets",
                              render: (_, v) => (
                                <Link to={targetHref({ technology: t.name, version: v.version })}>
                                  {new Set(v.rows.map((x) => x.domain)).size}
                                </Link>
                              ),
                            },
                          ]}
                        />
                        <Link to={targetHref({ technology: t.name })}>View matching targets</Link>
                      </Detail>
                    ),
                  },
                  {
                    title: "Targets",
                    render: (_, t) => <Link to={targetHref({ technology: t.name })}>{t.domains.size}</Link>,
                  },
                ]}
              />
            ),
          }))}
        />
      </Card>
    </Flex>
  );
}
