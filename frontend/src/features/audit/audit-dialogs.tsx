import { DetailTable } from "./audit-grid";
import {
  Alert,
  App,
  Button,
  Checkbox,
  Collapse,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Slider,
  Space,
  Tag,
  Typography,
} from "antd";
import { useState } from "react";
import { Link } from "react-router-dom";
import { paths } from "@/config/paths";
import { api } from "@/lib/api-client";
import { ApiError } from "@/lib/api-error";
import { useAuditSample, type Enrichment } from "./use-audit-sample";
import { type Target, type Tech, type Subdomain } from "./inventory";

async function readOnlyWrite(method: "post" | "patch", path: string, payload: object) {
  try {
    await api[method](path, payload);
    return "Request completed.";
  } catch (e) {
    return e instanceof ApiError && e.status === 501
      ? "Read-only preview. This action is not implemented."
      : e instanceof Error
        ? e.message
        : "Request failed.";
  }
}

export function QueueDialog({ targets, hostname }: { targets: Target[]; hostname?: string }) {
  const [open, setOpen] = useState(false);
  const { isAdmin, data } = useAuditSample();
  const { message } = App.useApp();
  const groups = targets
    .map((t) => ({
      domain: t.domain,
      pages: t.subdomains.filter((s) => s.loginPage && (!hostname || s.subdomain === hostname)),
    }))
    .filter((t) => t.pages.length);
  const names = groups.flatMap((t) => t.pages.map((p) => p.subdomain));
  const [checked, setChecked] = useState<string[]>([]);
  const [priorities, setPriorities] = useState<Record<string, number | null>>({});
  const [fallback, setFallback] = useState(5);
  const [saving, setSaving] = useState(false);
  function toggle(names: string[], enabled: boolean) {
    setChecked((prev) =>
      enabled ? [...new Set([...prev, ...names])] : prev.filter((n) => !names.includes(n)),
    );
  }
  const priority = (key: string) => (
    <InputNumber
      aria-label={"Priority for " + key}
      min={0}
      max={10}
      precision={0}
      placeholder="Inherit"
      value={priorities[key]}
      onChange={(v) => setPriorities({ ...priorities, [key]: v })}
    />
  );
  return (
    <>
      <Button
        disabled={!names.length}
        size={hostname ? "small" : "middle"}
        onClick={() => {
          setChecked(names);
          setPriorities({});
          setFallback(5);
          setOpen(true);
        }}
      >
        Queue for audit
      </Button>
      <Modal
        open={open}
        title="Queue for audit"
        width={720}
        onCancel={() => setOpen(false)}
        okText="Submit to queue"
        confirmLoading={saving}
        okButtonProps={{ disabled: !checked.length }}
        onOk={async () => {
          const entries = groups.flatMap((g) =>
            g.pages
              .filter((s) => checked.includes(s.subdomain))
              .map((s) => ({
                target: g.domain,
                subdomain: s.subdomain,
                loginPage: s.loginPage,
                priority: priorities[s.subdomain] ?? priorities[g.domain] ?? fallback,
              })),
          );
          setSaving(true);
          try {
            message.info(
              isAdmin
                ? await readOnlyWrite("post", "/audit/sample/queue/", { entries })
                : "Queue submission is read-only in this preview.",
            );
          } finally {
            setSaving(false);
          }
        }}
      >
        <Flex vertical gap={12}>
          <Flex gap={8} wrap="wrap" align="center">
            <Checkbox
              checked={checked.length === names.length}
              indeterminate={!!checked.length && checked.length < names.length}
              onChange={(e) => setChecked(e.target.checked ? names : [])}
            >
              Select all login pages
            </Checkbox>
            <Slider
              aria-label="Default queue priority"
              style={{ width: 128 }}
              min={0}
              max={10}
              value={fallback}
              onChange={setFallback}
            />
            <label>
              Default priority{" "}
              <InputNumber
                min={0}
                max={10}
                precision={0}
                value={fallback}
                onChange={(v) => setFallback(v ?? 5)}
              />
            </label>
          </Flex>
          {groups.map((t) => (
            <div key={t.domain}>
              <Flex gap={8} align="center" wrap="wrap">
                <Checkbox
                  checked={t.pages.every((s) => checked.includes(s.subdomain))}
                  indeterminate={
                    t.pages.some((s) => checked.includes(s.subdomain)) &&
                    !t.pages.every((s) => checked.includes(s.subdomain))
                  }
                  onChange={(e) =>
                    toggle(
                      t.pages.map((s) => s.subdomain),
                      e.target.checked,
                    )
                  }
                >
                  {t.domain}
                </Checkbox>
                {priority(t.domain)}
              </Flex>
              {t.pages.map((s) => (
                <Flex className="audit-queue-child" wrap="wrap" align="center" key={s.subdomain} gap={8}>
                  <Checkbox
                    checked={checked.includes(s.subdomain)}
                    onChange={(e) => toggle([s.subdomain], e.target.checked)}
                  >
                    {s.loginPage} (
                    {data.records.filter((r) => r.target === t.domain && r.url === s.loginPage).length}{" "}
                    records)
                  </Checkbox>
                  {priority(s.subdomain)}
                </Flex>
              ))}
            </div>
          ))}
        </Flex>
      </Modal>
    </>
  );
}

export function ProfileEditor({ target }: { target: Target }) {
  const { editTarget } = useAuditSample();
  const [open, set] = useState(false);
  const [form] = Form.useForm<Enrichment>();
  const fields = ["business", "company", "nationality", "language"] as const;
  return (
    <>
      <Button
        size="small"
        onClick={() => {
          form.setFieldsValue(target);
          set(true);
        }}
      >
        {target.enriched ? "Edit enrichment" : "Add enrichment"}
      </Button>
      <Modal
        open={open}
        title={"Edit enrichment for " + target.domain}
        onCancel={() => set(false)}
        onOk={() => form.submit()}
        okText="Save sample changes"
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) => {
            editTarget(target.domain, values);
            set(false);
          }}
        >
          {fields.map((k) => (
            <Form.Item key={k} name={k} label={k[0].toUpperCase() + k.slice(1)}>
              <Input maxLength={240} />
            </Form.Item>
          ))}
        </Form>
      </Modal>
    </>
  );
}

export function SubdomainEditor({ sub, kind }: { sub: Subdomain; kind: "url" | "tech" }) {
  const { editSubdomain, data } = useAuditSample();
  const [open, set] = useState(false);
  const [url, setUrl] = useState("");
  const [techs, setTechs] = useState<Tech[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const change = (i: number, f: keyof Tech, v: string) =>
    setTechs(techs.map((t, j) => (j === i ? { ...t, [f]: v } : t)));
  const categories = [...new Set(data.targets.flatMap((t) => t.technologies.map((n) => n.category)))].sort();
  return (
    <>
      <Button
        size="small"
        onClick={() => {
          set(true);
          setUrl(sub.loginPage ?? "");
          setTechs(sub.technologies);
          setError("");
          setSearch("");
        }}
      >
        {kind === "url" ? "Edit URL" : sub.technologies.length + " technologies"}
      </Button>
      <Modal
        open={open}
        width={kind === "url" ? 520 : 760}
        title={(kind === "url" ? "Login page" : "Technologies") + " / " + sub.subdomain}
        okText="Save sample changes"
        onCancel={() => set(false)}
        onOk={() => {
          if (kind === "url") {
            const value = url.trim();
            if (value && !/^https?:\/\/[^\s]+$/i.test(value)) {
              setError("Enter an HTTP or HTTPS URL.");
              return;
            }
            editSubdomain(sub.subdomain, {
              loginPage: value,
              sensitivity: value ? (sub.sensitivity ?? "Medium") : null,
            });
          } else {
            if (techs.some((t) => !t.name.trim())) {
              setError("Each technology needs a name.");
              return;
            }
            editSubdomain(sub.subdomain, { technologies: techs });
          }
          set(false);
        }}
      >
        {error && <Alert type="error" title={error} />}
        {kind === "url" ? (
          <Input aria-label="Login page URL" value={url} onChange={(e) => setUrl(e.target.value)} />
        ) : (
          <Flex vertical gap={10}>
            <Input.Search
              aria-label="Search technologies"
              placeholder="Search technologies"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {techs.map(
              (t, i) =>
                [t.name, t.version, t.category].join(" ").toLowerCase().includes(search.toLowerCase()) && (
                  <Flex key={i} wrap="wrap" gap={8}>
                    <Input
                      style={{ width: 168 }}
                      aria-label="Technology name"
                      value={t.name}
                      onChange={(e) => change(i, "name", e.target.value)}
                    />
                    <Input
                      aria-label="Version"
                      style={{ width: 115 }}
                      value={t.version ?? ""}
                      onChange={(e) => change(i, "version", e.target.value)}
                    />
                    <Select
                      aria-label="Category"
                      style={{ minWidth: 150 }}
                      value={t.category}
                      options={categories.map((value) => ({ value }))}
                      onChange={(v) => change(i, "category", v)}
                    />
                    <Button danger onClick={() => setTechs(techs.filter((_, j) => j !== i))}>
                      Remove
                    </Button>
                  </Flex>
                ),
            )}
            <Space wrap>
              <Button
                onClick={() => {
                  setSearch("");
                  setTechs([...techs, { name: "", version: "", category: "Miscellaneous" }]);
                }}
              >
                Add technology
              </Button>
              <CopyValues
                values={techs.map((t) => [t.name, t.version, t.category].filter(Boolean).join(" / "))}
              />
            </Space>
          </Flex>
        )}
      </Modal>
    </>
  );
}

export function CopyValues({ values }: { values: string[] }) {
  return <Typography.Text copyable={{ text: values.join("\n") }}>Copy all</Typography.Text>;
}

export function Comments({ target, sub }: { target: Target; sub: Subdomain }) {
  const { data, isAdmin } = useAuditSample();
  const { message } = App.useApp();
  const [open, set] = useState(false);
  const [draft, setDraft] = useState("");
  const [edit, setEdit] = useState("");
  const comments = data.comments[target.domain + "::" + sub.subdomain] ?? [];
  return (
    <>
      <Button
        size="small"
        onClick={() => {
          set(true);
          setEdit("");
          setDraft("");
        }}
      >
        Comments ({comments.length})
      </Button>
      <Modal
        open={open}
        title={"Comments / " + sub.subdomain}
        onCancel={() => set(false)}
        footer={<Button onClick={() => set(false)}>Close</Button>}
      >
        {comments.map((c) => (
          <div key={c.id}>
            <Typography.Text strong>{c.author}</Typography.Text>{" "}
            <Typography.Text type="secondary">{new Date(c.timestamp).toLocaleString()}</Typography.Text>
            <p>{c.text}</p>
            <Button
              size="small"
              onClick={() => {
                setEdit(c.id);
                setDraft(c.text);
              }}
            >
              Edit
            </Button>
          </div>
        ))}
        <Form
          layout="vertical"
          onFinish={async () => {
            const url = "/audit/sample/targets/" + encodeURIComponent(target.domain) + "/comments/";
            message.info(
              isAdmin
                ? await readOnlyWrite(
                    edit ? "patch" : "post",
                    edit ? url + encodeURIComponent(edit) + "/" : url,
                    { text: draft, subdomain: sub.subdomain },
                  )
                : "Comments are read-only in this preview.",
            );
          }}
        >
          <Form.Item label={edit ? "Edit comment" : "New comment"}>
            <Input.TextArea rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} />
          </Form.Item>
          <Space>
            <Button disabled={!draft.trim()} htmlType="submit">
              Save comment
            </Button>
            {edit && (
              <Button
                onClick={() => {
                  setEdit("");
                  setDraft("");
                }}
              >
                Cancel edit
              </Button>
            )}
          </Space>
        </Form>
      </Modal>
    </>
  );
}

export function QuickProfiles() {
  const { data, tracked, setTracked, isAdmin } = useAuditSample();
  const [open, set] = useState(false);
  const [selected, select] = useState(tracked);
  const [search, searchFor] = useState("");
  const latest = Math.max(...data.records.map((r) => Date.parse(r.validatedAt ?? r.discoveredAt)));
  const domains = [...new Set(data.audits.map((j) => j.target))].sort().map((domain) => {
    const stages = data.audits.filter((j) => j.target === domain).map((j) => j.stage);
    return {
      domain,
      stage: stages.includes("running") ? "running" : stages.includes("queued") ? "queued" : "done",
      count: data.records.filter(
        (r) =>
          r.target === domain &&
          r.status === "valid" &&
          r.validatedAt &&
          Date.parse(r.validatedAt) >= latest - 7 * 86400000,
      ).length,
    };
  });
  return (
    <>
      <Collapse
        items={[
          {
            key: "tracked",
            label: "Quick profiles",
            children: (
              <Space wrap>
                {domains
                  .filter((t) => tracked.includes(t.domain))
                  .map((t) => (
                    <Tag key={t.domain}>
                      <Link to={paths.app.targets.path + "/" + encodeURIComponent(t.domain)}>
                        {t.domain} ({t.count} valid)
                      </Link>
                    </Tag>
                  ))}
                {isAdmin && (
                  <Button
                    size="small"
                    onClick={() => {
                      select(tracked);
                      searchFor("");
                      set(true);
                    }}
                  >
                    Manage quick profiles
                  </Button>
                )}
              </Space>
            ),
          },
        ]}
      />
      <Modal
        open={open}
        title="Manage quick profiles"
        onCancel={() => set(false)}
        onOk={() => {
          setTracked(selected);
          set(false);
        }}
        okText="Save"
      >
        <Input.Search
          aria-label="Find audited domain"
          value={search}
          onChange={(e) => searchFor(e.target.value)}
        />
        <Button onClick={() => select([])}>Clear selection</Button>
        <DetailTable
          size="small"
          rowKey="domain"
          dataSource={domains.filter((d) => d.domain.includes(search.toLowerCase()))}
          rowSelection={{
            selectedRowKeys: selected,
            preserveSelectedRowKeys: true,
            onChange: (keys) => select(keys.map(String)),
          }}
          columns={[
            { title: "Audited domain", dataIndex: "domain" },
            { title: "Stage", dataIndex: "stage" },
            { title: "Valid in last 7 days", dataIndex: "count" },
          ]}
        />
      </Modal>
    </>
  );
}
