import { Card, Col, Progress, Row, Statistic, Tooltip, Typography } from "antd";
import { WarningOutlined } from "@ant-design/icons";
import type { Stats } from "../api/types";
import { formatBytes, formatNumber } from "../format";

export default function SummaryCards({ stats }: { stats: Stats | null }) {
  const loading = stats === null;
  const storage = stats?.storage;
  const current = stats?.reading.current;
  return (
    <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
      <Col xs={24} sm={12} xl={4}>
        <Card loading={loading} size="small" title="Stored">
          <Statistic value={formatBytes(stats?.stored.bytes ?? 0)} />
          <Typography.Text type="secondary">{formatNumber(stats?.stored.files)} files</Typography.Text>
        </Card>
      </Col>
      <Col xs={24} sm={12} xl={4}>
        <Card loading={loading} size="small" title="Storage">
          {storage ? (
            <>
              <Statistic value={formatBytes(storage.free_bytes)} suffix="free" />
              <Tooltip title={`${formatBytes(storage.used_bytes)} of ${formatBytes(storage.total_bytes)} used`}>
                <Progress percent={storage.used_percent ?? 0} size="small" />
              </Tooltip>
            </>
          ) : (
            <Typography.Text type="warning">
              <WarningOutlined /> {stats?.storage_error || "Not available"}
            </Typography.Text>
          )}
        </Card>
      </Col>
      <Col xs={24} sm={12} xl={4}>
        <Card loading={loading} size="small" title="Uploads in progress">
          <Statistic value={stats?.uploads.slots_in_use ?? 0} suffix={`/ ${stats?.uploads.slots_max ?? 0}`} />
          <Typography.Text type="secondary">
            {formatBytes(stats?.uploads.pending_bytes ?? 0)} still to upload · {formatNumber(stats?.files.paused)} paused
          </Typography.Text>
        </Card>
      </Col>
      <Col xs={24} sm={12} xl={4}>
        <Card loading={loading} size="small" title="Waiting to be read">
          <Statistic value={stats?.files.queued ?? 0} suffix="files" />
        </Card>
      </Col>
      <Col xs={24} sm={12} xl={4}>
        <Card loading={loading} size="small" title="Reading now">
          {current ? (
            <>
              <Typography.Text strong ellipsis style={{ display: "block" }}>
                {current.display_name}
              </Typography.Text>
              <Typography.Text type="secondary">
                {formatNumber(current.lines_read)} lines read · {formatNumber(current.lines_accepted)} accepted
              </Typography.Text>
              {current.reader_error && (
                <Tooltip title={current.reader_error}>
                  <Typography.Text type="warning" style={{ display: "block" }}>
                    <WarningOutlined /> Reader status not available
                  </Typography.Text>
                </Tooltip>
              )}
            </>
          ) : (
            <Typography.Text type="secondary">Nothing is being read</Typography.Text>
          )}
        </Card>
      </Col>
      <Col xs={24} sm={12} xl={4}>
        <Card loading={loading} size="small" title="Read">
          <Statistic value={stats?.files.read_done ?? 0} suffix="files" />
          <Typography.Text type="secondary">
            {formatNumber(stats?.reading.lines_read)} lines · {formatNumber(stats?.reading.lines_accepted)} accepted
          </Typography.Text>
        </Card>
      </Col>
    </Row>
  );
}
