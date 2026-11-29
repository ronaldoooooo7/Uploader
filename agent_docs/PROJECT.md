# Uploader — project specification (single source of truth)

> Last updated: 2026-11-17 · Status: **phases 0–4 done**; frontend rewritten to the bulletproof-react
> structure; reader status API receives reading file IDs. Run 7 passed before later changes. The owner accepts
> the current version as the baseline for new features.
>
> This file holds everything an agent needs about the product: purpose, rules, the exact features
> (every answer the owner gave is written here as a precise feature), the reader contract, decisions,
> architecture, configuration, phases and open questions. If a new request does not fit what is
> written here, **stop and ask the owner** whether a rule is changing or whether it is a new need
> outside the original goals (R3). The owner's first request is kept verbatim in `00_original_brief.md`.

---

## 1. Purpose

The Uploader is a small part of a larger system whose other services are not built yet. It:

1. stores (very large) files in **MinIO** and keeps their metadata in **PostgreSQL**;
2. serves a **read queue** to the **Reader** service (one file at a time, highest priority first);
3. shows users **statistics**: how much is stored, what has been read, and the reader's output;
4. shows data that other services store in **Elasticsearch** (sample data for now; the connection
   layer is ready so real data can be plugged in by configuration).

---

## 2. Process rules (from the owner — always apply)

| ID | Rule |
|----|------|
| R1 | Keep a change log at `agent_docs/change_log.md`; every change is recorded there. |
| R2 | This file is the single place for description, features, rules, contract and decisions, so work can continue after a session closes or with another AI agent. Answers and new requests from the owner are written into the features/decisions here — there is no separate Q&A file (owner, 2026-11-09). |
| R3 | If a new prompt is not consistent with existing rules/decisions, **ask immediately**: is a rule changing, or is this a new need that does not fit the original goals? Do not silently implement it. |
| R4 | Every file the agent needs lives in `agent_docs/`. **Approved exception:** tiny pointer files `CLAUDE.md` and `AGENTS.md` at the repo root that only point to `agent_docs/AGENTS.md`. |
| R5 | `agent_docs/AGENTS.md` explains how agents must work; keep it current. |
| R6 | The current development machine may run MinIO and Elasticsearch and must use its installed native PostgreSQL on port 5432. Do not install or start another PostgreSQL instance on this machine (owner, 2026-11-20). Monitor available host RAM before and during database and end-to-end runs. Use low-resource settings and stop test services when done. |
| R7 | Agents may run integration and end-to-end tests on the current development machine when the local tooling and available RAM permit. Report the environment, tests and results. |
| R8 | Production targets **Ubuntu 24.04**. Keep shared code and deployment assets portable between Windows development and Ubuntu. Check path separators, filename casing, shell scripts, line endings, and executable permissions where relevant. |
| R9 | Use a separate Git branch for each feature, based on `develop` once its starting point is established. Merge into `develop` only with the owner's explicit approval. Never merge into `main`. Commit or push only with explicit authorization for that action. |
| R10 | Keep the system and integration tests runnable via Docker Compose for Ubuntu production and local verification (D18, D48). |
| R11 | **Always ask questions. If anything is ambiguous, do not do that work** until it is clarified. |
| R12 | All rules are written down in the relevant `.md` files so agents always know them. |
| R13 | All critical configuration is set in the `.env` file at the repo root (`.env.example` documents every key) — this includes the UI's settings (`VITE_*`). |
| R14 | Use English for the UI, documentation, and all replies to the owner. |
| R15 | **Least resources wins:** when there are two ways to install or run something, choose the one that uses fewer resources (owner, 2026-11-07). |
| R16 | **Frontend standard:** structure and code follow bulletproof-react (`project-structure.md`) and the senior-frontend skill; no API address is hard-coded in the UI; HTTP through **axios** (owner, 2026-11-09; details F-UI). |

---

## 3. Features (exact behaviour)

### 3.1 Upload

| ID | Feature |
|----|---------|
| F-UP-1 | Files of **any size** (1 TB and more expected) and of any **allowed** type (F-UP-9) can be uploaded over a slow network; an upload may take hours or days. Per-object ceiling is the S3 limit ≈ 48 TiB (10 000 parts × 5 GiB). |
| F-UP-2 | File bytes go **straight from the browser to MinIO** in parts (S3 multipart, presigned URLs). Django only handles short API calls, so the system stays up during long uploads. |
| F-UP-3 | At most `MAX_CONCURRENT_UPLOADS` (default **3**) uploads run at the same time in the **whole system**. One more → HTTP 429 `upload_slots_full` ("you cannot upload right now"). Only uploads in state `uploading` hold a slot. |
| F-UP-4 | Before an upload starts **and** before it resumes, the backend checks that MinIO has enough free space: `free − bytes still to come of all unfinished uploads − STORAGE_SAFETY_MARGIN_PERCENT of capacity ≥ bytes still to upload`. Not enough → HTTP 507 `insufficient_storage`. |
| F-UP-5 | Metadata at upload time: **tags** (free-text list), **read priority** (required integer 0–10, **10 = read first**), **name** (optional; empty → original file name). |
| F-UP-6 | Name, tags and priority can be edited **only while the file has not been handed to the reader** (`uploading`, `paused`, `queued`). A file being read or already read cannot be changed. There is no delete. |
| F-UP-7 | An upload with no activity (heartbeat or part request) for `UPLOAD_STALL_TIMEOUT_MINUTES` (30) becomes `paused` and frees its slot. The user resumes it by **picking the same file again** (matched by name + size + last-modified); resuming needs a free slot and free space. Uploading only runs while the browser tab is open. |
| F-UP-8 | An unfinished upload with **no activity** for `UPLOAD_EXPIRY_DAYS` (7) is aborted in MinIO and becomes `expired` (inactivity, not age: a 1 TB upload may legitimately run longer than 7 days). |
| F-UP-9 | Accepted file **types** are limited by `UPLOAD_ALLOWED_EXTENSIONS` (comma-separated extensions, dot optional, case-insensitive). **Empty = accept any type** (the default). The new-upload picker reads `allowed_extensions` from `GET /api/uploads/config/` and applies it when choosing or dropping a file. The server refuses disallowed extensions at `POST /api/uploads/` with HTTP 415 `file_type_not_allowed` (+ the `allowed` list) before creating a multipart upload. |
| F-UP-10 | **Optional same-origin file transfer** (`MINIO_SAME_ORIGIN_BROWSER=true`, D45): the presigned part-PUT URLs point at the **UI's own origin** (`http://<UI-host>:<UI-port>/<bucket>/…`) instead of MinIO's address, so the browser's network tab (F12) never shows MinIO — exactly like the API calls. The UI's web server (nginx in docker, Vite in dev) proxies `/<bucket>/…` to MinIO **without changing the path or the Host header** (both are part of the S3 signature). Side effects: MinIO's port no longer needs to be reachable from browsers, and no CORS is needed for uploads. Default `false` = direct browser→MinIO (F-UP-2). `MINIO_PUBLIC_ENDPOINT`, when set, still wins. Owner request, 2026-11-14. |
| F-UP-11 | Hash the entire file in the browser before requesting a new upload. The start API requires `sha256` (64 hexadecimal characters) and returns HTTP 409 `duplicate_upload` if the same digest is already registered on a retained or unfinished upload. Rejection happens before creating a multipart session. |

### 3.2 Upload history page

| ID | Feature |
|----|---------|
| F-HI-1 | Lists uploads newest first, paginated. Regular users see their own; superusers see all, including records whose uploader was deleted (D50). |
| F-HI-2 | Each row: name (+ original file name), size, tags, priority, upload state with progress bar, uploaded/total, bytes left and estimated time left; reading state (waiting / reading / done) with **lines read** and **lines accepted**; uploaded by; started at. |
| F-HI-3 | When an upload in this browser cannot send data, the reason is shown under its progress bar (e.g. storage not reachable / CORS) instead of a silent 0 %. |
| F-HI-4 | Six summary cards on top: stored (bytes, files), storage free (MinIO capacity), uploads in progress (slots used / max, bytes still to upload, paused), waiting to be read, reading now (file + lines), read (files, total lines read/accepted). |
| F-HI-7 | A Refresh button in the Upload History card checks Reader status immediately and then reloads only the current history query, preserving filters, sorting and pagination. It shows loading while running; API failures show a warning and still reload stored history. It does not reload the browser or explicitly refresh the summary cards. Existing page-entry checks and background refreshes continue. |
| F-HI-5 | An **Upload file** modal (file, name, tags, priority) and an **Edit** modal; **Resume** button on unfinished uploads not running in this tab. Closing the tab during an upload asks for confirmation. |
| F-HI-6 | **Server-side sorting + filtering of the history table** (D46): every column except Actions is sortable via its header (Name, Size, Tags, Priority, Upload=state, Reading=lines read, Uploaded by, Started; ascending/descending; default stays newest-first). **Sorting is server-side only** — a header click rewrites the `ordering` field of the query state and fires the request immediately (no client-side `.sort()`). The filter bar is **draft state**: an always-visible primary row (Name, Tags chip multi-select (any-of), Started date range, Upload state multi-select, Uploaded by) with right-aligned **Apply** / **Reset** / **Advanced Filters** toggle buttons, and a collapsible advanced panel (hidden by default) holding the Size (MB) and Priority range sliders (antd `Slider range`; Size track 0..1,000,000 MB = 1 TB per owner decision, right handle at the ceiling = no cap, i.e. `size_max` not sent; Priority 0..10, both ends = no bound). Applied filters, ordering and pagination are stored in the URL and shared with the Users grid (F-US-5). Filters reach the server only on **Apply** or **Enter in the Name field** (typing never fires a request; `keepPreviousData` prevents table flicker on refetch). **Reset** clears the applied filters, the drafts, the ordering, and closes the panel. All filters/sorting are query params of `GET /api/uploads/` (whitelisted, invalid values ignored like `state`); tag values are normalized (`split`→`trim`→drop-empty→`join`) in the API layer. Reading has no separate filter — its values are the states queued/reading/read_done already covered by the state filter. Owner request, 2026-11-14 (design approved); filter-bar UX + explicit Apply, 2026-11-15. |

### 3.3 Reader integration (exactly one reader)

| ID | Feature |
|----|---------|
| F-RD-1 | The reader asks `new_file` which file to read next. The uploader returns the `queued` file with the **highest priority**; equal priority → the upload that **started** earlier. The file becomes `reading`; the answer contains its MinIO location (bucket + object key + a presigned download URL). |
| F-RD-2 | While a file is `reading`, `new_file` does **not** hand out another file: HTTP **409 `file_in_reading`** with that file's details. Nothing to read → HTTP 204. At most one file is `reading` (database constraint). |
| F-RD-3 | The reader provides a **status API**. The uploader calls it with the **list of file IDs that are `reading` in PostgreSQL** as input (§4.2) every `READER_STATUS_POLL_INTERVAL_MINUTES` while a file is reading, **and** right away whenever the reader calls `new_file` while a file is reading. |
| F-RD-9 | Scheduled polling measures the configured interval from the last status check (or reading start before the first check), including immediate checks from `new_file` and page refresh. The worker checks eligibility each `WORKER_TICK_SECONDS` tick; no calls occur without a reading file. Restart backend/worker after code or env edits. Startup logs show the loaded cadence and status logs distinguish scheduled versus `new_file` calls. |
| F-RD-4 | The status output gives per file only `state` (`reading` or `done` — there is no failure state), **lines read** and **lines accepted** (no percentage). |
| F-RD-5 | `done` → the file becomes `read_done` in PostgreSQL. The reader keeps reporting finished files as `done` for 30 days. |
| F-RD-6 | A `reading` file **missing from a successful status response** leaves `reading` and goes back to the queue (`requeue_count + 1`). |
| F-RD-7 | Status API unreachable, timing out or answering an error / invalid body → **nothing changes**; the problem is logged and shown as a warning. |
| F-RD-10 | Opening or reloading Upload History triggers one authenticated POST to `/api/uploads/refresh-reader-status/`, checking a visible reading file immediately and then refreshing the table and summary. Regular users can refresh their own reading file; administrators can refresh any reading file. No Reader call when no visible file is reading. Existing scheduled polling and Reader error/requeue handling continue. Background table refetches, filters and sorting do not trigger this additional check. |
| F-RD-8 | All uploader ↔ reader calls use one static key in header `X-API-Key` (`READER_API_KEY`), both directions. |

### 3.4 Elasticsearch page

| ID | Feature |
|----|---------|
| F-ES-1 | The backend has an Elasticsearch read layer and an API for the UI; for now it returns **sample data** (250 rows). Switching to real data = `.env` change (`ELASTIC_DATA_SOURCE=elastic` + URL, index, credentials). |
| F-ES-2 | The page shows a **table with 4 columns** (placeholders `timestamp, source, event, count`; real field names via `ELASTIC_FIELDS`), paginated, newest first. |
| F-ES-3 | Works with any Elasticsearch version (7.x/8.x/9.x) and any auth (none, username+password, API key). Problems show the reason on this page only — uploads keep working. |

### 3.5 Users, API docs, UI

| ID | Feature |
|----|---------|
| F-US-1 | No public registration. Superusers administer accounts from **Users**. Provisioning generates a strong temporary password and optionally a unique username, with credentials returned once. Existing Django superusers are administrators and other existing accounts are regular users. The first superuser is bootstrapped from `.env`. Django admin keeps user records read-only so account changes run through the revocation flow. |
| F-US-2 | Newly provisioned accounts, including a new bootstrap admin, must change their password after their first login. Existing accounts keep their passwords and may sign in normally. Pending accounts can identify themselves at `/api/auth/me/`, refresh the limited session, and change their password. Protected application APIs return `403 password_change_required`. React redirects to `/change-password`. |
| F-US-3 | Lock the username for 15 minutes after 5 consecutive failed login attempts by default, shared across application and Django admin login. Configure with `LOGIN_MAX_FAILURES` and `LOGIN_LOCKOUT_MINUTES`. Password changes revoke previous access and refresh tokens and redirect to login. Deactivation and deletion revoke access immediately on the server. Tokens issued before a user is reactivated stay revoked. On upgrade, existing JWT sessions must sign in again to receive versioned tokens. |
| F-US-4 | Regular users can only list, see, and use their own upload rows, including per-file aggregates. Superusers can see all. Deactivation or deletion expires unfinished uploads and aborts their multipart sessions in MinIO. The worker retries failed aborts. Completed uploads and their reader states survive deletion, with a nullable uploader reference displayed as **Deleted User**. |
| F-US-5 | **Users** and **Upload History** share React/Vite grid components and URL logic for paging, sorting, Apply/Reset, name search, state and date ranges. Each table renders its own applicable columns and actions. Admins can activate, deactivate and delete accounts other than their own. |
| F-US-6 | Authenticated users open **Profile** by selecting their username immediately to the left of **Log out** in the header. The profile shows their username and lets them add, change, or clear their own email address. Email is optional and validated on save. The **Change password** link is on the profile page. The existing forced password-change gate applies. |
| F-US-7 | Delete and Deactivate check the target account's active upload count. An upload warning and acknowledgement are required only while at least one upload is in the uploading state. If an upload starts after the preview, the API returns `409 active_uploads_require_confirmation` and the dialog requests acknowledgement. Both actions cancel unfinished uploads and preserve completed uploads. |
| F-DOC-1 | Swagger UI at `/api/docs/`, OpenAPI schema at `/api/schema/` (public inside the network; `API_DOCS_ENABLED=false` turns them off). Every endpoint documented with request/response and error codes. Linked from the UI header (owner request 2026-11-08). |
| F-UI-1 | UI in English, LTR, Gregorian dates; React + TypeScript + Ant Design. |
| F-UI-2 | Folder structure = bulletproof-react: `src/app` (provider, router, routes), `src/components` (shared), `src/config` (env, paths), `src/features/<feature>/{api,components,hooks,stores,utils}`, `src/lib` (api-client, auth, react-query), `src/testing`, `src/types`, `src/utils`. Kebab-case file names, `@/` alias, no cross-feature imports, shared → features → app — **enforced by ESLint**. |
| F-UI-4 | Presentation follows the owner-supplied legacy HTML console: white desktop sidebar, slate surfaces and borders, blue accents, compact panels and tables, and responsive navigation. Preserve the existing Ant Design font family and all application logic, state, API calls, permissions and workflows. The legacy HTML is visual reference only; do not import its scripts or fonts. Audit and refine contrast, spacing, proportions, responsive behavior and keyboard usability while retaining the slate/blue character (owner follow-up, 2026-11-21). |
| F-UI-3 | One axios client (`src/lib/api-client.ts`) with base URL from `VITE_API_URL` (root `.env`, default `/api`); per-feature request files (`get-*.ts` = fetcher + query options + hook, react-query); presigned MinIO URLs through a separate axios instance. No endpoint host in code. |

### 3.6 Offline technology property

| ID | Feature |
|----|---------|
| F-OT-1 | Administrators can create, list, edit, and delete shared website path pattern and technology pairs. The table uses the shared grid with separate case-insensitive substring filters, sorting, and pagination. Manual create and edit forms provide distinct autocomplete suggestions for both fields. |
| F-OT-2 | CSV import accepts UTF-8 records with `pattern,technology` and an optional third `sensitivity` column. Headers are optional. Limit is 10 MiB per file on the client and server. Values are trimmed and case-folded to lowercase for storage. The field limits are 512 characters for path patterns and 128 for technologies. An exact pattern-and-technology pair is unique. Imports bulk insert new pairs, count duplicates across the file and database, and roll back when a row is malformed. |
| F-OT-3 | Sensitivity is Low, Medium or High. Existing records, manual creates without a level and CSV rows with missing or blank sensitivity default to Medium. The add and edit dialogs offer a sensitivity selector and the grid can display, filter and sort by level. The sidebar reads Offline technology. The import dialog places the outline Sample CSV button beside the primary Select CSV button. |

### 3.11 Audit management

| ID | Feature |
|----|---------|
| F-AUD-1 | System Overview, Target List, Credential Records and Audit Monitor appear in the shared Uploader workspace. Target Profile opens from a domain link. The UI acceptance list is `feature-inventory.md` §7, subject to D62 and the data precedence in `UI-SPEC-final.md`. |
| F-AUD-2 | Targets, subdomains, technologies, jobs, screenshots, comments, and synthetic sample records are read from PostgreSQL through JWT-protected DRF endpoints. `seed_audit_sample` loads reference-derived examples. Audit queue, comments, and inventory edits are read-only with guarded `501 not_implemented` handlers. |
| F-AUD-3 | `CREDENTIAL_DATA_SOURCE=elastic` selects the read-only connector using the existing Elastic transport settings and an optional `CREDENTIAL_ELASTIC_INDEX`. Live responses include **username and password (plaintext)** for signed-in operators, plus metadata; the UI shows both in the Credential Records table (owner decision 2026-11-28, superseding the metadata-only rule). Credentials embedded in URLs are still stripped (`public_url`). `q` also searches username; `ordering` accepts `username` and `password`. Sample mode keeps its synthetic passwords. |
| F-AUD-4 | The reference views include period and scope filtering, technology chips with version drill-through, per-login-page audit counters and screenshots, target enrichment drafts, and a URL-keyed queue checklist with priority inheritance. Paginated audit tables show API counts and elapsed time. Reference interactions run within D62 and D63. The Boolean Advanced Search uses the same AST for both sources: `advanced_queryset` compiles it to PostgreSQL for sample/target data, `elastic_query.advanced_filter` compiles it to an Elasticsearch filter clause for live Credential Records (2026-11-28). Live advanced fields are Target, URL, Sensitivity, Username, Audit status; unsupported fields return 400 `validation_error`. |

---

## 4. Reader contract (v2 — share with the reader team)

Implemented in `backend/reader/`, tested against `backend/tests/mock_reader.py`.
**Auth both ways:** header `X-API-Key: <shared key>` (`READER_API_KEY`).

### 4.1 Uploader API called by the reader: `new_file`

```
POST {UPLOADER}/api/reader/new_file/
X-API-Key: <shared key>
(no body)
```

| Response | Meaning |
|----------|---------|
| **200** | A file to read; it is now `reading`. Body below. |
| **204** | Nothing to read right now; ask again later. |
| **409** `file_in_reading` | You already have a file in reading; the body has the same file object under `"file"` (fresh `download_url`), so a restarted reader can continue it. |
| **401** `invalid_api_key` | Missing or wrong key. |
| 5xx | Temporary problem; retry later. |

Errors are JSON: `{"code": "<stable_code>", "detail": "<text>", ...}`. 200 body:

```json
{
  "file_id": "2026/11/07/6f1c1a52-62b1-4d55-9d5c-6c2b0b4b7e11/export.csv",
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

Download: `GET download_url` (Range requests work; valid up to 7 days), or read `bucket`/`object_key`
with own MinIO credentials. Order: priority 10 → 0; equal priority → earliest upload start.

### 4.2 Reader API called by the uploader: status

The uploader sends the object keys of the files that are `reading` in its PostgreSQL (with one reader: at most
one ID) and gets their status back (input added 2026-11-09 at the owner's request):

```
POST {READER_STATUS_URL}            (set in the uploader's .env)
X-API-Key: <shared key>
Content-Type: application/json

{"file_ids": ["2026/11/07/6f1c1a52-62b1-4d55-9d5c-6c2b0b4b7e11/export.csv"]}

200 OK
{
  "files": [
    { "file_id": "2026/11/07/6f1c1a52-62b1-4d55-9d5c-6c2b0b4b7e11/export.csv", "state": "reading",
      "lines_read": 120000, "lines_accepted": 118500 }
  ]
}
```

Rules for the reader:

1. Answer for the requested `file_ids`; `file_id` exactly as received from `new_file` (the case-sensitive MinIO object key).
2. `state`: `"reading"` while reading, `"done"` when finished. No failure state.
3. `lines_read`, `lines_accepted`: non-negative integers (so far / final).
4. Keep reporting a finished file as `"done"` for 30 days.
5. A requested file the reader does not list → the uploader requeues it (it will be handed out again).
6. The whole response is validated; bad JSON, a missing field, an unknown `state`, a non-200 status,
   a timeout (`READER_STATUS_TIMEOUT_SECONDS`, default 10 s) or no connection → the uploader changes
   nothing and shows a warning.

When: every `READER_STATUS_POLL_INTERVAL_MINUTES` (default 5) while a file is reading, and on every
`new_file` call while a file is reading.

```
reader                         uploader                              reader status API
  | POST new_file  ------------>  |                                          |
  | <------------ 200 file A      |  (A: reading)                            |
  |                               |  every 5 min: POST status {file_ids:[A]} -> |
  |                               |  <--------- A reading, lines 1000/990    |
  | finished A (status: A=done)   |                                          |
  | POST new_file  ------------>  |  POST status {file_ids:[A]} --------->   |
  |                               |  <--------- A done, lines 5000/4900      |
  | <------------ 200 file B      |  (A: read_done; B: reading)              |
  | POST new_file (still on B) -> |  POST status {file_ids:[B]} -> B reading |
  | <------------ 409 file_in_reading (file B)                               |
```

---

## 5. Decisions (log)

| ID | Decision | Source |
|----|----------|--------|
| D1 | S3 multipart upload; Django creates it and hands out presigned part URLs; browser PUTs parts to MinIO; Django verifies parts and completes. | owner approved proposal, 2026-11-07 |
| D2 | Global slot limit serialized with a PostgreSQL advisory lock. | agent, 2026-11-07 |
| D3 | Stall 30 min → `paused`; resume by re-picking the same file. | owner approved, 2026-11-07 |
| D4 | No size/type limit; part size = max(`UPLOAD_PART_SIZE_MB`, size/10 000) rounded up to MiB. | owner (no limit) + agent |
| D5 | Free-space check from the MinIO admin API with reservation of unfinished uploads. | owner (check space) + agent |
| D6 | Metadata editable only before hand-off to the reader; no delete. | owner, 2026-11-07 |
| D7 | Exactly one reader; at most one `reading` row (partial unique index). | owner, 2026-11-07 |
| D8 | One static `X-API-Key` both directions. | owner, 2026-11-07 |
| D9 | `new_file` 200 / 204 / 409 `file_in_reading` / 401. | owner + agent |
| D10 | Worker polls the reader; requeue on missing; `read_done` on done. | owner, 2026-11-07 |
| D11 | Initial model: no sign-up, admin from `.env`, global access for every account, JWT with refresh rotation. Account access and provisioning are superseded by D50. | owner approved |
| D12 | Summary cards on top of the history page. | owner, 2026-11-07 |
| D13 | Generic Elastic table (API sends columns + rows); `ELASTIC_DATA_SOURCE=sample\|elastic`; Elasticsearch is external in production. | owner + agent |
| D14 | React + Vite + TypeScript + Ant Design; English only. | owner, 2026-11-07 |
| D15 | Python 3.12, Django 5.2 LTS, DRF, simplejwt, PostgreSQL **16**, Node 22. | owner (PG 16) |
| D16 | One `worker` container (management-command loop); no Redis/Celery. | agent (R15) |
| D17 | Image registry prefix, pip index, npm registry in `.env`. | owner approved |
| D18 | `docker compose up` = system; `docker compose -f docker-compose.test.yml up …` = tests → `test_results/`. | owner approved |
| D19 | Docs in English, all in `agent_docs/`. | owner approved |
| D20 | Reader states only `reading` / `done`. | owner, 2026-11-07 |
| D21 | Local PostgreSQL / Node as portable builds, user process, no service (R15). | owner, 2026-11-07 |
| D22 | Priority 10 = highest. | owner, 2026-11-07 |
| D23 | Status output identifies files by the `file_id` returned by `new_file` (object key, confirmed 2026-11-20). | owner, 2026-11-07 |
| D24 | Reader keeps `done` files 30 days. | owner, 2026-11-07 |
| D25 | Status API error → no change, warning only. | owner, 2026-11-07 |
| D26 | Expiry by inactivity; MinIO stale-upload cleanup raised to 8760 h. | agent, 2026-11-07 |
| D27 | UI heartbeat every `UPLOAD_HEARTBEAT_SECONDS`. | agent |
| D28 | `minio` Python SDK only (no boto3) (R15). | agent |
| D29 | Tie-break by upload **start** time. | owner, 2026-11-08 |
| D30 | Immediate status check on `new_file` while reading. | owner, 2026-11-08 |
| D31 | Plain HTTP inside the internal network. | owner, 2026-11-08 |
| D32 | Elasticsearch connector = plain REST; any version; all auth options (version unknown). | agent, 2026-11-07 |
| D33 | Stats content (F-HI-4); MinIO capacity cached; MinIO down empties only that card. | agent |
| D34 | Elastic problems → 503 on that page only. | agent |
| D35 | Only the first 10 000 documents can be paged. | agent |
| D36 | 250 deterministic sample rows; `elastic_load_sample` command. | agent |
| D37 | UI pages and behaviour (F-HI, F-US-1). | agent, 2026-11-07 |
| D38 | Browser upload engine: 2 parallel parts (`VITE_UPLOAD_PARALLEL_PARTS`), fresh URL per attempt, retries 1 s → 60 s × 20, auto-resume on `upload_paused`. | agent |
| D39 | nginx serves the UI and proxies `/api`, `/admin`, `/static`; browsers reach MinIO directly. | agent |
| D40 | `MINIO_PUBLIC_ENDPOINT` empty = UI host + `MINIO_API_PORT`; CORS default `*` (bug: UI on 127.0.0.1 vs CORS localhost). | agent fix, 2026-11-08 |
| D41 | Swagger with drf-spectacular + sidecar (F-DOC-1). | owner request, 2026-11-08 |
| D42 | Reader status API receives `{"file_ids": [...]}` (the `reading` IDs) as `POST` JSON (§4.2). Method POST chosen by the agent — a list in a JSON body; GET with query parameters would also work (open question OQ-11). | owner request, 2026-11-09 |
| D43 | Frontend rewritten (R16, F-UI-2/3): bulletproof-react layout, axios + @tanstack/react-query, zustand for the upload-job store, ESLint (typescript-eslint, react-hooks, import-x restricted paths, check-file kebab-case) + Prettier, Vitest + Testing Library (jsdom). Ant Design kept (D14) instead of the skill's Tailwind; axios kept although the skill prefers `fetch` (owner's explicit choice). | owner request, 2026-11-09 |
| D44 | Match the final extension case-insensitively. A leading dot in the setting is optional. Set the new-upload picker's file types from the upload configuration API. Keep server-side extension validation at upload start and allow older unfinished sessions to resume under their existing file identity rules. | owner requests, 2026-11-14 and 2026-11-28 |
| D45 | Same-origin file transfer (F-UP-10): SigV4 binds the signature to `Host` + path, so a transparent proxy only works if the backend signs the URL with the **UI's own origin** and the proxy forwards the exact path and the original `Host` (nginx: `proxy_pass http://minio:9000;` with **no URI** + `proxy_set_header Host $http_host;`; Vite: bucket entry with `changeOrigin: false`). The dev proxy keeps the browser's original `Host` on **all** routes (mirrors nginx) so `request.get_host()` is the browser's origin. The nginx/Vite location is the **fixed path `/uploads/`** (= the bucket name; owner decision 2026-11-14: no build-time templating — `MINIO_BUCKET` in `.env` stays the setting, the location just has to be kept in sync with it). D1 is not violated: bytes still never touch Django — nginx/Vite only relay them. Verified end-to-end on the dev machine (part URL host = Vite origin, PUT through the proxy → MinIO 200, complete → `queued`). | owner request, 2026-11-14 (options A/B/C presented; A chosen) |
| D47 | `docker compose up` works with **any** root `.env` (dev-machine or Docker-tuned). The backend/worker service adds an `environment:` block (in the `x-backend` anchor of `docker-compose.yml`) that overrides the `env_file: .env` values with Docker-network hostnames/credentials: `POSTGRES_HOST` (default `postgres`), `MINIO_ENDPOINT` (default `http://minio:9000`), `MINIO_PUBLIC_ENDPOINT` (default `http://localhost:9000`), plus `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` / `MINIO_CORS_ALLOW_ORIGIN` (taken verbatim from the shell env) so the backend signs with the same credentials the `minio` container is started with. When a variable is not set in the shell it falls back to the `.env` value, so a `.env` already tuned for Docker still works. Rationale: the owner's weak dev machine runs the backend with `POSTGRES_HOST=localhost` / `MINIO_ENDPOINT=http://localhost:9000` (runserver + Vite on the host), while the strong machine runs everything in Docker (services reached by container name); one `.env` must serve both. Verified: with a dev-machine `.env` the stack was failing at `wait_for_services` (Postgres at 127.0.0.1) and then at `ensure_bucket` (AccessDenied, backend signed as the `.env` CHANGE-ME credentials while MinIO ran with different ones); after D47 the full stack (postgres healthy, minio, backend healthy, worker, frontend :8080) comes up and `/api/health/` + admin login + `/api/auth/me/` succeed. Owner: could not start the stack, 2026-11-15. |
| D46 | History-table sort/filter (F-HI-6) is **server-side** (the list is server-paginated, so client-side would only affect the loaded page). `GET /api/uploads/` gains a whitelisted `ordering` key (name/size/tags/priority/state/lines/user/started, `-` prefix = descending, unknown → default `-created_at`) plus filters: `name` (searches display + original name), `tags` (comma-separated, any-of), `user` (username search), `size_min`/`size_max` (megabytes), `priority_min`/`priority_max` (0-10), `started_after`/`started_before` (dates YYYY-MM-DD). Invalid/unknown values are **ignored** (not 400) — matching the existing lenient handling of the `state` filter. `name`/`user` order case-insensitively (`Lower`); `lines` and `user` order nulls last. Reading has no dedicated filter (its values are the queued/reading/read_done states already covered by the state filter). Frontend: antd v6's sorter `field` is the column's `dataIndex` (use `columnKey`), and with a **controlled** `sortOrder` the clear click arrives with `order=null` and no column info — `onSort` must map that to the default ordering or the click cycle desynchronizes and the column dies (owner-reported bug, fixed + covered by `uploads-table.test.tsx`). Started rests at the default ordering, so it uses `sortDirections: ["descend","ascend"]`. Filter state is **draft (local) vs applied (query)**: typing/selecting edits only the draft; the **Apply filters** button commits it to the query (and resets to page 1), so no request fires per keystroke; sorting is the exception — a header click commits `ordering` immediately (it is a discrete action, not free typing). Tag filter values are normalized in the API layer (`flatMap` on `,` → `trim` → drop-empty → `join`) before being sent. Row size stays constant while sorting/filtering: Upload/Reading cells render a fixed 3-line layout at a fixed width (empty lines are `visibility:hidden` placeholders) and the table is `tableLayout="fixed"` with an explicit width on every column (owner request 2026-11-15: no jumping table). | owner request, 2026-11-14 (design table approved) |
| D48 | Full-stack Compose uses `.env.docker` via `make up` or `make up-build`. Infrastructure-only Compose uses `.env.local` via `make infra-up`. See the 2026-11-16 change log for verification. | owner request, 2026-11-16 |
| D49 | The owner accepts the current uploader as the baseline for new features. Local databases and end-to-end testing are permitted with RAM monitoring. Develop with Windows/Ubuntu portability in mind and integrate approved feature branches into `develop` (R6–R9). Use RTK for command output in Codex across projects, with project instructions kept in `agent_docs/`. | owner direction, 2026-11-17 |
| D50 | Keep React + Vite. Existing superusers remain administrators. Other existing users have regular access. Only new accounts require first-login password changes. The user-management feature branch starts from `develop`, created from `test`, and was approved for merge into `develop`. | owner clarification and approval, 2026-11-17 |
| D51 | Add a read-only profile for all users and warn administrators about active uploads before account deletion (F-US-6/7). | owner request, 2026-11-17 |
| D52 | Enable self-service email editing on the Profile page and use English for all replies. | owner requests, 2026-11-17 |
| D53 | The offline technology catalog is shared. D61 supersedes the original signed-in-user access policy. A normalized lowercase pair identifies a duplicate across manual writes and CSV imports. Existing case variants are merged by migration. Suggestions use case-insensitive prefix matching with up to 12 distinct results per field. CSV headers are optional, and the supplied sample includes one. | owner feature request, 2026-11-17 |

| D54 | Redesign the presentation using the supplied Downloads/index.html reference, keeping the current font and functionality. Implement through the shared React layout, Ant Design theme and responsive CSS. | owner request, 2026-11-21 |

| D55 | Add an immediate status check on Upload History entry and browser reload, in addition to the existing worker/new_file checks. Preserve upload ownership permissions and refresh the displayed data after the check. | owner request, 2026-11-21 |
| D56 | Audit application-wide backend and frontend test coverage and add unit and integration regressions for unverified workflows, edge cases, and error recovery. Measure the suites against the same source sets before and after the expansion. | owner request, 2026-11-21 |
| D57 | Apply the configured stale multipart expiry to the local object store. After a successful first-login or profile password change, clear the session and show “Password updated. Sign in again.” on the login page. | owner follow-up, 2026-11-21 |
| D60 | Add three sensitivity levels and default missing imports to Medium. Retain two-column CSV support and preserve the existing level on duplicate pairs. Place the import buttons side by side in distinct styles and shorten the sidebar label. | owner request, 2026-11-22 |
| D66 | The browser hashes new files in 4 MiB chunks in a Web Worker. PostgreSQL enforces uniqueness of the submitted lowercase SHA-256 across accounts for both retained and unfinished uploads. Expired sessions release the digest so the file can be retried. Records created before this change can have a null digest. | owner request, 2026-11-28 |
| D61 | Group workspace navigation in this order: Audit management, Data management, Administration. Remove the Elastic Data page. Restrict every Offline technology route and API to superusers. Port the five audit reference views to the native uploader design using synthetic sample data for local review. | owner, 2026-11-24 |
| D62 | Keep the Uploader shell, account controls and D61 group order. Phase 2 starts after approval of the gap audit. **Changed 2026-11-28:** the owner asked for username and password in the Credential Records table, so the live Elastic connector returns both (plaintext) to signed-in operators; the earlier metadata-only restriction is removed. | owner Phase 2 confirmation 2026-11-25; owner request 2026-11-28 |
| D63 | Show Resume and Edit in every Upload History row. Disable unavailable actions and explain the reason on hover and keyboard focus. Tables use the available workspace width and scroll within the table at narrow widths. Audit text filters stay in draft until Apply or Enter. | owner UI feedback, 2026-11-27 |
| D64 | Keep Target List header labels, sort and filter controls, and row previews inside their own columns. Long preview text truncates visually while the full list remains available in its dialog. | owner UI feedback, 2026-11-28 |
| D65 | Target List rows come from PostgreSQL (`/api/audit/targets/`), not Elastic. The local `uploader` DB currently has zero target/subdomain/login-page rows, so the table is empty. In `CREDENTIAL_DATA_SOURCE=elastic` mode `record_count` is deliberately 0 (no PostgreSQL sample-record join). Owner chose **no change** on 2026-11-28: do not run `seed_audit_sample` and do not add an ES-backed count; the owner will populate the inventory database. | owner decision, 2026-11-28 |

---

## 6. Architecture

```
 Browser (React UI) ──/api──▶ nginx ──▶ backend (Django + gunicorn) ──▶ PostgreSQL 16
        │                                  │   │
        │ presigned PUT (file parts)       │   └──▶ Elasticsearch (external; sample data for now)
        ▼                                  ▼
      MinIO ◀──────────────────────── worker (periodic jobs) ──▶ Reader status API (POST file_ids)
        ▲
        └── presigned GET ── Reader ──▶ backend /api/reader/new_file
```

With `MINIO_SAME_ORIGIN_BROWSER=true` (D45, F-UP-10) the "presigned PUT" line becomes
`Browser ──▶ nginx location /<bucket>/ ──▶ MinIO` (path + Host passed through unchanged), so the
browser only ever shows the UI's own origin.

Repo layout:

```
.env.example            all config keys (copy to .env)
docker-compose.yml      system: postgres, minio, backend, worker, frontend(nginx)
docker-compose.test.yml test stack + test runner → test_results/
backend/                Django project: core, accounts, uploads, reader, elastic
frontend/               React app (bulletproof-react layout, F-UI-2)
test_results/           integration test output (git-ignored)
agent_docs/             agent documentation (this folder)
```

Environments:
- **Development**: current Windows host, with local database and end-to-end testing permitted. Check installed tools and available RAM before starting services.
- **Production**: Ubuntu 24.04 + Docker.

---

## 7. Domain model

`UploadedFile`: `id` (UUID) · `display_name` · `original_filename` · `content_type` · `size_bytes` ·
`client_last_modified` · `tags` · `priority` · `bucket` · `object_key` · `s3_upload_id` · `part_size` ·
`total_parts` · `state` · `uploaded_bytes` · `upload_speed_bps` · `last_activity_at` ·
`last_progress_at` · `uploaded_at` · `expired_at` · `reading_started_at` · `read_finished_at` ·
`reader_status_at` · `reader_checked_at` · `reader_error` · `lines_read` · `lines_accepted` ·
`requeue_count` · `created_by` · `created_at`.

```
uploading ──(no activity 30 min)──▶ paused ──(resume, slot + space ok)──▶ uploading
uploading ──(all parts stored, complete)──▶ queued
uploading / paused ──(no activity for 7 days)──▶ expired   (multipart aborted)
queued ──(new_file)──▶ reading
reading ──(status: done)──▶ read_done
reading ──(missing from a successful status)──▶ queued       (requeue_count + 1)
```

---

## 8. API overview

Full, always up to date: Swagger `/api/docs/`. Errors are always `{"code", "detail", ...}`.

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/api/health/` | — | process + PostgreSQL up |
| POST | `/api/auth/token/`, `/api/auth/token/refresh/` | — | login, refresh (rotating) |
| GET / PATCH | `/api/auth/me/` | JWT | read the current account / update its email address |
| POST | `/api/auth/password/` | JWT | change own password and revoke previous tokens |
| GET / POST | `/api/auth/users/` | Superuser JWT | list and filter users / provision a user |
| GET / PATCH / DELETE | `/api/auth/users/{id}/` | Superuser JWT | deletion preview / activate or deactivate / confirm and delete |
| GET / POST | `/api/uploads/` | JWT | history (`?page&page_size&state&ordering&name&tags&user&size_min&size_max&priority_min&priority_max&started_after&started_before`, D46) / start (429, 507) |
| GET / PATCH | `/api/uploads/{id}/` | JWT | details / edit (409 `not_editable`) |
| POST | `/api/uploads/refresh-reader-status/` | JWT | Immediately refresh Reader progress for a visible reading file on page entry |
| POST | `/api/uploads/{id}/parts/` · `progress/` · `resume/` · `complete/` | JWT | upload session |
| GET | `/api/stats/` | JWT | summary cards |
| GET / POST | `/api/offline-technology-properties/` | Admin JWT | List and filter properties / create a pair |
| GET / PUT / PATCH / DELETE | `/api/offline-technology-properties/{id}/` | Admin JWT | Read, update, or remove a pair |
| POST | `/api/offline-technology-properties/import/` | Admin JWT | Import CSV and return total, inserted, and duplicate counts |
| GET | `/api/offline-technology-properties/suggestions/` | Admin JWT | Get up to 12 distinct prefix matches for `field` and `q` |
| GET | `/api/elastic/records/` | JWT | Elastic table (503 with reason) |
| POST | `/api/reader/new_file/` | `X-API-Key` | reader queue (§4.1) |
| GET | `/api/schema/`, `/api/docs/` | — | OpenAPI / Swagger |

---

## 9. Configuration

Every critical setting is a key in the root `.env` (R13); `.env.example` documents each with a safe
default; `.env` is git-ignored. UI settings are `VITE_*` keys in the same file, baked into the UI
image at build time (rebuild after changing).

---

## 10. Phases

| Phase | Scope | Status |
|-------|-------|--------|
| 11 | Target, credential and audit management | Phase 2 UI checklist re-walked and exercised against Chromium and local Django. Target and sample credential advanced filters, job filters and pagination run server-side. Live Elastic now returns username and password as well as metadata (2026-11-28). The checklist tracks outstanding production data and environment verification. |
| 0 | Agent docs, git, `.env.example` | done 2026-11-07 |
| 1 | Backend core, resumable upload, slot limit, space check, worker | done (run 2) |
| 2 | Reader queue, status polling, requeue | done (run 2) |
| 3 | Elasticsearch layer, sample data, stats | done (run 3) |
| 4 | React UI, full docker | done (run 4); CORS fix + Swagger after the owner's manual test |
| 4b | Frontend rewrite (D43) + reader status input (D42) | built 2026-11-09; run 7 passed before later changes |
| 5 | User management (D50) | implemented on `codex/user-management`; approved for `develop` |
| 6 | Offline technology property | base feature and D60 follow-up approved for `develop` |
| 7 | Legacy console UI presentation (D54) | owner approved commit and merge into `develop` on 2026-11-21 |
| 8 | Reader polling diagnostics, page-entry check and history Refresh button (D55) | owner approved commit and merge of `codex/reader-page-refresh` into `develop` on 2026-11-21 |
| 9 | Test coverage expansion and audit fixes (D56, D57) | owner approved commit and merge of `codex/comprehensive-test-coverage` into `develop` on 2026-11-21 |
| 12 | Upload picker restrictions and SHA-256 duplicate prevention (D44, D66) | owner approved integration into `develop` on 2026-11-28 |

---

## 11. Open questions

- **OQ-8** MinIO image: the official `minio/minio` is no longer published; default `MINIO_IMAGE=pgsty/minio:RELEASE.2026-08-04T00-00-00Z` (community build; every test run passed with it). Keep it, or use an image/server the organization already has?
- **OQ-10** (informational) Elasticsearch version/auth of the other services: unknown; not blocking (D32).
- **OQ-11** Reader status call: `POST` with JSON body `{"file_ids": [...]}` (current, D42) or `GET` with `?file_id=…` query parameters? Only matters for the reader team.
