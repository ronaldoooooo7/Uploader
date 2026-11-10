import { Outlet } from "react-router-dom";

import { ErrorBoundary } from "@/components/errors/error-boundary";
import { MainErrorFallback } from "@/components/errors/main-error-fallback";
import { AppLayout } from "@/components/layouts/app-layout";
import { ProtectedRoute } from "@/lib/protected-route";

export function AppRoot() {
  return (
    <ProtectedRoute>
      <AppLayout>
        <ErrorBoundary fallback={(reset) => <MainErrorFallback onReset={reset} />}>
          <Outlet />
        </ErrorBoundary>
      </AppLayout>
    </ProtectedRoute>
  );
}
