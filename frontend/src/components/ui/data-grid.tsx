import { ClearOutlined, SearchOutlined } from "@ant-design/icons";
import { Button, DatePicker, Flex, Input, Select } from "antd";
import type { TableProps } from "antd";
import dayjs from "dayjs";
import type { ReactNode } from "react";

import { DEFAULT_GRID_ORDERING, type GridFilters, type useGridQuery } from "@/lib/use-grid-query";
import { ResponsiveTable } from "./responsive-table";

const DAY = "YYYY-MM-DD";

/** Persistent visual label; each control retains its own accessible name. */
export function GridFilterField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid-filter-field">
      <span className="grid-filter-label">{label}</span>
      {children}
    </div>
  );
}

export function GridFilterBar<State extends string>({
  draft,
  onChange,
  onApply,
  onReset,
  active,
  states,
  stateLabel,
  beforeDate,
  extra,
  actions,
}: {
  draft: GridFilters<State>;
  onChange: (patch: Partial<GridFilters<State>>) => void;
  onApply: () => void;
  onReset: () => void;
  active: boolean;
  states: { value: State; label: string }[];
  stateLabel: string;
  beforeDate?: ReactNode;
  extra?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Flex className="grid-filter-bar" wrap="wrap" gap={12} align="end">
      <GridFilterField label="Name">
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="Name"
          aria-label="Filter by name"
          style={{ width: 200 }}
          value={draft.name}
          onChange={(event) => onChange({ name: event.target.value })}
          onPressEnter={onApply}
        />
      </GridFilterField>
      {beforeDate}
      <GridFilterField label="Started date range">
        <DatePicker.RangePicker
          allowClear
          format={DAY}
          value={[
            draft.startedAfter ? dayjs(draft.startedAfter) : null,
            draft.startedBefore ? dayjs(draft.startedBefore) : null,
          ]}
          onChange={(range) =>
            onChange({
              startedAfter: range?.[0]?.format(DAY) ?? null,
              startedBefore: range?.[1]?.format(DAY) ?? null,
            })
          }
        />
      </GridFilterField>
      <GridFilterField label={stateLabel}>
        <Select
          mode="multiple"
          allowClear
          placeholder={stateLabel}
          aria-label={`Filter by ${stateLabel.toLowerCase()}`}
          style={{ minWidth: 190 }}
          value={draft.states}
          options={states}
          maxTagCount="responsive"
          onChange={(values: State[]) => onChange({ states: values })}
        />
      </GridFilterField>
      {extra}
      <Flex className="grid-filter-actions" gap={8} wrap="wrap" align="center">
        <Button type="primary" onClick={onApply}>
          Apply
        </Button>
        <Button type="text" icon={<ClearOutlined />} disabled={!active} onClick={onReset}>
          Reset
        </Button>
        {actions}
      </Flex>
    </Flex>
  );
}

export function DataGrid<T extends { id: string | number }>({
  grid,
  columns,
  rows,
  total,
  loading,
  itemLabel,
  width,
  sortKeys = {},
}: {
  grid: ReturnType<typeof useGridQuery>;
  columns: TableProps<T>["columns"];
  rows: T[];
  total: number;
  loading: boolean;
  itemLabel: string;
  width: number;
  sortKeys?: Record<string, string>;
}) {
  const onChange: TableProps<T>["onChange"] = (_, __, sorter, extra) => {
    if (extra.action !== "sort") return;
    const result = Array.isArray(sorter) ? sorter[0] : sorter;
    const column = String(result?.columnKey ?? result?.field ?? "");
    if (!result?.order) grid.sort(DEFAULT_GRID_ORDERING);
    else if (column) grid.sort((result.order === "descend" ? "-" : "") + (sortKeys[column] ?? column));
  };
  return (
    <ResponsiveTable<T>
      rowKey="id"
      showSorterTooltip={false}
      size="middle"
      tableLayout="fixed"
      scroll={{ x: width }}
      columns={columns}
      dataSource={rows}
      loading={loading}
      onChange={onChange}
      pagination={{
        current: grid.page,
        pageSize: grid.pageSize,
        total,
        showSizeChanger: true,
        showTotal: (count) => `${count} ${itemLabel}`,
        onChange: grid.paginate,
      }}
    />
  );
}
