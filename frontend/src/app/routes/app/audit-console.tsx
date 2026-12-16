import { Alert, Button, Spin, Tag, Typography } from "antd";
import { useEffect, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";

import { paths } from "@/config/paths";
import { AuditOverview } from "@/features/audit/audit-overview";
import {
  AuditJobDetail,
  JobList,
  RecordList,
  TargetList,
  TargetProfile,
} from "@/features/audit/audit-tables";
import { useAuditConsole } from "@/features/audit/use-audit-console";

function ConsoleView({
  children,
  subtitle,
  showMetadataTag = true,
}: {
  children: ReactNode;
  subtitle?: string;
  showMetadataTag?: boolean;
}) {
  const { isPending, isError, refresh } = useAuditConsole();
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
      {showMetadataTag && <Tag style={{ marginBottom: 12 }}>Elastic metadata</Tag>}
      {children}
    </section>
  );
}
export function OverviewRoute() {
  return (
    <ConsoleView subtitle="Live operational monitoring across targets, credentials, and audits. Select any metric, chart, or row to drill through.">
      <AuditOverview />
    </ConsoleView>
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
      <Tag style={{ marginBottom: 12 }}>Elastic metadata</Tag>
      <RecordList />
    </section>
  );
}
export function MonitorRoute() {
  return (
    <ConsoleView showMetadataTag={false}>
      <JobList />
    </ConsoleView>
  );
}
export function AuditJobDetailRoute() {
  const { jobId = "" } = useParams();
  return (
    <ConsoleView showMetadataTag={false}>
      <nav aria-label="Audit job breadcrumb">
        <Link to={paths.app.audits.path}>Audit Monitor</Link> / {jobId}
      </nav>
      <AuditJobDetail key={jobId} jobId={jobId} />
    </ConsoleView>
  );
}
export function TargetProfileRoute() {
  const { domain = "" } = useParams();
  return (
    <ConsoleView>
      <nav aria-label="Target breadcrumb">
        <Link to={paths.app.targets.path}>Targets</Link> / {domain}
      </nav>
      <TargetProfile key={domain} domain={domain} />
    </ConsoleView>
  );
}
