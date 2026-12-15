import type { Upload } from "@/types/api";

let sequence = 0;

export function makeUpload(overrides: Partial<Upload> = {}): Upload {
  return {
    id: `upload-${++sequence}`,
    display_name: "report.csv",
    original_filename: "report.csv",
    content_type: "text/csv",
    size_bytes: 1024 * 1024,
    tags: [],
    priority: 5,
    state: "read_done",
    state_label: "Read",
    uploaded_bytes: 1024 * 1024,
    progress_percent: 100,
    remaining_bytes: 0,
    upload_speed_bps: null,
    estimated_seconds_left: null,
    part_size: 8 * 1024 * 1024,
    total_parts: 1,
    is_editable: false,
    is_deletable: false,
    created_by: "alice",
    created_at: "2026-11-01T10:00:00Z",
    last_activity_at: "2026-11-01T10:00:00Z",
    uploaded_at: "2026-11-01T10:00:00Z",
    reading_started_at: null,
    read_finished_at: null,
    reader_status_at: null,
    reader_error: "",
    lines_read: null,
    lines_accepted: null,
    requeue_count: 0,
    ...overrides,
  };
}
