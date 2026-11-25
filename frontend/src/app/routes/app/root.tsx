import { lazy, Suspense } from "react";
import { Outlet } from "react-router-dom";

import { ErrorBoundary } from "@/components/errors/error-boundary";
import { MainErrorFallback } from "@/components/errors/main-error-fallback";
import { AppLayout } from "@/components/layouts/app-layout";
import { ProtectedRoute } from "@/lib/protected-route";

const QuickProfiles = lazy(() =>
  import("@/features/audit/audit-dialogs").then((m) => ({ default: m.QuickProfiles })),
);

export function AppRoot() {
  return (
    <ProtectedRoute>
      <AppLayout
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
    </ProtectedRoute>
  );
}
