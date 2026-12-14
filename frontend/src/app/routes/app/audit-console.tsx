import { Alert, Button, Spin, Tag, Typography } from "antd";
import { useEffect, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";

import { paths } from "@/config/paths";
import { AuditOverview } from "@/features/audit/audit-overview";
import { JobList, RecordList, TargetList, TargetProfile } from "@/features/audit/audit-tables";
import { useAuditSample } from "@/features/audit/use-audit-sample";

function SampleView({ children, subtitle }: { children: ReactNode; subtitle?: string }) {
  const { data, isPending, isError, refresh } = useAuditSample();
  useEffect(() => {
    const previous = document.title;
    document.title = "Target, Credential & Audit Management Console";
    return () => {
      document.title = previous;
    };
  }, []);
  if (isPending) return <Spin aria-label="Loading audit data" />;
  if (isError)
    return (
      <Alert
        type="error"
        title="Could not load audit data"
        action={<Button onClick={refresh}>Retry</Button>}
      />
    );
  return (
    <section>
      {subtitle && <Typography.Paragraph type="secondary">{subtitle}</Typography.Paragraph>}
      <Tag style={{ marginBottom: 12 }}>{data.source === "sample" ? "Sample data" : "Elastic metadata"}</Tag>
      {children}
    </section>
  );
}
export function OverviewRoute() {
  return (
    <SampleView subtitle="Live operational monitoring across targets, credentials, and audits. Select any metric, chart, or row to drill through.">
      <AuditOverview />
    </SampleView>
  );
}
export function TargetsRoute() {
  return (
    <section>
      <TargetList />
    </section>
  );
}
export function RecordsRoute() {
  const { data, isPending, isError } = useAuditSample();
  useEffect(() => {
    const previous = document.title;
    document.title = "Target, Credential & Audit Management Console";
    return () => {
      document.title = previous;
    };
  }, []);
  return (
    <section>
      <Typography.Paragraph type="secondary">
        Browse credential records with audit status filtering, column controls, and manual or visual logical
        queries.
      </Typography.Paragraph>
      {!isPending && !isError && (
        <Tag style={{ marginBottom: 12 }}>
          {data.source === "sample" ? "Sample data" : "Elastic metadata"}
        </Tag>
      )}
      <RecordList />
    </section>
  );
}
export function MonitorRoute() {
  return (
    <SampleView subtitle="Keyed by login page URL. Select any counter to drill down or select screenshots to inspect successful logins.">
      <JobList />
    </SampleView>
  );
}
export function TargetProfileRoute() {
  const { domain = "" } = useParams();
  return (
    <SampleView>
      <nav aria-label="Target breadcrumb">
        <Link to={paths.app.targets.path}>Targets</Link> / {domain}
      </nav>
      <TargetProfile key={domain} domain={domain} />
    </SampleView>
  );
}
