import { createBrowserRouter, RouterProvider } from "react-router-dom";

import { paths } from "@/config/paths";
import { ProtectedRoute } from "@/lib/protected-route";

import { PasswordRoute } from "./routes/auth/password";
import { UsersRoute } from "./routes/app/users";
import { LoginRoute } from "./routes/auth/login";
import { AppRoot } from "./routes/app/root";
import { ElasticRoute } from "./routes/app/elastic";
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
        { path: paths.app.users.path, element: <UsersRoute /> },
        { path: paths.app.profile.path, element: <ProfileRoute /> },
        { path: paths.app.offlineTechnology.path, element: <OfflineTechnologyRoute /> },
        { index: true, element: <UploadsRoute /> },
        { path: paths.app.elastic.path, element: <ElasticRoute /> },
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
