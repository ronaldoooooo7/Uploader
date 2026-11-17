import { Navigate } from "react-router-dom";

import { paths } from "@/config/paths";
import { UsersTable } from "@/features/users/components/users-table";
import { useUser } from "@/lib/auth";

export function UsersRoute() {
  const { data: user } = useUser();
  return user?.is_superuser ? <UsersTable /> : <Navigate to={paths.app.uploads.path} replace />;
}
