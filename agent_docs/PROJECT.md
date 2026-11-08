# Uploader — project specification (source of truth)

> Last updated: 2026-11-08 · Current phase: **all 4 phases done and tested → waiting for the owner's manual check / next request**
>
> This file holds the description, requirements, rules and decisions of the project.
> If a new request does not fit what is written here, **stop and ask the owner** whether a
> rule is changing or whether this is a new need outside the original goals (see R3).
> Owner's own words: `00_original_brief.md`, `01_clarifications.md`.

---

## 1. Purpose

The Uploader is a small part of a larger system whose other services are not built yet.
It:

1. stores (very large) files in **MinIO** and keeps their metadata in **PostgreSQL**;
2. serves a **read queue** to the **Reader** service (one file at a time, highest priority first);
3. shows users **statistics**: how much is stored, what has been read, and the reader's output;
4. shows data that other services store in **Elasticsearch** (sample data for now; the
   connection layer must be ready so real data can be plugged in later).

---

## 2. Process rules (from the owner — always apply)

| ID | Rule |
|----|------|
| R1 | Keep a change log at `agent_docs/change_log.md`; every change is recorded there. |
| R2 | This file (`PROJECT.md`) holds the description, requirements and rules, so work can continue after a session closes or with a different AI agent. |
| R3 | If a new prompt is not consistent with existing rules/decisions, **ask immediately**: is a rule changing, or is this a new need that does not fit the original goals? Do not silently implement it. |
| R4 | Every file the agent needs lives in `agent_docs/`. **Approved exception:** tiny pointer files `CLAUDE.md` and `AGENTS.md` at the repo root that only point to `agent_docs/AGENTS.md`. |
| R5 | `agent_docs/AGENTS.md` explains how agents must work; keep it current. |
| R6 | The owner's development machine is weak: **do not run Elasticsearch or MinIO on it.** PostgreSQL is required there, with the smallest possible RAM/CPU configuration. |
| R7 | Heavy/integration tests run on the owner's **strong machine**. The agent prepares the tests; the owner runs them and sends the results back; the agent reviews them. |
| R8 | The strong machine and the production server run **Ubuntu 24.04**. |
| R9 | Use git. **Never commit, merge or push until the owner explicitly says so** (each time). |
| R10 | At the end of every phase that needs the strong machine, the project is dockerized so the system starts with a plain `docker compose up`, and the tests start with one docker compose command (see D18). |
| R11 | **Always ask questions. If anything is ambiguous, do not do that work** until it is clarified. |
| R12 | All rules are written down in the relevant `.md` files so agents always know them. |
| R13 | All critical configuration is set in the `.env` file at the repo root (`.env.example` documents every key). |
| R14 | The UI is **English only** — no Persian text anywhere in the UI. (Docs are English too; the owner may write to the agent in Persian.) |

---

## 3. Functional requirements

### Upload
- FR1 Upload very large files (no size limit; 1 TB or more is expected) over a slow network; an upload may take hours.
- FR2 The system must stay up during long uploads.
- FR3 At most `MAX_CONCURRENT_UPLOADS` (default 3) uploads run at the same time in the whole system. Above that the user gets a clear "you cannot upload right now" error.
- FR4 Before an upload starts (or resumes) the backend checks that MinIO has enough free space for the file; if not, the upload is refused with a clear error.
- FR5 Upload metadata: list of tags (free text), read priority (**required**, integer 0–10), display name (optional; defaults to the original file name).
- FR6 Metadata (priority, tags, name) can be changed only while the file has not been handed to the reader (`uploading`, `paused`, `queued`). A file being read, or already read, cannot be changed. No delete for now.

### Upload history
- FR7 Upload History page lists **all** uploads of **all** users (everyone is admin).
- FR8 Each row shows the upload state (uploading / paused / uploaded …), progress and how much is left, and the reading state with *lines read* and *lines accepted*.
- FR9 Summary cards on top of the page (stored size, number of files, uploads in progress, queued, being read, read).
- FR10 The page has a modal for uploading a file with its metadata.

### Reader integration (one reader only)
- FR11 `new_file` API: the reader asks which file to read next; the uploader returns the highest-priority file that is ready (tie → the one uploaded earlier) and its location in MinIO.
- FR12 While a file is `reading`, `new_file` must **not** return a new file; it returns an error with a suitable HTTP status and code so the reader knows it still has a file in progress.
- FR13 The reader exposes a **status API**. The uploader polls it every `READER_STATUS_POLL_INTERVAL_MINUTES`. The status reports *lines read* and *lines accepted* (no percentage).
- FR14 When reading finishes, the file's state in PostgreSQL becomes `read_done`.
- FR15 If the file that is `reading` in PostgreSQL is missing from the reader's status output, it leaves `reading` and goes back to the queue.
- FR16 Uploader ↔ reader calls are authenticated with one static API key shared by both sides.

### Elasticsearch
- FR17 Backend has an Elasticsearch read layer (connection settings in `.env`) and an API for the dashboard.
- FR18 For now the API returns **sample data** from the backend; switching to real Elasticsearch is a `.env` change.
- FR19 The Elastic page shows a table with **4 columns** filled with that data (placeholder columns until the real data shape is known: `timestamp`, `source`, `event`, `count`).

### Users
- FR20 Login page; JWT authentication. No roles: every user is an admin. No sign-up page.
- FR21 The first admin is created from `.env`; more users are added through Django admin.

---

## 4. Non-functional requirements

- NFR1 File bytes never pass through Django (Django only handles short API calls), so hours-long uploads cannot tie up or crash the backend.
- NFR2 An interrupted upload (network drop, page refresh, browser closed) resumes from the last completed part, not from zero. **Limit:** the upload only runs while the browser tab is open; after the tab is closed the user re-selects the same file to resume.
- NFR3 Low resource use: minimal PostgreSQL config; no Redis/Celery — one lightweight worker process for periodic jobs.
- NFR4 Everything configurable from `.env`, including registry/mirror URLs for Docker images, pip and npm (internet access may be restricted).
- NFR5 Production: Ubuntu 24.04 with docker compose.

---

## 5. Decisions

Source: round-1 clarifications (`01_clarifications.md`), 2026-11-07.

| ID | Decision |
|----|----------|
| D1 | **Upload method:** S3 multipart upload. Django creates the multipart upload and hands the browser presigned URLs per part; the browser PUTs parts directly to MinIO; Django completes the upload after checking the parts in MinIO. MinIO's API port must be reachable from users' browsers (`MINIO_PUBLIC_ENDPOINT`), with CORS allowed for the UI origin. |
| D2 | **Concurrency:** global limit `MAX_CONCURRENT_UPLOADS` (default 3). Only `uploading` uploads hold a slot. Limit reached → HTTP 429, code `upload_slots_full`. Slot allocation is serialized in PostgreSQL (row lock) to avoid races. |
| D3 | **Stalled uploads:** no activity for `UPLOAD_STALL_TIMEOUT_MINUTES` (30) → `paused`, slot freed. Resume = re-select the same file (matched by name + size + last-modified) and needs a free slot. Not completed within `UPLOAD_EXPIRY_DAYS` (7) → multipart aborted in MinIO, state `expired`. |
| D4 | **No size or type limit.** Part size = max(`UPLOAD_PART_SIZE_MB`, size / 10 000) rounded up to whole MiB (S3 allows at most 10 000 parts, 5 MiB–5 GiB each, so the hard ceiling is ≈ 48 TiB per file). |
| D5 | **Free-space check (FR4):** on start and on resume: `MinIO free bytes − reserved − safety margin ≥ bytes still to upload`, where *reserved* = bytes still to upload of all `uploading` + `paused` uploads, and the margin is `STORAGE_SAFETY_MARGIN_PERCENT` of total capacity. Free space comes from the MinIO admin API (needs admin credentials). Not enough → HTTP 507, code `insufficient_storage`. |
| D6 | **Metadata edits:** allowed only in `uploading`, `paused`, `queued`. Tags are free text. Empty name → original file name. No delete. |
| D7 | **One reader.** At most one file is `reading` at any time. |
| D8 | **Reader auth:** one static key `READER_API_KEY`, sent in header `X-API-Key` in both directions (reader → `new_file`; uploader → reader status API). |
| D9 | **`new_file`:** if a file is `reading` (after the immediate status check, D30) → HTTP **409 Conflict**, code `file_in_reading`, with that file's id and location. Otherwise pick the `queued` file with the highest priority, tie → earliest upload start (D29); mark it `reading`; return id, bucket, object key, a presigned download URL, size, name, tags, priority. Nothing queued → HTTP 204. |
| D10 | **Reader status polling:** the worker calls `READER_STATUS_URL` every `READER_STATUS_POLL_INTERVAL_MINUTES`, stores *lines read* / *lines accepted*, sets `read_done` when reading finished, and requeues the file if it is missing from a successful response. Rules: D23–D25, D30; contract: `reader_contract.md`. |
| D11 | **Users:** no sign-up; initial admin from `ADMIN_USERNAME` / `ADMIN_PASSWORD`; others via Django admin; everyone sees everything. JWT = access + refresh (simplejwt); the UI refreshes tokens automatically so hours-long uploads keep working. |
| D12 | **Stats:** summary cards on top of the Upload History page (FR9). |
| D13 | **Elastic page:** generic table; the API returns column definitions + rows, so the UI does not change when real data arrives. Paginated. `ELASTIC_DATA_SOURCE=sample|elastic`. In production Elasticsearch is an external service (not in our compose file); the test stack may run a small single-node instance. |
| D14 | **UI:** React + Vite + TypeScript + Ant Design; English only, LTR, Gregorian dates. |
| D15 | **Versions:** Python 3.12 (Docker images), Django 5.2 LTS, Django REST Framework, djangorestframework-simplejwt, PostgreSQL **16**, Node 22 LTS for the frontend build. |
| D16 | **Background jobs:** one `worker` container (same image as backend) running a management-command loop: mark stalled uploads `paused`, expire/abort old ones, poll the reader. No Redis/Celery. |
| D17 | **Mirrors:** image registry prefix, pip index and npm registry are `.env` keys. |
| D18 | **Docker:** `docker compose up` starts the system (also used in production). Tests: `docker compose -f docker-compose.test.yml up --abort-on-container-exit --exit-code-from tests`; results are written to `test_results/` and the owner sends them back. |
| D19 | **Docs:** English; all in `agent_docs/` (+ root pointer files, R4). |
| D20 | **Reader states** are only `reading` and `done`; the reader never reports a failure, so there is no `read_failed` state. (Round 2) |
| D22 | **Priority:** 10 = highest (read first), 0 = lowest. (Round 3) |
| D23 | **Reader status output** identifies files by the `file_id` the uploader handed out (format §9). (Round 3) |
| D24 | **Finished files** stay in the reader status output with `state: "done"` for 30 days, so "missing from the output" really means the reader dropped the file → requeue. (Round 3) |
| D25 | **Status API unreachable / error:** no state change; log + warning; requeue only when a successful response lacks the file. (Round 3) |
| D26 | **Expiry is by inactivity:** an unfinished upload expires when it had **no activity** for `UPLOAD_EXPIRY_DAYS` (not 7 days after it started — a 1 TB upload on a slow link can legitimately take longer than 7 days). MinIO's own stale-upload cleanup (`MINIO_API_STALE_UPLOADS_EXPIRY`, default 24 h) is raised so MinIO never deletes a long, active upload. (Agent's interpretation of round-1 item 3, 2026-11-07.) |
| D27 | **Heartbeat:** while an upload runs, the UI sends a progress heartbeat every `UPLOAD_HEARTBEAT_SECONDS`, because one part can take longer than the stall timeout on a slow link. "Activity" = any heartbeat or part-URL request. |
| D28 | **S3 client:** the `minio` Python SDK only (no boto3) — much smaller memory footprint (D21). Multipart calls use the SDK's low-level methods, pinned to one SDK version and covered by integration tests. |
| D29 | **Queue tie-break:** equal priority → the upload that **started** earlier (`created_at` ascending) goes first. (Round 4; replaces the "completion time" proposal.) |
| D30 | **Immediate status check:** when the reader calls `new_file` while a file is `reading`, the backend calls the reader status API first; if that file is `done` it is marked `read_done` and the next file is returned at once; if it is missing it is requeued (D24/D25 rules apply). (Round 4) |
| D31 | **Plain HTTP** inside the internal network — no TLS termination, no secure-cookie/HSTS/SSL-redirect settings. `manage.py check --deploy` HTTPS warnings are expected. (Round 4) |
| D32 | **Elasticsearch connector = plain REST** (`_search`, `_bulk`, index APIs) over urllib3, no elasticsearch-py: the server version is unknown (the services that write to it are not built yet) and the Python client must match the server's major version. Works with 7.x/8.x/9.x; tested against real 8.19 and 9.5. Auth: none, username+password, or API key (wins), all from `.env`. (2026-11-07, owner did not answer the version/auth question — OQ-10 — so all options are supported.) |
| D33 | **Stats (`/api/stats/`):** file counts per state; stored = files in `queued`/`reading`/`read_done` (count + bytes); upload slots max/in use + bytes still to upload; total lines read/accepted + the file being read; MinIO capacity (total/free/used %), cached `STATS_STORAGE_CACHE_SECONDS`. MinIO down → only the storage card is empty. |
| D34 | **Elastic problems never affect uploads:** bad config or an unreachable Elasticsearch → HTTP 503 on the Elastic page only (`elastic_not_configured` / `elastic_unavailable` with the reason). |
| D35 | **Paging limit:** only the first 10 000 documents can be paged through (Elasticsearch `max_result_window`); `count_is_lower_bound` tells the UI when there are more. |
| D36 | **Sample data:** 250 fixed rows, newest first, columns `timestamp, source, event, count` (placeholders). `manage.py elastic_load_sample` loads the same rows into a real index to try the connection. |
| D37 | **UI (Phase 4):** React 19 + Vite 8 + TypeScript 5.9 + Ant Design 6, English/LTR. Pages: Login, Upload History (6 summary cards, history table with live progress, upload modal, edit modal, Resume by re-picking the file), Elastic Data (generic table). JWT in `localStorage` with automatic refresh; a network error at start-up shows "Try again" instead of logging out. History refreshes every 5 s, cards every 10 s. |
| D38 | **Browser upload engine** (`frontend/src/upload/engine.ts`): 2 parts in parallel, a fresh presigned URL per attempt, part retries with backoff (1 s → 60 s, 20 tries), API retries on network/5xx, automatic resume when the server answers `upload_paused`, heartbeat every `heartbeat_seconds`. Uploads keep running while the user switches pages; closing the tab asks for confirmation. |
| D39 | **Serving:** `frontend` container = nginx serving the build and proxying `/api`, `/admin`, `/static` to the backend (same origin, no CORS for the API). Only MinIO is reached directly by browsers (`MINIO_PUBLIC_ENDPOINT`). |
| D40 | **Browser → MinIO address and CORS (bug fix 2026-11-08):** `MINIO_PUBLIC_ENDPOINT` empty (new default) = the host name the user typed for the UI + `MINIO_API_PORT`, decided per request; set it only for a different route. `MINIO_CORS_ALLOW_ORIGIN` default `*` (upload URLs are signed and expire; internal network). Cause: the owner opened the UI on `127.0.0.1:8080` while CORS allowed only `localhost:8080`, so every part PUT was blocked and uploads stayed at 0 %. The UI now shows the retry reason under the progress bar. |
| D41 | **Swagger (owner request 2026-11-08, round 5):** drf-spectacular; Swagger UI `/api/docs/`, OpenAPI 3 schema `/api/schema/`; UI files bundled locally (drf-spectacular-sidecar, no CDN). Pages are public (internal network) — the API itself still needs JWT / `X-API-Key`; `API_DOCS_ENABLED=false` turns them off. Every endpoint has request/response shapes and error codes; security schemes `jwtAuth` and `ReaderApiKey`. Schema must stay valid with zero warnings (unit test runs `spectacular --validate --fail-on-warn`). "API Docs" link in the UI header. |
| D21 | **Least resources wins:** when there are two ways to install or run something, choose the one that uses fewer resources. Local PostgreSQL 16 and Node 22 are official portable zip builds; PostgreSQL runs as a normal user process, started only when needed (no Windows service, no auto-start). Details: `dev_environment.md`. (Round 2) |

---

## 6. Architecture

```
 Browser (React UI) ──/api──▶ nginx ──▶ backend (Django + gunicorn) ──▶ PostgreSQL 16
        │                                  │   │
        │ presigned PUT (file parts)       │   └──▶ Elasticsearch (external; sample data for now)
        ▼                                  ▼
      MinIO ◀──────────────────────── worker (periodic jobs) ──▶ Reader status API
        ▲
        └── presigned GET ── Reader ──▶ backend /api/reader/new_file
```

Planned repo layout (directories are created in the phase that needs them):

```
.env.example            all config keys (copy to .env)
docker-compose.yml      system: postgres, minio, backend, worker, frontend(nginx)
docker-compose.test.yml test stack + test runner → test_results/
backend/                Django project (Phase 1)
frontend/               React app (Phase 4)
test_results/           test output from the strong machine (git-ignored)
agent_docs/             agent documentation (this folder)
```

Environments:
- **Weak dev machine** (where the agent runs): Windows Server 2022, 4 vCPU, 7.8 GB RAM. Git, Python 3.14, portable PostgreSQL 16.15 and Node 22.23.4 (see `dev_environment.md`); no Docker. No MinIO/Elasticsearch ever (R6).
- **Strong test machine** and **production**: Ubuntu 24.04 + Docker.

---

## 7. Domain model (draft)

`UploadedFile` (PostgreSQL), main fields:
`id` (UUID) · `display_name` · `original_filename` · `size_bytes` · `content_type` ·
`tags` (array of text) · `priority` (0–10) · `bucket` · `object_key` · `s3_upload_id` ·
`part_size` · `total_parts` · `uploaded_bytes` · `client_fingerprint` (name + size +
last-modified) · `state` · `created_by` · `created_at` · `last_activity_at` ·
`uploaded_at` (upload completed) · `reading_started_at` · `read_finished_at` ·
`lines_read` · `lines_accepted` · `reader_status_at` · `requeue_count`.

States:

```
uploading ──(no activity 30 min)──▶ paused ──(resume, slot + space ok)──▶ uploading
uploading ──(all parts done, completed)──▶ queued
uploading / paused ──(no activity for 7 days, D26)──▶ expired   (multipart aborted)
queued ──(new_file)──▶ reading
reading ──(reader status: finished)──▶ read_done
reading ──(missing from reader status)──▶ queued       (requeue_count + 1)
```

Queue order for `new_file`: `priority` descending (10 first, D22), then `created_at` ascending (upload start, D29).
A partial unique index allows at most one `reading` row (D7).

---

## 8. API overview

Phase 1 endpoints are built (code: `backend/`). Errors are always `{"code", "detail", ...}`.

| Method | Path | Auth | Purpose | Status |
|--------|------|------|---------|--------|
| GET | `/api/health/` | — | process + PostgreSQL up (docker health check) | built |
| POST | `/api/auth/token/` | — | login → `access` + `refresh` | built |
| POST | `/api/auth/token/refresh/` | — | new `access` (+ rotated `refresh`) | built |
| GET | `/api/auth/me/` | JWT | current user | built |
| POST | `/api/uploads/` | JWT | start: `filename, size, last_modified, priority, tags?, display_name?, content_type?` → slot (429 `upload_slots_full`) + space (507 `insufficient_storage`) check → `{upload, client_config}` | built |
| GET | `/api/uploads/` | JWT | history of all users, newest first, `?page=&page_size=&state=a,b` | built |
| GET/PATCH | `/api/uploads/{id}/` | JWT | details / edit `display_name, tags, priority` (409 `not_editable` after hand-off, D6) | built |
| POST | `/api/uploads/{id}/parts/` | JWT | `{part_numbers:[…≤100]}` → presigned PUT URLs; counts as activity (409 `upload_paused`) | built |
| POST | `/api/uploads/{id}/progress/` | JWT | heartbeat `{uploaded_bytes}` → speed + time left (D27) | built |
| POST | `/api/uploads/{id}/resume/` | JWT | `{filename, size, last_modified}` must match (409 `file_mismatch`) → `{upload, uploaded_parts}`; paused needs a slot + space; 410 `upload_expired` | built |
| POST | `/api/uploads/{id}/complete/` | JWT | checks every part in MinIO (409 `parts_missing`) → `queued`; idempotent | built |
| GET | `/api/stats/` | JWT | summary cards (D33) | built (Phase 3) |
| GET | `/api/elastic/records/` | JWT | `?page=&page_size=≤200` → `{source, columns[{key,label}], count, count_is_lower_bound, page, page_size, results}`; 503 `elastic_not_configured` / `elastic_unavailable` (D34) | built (Phase 3) |
| POST | `/api/reader/new_file/` | `X-API-Key` | next file for the reader (D9, D30): 200 / 204 / 409 `file_in_reading` / 401 `invalid_api_key` | built (Phase 2) |

Browser upload sequence: start → for each batch of parts: `parts` → PUT each part to its URL →
`progress` heartbeat every `heartbeat_seconds` → `complete`. After a refresh/close: `resume` with the
re-selected file, skip the returned `uploaded_parts`, continue.

---

## 9. Reader contract

Full contract (shareable with the reader team): **`reader_contract.md`** — `new_file` responses
(200 / 204 / 409 `file_in_reading` / 401 `invalid_api_key`) and the status API the reader must
provide (`{"files": [{"file_id", "state": "reading"|"done", "lines_read", "lines_accepted"}]}`).

---

## 10. Configuration

Every critical setting is a key in the root `.env` (R13). `.env.example` lists every key
with a comment and a safe default. `.env` is git-ignored and never committed.

---

## 11. Phases

| Phase | Scope | Strong-machine test | Status |
|-------|-------|---------------------|--------|
| 0 | Agent docs, git, `.env.example`, `.gitignore` | no | **done** (2026-11-07) |
| 1 | Django project, JWT, PostgreSQL models, resumable upload to MinIO, concurrency limit, free-space check, history API, worker (stall/expiry) | yes — docker + tests | **done** — strong-machine run 2: all pass |
| 2 | Reader: `new_file`, status polling, requeue; mock reader for tests | yes | **done** — strong-machine run 2: 150/150 pass |
| 3 | Elasticsearch layer, sample data, stats API | yes | **done** — run 3: 200/200, real Elasticsearch 8.19 + 9.5 |
| 4 | React UI: login, Upload History + upload modal + cards, Elastic page; full docker | yes | **done (automated)** — run 4: 202 + 23 pass; manual browser upload on a real server still to be tried by the owner |

---

## 12. Open questions

Answered ones are moved to §5.

- **OQ-10** (informational) Elasticsearch version / auth of the other services: not answered; no longer blocking — D32 supports any version and all auth methods. When known, set the `.env` values and tell the agent so the tests can target that version.
- **OQ-8** (Phase 1 tests) The official `minio/minio` image is no longer published (checked 2026-11-07: Docker Hub has no tags, quay.io has no tags). Which image should we use? It is the `.env` key `MINIO_IMAGE`; current default `pgsty/minio:RELEASE.2026-08-04T00-00-00Z` (community build from the MinIO source, same layout as the official image). Other options: an image the owner's organization already uses, or building MinIO from source.
