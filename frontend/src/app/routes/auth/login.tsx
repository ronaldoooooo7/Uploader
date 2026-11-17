import { Alert, Card, Flex, Typography } from "antd";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { paths } from "@/config/paths";
import { LoginForm } from "@/features/auth/components/login-form";
import { useUser } from "@/lib/auth";

export function LoginRoute() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requested = params.get("redirectTo");
  const redirectTo =
    requested?.startsWith("/") && !requested.startsWith("//") && !requested.includes("\\")
      ? requested
      : paths.app.uploads.getHref();
  const location = useLocation();
  const user = useUser();

  if (user.data)
    return <Navigate to={user.data.force_password_change ? paths.auth.password.path : redirectTo} replace />;

  return (
    <Flex justify="center" align="center" style={{ minHeight: "100vh", background: "#f0f2f5" }}>
      <main>
        <Card style={{ width: 360 }}>
          <Typography.Title level={3} style={{ textAlign: "center" }}>
            Uploader
          </Typography.Title>
          <Typography.Paragraph type="secondary" style={{ textAlign: "center" }}>
            Sign in to continue
          </Typography.Paragraph>
          {location.state?.passwordChanged && (
            <Alert type="success" title="Password updated. Sign in again." showIcon />
          )}
          <LoginForm onSuccess={() => navigate(redirectTo, { replace: true })} />
        </Card>
      </main>
    </Flex>
  );
}
