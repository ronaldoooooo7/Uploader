import {
  ClearOutlined,
  DownOutlined,
  EditOutlined,
  PlayCircleOutlined,
  SearchOutlined,
  UploadOutlined,
  UpOutlined,
} from "@ant-design/icons";
import {
  Alert,
  App,
  Button,
  Card,
  DatePicker,
  Flex,
  Input,
  Select,
  Slider,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import type { ColumnsType, TablePaginationConfig } from "antd/es/table";
import type { SorterResult } from "antd/es/table/interface";
import dayjs, { type Dayjs } from "dayjs";
import { useEffect, useMemo, useRef, useState } from "react";

import { VisuallyHidden } from "@/components/ui/visually-hidden";
import { describeError } from "@/lib/api-error";
import type { Upload, UploadState } from "@/types/api";
import { formatBytes, formatDate } from "@/utils/format";

import { useUploads, type UploadsQuery } from "../api/get-uploads";
import { useLeavePageWarning } from "../hooks/use-leave-page-warning";
import { isRunning, useUploadJobs, type UploadJob } from "../stores/upload-jobs";
import { resumeUpload } from "../utils/upload-runner";

import { EditUploadModal } from "./edit-upload-modal";
import { ReadingStatusCell } from "./reading-status-cell";
import { UploadFileModal } from "./upload-file-modal";
import { UploadStatusCell } from "./upload-status-cell";

interface UploadsTableProps {
  /** Something changed (started, resumed, finished): lets the page refresh other widgets. */
  onChanged?: () => void;
}

/**
 * Filters are held in two places: `draft` (what the user is typing/selecting in the bar) and
 * `applied` (what the query actually requests). The draft only reaches the server when the
 * user clicks **Apply** (or Reset clears both), so typing never fires a request. Sorting is
 * different: a header click is an explicit, discrete action and applies immediately.
 */
interface FilterDraft {
  name: string;
  tags: string[];
  user: string;
  states: UploadState[];
  sizeMinMb: number | null;
  sizeMaxMb: number | null;
  priorityMin: number | null;
  priorityMax: number | null;
  startedAfter: string | null; // YYYY-MM-DD
  startedBefore: string | null; // YYYY-MM-DD
}

interface AppliedFilters extends FilterDraft {
  ordering: string;
}

const DEFAULT_DRAFT: FilterDraft = {
  name: "",
  tags: [],
  user: "",
  states: [],
  sizeMinMb: null,
  sizeMaxMb: null,
  priorityMin: null,
  priorityMax: null,
  startedAfter: null,
  startedBefore: null,
};

const DEFAULT_ORDERING = "-started"; // newest first (F-HI-1)

/** Display ceiling of the size range slider (1 TB, owner decision 2026-11-15). With the right
 *  handle at the ceiling the size has no cap: `sizeMaxMb` stays null and is not sent. */
const SIZE_SLIDER_MAX_MB = 1_000_000;
/** Priority is bounded 0-10 by the backend. */
const PRIORITY_MAX = 10;

/** antd column key -> backend `ordering` key (see the uploads list view). */
const SORT_KEYS: Record<string, string> = {
  name: "name",
  size: "size",
  tags: "tags",
  priority: "priority",
  upload: "state",
  reading: "lines",
  user: "user",
  started: "started",
};

const STATE_OPTIONS = (
  ["uploading", "paused", "queued", "reading", "read_done", "expired"] as UploadState[]
).map((value) => ({ value, label: value }));

const DAY = "YYYY-MM-DD";

function filtersActive(f: AppliedFilters): boolean {
  return (
    f.ordering !== DEFAULT_ORDERING ||
    f.name.trim() !== "" ||
    f.tags.some((t) => t.trim() !== "") ||
    f.user.trim() !== "" ||
    f.states.length > 0 ||
    f.sizeMinMb !== null ||
    f.sizeMaxMb !== null ||
    f.priorityMin !== null ||
    f.priorityMax !== null ||
    f.startedAfter !== null ||
    f.startedBefore !== null
  );
}

export function UploadsTable({ onChanged }: UploadsTableProps) {
  const { message } = App.useApp();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [applied, setApplied] = useState<AppliedFilters>({ ...DEFAULT_DRAFT, ordering: DEFAULT_ORDERING });
  const [draft, setDraft] = useState<FilterDraft>(DEFAULT_DRAFT);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editing, setEditing] = useState<Upload | null>(null);
  const resumeInput = useRef<HTMLInputElement>(null);
  const resumeTarget = useRef<Upload | null>(null);

  const patchDraft = (changes: Partial<FilterDraft>) => setDraft((prev) => ({ ...prev, ...changes }));

  // Apply: the only way the draft reaches the query (besides Reset, which clears both).
  // Enter in the Name field and the Advanced Filters toggle reuse it.
  const applyFilters = () => {
    setApplied((prev) => ({ ...draft, ordering: prev.ordering }));
    setPage(1);
  };

  const resetFilters = () => {
    setApplied({ ...DEFAULT_DRAFT, ordering: DEFAULT_ORDERING });
    setDraft(DEFAULT_DRAFT);
    setAdvancedOpen(false);
    setPage(1);
  };

  const query: UploadsQuery = useMemo(() => ({ page, pageSize, ...applied }), [page, pageSize, applied]);
  const uploads = useUploads(query);
  const jobs = useUploadJobs((state) => state.jobs);
  useLeavePageWarning();

  // refresh as soon as one of this tab's uploads changes state
  const statusKey = useMemo(
    () =>
      Object.values(jobs)
        .map((job) => `${job.uploadId}:${job.status}`)
        .join(","),
    [jobs],
  );
  const { refetch } = uploads;
  useEffect(() => {
    if (!statusKey) return;
    void refetch();
    onChanged?.();
  }, [statusKey, refetch, onChanged]);

  const askResume = (upload: Upload) => {
    resumeTarget.current = upload;
    resumeInput.current?.click();
  };

  const onResumeFile = async (file: File | undefined) => {
    const upload = resumeTarget.current;
    if (resumeInput.current) resumeInput.current.value = "";
    if (!file || !upload) return;
    try {
      await resumeUpload(upload, file);
      message.success(`Resuming "${upload.display_name}"`);
    } catch (error) {
      message.error(describeError(error), 8);
    }
  };

  // antd v6: header clicks cycle ascend -> descend -> (clear); the clear click arrives with
  // order=null and no column info, and a pagination change re-fires onChange with the ACTIVE
  // sorter. Both must be handled or, with a controlled sortOrder, the cycle desynchronizes and
  // the column stops responding (the owner's "after a few clicks it dies" bug):
  //  - clear click -> back to the default ordering;
  //  - same ordering as now (pagination re-fire) -> no-op, so the page is NOT reset.
  // Sorting is server-side only: this just rewrites `ordering` in the query state.
  const onSort = (
    _pagination: TablePaginationConfig,
    _filtersArg: unknown,
    sorter: SorterResult<Upload> | SorterResult<Upload>[],
  ) => {
    const single = Array.isArray(sorter) ? sorter[0] : sorter;
    if (!single || !single.order) {
      if (applied.ordering !== DEFAULT_ORDERING) {
        setApplied((prev) => ({ ...prev, ordering: DEFAULT_ORDERING }));
        setPage(1);
      }
      return;
    }
    // `field` is the column's dataIndex; key-only columns carry their identity in columnKey.
    const columnId = single.columnKey ?? (typeof single.field === "string" ? single.field : undefined);
    const key = columnId !== undefined ? SORT_KEYS[String(columnId)] : undefined;
    if (!key) return;
    const next = (single.order === "descend" ? "-" : "") + key;
    if (next !== applied.ordering) {
      setApplied((prev) => ({ ...prev, ordering: next }));
      setPage(1);
    }
  };

  const sortOrderFor = (columnKey: string) => {
    if (applied.ordering === columnKey) return "ascend" as const;
    if (applied.ordering === `-${columnKey}`) return "descend" as const;
    return null;
  };

  const dateRange: [Dayjs | null, Dayjs | null] = [
    draft.startedAfter ? dayjs(draft.startedAfter) : null,
    draft.startedBefore ? dayjs(draft.startedBefore) : null,
  ];

  // The sliders always carry a concrete [min, max]; the draft stays null until a handle
  // actually moves away from the track end, so "unfiltered" and "filtered to 0..N" differ.
  const sizeRange: [number, number] = [draft.sizeMinMb ?? 0, draft.sizeMaxMb ?? SIZE_SLIDER_MAX_MB];
  const priorityRange: [number, number] = [draft.priorityMin ?? 0, draft.priorityMax ?? PRIORITY_MAX];

  const onSizeRange = (value: number[]) =>
    patchDraft({
      sizeMinMb: value[0] === 0 ? null : value[0],
      sizeMaxMb: value[1] >= SIZE_SLIDER_MAX_MB ? null : value[1],
    });

  const onPriorityRange = (value: number[]) =>
    patchDraft({
      priorityMin: value[0] === 0 ? null : value[0],
      priorityMax: value[1] >= PRIORITY_MAX ? null : value[1],
    });

  const columns: ColumnsType<Upload> = [
    {
      title: "Name",
      key: "name",
      sorter: true,
      sortOrder: sortOrderFor("name"),
      width: 240,
      render: (_, upload) => (
        <Flex vertical>
          <Typography.Text strong>{upload.display_name}</Typography.Text>
          {upload.display_name !== upload.original_filename && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {upload.original_filename}
            </Typography.Text>
          )}
        </Flex>
      ),
    },
    {
      title: "Size",
      dataIndex: "size_bytes",
      key: "size",
      sorter: true,
      sortOrder: sortOrderFor("size"),
      render: (value: number) => formatBytes(value),
      width: 100,
    },
    {
      title: "Tags",
      dataIndex: "tags",
      key: "tags",
      sorter: true,
      sortOrder: sortOrderFor("tags"),
      width: 170,
      render: (tags: string[]) => (tags.length ? tags.map((tag) => <Tag key={tag}>{tag}</Tag>) : "\u2014"),
    },
    {
      title: "Priority",
      dataIndex: "priority",
      key: "priority",
      sorter: true,
      sortOrder: sortOrderFor("priority"),
      width: 80,
      align: "center",
    },
    {
      title: "Upload",
      key: "upload",
      sorter: true,
      sortOrder: sortOrderFor("state"),
      width: 250,
      render: (_, upload) => <UploadStatusCell upload={upload} job={jobs[upload.id]} />,
    },
    {
      title: "Reading",
      key: "reading",
      sorter: true,
      sortOrder: sortOrderFor("lines"),
      width: 190,
      render: (_, upload) => <ReadingStatusCell upload={upload} />,
    },
    {
      title: "Uploaded by",
      dataIndex: "created_by",
      key: "user",
      sorter: true,
      sortOrder: sortOrderFor("user"),
      width: 130,
      render: (value: string | null) => value ?? "\u2014",
    },
    {
      title: "Started",
      dataIndex: "created_at",
      key: "started",
      sorter: true,
      sortOrder: sortOrderFor("started"),
      // newest-first is this column's resting state (the default ordering), so its click
      // cycle starts from descend: descend -> ascend -> (clear, which lands back here)
      sortDirections: ["descend", "ascend"],
      render: (value: string) => formatDate(value),
      width: 140,
    },
    {
      title: <VisuallyHidden>Actions</VisuallyHidden>,
      key: "actions",
      width: 190,
      render: (_, upload) => (
        <RowActions
          upload={upload}
          job={jobs[upload.id]}
          onResume={() => askResume(upload)}
          onEdit={() => setEditing(upload)}
        />
      ),
    },
  ];

  return (
    <Card
      title="Upload history"
      extra={
        <Space>
          {/* <Button icon={<ReloadOutlined />} onClick={() => void uploads.refetch()}>
            Refresh
          </Button> */}
          <Button type="primary" icon={<UploadOutlined />} onClick={() => setUploadOpen(true)}>
            Upload file
          </Button>
        </Space>
      }
    >
      {/* Filter bar (draft state only; nothing reaches the server until Apply, or a header
          click for sorting). Primary row is always visible; the range sliders live in a
          collapsible "Advanced Filters" panel. Enter in the Name field also applies. */}
      <Flex vertical gap={8} style={{ marginBottom: 16 }}>
        <Flex wrap="wrap" gap={8} align="center">
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="Name"
            style={{ width: 200 }}
            value={draft.name}
            aria-label="Filter by name"
            onChange={(e) => patchDraft({ name: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") applyFilters();
            }}
          />
          <Select
            mode="tags"
            tokenSeparators={[","]}
            open={false}
            allowClear
            placeholder="Tags (type + Enter)"
            style={{ minWidth: 200, maxWidth: 320 }}
            value={draft.tags}
            aria-label="Filter by tags"
            onChange={(tags: string[]) => patchDraft({ tags })}
          />
          <DatePicker.RangePicker
            allowClear
            format={DAY}
            value={dateRange}
            onChange={(range) =>
              patchDraft({
                startedAfter: range?.[0] ? range[0].format(DAY) : null,
                startedBefore: range?.[1] ? range[1].format(DAY) : null,
              })
            }
          />
          <Select
            mode="multiple"
            allowClear
            placeholder="Upload state"
            aria-label="Filter by upload state"
            style={{ minWidth: 190 }}
            value={draft.states}
            options={STATE_OPTIONS}
            maxTagCount="responsive"
            onChange={(states: UploadState[]) => patchDraft({ states })}
          />
          <Input
            allowClear
            placeholder="Uploaded by"
            style={{ width: 140 }}
            value={draft.user}
            aria-label="Filter by uploader"
            onChange={(e) => patchDraft({ user: e.target.value })}
          />
          <Flex gap={8} style={{ marginLeft: "auto" }} align="center">
            <Button type="primary" onClick={applyFilters}>
              Apply
            </Button>
            <Button
              type="text"
              icon={<ClearOutlined />}
              disabled={!filtersActive(applied)}
              onClick={resetFilters}
            >
              Reset
            </Button>
            <Button
              type="default"
              icon={advancedOpen ? <UpOutlined /> : <DownOutlined />}
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((open) => !open)}
            >
              Advanced Filters
            </Button>
          </Flex>
        </Flex>
        {advancedOpen && (
          <Flex
            vertical
            gap={8}
            style={{
              padding: "12px 16px",
              background: "rgba(0, 0, 0, 0.025)",
              border: "1px solid rgba(0, 0, 0, 0.08)",
              borderRadius: 8,
            }}
          >
            <Flex gap={12} align="center">
              <Typography.Text type="secondary" style={{ width: 70, fontSize: 13 }}>
                Size (MB)
              </Typography.Text>
              <Slider
                range
                min={0}
                max={SIZE_SLIDER_MAX_MB}
                step={100}
                value={sizeRange}
                onChange={onSizeRange}
                aria-label="Size range in megabytes"
                style={{ flex: 1 }}
              />
              <Typography.Text type="secondary" style={{ width: 150, fontSize: 12, textAlign: "right" }}>
                {sizeRange[0].toLocaleString()} - {sizeRange[1].toLocaleString()}
                {draft.sizeMaxMb === null && " (no cap)"}
              </Typography.Text>
            </Flex>
            <Flex gap={12} align="center">
              <Typography.Text type="secondary" style={{ width: 70, fontSize: 13 }}>
                Priority
              </Typography.Text>
              <Slider
                range
                min={0}
                max={PRIORITY_MAX}
                step={1}
                value={priorityRange}
                onChange={onPriorityRange}
                aria-label="Priority range"
                style={{ flex: 1 }}
              />
              <Typography.Text type="secondary" style={{ width: 150, fontSize: 12, textAlign: "right" }}>
                {priorityRange[0]} - {priorityRange[1]}
                {draft.priorityMax === null && " (max)"}
              </Typography.Text>
            </Flex>
          </Flex>
        )}
      </Flex>
      {uploads.error && (
        <Alert
          type="error"
          title={describeError(uploads.error)}
          showIcon
          style={{ marginBottom: 16 }}
          role="alert"
        />
      )}
      <Table<Upload>
        rowKey="id"
        size="middle"
        loading={uploads.isPending}
        columns={columns}
        dataSource={uploads.data?.results ?? []}
        // Fixed layout: column widths are set on every column, so rows swapping in/out
        // (sort, filter, pagination) never changes the table's size.
        tableLayout="fixed"
        scroll={{ x: 1490 }}
        onChange={onSort}
        pagination={{
          current: page,
          pageSize,
          total: uploads.data?.count ?? 0,
          showSizeChanger: true,
          showTotal: (count) => `${count} files`,
          onChange: (nextPage, nextSize) => {
            setPage(nextSize !== pageSize ? 1 : nextPage);
            setPageSize(nextSize);
          },
        }}
      />
      <input
        ref={resumeInput}
        type="file"
        hidden
        aria-label="Pick the file to resume"
        onChange={(event) => void onResumeFile(event.target.files?.[0])}
      />
      <UploadFileModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onStarted={() => {
          message.success("Upload started");
          void uploads.refetch();
          onChanged?.();
        }}
      />
      <EditUploadModal upload={editing} onClose={() => setEditing(null)} />
    </Card>
  );
}

interface RowActionsProps {
  upload: Upload;
  job?: UploadJob;
  onResume: () => void;
  onEdit: () => void;
}

function RowActions({ upload, job, onResume, onEdit }: RowActionsProps) {
  const canResume = (upload.state === "paused" || upload.state === "uploading") && !isRunning(job);
  return (
    <Space>
      {canResume && (
        <Tooltip title="Pick the same file again to continue">
          <Button size="small" icon={<PlayCircleOutlined />} onClick={onResume}>
            Resume
          </Button>
        </Tooltip>
      )}
      {upload.is_editable && (
        <Button size="small" icon={<EditOutlined />} onClick={onEdit}>
          Edit
        </Button>
      )}
    </Space>
  );
}
