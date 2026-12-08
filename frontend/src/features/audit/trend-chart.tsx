import { Card, Space } from "antd";
import { Link } from "react-router-dom";

import { formatCount } from "@/utils/format";

type Series = { label: string; color: string; href: string; values: { count: number; url: string }[] };

export function TrendChart({
  title,
  dates,
  series,
  summary,
  stacked = false,
}: {
  title: string;
  dates: string[];
  series: Series[];
  summary?: string;
  stacked?: boolean;
}) {
  const data = dates.map((_, i) => series.map((s) => s.values[i].count));
  const upper = Math.max(
    1,
    ...data.map((counts) => (stacked ? counts.reduce((sum, count) => sum + count, 0) : Math.max(...counts))),
  );
  const slot = 460 / dates.length;
  const width = Math.max(1, (slot * 0.74) / (stacked ? 1 : series.length));
  const y = (n: number) => 118 - (100 * n) / upper;
  const dateLabel = (value: string) =>
    new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
  return (
    <Card title={title} className="overview-panel-card">
      {summary && <p>{summary}</p>}
      <Space wrap>
        {series.map((s) => (
          <Link key={s.label} to={s.href}>
            <span className="audit-swatch" style={{ background: s.color }} />
            {s.label}
          </Link>
        ))}
      </Space>
      <svg className="sample-trend-chart" role="group" aria-label={title} viewBox="0 0 490 134">
        {[0, 0.5, 1].map((fraction) => (
          <g key={fraction}>
            <line x1="19" x2="484" y1={y(upper * fraction)} y2={y(upper * fraction)} stroke="#e2e8f0" />
            <text x="0" y={y(upper * fraction) + 3} fontSize="10" fill="currentColor">
              {formatCount(Math.round(upper * fraction))}
            </text>
          </g>
        ))}
        {series.map((s, j) => (
          <g key={s.label}>
            {s.values.map((value, i) => {
              const before = stacked ? data[i].slice(0, j).reduce((sum, count) => sum + count, 0) : 0;
              const label = dates[i].slice(0, 10) + ": " + value.count + " " + s.label.toLowerCase();
              if (stacked && !value.count) return null;
              return (
                <Link key={dates[i]} to={value.url} aria-label={label}>
                  <title>{label}</title>
                  <rect
                    x={20 + (i + 0.13) * slot + (stacked ? 0 : j * width)}
                    width={width}
                    y={y(before + value.count)}
                    height={Math.max(2, y(before) - y(before + value.count))}
                    rx="1"
                    fill={s.color}
                  />
                </Link>
              );
            })}
          </g>
        ))}
      </svg>
      <div className="audit-trend-axis">
        <span>{dateLabel(dates[0])}</span>
        <span>{dateLabel(dates[dates.length - 1])}</span>
      </div>
    </Card>
  );
}
export function StatusDonut({
  values,
}: {
  values: { status: string; value: number; color: string; url: string }[];
}) {
  const total = values.reduce((n, v) => n + v.value, 0);
  return (
    <svg className="sample-donut" viewBox="0 0 120 120" role="group" aria-label="Audit status distribution">
      <circle cx="60" cy="60" r="44" stroke="#e2e8f0" strokeWidth="16" fill="none" />
      {values.map((v, i) => {
        if (!v.value) return null;
        const share = (100 * v.value) / total,
          offset = (values.slice(0, i).reduce((n, s) => n + s.value, 0) * 100) / total;
        return (
          <Link key={v.status} to={v.url} aria-label={v.value + " " + v.status + " records"}>
            <title>
              {v.value} {v.status}
            </title>
            <circle
              cx="60"
              cy="60"
              r="44"
              pathLength="100"
              strokeDasharray={share + " " + (100 - share)}
              strokeDashoffset={-offset}
              transform="rotate(-90 60 60)"
              fill="none"
              stroke={v.color}
              strokeWidth="16"
              pointerEvents="visibleStroke"
            />
          </Link>
        );
      })}
      <text x="60" y="65" textAnchor="middle" fontSize="16" fill="currentColor">
        {formatCount(total)}
      </text>
    </svg>
  );
}
