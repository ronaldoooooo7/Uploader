import { Card, Flex, Typography } from "antd";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";

import { paths } from "@/config/paths";
import { LoginForm } from "@/features/auth/components/login-form";
import { useUser } from "@/lib/auth";

export function LoginRoute() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const redirectTo = params.get("redirectTo") || paths.app.uploads.getHref();
  const user = useUser();

  if (user.data) return <Navigate to={redirectTo} replace />;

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
          <LoginForm onSuccess={() => navigate(redirectTo, { replace: true })} />
        </Card>
      </main>
    </Flex>
  );
}
