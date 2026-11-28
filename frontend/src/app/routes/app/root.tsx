import { lazy, Suspense } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";

import { ErrorBoundary } from "@/components/errors/error-boundary";
import { MainErrorFallback } from "@/components/errors/main-error-fallback";
import { AppLayout } from "@/components/layouts/app-layout";
import { ProtectedRoute } from "@/lib/protected-route";
import { paths } from "@/config/paths";
import { useUser } from "@/lib/auth";
import { consoleOptions } from "@/features/audit/api/get-console";

const QuickProfiles = lazy(() =>
  import("@/features/audit/audit-dialogs").then((m) => ({ default: m.QuickProfiles })),
);

export function AppRoot() {
  return (
    <ProtectedRoute>
      <AuthenticatedWorkspace />
    </ProtectedRoute>
  );
}

function AuthenticatedWorkspace() {
  const { pathname } = useLocation();
  const user = useUser().data;
  const options = consoleOptions(user?.id);
  const inAudit = pathname === paths.app.audit.path || pathname.startsWith(paths.app.audit.path + "/");
  const { data } = useQuery({ ...options, enabled: options.enabled && inAudit });
  return (
    <AppLayout
      auditNavigation={
        inAudit && data
          ? {
              targets: data.counts?.targets ?? data.targets.length,
              records: data.counts?.records ?? (data.source === "sample" ? data.records.length : undefined),
              jobs: data.counts?.jobs ?? data.audits.length,
              running: data.counts
                ? (data.counts.stages.running ?? 0)
                : data.audits.filter((job) => job.stage === "running").length,
              queued: data.counts
                ? (data.counts.stages.queued ?? 0)
                : data.audits.filter((job) => job.stage === "queued").length,
            }
          : undefined
      }
      auditShortcuts={
        <Suspense fallback={null}>
          <QuickProfiles />
        </Suspense>
      }
    >
      <ErrorBoundary fallback={(reset) => <MainErrorFallback onReset={reset} />}>
        <Outlet />
      </ErrorBoundary>
    </AppLayout>
  );
}
