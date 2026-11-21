import { EditOutlined, KeyOutlined, LockOutlined, MailOutlined, UserOutlined } from "@ant-design/icons";
import { Alert, App, Avatar, Button, Card, Flex, Form, Input, Typography } from "antd";
import { useState } from "react";
import { Link } from "react-router-dom";

import { paths } from "@/config/paths";
import { describeError } from "@/lib/api-error";
import { useUpdateEmail, useUser } from "@/lib/auth";

export function ProfileRoute() {
  const { data: user } = useUser();
  const { message } = App.useApp();
  const [editingEmail, setEditingEmail] = useState(false);
  const update = useUpdateEmail();

  if (!user) return null;
  const email = user.email;

  function cancelEdit() {
    update.reset();
    setEditingEmail(false);
  }

  return (
    <section style={{ width: "100%", maxWidth: 720, margin: "24px auto" }}>
      <Flex vertical gap={20}>
        <Flex align="center" gap={18}>
          <Avatar
            size={56}
            icon={<UserOutlined />}
            style={{ background: "#eff6ff", color: "#2563eb", flexShrink: 0 }}
          />
          <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
            <Typography.Title level={2} style={{ margin: 0 }}>
              Profile
            </Typography.Title>
            <Typography.Text type="secondary">{user.username}</Typography.Text>
          </div>
        </Flex>

        <Card
          title={
            <Flex gap={10} align="center">
              <MailOutlined /> Email address
            </Flex>
          }
        >
          {editingEmail ? (
            <Form<{ email: string }>
              layout="vertical"
              initialValues={{ email }}
              onFinish={({ email: edited }) => {
                const next = edited.trim();
                if (next === email) {
                  cancelEdit();
                  return;
                }
                update.mutate(next, {
                  onSuccess: () => {
                    setEditingEmail(false);
                    void message.success("Email address updated");
                  },
                });
              }}
            >
              {update.isError && (
                <Alert
                  type="error"
                  showIcon
                  title={describeError(update.error)}
                  style={{ marginBottom: 16 }}
                />
              )}
              <Form.Item
                name="email"
                label="Email"
                rules={[{ type: "email", transform: (value: string) => value?.trim() }]}
              >
                <Input
                  autoFocus
                  autoComplete="email"
                  type="email"
                  maxLength={254}
                  disabled={update.isPending}
                />
              </Form.Item>
              <Flex wrap="wrap" gap={8}>
                <Button type="primary" htmlType="submit" loading={update.isPending}>
                  Save email
                </Button>
                <Button onClick={cancelEdit} disabled={update.isPending}>
                  Cancel
                </Button>
              </Flex>
            </Form>
          ) : (
            <Flex justify="space-between" align="center" wrap="wrap" gap={12}>
              <Typography.Text type={email ? undefined : "secondary"} style={{ overflowWrap: "anywhere" }}>
                {email || "No email address"}
              </Typography.Text>
              <Button icon={<EditOutlined />} onClick={() => setEditingEmail(true)}>
                {email ? "Edit email" : "Add email"}
              </Button>
            </Flex>
          )}
        </Card>

        <Card
          title={
            <Flex align="center" gap={10}>
              <LockOutlined /> Security
            </Flex>
          }
        >
          <Link to={paths.auth.password.path}>
            <KeyOutlined /> Change password
          </Link>
        </Card>
      </Flex>
    </section>
  );
}
