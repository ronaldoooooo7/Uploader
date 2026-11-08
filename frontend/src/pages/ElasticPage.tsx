import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Table, Tag } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { api, describeError } from "../api/client";
import type { ElasticRecords } from "../api/types";

type Row = ElasticRecords["results"][number];

export default function ElasticPage() {
  const [data, setData] = useState<ElasticRecords | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.elasticRecords(page, pageSize));
      setError("");
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize]);

  useEffect(() => {
    void load();
  }, [load]);

  const columns = (data?.columns ?? []).map((column) => ({
    title: column.label,
    dataIndex: column.key,
    key: column.key,
    render: (value: Row[string]) => (value === null || value === undefined ? "—" : String(value)),
  }));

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
        <Button icon={<ReloadOutlined />} onClick={() => void load()}>
          Refresh
        </Button>
      }
    >
      {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} />}
      <Table<Row>
        rowKey={(_, index) => `${page}-${index}`}
        size="middle"
        loading={loading}
        columns={columns}
        dataSource={data?.results ?? []}
        pagination={{
          current: page,
          pageSize,
          total: data?.count ?? 0,
          showSizeChanger: true,
          pageSizeOptions: [10, 20, 50, 100, 200],
          showTotal: (count) => (data?.count_is_lower_bound ? `${count}+ records (first ${count} shown)` : `${count} records`),
          onChange: (nextPage, nextSize) => {
            setPage(nextSize !== pageSize ? 1 : nextPage);
            setPageSize(nextSize);
          },
        }}
      />
    </Card>
  );
}
