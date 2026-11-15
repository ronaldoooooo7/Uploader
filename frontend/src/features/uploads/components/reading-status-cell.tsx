import { WarningOutlined } from "@ant-design/icons";
import { Flex, Space, Tag, Tooltip, Typography } from "antd";
import type { CSSProperties } from "react";

import type { Upload } from "@/types/api";
import { formatNumber } from "@/utils/format";

/** Reserves a line that has no content (keeps the row height fixed across sorts/filters). */
const HIDDEN: CSSProperties = { visibility: "hidden" };

/**
 * Fixed 3-line layout (status / lines read / error) at a fixed width, so rows keep the same
 * size when the table content changes (sort/filter) and the table does not jump.
 */
export function ReadingStatusCell({ upload }: { upload: Upload }) {
  const lines =
    upload.lines_read === null
      ? null
      : `${formatNumber(upload.lines_read)} read \u00b7 ${formatNumber(upload.lines_accepted)} accepted`;
  const inactive = upload.state === "uploading" || upload.state === "paused" || upload.state === "expired";

  return (
    <Flex vertical gap={2} style={{ width: 170 }}>
      {inactive ? (
        <Typography.Text type="secondary">{"\u2014"}</Typography.Text>
      ) : (
        <Space size={4} wrap>
          {upload.state === "queued" && (
            <Tag>Waiting{upload.requeue_count ? ` (returned ${upload.requeue_count}\u00d7)` : ""}</Tag>
          )}
          {upload.state === "reading" && <Tag color="processing">Reading</Tag>}
          {upload.state === "read_done" && <Tag color="success">Done</Tag>}
        </Space>
      )}
      <Typography.Text
        style={{
          fontSize: 12,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          ...(lines ? {} : HIDDEN),
        }}
      >
        {lines ?? "\u00a0"}
      </Typography.Text>
      {upload.reader_error ? (
        <Tooltip title={upload.reader_error}>
          <Typography.Text type="warning" style={{ fontSize: 12 }}>
            <WarningOutlined aria-hidden /> Reader status not available
          </Typography.Text>
        </Tooltip>
      ) : (
        <Typography.Text style={{ fontSize: 12, ...HIDDEN }}>{"\u00a0"}</Typography.Text>
      )}
    </Flex>
  );
}
