import { Table, type TableProps } from "antd";

export function ResponsiveTable<Row extends object>({
  columns = [],
  scroll,
  className,
  ...props
}: TableProps<Row>) {
  const weights = columns.map((column) => (typeof column.width === "number" ? column.width : 140));
  const total = weights.reduce((sum, width) => sum + width, 0);
  const minimum = Math.min(
    typeof scroll?.x === "number" ? scroll.x : Infinity,
    Math.max(280, columns.length * 106),
  );
  return (
    <Table<Row>
      {...props}
      className={["responsive-table", className].filter(Boolean).join(" ")}
      tableLayout="fixed"
      columns={columns.map((column, index) => ({ ...column, width: (100 * weights[index]) / total + "%" }))}
      scroll={{ ...scroll, x: minimum }}
    />
  );
}
