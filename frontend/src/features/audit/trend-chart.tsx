import { Card, Space, Typography } from "antd";
import { Link } from "react-router-dom";

type Series = { label: string; color: string; values: { count: number; url: string }[] };
export function TrendChart({ title, dates, series }: { title: string; dates: string[]; series: Series[] }) {
  const peak = Math.max(1, ...series.flatMap((s) => s.values.map((v) => v.count)));
  const kind = series.length === 1 ? "line" : series[0].label === "Queued" ? "area" : "mixed";
  const upper =
    kind === "area"
      ? Math.max(1, ...dates.map((_, i) => series.reduce((n, s) => n + s.values[i].count, 0)))
      : peak;
  const x = (i: number) => 20 + ((i + 0.5) * 460) / dates.length,
    y = (n: number) => 118 - (100 * n) / upper;
  const path = (values: number[]) => values.map((v, i) => (i ? "L" : "M") + x(i) + "," + y(v)).join(" ");
  return (
    <Card title={title}>
      <Space wrap>
        {series.map((s) => (
          <Typography.Text key={s.label}>
            <span className="audit-swatch" style={{ background: s.color }} />
            {s.label}
          </Typography.Text>
        ))}
      </Space>
      <svg className="sample-trend-chart" role="group" aria-label={title} viewBox="0 0 490 134">
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1="19" x2="484" y1={y(upper * f)} y2={y(upper * f)} stroke="#e2e8f0" />
            <text x="0" y={y(upper * f) + 3} fontSize="10" fill="currentColor">
              {Math.round(upper * f)}
            </text>
          </g>
        ))}
        {kind === "area" &&
          [...series].reverse().map((s, reverseIndex) => {
            const index = series.length - 1 - reverseIndex;
            const heights = dates.map((_, i) =>
              series.slice(0, index + 1).reduce((n, v) => n + v.values[i].count, 0),
            );
            return (
              <path
                key={s.label}
                d={path(heights) + " L" + x(dates.length - 1) + ",118 L" + x(0) + ",118 Z"}
                fill={s.color}
                opacity=".38"
                stroke={s.color}
              />
            );
          })}
        {series.map((s, j) => {
          const bars = kind === "mixed" && j === 0;
          const heights = dates.map((_, i) =>
            kind === "area"
              ? series.slice(0, j + 1).reduce((n, v) => n + v.values[i].count, 0)
              : s.values[i].count,
          );
          return (
            <g key={s.label}>
              {!bars && <path d={path(heights)} fill="none" stroke={s.color} strokeWidth="2" />}
              {s.values.map((v, i) => {
                const label = dates[i].slice(0, 10) + ": " + v.count + " " + s.label.toLowerCase();
                const w = 340 / dates.length;
                return (
                  <Link key={dates[i]} to={v.url} aria-label={label}>
                    <title>{label}</title>
                    {bars ? (
                      <rect
                        x={x(i) - w / 2}
                        width={w}
                        y={y(v.count)}
                        height={Math.max(2, 118 - y(v.count))}
                        rx="1"
                        fill={s.color}
                      />
                    ) : (
                      <>
                        <circle cx={x(i)} cy={y(heights[i])} r="3" fill={s.color} />
                        <circle cx={x(i)} cy={y(heights[i])} r="7" fill="transparent" />
                      </>
                    )}
                  </Link>
                );
              })}
            </g>
          );
        })}
      </svg>
      <div className="audit-trend-axis">
        <span>{dates[0].slice(0, 10)}</span>
        <span>{dates[dates.length - 1].slice(0, 10)}</span>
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
        {total}
      </text>
    </svg>
  );
}
