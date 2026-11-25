import { Tag } from "antd";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";

import { paths } from "@/config/paths";
import { AuditOverview } from "@/features/audit/audit-overview";
import { JobList, RecordList, TargetList, TargetProfile } from "@/features/audit/audit-tables";

export { AuditOverview as OverviewRoute };
function SampleView({ children }: { children: ReactNode }) {
  return (
    <section>
      <Tag style={{ marginBottom: 12 }}>Sample data</Tag>
      {children}
    </section>
  );
}
export function TargetsRoute() {
  return (
    <SampleView>
      <TargetList />
    </SampleView>
  );
}
export function RecordsRoute() {
  return (
    <SampleView>
      <RecordList />
    </SampleView>
  );
}
export function MonitorRoute() {
  return (
    <SampleView>
      <JobList />
    </SampleView>
  );
}
export function TargetProfileRoute() {
  const { domain = "" } = useParams();
  return (
    <SampleView>
      <nav aria-label="Target breadcrumb">
        <Link to={paths.app.targets.path}>Target List</Link> / {domain}
      </nav>
      <TargetProfile key={domain} domain={domain} />
    </SampleView>
  );
}
