import { PlusOutlined } from "@ant-design/icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Card, Form, Input, Modal, Space, Tag, Typography } from "antd";
import type { TableProps } from "antd";
import { useState } from "react";

import { DataGrid, GridFilterBar } from "@/components/ui/data-grid";
import { describeError } from "@/lib/api-error";
import { useUser } from "@/lib/auth";
import {
  DEFAULT_GRID_ORDERING,
  gridFilterParams,
  readGridFilters,
  useGridDraft,
  useGridQuery,
} from "@/lib/use-grid-query";
import type { User } from "@/types/api";
import { formatDate } from "@/utils/format";

import { createUser, setUserStatus, useUsers, usersKey } from "../api/get-users";

import { UserRemovalDialog } from "./user-removal-dialog";

const states = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
];

export function UsersTable() {
  const grid = useGridQuery();
  const { data: currentUser } = useUser();
  const users = useUsers(grid.params);
  const queryClient = useQueryClient();
  const { modal } = App.useApp();
  const [open, setOpen] = useState(false);
  const [removal, setRemoval] = useState<{ user: User; action: "Delete" | "Deactivate" } | null>(null);
  const applied = readGridFilters(grid.params, states);
  const [draft, setDraft] = useGridDraft(applied);
  const [form] = Form.useForm<{ username?: string; email?: string }>();
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: usersKey });
    await queryClient.invalidateQueries({ queryKey: ["uploads"] });
    await queryClient.invalidateQueries({ queryKey: ["stats"] });
  };
  const create = useMutation({ mutationFn: createUser, onSuccess: refresh, gcTime: 0 });

  const confirmStatus = (user: User) => {
    if (user.is_active) {
      setRemoval({ user, action: "Deactivate" });
      return;
    }

    modal.confirm({
      title: `Activate ${user.username}?`,
      okText: "Activate",
      async onOk() {
        try {
          await setUserStatus(user);
          await refresh();
        } catch (error) {
          modal.error({ title: describeError(error) });
        }
      },
    });
  };

  const columns: TableProps<User>["columns"] = [
    {
      title: "Username",
      key: "name",
      dataIndex: "username",
      sorter: true,
      width: 180,
      sortOrder: grid.sortOrderFor("name"),
    },
    {
      title: "Email",
      key: "email",
      dataIndex: "email",
      sorter: true,
      width: 230,
      sortOrder: grid.sortOrderFor("email"),
      render: (email: string) => email || "-",
    },
    {
      title: "Role",
      key: "role",
      sorter: true,
      width: 125,
      sortOrder: grid.sortOrderFor("role"),
      render: (_, user) => (user.is_superuser ? "Administrator" : "User"),
    },
    {
      title: "Status",
      key: "state",
      sorter: true,
      width: 160,
      sortOrder: grid.sortOrderFor("state"),
      render: (_, user) => (
        <Tag color={user.is_active ? "green" : undefined}>{user.is_active ? "Active" : "Inactive"}</Tag>
      ),
    },
    {
      title: "Created",
      key: "started",
      dataIndex: "date_joined",
      sorter: true,
      width: 180,
      sortOrder: grid.sortOrderFor("started"),
      sortDirections: ["descend", "ascend"],
      render: formatDate,
    },
    {
      title: "Last login",
      key: "last_login",
      dataIndex: "last_login",
      sorter: true,
      width: 180,
      sortOrder: grid.sortOrderFor("last_login"),
      render: formatDate,
    },
    {
      title: "Actions",
      key: "actions",
      width: 220,
      render: (_, user) =>
        user.id !== currentUser?.id && (
          <Space>
            <Button size="small" onClick={() => confirmStatus(user)}>
              {user.is_active ? "Deactivate" : "Activate"}
            </Button>
            <Button size="small" danger onClick={() => setRemoval({ user, action: "Delete" })}>
              Delete
            </Button>
          </Space>
        ),
    },
  ];

  const close = () => {
    setOpen(false);
    form.resetFields();
    create.reset();
  };

  return (
    <Card
      title="Users"
      extra={
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>
          Create user
        </Button>
      }
    >
      <div style={{ marginBottom: 16 }}>
        <GridFilterBar
          draft={draft}
          onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
          stateLabel="Status"
          states={states}
          active={Boolean(
            applied.name ||
            applied.states.length ||
            applied.startedAfter ||
            applied.startedBefore ||
            grid.ordering !== DEFAULT_GRID_ORDERING,
          )}
          onApply={() => grid.apply(gridFilterParams(draft))}
          onReset={() => {
            grid.reset();
            setDraft(() => readGridFilters(new URLSearchParams(), states));
          }}
        />
      </div>
      {users.error && (
        <Alert type="error" showIcon title={describeError(users.error)} style={{ marginBottom: 16 }} />
      )}
      <DataGrid
        grid={grid}
        columns={columns}
        rows={users.data?.results ?? []}
        total={users.data?.count ?? 0}
        loading={users.isPending}
        itemLabel="users"
        width={1275}
      />
      {removal && <UserRemovalDialog {...removal} onClose={() => setRemoval(null)} onDone={refresh} />}
      <Modal
        title={create.data ? "Temporary credentials" : "Create user"}
        open={open}
        onCancel={close}
        closable={!create.isPending}
        mask={{ closable: !create.isPending }}
        footer={
          create.data ? (
            <Button type="primary" onClick={close}>
              Done
            </Button>
          ) : (
            [
              <Button key="cancel" disabled={create.isPending} onClick={close}>
                Cancel
              </Button>,
              <Button key="create" type="primary" loading={create.isPending} onClick={() => form.submit()}>
                Create user
              </Button>,
            ]
          )
        }
      >
        {create.data ? (
          <Space direction="vertical">
            <Typography.Text>Copy these credentials before closing.</Typography.Text>
            <div>
              Username{" "}
              <Typography.Text copyable code>
                {create.data.user.username}
              </Typography.Text>
            </div>
            <div>
              Password{" "}
              <Typography.Text copyable code>
                {create.data.password}
              </Typography.Text>
            </div>
          </Space>
        ) : (
          <Form form={form} layout="vertical" onFinish={(values) => create.mutate(values)}>
            {create.error && <Alert type="error" title={describeError(create.error)} showIcon />}
            <Form.Item label="Username" name="username" extra="Leave blank to generate a username.">
              <Input autoComplete="off" maxLength={150} />
            </Form.Item>
            <Form.Item label="Email" name="email" rules={[{ type: "email" }]}>
              <Input type="email" />
            </Form.Item>
          </Form>
        )}
      </Modal>
    </Card>
  );
}
