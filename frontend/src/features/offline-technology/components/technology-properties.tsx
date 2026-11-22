import { ClearOutlined, PlusOutlined, SearchOutlined, UploadOutlined } from "@ant-design/icons";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Card, Flex, Input, Select, Space } from "antd";
import type { TableProps } from "antd";
import { useState } from "react";

import { DataGrid, GridFilterField } from "@/components/ui/data-grid";
import { describeError } from "@/lib/api-error";
import { useGridDraft, useGridQuery } from "@/lib/use-grid-query";

import {
  deleteTechnologyProperty,
  propertyQueryKey,
  useTechnologyProperties,
  type TechnologyProperty,
} from "../api/get-technology-properties";
import { sensitivityLabels, sensitivityOptions } from "../utils/sensitivity";
import { EditTechnologyDialog } from "./edit-technology-dialog";
import { ImportTechnologyDialog } from "./import-technology-dialog";

const fields = [
  { key: "pattern", label: "Path pattern", width: 360 },
  { key: "technology", label: "Technology", width: 240 },
] as const;

export function TechnologyProperties() {
  const grid = useGridQuery();
  const properties = useTechnologyProperties(grid.params);
  const queryClient = useQueryClient();
  const { message, modal } = App.useApp();
  const [edit, setEdit] = useState<TechnologyProperty | "new" | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const applied = {
    pattern: grid.params.get("pattern") ?? "",
    technology: grid.params.get("technology") ?? "",
    sensitivity: grid.params.get("sensitivity")?.toLowerCase() || null,
  };
  const [draft, setDraft] = useGridDraft(applied);
  const apply = () =>
    grid.apply({
      pattern: draft.pattern.trim(),
      technology: draft.technology.trim(),
      sensitivity: draft.sensitivity,
    });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: propertyQueryKey });

  function confirmDelete(property: TechnologyProperty) {
    modal.confirm({
      title: "Delete property?",
      content: `${property.pattern} | ${property.technology}`,
      okText: "Delete",
      okButtonProps: { danger: true },
      async onOk() {
        try {
          await deleteTechnologyProperty(property.id);
          if (properties.data?.results.length === 1 && grid.page > 1)
            grid.paginate(grid.page - 1, grid.pageSize);
          refresh();
          void message.success("Property deleted");
        } catch (error) {
          void message.error(describeError(error));
        }
      },
    });
  }

  const columns: TableProps<TechnologyProperty>["columns"] = [
    ...fields.map(({ key, label, width }) => ({
      title: label,
      dataIndex: key,
      key,
      width,
      sorter: true,
      sortOrder: grid.sortOrderFor(key),
      ellipsis: true,
    })),
    {
      title: "Sensitivity",
      key: "sensitivity",
      width: 140,
      sorter: true,
      sortOrder: grid.sortOrderFor("sensitivity"),
      render: (_, property) => sensitivityLabels[property.sensitivity],
    },
    {
      title: "Actions",
      key: "actions",
      width: 160,
      render: (_, property) => (
        <Space>
          <Button size="small" onClick={() => setEdit(property)}>
            Edit
          </Button>
          <Button size="small" danger onClick={() => confirmDelete(property)}>
            Delete
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <Card
      title="Offline technology property"
      extra={
        <Space wrap>
          <Button icon={<UploadOutlined />} onClick={() => setImportOpen(true)}>
            Import CSV
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEdit("new")}>
            Add property
          </Button>
        </Space>
      }
    >
      <Flex className="grid-filter-bar" wrap="wrap" align="end" gap={12} style={{ marginBottom: 16 }}>
        {fields.map(({ key, label }) => (
          <GridFilterField key={key} label={label}>
            <Input
              allowClear
              prefix={<SearchOutlined />}
              placeholder={label}
              aria-label={`Filter by ${label.toLowerCase()}`}
              style={{ width: 200 }}
              value={draft[key]}
              onChange={(event) => {
                const value = event.target.value;
                setDraft((current) => ({ ...current, [key]: value }));
              }}
              onPressEnter={apply}
            />
          </GridFilterField>
        ))}
        <GridFilterField label="Sensitivity">
          <Select
            allowClear
            placeholder="Sensitivity"
            aria-label="Filter by sensitivity"
            style={{ width: 160 }}
            value={draft.sensitivity ?? undefined}
            options={sensitivityOptions}
            onChange={(sensitivity) =>
              setDraft((current) => ({ ...current, sensitivity: sensitivity ?? null }))
            }
          />
        </GridFilterField>
        <Flex className="grid-filter-actions" gap={8} wrap="wrap">
          <Button type="primary" onClick={apply}>
            Apply
          </Button>
          <Button
            type="text"
            icon={<ClearOutlined />}
            onClick={() => {
              setDraft(() => ({ pattern: "", technology: "", sensitivity: null }));
              grid.reset();
            }}
          >
            Reset
          </Button>
        </Flex>
      </Flex>
      {properties.error && (
        <Alert title={describeError(properties.error)} type="error" showIcon style={{ marginBottom: 16 }} />
      )}
      <DataGrid
        grid={grid}
        columns={columns}
        rows={properties.data?.results ?? []}
        total={properties.data?.count ?? 0}
        loading={properties.isPending}
        itemLabel="properties"
        width={900}
      />
      {edit && (
        <EditTechnologyDialog
          property={edit === "new" ? undefined : edit}
          onClose={() => setEdit(null)}
          onDone={refresh}
        />
      )}
      {importOpen && <ImportTechnologyDialog onClose={() => setImportOpen(false)} onDone={refresh} />}
    </Card>
  );
}
