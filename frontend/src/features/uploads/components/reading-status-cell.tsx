import { WarningOutlined } from "@ant-design/icons";
import { Flex, Tag, Tooltip, Typography } from "antd";

import type { Upload } from "@/types/api";
import { formatNumber } from "@/utils/format";

export function ReadingStatusCell({ upload }: { upload: Upload }) {
  if (upload.state === "uploading" || upload.state === "paused" || upload.state === "expired") {
    return <Typography.Text type="secondary">{"\u2014"}</Typography.Text>;
  }
  const lines =
    upload.lines_read === null
      ? null
      : `${formatNumber(upload.lines_read)} read \u00b7 ${formatNumber(upload.lines_accepted)} accepted`;

  return (
    <Flex vertical gap={2}>
      {upload.state === "queued" && (
        <Tag>Waiting{upload.requeue_count ? ` (returned ${upload.requeue_count}\u00d7)` : ""}</Tag>
      )}
      {upload.state === "reading" && <Tag color="processing">Reading</Tag>}
      {upload.state === "read_done" && <Tag color="success">Done</Tag>}
      {lines && <Typography.Text style={{ fontSize: 12 }}>{lines}</Typography.Text>}
      {upload.reader_error && (
        <Tooltip title={upload.reader_error}>
          <Typography.Text type="warning" style={{ fontSize: 12 }}>
            <WarningOutlined aria-hidden /> Reader status not available
          </Typography.Text>
        </Tooltip>
      )}
    </Flex>
  );
}
