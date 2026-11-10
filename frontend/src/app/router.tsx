import { createBrowserRouter, RouterProvider } from "react-router-dom";

import { paths } from "@/config/paths";

import { LoginRoute } from "./routes/auth/login";
import { AppRoot } from "./routes/app/root";
import { ElasticRoute } from "./routes/app/elastic";
import { UploadsRoute } from "./routes/app/uploads";
import { NotFoundRoute } from "./routes/not-found";

const createAppRouter = () =>
  createBrowserRouter([
    { path: paths.auth.login.path, element: <LoginRoute /> },
    {
      path: paths.app.uploads.path,
      element: <AppRoot />,
      children: [
        { index: true, element: <UploadsRoute /> },
        { path: paths.app.elastic.path, element: <ElasticRoute /> },
      ],
    },
    { path: "*", element: <NotFoundRoute /> },
  ]);

const router = createAppRouter();

export function AppRouter() {
  return <RouterProvider router={router} />;
}
