# Reader ↔ Uploader contract (v1 — 2026-11-07)

For the developers of the **reader** service. Decisions behind it: `PROJECT.md` D7–D10, D20, D22–D25,
D29, D30. Implemented in `backend/reader/`; tested against `backend/tests/mock_reader.py`.

**Authentication, both directions:** header `X-API-Key: <shared key>` (the uploader's `READER_API_KEY`).

---

## 1. API the reader calls: `new_file`

```
POST {UPLOADER}/api/reader/new_file/
X-API-Key: <shared key>
(no body)
```

| Response | Meaning |
|----------|---------|
| **200** | A file to read. It is now in state `reading` (body below). |
| **204** | Nothing to read right now. Ask again later. |
| **409** `file_in_reading` | You already have a file in reading — finish it first. The body has the same file object under `"file"` (with a fresh `download_url`), so a restarted reader can continue it. |
| **401** `invalid_api_key` | Missing or wrong key. |
| 5xx | Temporary problem; retry later. |

All error bodies are JSON: `{"code": "<stable_code>", "detail": "<text>", ...}`.

200 body:

```json
{
  "file_id": "6f1c1a52-62b1-4d55-9d5c-6c2b0b4b7e11",
  "bucket": "uploads",
  "object_key": "2026/11/07/6f1c1a52-62b1-4d55-9d5c-6c2b0b4b7e11/export.csv",
  "download_url": "http://<minio-host>:9000/uploads/2026/11/07/...?X-Amz-Algorithm=...",
  "download_url_expires_at": "2026-11-14T12:00:00Z",
  "size_bytes": 1099511627776,
  "display_name": "Monthly export",
  "original_filename": "export.csv",
  "content_type": "text/csv",
  "tags": ["finance", "2026"],
  "priority": 10,
  "upload_started_at": "2026-11-05T08:00:00Z",
  "uploaded_at": "2026-11-07T11:59:00Z",
  "reading_started_at": "2026-11-07T12:00:00Z"
}
```

- **Order:** highest `priority` first (10 → 0). Equal priority: the upload that **started** first.
- **Download:** HTTP `GET download_url` (Range requests work; valid up to 7 days), or read
  `bucket` / `object_key` directly with your own MinIO credentials.
- Only one file is in `reading` at a time.

## 2. API the reader provides: status

```
GET {READER_STATUS_URL}          (set in the uploader's .env)
X-API-Key: <shared key>

200 OK
{
  "files": [
    { "file_id": "6f1c1a52-62b1-4d55-9d5c-6c2b0b4b7e11", "state": "reading",
      "lines_read": 120000, "lines_accepted": 118500 }
  ]
}
```

Rules:

1. `file_id` exactly as received from `new_file` (UUID; case does not matter).
2. `state` is `"reading"` while reading and `"done"` when finished. There is no failure state.
3. `lines_read`, `lines_accepted`: non-negative integers — totals so far, final totals when done.
4. Keep a finished file in the output with `"done"` for **30 days**.
5. If the file the uploader has in `reading` is **not in the list**, the uploader puts it back in the
   queue; it will be handed out again (possibly to you right away).
6. The whole response is validated. Bad JSON, a missing field, an unknown `state`, a non-200 status,
   a timeout (`READER_STATUS_TIMEOUT_SECONDS`, default 10 s) or no connection → the uploader changes
   **nothing** and shows a warning. It never requeues on an error.

When the uploader calls it: every `READER_STATUS_POLL_INTERVAL_MINUTES` (default 5) while a file is
in reading, **and** on every `new_file` call while a file is in reading.

## 3. Typical sequence

```
reader                         uploader                              reader status API
  | POST new_file  ------------>  |                                          |
  | <------------ 200 file A      |  (A: reading)                            |
  | ...reads A, status says A=reading...                                     |
  |                               |  every 5 min: GET status  ------------->  |
  |                               |  <--------- A reading, lines 1000/990    |
  | finished A: status says A=done                                           |
  | POST new_file  ------------>  |  GET status (immediate) ------------->   |
  |                               |  <--------- A done, lines 5000/4900      |
  |                               |  (A: read_done; B: reading)              |
  | <------------ 200 file B      |                                          |
  | POST new_file (still on B) -> |  GET status -> B reading                 |
  | <------------ 409 file_in_reading (file B)                               |
```
