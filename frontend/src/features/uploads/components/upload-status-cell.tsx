import { WarningOutlined } from "@ant-design/icons";
import { Flex, Progress, Space, Tag, Typography } from "antd";

import type { Upload } from "@/types/api";
import { formatBytes, formatDuration, SEP } from "@/utils/format";

import { isRunning, type UploadJob } from "../stores/upload-jobs";

const STATE_COLORS: Record<Upload["state"], string> = {
  uploading: "processing",
  paused: "warning",
  queued: "success",
  reading: "processing",
  read_done: "success",
  expired: "default",
};

/** Upload state + progress. Live bytes come from this tab's job, if it is sending the file. */
export function UploadStatusCell({ upload, job }: { upload: Upload; job?: UploadJob }) {
  const live = isRunning(job);
  const uploaded = live && job ? job.uploadedBytes : upload.uploaded_bytes;
  const percent = upload.size_bytes
    ? Math.floor((Math.min(uploaded, upload.size_bytes) * 1000) / upload.size_bytes) / 10
    : 0;
  const unfinished = upload.state === "uploading" || upload.state === "paused";

  return (
    <Flex vertical gap={2} style={{ minWidth: 200 }}>
      <Space size={4}>
        <Tag color={STATE_COLORS[upload.state]}>{upload.state_label}</Tag>
        {job?.status === "error" && <Tag color="error">Stopped in this browser</Tag>}
      </Space>
      {job?.error && (
        <Typography.Text
          type={job.status === "error" ? "danger" : "warning"}
          style={{ fontSize: 12, maxWidth: 360 }}
          role="status"
        >
          <WarningOutlined aria-hidden /> {job.error}
        </Typography.Text>
      )}
      {unfinished && (
        <>
          <Progress
            percent={percent}
            size="small"
            status={live ? "active" : "normal"}
            aria-label={`${percent}% uploaded`}
          />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {formatBytes(uploaded)} of {formatBytes(upload.size_bytes)}
            {SEP}
            {formatBytes(upload.size_bytes - uploaded)} left
            {upload.state === "uploading" &&
              upload.estimated_seconds_left !== null &&
              ` \u00b7 ~${formatDuration(upload.estimated_seconds_left)}`}
          </Typography.Text>
        </>
      )}
      {upload.state === "expired" && (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Stopped too long ago; upload the file again.
        </Typography.Text>
      )}
    </Flex>
  );
}
