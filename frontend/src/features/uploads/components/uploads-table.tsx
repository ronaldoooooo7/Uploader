import { EditOutlined, PlayCircleOutlined, ReloadOutlined, UploadOutlined } from "@ant-design/icons";
import { Alert, App, Button, Card, Flex, Space, Table, Tag, Tooltip, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useEffect, useMemo, useRef, useState } from "react";

import { VisuallyHidden } from "@/components/ui/visually-hidden";
import { describeError } from "@/lib/api-error";
import type { Upload } from "@/types/api";
import { formatBytes, formatDate } from "@/utils/format";

import { useUploads } from "../api/get-uploads";
import { useLeavePageWarning } from "../hooks/use-leave-page-warning";
import { isRunning, useUploadJobs, type UploadJob } from "../stores/upload-jobs";
import { resumeUpload } from "../utils/upload-runner";

import { EditUploadModal } from "./edit-upload-modal";
import { ReadingStatusCell } from "./reading-status-cell";
import { UploadFileModal } from "./upload-file-modal";
import { UploadStatusCell } from "./upload-status-cell";

interface UploadsTableProps {
  /** Something changed (started, resumed, finished): lets the page refresh other widgets. */
  onChanged?: () => void;
}

export function UploadsTable({ onChanged }: UploadsTableProps) {
  const { message } = App.useApp();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editing, setEditing] = useState<Upload | null>(null);
  const resumeInput = useRef<HTMLInputElement>(null);
  const resumeTarget = useRef<Upload | null>(null);

  const uploads = useUploads({ page, pageSize });
  const jobs = useUploadJobs((state) => state.jobs);
  useLeavePageWarning();

  // refresh as soon as one of this tab's uploads changes state
  const statusKey = useMemo(
    () =>
      Object.values(jobs)
        .map((job) => `${job.uploadId}:${job.status}`)
        .join(","),
    [jobs],
  );
  const { refetch } = uploads;
  useEffect(() => {
    if (!statusKey) return;
    void refetch();
    onChanged?.();
  }, [statusKey, refetch, onChanged]);

  const askResume = (upload: Upload) => {
    resumeTarget.current = upload;
    resumeInput.current?.click();
  };

  const onResumeFile = async (file: File | undefined) => {
    const upload = resumeTarget.current;
    if (resumeInput.current) resumeInput.current.value = "";
    if (!file || !upload) return;
    try {
      await resumeUpload(upload, file);
      message.success(`Resuming "${upload.display_name}"`);
    } catch (error) {
      message.error(describeError(error), 8);
    }
  };

  const columns: ColumnsType<Upload> = [
    {
      title: "Name",
      key: "name",
      render: (_, upload) => (
        <Flex vertical>
          <Typography.Text strong>{upload.display_name}</Typography.Text>
          {upload.display_name !== upload.original_filename && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {upload.original_filename}
            </Typography.Text>
          )}
        </Flex>
      ),
    },
    { title: "Size", dataIndex: "size_bytes", render: (value: number) => formatBytes(value), width: 100 },
    {
      title: "Tags",
      dataIndex: "tags",
      render: (tags: string[]) => (tags.length ? tags.map((tag) => <Tag key={tag}>{tag}</Tag>) : "\u2014"),
    },
    { title: "Priority", dataIndex: "priority", width: 80, align: "center" },
    {
      title: "Upload",
      key: "upload",
      render: (_, upload) => <UploadStatusCell upload={upload} job={jobs[upload.id]} />,
    },
    { title: "Reading", key: "reading", render: (_, upload) => <ReadingStatusCell upload={upload} /> },
    { title: "Uploaded by", dataIndex: "created_by", render: (value: string | null) => value ?? "\u2014" },
    { title: "Started", dataIndex: "created_at", render: (value: string) => formatDate(value), width: 140 },
    {
      title: <VisuallyHidden>Actions</VisuallyHidden>,
      key: "actions",
      width: 190,
      render: (_, upload) => (
        <RowActions
          upload={upload}
          job={jobs[upload.id]}
          onResume={() => askResume(upload)}
          onEdit={() => setEditing(upload)}
        />
      ),
    },
  ];

  return (
    <Card
      title="Upload history"
      extra={
        <Space>
          <Button icon={<ReloadOutlined />} onClick={() => void uploads.refetch()}>
            Refresh
          </Button>
          <Button type="primary" icon={<UploadOutlined />} onClick={() => setUploadOpen(true)}>
            Upload file
          </Button>
        </Space>
      }
    >
      {uploads.error && (
        <Alert
          type="error"
          title={describeError(uploads.error)}
          showIcon
          style={{ marginBottom: 16 }}
          role="alert"
        />
      )}
      <Table<Upload>
        rowKey="id"
        size="middle"
        loading={uploads.isPending}
        columns={columns}
        dataSource={uploads.data?.results ?? []}
        scroll={{ x: 1100 }}
        pagination={{
          current: page,
          pageSize,
          total: uploads.data?.count ?? 0,
          showSizeChanger: true,
          showTotal: (count) => `${count} files`,
          onChange: (nextPage, nextSize) => {
            setPage(nextSize !== pageSize ? 1 : nextPage);
            setPageSize(nextSize);
          },
        }}
      />
      <input
        ref={resumeInput}
        type="file"
        hidden
        aria-label="Pick the file to resume"
        onChange={(event) => void onResumeFile(event.target.files?.[0])}
      />
      <UploadFileModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onStarted={() => {
          message.success("Upload started");
          void uploads.refetch();
          onChanged?.();
        }}
      />
      <EditUploadModal upload={editing} onClose={() => setEditing(null)} />
    </Card>
  );
}

interface RowActionsProps {
  upload: Upload;
  job?: UploadJob;
  onResume: () => void;
  onEdit: () => void;
}

function RowActions({ upload, job, onResume, onEdit }: RowActionsProps) {
  const canResume = (upload.state === "paused" || upload.state === "uploading") && !isRunning(job);
  return (
    <Space>
      {canResume && (
        <Tooltip title="Pick the same file again to continue">
          <Button size="small" icon={<PlayCircleOutlined />} onClick={onResume}>
            Resume
          </Button>
        </Tooltip>
      )}
      {upload.is_editable && (
        <Button size="small" icon={<EditOutlined />} onClick={onEdit}>
          Edit
        </Button>
      )}
    </Space>
  );
}
