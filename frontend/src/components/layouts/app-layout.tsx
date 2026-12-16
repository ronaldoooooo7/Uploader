import {
  ApiOutlined,
  AuditOutlined,
  DashboardOutlined,
  GlobalOutlined,
  KeyOutlined,
  CloudUploadOutlined,
  LogoutOutlined,
  MenuOutlined,
  TagsOutlined,
  TeamOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { Button, Layout, Menu, Typography } from "antd";
import { useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";

import { paths } from "@/config/paths";
import { useLogout, useUser } from "@/lib/auth";
import { formatCount } from "@/utils/format";

type AuditNavigation = { targets: number; jobs: number; records?: number; running: number; queued: number };

export function AppLayout({
  children,
  auditShortcuts,
  auditNavigation,
}: {
  children: ReactNode;
  auditShortcuts?: ReactNode;
  auditNavigation?: AuditNavigation;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useUser();
  const logout = useLogout();

  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = location.pathname.replace(/\/+$/, "") || "/";
  const isTargetProfile = pathname.startsWith(paths.app.targets.path + "/");
  const isAuditDetail = pathname.startsWith(paths.app.audits.path + "/");
  const selected = isTargetProfile
    ? paths.app.targets.path
    : isAuditDetail
      ? paths.app.audits.path
      : pathname;
  const pageTitle = isTargetProfile
    ? "Target Profile"
    : isAuditDetail
      ? "Audit Job Detail"
      : ({
          [paths.app.uploads.path]: "Upload Files",
          [paths.app.offlineTechnology.path]: "Offline technology property",
          [paths.app.users.path]: "Users",
          [paths.app.audit.path]: "System Overview",
          [paths.app.targets.path]: "Target List",
          [paths.app.records.path]: "Credential Records",
          [paths.app.audits.path]: "Audit Monitor",
          [paths.app.profile.path]: "Profile",
        }[selected] ?? "Workspace");
  const navLabel = (label: string, badge?: number | string, running = false) =>
    badge === undefined ? (
      label
    ) : (
      <span className="audit-nav-label">
        <span>{label}</span>
        <span className="audit-nav-badge" data-running={running || undefined} title={String(badge)}>
          {typeof badge === "number" ? formatCount(badge) : badge}
        </span>
      </span>
    );

  return (
    <Layout className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className={"app-sidebar" + (menuOpen ? " menu-open" : "")}>
        <div className="app-brand">
          <span className="app-brand-icon">
            <CloudUploadOutlined />
          </span>
          <div>
            <strong>Uploader</strong>
            <span>File management</span>
          </div>
          <Button
            className="workspace-menu-toggle"
            aria-label="Workspace"
            icon={<MenuOutlined />}
            aria-expanded={menuOpen}
            aria-controls="workspace-navigation"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            Workspace
          </Button>
        </div>
        <div className="nav-label">Workspace</div>
        <nav aria-label="Main" className="app-navigation" id="workspace-navigation">
          <Menu
            theme="light"
            mode="inline"
            selectedKeys={isTargetProfile ? [] : [selected]}
            onClick={({ key }) => {
              navigate(key);
              setMenuOpen(false);
            }}
            items={[
              {
                type: "group",
                label: "Audit management",
                children: [
                  {
                    key: paths.app.audit.path,
                    icon: <DashboardOutlined />,
                    label: navLabel("System Overview", auditNavigation ? "Live" : undefined),
                  },
                  {
                    key: paths.app.targets.path,
                    icon: <GlobalOutlined />,
                    label: navLabel("Target List", auditNavigation?.targets),
                  },
                  {
                    key: paths.app.records.path,
                    icon: <KeyOutlined />,
                    label: navLabel("Credential Records", auditNavigation?.records),
                  },
                  {
                    key: paths.app.audits.path,
                    icon: <AuditOutlined />,
                    label: navLabel(
                      "Audit Monitor",
                      auditNavigation?.jobs,
                      Boolean(auditNavigation?.running),
                    ),
                  },
                ],
              },
              {
                type: "group",
                label: "Data management",
                children: [
                  { key: paths.app.uploads.path, icon: <CloudUploadOutlined />, label: "Upload Files" },
                ],
              },
              ...(user.data?.is_superuser
                ? [
                    {
                      type: "group" as const,
                      label: "Administration",
                      children: [
                        {
                          key: paths.app.offlineTechnology.path,
                          icon: <TagsOutlined />,
                          label: "Offline technology",
                        },
                        { key: paths.app.users.path, icon: <TeamOutlined />, label: "Users" },
                      ],
                    },
                  ]
                : []),
            ]}
          />
          {auditShortcuts}
          {auditNavigation && (
            <div className="audit-nav-indicator">
              <span
                className="audit-swatch"
                aria-hidden="true"
                style={{
                  backgroundColor: auditNavigation.running
                    ? "#2563eb"
                    : auditNavigation.queued
                      ? "#b45309"
                      : "#047857",
                }}
              />
              {auditNavigation.running || auditNavigation.queued
                ? formatCount(auditNavigation.running) +
                  " auditing / " +
                  formatCount(auditNavigation.queued) +
                  " queued"
                : "All audits done"}
            </div>
          )}
        </nav>
      </aside>
      <Layout className="app-workspace">
        <Layout.Header className="app-topbar">
          <div className="page-heading">
            <Typography.Text type="secondary" className="workspace-label">
              {selected.startsWith(paths.app.audit.path)
                ? "Audit management"
                : selected === paths.app.users.path || selected === paths.app.offlineTechnology.path
                  ? "Administration"
                  : selected === paths.app.profile.path
                    ? "Account"
                    : "Data management"}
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
