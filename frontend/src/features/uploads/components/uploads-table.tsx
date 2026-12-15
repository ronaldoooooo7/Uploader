import {
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  UploadOutlined,
  UpOutlined,
} from "@ant-design/icons";
import { useMutation } from "@tanstack/react-query";
import { Alert, App, Button, Card, Flex, Input, Select, Slider, Space, Tag, Tooltip, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useEffect, useMemo, useRef, useState } from "react";

import { DataGrid, GridFilterBar, GridFilterField } from "@/components/ui/data-grid";
import {
  DEFAULT_GRID_ORDERING,
  gridFilterParams,
  readGridFilters,
  useGridDraft,
  useGridQuery,
  type GridFilters,
} from "@/lib/use-grid-query";
import { describeError } from "@/lib/api-error";
import type { Upload, UploadState } from "@/types/api";
import { formatBytes, formatDate } from "@/utils/format";

import { useUploads, type UploadsQuery } from "../api/get-uploads";
import { refreshReaderStatus } from "../api/refresh-reader-status";
import { useLeavePageWarning } from "../hooks/use-leave-page-warning";
import { isRunning, useUploadJobs, type UploadJob } from "../stores/upload-jobs";
import { resumeUpload } from "../utils/upload-runner";

import { DeleteUploadModal } from "./delete-upload-modal";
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
interface FilterDraft extends GridFilters<UploadState> {
  tags: string[];
  user: string;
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

function readFilters(params: URLSearchParams): FilterDraft {
  const number = (key: string) => {
    const raw = params.get(key);
    return raw && Number.isFinite(Number(raw)) ? Number(raw) : null;
  };
  return {
    ...readGridFilters(params, STATE_OPTIONS),
    tags: params.get("tags")?.split(",").filter(Boolean) ?? [],
    user: params.get("user") ?? "",
    sizeMinMb: number("size_min"),
    sizeMaxMb: number("size_max"),
    priorityMin: number("priority_min"),
    priorityMax: number("priority_max"),
  };
}

function filtersActive(f: AppliedFilters): boolean {
  return (
    f.ordering !== DEFAULT_GRID_ORDERING ||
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
  const grid = useGridQuery();
  const applied = readFilters(grid.params);
  const [draft, setDraft] = useGridDraft(applied);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editing, setEditing] = useState<Upload | null>(null);
  const [deleting, setDeleting] = useState<Upload | null>(null);
  const resumeInput = useRef<HTMLInputElement>(null);
  const resumeTarget = useRef<Upload | null>(null);

  const patchDraft = (changes: Partial<FilterDraft>) => setDraft((prev) => ({ ...prev, ...changes }));
  const applyFilters = () =>
    grid.apply({
      ...gridFilterParams(draft),
      tags: draft.tags
        .map((tag) => tag.trim())
        .filter(Boolean)
        .join(","),
      user: draft.user.trim(),
      size_min: draft.sizeMinMb,
      size_max: draft.sizeMaxMb,
      priority_min: draft.priorityMin,
      priority_max: draft.priorityMax,
    });
  const resetFilters = () => {
    grid.reset();
    setDraft(() => DEFAULT_DRAFT);
    setAdvancedOpen(false);
  };

  const query: UploadsQuery = {
    page: grid.page,
    pageSize: grid.pageSize,
    ...applied,
    ordering: grid.ordering,
  };
  const uploads = useUploads(query);
  const refresh = useMutation({
    mutationFn: refreshReaderStatus,
    onError: (error) => void message.warning(describeError(error)),
    onSettled: async () => {
      await uploads.refetch();
    },
  });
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

  const sortOrderFor = grid.sortOrderFor;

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
      width: 104,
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
      render: (value: string | null) => value ?? "Deleted User",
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
      title: "Actions",
      key: "actions",
      width: 255,
      render: (_, upload) => (
        <RowActions
          upload={upload}
          job={jobs[upload.id]}
          onResume={() => askResume(upload)}
          onEdit={() => setEditing(upload)}
          onDelete={() => setDeleting(upload)}
        />
      ),
    },
  ];

  return (
    <Card
      title="Upload history"
      extra={
        <Space wrap>
          <Button icon={<ReloadOutlined />} loading={refresh.isPending} onClick={() => refresh.mutate()}>
            Refresh
          </Button>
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
        <GridFilterBar
          draft={draft}
          onChange={patchDraft}
          onApply={applyFilters}
          onReset={resetFilters}
          active={filtersActive({ ...applied, ordering: grid.ordering })}
          states={STATE_OPTIONS}
          stateLabel="Upload state"
          beforeDate={
            <GridFilterField label="Tags">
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
            </GridFilterField>
          }
          extra={
            <GridFilterField label="Uploaded by">
              <Input
                allowClear
                placeholder="Uploaded by"
                style={{ width: 140 }}
                value={draft.user}
                aria-label="Filter by uploader"
                onChange={(event) => patchDraft({ user: event.target.value })}
              />
            </GridFilterField>
          }
          actions={
            <Button
              icon={advancedOpen ? <UpOutlined /> : <DownOutlined />}
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((open) => !open)}
            >
              Advanced Filters
            </Button>
          }
        />
        {advancedOpen && (
          <Flex
            className="advanced-filters"
            vertical
            gap={12}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                event.target instanceof HTMLElement &&
                event.target.getAttribute("role") === "slider"
              ) {
                event.preventDefault();
                applyFilters();
              }
            }}
          >
            <Flex className="advanced-filter-row" gap={12} align="center">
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
            <Flex className="advanced-filter-row" gap={12} align="center">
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
            <Button type="primary" onClick={applyFilters} style={{ alignSelf: "flex-end" }}>
              Apply filters
            </Button>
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
      <DataGrid
        grid={grid}
        columns={columns}
        rows={uploads.data?.results ?? []}
        total={uploads.data?.count ?? 0}
        loading={uploads.isPending}
        itemLabel="files"
        width={1579}
        sortKeys={SORT_KEYS}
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
      <DeleteUploadModal
        upload={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          message.success("Upload deleted");
          void uploads.refetch();
          onChanged?.();
        }}
      />
    </Card>
  );
}

interface RowActionsProps {
  upload: Upload;
  job?: UploadJob;
  onResume: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

function RowActions({ upload, job, onResume, onEdit, onDelete }: RowActionsProps) {
  const running = isRunning(job);
  const canResume = (upload.state === "paused" || upload.state === "uploading") && !running;
  const resumeHint = canResume
    ? "Pick the same file again to continue."
    : running
      ? "This file is already uploading in this browser."
      : upload.state === "expired"
        ? "This upload expired. Upload the file again to continue."
        : "The file has finished uploading.";
  const editHint = upload.is_editable
    ? "Edit this file's name, tags, or priority."
    : upload.state === "expired"
      ? "Expired uploads cannot be edited."
      : "Editing is locked after the reader receives the file.";
  const deleteHint = upload.is_deletable
    ? "Abort and permanently delete this unfinished upload."
    : upload.state === "expired"
      ? "Expired uploads cannot be deleted."
      : "Finished uploads cannot be deleted.";
  return (
    <Space wrap size={4}>
      <Tooltip title={resumeHint} trigger={["hover", "focus"]}>
        <span
          className="upload-action-trigger"
          tabIndex={canResume ? undefined : 0}
          aria-label={canResume ? undefined : resumeHint}
        >
          <Button size="small" icon={<PlayCircleOutlined />} disabled={!canResume} onClick={onResume}>
            Resume
          </Button>
        </span>
      </Tooltip>
      <Tooltip title={editHint} trigger={["hover", "focus"]}>
        <span
          className="upload-action-trigger"
          tabIndex={upload.is_editable ? undefined : 0}
          aria-label={upload.is_editable ? undefined : editHint}
        >
          <Button size="small" icon={<EditOutlined />} disabled={!upload.is_editable} onClick={onEdit}>
            Edit
          </Button>
        </span>
      </Tooltip>
      <Tooltip title={deleteHint} trigger={["hover", "focus"]}>
        <span
          className="upload-action-trigger"
          tabIndex={upload.is_deletable ? undefined : 0}
          aria-label={upload.is_deletable ? undefined : deleteHint}
        >
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            disabled={!upload.is_deletable}
            onClick={onDelete}
          >
            Delete
          </Button>
        </span>
      </Tooltip>
    </Space>
  );
}
