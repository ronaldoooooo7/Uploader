# Uploader — project specification (single source of truth)

- [Current phase status](#10-phases)
- [Reader API contract](#4-reader-contract-v2--share-with-the-reader-team)
- [Audit management console](#appendix-a-audit-management-console)
- [Historical project records](#appendix-b-historical-project-records)
- [Operations and testing](OPERATIONS.md)
- [Change log](CHANGE-LOG.md)

> Baseline recorded on 2026-11-17 · Status: **phases 0–4 done**; frontend rewritten to the bulletproof-react
> structure; reader status API receives reading file IDs. Run 7 passed before later changes. The owner accepts
> the current version as the baseline for new features.
>
> This file holds everything an agent needs about the product: purpose, rules, the exact features
> (every answer the owner gave is written here as a precise feature), the reader contract, decisions,
> architecture, configuration, phases and open questions. If a new request does not fit what is
> written here, **stop and ask the owner** whether a rule is changing or whether it is a new need
> outside the original goals (R3). See the [original owner brief](#original-owner-brief-2026-11-07).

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
| R1 | Keep a change log at `agent_docs/CHANGE-LOG.md`; every change is recorded there. |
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
| R13 | All critical configuration is set in `.env.local` (local dev and `make infra-up`) or `.env.docker` (full Docker Compose stack) at the repo root (`.env.example` documents every key) — including UI settings (`VITE_*`). Backend, frontend, and Docker never read `.env`. |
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
| F-UP-6 | Name, tags and priority can be edited **only while the file has not been handed to the reader** (`uploading`, `paused`, `queued`). Unfinished uploads (`uploading`, `paused`, before uploading finishes) can be **deleted** by the uploader or an administrator (`DELETE /api/uploads/{id}/`), aborting the MinIO multipart upload and removing the row. |
| F-UP-7 | An upload with no activity (heartbeat or part request) for `UPLOAD_STALL_TIMEOUT_MINUTES` (30) becomes `paused` and frees its slot. The user resumes it by **picking the same file again** (matched by name + size + last-modified); resuming needs a free slot and free space. Uploading only runs while the browser tab is open. |
| F-UP-8 | An unfinished upload with **no activity** for `UPLOAD_EXPIRY_DAYS` (7) is aborted in MinIO and becomes `expired` (inactivity, not age: a 1 TB upload may legitimately run longer than 7 days). |
| F-UP-9 | Accepted file **types** are limited by `UPLOAD_ALLOWED_EXTENSIONS` (comma-separated extensions, dot optional, case-insensitive). **Empty = accept any type** (the default). The new-upload picker reads `allowed_extensions` from `GET /api/uploads/config/` and applies it when choosing or dropping a file. The server refuses disallowed extensions at `POST /api/uploads/` with HTTP 415 `file_type_not_allowed` (+ the `allowed` list) before creating a multipart upload. |
| F-UP-10 | **Optional same-origin file transfer** (`MINIO_SAME_ORIGIN_BROWSER=true`, D45): the presigned part-PUT URLs point at the **UI's own origin** (`http://<UI-host>:<UI-port>/<bucket>/…`) instead of MinIO's address, so the browser's network tab (F12) never shows MinIO — exactly like the API calls. The UI's web server (nginx in docker, Vite in dev) proxies `/<bucket>/…` to MinIO **without changing the path or the Host header** (both are part of the S3 signature). Side effects: MinIO's port no longer needs to be reachable from browsers, and no CORS is needed for uploads. Default `false` = direct browser→MinIO (F-UP-2). `MINIO_PUBLIC_ENDPOINT`, when set, still wins. Owner request, 2026-11-14. |
| F-UP-11 | Check for duplicate uploads on `POST /api/uploads/` by `(original_filename, size_bytes)` against all non-expired uploads (across accounts, retained and unfinished). Matching uploads are rejected before creating a multipart session with HTTP 409 `duplicate_upload`. Client-side SHA-256 hashing is not used (D69). |

### 3.2 Upload history page

| ID | Feature |
|----|---------|
| F-HI-1 | Lists uploads newest first, paginated. Regular users see their own; superusers see all, including records whose uploader was deleted (D50). |
| F-HI-2 | Each row: name (+ original file name), size, tags, priority, upload state with progress bar, uploaded/total, bytes left and estimated time left; reading state (waiting / reading / done) with **lines read** and **lines accepted**; uploaded by; started at. |
| F-HI-3 | When an upload in this browser cannot send data, the reason is shown under its progress bar (e.g. storage not reachable / CORS) instead of a silent 0 %. |
| F-HI-4 | Six summary cards on top: stored (bytes, files), storage free (MinIO capacity), uploads in progress (slots used / max, bytes still to upload, paused), waiting to be read, reading now (file + lines), read (files, total lines read/accepted). |
| F-HI-7 | A Refresh button in the Upload History card checks Reader status immediately and then reloads only the current history query, preserving filters, sorting and pagination. It shows loading while running; API failures show a warning and still reload stored history. It does not reload the browser or explicitly refresh the summary cards. Existing page-entry checks and background refreshes continue. |
| F-HI-5 | An **Upload file** modal (file, name, tags, priority), an **Edit** modal, **Resume** button on unfinished uploads not running in this tab, and a **Delete** action (with confirmation) on unfinished uploads (`uploading`, `paused`). Closing the tab during an upload asks for confirmation. |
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
| F-OT-2 | CSV import accepts UTF-8 records with `pattern,technology` and an optional third `sensitivity` column. Headers are optional. `Path Pattern` is also accepted as the first header. The limit is 10 MiB. Uploader trims and case-folds incoming values. Engine limits paths to 500 characters and technology names to 100. Uploader skips duplicate pairs across the file and Engine catalog, preserving their existing sensitivity. It validates the whole CSV before writing. If a valid import is interrupted during Engine writes, retrying skips pairs already saved. |
| F-OT-3 | Sensitivity supports Engine's Unassigned, Low, Medium, and High levels. Manual creates without a level and CSV rows with missing or blank sensitivity default to Medium. The add and edit dialogs offer a sensitivity selector and the grid can display, filter and sort by level. The sidebar reads Offline technology. The import dialog places the outline Sample CSV button beside the primary Select CSV button. |
| F-OT-4 | Engine owns the catalog. Uploader keeps its administrator-only API and maps a property to an Engine endpoint, using `path`, `technologyId`, and `sensitivity`. Uploader reads and resolves technology names through Engine's technologies API. The Uploader migration drops the legacy catalog table. |

### 3.11 Audit management

| ID | Feature |
|----|---------|
| F-AUD-1 | System Overview, Target List, Credential Records and Audit Monitor appear in the shared Uploader workspace. Target Profile opens from a domain link. The UI acceptance list is [audit feature inventory](#audit-feature-inventory) §7, subject to D62 and the data precedence in [approved audit console specification](#approved-audit-console-specification). |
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
| D67 | Keep four Markdown files in `agent_docs/`. Store audit requirements in `PROJECT.md`, put setup and testing in `OPERATIONS.md`, and use the canonical name `CHANGE-LOG.md`. Preserve historical content pending owner approval of cuts. | owner direction, 2026-11-29 |
| D68 | Move the Offline Technology catalog to Engine's endpoints and technologies APIs. Keep Engine changes subject to separate owner approval and use a separate branch for any approved Engine work. | owner request, 2026-11-30 |
| D69 | Replace browser SHA-256 file hashing and `UploadedFile.sha256` (supersedes D66) with server-side `(original_filename, size_bytes)` duplicate detection against non-expired uploads (`duplicate_upload`, HTTP 409). Removes client hashing, `@noble/hashes`, and the `sha256` column/constraint via migration `0005`. | owner request, 2026-12-06 |
| D70 | Target List modal UI: show technology version in its own column (not joined to the name); group Login Pages viewer URLs under their subdomains; in the Audit submission modal allow domains to collapse/expand, add a search box, and pre-fill each domain's queue priority from the existing audit job priority instead of the fallback. Scope is Target List only; the Target Profile subdomain technology editor keeps its current combined text. | owner UI feedback, 2026-12-07 |
| D72 | Target List default page size is 20 (was 10). Owner abandoned the request to sort by Record Count, Suffix and Sensitivity in live mode after confirming the live Engine rejects those three `ordering` keys; no UI or Engine change was made for that part. *(Partially superseded by D73 for Record Count and Suffix.)* | owner request and follow-up, 2026-12-08 |
| D73 | Enable live Target List sorting by **Record Count** (`record_count`/`-record_count`) and **Suffix** (`suffix`/`-suffix`) using Elasticsearch (`record_counts` and `suffixes_for`) in `ConsoleTargetList` without forwarding those keys to Engine. **Sensitivity** sorting (`sensitivity_score`) must come from Engine APIs; until Engine supports it, Sensitivity stays disabled in live mode and is proposed in [engine-sensitivity-sorting-proposal.md](engine-sensitivity-sorting-proposal.md). | owner request, 2026-12-08 |
| D71 | Count displays abbreviate large integers (1.1k / 8.7m / 3.1b) with the exact value in a tooltip. Target List adds an **Enriched data** checkbox (on by default, `enrichStatus=done`) beside **Has login page**; empty Business cells show `—`. Advanced Search gains `exists` / `not_exists` (`business: *`, `business: !*`, `business is empty`) in the parser, rule builder, PostgreSQL and Elasticsearch compilers; Engine support is proposed but not yet implemented, so live Target List returns 400 until the Engine team adds it. Target List suffix is fetched from Elasticsearch `suffix.keyword` (the Engine row's `suffix` is empty). Sidebar badges and Quick Profiles now appear on all authenticated pages. System Overview cards in every row (statistics, trend charts, status/distribution, rankings) stretch to equal height. The left-console item and page title read **Upload Files**. | owner UI feedback, 2026-12-08 |
| D74 | Backend, frontend, and Docker never read `.env`; local host/infra runs read `.env.local` and full-stack Docker Compose reads `.env.docker` (updating R13). `Makefile`'s `DEV_ENV` drops the hardcoded `MINIO_PUBLIC_ENDPOINT=http://localhost:9000` override so remote machines honor `MINIO_PUBLIC_ENDPOINT` / `MINIO_SAME_ORIGIN_BROWSER` from `.env.local`. | owner request, 2026-12-13 |
| D75 | Remove all built-in sample data, sample APIs, sample modes (`ALLOW_TEST_FIXTURES`, `ELASTIC_DATA_SOURCE=sample`, `CREDENTIAL_DATA_SOURCE=sample`, `AUDIT_SAMPLE_PROGRESS`), PostgreSQL `audit_inventory` sample models (dropped in migration `0004`), sample seeders/worker job, and `frontend/public/audit-sample/` assets; live Engine, Elasticsearch, and Reader services are the sole runtime data sources. | owner request, 2026-12-14 |
| D76 | Allow permanent deletion of unfinished uploads (`uploading`, `paused`) before upload completes (`DELETE /api/uploads/{id}/`). Aborts the MinIO multipart upload, removes the database row, aborts any in-tab browser upload runner, and follows `visible_uploads` permissions (uploader for own files, admins for any). | owner request & clarification, 2026-12-15 |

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
| 13 | Engine-backed Offline Technology catalog (D68) | implemented in `codex/offline-technology-engine`. Verified supported CSV rows and manual CRUD against an isolated Engine instance. |

---

## 11. Open questions

- **OQ-8** MinIO image: the official `minio/minio` is no longer published; default `MINIO_IMAGE=pgsty/minio:RELEASE.2026-08-04T00-00-00Z` (community build; every test run passed with it). Keep it, or use an image/server the organization already has?
- **OQ-10** (informational) Elasticsearch version/auth of the other services: unknown; not blocking (D32).
- **OQ-11** Reader status call: `POST` with JSON body `{"file_ids": [...]}` (current, D42) or `GET` with `?file_id=…` query parameters? Only matters for the reader team.
- **OQ-15** Engine should expose a server-side Target List page endpoint (nested rows, filters, sorts, boolean AST). Contract proposal: `agent_docs/engine-target-page-api-proposal.md`. Waiting for the Engine team's answers on endpoint name, `page_size`, sensitivity, `record_count` ownership and AST acceptance. Uploader keeps the page-scoped mitigation until then.

---

## Appendix A. Audit management console

- [Approved audit console specification](#approved-audit-console-specification)
- [Audit feature inventory](#audit-feature-inventory), including the [acceptance checklist](#7-flat-completeness-checklist)
- [Audit backend and data-source plan](#audit-backend-and-data-source-plan)
- [Phase 2 review snapshot](#phase-2-review-snapshot)

### Approved audit console specification

> **Single authoritative spec for the HTML→React build.** Merges the implemented reference
> (`index (13).html`) with the project's architecture/data strategy.
>
> **Rule: when this doc and the reference HTML disagree, the reference HTML wins** (owner decision,
> 2026-11-25). The full verbatim feature inventory of the reference is in
> [audit feature inventory](#audit-feature-inventory) — treat it as the detailed source of truth for exact labels,
> defaults, formulas, and per-page behavior. This document is the index + the project-level
> decisions that the inventory (being UI-only) does not contain.
>
> Owner clarification rounds: 2026-11-18, 2026-11-22, 2026-11-23, 2026-11-24, 2026-11-25.

#### 0. Precedence and scope

1. **Source of truth for UI behavior** = [audit feature inventory](#audit-feature-inventory) (extracted from `index (13).html`).
   It is exhaustive; implement **every** checklist item in its §7.
2. **Source of truth for data/backend** = this doc §1 (data strategy) +
   [audit backend plan](#audit-backend-and-data-source-plan) (connector, seed, access control, definition of done).
3. **Resolved conflicts** (2026-11-25), all decided in favor of the reference HTML:
   - **Password** = **plaintext + copy icon; no mask, no reveal toggle, no access audit log**
     (retires the 2026-11-24 mask/reveal plan). See `impl-plan` for the still-active
     field-allowlist + JWT access controls.
   - **Average audit duration** = **not rendered** as a widget (the calculation may remain in the data
     layer, matching the reference).
   - **Technology categories** = the reference's category sets (inventory §2.2) are authoritative.
   - **Undiscussed reference features are kept**: inline enriched-field editing (Business/Company/
     Nationality/Language), inline subdomain login-URL editing, the subdomain technology editor,
     **Quick Profiles** (sidebar tracked domains + admin modal), and the **Latest Valid Credentials
     (Last 5)** Overview widget.

#### 1. Data and backend strategy (project-level; not in the UI inventory)

- **New Django app** (e.g. `audits/`) with models: `Target`, `Subdomain`, `Technology` (or JSON),
  `AuditJob`, `SubdomainComment`. Shapes per inventory §2.2.
- **Credential records** come from a **read-only Elasticsearch connector** gated by
  `CREDENTIAL_DATA_SOURCE=sample|elastic` (default `sample`). Field allowlist:
  `domain, url, username, password` + UI metadata only — never the full ES document. The owner
  connects the real index on a stronger machine via `.env` only; the connector must be written now.
- **Enriched targets + audit jobs** live in the uploader's own **PostgreSQL**. Sample vs real = who
  writes the rows (the seed command vs the owner's real services), not a different engine.
- **Seed command** (e.g. `seed_audit_sample`) populates deterministic sample data modeled on the
  reference's `createInitialDatabase()` (seed `mulberry32(20261121)`), so the React app is fully
  populated in `sample` mode.
- **Mutations** (submit to audit queue, add/edit comments, inline edits) → **`501 not_implemented`**
  for now (read-only build). The three guard endpoints already returning `401/403/501` stay as-is.
- **Credential-list API is JWT-gated** (signed-in operator). No public registration path.
- API: DRF + JWT, **server-side paging/filter/sort**, stable error `code`s, every endpoint documented.

#### 2. Pages (all five — exact behavior in [audit feature inventory](#audit-feature-inventory))

| Page | Inventory § | Key points (see inventory for the full detail) |
|---|---|---|
| **System Overview** | 3.1 | 6 KPI cards (formulas + period deltas + click-through), 3 time-trend charts, 3 distribution widgets, Latest-Valid-Credentials (Last 5) table, Top-10 rank lists, full-width technologies-by-category widget + version modal. Global filter bar (period 7/14/30/90d, granularity, target datalist) + auto-refresh (15s/30s/60s/5m, default 30s). |
| **Target List** | 3.2 | 11 columns (checkbox + 10 data columns), `Has login page` scope ON by default, main search, Tech Categories popover, inline column filters (numeric shorthand, sensitivity syntax, lenient login-page regex), Advanced Search (visual + manual parser), column visibility, row selection, queue action. |
| **Credential Record List** | 3.3 | 6 columns incl. **plaintext password + copy**; status segmented filter (All/Untried/Checked/Unchecked/Valid/Invalid); parent-target enriched filters (Business/Company/Nationality/Language/tech-categories/login-page-regex/sensitivity); route prefilters; Advanced Search. |
| **Audit Monitor** | 3.4 | 9 columns keyed by **login page URL**; 4 global stat cards; stage tabs (All/Queued/Running/Done); 60s auto-refresh tick; counter drill-down pills; screenshot thumbnails. |
| **Target Profile** | 3.5 | Identity + enriched card (with inline editing), sensitivity summary, technology frequency (top 3 + expand grouped by category), Audit Results box (per-login-page breakdown table), Subdomains & Login Pages table (8 cols incl. comments, inline URL edit, tech editor, per-row queue action), not-found state. |

**Shared components** (inventory §4): Advanced Search (visual builder + manual query parser,
AND/OR/NOT, operators by type), column-visibility popover (at-least-one rule), pagination (10/20/50/
100/200), copy-to-clipboard with fallback, date/time formats, lenient regex, route-hash prefilters.

**Modals** (inventory §5): generic list viewer, target technology viewer, subdomain technology
editor, audit submission **tree checklist** (priority cascade Subdomain→Domain→Fallback, default 5),
audit bucket/record preview, screenshot lightbox, subdomain comments, Overview technology-version
modal.

**Fidelity** (inventory §6): exact semantic colors/states and responsive breakpoints — replicate the
reference palette and layout behavior.

#### 3. Frontend conventions (project standard — R16 / F-UI-2/3 / D43)

- **bulletproof-react** structure: `features/<feature>/{api,components,hooks,stores,utils}`; shared
  components in `components/`; no cross-feature imports (compose in `app/routes`); `@/` alias;
  kebab-case files.
- **All HTTP** through `@/lib/api-client` (axios, base URL `VITE_API_URL`); react-query hooks;
  `get-*.ts` request pattern. Replace the reference's embedded `ServerAPI`/`DB` with real API calls.
- **Ant Design** UI kit, English only, LTR.
- Before hand-off: `npm run check` (typecheck, ESLint, Prettier, Vitest) must pass.

#### 4. Definition of done

- `npm run check` passes.
- Backend unit + integration tests pass (PostgreSQL), including the Elastic connector against a mock
  Elasticsearch (like `mock_reader.py`).
- `make up-build` brings the stack up; **all five pages render with sample data** and match the
  reference's behavior (verify against inventory §7 checklist item by item).
- Switching `CREDENTIAL_DATA_SOURCE` to `elastic` needs **no code change**.
- `CHANGE-LOG.md` + `PROJECT.md` (F-* / D* / phase) updated.

#### 5. Superseded documents

- [superseded audit UI requirements](#superseded-audit-ui-requirements) — superseded by this spec (the HTML is now the
  source of truth; several of its items, e.g. masked password, were overridden 2026-11-25).
- [audit backend plan](#audit-backend-and-data-source-plan) — still **active** for data/backend/access-control,
  with its credential-display section updated 2026-11-25.

### Audit feature inventory

**Purpose:** Implementation inventory of the behavior present in the self-contained reference `index.html`. It describes existing behavior, not recommended behavior. The reference is a single-page HTML/CSS/JavaScript prototype with inline SVGs and an in-memory `DB`/`ServerAPI`; “server-side” labels in the UI describe the simulated API/paging contract, not a remote service.

#### 1. Pages, navigation, and shell

##### 1.1 Routes and navigation

Routing uses `window.location.hash` and `hashchange`; unknown paths resolve to Target List. Supported hashes:

| Hash | View | Parameters |
|---|---|---|
| `#overview` | System Overview | None |
| `#targets` | Target List | None |
| `#records` | Credential Record List | None |
| `#records?target=…&subdomain=…&url=…&status=…` | Credential Record List, filtered | `target`, `subdomain`, `url`; `status` defaults to `all`; empty values omitted by hash builder |
| `#audits` | Audit Monitor | None |
| `#target/{URL-encoded-domain}` | Target Profile | URL-encoded domain |

The sidebar’s **Workspace** links are **System Overview**, **Target List**, **Credential Records**, and **Audit Monitor**. Exactly one current main view gets `.active`; active Target Profile is reflected in a Quick Profile link, not as a fifth Workspace nav item. Sidebar badges show `Live` for System Overview, `DB.targets.length`, `DB.records.length`, and `DB.audits.length` for the remaining items. Audit Monitor badge gets live styling when at least one job is running.

`navigate()` records the prior hash in `state.routeHistory` when changing hash, then route parsing/reset behavior runs. Route parameters on Credential Record List populate target/subdomain/URL/status filters and reset its page to 1. Entering Target Profile clears its subdomain search, technology expansion, enriched-edit mode, login-URL edit state, profile-audit page/stage/search; it does not clear global table visibility preferences. In-app drills configure relevant filter state, reset page to 1 and navigate. When a link is marked `target="_blank"`, it opens a browser tab in a normal browser; within a sandboxed `about:srcdoc`/preview it is intercepted and navigates in-app with a toast explaining that behavior.

There are no page-level in-page tabs. Segmented controls on Overview are filter slicers; Credential Records and Audit Monitor segmented controls are status/stage filters.

##### 1.2 App shell

- Document title: **Target, Credential & Audit Management Console**; `lang="en"`; responsive viewport meta tag.
- Brand: inline shield icon, **AuditScope**, subtitle **Target & Credential Ops**.
- Sidebar: dark navy vertical navigation; Workspace group; **Quick Profiles** module; bottom server indicator and text **Server-side paging & filtering active**.
- Quick Profiles subtitle: **Admin tracked · Audit process · Valid (last 7d)**. Each tracked row links to the Target Profile, has stage dot/domain and `<n> valid`; empty text is **No audited domains tracked. Click Edit to add.** The **Edit** button opens Admin: Tracked Quick Profiles.
- Server indicator text is `{runningCount} auditing · {queuedCount} queued` when either count is nonzero, else **All audits done**. Dot is blue if any running, amber if queued (and none running), otherwise green.
- Main content gets a page-specific title/subtitle and action area. No actual global header, username, account identity, or **Log out** control exists in the app shell. A generated screenshot illustration contains a mock “Signed in as” label, but that is screenshot art only, not a shell feature.
- Toasts are appended to `#toast-root`, fade/remove after about 4.2 s plus 220 ms transition. Copy, queue, refresh, and validation actions use toast feedback.
- Modal content is rendered into `#modal-root`; overlays close according to each modal’s backdrop behavior. Global Escape closes an open popover first, otherwise the modal. Clicking outside popovers closes them.

#### 2. Data model and API

##### 2.1 Database generation and persistence

`createInitialDatabase()` deterministically creates seeded target, subdomain, credential, and audit data using `mulberry32(20261121)`, but timestamps are relative to current runtime `Date.now()`. It includes enriched and unenriched targets, queued/running/done/no-audit cases, multiple subdomains/login pages, and varied records. UI edits mutate the in-memory objects; selected data is persisted in `localStorage` under the exact keys listed below. There is no network request/database service.

##### 2.2 Entity shapes

Types below are the actual logical shape; fields may be null/absent where noted.

**Target (`DB.targets[]`)**

| Field | Type / values | Meaning |
|---|---|---|
| `domain` | string | Target domain; primary identity used for route and joins. |
| `suffix` | string | Domain suffix such as `.com`, `.co.uk`. |
| `enriched` | boolean | Whether target-level enrichment exists. |
| `business` | string or `null` | Business/sector label; editable. |
| `company` | string or `null` | Company/legal name; editable. |
| `nationality` | ISO-like country code string or `null` | Flag/code display; editable. |
| `language` | string or `null` | Language label; editable. |
| `subdomains` | array of Subdomain | Target’s discovered subdomains. |
| `technologiesByCategory` | array of `{ category: string, technologies: TechnologyDetection[] }` | Precomputed target-level tech grouping used for lists/filtering and Overview. |
| `technologies` | array of `{ name: string, version: string|null, category: string, count: number }` | Precomputed target-level detections/frequency, sorted by count descending then name. UI treats target-level stack as read-only. |
| `loginPages` | string[] | Derived URLs from subdomains with nonblank `loginPage`. |
| `discoveredAt` | ISO timestamp string | Target discovery time. |

`getTargetRow()` projects additional derived fields: `record_count`; `sensitivity_high`, `sensitivity_medium`, `sensitivity_low`, `sensitivity_not_detected`; `sensitivity_levels` (present levels); `sensitivity_score` (High×100000 + Medium×1000 + Low×10 + Not detected); `subdomain_names`; `tech_categories`; `tech_strings` (`name [version] [category]` formatting, with category bracket only when set).

**Subdomain (`target.subdomains[]`)**

| Field | Type / values | Meaning |
|---|---|---|
| `subdomain` | string | Fully qualified hostname. |
| `loginPage` | string, possibly empty | Login URL; inline editable, blank means no login page. |
| `sensitivity` | `High`, `Medium`, `Low`, `Not detected`, or `null` | Sensitivity of this login page. UI displays dash when no URL. |
| `technologies` | array of `{ name: string, version: string|null, category: string }` | Subdomain stack; editable via grouped technology modal. |
| `technology` | string (often primary technology; may be empty) | Compatibility/legacy primary name, retained with the stack. |

The initial spec provides a primary technology per subdomain, then generated stack entries add 2–3 pool technologies (ensures at least three where possible); duplicate names are removed case-insensitively. Category defaults through `getTechCategory()`, unknown names fall into **Miscellaneous**.

**Technology detection**

- Target detection: `{name, version, category, count}`. `count` is an integer generated for each enriched target’s named detection; it is the count used for “×N” frequency/repetition badges, not a distinct target count.
- Subdomain stack entry: `{name, version, category}`; no count field in the stack.
- Category group: `{category, technologies:[...]}`.
- Overview groups detections per category and technology name; target count uses a distinct domain set. `usage` sums `tech.count || 1`; version sub-breakdown includes `version` (nullable), distinct `targetCount`, and summed `usage`. Category `totalUsage` sums detection counts. Sort order: categories by target count desc, totalUsage desc, category asc; technologies by targetCount desc, usage desc, name asc; versions by targetCount desc, usage desc, version descending (string comparison). The overview chips do not split same technology into separate version chips.
- Technology categories in the code:
  - **JavaScript frameworks:** React, Next.js, Nuxt.js, Vue.js, Angular.
  - **Web frameworks:** Spring Security, Spring Boot, Symfony, Ruby on Rails, Laravel, ASP.NET, Django, FastAPI, .NET Core, SAP NetWeaver.
  - **Programming languages:** Node.js, Java, Go, PHP, TypeScript, Python.
  - **Security & IAM:** Okta, ForgeRock, ADFS, Keycloak, Auth0, Shibboleth, Azure AD, Clerk, BankID, Fortinet, Ivanti, OpenSSL.
  - **CDN & WAF:** Cloudflare, Akamai, AWS WAF, Fastly, AWS CloudFront, Varnish, F5 BIG-IP, Citrix ADC.
  - **Web servers:** Nginx, Apache, HAProxy.
  - **Databases & Caching:** PostgreSQL, Oracle DB, Redis, MySQL, SQL Server, Kafka.
  - **CMS & Ecommerce:** WordPress, SAP Commerce, Moodle, Magento, Drupal, PrestaShop, Salesforce.
  - **DevOps & Infrastructure:** Kubernetes, GitLab, Terraform, Docker, Exchange, Citrix.
  - **Miscellaneous:** Webpack, Open Graph, Stripe, and any unmapped technology.
- `pickTechVersion(name, seedStr)` chooses deterministic version from a specific variant list where defined; otherwise the fixed version table; otherwise `null`. The multiple-version variant sets in the file are: React `18.3.1 / 18.2.0 / 17.0.2`; Next.js `14.2.5 / 14.1.4 / 13.5.6`; Node.js `20.17.0 / 18.20.4 / 22.8.0`; Okta `2026.10 / 2025.12 / 2024.09`; PostgreSQL `16.4 / 15.8 / 14.13`; Java `21.0.4 / 17.0.12 / 11.0.24`; Spring Security `6.3.3 / 6.2.6 / 5.8.14`; Spring Boot `3.3.4 / 3.2.9 / 2.7.18`; Keycloak `25.0.4 / 24.0.5 / 22.0.5`; Vue.js `3.5.6 / 3.4.38 / 2.7.16`; Nuxt.js `3.13.2 / 3.11.2 / 2.18.1`; Nginx `1.27.1 / 1.26.2 / 1.24.0`; Go `1.23.1 / 1.22.7 / 1.21.13`; Symfony `7.1.4 / 6.4.12 / 5.4.44`; PHP `8.3.11 / 8.2.23 / 8.1.29`; Angular `18.2.3 / 17.3.12 / 16.2.12`; HAProxy `3.0.4 / 2.9.10 / 2.8.11`; Ruby on Rails `7.2.1 / 7.1.4 / 7.0.8`; Auth0 `2.4 / 2.3 / 2.1`; Redis `7.4.0 / 7.2.5 / 7.0.15`; WordPress `6.6.2 / 6.5.5 / 6.4.3`; Laravel `11.23.0 / 10.48.20 / 9.52.16`; MySQL `8.4.2 / 8.0.39 / 5.7.44`; TypeScript `5.6.2 / 5.5.4 / 5.3.3`; Kubernetes `1.31.1 / 1.30.4 / 1.29.8`; Apache `2.4.62 / 2.4.59 / 2.4.57`; GitLab `17.4.1 / 17.2.7 / 16.11.9`; Terraform `1.9.5 / 1.8.5 / 1.7.5`; Docker `27.2.0 / 26.1.4 / 25.0.6`; Fortinet `7.4.4 / 7.2.9 / 7.0.15`; ASP.NET `8.0.8 / 7.0.20 / 6.0.33`; .NET Core `8.0.8 / 7.0.20 / 6.0.33`; Django `5.1.1 / 5.0.9 / 4.2.16`; F5 BIG-IP `17.1.1 / 16.1.4 / 15.1.10`; SQL Server `2022 / 2019 / 2017`; Kafka `3.8.0 / 3.7.1 / 3.6.2`; Python `3.12.6 / 3.11.10 / 3.10.15`; FastAPI `0.115.0 / 0.112.2 / 0.109.2`; Magento `2.4.7 / 2.4.6 / 2.4.5`; Drupal `10.3.5 / 10.2.9 / 9.5.11`; Webpack `5.95.0 / 5.91.0 / 5.89.0`; OpenSSL `3.3.2 / 3.0.15 / 1.1.1w`; Open Graph `2.1 / 2.0 / 1.1`.
- When no variant set applies, the fixed-version table is: ForgeRock `7.5.0`; ADFS `2019`; Akamai `3.2`; Oracle DB `19c`; SAP NetWeaver `7.52`; Exchange `2019 CU14`; AWS WAF `2.0`; Fastly `2.1`; SAP Commerce `2211`; Citrix ADC `14.1`; Moodle `4.4.3`; Shibboleth `5.1.3`; Azure AD `Entra v2`; Citrix `2402`; Clerk `5.6.0`; BankID `6.0`; Stripe `2025-09`; Varnish `7.5.0`; PrestaShop `8.1.7`; Salesforce `61.0`. Cloudflare and AWS CloudFront explicitly map to null. Other unmapped names (including names that have no variant or fixed entry) also return null.
- `recomputeTargetTechnologies(target)` counts occurrences by lowercased tech name across subdomain stacks; count increments once per stack entry, latest encountered nonnull version replaces version, then results sort by count desc/name asc. `updateSubdomainTechnologies()` currently persists the edited subdomain stack but deliberately leaves the precomputed target-level `technologiesByCategory` and `technologies` unchanged.

**Credential record (`DB.records[]`)**

| Field | Type / values | Meaning |
|---|---|---|
| `id` | string, `REC-` plus zero-padded serial | Record identifier. |
| `target` | string | Parent target domain. |
| `subdomain` | string | Parent subdomain. |
| `url` | string | Login URL; synced when URL is edited to another nonblank URL. |
| `sensitivity` | one of four values above, normally string | In seed, null subdomain sensitivity falls back to `Medium` for a record. |
| `username` | string | Visible username. |
| `password` | string | Visible plaintext password in every record table; there is no reveal/mask toggle. Copy icon exists where specified. |
| `status` | `untried`, `valid`, `invalid` | Credential validation status. |
| `discoveredAt` | ISO timestamp string | Record discovery. |
| `validatedAt` | ISO timestamp or `null` | Set when validation occurs; null before checked. |

**Audit job (`DB.audits[]`)** — one job per target + login-page URL, not one per target.

| Field | Type / values | Meaning |
|---|---|---|
| `id` | string `AUD-{number}` | Job ID. |
| `loginPage` | string | Login URL key. |
| `sensitivity` | `High`, `Medium`, `Low`, `Not detected` (fallback `Medium`) | Login-page sensitivity snapshot. |
| `target` | string | Parent domain. |
| `subdomain` | string | Parent subdomain. |
| `stage` | `queued`, `running`, `done` | Queue/execution stage. |
| `priority` | integer 0–10 inclusive | Higher value is earlier. |
| `createdAt` | ISO timestamp | Queue/job creation. |
| `startedAt` | ISO timestamp or `null` | Process start. |
| `endedAt` | ISO timestamp or `null` | Process end. |
| `screenshots` | Screenshot[] | Successful login screenshot records, max 3 generated by progression. |

**Screenshot**: `{id:string, username:string, capturedAt:ISO string, dataUri:string}`. `dataUri` is generated inline SVG data. It depicts a mock authenticated dashboard; it is not an external image or actual browser capture. Audit Monitor and profile show up to two thumbnail buttons and `+N` if more; click opens lightbox.

**Subdomain comment**: `{id:string, author:string, timestamp:ISO string, text:string}`. Comments are keyed in `DB.subdomainComments` by `domain::subdomain`, shown newest-first; add-comment uses author default **Alex Mercer**.

**Other DB fields**: `trackedProfiles:string[]` contains distinct audited domains chosen for Quick Profiles. `getTechCategory(name)` returns the mapping above or `Miscellaneous`. `buildScreenshotDataUri(...)` is an inline-data helper.

##### 2.3 Counters, stages, and relationships

For a domain (or a domain + login URL), count records by status:

- `total` = all matching records.
- `valid` = records whose `status === "valid"`.
- `invalid` = records whose `status === "invalid"`.
- `unchecked` = all other records (`untried` in the modeled status set).
- `checked = valid + invalid`.
- Invariant: `checked + unchecked === total`.
- Audit job `total_records`, `checked`, `unchecked`, `valid`, `invalid` are derived from records matching that job’s `target` and `loginPage` URL. `countSubdomainRecords()` instead counts by parent target + subdomain.

Domain audit stage derives from jobs: no jobs => `null`; any `running` job => `running`; otherwise any `queued` job => `queued`; otherwise `done`. Profile `hasAuditRun` is true when at least one login-page job is `running` or `done` (queued-only is not a run). Seed has per-login-page stage splitting for running domains: first login page may be `done`, last may be `queued`, middle pages `running`.

`tickAudits()` simulates progress: each running job checks at most two untried records per tick; each gets random 25% valid / otherwise invalid and current `validatedAt`; valid may add screenshot until three. A running job with no remaining untried records becomes done and receives `endedAt`. If current running jobs < 5, highest-priority queued job (ties older `createdAt`) is promoted. Re-enqueueing a completed job resets its matching records to untried, clears their validation timestamps and screenshots, and sets job queued; requeueing another existing job updates priority and stage/timestamps if needed.

##### 2.4 Sensitivity

Exact levels: **High**, **Medium**, **Low**, **Not detected**; null is allowed on a subdomain with no URL, and display is `—`. Sensitivity belongs to subdomain/login-page and is copied to associated credential records and audit jobs. Target summary counts only subdomains with nonblank login URL; any such URL not High/Medium/Low counts as Not detected. On login URL edit, blank URL clears sensitivity to null; adding a URL to a subdomain with no sensitivity assigns `Medium`. Login URL change updates matching records and jobs only when old and new URLs are both nonblank; sensitivity edit updates linked records and jobs. Target List sensitivity column is a four-count compact group labeled **High**, **Med**, **Low**, **N/D**; overview, profile, records, and audit views use literal `Not detected` label.

#### 3. Per-page behavior

##### 3.1 System Overview

Title **System Overview**. Subtitle: **Live operational monitoring across targets, credentials, and audits · Click any metric, chart, or row to drill through.**

**Global filters and refresh**

- `Period`: buttons **7d**, **14d**, **30d**, **90d**; default `30d`.
- `Granularity`: **Daily**, **Weekly**, **Monthly**; default `Daily`.
- `Target`: searchable text input `Search domain…` with datalist of all target domains; substring matching (not exact-only); `×` clears when populated.
- No visible Audit State or Sensitivity slicer. API supports those optional filters, but render currently calls it with period/granularity/target only.
- `Reset filters` appears only if range != 30, granularity != daily, or target string nonempty; resets those fields plus hidden stage/sensitivity state to defaults.
- Refresh strip shows `Updated HH:MM:SS`, colored dot (green when refresh enabled, amber off), refresh now button and select **Auto: Off**, **Every 15s**, **Every 30s**, **Every 60s**, **Every 5m**. Default 30s. Both refresh timer and manual refresh call `tickAudits()` and update last-refresh time. Timer rerenders only while Overview is active and no modal is open. Manual action toast: **System overview refreshed.**

**Six KPI cards**

1. **Total Targets** = filtered targets; subline `{enrichedTargets} enriched ({enrichedPct}%)`; period delta is new targets current period vs previous equivalent period. Click => Target List.
2. **Credential Records** = matching records; subline checked and untried; period delta = newly discovered records in current vs previous period. Click => Credential Records `status=all`.
3. **Audits Pipeline** = filtered audit job count; subline done / queued / running; delta based on created jobs in current vs previous period. Click => Audit Monitor.
4. **Valid Credentials** = count of valid matching records; subline valid rate of checked (`valid/(valid+invalid)`, percent to one decimal; 0 if no checked); delta compares valid records validated in current vs previous period. Click => Credential Records `status=valid`.
5. **Login Page URLs** = filtered subdomain login URLs; subline URLs with at least one screenshot and percentage. Delta compares newly discovered login URLs over current vs prior period. Click => Audit Monitor filtered to done.
6. **New This Period ({period}d)** displays `+newRecordsThisPeriod` as large number and `+newTargets` / `+newRecords` detail; combined delta compares total new targets + new records current vs previous. Click => Target List.

Delta calculation: both 0 => `0%`; previous 0/current >0 => `+100%`; otherwise percentage change rounded to one decimal, with ▲/▼/— and green/up, red/down, flat semantics. Period comparison uses current selected length and immediately preceding equal-length interval. Enrichment percentage rounded integer.

**Three time-trend charts**

- **Activity Over Time**: inline SVG paired record-processed and audit-processed bars; header total records/audits across buckets. “Processed” records are those with `validatedAt`, grouped by validation time; audit event assigned using `endedAt || startedAt || createdAt`. Legend **Records processed** => Credential Records checked; **Audits processed** => Audit Monitor.
- **Valid Credential Discovery**: inline SVG green bars, valid records with `validatedAt`, grouped by validation time; **Valid credentials found (click to inspect)** => Credential Records valid.
- **Queue Depth Over Time**: SVG stacked bars queued backlog and running load snapshots at bucket end; header `Now {queued} · Peak {peakQueue}`. Legend **Queued backlog** => Audit Monitor queued; **Active running** => Audit Monitor running.
- Bucket rules: daily by default, one-day buckets for ranges ≤30 days, 3-day buckets when daily selected and range >30; weekly count is at least 4 / `ceil(days/7)`; monthly count is clamped 3–6 based on `ceil(days/30)+2`. Axis labels use short month/day; tooltips include labels and counts. Charts have accessible SVG `<title>` tooltips.

**Three distribution/cycle widgets**

- **Audit Status Breakdown** donut for credential records: **Valid**, **Invalid**, **Untried** and center total. Click slice/legend => Credential Records filtered to matching status.
- **Sensitivity Distribution** stacked bar by login-page URL count, categories High/Medium/Low/Not detected, percent to one decimal; empty message **No login URLs**. Segments/legend clickable => Target List sensitivity filter. Segment labels only shown when share ≥14%; colors: High red `#dc2626`, Medium amber `#d97706`, Low teal `#0f766e`, Not detected slate `#64748b`.
- **Audits by State** horizontal bars **Done**, **Running**, **Queued**, counts and percentage of total. Each row => Audit Monitor matching stage.
- Average Audit Duration is not rendered as a widget, although duration distribution/stat calculations remain in `queryOverview` return data. No standalone duration chart in current page.

**Latest Valid Credentials (Last 5)**

- Most recently validated valid records, at most five, sort by validatedAt (fall back discoveredAt), linked to matching audit job for screenshot.
- Columns in order, all shown by default: **Target**, **Login URL**, **Sensitivity**, **Username**, **Password**, **Screenshots**, **Validated At**. Visibility button `Columns (X/7)`, with Show all in popover.
- Target links to Target Profile. Login URL is clipped with full URL title. Username and plaintext password have copy icons (no reveal/mask). Screenshots show job thumbnails or `—`. Validated timestamp uses locale date/time formatting. Button **View all valid ({validCount}) ↗** => records status valid.
- Top-left count uses valid count and shown row count. Empty text: **No valid credentials match the current filter.**

**Top-10 rank lists**

- **Top Targets by Credential Records**: up to 10, descending record count; bar scaled to max; row click => Credential Records filtered by exact target.
- **Top Targets by Valid Credentials**: up to 10, descending valid count, then valid rate, then domain; displays valid count and checked/rate details as coded; click => records for target and valid status.
- **Top Targets by Login Pages**: up to 10, descending login page count, subdomain count, domain; displays `{n} login / {n} sub`; click => target profile.
- Empty states: **No matching targets.**

**Top Technologies by Usage (Grouped by Category)**

- Full-width widget; category groups sorted by distinct target count descending, then usage descending, then category name ascending.
- Each category heading shows `{targetCount} target(s) · {unique tech count} tech`, category heading click => Target List category filter.
- One compact chip per technology name, not per version; chip shows technology name and distinct target count. Tooltip identifies target/version counts. Chip click opens `overview-tech-versions` modal.
- Technology sorting within category: distinct target count desc, summed usage desc, name asc. Version modal sorts version entries by distinct target count desc, usage desc, version desc; displays proportional bar, rank, version (or **Version not detected**), target count, percentage of technology’s total targets and `×usage` detections. Per-version **Filter Targets ↗** uses technology + version filter; modal primary **Go to Target List ({n} targets) ↗** uses technology name + category, preserving active Overview target as main search. Close via Close/icon/outside backdrop.
- Empty message **No enriched technologies in current filter.**
- Earlier “Top Technology Categories” widget is not present.

##### 3.2 Target List

Title **Target List**. Subtitle **Search, filter, inspect targets and submit selected domains into the audit queue.** Top action **Send to Audit Queue ({selectedCount})** disabled while selection empty.

**Scope/default/query behavior**

- Initial page 1, page size 10, sort `Record Count` descending, main search blank, no category selected, column filters off, advanced panel closed, default `Has login page` scope ON, default visible columns all on, selection empty.
- `Has login page` switch includes only targets having at least one subdomain with a nonblank URL. Badge shows `{withLoginPages}/{all}`; off shows `All {all}`. Turning it off allows no-login-page targets.
- Main search placeholder **Search target / domain name…**; case-insensitive substring of domain only.
- **Tech Categories** popover (`Tech Categories (N)` when selected), title and list say **match any**: target remains if it uses at least one selected category. Search input **Filter categories…**, checkbox per category and target count; Clear button when selected; no-results **No matching categories.**
- **Column Filters** opens inline filter row for visible columns. Number examples `>=2 or 1-3`; sensitivity examples `high, med>=1`, supports level tokens High/h, Medium/Med/m, Low/l, Not detected/nd/not_detected/unknown and comma-separated conditions (all parts required); Login Pages uses case-insensitive regex against any URL and invalid regex is ignored (matches all rather than error). Other fields substring match. Number supports plain exact number, `>=`, `<=`, `>`, `<`, `=`, and inclusive `lo-hi`.
- **Advanced Search** visual builder/manual query panel detailed in Shared Components.
- Active filters render chips and per-filter ×; **Clear all** clears target filters.
- Target query sorts and paginates after filtering, page size choices 10, 20, 50, 100, 200. Main search/category/inline/advanced filters operate in the JavaScript `ServerAPI.queryTargets` then pagination is applied.

**Columns (order; all visible initially)**

1. Checkbox (always present, not part of visibility control): row select; select-all checkbox selects visible current-page domains only.
2. **Target (Domain)**: link to `#target/{domain}`.
3. **Record Count**: count button `{n} records →`; click => Credential Records for target, status all.
4. **Sensitivity**: four compact count pills **High**, **Med**, **Low**, **N/D** with zero-state styling; title includes full level counts.
5. **Business**: value or **Not enriched**.
6. **Subdomains**: inline list preview and count; click opens list viewer.
7. **Login Pages**: inline preview and count; click opens viewer with URLs grouped under their subdomains.
8. **Technologies**: names preview and total; click opens grouped-by-category technology viewer with separate Technology/Version/Count columns.
9. **Nationality**: inline SVG flag + country code; unknown code is plain monospace; empty `—`.
10. **Language**: language or `—`.
11. **Suffix**: suffix pill.

Sort by clicking any visible column heading. Sensitivity sort uses weighted score High×100000 + Medium×1000 + Low×10 + Not detected. Column popover says **Visible Columns**, toggles each table field, has **Show all**, and prevents hiding the last visible field. Displayed as `Columns (X/10)` (checkbox is not counted). Empty table: **No targets match your search** / **Adjust your search query or clear active filters.**

**Selection/bulk audit action**

- Select individual rows; checkbox in header selects/deselects all target rows on current page. Selections are maintained in a Set across pages/filters until cleared or enqueued.
- Selection bar: `{n} target(s) selected for audit`, **Clear selection**, **Queue Selected for Audit**. Both top action and selection button open same audit warning/tree modal.

**List cell viewer**

- Empty list displays `—`. Subdomain/login list preview uses first two items and ellipsis if list length >2 or joined text >26 chars; count badge when truncated. Tech list preview uses first two names and ellipsis under same thresholds and displays total count badge. Click opens searchable modal; details in Modals.

##### 3.3 Credential Record List

Page title **Credential Record List**; target-specific breadcrumb when filtered: **Targets / {domain} / Credential Records**. Target badge and status badge appear when applicable. Subtitle **Browse credential records with audit status filtering, column controls, and manual/visual logical queries.**

**Defaults and filters**

- Initial page 1, page size 20, sort Target ascending, status filter `all`, all six columns visible; no advanced/column filters.
- Main search placeholder **Search target, url, or username…**; case-insensitive substring over target, URL, username (not password/subdomain).
- Status segmented choices: **All**, **Untried**, **Checked**, **Unchecked**, **Valid**, **Invalid**. `Checked` means valid OR invalid; `Unchecked` and `Untried` both mean `status=untried`.
- Exact route prefilters: target/domain, subdomain, URL (case-insensitive exact), status. Filter chips each clear independently.
- **Domain Filters** (parent-target enriched fields) always available: Business text/datalist substring; Company text/datalist substring; Nationality select with **All Nationalities** then distinct target codes (code — country name); Language select with **All Languages** then distinct target languages; Tech Categories any-of multi-select with searchable categories/counts and Clear; Login pages regex text input with example `sso|admin`, case-insensitive, invalid regex ignored; Sensitivity select **All Sensitivity**, **High**, **Medium**, **Low**, **Not detected**. Enriched filters use parent target values; selected sensitivity compares record sensitivity.
- Column Filters and Advanced Search as shared rules. Column sensitivity select offers High/Medium/Low (does not include Not detected in that inline column-filter select); status select offers All, untried, checked, unchecked, valid, invalid.
- Active filters form removable chips; **Clear all** clears record filters. Main and all filters combine with AND.

**Columns (all shown initially, in order)**

1. **Target (Domain)** — link to Target Profile.
2. **URL** — full URL text in clipped mono cell with title.
3. **Sensitivity** — badge (High / Medium / Low / Not detected; null `—`).
4. **Username** — plain monospace text.
5. **Password** — plaintext monospace plus copy icon; no mask or reveal toggle.
6. **Audit Status** — status badge `untried`, `valid`, or `invalid`.

Column heading sorting is available for each visible field; default Target ascending. Column visibility control `Columns (X/6)` and **Show all**, cannot hide all fields. Page-size choices 10, 20, 50, 100, 200. Empty message **No credential records found** / **Try widening your status filter or clearing search criteria.**

##### 3.4 Audit Monitor

Title **Audit Monitor**. Subtitle **Keyed by login page URL. Click any counter to drill down or click screenshots to inspect successful logins.**

- Right side states **Auto-refresh: 1 min · Updated HH:MM:SS**, and **Queue Targets** link to Target List.
- Four stat cards: **Queued Login Pages** (“Ordered by queue priority (0–10)”); **Running Login Pages** (“Actively validating credentials”); **Completed Login Pages** (“100% of records checked”); **Total Login Page Jobs** (“Click any counter or thumbnail to inspect”). Counts are unfiltered global job counts (the stage tabs/search filter table only).
- Stage tabs: **All Jobs**, **Queued**, **Running**, **Done**, with counts. Search placeholder **Filter by login URL, target, or subdomain…**; additionally searches sensitivity. No separate target filter on this page.
- Initial page 1, page size 20, stage filter all, search blank, sort stage ascending, every column visible. Table page sizes 10/20/50/100/200.
- Columns in order: **Login Page URL**, **Sensitivity**, **Target (Domain)**, **Subdomain**, **Priority**, **Process Start Date**, **Process End Date**, **Audit Records**, **Screenshots**. Column visibility `Columns (X/9)` / Show all; headings sortable. Default stage sort uses running, queued, done order in ascending and priority descending as tie-break; date blanks sort as zero. Priority numbers; screenshot count; Audit Records by total then valid.
- Login Page URL cell shows URL plus stage badge and progress bar showing valid and invalid percentages relative to total records; tooltip says Checked `checked/total`. Sensitivity badge. Target is link to Target Profile. Priority pill `P{n}`; styling tiers high at ≥8, med at ≥5, else neutral; title says 0–10 higher = earlier. Dates shown `YYYY-MM-DD HH:mm` local time or `—`, title is locale string. Audit Records cell has clickable pills **Total**, **Checked**, **Unchecked**, **Valid**, **Invalid**; each opens filtered audit-bucket modal for that target/subdomain/URL. Screenshot cell shows up to two click-to-open thumbnails + `+N`; no shots = `—`.
- Empty table: **No audit jobs in this stage** / **Select targets from the Target List to enqueue new login-page audits.**
- Automatically ticks all audit jobs every 60,000 ms, updates timestamp and rerenders only if Audit Monitor active and no modal open.

##### 3.5 Target Profile

Route `#target/{domain}`. Header breadcrumb **Targets / {domain}**, title **Target Profile**, top-right **Queue for Audit** button (opens audit tree for this target). Missing domain state: title **Target Not Found**, message **No target found for "{domain}"**, button **Return to Target List**.

**Identity + enrichment card**

- Shows domain, suffix, derived audit status or **Not audited**, and **Enriched** or **Unenriched** badge. If unenriched, text **Enriched metadata is not available for this domain.** and **Add Enriched Data** edit CTA. Enriched target text: **Enriched target intelligence shown below.**
- Total Credential Records number and **Detail** link opening new tab to `#records?target={domain}` with status all; preview sandbox navigates in-app.
- Enriched Data panel is rendered if target enriched or editing. Fields: **Business**, **Company**, **Nationality**, **Language**, **Sensitivity (Login Pages)** count pills (**High**, **Medium**, **Low**, **Not detected**), **Technologies (Most Frequent)**.
- Edit control supports inline Business text + datalist, Company text, Nationality country select (`— Unspecified —`, code — name; retains unknown existing code option), Language text + datalist. Save trims fields and uppercases nationality; any nonempty value marks enriched. Cancel resets edit without save. This UI does not edit target technologies.
- Technology summary sorted frequency descending, initially top 3; pills show name, optional `v{version}`, and `×count`. **Show all N** / **Collapse**, `+N more`; expanded panel title **All Detected Technologies (N) — Grouped by Category (N)**, category cards, name/version or `n/a`, frequency bar and `×count`; no detections => **None detected**.

**Audit Results box (always present)**

- If any login-page job is running/done: header **Audit Results**, derived domain badge, login page count, **View in Audit Monitor →**. Shows target progress `checked / total` and percent plus progress bar, then cards **Checked**, **Unchecked**, **Invalid**, **Valid**. Each card has **More info** link opening new tab to records prefiltered by this target and bucket/status.
- Includes **Per-Login-Page Audit Breakdown** with stage filter chips **All**, **Queued**, **Running**, **Done** and counts, search **Filter login URL or subdomain…**, `Columns (X/8)`, all columns visible, sortable/pageable. Columns: **Login Page URL**, **Sensitivity**, **Subdomain**, **Priority**, **Process Start Date**, **Process End Date**, **Audit Records**, **Screenshots**. No Target column because profile already scopes it. Cells and audit-bucket drill-through match Audit Monitor. Page size default 10.
- If domain stage queued and no running/done: status notice with badge queued and `{n} login pages queued`, top-priority `P{max}`; text says results appear once execution begins. **View in Audit Monitor →**. No result counters/table at this point.
- If never queued/audited: **Not audited**, text **Not queued and never audited** and **This domain is not in the audit queue and has never started auditing.**, plus **Queue for Audit**.

**Subdomains & Login Pages table**

- Card heading **Subdomains & Login Pages** and total subdomain badge. Search placeholder **Filter subdomains, URLs, or tech…**; case-insensitive substring over hostname, login URL, sensitivity, technology name/version (and legacy primary technology). Table-top count shows total vs filtered. `Columns (X/8)`; all shown by default.
- Columns in exact order: **Subdomain**, **Login Page**, **Sensitivity**, **Technologies**, **Records**, **Comments**, **Audit Status**, **Queue for Audit**.
- Subdomain hostname monospace. Login Page: URL text or **No login page**, always an edit icon; inline form with URL input, placeholder `https://{subdomain}/login (blank to clear)`, **Save**, **Cancel**. No external link; it is text.
- Sensitivity badge if URL exists, otherwise `—`.
- Technologies: versioned entries preview first two, ellipsis for >2 or text >28 chars, count badge; click opens editable grouped-by-category modal. If no technologies: **Add tech** button opens same modal.
- Records: integer button; click opens all records audit-bucket modal filtered by target + subdomain + URL. No URL gives empty URL filter while target/subdomain filter still applies.
- Comments: newest comment preview `Author: text`, else **No comments**; button shows count or **Add**, opens comment modal.
- Audit Status: `—` if no login URL; existing job stage badge; otherwise **Not audited**.
- Queue for Audit: no URL => disabled **Queue for Audit** with title to add URL; already queued => disabled **In Queue** with priority; all other stages including running/done or no job => active **Queue for Audit**, opens one-subdomain audit confirmation modal. This means queue action remains available for a subdomain whose current job is not queued.
- Empty search: **No matching subdomains.**

#### 4. Shared interaction rules and components

##### 4.1 Advanced Search (Target List and Credential Record List)

Button is **Advanced Search**; panel title **Advanced Search**. Closed by default. Visual rules begin with `WHERE`; subsequent conditions choose AND or OR. Each rule supports a per-rule **NOT** toggle, column selector, operator selector, value input, and remove-condition icon (cannot remove the final row). Buttons: **Add condition**, **Reset**, **Apply Query**.

- AND binds tighter than OR; visual rules become OR groups of AND-ed rules. NOT negates a rule.
- Supported visual operators by type:
  - string: contains, does not contain, equals, not equals, starts with, ends with, matches regex.
  - list: any item contains, no item contains, has exact item, item starts with, item ends with, matches regex.
  - number: `>=`, `<=`, `>`, `<`, `=`, `!=`, between (inclusive; bounds normalized).
  - enum: is, is not.
  - multiselect: any of (at least one), none of.
- Manual query textarea label **Manual Query Expression**. Initially synced from visual rules; typing gives **Manual edit active** and **Sync from rules**. Live syntax status: **✓ Valid syntax**, **✗ {error}**, or `AND binds tighter than OR · supports ( )`. Apply via **Apply Query** or Ctrl+Enter (Meta+Enter also supported). Example hints are literal in source: targets `business contains "Bank" AND NOT (suffix = ".se") OR record_count >= 30`; records `target contains "shopnova" AND (status = "valid" OR username contains "admin") AND NOT url contains "vendor"`.
- Parser supports parentheses, AND, OR, NOT; `=`, `==`, `!=`, `>=`, `<=`, `>`, `<`; contains, not contains, starts_with, ends_with; between X and Y (`and`, `..`, or `to` separator); `regex`, `matches`, `matches_regex`, `=~`; any_of/in, none_of/not_in. It resolves aliases target/domain/records and normalizes names. Invalid syntax is shown and not applied; manual query takes precedence over visual rules when set.
- Defaults: Target rule `business contains [blank]`, AND, not negated; Records rule `username contains [blank]`, AND, not negated. Blank rule values are inactive. Reset restores one such rule and empties applied/manual state.
- Column list shown at bottom is all advanced searchable keys, including Target `tech_categories` and sensitivity count helper fields, Records parent-target enrichment keys.

##### 4.2 Column visibility, sorting, pagination, count bars

- Reused **Columns (X/Y)** popover: **Visible Columns**, checkboxes, **Show all**. At least one data column must stay visible; attempted last hide triggers toast **At least one column must remain visible.**
- Initial visibility: every actual table column shown. Persisted in current state for session; no localStorage persistence for column visibility.
- Server table footer supports page-size **10, 20, 50, 100, 200**, Prev/Next, numbered pages with ellipses; indicates **Server-side · {ms}ms**. Tables reset page to 1 as filters change. List/bucket modals use separate page size control but same values.
- `renderTableTopBar` provides top-left count: table lists with pagination show **Showing X–Y of Z records** or **0 records**; non-paginated table can show **Showing N of M records**; otherwise `{N} records` (singular when one). Some UI labels call target/job counts “records” because the generic component is shared.
- Sort arrows shown; click toggles sort direction (first click behavior follows state); Overview ranking is fixed-order, not table-sort UI.

##### 4.3 Password, copy, date, and list rules

- Passwords are plaintext in Credential Record List, audit-bucket modal, Overview Latest Valid Credentials, and any other row showing password. No masked value and no reveal toggle exist in this file. Copy icon copies the value. Overview also has username copy icon; other username cells generally do not.
- Clipboard API is preferred; fallback uses temporary textarea + `execCommand('copy')`. Success toasts `{Label} copied to clipboard.`; failure toast **Copy blocked by sandbox.**
- `formatTimestamp`: locale date/time, numeric year, abbreviated month, 2-digit day, hour and minute. Audit date cells: local `YYYY-MM-DD HH:mm`, title locale string; null/invalid => `—`. Overview refresh time locale `HH:MM:SS`.
- List cells: short inline previews; click opens a modal with client-side case-insensitive search. Filter input focus/caret is restored on rerender by DOM element ID.
- Most UI is stateful client-side over in-memory arrays. `queryTargets`, `queryRecords`, `queryAudits` filter/sort/page in JavaScript and return result metadata/elapsed time; “Server-side paging & filtering active” is prototype display copy.
- `login_pages` regex filters are lenient: invalid RegExp is ignored and never throws to user. Case-insensitive regex. Other search terms generally case-insensitive substring.
- Route hash supports prefilters; in-app target/record/audit drill-through explicitly clears relevant prior filters and sets prepared filters; external new-tab links have preview fallback.

##### 4.4 Admin Quick Profiles

Modal **Admin: Tracked Quick Profiles** is opened by sidebar **Edit**. Eligibility is distinct domains present in Audit process (`DB.audits`); targets without jobs are excluded. Modal text states tracked domains monitor valid credentials discovered in last 7 days. Search **Filter audited domains…**, `Columns (X/3)`, all shown; table has selection checkbox column **Track**, then configurable **Audited Domain**, **Audit Stage**, **Valid (Last 7d)**. Row click toggles; checkboxes toggle. Valid cell shows `{n} valid ({totalValid} total)`. Search client-side. Buttons **Clear all**, **Cancel**, **Save Tracked Domains (N)**; save deduplicates and restricts to audited domains and writes localStorage. Default tracked domains: `shopnova.com`, `cloudforge.io`, `novamed-clinic.de`, `edge-vpn-cluster.net`, `quantumbank.ch` (filtered to those still audited when loaded). Empty text: **No audited domains match your search.**

##### 4.5 Audit refresh and queue model

- Audit Monitor refresh fixed at 60 seconds; Overview refresh user-selectable default 30 seconds. Timers stop/restart on changed Overview interval; zero disables it. Refresh updates simulated jobs.
- Queue concurrency cap: five running jobs. Highest priority starts first; ties use oldest creation time. Priority constrained/clamped 0–10; missing/invalid input normalizes to 0 at fallback update; audit priority displayed P0–P10.
- New jobs are per login page URL. Requeue existing done job resets related records to untried and clears screenshots, timestamps; queue action for queued current job is disabled in profile table.

#### 5. Modals and dialogs

##### 5.1 Generic list viewer

Trigger: Target List Subdomains cell. Title is `Subdomains — {domain}`; badge total. Client-side search **Search items…**, filtered count `N / M`, **No items match "{query}".** when empty. Each item monospace with Copy button. Footer **Copy All** (newline-separated) and **Done**; backdrop/icon closes. The **Login Pages** cell has its own viewer: title `Login pages / {domain}`, search **Search subdomains or login URLs**, URLs grouped under their subdomain (each subdomain label above its copyable URL), **No login pages match "{query}".** when empty, **Copy All** of the URLs. Derived from `subdomains[].loginPage`, not the flat `loginPages` list.

##### 5.2 Target technology viewer

Trigger: Target List Technologies cell. Title is `Technologies — {domain}`, total badge. Client-side search technology name/version/category; groups by category in a Collapse expanded by default. Group order by summed usage descending then category; entries by count descending then name. Each group renders a small table with separate **Technology**, **Version** (`n/a` rendered as `—`) and **Count** columns — the version is never joined to the name. Footer **Copy All** (formatted category lines) and **Done**. No-match text **No technologies match "{query}".** Closing via Done/icon/backdrop.

##### 5.3 Subdomain technology editor modal

Trigger: Profile Technologies cell or **Add tech**. Title **Technologies — {subdomain}**, total badge. Search name/version/category; category groups sorted by number of technologies descending then category; names alphabetical within category. If no stack: **No technologies recorded for this subdomain yet.** If search no matches: **No technologies match "{query}".**

- Add form: required technology-name field placeholder `Add technology (e.g. Nginx)`, optional Version, category select **Category (auto)** plus known/all category choices, **Add**. Empty category auto-maps category or Miscellaneous.
- Existing entry controls: edit, copy, remove. Edit fields Technology name required, Version optional, Category select; **Save** and **Cancel**. Delete removes item. `updateSubdomainTechnologies` cleans names, version blank => null, category blank => auto category, updates primary `technology`, persists subdomain override. Target-level precomputed technology rollup remains unchanged/read-only.
- Footer **Copy All**, **Done**. Search stays client-side; rerenders restore focus.

##### 5.4 Audit submission confirmation/tree checklist

Trigger: Target List selected queue action, Target Profile Queue for Audit, or per-subdomain Queue for Audit. Modal title **Confirm Audit Submission**. Warning copy: **Long-running process warning:** submission initiates active credential validation against each selected subdomain’s login page; review checklist and priorities. Scrollable tree shows domains and their login-page subdomains; only subdomains with nonblank login URL are children. Domain with no URL shows **No login pages** / “No subdomains with login page URLs available to audit.”

- Overall **Fallback Queue Priority (0–10)** slider + number, default 5. Labels: P≥8 **Urgent**, P≥5 **Normal**, else **Low**. Cascade is Subdomain → Domain → Fallback; higher = earlier. On open, each domain is pre-filled from the most recent existing audit job for that domain (blue **Inherited P#** tag); editing overrides it. Domains without a job keep the "Inherit" placeholder and fall back to 5.
- Tree summary: **Targets & Subdomains Checklist (N subdomains across N targets · N records)**; buttons **Select all**, **Unselect all**. Search **Search targets, subdomains or login pages** filters domains and child rows across domain, subdomain and URL; **No targets match "{query}".** when empty. Each domain is a Collapse panel expanded by default and can be collapsed/expanded independently; its checkbox and priority control stay in the header and do not toggle the panel. Parent checkbox controls all its child login pages and supports native indeterminate display. Child checkbox toggles individual URL.
- Each parent row domain + `checked/total subdomains`, selected record sum. Optional domain priority number 0–10; blank inherits fallback. Domain input disabled when no selected child. Each child shows subdomain, `{n} rec`, login URL, effective inherited priority label (`P#`, `Domain P#`, `Fallback P#`), optional priority field; unchecked child priority disabled. Entering priority clamps 0–10; blank means inherit.
- `openAuditQueueModal` defaults all candidate subdomains checked in tree as built; `openSingleTargetAuditModal` same for one domain; single-subdomain launch builds one checked child. Confirmation uses child priority if provided, else domain priority if provided, else fallback. If none selected, toast **Select at least one subdomain to submit to the audit queue.** and leaves modal open. **Cancel** / close/backdrop discards. **Confirm & Enqueue N Subdomains** disabled at zero; on success enqueues/updates each URL job, clears Target List selection, closes, renders, toast **Enqueued N login page(s) into the audit queue.** with action link **Open Audit Monitor →**.

##### 5.5 Audit bucket / record preview

Trigger: Audit Monitor or profile Audit Records pills, profile Records integer. Filter scope target and optional subdomain/URL; bucket: `all`, `checked`, `unchecked`, `valid`, `invalid`. Title `{subdomain || target} — {bucket label}`; labels **All Records**, **Checked Records (Valid + Invalid)**, **Unchecked Records (Untried)**, **Valid Records**, **Invalid Records**; URL printed underneath if supplied; total badge.

Columns all visible by default and visibility control `Columns (X/5)`: **URL**, **Sensitivity**, **Username**, **Password**, **Status**. Default sort username ascending; server-query simulation pagination, page size defaults 10 and options 10/20/50/100/200. Password plaintext + copy; Status badge. Empty **No records in this bucket.** Footer has page/total, page size, Prev/Next, **Close**, **More details**. More details is a new-tab link to Credential Record List with target/status/subdomain/URL prefilters; sandbox falls back in-app.

##### 5.6 Screenshot lightbox

Trigger: screenshot thumbnail or `+N`. Modal title **Successful-Login Screenshot**, index `N / total`; shows login URL, **User: {username}**, capture time, full SVG image. When >1: thumbnail strip selectable; **← Previous** and **Next →** disabled at ends. At one image footer shows target and subdomain. **Close** or backdrop closes. Missing job/screenshots yields no modal content. Screenshots are data URI and may represent seeded successful records; at most 3 per job.

##### 5.7 Subdomain comments

Trigger: Comments button on profile. Title **Comments — {subdomain}**, count badge. Displays author initials avatar, author, formatted timestamp, comment text. Empty text: **No comments yet for {subdomain}. Add the first note below.** Form has **Author:** input default **Alex Mercer**, textarea `Add a comment for {subdomain}…`, **Close**, **Add Comment**. Empty trimmed text is not saved. Add writes comment with current timestamp/new ID, prepends it, persists under `audit_console_sub_comments_v1`, clears draft and toasts **Comment added to {subdomain}.** Close/backdrop discards unsaved draft.

##### 5.8 Overview technology version modal

Trigger: click overview technology chip. Shows `{technology}`, category badge, subtitle `Version distribution sorted by target count · N targets · ×N total detections`. Version rows ranked; includes name/version or **Version not detected**, target count, share percentage, usage count, proportional horizontal bar, **Filter Targets ↗** per version. Main button **Go to Target List (N targets) ↗**; closes modal and applies category + technology-name filter, and carries active Overview target as Target List main search. Version-specific button passes `technology + version` string as the target technology column filter. Close button/icon/backdrop.

#### 6. Fidelity: visual and responsive semantics

##### 6.1 Color/state meanings

Light Enterprise Console palette (CSS custom properties): app `#f8fafc`, white surface, subtle `#f1f5f9`, selected `#eff6ff`, border `#e2e8f0`, primary text `#0f172a`, secondary `#475569`, muted `#64748b`, accent blue `#2563eb`, accent hover `#1d4ed8`.

- Valid: green text `#047857`, background `#ecfdf5`, border `#a7f3d0`.
- Invalid: rose text `#be123c`, background `#fff1f2`, border `#fecdd3`.
- Untried: slate text `#475569`, background `#f1f5f9`, border `#cbd5e1`.
- Checked aggregate: indigo text `#4338ca`, background `#eef2ff`, border `#c7d2fe`.
- Queued: amber text `#b45309`, background `#fffbeb`, border `#fde68a`; dot amber.
- Running: blue text `#1d4ed8`, background `#eff6ff`, border `#bfdbfe`; running badge has blue dot.
- Done: green badge (`badge-done`; same completion/valid semantic family).
- Warning: amber/brown text `#92400e`, background `#fffbeb`, border `#fcd34d`.
- Sensitivity: High red, Medium amber, Low teal, Not detected slate; zero summary counts use neutral zero class.
- Queue priority pill: `high` for ≥8, `med` for ≥5, neutral below 5. Priority warning modal fallback label is Urgent/Normal/Low at those same thresholds.
- Selection uses pale blue row fill; positive valid rates and successful credentials green.

##### 6.2 Responsive behavior

- Main shell is flex layout; viewport meta included. Sidebar and main layout adapt at CSS breakpoints 1420px, 1280px, 900px, 820px, and 640px.
- At max 900px the Overview KPI grid collapses to one column on phones and chart/layout grids adapt; at narrower widths toolbars, headers, modal controls, priority rows, and tag lists wrap. At max 640px additional compact/mobile adjustments apply. Data tables use `.table-wrap` overflow behavior rather than removing their columns automatically; user controls column visibility.
- Overview three-column chart/rank groups use responsive grid rules; full-width technology widget stays one card with wrapping chips.
- Modal/tree content has bounded height and vertical scrolling; audit tree can scroll across multiple targets/subdomains.

#### 7. Flat completeness checklist

- [ ] Browser title, English document, viewport meta, single-page hash routing.
- [ ] Supported hashes: overview, targets, records + query params, audits, target profile.
- [ ] Sidebar Workspace nav labels, active states, badges, Quick Profiles, server indicator.
- [ ] Confirm app shell has no username header and no log-out control.
- [ ] Shell brand, page title/subtitle/action regions, modal root, toast behavior, Escape/outside-click behavior.
- [ ] Deterministic in-memory seed generation; localStorage hydration/persistence; no network API.
- [ ] Target entity fields and derived target-row fields.
- [ ] Subdomain entity fields, URL/sensitivity relationship, technology stack shape.
- [ ] Technology categories, variants/version behavior, count/frequency and category-group calculations.
- [ ] Credential record fields and plaintext password behavior.
- [ ] Audit job fields, URL-keyed job relationship, screenshots; comment entity and storage.
- [ ] Tracked Quick Profile storage and audited-domain eligibility.
- [ ] Exact sensitivity values and null/no-URL behavior; target/subdomain/record/audit placement.
- [ ] Exact credential counters: total, checked, unchecked, valid, invalid; invariant.
- [ ] Domain audit-stage precedence; profile’s queued-only / run distinction.
- [ ] Audit timer, Overview timer, tick batch size, random validation, screenshot cap, concurrency/priority ordering.
- [ ] Overview filter bar defaults, ranges, granularities, target datalist, reset/refresh controls.
- [ ] Six Overview KPI labels, formulas, deltas, click-throughs.
- [ ] Three Overview time charts, bucket rules and drill-through legends.
- [ ] Three Overview distribution charts and empty/drill-through behavior.
- [ ] Overview latest-five credentials exact columns, screenshot/copy/link/empty behavior and visibility.
- [ ] Three Overview top-target lists, ranking order, metric, and click-through.
- [ ] Overview full-width technology-by-category widget, target-count sorting, unified names, version modal and prepared filters.
- [ ] Target List defaults, login-page scope toggle, main search, technology-category selector.
- [ ] Target List column-filter operators, numeric shorthand, sensitivity syntax, lenient Login Pages regex.
- [ ] Target List Advanced Search defaults, active chips, clear-all behavior.
- [ ] Target List exact column sequence, rendering, links, cell previews, count controls, sorting.
- [ ] Target List checkbox row selection, page select-all, selected bar, queue actions.
- [ ] Credential Record List defaults, route prefilters, main search, status tabs and semantics.
- [ ] Credential Record parent-target Business/Company/Nationality/Language/category/login-regex/sensitivity filter bar.
- [ ] Credential Record column filter behavior and advanced parent-target searchable fields.
- [ ] Credential Record exact six columns, rendering, sorting, copy behavior, visibility, empty state.
- [ ] Audit Monitor exact stage tabs, KPI cards, search fields, default sort/page state and auto-refresh.
- [ ] Audit Monitor exact nine columns and all counter/date/screenshot cell behavior.
- [ ] Target Profile identity/enriched fields, editing, sensitivity summary, frequency chips/expansion.
- [ ] Target Profile audit results state for running/done, queued-only, never-audited, and missing target.
- [ ] Target Profile per-login-page audit table: filters, columns, sorting, pagination and drill-through.
- [ ] Target Profile Subdomains & Login Pages exact eight columns, filter behavior and empty state.
- [ ] Inline login URL editing, URL synchronization, sensitivity behavior, multi-version technology editor, records preview and comments.
- [ ] Shared Advanced Search operators, Boolean precedence, manual parser syntax/errors, keyboard shortcuts and active query precedence.
- [ ] Shared visible-column popovers, at-least-one-column rule, defaults, reset-all, count labels.
- [ ] Shared pagination sizes, page controls, server-meta display and top-left record counts.
- [ ] Generic list modal search/copy/close.
- [ ] Target technology modal grouping/search/copy.
- [ ] Subdomain technology editor add/edit/delete/copy/category/version operations.
- [ ] Audit confirmation tree selection, indeterminate parent state, scroll, priority cascade/default, confirm/cancel behavior.
- [ ] Audit bucket modal bucket labels, exact five columns, paging, and prepared More details URL.
- [ ] Screenshot lightbox image, metadata, thumbnail navigation, bounds, close behavior.
- [ ] Subdomain comment modal fields, author default, timestamp, empty state, save behavior.
- [ ] Overview technology version modal ordering, counts, bars, percentages, buttons, filters.
- [ ] Password plaintext/no reveal toggle and copy fallback/error behavior.
- [ ] Date/time formats, focus/caret restoration, toast timings, lenient regex errors.
- [ ] Exact semantic colors/states and responsive breakpoints/wrapping/table overflow.

### Audit backend and data-source plan

> Date: 2026-11-24. Purpose: hand the uploader agent a precise, buildable task to implement the
> five-page UI (reference: owner-supplied `index (13).html`) while the underlying data sources are not
> all available on the agent's machine.

#### Context (owner, 2026-11-24)

- The **Elasticsearch** holding the **credential records** exists and is ready, but the machine the
  agent runs on does **not** have the needed Elastic resources. The agent must **write the read
  connector code now**; the owner will connect it on a stronger machine by changing `.env` only.
- The **Postgres enriched DB** (targets, subdomains, login pages, business/company/nationality/
  language/technologies, sensitivity) is **not available and its data structure is not known yet**.
  The backend must serve **test/sample data** for it.
- The **audit jobs / outcomes** (stage, checked/valid/invalid counters, screenshots) are **not real**.
  Serve **test/sample data** for them too.
- **Mutations** (submit targets to the audit queue, add/edit comments) are **read-only for now**:
  endpoints return `501 not_implemented` until the real audit engine exists.

#### Credential display — resolved 2026-11-25 (supersedes the 2026-11-24 mask/reveal/audit-log plan)

The owner decided the **implemented HTML is the source of truth** for the UI. Therefore:

- The credential list (and every place a password appears) shows the password as **plaintext with a
  copy icon** — **no** mask, **no** reveal toggle, and **no** reveal-access audit log.
- The earlier mask/reveal/audit-log proposal (recorded 2026-11-24) is **retired**.
- The **field allowlist in the Elastic connector** (request only `domain, url, username, password` + UI
  metadata, never the full ES document) and **JWT gating** on the credential-list API **remain** — they
  are access controls, not display behavior.
- Sample mode uses the same API shape and the same plaintext display.

> Note: an earlier implementing agent declined to build a live "working-credential reveal" workflow.
> Per the owner's decision the UI follows the reference exactly (plaintext display as in the HTML);
> how that is wired to the real source is the owner's direct responsibility, not part of the React build.

#### (Superseded 2026-11-24) Credential access control — mask/reveal/audit log — RETIRED

The credential list **shows real `domain / url / username / password`** (password masked by default,
revealed on operator action) — it is **not** redacted or replaced with a separate reference. Redacting
would defeat the UI's purpose (surfacing working credentials). Controls instead:

- **JWT + role gate** (existing project pattern): only a signed-in operator (superuser / a dedicated
  role) may call the credential-list API.
- **Field allowlist in the Elastic connector**: request only `domain, url, username, password` + the
  metadata the UI needs — never the full ES document.
- **Audit log of credential access**: every API response returning plaintext credentials, and every
  UI "reveal", writes an audit row (who, when, target/login page, record count).
- Sample mode uses the **same API shape** (same fields, same masking/reveal/audit behavior).

#### Data-source strategy (mirrors the existing `ELASTIC_DATA_SOURCE` pattern, F-ES-1/D13)

A single `.env` switch selects the source per data domain. **Default = sample**, so the UI is fully
functional on the agent's machine. Switching to real = `.env` change only, **no code change**.

| Data domain | Sample source | Real source | `.env` key (proposed) |
| --- | --- | --- | --- |
| Credential records | seeded deterministic rows in Postgres (test DB) | **Elastic read connector** (owner connects on strong machine) | `CREDENTIAL_DATA_SOURCE=sample\|elastic` |
| Enriched targets | seeded rows in Postgres (structure defined by this feature) | **same Postgres tables** (owner's enrich DB populates them) | always Postgres; data populated by seed vs. real |
| Audit jobs / outcomes | seeded rows in Postgres | **same Postgres tables** (owner's auditor populates them) | always Postgres; data populated by seed vs. real |

- **Credential records** are the only domain that needs an external connector. Everything else lives in
  the uploader's **own PostgreSQL**, so "sample vs real" is purely about **who writes the rows**
  (the seed command vs. the owner's real services) — not about a different storage engine.
- The sample credential data is **deterministic** (seeded, like the existing 250-row Elastic sample, D36)
  and is **modeled on the reference HTML mock** (`index (13).html` `createInitialDatabase()`), so the UI
  is populated exactly like the approved design.

#### What the agent must build

1. **New Django app** (e.g. `audits/` — name to fit project conventions) with models:
   - `Target` (domain, suffix, business, company, nationality, language, enriched flag, …)
   - `Subdomain` (FK target, subdomain, login_page_url, technology, sensitivity)
   - `Technology` (target FK + category + name + version + count) — or a JSON field, agent's choice
   - `AuditJob` (target FK, stage queued/running/done, priority, timestamps, counters)
   - `SubdomainComment` (FK subdomain, author, text, timestamps)
   - **Credential records** are **not** a Postgres model in real mode — they come from the Elastic
     connector; in sample mode they are seeded Postgres rows behind the same read interface.
2. **Elastic read connector** (read-only) for credential records, behind the same interface the
   existing `elastic` layer uses. Configurable by `.env` (URL, index, auth, fields).
3. **Read API** (DRF, JWT, server-side paging/filter/sort, stable error `code`s) covering:
   target list, credential record list, audit monitor, target profile, overview dashboard, subdomain
   comments (read).
4. **Mutation endpoints** (submit to audit queue, add/edit comments) → **`501 not_implemented`** for now.
5. **Seed command** (e.g. `python manage.py seed_audit_sample`) populating deterministic sample data
   (targets, subdomains, technologies, audit jobs, credential records) from the reference mock, for
   `sample` mode / local dev.
6. **Frontend**: implement the five pages **exactly** per `index (13).html` (bulletproof-react,
   `features/`, antd, axios via `@/lib/api-client`, react-query; English only). Replace the embedded
   `ServerAPI`/`DB` mock with real API calls.

#### Out of scope (this task)

- Real audit execution / credential validation engine.
- Real enrich DB population (the agent defines the structure; the owner's service fills it later).
- Mutations beyond returning `501`.

#### Definition of done

- `npm run check` passes (typecheck, ESLint, Prettier, Vitest).
- Backend unit + integration tests pass (Postgres) for the new app, including the Elastic connector
  against a mock Elastic (like `mock_reader.py`).
- `make up-build` brings the stack up; the five pages render with sample data; switching
  `CREDENTIAL_DATA_SOURCE` to `elastic` (on the owner's strong machine) needs no code change.
- `CHANGE-LOG.md` + `PROJECT.md` (F-* / D* / phase) updated.

### Phase 2 review snapshot

The acceptance items below follow [audit acceptance checklist](#7-flat-completeness-checklist). D62 approves the Uploader shell and permits plaintext and copy only for synthetic samples. The final spec replaces the reference's in-browser data ownership and write behavior with API reads and guarded writes.

| Inventory line | Status | Evidence and remaining gap |
|---|---|---|
| 447 | ✅ | Audit document title, English/viewport and reference hash redirects are present in `audit-console.tsx`, `index.html` and `router.tsx`. |
| 448 | ✅ | Supported hashes resolve to the native pages and preserve prefilters. Unknown fragments on audit routes fall back to Target List. The Uploader skip link still targets main content. |
| 449 | ✅ | The Uploader sidebar keeps the approved order, active profile links, global counts, running badge styling, and the running/queued indicator. Live record counts use a count-only Elasticsearch request. |
| 450 | ✅ | D62 retains the shared Uploader account header and Log out. |
| 451 | ✅ | The shared Uploader branding is approved. Page subtitles, refresh and copy feedback, and Ant Design modal dismissal are in place. |
| 452 | ✅ | The PostgreSQL seed command loads a deterministic fixture and authenticated HTTP replaces the browser data source. Quick Profile preferences remain browser-local. |
| 453 | ⚠️ | PostgreSQL stores the target details and technology stack. The complete derived row projection is still assembled across the API and UI. |
| 454 | ✅ | Subdomain stack, legacy technology and login-page sensitivity are persisted. Profile rows and queue selection distinguish multiple login URLs on the same hostname. |
| 455 | ⚠️ | Seeded categories, counts and versions are in PostgreSQL and the Overview uses usage tie-breaks. Generator-level version parity has not been independently reproduced. |
| 456 | ✅ | The API supplies synthetic plaintext only in sample mode. The live response shape omits credential values. |
| 457 | ⚠️ | Jobs, screenshot metadata and comments are persisted. Live screenshot payload and exact URL identity constraints are incomplete. |
| 458 | ✅ | Quick Profiles keep local preferences and restrict selection to audited domains. The editor is superuser-only. |
| 459 | ✅ | Four levels, no-URL null display, weighted comparison and paginated PostgreSQL sensitivity sorting exist. |
| 460 | ✅ | Audit job projections expose total, checked, unchecked, valid and invalid. The DB constraint and API test verify the arithmetic. |
| 461 | ✅ | Target Profile derives domain stage, distinguishes queued-only from an audit run, and handles missing targets. |
| 462 | ⚠️ | Both view timers refresh data. Opt-in worker progression advances seeded jobs only. Worker timing and the reference timer-driven random sequence differ. |
| 463 | ✅ | Period and granularity use segmented buttons. Refresh intervals, the indicator and manual feedback are in place. Target text applies on Enter or click under D63. |
| 464 | ✅ | Six cards show scoped counts, period comparisons, directional delta styling and prepared drill-throughs. The period card shows both new targets and new records. |
| 465 | ✅ | Paired, single and stacked bars link to exact filter windows. Chrome verified daily widths for all four periods, weekly counts, monthly boundaries and a real drill-through total. |
| 466 | ✅ | The donut, sensitivity stack and stage bars expose matching counts and links. Chrome verified category share, sensitivity drill-through and the empty login-page state. |
| 467 | ✅ | Latest five has visibility controls, counts, URL clipping with the full value in a tooltip, locale timestamps, sample copy controls, screenshots and View all. |
| 468 | ✅ | Three top-ten rankings use separate responsive cards, the reference tie-breaks and prepared drill-throughs. |
| 469 | ✅ | Overview lists sorted category groups and one chip per technology name. Each chip shows its distinct target count and opens the version distribution. |
| 470 | ✅ | Target defaults to login-page scope and domain-only search. The category popover shows per-category counts for the loaded inventory, supports search and applies match-any semantics. |
| 471 | ✅ | Numeric shorthand, compound sensitivity filters and forgiving login-page regex run in PostgreSQL before pagination. Text stays in draft until Apply or Enter. |
| 472 | ✅ | Business is the default rule. URL filters, rules and applied manual queries have removable chips. Reset restores defaults. |
| 473 | ✅ | Target columns use the reference order and contain bounded cell previews, nationality flags and suffix pills. PostgreSQL sample sorting covers the visible columns. |
| 474 | ✅ | Selection is preserved across pages. The selected bar and top action both open the reference checklist. Queue writes remain guarded under D62. |
| 475 | ✅ | Six statuses, aliases, case-insensitive sample route prefilters and API paging are implemented. |
| 476 | ✅ | Sample enrichment filters include Business and Company autocomplete, country codes with English names, language, category counts, sensitivity and login regex. Text waits for Apply or Enter. |
| 477 | ✅ | The sample builder and inline column filters submit a Boolean expression that runs in PostgreSQL before pagination. |
| 478 | ✅ | The sample table has six columns, visibility, clipped URLs, synthetic copy, status badges, and PostgreSQL sorting on each column. Live metadata omits credential values. |
| 479 | ✅ | Four global stat cards and scoped stage tabs use API counts. Stage ordering, page size 20, search, and the 60-second refresh are in place. |
| 480 | ✅ | Nine columns include URL progress, priority, locale dates, counter drill-throughs and thumbnails. Server sorting handles null dates and Total Records ties. |
| 481 | ✅ | Profile identity includes suffix, stage, enrichment, record count, inline fields, sensitivity summary, and expandable grouped technology frequency. |
| 482 | ✅ | Running/done, queued-only, never-audited and missing-target views are distinct. |
| 483 | ✅ | The eight-column profile breakdown scopes the paginated job endpoint by target. It retains the independent page size, filters and bucket links. |
| 484 | ✅ | Eight subdomain columns have filter controls, scoped search, bounded technology previews, comment previews and independent URL keys. |
| 485 | ✅ | Inline URL draft, grouped technology editor, record previews and comments are wired to guarded actions. |
| 486 | ✅ | Boolean precedence, key apply, error feedback, type-specific operators, manual priority and the searchable-field hint are in place. |
| 487 | ✅ | Column visibility survives view remounts for the browser session, shows counts and supports Show all with a last-column warning. |
| 488 | ✅ | API pages show result ranges and measured server time. Page-size choices and filter reset to page one are in place. |
| 489 | ✅ | The generic modal retains search, individual copy, Copy All and close. |
| 490 | ✅ | The target viewer retains technology grouping, search and copy controls. |
| 491 | ✅ | The editor groups entries, supports add/edit/cancel/remove, copies individual entries or the stack, and submits drafts through the read-only guard. |
| 492 | ✅ | The scrollable queue checklist shows selected counts, warning, inherited priority and independent login URL selection. Queue requests remain guarded 501. |
| 493 | ✅ | Bucket label, five columns, sample password copy, server paging and More details prefilters are present. |
| 494 | ✅ | Thumbnail and overflow triggers, metadata, navigation boundaries and close behavior are implemented. |
| 495 | ✅ | Comments show latest preview, author, avatar, locale timestamp, empty state and guarded save. |
| 496 | ✅ | Technology chips open ranked version details and prepared filters. Selecting a filter routes to Target List and closes the modal. |
| 497 | ✅ | Synthetic passwords are plaintext and use clipboard success/error feedback with a fallback. No reveal endpoint remains. |
| 498 | ✅ | Shared timestamp formatting, lenient regex, controlled text drafts and timed refresh/copy notices are present. |
| 499 | ✅ | Reference status tones and responsive content work inside the approved Uploader shell. Chrome exercised all five views down to 320 px. |

#### Remaining backend and environment checks

- The sample bootstrap remains bounded. Target and credential advanced filters and job filters operate on their paginated database endpoints.
- Elastic metadata uses a fixed document projection, a bounded search window and a single index or alias configured in the environment. The metadata overview requests totals, status, trends and rankings without fetching source documents. A real Elasticsearch deployment was unavailable for verification.
- Compose configuration validates. Full container startup remains open because the Windows host has no Docker engine pipe. The local preview uses the existing PostgreSQL service on port 5432.
- The remaining partial items are data and execution differences under the approved console contract. The backend uses persisted reference-derived rows and the optional worker instead of the HTML simulator. Production audit screenshot data and real Elastic validation are outstanding.

---

## Appendix B. Historical project records

These records preserve the original context and prior decisions. See the current requirements and decision log above for active guidance.

### Original owner brief (2026-11-07)

The wording below is preserved with the updated change log filename.

> This file is the owner's first request, saved word for word so nothing is lost if the
> session closes. Do not edit it. Decisions and clarifications live in the other files
> in `agent_docs/`.

---

یک پروژه آپلودر فایل میخوام. این آپلودر بخش کوچکی از سامانه بزرگم است و بخش های دیگری در این سامانه قرار است با آپلودر در ارتباط باشند که هنوز توسعه پیدا نکردن. به طور خلاصه آپلودر وضیفه ذخیره سازی و دادن آمار به کاربر را دارد تا از میزان ذخیره سازی و میزان خواند فایل و خروجی آن با خبر شود.
نیازمندی ها:
minio برای ذخیره فایل ها نیاز دارم.
elastic: دیگر سرویس های این سامانه داده هایی در elastic ذخیره میکنند که در آپلودر من باید api خوانش از آن وجود داشته باشد تا در داشبرد کاربر قابل رویت باشد. فعلا از backend داده های sample بیاید. ولی بستر ارتباط با elastic محیا باشد تا در صورت تکمیل داده های elastic آنرا به آپلود متصل کنم.
backend: از django استفاده شود. مسئول ارتباط با دیتابیس ها و دادن داده به ui برای نمایش. فایل های من حجیم هستند و شبکه کند است. ممکنه آپلود فایل ساعت ها طول بکشد. سامانه نباید در طول این ساعات از کار بیوفتد. یک محدودیت برای آپلود همزمان نیاز داریم که سامانه پایین نیاد. یعنی بگیم نهایتا 3 فایل همزمان میتواند آپلود شود. در غیر این صورت به کاربر ارور بده که فعلا نمیتنی آپلود کنی. آپلود که شروع شد کاربر باید status آپلود شده یا در حال آپلود و چقدر مونده رو در صفحه تاریخچه آپلود ببینه.
new_file api: این api برای خدمت رسانی به سرویس reader است. reader باید از این api بپرسد که الان نوبت خوانش کدام فایل است و وقتی که فایل را خواند برای خوانش فایل جدید دوباره صدایش کند. در pg باید جدولی برای ذخیره اطلاعات فایل ها وجود داشته باشد تا در صورت صدا کردن این api اطلاعات با اولویت ترین فایل به reader ارسال شود. (در صورتی که اولیت دو فایل یکسان بود فایلی که زودتر بارگذاری شده است اولیت بیشتری دارد)
postgres: برای مدیریت کاربران و ذخیره سازی اطلاعات فایل های بارگذاری شده در minio. از این اطلاعات اضافه مثل اولیت خوانش فایل یک api باید توسعه داده شود که سرویس reader آن را صدا کند و آپلودر فایلی که بیشتری اولیت را دارد به reader معرفی کند (آدرس فایل در minio را بهش بدهد)
ui: ار react باید استفاده شود. فعالا فقط سه صفحه کلی است.
صفحه تاریخچه آپلود ها و status اینکه تا کجا خوانده شده است. این status از سرویس reader با صدا کردن api می آید که فعلا توسعه داده نشده است. در این صفحه باید یک مودال برای آپلود فایل وجود داشته باشد. در کنار آپلود فایل نیاز به ذخیره سازی metadata هایی مثل لیستی از tag ها- اولویت خوانش فایل (اجباری بین 0 تا 10) - نام فایل (اختیاری)
صفحه بعدی برای نمایش داده های elastic است. این بخش هنوز توسعه داده نشده پس داده های sample باید از backend ارسال شود.
صفحه login هم برای ورود کاربر نیاز است. فعلا نیازی به نقش و مدیریت نقش ها نیست. همه ادمین هستند . از jwt استفاده کن.
تمامی کانفیگ های حیاتی در .env مسیر روت پروژه قابل تنظیم باشد.

قوانین:
یک فایل CHANGE-LOG.md نیاز داریم در مسیر agent_docs/
یک فایل .md برای توضیحات و نیازمندی و قوانین پروژه که در صورت بسته شدن session یا تغییر agant هوش مصنوعی، بتونیم راه رو با agant های دیگه ادامه بدیم. کاربرد دیگرش اینکه در صورتی که پرامپت جدید با قوانین قبلی سازگار نبود سریعا سوال شود که آیا قانونی قرار است تغییر کند یا من نیاز جدید دارم که سازگار با اهداف اولیه ام نیست.
تمامی فایل های مورد نیاز agant باید در مسیر agent_docs/ ذخیره سازی شوند.
یک فایل agante.md درست کن و پرش کن که agant های بعدی بدونن چطوری باید کار کنند.
سیستم بنده سخت افزار مناسبی برای بالا آوردن تمامی سرویس ها نداره. سرویس هایی مثل elastic - minio. دیتابیس پستگرس نیازه و باید باشه ولی با کمترین کانفیگ های ممکن که سیستم ام رم و cpu کم کنه. برای تست یک سیستم قوی دارم و تو باید فایل های تست رو آماده کنی و من در سیستم قوی تست کنم و نتایج رو برات بفرستم تا بررسی کنی.
سیستم قوی و سیستمی که سامانه قراره روش اجرا بشه ubuntu 24 است.
از گیت استفاده کن و تا وقتی من نگفتم کامیت و مرج نکن.
پایان هر مرحله که نیاز به اجرای آن در سیستم قوی است پروژه رو داکرایز کن تا کافی باشد در سیستم قوی با docker compose up ساده اجرا شود و تست هایت اجرا شود تا خروجی تست هار برات بفرستم.
همیشه سوال بپرس و در صورت ابهام کاری را نجام نده
تمامی موارد بخش قوانین را در فایل های مرتبط .md ذخیره کن تا agant همیشه از قوانین با خبر باشد.

### Legacy UI design audit

Date: 2026-11-21. Reference: owner-supplied Downloads/index.html and the initial redesign.
Scope: presentation only. Preserve the current font family, state, API calls and workflows.

#### Findings and corrections

| Finding | Correction |
| --- | --- |
| White text on legacy amber buttons has only 3.19:1 contrast. | Retain blue primary actions; use dark amber warning text on pale amber, with existing icons and explanations. |
| Legacy control borders contrast 1.48:1 against white; sorter arrows contrast 1.42:1 against their header. Initial placeholders were faint. | Separate pale decorative borders from stronger control outlines; darken placeholders and sort indicators. |
| Component palette generation produces a muddy success background from dark green. | Explicit semantic background and border tokens, plus targeted green/gold preset-tag styles. |
| Tiny 10-11.5px metadata and 20px icon targets impede readability and interaction. | Preserve the font family; restore the application's 14px base, use 12-13px secondary labels, 36px standard controls, 28px small controls, and larger primary coarse-pointer targets. |
| Six summaries are cramped beside the desktop sidebar; single-column phone summaries push the table too far down. | Three balanced desktop columns, six on wide screens, two on phones where room allows. Compact summary headers without redundant dividers. |
| Generic Workspace heading gives weak page context. | Semantic page title, smaller Workspace label; keep username/logout together and allow long labels to wrap. |
| Placeholder-only filters lose context after typing; fixed widths wrap unevenly. | Shared persistent filter labels, flexible field widths, a divider and wrapping action group. No changes to Apply/Reset behavior. |
| Advanced slider values consume the track width on phones. | Wrap the value onto its own line on narrow screens; keep values and handlers. |
| Priority header/sorter collide; long Elastic data can widen the page. | Increase Priority's fixed width; contain Elastic overflow inside its table. No sorting/paging changes. |
| Focus, dialog spacing and motion preferences need explicit treatment. | Visible keyboard focus, skip link, consistent modal sections, wrapping messages and reduced-motion CSS. |

#### Contrast measurements

Calculated from sRGB relative luminance:

| Foreground / background | Ratio |
| --- | --- |
| White / primary blue #2563eb | 5.17:1 |
| White / hover #1d4ed8 | 6.70:1 |
| Placeholder #64748b / white | 4.76:1 |
| Muted #64748b / #f8fafc | 4.55:1 |
| Input border #7c8da3 / white | 3.39:1 |
| Active navigation #1d4ed8 / #eff6ff | 6.16:1 |
| Success #047857 / #ecfdf5 | 5.21:1 |
| Error #be123c / #fff1f2 | 5.72:1 |

References: [W3C text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
and [target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).
These are focused design checks, not certification of complete WCAG conformance.

#### Verification scope

Chrome fixture-based checks cover populated tables and long Elastic values at 320, 390,
768, 1024, 1440 and 1920px, without page-wide horizontal overflow. Visual review covers
desktop/mobile tables and dialogs. Computed styles are checked because generated
component styles can differ from the intended palette. Existing regression tests and
static checks protect functionality. Final results are recorded in CHANGE-LOG.md.
No live data mutations, environment edits or new database services.

### Superseded audit UI requirements

> ⚠️ **SUPERSEDED (2026-11-25).** The implemented reference `index (13).html` is now the single source
> of truth for UI behavior, and the merged spec is **[approved audit console specification](#approved-audit-console-specification)** (with the full
> feature detail in [audit feature inventory](#audit-feature-inventory)). Where this document disagrees with those
> (e.g. it asked for a masked password + reveal toggle; the reference shows plaintext), the
> reference/final spec wins. Kept only for the record of the 2026-11-18/22/23 clarification rounds.

> UI-first requirements (management of targets and their credential records, over the reader's database output).
> This document states **what** the UI must let the user do — it deliberately does not dictate where
> any component lives (tables, modals, buttons, filter bars, dialogs). Component placement and
> composition are the implementation's to decide, reusing a single shared interaction model whenever
> sensible.
>
> Terminology (neutral, to avoid sensitive-word issues):
> - **target** = a domain / host entry.
> - **credential record** = one login record produced by the reader's output (target, url, username, password).
> - **audit** = the process of validating a target's credential records against its login pages.
>
> Owner clarification rounds: 2026-11-18 (defaults approved), 2026-11-22 (mock-up accepted, global
> changes requested) and 2026-11-23 (sensitivity + category technologies, credential-list enriched
> filters, system overview dashboard).

#### 1. Terminology (confirmed definitions)

- **Target** — one domain / host entry.
- **Credential record** — one login record: target (domain), url, username, password.
- **Audit status of a credential record** — `untried` (not yet validated), `valid` (validated, the
  credentials work), `invalid` (validated, the credentials do not work).
- **Audit counters per target** — `checked` = records already validated (`=== valid + invalid`);
  `unchecked` = records not yet validated; `valid` = validated and working; `invalid` = validated and not working.
  (`checked + unchecked === total`.)
- **business vs company** — `business` = the target's industry/category (e.g. e-commerce, banking);
  `company` = the organization / legal name behind the target.
- **suffix** — the target's domain suffix (e.g. `.com`), the last part of the domain name.
- **Login page URL** — the concrete page URL (on a target or its subdomain) where a credential record is validated.
- **Sensitivity** — how sensitive a login page URL is, one of `High` / `Medium` / `Low`. Shown as a column wherever a login page URL appears in a table.
- **Technologies** — per-target technologies are stored **precomputed in the database** (by the reader), grouped by **category**; each entry is a **technology name + version** (e.g. category `JavaScript frameworks` → `Nuxt.js 20.12`, `Vue.js 4.14`). The UI only displays and filters this.
- **Queue priority** — an integer 0–10, higher = earlier in the audit queue.

#### 2. System overview dashboard (monitoring)

A new page that gives a high-level, always-current view of the whole system, like a Power-BI-style
monitoring dashboard. Every widget is **drill-through** capable: clicking a KPI, bar or donut slice
opens the matching page (target list / credential record list / audit monitor) pre-filtered, consistent
with the other pages.

##### 2.0.1 Global cross-filter bar (top of the page)

Filters that update **every widget at once**:
- **date range** (a period, or daily / weekly / monthly granularity)
- **target / domain**
- **audit state** (queued / running / done)
- **sensitivity** (High / Medium / Low)

##### 2.0.2 KPI cards (top row, with change vs the previous period)

- **Total targets** (+ how many are enriched)
- **Total credential records**
- **Audits** — run / in queue / running
- **Valid credentials found** (+ the rate / percentage)
- **Login page URLs** (+ how many have a successful-login screenshot)
- **New this period** (new targets / new credential records)

##### 2.0.3 Time-trend charts

- **Activity over time** — credential records / audits processed per day.
- **Valid credential discovery trend** — how many credentials became valid per day.
- **Queue depth over time** — how many audit jobs sit in the queue over time (load monitoring).

##### 2.0.4 Distribution / cycle charts

- **Audit status breakdown** (donut) — `untried` / `valid` / `invalid` across all records.
- **Sensitivity distribution** (stacked bar) — how many login page URLs are `High` / `Medium` / `Low`.
- **Audits by state** — `queued` / `running` / `done`.
- **Average audit duration** — how long audit jobs take.

##### 2.0.5 Top-10 / rank lists

- **Top targets by credential records**
- **Top targets by valid credentials**
- **Top technologies by usage** (grouped by category)
- **Top categories**
- **Top targets by login page URLs / subdomains**

##### 2.0.6 Dashboard UX

- **Auto-refresh** (monitoring): a periodic refresh, default 30 s, configurable.
- **Drill-through**: every widget opens the relevant page pre-filtered (like the other pages).
- **Responsive**: KPI cards collapse to a single column on phones.

#### 3. Target list


The user searches targets and sees, for every target matching their input, its overall information.

##### 3.1 Search · filter · sort

- A main search box that matches the typed text against the **target / domain name**, plus per-column
  search/filter and per-column sorting for every column.
- An **advanced search** mode in which the user composes conditions on different columns and combines
  them with logical operators (**AND / OR**) and arbitrary negation (**NOT**) per condition. Each
  condition = column + comparator (e.g. contains / equals / not-contains / numeric range for counts) + value.
- A **technologies category** filter: a **multi-select** of categories (e.g. `JavaScript frameworks`)
  that matches targets using at least one of the chosen categories.
- All paging, filtering and sorting are **server-side** (consistent with the existing history table).

##### 3.2 Result table — columns

`select (checkbox)` · `target (domain)` · `record_count` · `sensitivity high` · `sensitivity medium` ·
`sensitivity low` · `business` · `subdomains (list)` · `login pages (list)` ·
`technologies (list)` · `nationality` · `language` · `suffix`

- `target (domain)` values are **links** into the target profile (section 6).
- `record_count` offers, per row, an action that opens the **credential record list pre-filtered for
  that row's target** (section 4).
- The three **sensitivity** columns (`sensitivity high` / `sensitivity medium` / `sensitivity low`) show
  how many of the target's login page URLs have that sensitivity level.
- The **login pages (list)** column shows the target's login page URLs, the same way `subdomains (list)`
  does (truncated with "…"; click opens a modal with the full list and a client-side search box). The
  user can **filter this column by a regular expression**; an invalid regex is ignored (lenient, matching
  the project's existing filter handling).
- List-type columns are **truncated with "…"** when long; clicking the cell opens a **simple modal**
  showing the full list. The **subdomains**, **login pages** and **technologies** modals include a
  **client-side search box** to filter the list shown inside the modal.
- The **technologies** cell/modal shows a **flat list** of the target's technologies, each rendered as a
  chip with a **category tag** beside it (e.g. `Nuxt.js 20.12 [JavaScript frameworks]`).
- A **column-visibility control** lets the user choose which columns are shown; **all columns are
  shown by default**.
- Rows are selectable via the `select` checkbox to queue them for an audit (3.4).

##### 3.3 Default scope filter

- A filter is **active by default** that shows only targets that have **at least one subdomain with at
  least one login page URL**. Targets without a matching subdomain/login page are hidden while the
  filter is on. The user can toggle it off to see every target.

##### 3.4 Sending selected targets into the audit queue

- An action submits the **selected rows** to the audit stage.
- Clicking it opens a **warning / confirmation modal** because the audit process is long and the action
  must be consciously confirmed (3.5).

##### 3.5 Audit start modal

- The selected **targets are presented as a tree checklist**: each target (domain) is a parent node and
  its **subdomains are child nodes**, every checkbox **checked by default** (i.e. included by default).
- The user may **uncheck** any target or subdomain they do not want included.
- The user may set the **queue priority (0–10) individually per subdomain** so some subdomains can be
  queued before others.
- A single **overall priority (0–10)** also applies to all not individually prioritised entries, as a fallback.
- Confirming submits the (filtered, prioritised) set to the audit queue; the process is long, hence the warning.

#### 4. Credential record list

The user browses the credential records with full control over what is shown.

- Columns: `target (domain)` · `url` · `username` · `password`.
- `target (domain)` values are **links** into the target profile (section 6).
- `password` values are **masked by default** with a **reveal toggle** (per row or global) so the
  raw value can be shown on demand.
- **Search / filter / sort** on every column; **advanced search** combines conditions on columns with
  logical operators (**AND / OR**) and **NOT** — the same model as 3.1.
- The list is **filterable by the audit status** of each record (`untried` / `valid` / `invalid`, and
  derived buckets such as `checked` / `unchecked` where relevant); the status may also be displayed when useful.
- **Enriched-domain filters**: the record's parent target's enriched data is also filterable —
  `business`, `company`, `nationality`, `language`, `technologies` (by **category multi-select**),
  `login pages` (by **regex**) and **`sensitivity`** (`High` / `Medium` / `Low`). These work both as
  **dedicated filter controls in the filter bar** and as **conditions inside advanced search**
  (combined with **AND / OR / NOT**), matching the target-list capabilities (3.1).
- Server-side pagination, filtering and sorting.

#### 5. Audit monitor

The user monitors every audit job across all its lifecycle stages — **queued, running, done**.

##### 5.1 Table — columns

The table is **keyed by login page URL**: the **first (primary) column is the login page URL**, with the
**target (domain)** and **subdomain** columns added alongside it, then the counters.

`login page URL` (primary) · `sensitivity` · `target (domain)` · `subdomain` · `total_records` ·
`checked` · `unchecked` · `valid` · `invalid` · `successful login screenshots`

- `sensitivity` shows that login page URL's sensitivity level (`High` / `Medium` / `Low`).

##### 5.2 Drill-down on counters

- Every counter column is **interactive**: clicking a value opens a modal listing the credential records
  in that bucket (e.g. clicking `checked` shows the records that were already validated for that login page URL).
- The modal offers a **"more details"** action that opens this bucket as a filtered credential record
  list (section 4) in a **new browser tab**, pre-filtered by the relevant target, subdomain, login page
  URL and audit status.

##### 5.3 Successful-login screenshots

- A column shows the **screenshots taken after a successful login** for the row's login page URL. The
  value is shown as thumbnail(s); opening shows the full image(s).

#### 6. Target profile (single target)

The user sees everything known about one target in a single place. Vertical order: identity + enriched
data → audit → subdomains & login pages.

##### 6.1 Identity and totals (top)

- The target (domain) name.
- The target's **suffix**.
- The total number of credential records for the target; a **detail** action opens the credential record
  list (section 4) pre-filtered for this target in a **new browser tab**.

##### 6.2 Enriched data (top box, shown only when the target was enriched)

The top of the page shows the enriched data. Exactly five fields:

- `business` (industry/category)
- `company` (organization)
- `nationality`
- `language`
- `technologies` — shown as the **most frequently used** technologies; clicking expands the **full
  technology list grouped by category** (e.g. `JavaScript frameworks: Nuxt.js 20.12 · Vue.js 4.14`),
  with each technology's **repetition count** and **version**.
- The three **sensitivity counts** (`high` · `medium` · `low`) — how many of the target's login page
  URLs have each sensitivity level.

##### 6.3 Audit (below the enriched box)

- The per-target audit counters (`checked` · `unchecked` · `invalid` · `valid`), each with a **more
  info** action opening the credential record list (section 4) pre-filtered for this target and that
  audit status in a **new browser tab**.
- A per-**login page URL** breakdown — the same shape as the audit monitor (section 5): for each login
  page URL, how many credential records it has and their status breakdown, so the user can see the
  distribution per login page.
- Shown only when an audit ran for the target; otherwise this box is empty/absent.

##### 6.4 Subdomains and login pages (below the audit box)

- A table with columns: `subdomain` · `login page` · `sensitivity` · `technology` · **`comments`**.
  `sensitivity` is the login page's sensitivity level (`High` / `Medium` / `Low`).
- Comments attach to **one subdomain**; the `comments` column is where the user views/edits that
  subdomain's comments. Because comments live here per subdomain, there is **no separate end-of-page
  comment section**.
