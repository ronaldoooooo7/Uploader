import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Button, Flex, Layout, Menu, Result, Spin, Typography } from "antd";
import { ApiOutlined, CloudUploadOutlined, DatabaseOutlined, LogoutOutlined } from "@ant-design/icons";
import { api, ApiError, onLoggedOut, tokens } from "./api/client";
import type { Me } from "./api/types";
import LoginPage from "./pages/LoginPage";
import HistoryPage from "./pages/HistoryPage";
import ElasticPage from "./pages/ElasticPage";

export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [checking, setChecking] = useState(Boolean(tokens.access()));
  const [startupError, setStartupError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const navigate = useNavigate();

  useEffect(() => onLoggedOut(() => setMe(null)), []);
  useEffect(() => {
    if (!tokens.access()) return;
    setStartupError("");
    api
      .me()
      .then(setMe)
      .catch((err) => {
        // only a rejected login sends the user to the login page; a server/network problem does not
        if (err instanceof ApiError && err.status === 401) setMe(null);
        else setStartupError(err instanceof Error ? err.message : "The server cannot be reached.");
      })
      .finally(() => setChecking(false));
  }, [attempt]);

  if (checking) {
    return (
      <Flex justify="center" align="center" style={{ minHeight: "100vh" }}>
        <Spin size="large" />
      </Flex>
    );
  }

  if (!me && startupError && tokens.access()) {
    return (
      <Flex justify="center" align="center" style={{ minHeight: "100vh" }}>
        <Result
          status="warning"
          title="The server cannot be reached"
          subTitle={startupError}
          extra={
            <Button type="primary" onClick={() => { setChecking(true); setAttempt((n) => n + 1); }}>
              Try again
            </Button>
          }
        />
      </Flex>
    );
  }

  if (!me) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage onLoggedIn={(user) => { setMe(user); navigate("/"); }} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  const logout = () => {
    tokens.clear();
    setMe(null);
    navigate("/login");
  };

  return (
    <Shell username={me.username} onLogout={logout}>
      <Routes>
        <Route path="/" element={<HistoryPage />} />
        <Route path="/elastic" element={<ElasticPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}

function Shell({ username, onLogout, children }: { username: string; onLogout: () => void; children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <Layout style={{ minHeight: "100vh" }}>
      <Layout.Header style={{ display: "flex", alignItems: "center", gap: 24 }}>
        <Typography.Title level={4} style={{ color: "#fff", margin: 0, whiteSpace: "nowrap" }}>
          Uploader
        </Typography.Title>
        <Menu
          theme="dark"
          mode="horizontal"
          selectedKeys={[location.pathname.startsWith("/elastic") ? "/elastic" : "/"]}
          onClick={({ key }) => navigate(key)}
          style={{ flex: 1, minWidth: 0 }}
          items={[
            { key: "/", icon: <CloudUploadOutlined />, label: "Upload History" },
            { key: "/elastic", icon: <DatabaseOutlined />, label: "Elastic Data" },
          ]}
        />
        <Button type="link" href="/api/docs/" target="_blank" rel="noreferrer" icon={<ApiOutlined />} style={{ color: "rgba(255,255,255,0.85)" }}>
          API Docs
        </Button>
        <Typography.Text style={{ color: "rgba(255,255,255,0.85)" }}>{username}</Typography.Text>
        <Button icon={<LogoutOutlined />} onClick={onLogout}>
          Log out
        </Button>
      </Layout.Header>
      <Layout.Content style={{ padding: 24 }}>{children}</Layout.Content>
    </Layout>
  );
}
