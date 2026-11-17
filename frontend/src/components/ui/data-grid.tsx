import { ClearOutlined, SearchOutlined } from "@ant-design/icons";
import { Button, DatePicker, Flex, Input, Select, Table } from "antd";
import type { TableProps } from "antd";
import dayjs from "dayjs";
import type { ReactNode } from "react";

import { DEFAULT_GRID_ORDERING, type GridFilters, type useGridQuery } from "@/lib/use-grid-query";

const DAY = "YYYY-MM-DD";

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
    <Flex wrap="wrap" gap={8} align="center">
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
      {beforeDate}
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
      {extra}
      <Flex gap={8} style={{ marginLeft: "auto" }} align="center">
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
    <Table<T>
      rowKey="id"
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
