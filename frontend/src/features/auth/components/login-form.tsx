import { LockOutlined, UserOutlined } from "@ant-design/icons";
import { Alert, Button, Form, Input } from "antd";

import { ApiError } from "@/lib/api-error";
import { useLogin } from "@/lib/auth";

interface LoginValues {
  username: string;
  password: string;
}

function loginErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) return "Wrong username or password.";
  return error instanceof Error ? error.message : "Login failed.";
}

export function LoginForm({ onSuccess }: { onSuccess: () => void }) {
  const login = useLogin();

  return (
    <>
      {login.error && (
        <Alert
          type="error"
          title={loginErrorMessage(login.error)}
          showIcon
          style={{ marginBottom: 16 }}
          role="alert"
        />
      )}
      <Form<LoginValues>
        layout="vertical"
        requiredMark={false}
        onFinish={(values) => login.mutate(values, { onSuccess })}
      >
        <Form.Item
          name="username"
          label="Username"
          rules={[{ required: true, message: "Enter your username" }]}
        >
          <Input prefix={<UserOutlined aria-hidden />} autoComplete="username" autoFocus />
        </Form.Item>
        <Form.Item
          name="password"
          label="Password"
          rules={[{ required: true, message: "Enter your password" }]}
        >
          <Input.Password prefix={<LockOutlined aria-hidden />} autoComplete="current-password" />
        </Form.Item>
        <Button type="primary" htmlType="submit" block loading={login.isPending}>
          Log in
        </Button>
      </Form>
    </>
  );
}
