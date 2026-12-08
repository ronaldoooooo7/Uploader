import { WarningOutlined } from "@ant-design/icons";
import { Card, Progress, Statistic, Tooltip, Typography } from "antd";
import type { ReactNode } from "react";

import type { Stats } from "@/types/api";
import { formatBytes, formatCount, formatNumber, SEP } from "@/utils/format";

import { useStats } from "../api/get-stats";

function SummaryCard({ title, loading, children }: { title: string; loading: boolean; children: ReactNode }) {
  return (
    <div className="summary-item">
      <Card
        className="summary-card"
        loading={loading}
        size="small"
        title={title}
        style={{ height: "100%", display: "flex", flexDirection: "column" }}
        styles={{ body: { flex: 1 } }}
      >
        {children}
      </Card>
    </div>
  );
}

/** Six cards on top of the Upload History page (FR9, D33). */
export function SummaryCards() {
  const { data: stats, isPending } = useStats();
  return <SummaryCardsView stats={stats ?? null} loading={isPending} />;
}

export function SummaryCardsView({ stats, loading }: { stats: Stats | null; loading: boolean }) {
  const storage = stats?.storage;
  const current = stats?.reading.current;
  return (
    <div className="summary-grid" role="region" aria-label="Summary">
      <SummaryCard title="Stored" loading={loading}>
        <Statistic value={formatBytes(stats?.stored.bytes ?? 0)} />
        <Typography.Text type="secondary" title={formatNumber(stats?.stored.files)}>
          {formatCount(stats?.stored.files)} files
        </Typography.Text>
      </SummaryCard>
      <SummaryCard title="Storage" loading={loading}>
        {storage ? (
          <>
            <Statistic value={formatBytes(storage.free_bytes)} suffix="free" />
            <Tooltip title={`${formatBytes(storage.used_bytes)} of ${formatBytes(storage.total_bytes)} used`}>
              <Progress percent={storage.used_percent ?? 0} size="small" aria-label="Storage used" />
            </Tooltip>
          </>
        ) : (
          <Typography.Text type="warning">
            <WarningOutlined aria-hidden /> {stats?.storage_error || "Not available"}
          </Typography.Text>
        )}
      </SummaryCard>
      <SummaryCard title="Uploads in progress" loading={loading}>
        <Statistic
          value={stats?.uploads.slots_in_use ?? 0}
          suffix={`/ ${stats?.uploads.slots_max ?? 0}`}
          formatter={(value) => formatCount(Number(value ?? 0))}
        />
        <Typography.Text type="secondary">
          {formatBytes(stats?.uploads.pending_bytes ?? 0)} still to upload{SEP}
          {formatCount(stats?.files.paused)} paused
        </Typography.Text>
      </SummaryCard>
      <SummaryCard title="Waiting to be read" loading={loading}>
        <Statistic
          value={stats?.files.queued ?? 0}
          suffix="files"
          formatter={(value) => formatCount(Number(value ?? 0))}
        />
      </SummaryCard>
      <SummaryCard title="Reading now" loading={loading}>
        {current ? (
          <>
            <Typography.Text strong ellipsis style={{ display: "block" }}>
              {current.display_name}
            </Typography.Text>
            <Typography.Text type="secondary">
              <span title={formatNumber(current.lines_read)}>
                {formatCount(current.lines_read)} lines read
              </span>
              {SEP}
              <span title={formatNumber(current.lines_accepted)}>
                {formatCount(current.lines_accepted)} accepted
              </span>
            </Typography.Text>
            {current.reader_error && (
              <Tooltip title={current.reader_error}>
                <Typography.Text type="warning" style={{ display: "block" }}>
                  <WarningOutlined aria-hidden /> Reader status not available
                </Typography.Text>
              </Tooltip>
            )}
          </>
        ) : (
          <Typography.Text type="secondary">Nothing is being read</Typography.Text>
        )}
      </SummaryCard>
      <SummaryCard title="Read" loading={loading}>
        <Statistic
          value={stats?.files.read_done ?? 0}
          suffix="files"
          formatter={(value) => formatCount(Number(value ?? 0))}
        />
        <Typography.Text type="secondary">
          <span title={formatNumber(stats?.reading.lines_read)}>
            {formatCount(stats?.reading.lines_read)} lines
          </span>
          {SEP}
          <span title={formatNumber(stats?.reading.lines_accepted)}>
            {formatCount(stats?.reading.lines_accepted)} accepted
          </span>
        </Typography.Text>
      </SummaryCard>
    </div>
  );
}
