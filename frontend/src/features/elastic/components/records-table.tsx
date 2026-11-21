import { ReloadOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Table, Tag } from "antd";
import { useMemo, useState } from "react";

import { describeError } from "@/lib/api-error";
import type { ElasticRecords, ElasticValue } from "@/types/api";

import { useRecords } from "../api/get-records";

type Row = ElasticRecords["results"][number];

/** Generic table: columns come from the API, so real Elasticsearch data needs no UI change (D13). */
export function RecordsTable() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const records = useRecords({ page, pageSize });
  const data = records.data;

  const columns = useMemo(
    () =>
      (data?.columns ?? []).map((column) => ({
        title: column.label,
        dataIndex: column.key,
        key: column.key,
        render: (value: ElasticValue) => (value === null || value === undefined ? "\u2014" : String(value)),
      })),
    [data?.columns],
  );

  return (
    <Card
      title={
        <>
          Elastic data{" "}
          {data?.source === "sample" && (
            <Tag color="gold" style={{ marginLeft: 8 }}>
              Sample data
            </Tag>
          )}
        </>
      }
      extra={
        <Button icon={<ReloadOutlined />} onClick={() => void records.refetch()}>
          Refresh
        </Button>
      }
    >
      {records.error && (
        <Alert
          type="error"
          title={describeError(records.error)}
          showIcon
          style={{ marginBottom: 16 }}
          role="alert"
        />
      )}
      <Table<Row>
        rowKey={(_, index) => `${page}-${index}`}
        size="middle"
        scroll={{ x: "max-content" }}
        loading={records.isFetching}
        columns={columns}
        dataSource={data?.results ?? []}
        pagination={{
          current: page,
          pageSize,
          total: data?.count ?? 0,
          showSizeChanger: true,
          pageSizeOptions: [10, 20, 50, 100, 200],
          showTotal: (count) =>
            data?.count_is_lower_bound ? `${count}+ records (first ${count} shown)` : `${count} records`,
          onChange: (nextPage, nextSize) => {
            setPage(nextSize !== pageSize ? 1 : nextPage);
            setPageSize(nextSize);
          },
        }}
      />
    </Card>
  );
}
