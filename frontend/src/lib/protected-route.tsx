import { useQueryClient } from "@tanstack/react-query";
import { Button, Flex, Result, Spin } from "antd";
import { useEffect, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";

import { paths } from "@/config/paths";

import { onLoggedOut } from "./api-client";
import { clearUserSession, useUser } from "./auth";

/** Shows its children only to a logged-in user; a server problem does not log the user out. */
export function ProtectedRoute({ children }: { children: ReactNode }) {
  const user = useUser();
  const queryClient = useQueryClient();
  const location = useLocation();

  useEffect(() => onLoggedOut(() => clearUserSession(queryClient)), [queryClient]);

  if (user.isPending) {
    return (
      <Flex justify="center" align="center" style={{ minHeight: "100vh" }}>
        <Spin size="large" aria-label="Loading" />
      </Flex>
    );
  }
  if (user.isError) {
    return (
      <Flex justify="center" align="center" style={{ minHeight: "100vh" }}>
        <Result
          status="warning"
          title="The server cannot be reached"
          subTitle={user.error.message}
          extra={
            <Button type="primary" onClick={() => void user.refetch()}>
              Try again
            </Button>
          }
        />
      </Flex>
    );
  }
  if (!user.data) {
    const redirectTo =
      location.pathname === paths.auth.password.path ? undefined : location.pathname + location.search;
    return <Navigate to={paths.auth.login.getHref(redirectTo)} replace />;
  }
  if (user.data.force_password_change && location.pathname !== paths.auth.password.path) {
    return <Navigate to={paths.auth.password.path} replace />;
  }
  return children;
}
