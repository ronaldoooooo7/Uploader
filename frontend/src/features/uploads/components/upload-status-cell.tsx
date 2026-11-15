import { WarningOutlined } from "@ant-design/icons";
import { Flex, Progress, Space, Tag, Typography } from "antd";
import type { CSSProperties } from "react";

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

/** Reserves a line that has no content (keeps the row height fixed across sorts/filters). */
const HIDDEN: CSSProperties = { visibility: "hidden" };

/**
 * Fixed 3-line layout (status / progress / details) at a fixed width, so rows keep the same
 * size when the table content changes (sort/filter) and the table does not jump.
 */
export function UploadStatusCell({ upload, job }: { upload: Upload; job?: UploadJob }) {
  const live = isRunning(job);
  const uploaded = live && job ? job.uploadedBytes : upload.uploaded_bytes;
  const percent = upload.size_bytes
    ? Math.floor((Math.min(uploaded, upload.size_bytes) * 1000) / upload.size_bytes) / 10
    : 0;
  const unfinished = upload.state === "uploading" || upload.state === "paused";

  return (
    <Flex vertical gap={2} style={{ width: 230 }}>
      <Space size={4} wrap>
        <Tag color={STATE_COLORS[upload.state]}>{upload.state_label}</Tag>
        {job?.status === "error" && <Tag color="error">Stopped in this browser</Tag>}
      </Space>
      <Progress
        percent={percent}
        size="small"
        status={live ? "active" : "normal"}
        aria-label={`${percent}% uploaded`}
        style={unfinished ? undefined : HIDDEN}
      />
      <Typography.Text
        type={job?.error ? "danger" : "secondary"}
        ellipsis={{ tooltip: true }}
        style={{
          fontSize: 12,
          // one line only (clamped), so long details never grow the row height
          whiteSpace: "nowrap",
          overflow: "hidden",
          ...(job?.error || unfinished || upload.state === "expired" ? {} : HIDDEN),
        }}
      >
        {job?.error ? (
          <>
            <WarningOutlined aria-hidden /> {job.error}
          </>
        ) : unfinished ? (
          <>
            {formatBytes(uploaded)} of {formatBytes(upload.size_bytes)}
            {SEP}
            {formatBytes(upload.size_bytes - uploaded)} left
            {upload.state === "uploading" &&
              upload.estimated_seconds_left !== null &&
              ` \u00b7 ~${formatDuration(upload.estimated_seconds_left)}`}
          </>
        ) : upload.state === "expired" ? (
          "Stopped too long ago; upload the file again."
        ) : (
          "\u00a0"
        )}
      </Typography.Text>
    </Flex>
  );
}
