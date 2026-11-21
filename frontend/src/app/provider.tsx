import { QueryClientProvider } from "@tanstack/react-query";
import { App as AntApp, ConfigProvider } from "antd";
import enUS from "antd/locale/en_US";
import { useState, type ReactNode } from "react";

import { ErrorBoundary } from "@/components/errors/error-boundary";
import { MainErrorFallback } from "@/components/errors/main-error-fallback";
import { appTheme } from "@/components/ui/app-theme";
import "@/components/ui/app-styles.css";
import { createQueryClient } from "@/lib/react-query";

export function AppProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  return (
    <ConfigProvider locale={enUS} direction="ltr" theme={appTheme}>
      <AntApp>
        <ErrorBoundary fallback={(reset) => <MainErrorFallback onReset={reset} />}>
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        </ErrorBoundary>
      </AntApp>
    </ConfigProvider>
  );
}
