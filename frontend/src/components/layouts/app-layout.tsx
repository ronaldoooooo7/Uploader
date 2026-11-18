import {
  ApiOutlined,
  CloudUploadOutlined,
  DatabaseOutlined,
  LogoutOutlined,
  TagsOutlined,
  TeamOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { Button, Layout, Menu, Typography } from "antd";
import type { ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";

import { paths } from "@/config/paths";
import { useLogout, useUser } from "@/lib/auth";

const HEADER_TEXT = { color: "rgba(255,255,255,0.85)" } as const;

export function AppLayout({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useUser();
  const logout = useLogout();

  const selected = location.pathname;

  return (
    <Layout style={{ minHeight: "100vh" }}>
      <Layout.Header style={{ display: "flex", alignItems: "center", gap: 24 }}>
        <Typography.Title level={4} style={{ color: "#fff", margin: 0, whiteSpace: "nowrap" }}>
          Uploader
        </Typography.Title>
        <nav aria-label="Main" style={{ flex: 1, minWidth: 0 }}>
          <Menu
            theme="dark"
            mode="horizontal"
            selectedKeys={[selected]}
            onClick={({ key }) => navigate(key)}
            items={[
              { key: paths.app.uploads.path, icon: <CloudUploadOutlined />, label: "Upload History" },
              { key: paths.app.elastic.path, icon: <DatabaseOutlined />, label: "Elastic Data" },
              {
                key: paths.app.offlineTechnology.path,
                icon: <TagsOutlined />,
                label: "Offline technology property",
              },
              ...(user.data?.is_superuser
                ? [{ key: paths.app.users.path, icon: <TeamOutlined />, label: "Users" }]
                : []),
            ]}
          />
        </nav>
        <Button
          type="link"
          href={paths.apiDocs.getHref()}
          target="_blank"
          rel="noreferrer"
          icon={<ApiOutlined />}
          style={HEADER_TEXT}
        >
          API Docs
        </Button>
        {user.data && (
          <NavLink
            to={paths.app.profile.path}
            style={{ ...HEADER_TEXT, display: "flex", alignItems: "center", gap: 8 }}
          >
            <UserOutlined aria-hidden />
            {user.data.username}
          </NavLink>
        )}
        <Button
          icon={<LogoutOutlined />}
          onClick={() => {
            logout();
            navigate(paths.auth.login.getHref());
          }}
        >
          Log out
        </Button>
      </Layout.Header>
      <Layout.Content style={{ padding: 24 }}>
        <main>{children}</main>
      </Layout.Content>
    </Layout>
  );
}
