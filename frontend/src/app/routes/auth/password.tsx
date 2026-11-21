import { useMutation } from "@tanstack/react-query";
import { Alert, Button, Card, Flex, Form, Input, Typography } from "antd";
import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";

import { paths } from "@/config/paths";
import { api } from "@/lib/api-client";
import { describeError } from "@/lib/api-error";
import { useLogout, useUser } from "@/lib/auth";
import { ProtectedRoute } from "@/lib/protected-route";

function PasswordForm({ onChanged }: { onChanged: () => void }) {
  const user = useUser();
  const logout = useLogout();
  const navigate = useNavigate();
  const change = useMutation({
    mutationFn: async (values: { current_password: string; password: string }) => {
      await api.post("/auth/password/", {
        current_password: values.current_password,
        password: values.password,
      });
    },
    onSuccess: onChanged,
  });

  return (
    <Flex justify="center" align="center" className="auth-page">
      <main>
        <Card style={{ width: "min(420px, 95vw)" }}>
          <Typography.Title level={3}>Change password</Typography.Title>
          {user.data?.force_password_change && (
            <Typography.Paragraph>Set a new password to continue.</Typography.Paragraph>
          )}
          {change.error && <Alert title={describeError(change.error)} type="error" showIcon />}
          <Form layout="vertical" onFinish={(values) => change.mutate(values)}>
            <Form.Item label="Current password" name="current_password" rules={[{ required: true }]}>
              <Input.Password autoComplete="current-password" />
            </Form.Item>
            <Form.Item label="New password" name="password" rules={[{ required: true }]}>
              <Input.Password autoComplete="new-password" />
            </Form.Item>
            <Form.Item
              label="Confirm new password"
              name="confirmation"
              dependencies={["password"]}
              rules={[
                { required: true },
                ({ getFieldValue }) => ({
                  validator: (_, value) =>
                    !value || value === getFieldValue("password")
                      ? Promise.resolve()
                      : Promise.reject(new Error("Passwords must match.")),
                }),
              ]}
            >
              <Input.Password autoComplete="new-password" />
            </Form.Item>
            <Button type="primary" htmlType="submit" loading={change.isPending}>
              Change password
            </Button>
            <Button
              type="link"
              onClick={() => {
                if (user.data?.force_password_change) logout();
                else navigate(paths.app.profile.path);
              }}
            >
              {user.data?.force_password_change ? "Log out" : "Cancel"}
            </Button>
          </Form>
        </Card>
      </main>
    </Flex>
  );
}

export function PasswordRoute() {
  const [changed, setChanged] = useState(false);
  const logout = useLogout();
  if (changed) {
    return <Navigate to={paths.auth.login.path} replace state={{ passwordChanged: true }} />;
  }
  return (
    <ProtectedRoute>
      <PasswordForm
        onChanged={() => {
          setChanged(true);
          logout();
        }}
      />
    </ProtectedRoute>
  );
}
