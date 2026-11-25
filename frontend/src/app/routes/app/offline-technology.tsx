import { TechnologyProperties } from "@/features/offline-technology/components/technology-properties";

import { Navigate } from "react-router-dom";
import { paths } from "@/config/paths";
import { useUser } from "@/lib/auth";

export function OfflineTechnologyRoute() {
  return useUser().data?.is_superuser ? (
    <TechnologyProperties />
  ) : (
    <Navigate to={paths.app.uploads.path} replace />
  );
}
