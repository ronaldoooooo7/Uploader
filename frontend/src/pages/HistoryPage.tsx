import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, App, Button, Card, Flex, Progress, Space, Table, Tag, Tooltip, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { EditOutlined, PlayCircleOutlined, ReloadOutlined, UploadOutlined, WarningOutlined } from "@ant-design/icons";
import { api, describeError } from "../api/client";
import type { Stats, Upload } from "../api/types";
import EditModal from "../components/EditModal";
import SummaryCards from "../components/SummaryCards";
import UploadModal from "../components/UploadModal";
import { formatBytes, formatDate, formatDuration, formatNumber } from "../format";
import { uploads, type Job } from "../upload/manager";
import { useJobs } from "../upload/useJobs";

const HISTORY_REFRESH_MS = 5000;
const STATS_REFRESH_MS = 10000;

const STATE_COLORS: Record<string, string> = {
  uploading: "processing",
  paused: "warning",
  queued: "success",
  reading: "processing",
  read_done: "success",
  expired: "default",
};

function usePolling(fn: () => Promise<void>, ms: number) {
  useEffect(() => {
    void fn();
    const id = setInterval(() => void fn(), ms);
    return () => clearInterval(id);
  }, [fn, ms]);
}

function UploadCell({ row, job }: { row: Upload; job?: Job }) {
  const live = job && (job.status === "uploading" || job.status === "starting" || job.status === "completing");
  const uploaded = live ? job.uploadedBytes : row.uploaded_bytes;
  const percent = row.size_bytes ? Math.floor((Math.min(uploaded, row.size_bytes) * 1000) / row.size_bytes) / 10 : 0;
  const unfinished = row.state === "uploading" || row.state === "paused";
  return (
    <Flex vertical gap={2} style={{ minWidth: 200 }}>
      <Space size={4}>
        <Tag color={STATE_COLORS[row.state]}>{row.state_label}</Tag>
        {job?.status === "error" && <Tag color="error">Stopped in this browser</Tag>}
      </Space>
      {job?.error && (
        <Typography.Text type={job.status === "error" ? "danger" : "warning"} style={{ fontSize: 12, maxWidth: 360 }}>
          <WarningOutlined /> {job.error}
        </Typography.Text>
      )}
      {unfinished && (
        <>
          <Progress percent={percent} size="small" status={live ? "active" : "normal"} />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {formatBytes(uploaded)} of {formatBytes(row.size_bytes)} · {formatBytes(row.size_bytes - uploaded)} left
            {row.state === "uploading" && row.estimated_seconds_left !== null && ` · ~${formatDuration(row.estimated_seconds_left)}`}
          </Typography.Text>
        </>
      )}
      {row.state === "expired" && (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Stopped too long ago; upload the file again.
        </Typography.Text>
      )}
    </Flex>
  );
}

function ReadingCell({ row }: { row: Upload }) {
  if (row.state === "uploading" || row.state === "paused" || row.state === "expired") {
    return <Typography.Text type="secondary">—</Typography.Text>;
  }
  const lines =
    row.lines_read === null ? null : `${formatNumber(row.lines_read)} read · ${formatNumber(row.lines_accepted)} accepted`;
  return (
    <Flex vertical gap={2}>
      {row.state === "queued" && <Tag>Waiting{row.requeue_count ? ` (returned ${row.requeue_count}×)` : ""}</Tag>}
      {row.state === "reading" && <Tag color="processing">Reading</Tag>}
      {row.state === "read_done" && <Tag color="success">Done</Tag>}
      {lines && <Typography.Text style={{ fontSize: 12 }}>{lines}</Typography.Text>}
      {row.reader_error && (
        <Tooltip title={row.reader_error}>
          <Typography.Text type="warning" style={{ fontSize: 12 }}>
            <WarningOutlined /> Reader status not available
          </Typography.Text>
        </Tooltip>
      )}
    </Flex>
  );
}

export default function HistoryPage() {
  const { message } = App.useApp();
  const jobs = useJobs();
  const [rows, setRows] = useState<Upload[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editing, setEditing] = useState<Upload | null>(null);
  const resumeInput = useRef<HTMLInputElement>(null);
  const resumeTarget = useRef<Upload | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const data = await api.uploads(page, pageSize);
      setRows(data.results);
      setTotal(data.count);
      setError("");
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize]);

  const loadStats = useCallback(async () => {
    try {
      setStats(await api.stats());
    } catch {
      // the cards keep their last values
    }
  }, []);

  usePolling(loadHistory, HISTORY_REFRESH_MS);
  usePolling(loadStats, STATS_REFRESH_MS);

  // refresh as soon as one of this tab's uploads changes state
  const statusKey = jobs.map((job) => `${job.uploadId}:${job.status}`).join(",");
  useEffect(() => {
    if (statusKey) {
      void loadHistory();
      void loadStats();
    }
  }, [statusKey, loadHistory, loadStats]);

  const askResume = (row: Upload) => {
    resumeTarget.current = row;
    resumeInput.current?.click();
  };

  const onResumeFile = async (file: File | undefined) => {
    const row = resumeTarget.current;
    if (resumeInput.current) resumeInput.current.value = "";
    if (!file || !row) return;
    try {
      await uploads.resume(row, file);
      message.success(`Resuming “${row.display_name}”`);
      void loadHistory();
    } catch (err) {
      message.error(describeError(err), 8);
    }
  };

  const jobFor = (row: Upload) => jobs.find((job) => job.uploadId === row.id);

  const columns: ColumnsType<Upload> = [
    {
      title: "Name",
      key: "name",
      render: (_, row) => (
        <Flex vertical>
          <Typography.Text strong>{row.display_name}</Typography.Text>
          {row.display_name !== row.original_filename && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {row.original_filename}
            </Typography.Text>
          )}
        </Flex>
      ),
    },
    { title: "Size", dataIndex: "size_bytes", render: (value: number) => formatBytes(value), width: 100 },
    {
      title: "Tags",
      dataIndex: "tags",
      render: (tags: string[]) => (tags.length ? tags.map((tag) => <Tag key={tag}>{tag}</Tag>) : "—"),
    },
    { title: "Priority", dataIndex: "priority", width: 80, align: "center" },
    { title: "Upload", key: "upload", render: (_, row) => <UploadCell row={row} job={jobFor(row)} /> },
    { title: "Reading", key: "reading", render: (_, row) => <ReadingCell row={row} /> },
    { title: "Uploaded by", dataIndex: "created_by", render: (value: string | null) => value ?? "—" },
    { title: "Started", dataIndex: "created_at", render: (value: string) => formatDate(value), width: 140 },
    {
      title: "",
      key: "actions",
      width: 190,
      render: (_, row) => {
        const job = jobFor(row);
        const runningHere = job && job.status !== "done" && job.status !== "error";
        const canResume = (row.state === "paused" || row.state === "uploading") && !runningHere;
        return (
          <Space>
            {canResume && (
              <Tooltip title="Pick the same file again to continue">
                <Button size="small" icon={<PlayCircleOutlined />} onClick={() => askResume(row)}>
                  Resume
                </Button>
              </Tooltip>
            )}
            {row.is_editable && (
              <Button size="small" icon={<EditOutlined />} onClick={() => setEditing(row)}>
                Edit
              </Button>
            )}
          </Space>
        );
      },
    },
  ];

  return (
    <>
      <SummaryCards stats={stats} />
      <Card
        title="Upload history"
        extra={
          <Space>
            <Button icon={<ReloadOutlined />} onClick={() => void loadHistory()}>
              Refresh
            </Button>
            <Button type="primary" icon={<UploadOutlined />} onClick={() => setUploadOpen(true)}>
              Upload file
            </Button>
          </Space>
        }
      >
        {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} />}
        <Table<Upload>
          rowKey="id"
          size="middle"
          loading={loading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 1100 }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            showTotal: (count) => `${count} files`,
            onChange: (nextPage, nextSize) => {
              setPage(nextSize !== pageSize ? 1 : nextPage);
              setPageSize(nextSize);
            },
          }}
        />
      </Card>
      <input ref={resumeInput} type="file" hidden onChange={(event) => void onResumeFile(event.target.files?.[0])} />
      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onStarted={() => {
          message.success("Upload started");
          void loadHistory();
          void loadStats();
        }}
      />
      <EditModal upload={editing} onClose={() => setEditing(null)} onSaved={() => void loadHistory()} />
    </>
  );
}
