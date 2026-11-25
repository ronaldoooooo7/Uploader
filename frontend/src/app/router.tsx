import { createBrowserRouter, RouterProvider } from "react-router-dom";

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
  return <RouterProvider router={router} />;
}
