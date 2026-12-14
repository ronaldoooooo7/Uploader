import { EditOutlined } from "@ant-design/icons";
import { DetailTable } from "./audit-grid";
import {
  Alert,
  App,
  Avatar,
  Button,
  Checkbox,
  Col,
  Collapse,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Select,
  Slider,
  Space,
  Tag,
  Typography,
} from "antd";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { NavLink } from "react-router-dom";
import { paths } from "@/config/paths";
import { api } from "@/lib/api-client";
import { ApiError } from "@/lib/api-error";
import { useAuditSample, type Enrichment } from "./use-audit-sample";
import { describeError } from "@/lib/api-error";
import { auditTimestamp, countryLabel, type Target, type Tech, type Subdomain } from "./inventory";
import { CopyValue } from "./copy-value";
import { useSubdomainComments } from "./api/get-console";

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

export function QueueDialog({
  targets,
  hostname,
  loginPage,
  label = "Queue for audit",
}: {
  targets: Target[];
  hostname?: string;
  loginPage?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const { isAdmin, data } = useAuditSample(open);
  const { message } = App.useApp();
  const groups = targets
    .map((t) => ({
      domain: t.domain,
      pages: t.subdomains.flatMap((s) =>
        s.loginPage && (!hostname || s.subdomain === hostname) && (!loginPage || s.loginPage === loginPage)
          ? [{ ...s, loginPage: s.loginPage }]
          : [],
      ),
    }))
    .filter((t) => !hostname || t.pages.length);
  const snapshotPageRecordCount = (domain: string, pageUrl: string | null) =>
    pageUrl
      ? data.targets.find((t) => t.domain === domain)?.subdomains.find((s) => s.loginPage === pageUrl)
          ?.recordCount
      : undefined;
  const recordCount = (domain: string, page: { loginPage: string | null; recordCount?: number | null }) =>
    page.recordCount ??
    snapshotPageRecordCount(domain, page.loginPage) ??
    data.records.filter((item) => item.target === domain && item.url === page.loginPage).length;
  const isPageSelectable = (domain: string, page: { loginPage: string; recordCount?: number | null }) =>
    recordCount(domain, page) > 0;
  const selectableNames = groups.flatMap((t) =>
    t.pages.filter((p) => isPageSelectable(t.domain, p)).map((p) => p.loginPage),
  );
  const selectableSet = new Set(selectableNames);
  const [checked, setChecked] = useState<string[]>([]);
  const [fallbackStatuses, setFallbackStatuses] = useState<string[]>(["uncheck"]);
  const [domainStatuses, setDomainStatuses] = useState<Record<string, string[]>>({});
  const [subdomainStatuses, setSubdomainStatuses] = useState<Record<string, string[]>>({});
  const [priorities, setPriorities] = useState<Record<string, number | null>>({});
  const [fallback, setFallback] = useState(5);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  /** The newest existing audit job for a domain supplies its inherited queue priority. */
  const auditPriority = (domain: string): number | null => {
    const jobs = data.audits
      .filter((job) => job.target === domain && typeof job.priority === "number")
      .sort((a, b) =>
        String(b.startedAt ?? b.createdAt ?? "").localeCompare(String(a.startedAt ?? a.createdAt ?? "")),
      );
    return jobs[0]?.priority ?? null;
  };
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matchesPage = (domain: string, page: { subdomain: string; loginPage: string }) => {
    const fullSubdomain =
      page.subdomain && domain && !page.subdomain.includes(".")
        ? `${page.subdomain}.${domain}`
        : page.subdomain;
    const haystack = [domain, page.subdomain, fullSubdomain, page.loginPage].join(" ").toLowerCase();
    return terms.every((part) => haystack.includes(part));
  };
  const visibleGroups = terms.length
    ? groups
        .map((group) => ({
          ...group,
          pages: group.pages.filter((page) => matchesPage(group.domain, page)),
        }))
        .filter(
          (group) => group.pages.length || terms.every((part) => group.domain.toLowerCase().includes(part)),
        )
    : groups;
  const visibleSelectableNames = visibleGroups.flatMap((t) =>
    t.pages.filter((p) => isPageSelectable(t.domain, p)).map((p) => p.loginPage),
  );
  function toggle(pageUrls: string[], enabled: boolean) {
    const eligible = enabled ? pageUrls.filter((url) => selectableSet.has(url)) : pageUrls;
    setChecked((prev) =>
      enabled ? [...new Set([...prev, ...eligible])] : prev.filter((n) => !eligible.includes(n)),
    );
  }
  const selectedRecords = groups.reduce(
    (total, group) =>
      total +
      group.pages.reduce(
        (count, page) => count + (checked.includes(page.loginPage) ? recordCount(group.domain, page) : 0),
        0,
      ),
    0,
  );
  const selectedGroups = groups.filter((group) =>
    group.pages.some((page) => checked.includes(page.loginPage)),
  ).length;
  const effectivePriority = (domain: string, pageUrl?: string) =>
    (pageUrl ? priorities[pageUrl] : undefined) ?? priorities[domain] ?? fallback;

  const effectiveStatuses = (domain: string, pageUrl?: string) =>
    (pageUrl ? subdomainStatuses[pageUrl] : undefined) ?? domainStatuses[domain] ?? fallbackStatuses;

  const updateGlobalPriority = (value: number | null) => {
    setFallback(value ?? 5);
    setPriorities({});
  };

  const updateDomainPriority = (domain: string, value: number | null) => {
    const childUrls = new Set(groups.find((g) => g.domain === domain)?.pages.map((p) => p.loginPage) ?? []);
    setPriorities((prev) => {
      const next = { ...prev, [domain]: value };
      for (const url of childUrls) delete next[url];
      return next;
    });
  };

  const updateSubdomainPriority = (pageUrl: string, value: number | null) =>
    setPriorities((prev) => ({ ...prev, [pageUrl]: value }));

  const updateGlobalStatuses = (values: string[]) => {
    setFallbackStatuses(values);
    setDomainStatuses({});
    setSubdomainStatuses({});
  };

  const updateDomainStatuses = (domain: string, values: string[]) => {
    const childUrls = new Set(groups.find((g) => g.domain === domain)?.pages.map((p) => p.loginPage) ?? []);
    setDomainStatuses((prev) => ({ ...prev, [domain]: values }));
    setSubdomainStatuses((prev) => {
      const next = { ...prev };
      for (const url of childUrls) delete next[url];
      return next;
    });
  };

  const updateSubdomainStatuses = (pageUrl: string, values: string[]) =>
    setSubdomainStatuses((prev) => ({ ...prev, [pageUrl]: values }));

  const hasEmptyStatuses =
    !fallbackStatuses.length ||
    groups.some((g) =>
      g.pages.some((s) => checked.includes(s.loginPage) && !effectiveStatuses(g.domain, s.loginPage).length),
    );

  const priorityInput = (
    label: string,
    value: number,
    onChange: (value: number | null) => void,
    disabled: boolean,
  ) => (
    <InputNumber
      aria-label={"Priority for " + label}
      disabled={disabled}
      min={0}
      max={10}
      precision={0}
      value={value}
      onChange={onChange}
    />
  );

  const statusPicker = (
    label: string,
    value: string[],
    onChange: (values: string[]) => void,
    disabled: boolean,
  ) => (
    <span role="group" aria-label={"Statuses for " + label} onClick={(event) => event.stopPropagation()}>
      <Checkbox.Group
        disabled={disabled}
        value={value}
        onChange={(values) => onChange(values.map(String))}
        options={[
          { label: "uncheck", value: "uncheck" },
          { label: "failed", value: "failed" },
          { label: "valid", value: "valid" },
        ]}
      />
    </span>
  );
  return (
    <>
      <Button
        disabled={!targets.length || Boolean(hostname && !groups.some((g) => g.pages.length))}
        size={hostname ? "small" : "middle"}
        onClick={() => {
          setChecked(selectableNames);
          const inherited: Record<string, number> = {};
          for (const group of groups) {
            const priority = auditPriority(group.domain);
            if (priority != null) inherited[group.domain] = priority;
          }
          setPriorities(inherited);
          setFallback(5);
          setFallbackStatuses(["uncheck"]);
          setDomainStatuses({});
          setSubdomainStatuses({});
          setSubmitError(null);
          setSearch("");
          setCollapsed([]);
          setOpen(true);
        }}
      >
        {label}
      </Button>
      <Modal
        open={open}
        title="Confirm Audit Submission"
        width={820}
        onCancel={() => setOpen(false)}
        okText={"Confirm & Enqueue " + checked.length + " Subdomains"}
        confirmLoading={saving}
        okButtonProps={{ disabled: !checked.length || hasEmptyStatuses }}
        onOk={async () => {
          if (!isAdmin) {
            message.warning("Administrator access is required to submit audits.");
            return;
          }
          const entries = groups.flatMap((g) =>
            g.pages
              .filter((s) => checked.includes(s.loginPage))
              .map((s) => ({
                target: g.domain,
                subdomain: s.subdomain,
                loginPage: s.loginPage,
                priority: effectivePriority(g.domain, s.loginPage),
                selectedStatuses: effectiveStatuses(g.domain, s.loginPage),
              })),
          );
          setSaving(true);
          setSubmitError(null);
          try {
            const response = await api.post<{
              results?: { subdomainId: number; status: string; message?: string }[];
            }>("/audit/queue/", { entries, selectedStatuses: fallbackStatuses });
            const results = response.data?.results ?? [];
            const errors = results.filter((item) => item.status === "error");
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: ["audit-page"] }),
              queryClient.invalidateQueries({ queryKey: ["audit-console"] }),
              queryClient.invalidateQueries({ queryKey: ["audit-target"] }),
            ]);
            if (errors.length) {
              const first = errors[0]?.message || "One or more subdomains failed to enqueue.";
              setSubmitError(first);
              message.error(first);
              return;
            }
            message.success(`Enqueued ${results.length || entries.length} subdomain(s) for audit.`);
            setOpen(false);
          } catch (error) {
            const details =
              error instanceof ApiError
                ? (() => {
                    const errs = error.data.errors as
                      | {
                          message?: string;
                          subdomains?: { subdomainId: number; loginUrl?: string | null; status: string }[];
                        }
                      | undefined;
                    if (errs?.message) {
                      const list = (errs.subdomains ?? [])
                        .map(
                          (item) => `${item.loginUrl || `subdomain #${item.subdomainId}`} (${item.status})`,
                        )
                        .join(", ");
                      return list ? `${errs.message} Conflicting: ${list}` : errs.message;
                    }
                    return describeError(error);
                  })()
                : describeError(error);
            setSubmitError(details);
            message.error(details);
          } finally {
            setSaving(false);
          }
        }}
      >
        <Flex vertical gap={12}>
          <Alert
            type="warning"
            showIcon
            title="Long-running process warning"
            description="Review the selected login pages, credential statuses, and priorities before submitting to the audit queue."
          />
          {submitError && <Alert type="error" showIcon title={submitError} />}
          <Flex gap={8} wrap="wrap" align="center">
            <Typography.Text strong>Credential statuses (bruteforce_status):</Typography.Text>
            {statusPicker("all", fallbackStatuses, updateGlobalStatuses, false)}
            {hasEmptyStatuses && <Typography.Text type="danger">Select at least one status.</Typography.Text>}
          </Flex>
          <Flex gap={8} wrap="wrap" align="center">
            <Slider
              aria-label="Fallback Queue Priority"
              style={{ width: 128 }}
              min={0}
              max={10}
              value={fallback}
              onChange={updateGlobalPriority}
            />
            <label>
              Fallback Queue Priority (0-10){" "}
              <InputNumber min={0} max={10} precision={0} value={fallback} onChange={updateGlobalPriority} />
            </label>
            <Tag color={fallback >= 8 ? "volcano" : fallback >= 5 ? "gold" : undefined}>
              {fallback >= 8 ? "Urgent" : fallback >= 5 ? "Normal" : "Low"}
            </Tag>
          </Flex>
          <Typography.Text strong>
            Targets &amp; Subdomains Checklist ({checked.length} subdomains across {selectedGroups} targets
            &middot; {selectedRecords} records)
          </Typography.Text>
          <Space wrap>
            <Button
              size="small"
              disabled={!visibleSelectableNames.length}
              onClick={() =>
                terms.length ? toggle(visibleSelectableNames, true) : setChecked(selectableNames)
              }
            >
              Select all
            </Button>
            <Button
              size="small"
              disabled={
                !checked.length ||
                (terms.length > 0 && !visibleSelectableNames.some((n) => checked.includes(n)))
              }
              onClick={() => (terms.length ? toggle(visibleSelectableNames, false) : setChecked([]))}
            >
              Unselect all
            </Button>
          </Space>
          <Input.Search
            aria-label="Search targets, subdomains or login pages"
            placeholder="Search targets, subdomains or login pages"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setCollapsed([]);
            }}
            onSearch={(value) => {
              setSearch(value);
              setCollapsed([]);
            }}
            allowClear
          />
          {!visibleGroups.length && (
            <Typography.Text type="secondary">No targets match &quot;{search}&quot;.</Typography.Text>
          )}
          <Flex vertical gap={12} className="audit-queue-tree">
            <Collapse
              activeKey={visibleGroups
                .map((group) => group.domain)
                .filter((domain) => !collapsed.includes(domain))}
              onChange={(keys) => {
                const active = Array.isArray(keys) ? keys : [keys];
                const visibleDomains = new Set(visibleGroups.map((group) => group.domain));
                setCollapsed((prev) => [
                  ...prev.filter((domain) => !visibleDomains.has(domain)),
                  ...visibleGroups.map((group) => group.domain).filter((domain) => !active.includes(domain)),
                ]);
              }}
              items={visibleGroups.map((t) => {
                const selectablePages = t.pages.filter((s) => isPageSelectable(t.domain, s));
                return {
                  key: t.domain,
                  label: (
                    <Flex gap={8} align="center" wrap="wrap">
                      <span onClick={(event) => event.stopPropagation()}>
                        <Checkbox
                          disabled={!selectablePages.length}
                          checked={
                            selectablePages.length > 0 &&
                            selectablePages.every((s) => checked.includes(s.loginPage))
                          }
                          indeterminate={
                            selectablePages.some((s) => checked.includes(s.loginPage)) &&
                            !selectablePages.every((s) => checked.includes(s.loginPage))
                          }
                          onChange={(e) =>
                            toggle(
                              selectablePages.map((s) => s.loginPage),
                              e.target.checked,
                            )
                          }
                        >
                          {t.domain} ({t.pages.filter((s) => checked.includes(s.loginPage)).length}/
                          {t.pages.length} subdomains)
                        </Checkbox>
                      </span>
                      {priorities[t.domain] != null && auditPriority(t.domain) === priorities[t.domain] && (
                        <Tag color="blue">Inherited P{priorities[t.domain]}</Tag>
                      )}
                      {statusPicker(
                        t.domain,
                        effectiveStatuses(t.domain),
                        (vals) => updateDomainStatuses(t.domain, vals),
                        !t.pages.some((s) => checked.includes(s.loginPage)),
                      )}
                      <span onClick={(event) => event.stopPropagation()}>
                        {priorityInput(
                          t.domain,
                          effectivePriority(t.domain),
                          (v) => updateDomainPriority(t.domain, v),
                          !t.pages.some((s) => checked.includes(s.loginPage)),
                        )}
                      </span>
                    </Flex>
                  ),
                  children: (
                    <Flex vertical gap={8} className="audit-queue-children">
                      {!t.pages.length && <Typography.Text type="secondary">No login pages</Typography.Text>}
                      {t.pages.map((s) => {
                        const pageCount = recordCount(t.domain, s);
                        return (
                          <Flex
                            className="audit-queue-child"
                            wrap="wrap"
                            align="center"
                            key={s.loginPage}
                            gap={8}
                          >
                            <Checkbox
                              disabled={pageCount <= 0}
                              checked={checked.includes(s.loginPage)}
                              onChange={(e) => toggle([s.loginPage], e.target.checked)}
                            >
                              {s.subdomain} ({pageCount} rec)
                            </Checkbox>
                            <span>{s.loginPage}</span>
                            {statusPicker(
                              s.subdomain + " (" + s.loginPage + ")",
                              effectiveStatuses(t.domain, s.loginPage),
                              (vals) => updateSubdomainStatuses(s.loginPage, vals),
                              !checked.includes(s.loginPage),
                            )}
                            {priorityInput(
                              s.subdomain + " (" + s.loginPage + ")",
                              effectivePriority(t.domain, s.loginPage),
                              (v) => updateSubdomainPriority(s.loginPage, v),
                              !checked.includes(s.loginPage),
                            )}
                          </Flex>
                        );
                      })}
                    </Flex>
                  ),
                };
              })}
            />
          </Flex>
        </Flex>
      </Modal>
    </>
  );
}

export function ProfileEditor({ target }: { target: Target }) {
  const { editTarget, data, isAdmin } = useAuditSample();
  const suggestionId = useId();
  const [open, set] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm<Enrichment>();
  const fields = ["business", "company", "nationality", "language"] as const;
  return (
    <div>
      <Flex align="center" justify="space-between" gap={12} style={{ marginBottom: 12 }}>
        <span className="target-section-label">Enriched Data</span>
        {isAdmin && !open && (
          <Button
            size="small"
            icon={<EditOutlined aria-hidden="true" />}
            onClick={() => {
              setError("");
              set(true);
            }}
          >
            {target.enriched ? "Edit" : "Add Enriched Data"}
          </Button>
        )}
      </Flex>
      {open ? (
        <Form
          form={form}
          initialValues={target}
          layout="vertical"
          disabled={saving}
          onFinish={async (values) => {
            setSaving(true);
            setError("");
            try {
              await editTarget(target.domain, {
                business: values.business?.trim() || null,
                company: values.company?.trim() || null,
                nationality: values.nationality?.trim().toUpperCase() || null,
                language: values.language?.trim() || null,
              });
              set(false);
            } catch (error) {
              setError(describeError(error));
            } finally {
              setSaving(false);
            }
          }}
        >
          {error && <Alert type="warning" title={error} style={{ marginBottom: 12 }} />}
          {(["business", "language"] as const).map((field) => (
            <datalist key={field} id={suggestionId + field}>
              {[...new Set(data.targets.flatMap((item) => (item[field] ? [item[field]] : [])))]
                .sort()
                .map((value) => (
                  <option key={value} value={value} />
                ))}
            </datalist>
          ))}
          <Row gutter={[12, 8]}>
            {fields.map((k) => (
              <Col key={k} xs={24} sm={12} md={6}>
                <Form.Item
                  key={k}
                  name={k}
                  label={k[0].toUpperCase() + k.slice(1)}
                  style={{ marginBottom: 12 }}
                >
                  {k === "nationality" ? (
                    <Select
                      allowClear
                      placeholder="Unspecified"
                      showSearch
                      optionFilterProp="label"
                      options={[
                        ...new Set([
                          ...Array.from({ length: 676 }, (_, index) =>
                            String.fromCharCode(65 + Math.floor(index / 26), 65 + (index % 26)),
                          ).filter((code) => countryLabel(code) !== code),
                          ...(target.nationality ? [target.nationality] : []),
                        ]),
                      ].map((value) => ({ value, label: countryLabel(value) }))}
                    />
                  ) : (
                    <Input
                      maxLength={k === "language" ? 50 : 100}
                      list={k === "business" || k === "language" ? suggestionId + k : undefined}
                    />
                  )}
                </Form.Item>
              </Col>
            ))}
          </Row>
          <Space>
            <Button type="primary" htmlType="submit" loading={saving}>
              Save
            </Button>
            <Button
              onClick={() => {
                form.resetFields();
                set(false);
              }}
            >
              Cancel
            </Button>
          </Space>
        </Form>
      ) : target.enriched ? (
        <Row gutter={[12, 12]}>
          {fields.map((k) => (
            <Col key={k} xs={24} sm={12} md={6}>
              <div className="target-enriched-item">
                <span className="target-field-label">{k}</span>
                <span className="target-field-value">
                  {k === "nationality" ? (
                    <NationalityLabel value={target.nationality} />
                  ) : (
                    String(target[k as keyof Target] || "\u2014")
                  )}
                </span>
              </div>
            </Col>
          ))}
        </Row>
      ) : (
        <Typography.Text type="secondary">
          Enriched metadata is not available for this domain.
        </Typography.Text>
      )}
    </div>
  );
}

function NationalityLabel({ value }: { value: string | null }) {
  if (!value) return <span>&mdash;</span>;
  const label = countryLabel(value);
  const flag =
    label === value
      ? ""
      : String.fromCodePoint(
          ...[...value.trim().toUpperCase()].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65),
        );
  return (
    <span title={label}>
      {flag && <span aria-hidden="true">{flag} </span>}
      <Typography.Text code>{value}</Typography.Text>
    </span>
  );
}

export function SubdomainEditor({ sub, kind }: { sub: Subdomain; kind: "url" | "tech" }) {
  const { editSubdomain, data } = useAuditSample();
  const [open, set] = useState(false);
  const [url, setUrl] = useState("");
  const [techs, setTechs] = useState<Tech[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [entry, setEntry] = useState<Tech>({ name: "", version: null, category: "" });
  function resetEntry() {
    setEditing(null);
    setEntry({ name: "", version: null, category: "" });
  }
  function saveEntry() {
    const name = entry.name.trim();
    if (!name) return;
    const existing = data.targets
      .flatMap((target) => target.technologies)
      .find((tech) => tech.name.toLowerCase() === name.toLowerCase());
    const value = {
      name,
      version: entry.version?.trim() || null,
      category: entry.category || existing?.category || "Miscellaneous",
    };
    setTechs((previous) =>
      editing === null
        ? [...previous, value]
        : previous.map((tech, index) => (index === editing ? value : tech)),
    );
    resetEntry();
  }
  const categories = [...new Set(data.targets.flatMap((t) => t.technologies.map((n) => n.category)))].sort();
  const matching = techs
    .map((tech, index) => ({ tech, index }))
    .filter(({ tech }) =>
      [tech.name, tech.version, tech.category].join(" ").toLowerCase().includes(search.toLowerCase()),
    );
  const groups = [...new Set(matching.map(({ tech }) => tech.category))]
    .map((category) => ({
      category,
      rows: matching
        .filter(({ tech }) => tech.category === category)
        .sort((a, b) => a.tech.name.localeCompare(b.tech.name)),
    }))
    .sort((a, b) => b.rows.length - a.rows.length || a.category.localeCompare(b.category));
  if (kind === "url" && open)
    return (
      <Flex vertical gap={6}>
        {error && <Alert type="warning" title={error} />}
        <Input
          aria-label="Login page URL"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={"https://" + sub.subdomain + "/login (blank to clear)"}
        />
        <Space wrap>
          <Button
            size="small"
            type="primary"
            onClick={async () => {
              const value = url.trim();
              if (value && !/^https?:\/\/[^\s]+$/i.test(value)) {
                setError("Enter an HTTP or HTTPS URL.");
                return;
              }
              try {
                await editSubdomain(sub.subdomain, {
                  loginPage: value,
                  sensitivity: value ? (sub.sensitivity ?? "Medium") : null,
                });
                set(false);
              } catch {
                setError("Subdomain editing is unavailable in this read-only console.");
              }
            }}
          >
            Save
          </Button>
          <Button size="small" onClick={() => set(false)}>
            Cancel
          </Button>
        </Space>
      </Flex>
    );
  return (
    <>
      <Button
        className={kind === "tech" && sub.technologies.length ? "audit-preview-button" : undefined}
        size="small"
        onClick={() => {
          set(true);
          setUrl(sub.loginPage ?? "");
          setTechs(sub.technologies);
          setError("");
          setSearch("");
          resetEntry();
        }}
      >
        {kind === "url" ? (
          "Edit URL"
        ) : sub.technologies.length ? (
          <span className="audit-cell-preview">
            <span
              className="audit-cell-preview-text"
              title={sub.technologies.map((tech) => tech.name + " " + (tech.version ?? "")).join(", ")}
            >
              {sub.technologies
                .slice(0, 2)
                .map((tech) => tech.name + (tech.version ? " v" + tech.version : ""))
                .join(", ")}
              {sub.technologies.length > 2 ? " \u2026" : ""}
            </span>
            <Tag>{sub.technologies.length}</Tag>
          </span>
        ) : (
          "Add tech"
        )}
      </Button>
      <Modal
        open={kind === "tech" && open}
        width={760}
        title={"Technologies \u2014 " + sub.subdomain + " (" + techs.length + ")"}
        okText="Done"
        onCancel={() => set(false)}
        onOk={async () => {
          if (JSON.stringify(techs) === JSON.stringify(sub.technologies)) {
            set(false);
            return;
          }
          try {
            if (techs.some((t) => !t.name.trim())) {
              setError("Each technology needs a name.");
              return;
            }
            await editSubdomain(sub.subdomain, {
              technologies: techs.map((tech) => ({
                name: tech.name.trim(),
                version: tech.version?.trim() || null,
                category: tech.category || "Miscellaneous",
              })),
            });
            set(false);
          } catch {
            setError("Subdomain editing is unavailable in this read-only console.");
          }
        }}
      >
        {error && <Alert type="error" title={error} />}
        <Flex vertical gap={10}>
          <Input.Search
            aria-label="Search technologies"
            placeholder="Search technologies"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Flex wrap="wrap" gap={8}>
            <Input
              style={{ flex: "1 1 160px" }}
              aria-label="Technology name"
              placeholder="Add technology (e.g. Nginx)"
              value={entry.name}
              onChange={(event) => setEntry({ ...entry, name: event.target.value })}
              onPressEnter={saveEntry}
            />
            <Input
              style={{ width: 100 }}
              aria-label="Version"
              placeholder="Version"
              value={entry.version ?? ""}
              onChange={(event) => setEntry({ ...entry, version: event.target.value })}
              onPressEnter={saveEntry}
            />
            <Select
              aria-label="Category"
              placeholder="Category (auto)"
              allowClear
              style={{ minWidth: 140 }}
              value={entry.category || undefined}
              options={categories.map((value) => ({ value }))}
              onChange={(value) => setEntry({ ...entry, category: value ?? "" })}
            />
            <Button disabled={!entry.name.trim()} onClick={saveEntry}>
              {editing === null ? "Add" : "Save"}
            </Button>
            {editing !== null && <Button onClick={resetEntry}>Cancel</Button>}
          </Flex>
          {!groups.length && (
            <Typography.Text type="secondary">
              {techs.length
                ? 'No technologies match "' + search + '".'
                : "No technologies recorded for this subdomain yet."}
            </Typography.Text>
          )}
          {groups.map(({ category, rows }) => (
            <Flex vertical key={category} gap={8}>
              <Typography.Text strong>{category}</Typography.Text>
              {rows.map(({ tech: t, index: i }) => (
                <Flex key={i} wrap="wrap" gap={8} align="center">
                  <span>
                    {t.name} {t.version || "n/a"}
                  </span>
                  <Button
                    size="small"
                    onClick={() => {
                      setEditing(i);
                      setEntry(t);
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    size="small"
                    danger
                    onClick={() => {
                      setTechs(techs.filter((_, j) => j !== i));
                      resetEntry();
                    }}
                  >
                    Remove
                  </Button>
                  <CopyValue
                    label="Technology"
                    value={[t.name, t.version, t.category].filter(Boolean).join(" / ")}
                    showValue={false}
                  />
                </Flex>
              ))}
            </Flex>
          ))}
          <Space wrap>
            <CopyValues
              values={techs.map((t) => [t.name, t.version, t.category].filter(Boolean).join(" / "))}
            />
          </Space>
        </Flex>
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
  const [author, setAuthor] = useState("Alex Mercer");
  const [edit, setEdit] = useState("");
  const initial = data.comments[target.domain + "::" + sub.subdomain] ?? [];
  const query = useSubdomainComments(sub.subdomain, open);
  const comments = query.data?.results ?? initial;
  return (
    <>
      <Button
        size="small"
        onClick={() => {
          set(true);
          setEdit("");
          setDraft("");
          setAuthor("Alex Mercer");
        }}
      >
        {initial.length ? "Comments (" + initial.length + ")" : "Add"}
      </Button>
      <Modal
        open={open}
        title={"Comments \u2014 " + sub.subdomain + " (" + comments.length + ")"}
        onCancel={() => set(false)}
        footer={<Button onClick={() => set(false)}>Close</Button>}
      >
        {query.isError && <Alert type="error" title="Could not load comments" />}
        {!comments.length && !query.isPending && (
          <p>No comments yet for {sub.subdomain}. Add the first note below.</p>
        )}
        {comments.map((c) => (
          <div key={c.id}>
            <Avatar size="small">
              {c.author
                .split(/\s+/)
                .slice(0, 2)
                .map((part) => part[0])
                .join("")}
            </Avatar>{" "}
            <Typography.Text strong>{c.author}</Typography.Text>{" "}
            <Typography.Text type="secondary">{auditTimestamp(c.timestamp)}</Typography.Text>
            <p>{c.text}</p>
            <Button
              size="small"
              onClick={() => {
                setEdit(c.id);
                setDraft(c.text);
                setAuthor(c.author);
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
                    { text: draft.trim(), author: author.trim(), subdomain: sub.subdomain },
                  )
                : "Comments are read-only in this preview.",
            );
          }}
        >
          <Form.Item label="Author">
            <Input aria-label="Author" value={author} onChange={(e) => setAuthor(e.target.value)} />
          </Form.Item>
          <Form.Item label={edit ? "Edit comment" : "New comment"}>
            <Input.TextArea
              rows={3}
              value={draft}
              placeholder={"Add a comment for " + sub.subdomain + "\u2026"}
              onChange={(e) => setDraft(e.target.value)}
            />
          </Form.Item>
          <Space>
            <Button disabled={!draft.trim()} htmlType="submit">
              {edit ? "Save Comment" : "Add Comment"}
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
  const latest = Math.max(...data.records.map((r) => Date.parse(r.validatedAt ?? r.discoveredAt ?? "")));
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
      total: data.records.filter((r) => r.target === domain && r.status === "valid").length,
    };
  });
  return (
    <>
      <Collapse
        items={[
          {
            key: "tracked",
            label: "Quick Profiles",
            children: (
              <Space wrap>
                <Typography.Text type="secondary">
                  Admin tracked &middot; Audit process &middot; Valid (last 7d)
                </Typography.Text>
                {!tracked.length && (
                  <Typography.Text>No audited domains tracked. Click Edit to add.</Typography.Text>
                )}
                {domains
                  .filter((t) => tracked.includes(t.domain))
                  .map((t) => (
                    <Tag key={t.domain}>
                      <NavLink
                        to={paths.app.targets.path + "/" + encodeURIComponent(t.domain)}
                        style={({ isActive }) => (isActive ? { fontWeight: 700 } : undefined)}
                      >
                        <span
                          className="audit-swatch"
                          title={t.stage}
                          style={{
                            background:
                              t.stage === "running"
                                ? "#2563eb"
                                : t.stage === "queued"
                                  ? "#b45309"
                                  : "#047857",
                          }}
                        />
                        {t.domain} {data.source === "sample" && "(" + t.count + " valid)"}
                      </NavLink>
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
                    Edit
                  </Button>
                )}
              </Space>
            ),
          },
        ]}
      />
      <Modal
        open={open}
        title="Admin: Tracked Quick Profiles"
        onCancel={() => set(false)}
        onOk={() => {
          setTracked(selected);
          set(false);
        }}
        okText={"Save Tracked Domains (" + selected.length + ")"}
      >
        <Input.Search
          aria-label="Filter audited domains"
          value={search}
          onChange={(e) => searchFor(e.target.value)}
        />
        <Button onClick={() => select([])}>Clear all</Button>
        <DetailTable
          size="small"
          scroll={{ x: 430 }}
          locale={{ emptyText: "No audited domains match your search." }}
          rowKey="domain"
          dataSource={domains.filter((d) => d.domain.includes(search.toLowerCase()))}
          rowSelection={{
            selectedRowKeys: selected,
            preserveSelectedRowKeys: true,
            onChange: (keys) => select(keys.map(String)),
          }}
          onRow={(row) => ({
            onClick: (event) => {
              if ((event.target as HTMLElement).closest("label,input,button,a")) return;
              select((current) =>
                current.includes(row.domain)
                  ? current.filter((domain) => domain !== row.domain)
                  : [...current, row.domain],
              );
            },
          })}
          columns={[
            { title: "Audited domain", dataIndex: "domain" },
            { title: "Audit Stage", dataIndex: "stage" },
            {
              title: "Valid (Last 7d)",
              render: (_, row) =>
                data.source === "sample" ? row.count + " valid (" + row.total + " total)" : "\u2014",
            },
          ]}
        />
      </Modal>
    </>
  );
}
