import { DetailTable } from "./audit-grid";
import { CopyValue } from "./copy-value";
import { useAuditRecords, useMetadataSummary } from "./api/get-console";
import {
  Button,
  App,
  Tag,
  Alert,
  AutoComplete,
  Card,
  Typography,
  Space,
  Col,
  Flex,
  Progress,
  Row,
  Select,
  Segmented,
  Statistic,
  theme,
} from "antd";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { paths } from "@/config/paths";
import { formatCount } from "@/utils/format";
import { Detail, TargetLink } from "./audit-grid";
import { auditTimestamp, href, inPeriod, processingTime, stageAt } from "./inventory";

import { StatusDonut, TrendChart } from "./trend-chart";
import { SamplePassword, Screenshots } from "./audit-tables";

import { useAuditSample } from "./use-audit-sample";
const day = 86400000;
// Anchor relative ranges to the sample snapshot so they remain useful after deployment.
export function AuditOverview() {
  const { message } = App.useApp();
  const {
    data: { records, audits, targets, source },
    refresh,
  } = useAuditSample();
  const [seconds, setSeconds] = useState(30);
  const [updated, setUpdated] = useState(() => new Date());
  useEffect(() => {
    if (!seconds) return;
    const id = setInterval(() => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      refresh();
      setUpdated(new Date());
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [seconds, refresh]);
  const live = source === "elastic";
  const end = live
    ? updated.getTime()
    : (Math.max(
        0,
        ...records.map((r) => Date.parse(r.validatedAt ?? r.discoveredAt ?? "") || 0),
        ...audits.map((j) => Date.parse(processingTime(j) ?? "")),
      ) || updated.getTime()) + 1;

  const [params, setParams] = useSearchParams();
  const target = params.get("target") ?? "";
  const [targetDraft, setTargetDraft] = useState<{ applied: string; value: string }>();
  const draftTarget = targetDraft?.applied === target ? targetDraft.value : target;
  function applyTarget() {
    const value = draftTarget.trim();
    if (value === target) return;
    const next = new URLSearchParams(params);
    if (value) next.set("target", value);
    else next.delete("target");
    setTargetDraft(undefined);
    setParams(next, { replace: true });
  }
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
  const recordHref = (status: string, extra: Record<string, string> = {}) =>
    href(paths.app.records.path, {
      ...(live ? { domainContains: target } : targetParams),
      sensitivity,
      status,
      ...extra,
    });
  const jobHref = (stage: string, extra: Record<string, string> = {}) =>
    href(paths.app.audits.path, { ...targetParams, sensitivity, stage, ...extra });
  const targetHref = (extra: Record<string, string> = {}) =>
    href(paths.app.targets.path, { ...targetParams, sensitivity, loginPages: "all", ...extra });
  const range = { from: new Date(start).toISOString(), until: new Date(end).toISOString() };
  const valid = filtered.filter((r) => r.status === "valid");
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
  const summaryParams = new URLSearchParams({
    start: range.from,
    end: range.until,
    ...(target ? { target } : {}),
    ...(sensitivity ? { sensitivity } : {}),
  });
  for (const edge of [...dates, range.until]) summaryParams.append("edge", edge);
  const summary = useMetadataSummary(summaryParams, live);
  const metrics = summary.data;
  const latestMetadata = useAuditRecords(
    new URLSearchParams({
      status: "valid",
      page_size: "5",
      ordering: "-validatedAt",
      ...(target ? { domainContains: target } : {}),
      ...(sensitivity ? { sensitivity } : {}),
    }),
    live,
    source,
  );
  const latest = live
    ? (latestMetadata.data?.results ?? [])
    : [...valid]
        .sort((a, b) =>
          (b.validatedAt ?? b.discoveredAt ?? "").localeCompare(a.validatedAt ?? a.discoveredAt ?? ""),
        )
        .slice(0, 5);
  buckets.forEach((bucket, i) => {
    const trend = metrics?.timeline[i];
    if (trend) {
      bucket.processed = trend.processed;
      bucket.valid = trend.valid;
    }
  });
  const totals = (status: "valid" | "invalid" | "untried" | "unknown") =>
    metrics?.[status] ?? filtered.filter((r) => r.status === status).length;
  const recordTotal = metrics?.total ?? filtered.length;
  const statusLabels =
    live && totals("unknown") > 0
      ? (["valid", "invalid", "untried", "unknown"] as const)
      : (["valid", "invalid", "untried"] as const);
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
    return delta(current, previous);
  }
  function delta(current: number, previous: number) {
    const change = previous ? Math.round(((current - previous) * 1000) / previous) / 10 : current ? 100 : 0;
    return (change > 0 ? "+" : "") + change + "% vs previous period";
  }
  const checked = totals("valid") + totals("invalid");
  const screenshotCount = jobs.filter((job) => job.screenshots.length).length;
  const percent = (n: number, base: number) => ((100 * n) / (base || 1)).toFixed(1) + "%";
  const opened = scopedTargets.map((t) => t.discoveredAt),
    discovered = filtered.map((r) => r.discoveredAt);
  const newTargets = opened.filter((date) => inPeriod(date, range.from, range.until)).length;
  const newRecords =
    metrics?.periods.current ??
    (live ? null : discovered.filter((date) => inPeriod(date, range.from, range.until)).length);
  const techVersions = (name: string, category: string) =>
    scopedTargets.flatMap((t) =>
      t.technologies
        .filter((v) => v.category === category && v.name === name)
        .map((v) => ({ domain: t.domain, version: v.version || "Unspecified", count: v.count })),
    );
  const technologies = new Map<
    string,
    { category: string; name: string; domains: Set<string>; usage: number }
  >();
  const categoryStats = new Map<string, { domains: Set<string>; usage: number }>();
  for (const t of scopedTargets)
    for (const tech of t.technologies) {
      const key = tech.category + "::" + tech.name;
      const entry = technologies.get(key) ?? {
        category: tech.category,
        name: tech.name,
        domains: new Set<string>(),
        usage: 0,
      };
      entry.domains.add(t.domain);
      entry.usage += tech.count || 1;
      technologies.set(key, entry);
      const group = categoryStats.get(tech.category) ?? { domains: new Set<string>(), usage: 0 };
      group.domains.add(t.domain);
      group.usage += tech.count || 1;
      categoryStats.set(tech.category, group);
    }
  const techs = [...technologies.values()].sort(
    (a, b) => b.domains.size - a.domains.size || b.usage - a.usage || a.name.localeCompare(b.name),
  );
  const categories = [...categoryStats].sort(
    ([a, aa], [b, bb]) => bb.domains.size - aa.domains.size || bb.usage - aa.usage || a.localeCompare(b),
  );
  return (
    <Flex vertical gap={16}>
      {live && summary.isError && (
        <Alert
          type="error"
          showIcon
          title="Credential metadata aggregates are unavailable."
          action={<Button onClick={() => void summary.refetch()}>Retry</Button>}
        />
      )}
      <Card size="small">
        <Flex className="grid-filter-bar" wrap="wrap" align="end" gap={12}>
          <div className="grid-filter-field">
            <span className="grid-filter-label">Period</span>
            <Segmented
              className="audit-stages"
              aria-label="Reporting period"
              value={days}
              options={[7, 14, 30, 90].map((value) => ({ value, label: value + "d" }))}
              onChange={(v) =>
                setParams((p) => {
                  p.set("days", String(v));
                  return p;
                })
              }
            />
          </div>
          <div className="grid-filter-field">
            <span className="grid-filter-label">Granularity</span>
            <Segmented
              className="audit-stages"
              aria-label="Granularity"
              value={grouping}
              options={["Daily", "Weekly", "Monthly"]}
              onChange={(v) =>
                setParams((p) => {
                  p.set("group", v);
                  return p;
                })
              }
            />
          </div>
          <label className="grid-filter-field">
            <span className="grid-filter-label">Target</span>
            <AutoComplete
              aria-label="Target"
              value={draftTarget}
              allowClear
              placeholder="Search domain&hellip;"
              options={targets
                .filter((t) => t.domain.includes(draftTarget.toLowerCase()))
                .map((t) => ({ value: t.domain }))}
              onChange={(value) => setTargetDraft({ applied: target, value })}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) applyTarget();
              }}
            />
          </label>
          <Button type="primary" onClick={applyTarget}>
            Apply target filter
          </Button>
          {(days !== 30 || grouping !== "Daily" || target) && (
            <Button
              onClick={() => {
                setTargetDraft(undefined);
                setParams({});
              }}
            >
              Reset filters
            </Button>
          )}
          <Space wrap>
            <Select
              aria-label="Auto-refresh"
              value={seconds}
              options={[0, 15, 30, 60, 300].map((value) => ({
                value,
                label: value ? "Every " + (value === 300 ? "5m" : value + "s") : "Auto: Off",
              }))}
              onChange={setSeconds}
            />
            <Button
              onClick={() => {
                refresh();
                setUpdated(new Date());
                message.success("System overview refreshed.", 4.2);
              }}
            >
              Refresh
            </Button>
            <Typography.Text type="secondary">
              <span
                className="audit-swatch"
                style={{ background: seconds ? token.colorSuccess : token.colorWarning }}
              />
              Updated {updated.toLocaleTimeString()}
            </Typography.Text>
          </Space>
        </Flex>
      </Card>
      <Row gutter={[16, 16]} align="stretch">
        {[
          {
            label: "Total targets",
            value: scopedTargets.length,
            url: targetHref(),
            delta: periodChange(opened),
            sub:
              formatCount(scopedTargets.filter((t) => t.enriched).length) +
              " enriched (" +
              (Math.round(
                (100 * scopedTargets.filter((t) => t.enriched).length) / (scopedTargets.length || 1),
              ) +
                "%") +
              ")",
          },
          {
            label: "Credential records",
            value: live && !metrics ? "\u2014" : recordTotal,
            url: recordHref(""),
            delta: metrics
              ? delta(metrics.periods.current, metrics.periods.previous)
              : live
                ? ""
                : periodChange(discovered),
            sub: formatCount(checked) + " checked / " + formatCount(totals("untried")) + " untried",
          },
          {
            label: "Valid credentials",
            value: live && !metrics ? "\u2014" : totals("valid"),
            url: recordHref("valid"),
            delta: metrics
              ? delta(metrics.periods.valid_current, metrics.periods.valid_previous)
              : live
                ? ""
                : periodChange(valid.map((r) => r.validatedAt)),
            sub:
              live && !metrics ? "Metadata unavailable" : percent(totals("valid"), checked) + " of checked",
          },
          {
            label: "Audits pipeline",
            value: jobs.length,
            url: jobHref(""),
            delta: periodChange(jobs.map((j) => j.createdAt)),
            sub: ["done", "queued", "running"]
              .map((stage) => formatCount(jobs.filter((job) => job.stage === stage).length) + " " + stage)
              .join(" / "),
          },
          {
            label: "Login page URLs",
            value: loginPages.length,
            url: jobHref("done"),
            delta: periodChange(
              loginPages.map((p) => scopedTargets.find((t) => t.domain === p.domain)!.discoveredAt),
            ),
            sub:
              formatCount(screenshotCount) +
              " with screenshots (" +
              percent(screenshotCount, loginPages.length) +
              ")",
          },
          {
            label: "New This Period (" + days + "d)",
            value: newRecords ?? "\u2014",
            url: targetHref(),
            delta: metrics
              ? delta(
                  metrics.periods.current + newTargets,
                  metrics.periods.previous +
                    opened.filter((date) =>
                      inPeriod(date, new Date(start - days * day).toISOString(), range.from),
                    ).length,
                )
              : live
                ? ""
                : periodChange([...opened, ...discovered]),
            sub:
              "+" +
              formatCount(newTargets) +
              " targets" +
              (newRecords === null ? "" : " / +" + formatCount(newRecords) + " records"),
          },
        ].map((k) => (
          <Col key={k.label} xs={24} sm={12} lg={8} xxl={4}>
            <Card size="small" className="overview-stat-card">
              <Statistic
                title={<Link to={k.url}>{k.label}</Link>}
                value={k.value}
                formatter={(value) =>
                  typeof value === "number" ? formatCount(value) : String(value ?? "\u2014")
                }
                prefix={
                  k.label.startsWith("New This Period") && typeof k.value === "number" ? "+" : undefined
                }
              />
              <Typography.Text type="secondary">{k.sub}</Typography.Text>
              {k.delta && (
                <div>
                  <Typography.Text
                    type={
                      k.delta.startsWith("+") ? "success" : k.delta.startsWith("-") ? "danger" : "secondary"
                    }
                  >
                    {k.delta.startsWith("+") ? "\u25b2" : k.delta.startsWith("-") ? "\u25bc" : "\u2014"}{" "}
                    {k.delta}
                  </Typography.Text>
                </div>
              )}
            </Card>
          </Col>
        ))}
      </Row>
      <Row gutter={[16, 16]} align="stretch">
        <Col xs={24} xl={8}>
          <TrendChart
            title="Activity Over Time"
            dates={dates}
            summary={
              buckets.reduce((sum, bucket) => sum + bucket.processed, 0) +
              " records / " +
              buckets.reduce((sum, bucket) => sum + bucket.jobs, 0) +
              " audits"
            }
            series={[
              {
                label: "Records processed",
                href: recordHref("checked", { ...range, dateField: "validated" }),
                color: token.colorPrimary,
                values: buckets.map((b) => ({
                  count: b.processed,
                  url: recordHref("checked", { from: b.from, until: b.until, dateField: "validated" }),
                })),
              },
              {
                label: "Audits processed",
                href: jobHref("", { ...range, dateField: "processed" }),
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
            title="Valid Credential Discovery"
            dates={dates}
            series={[
              {
                label: "Valid credentials found (click to inspect)",
                href: recordHref("valid", { ...range, dateField: "validated" }),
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
            title="Queue Depth Over Time"
            dates={dates}
            stacked
            summary={
              "Now " +
              jobs.filter((job) => job.stage === "queued").length +
              " / Peak " +
              Math.max(0, ...buckets.map((bucket) => bucket.queued))
            }
            series={[
              {
                label: "Queued backlog",
                href: jobHref("queued"),
                color: token.colorWarning,
                values: buckets.map((b) => ({
                  count: b.queued,
                  url: jobHref("", { snapshot: b.until, atStage: "queued" }),
                })),
              },
              {
                label: "Active running",
                href: jobHref("running"),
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
      <Row gutter={[16, 16]} align="stretch">
        <Col xs={24} lg={8}>
          <Card title="Audit Status Breakdown" className="overview-panel-card">
            <StatusDonut
              values={statusLabels.map((s, i) => ({
                status: s,
                value: totals(s),
                url: recordHref(s),
                color: [
                  token.colorSuccess,
                  token.colorError,
                  token.colorTextQuaternary,
                  token.colorTextSecondary,
                ][i],
              }))}
            />
            {statusLabels.map((s) => (
              <Link className="audit-chart-link" key={s} to={recordHref(s)}>
                <Flex justify="space-between">
                  <span>{s}</span>
                  <strong>{totals(s)}</strong>
                </Flex>
                <Progress
                  percent={(100 * totals(s)) / (recordTotal || 1)}
                  showInfo={false}
                  size="small"
                  status={s === "invalid" ? "exception" : s === "valid" ? "success" : "normal"}
                />
              </Link>
            ))}
          </Card>
        </Col>
        <Col xs={24} lg={8}>
          <Card title="Sensitivity Distribution" className="overview-panel-card">
            {loginPages.length === 0 ? (
              <Typography.Text>No login URLs</Typography.Text>
            ) : (
              <div className="audit-sensitivity-strip">
                {["High", "Medium", "Low", "Not detected"].map((level, index) => {
                  const count = loginPages.filter((page) => page.sensitivity === level).length;
                  const share = (100 * count) / loginPages.length;
                  return (
                    count > 0 && (
                      <Link
                        key={level}
                        style={{
                          width: share + "%",
                          background: ["#dc2626", "#b45309", "#0f766e", "#64748b"][index],
                        }}
                        to={targetHref({ sensitivity: level, loginPages: "present" })}
                        aria-label={level + " " + percent(count, loginPages.length)}
                      >
                        {share >= 14 && level}
                      </Link>
                    )
                  );
                })}
              </div>
            )}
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
                    <strong>
                      {count} ({percent(count, loginPages.length)})
                    </strong>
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
          <Card title="Audits by State" className="overview-panel-card">
            {["done", "running", "queued"].map((s) => (
              <Link className="audit-chart-link" key={s} to={jobHref(s)}>
                <Flex justify="space-between">
                  <span>{s}</span>
                  <strong>
                    {jobs.filter((j) => j.stage === s).length} (
                    {percent(jobs.filter((j) => j.stage === s).length, jobs.length)})
                  </strong>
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
      <Card
        title="Latest valid credentials"
        extra={<Link to={recordHref("valid")}>View all valid ({totals("valid")}) &#8599;</Link>}
      >
        <Typography.Text type="secondary">
          Showing {latest.length} of {totals("valid")} valid records
        </Typography.Text>
        <DetailTable
          size="small"
          pagination={false}
          scroll={{ x: 950 }}
          rowKey="id"
          dataSource={latest}
          locale={{ emptyText: "No valid credentials match the current filter." }}
          columns={[
            { title: "Target", render: (_, r) => <TargetLink domain={r.target} /> },
            {
              title: "Login URL",
              dataIndex: "url",
              render: (url: string) => (
                <span className="audit-truncate" title={url}>
                  {url}
                </span>
              ),
            },
            { title: "Sensitivity", dataIndex: "sensitivity" },
            {
              title: "Username",
              render: (_, row) =>
                row.username ? <CopyValue label="Sample username" value={row.username} /> : "\u2014",
            },
            { title: "Password", render: (_, r) => <SamplePassword record={r} /> },
            {
              title: "Screenshots",
              render: (_, r) => <Screenshots job={jobs.find((j) => j.loginPage === r.url)} />,
            },
            {
              title: "Validated At",
              render: (_, r) => auditTimestamp(r.validatedAt ?? r.discoveredAt),
            },
          ]}
        />
      </Card>
      <Row gutter={[16, 16]} align="stretch">
        {(
          [
            ["records", "Top Targets by Credential Records"],
            ["valid", "Top Targets by Valid Credentials"],
            ["pages", "Top Targets by Login Pages"],
          ] as const
        ).map(([key, label]) => {
          const rankSource =
            live && key !== "pages"
              ? ((key === "records" ? metrics?.top_records : metrics?.top_valid) ?? []).map((row) => ({
                  ...row,
                  pages: 0,
                  subdomains: 0,
                }))
              : targetMetrics;
          const ranked = rankSource
            .filter((t) => t[key] > 0)
            .sort(
              (a, b) =>
                b[key] - a[key] ||
                (key === "valid"
                  ? b.valid / (b.checked || 1) - a.valid / (a.checked || 1)
                  : key === "pages"
                    ? b.subdomains - a.subdomains
                    : 0) ||
                a.domain.localeCompare(b.domain),
            )
            .slice(0, 10);
          return (
            <Col key={key} xs={24} xl={8}>
              <Card title={label} className="overview-panel-card">
                {!ranked.length && <span>No matching targets.</span>}
                {ranked.map((row) => (
                  <Link
                    className="audit-chart-link"
                    key={row.domain}
                    to={
                      key === "pages"
                        ? paths.app.targets.path + "/" + encodeURIComponent(row.domain)
                        : recordHref(key === "valid" ? "valid" : "", { target: row.domain })
                    }
                  >
                    <Flex wrap="wrap" justify="space-between" gap={8}>
                      <span>{row.domain}</span>
                      <span>
                        {key === "pages"
                          ? row.pages + " login / " + row.subdomains + " sub"
                          : key === "valid"
                            ? row.valid + " valid / " + row.checked + " checked"
                            : row.records + " records"}
                      </span>
                    </Flex>
                    <Progress size="small" percent={(100 * row[key]) / ranked[0][key]} showInfo={false} />
                  </Link>
                ))}
              </Card>
            </Col>
          );
        })}
      </Row>
      <Card title="Top Technologies by Usage (Grouped by Category)">
        {!techs.length && <Typography.Text>No enriched technologies in current filter.</Typography.Text>}
        <Flex vertical gap={16}>
          {categories.map(([category, info]) => {
            const members = techs.filter((tech) => tech.category === category);
            return (
              <Flex key={category} vertical gap={8}>
                <Link to={targetHref({ category })}>
                  <strong>{category}</strong> &middot; {info.domains.size} targets &middot; {members.length}{" "}
                  tech
                </Link>
                <Space wrap>
                  {members.map((tech) => {
                    const rows = techVersions(tech.name, category);
                    const versions = [...new Set(rows.map((row) => row.version))]
                      .map((version) => {
                        const matches = rows.filter((row) => row.version === version);
                        return {
                          version,
                          targets: new Set(matches.map((row) => row.domain)).size,
                          usage: matches.reduce((sum, row) => sum + row.count, 0),
                        };
                      })
                      .sort(
                        (a, b) =>
                          b.targets - a.targets || b.usage - a.usage || b.version.localeCompare(a.version),
                      );
                    return (
                      <Detail
                        key={tech.name}
                        label={
                          <span title={tech.domains.size + " targets, " + versions.length + " versions"}>
                            {tech.name} ({tech.domains.size})
                          </span>
                        }
                        title={tech.name}
                      >
                        <Tag>{category}</Tag>
                        <Typography.Paragraph>
                          Version distribution sorted by target count &middot; {tech.domains.size} targets
                          &middot; &times;{tech.usage} detections
                        </Typography.Paragraph>
                        <Flex vertical gap={12} className="audit-queue-tree">
                          {versions.map((version, index) => (
                            <Flex key={version.version} vertical gap={4}>
                              <Typography.Text strong>
                                {index + 1}.{" "}
                                {version.version === "Unspecified" ? "Version not detected" : version.version}
                              </Typography.Text>
                              <Typography.Text type="secondary">
                                {version.targets} targets &middot; &times;{version.usage} detections
                              </Typography.Text>
                              <Progress
                                size="small"
                                percent={Math.round((100 * version.targets) / tech.domains.size)}
                              />
                              <Link
                                to={targetHref({ category, technology: tech.name, version: version.version })}
                              >
                                Filter Targets &#8599;
                              </Link>
                            </Flex>
                          ))}
                        </Flex>
                        <Link to={targetHref({ category, technology: tech.name })}>
                          Go to Target List ({tech.domains.size} targets) &#8599;
                        </Link>
                      </Detail>
                    );
                  })}
                </Space>
              </Flex>
            );
          })}
        </Flex>
      </Card>
    </Flex>
  );
}
