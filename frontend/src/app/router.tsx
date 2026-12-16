import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { useEffect } from "react";

import { paths } from "@/config/paths";
import { ProtectedRoute } from "@/lib/protected-route";

import { PasswordRoute } from "./routes/auth/password";
import { UsersRoute } from "./routes/app/users";
import { LoginRoute } from "./routes/auth/login";
import { AppRoot } from "./routes/app/root";
import { OfflineTechnologyRoute } from "./routes/app/offline-technology";
import { ProfileRoute } from "./routes/app/profile";
import { UploadsRoute } from "./routes/app/uploads";
import { NotFoundRoute } from "./routes/not-found";

const createAppRouter = () =>
  createBrowserRouter([
    { path: paths.auth.password.path, element: <PasswordRoute /> },
    { path: paths.auth.login.path, element: <LoginRoute /> },
    {
      path: paths.app.uploads.path,
      element: <AppRoot />,
      children: [
        ...(
          [
            [paths.app.audit.path, "OverviewRoute"],
            [paths.app.targets.path, "TargetsRoute"],
            [paths.app.records.path, "RecordsRoute"],
            [paths.app.audits.path, "MonitorRoute"],
            [paths.app.audits.path + "/:jobId", "AuditJobDetailRoute"],
            [paths.app.targets.path + "/:domain", "TargetProfileRoute"],
          ] as const
        ).map(([path, route]) => ({
          path,
          lazy: async () => ({ Component: (await import("./routes/app/audit-console"))[route] }),
        })),
        { path: paths.app.users.path, element: <UsersRoute /> },
        { path: paths.app.profile.path, element: <ProfileRoute /> },
        { path: paths.app.offlineTechnology.path, element: <OfflineTechnologyRoute /> },
        { index: true, element: <UploadsRoute /> },
      ],
    },
    {
      path: "*",
      element: (
        <ProtectedRoute>
          <NotFoundRoute />
        </ProtectedRoute>
      ),
    },
  ]);

const router = createAppRouter();

export function AppRouter() {
  useEffect(() => {
    const redirectAuditHash = () => {
      const [view, search] = window.location.hash.slice(1).split(/\?(.*)/s, 2);
      const route =
        {
          overview: paths.app.audit.path,
          targets: paths.app.targets.path,
          records: paths.app.records.path,
          audits: paths.app.audits.path,
        }[view] ?? (view.startsWith("target/") ? paths.app.targets.path + "/" + view.slice(7) : null);
      if (route) void router.navigate(route + (search ? "?" + search : ""), { replace: true });
      else if (
        view &&
        window.location.pathname.startsWith(paths.app.audit.path) &&
        view !== "main-content" &&
        !document.getElementById(view)
      )
        void router.navigate(paths.app.targets.path, { replace: true });
    };
    redirectAuditHash();
    window.addEventListener("hashchange", redirectAuditHash);
    return () => window.removeEventListener("hashchange", redirectAuditHash);
  }, []);
  return <RouterProvider router={router} />;
}
