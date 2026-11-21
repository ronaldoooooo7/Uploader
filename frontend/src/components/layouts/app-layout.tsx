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

export function AppLayout({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useUser();
  const logout = useLogout();

  const selected = location.pathname;
  const pageTitle =
    {
      [paths.app.uploads.path]: "Upload History",
      [paths.app.elastic.path]: "Elastic Data",
      [paths.app.offlineTechnology.path]: "Offline technology property",
      [paths.app.users.path]: "Users",
      [paths.app.profile.path]: "Profile",
    }[selected] ?? "Workspace";

  return (
    <Layout className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="app-sidebar">
        <div className="app-brand">
          <span className="app-brand-icon">
            <CloudUploadOutlined />
          </span>
          <div>
            <strong>Uploader</strong>
            <span>File management</span>
          </div>
        </div>
        <div className="nav-label">Workspace</div>
        <nav aria-label="Main" className="app-navigation">
          <Menu
            theme="light"
            mode="inline"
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
      </aside>
      <Layout className="app-workspace">
        <Layout.Header className="app-topbar">
          <div className="page-heading">
            <Typography.Text type="secondary" className="workspace-label">
              Workspace
            </Typography.Text>
            <Typography.Title level={1} className="page-title">
              {pageTitle}
            </Typography.Title>
          </div>
          <div className="app-account-actions">
            <Button
              type="link"
              href={paths.apiDocs.getHref()}
              target="_blank"
              rel="noreferrer"
              icon={<ApiOutlined />}
            >
              API Docs
            </Button>
            <div className="app-session-actions">
              {user.data && (
                <NavLink to={paths.app.profile.path} className="profile-link">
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
            </div>
          </div>
        </Layout.Header>
        <Layout.Content className="app-content">
          <main id="main-content" tabIndex={-1}>
            {children}
          </main>
        </Layout.Content>
      </Layout>
    </Layout>
  );
}
