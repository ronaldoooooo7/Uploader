// Shapes of the backend API (see Swagger: /api/docs/).

export type UploadState = "uploading" | "paused" | "queued" | "reading" | "read_done" | "expired";

export interface Upload {
  id: string;
  display_name: string;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  tags: string[];
  priority: number;
  state: UploadState;
  state_label: string;
  uploaded_bytes: number;
  progress_percent: number;
  remaining_bytes: number;
  upload_speed_bps: number | null;
  estimated_seconds_left: number | null;
  part_size: number;
  total_parts: number;
  is_editable: boolean;
  created_by: string | null;
  created_at: string;
  last_activity_at: string;
  uploaded_at: string | null;
  reading_started_at: string | null;
  read_finished_at: string | null;
  reader_status_at: string | null;
  reader_error: string;
  lines_read: number | null;
  lines_accepted: number | null;
  requeue_count: number;
}

export interface ClientConfig {
  heartbeat_seconds: number;
  part_url_expiry_seconds: number;
  max_part_urls_per_request: number;
  /** Accepted extensions without the dot (lowercase); null/absent = any file type is allowed. */
  allowed_extensions?: string[] | null;
}

export interface Page<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface StoredPart {
  part_number: number;
  size: number;
}

export interface PartUrl extends StoredPart {
  url: string;
}

export interface FileIdentity {
  filename: string;
  size: number;
  last_modified: number;
}

export interface UploadMeta {
  display_name: string;
  tags: string[];
  priority: number;
}

export interface StartUploadInput extends FileIdentity, UploadMeta {
  content_type: string;
  sha256: string;
}

export interface Stats {
  files: Record<"total" | UploadState, number>;
  stored: { files: number; bytes: number };
  uploads: { slots_max: number; slots_in_use: number; pending_bytes: number };
  reading: {
    lines_read: number;
    lines_accepted: number;
    current: null | {
      id: string;
      display_name: string;
      lines_read: number | null;
      lines_accepted: number | null;
      reading_started_at: string | null;
      reader_status_at: string | null;
      reader_error: string;
    };
  };
  storage: null | {
    total_bytes: number;
    free_bytes: number;
    used_bytes: number;
    used_percent: number | null;
  };
  storage_error: string;
  generated_at: string;
}

export type ElasticValue = string | number | boolean | null;

export interface ElasticRecords {
  source: "sample" | "elastic";
  columns: { key: string; label: string }[];
  count: number;
  count_is_lower_bound: boolean;
  page: number;
  page_size: number;
  results: Record<string, ElasticValue>[];
}

export interface User {
  id: number;
  username: string;
  email: string;
  is_active: boolean;
  is_superuser: boolean;
  force_password_change: boolean;
  date_joined: string;
  last_login: string | null;
}

export interface AuthTokens {
  access: string;
  refresh: string;
}
