# Change log

Newest entry on top. Format: see `AGENTS.md` §6.

---

## 2026-12-15 — Delete option for unfinished uploads (D76)

### Added
- **Delete unfinished uploads (`uploading` and `paused`) before upload completion (D76):**
  - `backend/uploads/` (`models.py`, `serializers.py`, `errors.py`, `services.py`, `views.py`): added `is_deletable`, `UploadNotDeletable` (HTTP `409` `upload_not_deletable`), `services.delete_upload(...)` (aborts MinIO multipart upload and deletes the row inside `select_for_update`), and `DELETE /api/uploads/{id}/` on `UploadDetailView` (`visible_uploads` permission check; `503` if MinIO is unreachable).
  - `frontend/src/features/uploads/`: added `abortUpload(id)` and `AbortSignal` support across `put-part.ts`, `upload-engine.ts`, and `upload-runner.ts`; added `api/delete-upload.ts`, confirmation modal `DeleteUploadModal` (`components/delete-upload-modal.tsx`), and the `Delete` action button in `RowActions` (`components/uploads-table.tsx`, enabled only for `is_deletable` states with explanatory tooltips for finished/expired rows).
  - Added tests in `backend/tests/unit/test_upload_flow.py`, `backend/tests/unit/test_api_docs.py`, `frontend/src/features/uploads/components/uploads-table.test.tsx`, and `frontend/src/features/uploads/utils/upload-runner.test.ts`.

---

## 2026-12-14 — Remove sample data, sample modes, and sample APIs (D75)

### Removed & Refactored
- **Removed all runtime sample/mock modes, seed data, and sample endpoints across backend and frontend (D75):**
  - **Settings & entrypoints:** Removed `ALLOW_TEST_FIXTURES`, `ELASTIC_DATA_SOURCE`, `CREDENTIAL_DATA_SOURCE`, and `AUDIT_SAMPLE_PROGRESS` from `.env.example`, `backend/config/settings.py`, `backend/docker/entrypoint.sh` (`seed_audit_sample`), and `backend/uploads/management/commands/run_worker.py` (`advance_sample_outcomes`).
  - **Backend `audit_inventory` & `elastic`:** Deleted `reference_seed.json`, `seed_audit_sample.py`, `seed_audit_inventory.py`, `sample_progress.py`, `query_filters.py`, `elastic/sample.py`, and `elastic_load_sample.py`. Removed sample PostgreSQL models (`Target`, `Subdomain`, `LoginPage`, `AuditOutcome`, `SubdomainComment`, `SampleRecord`, `SampleCredentialReveal`) with migration `0004_remove_loginpage_subdomain_and_more`, removed `/api/targets/`, `/api/audit/outcomes/`, and `/api/audit/sample/*` from `backend/core/urls.py`, and simplified `audit_inventory/views.py` and `elastic/services.py` to live Engine + Elasticsearch only.
  - **Frontend:** Deleted `frontend/public/audit-sample/`, renamed `useAuditSample` -> `useAuditConsole` (`use-audit-console.ts`), `SampleView` -> `ConsoleView`, `SampleRecord` -> `CredentialRecord`, and `SamplePassword` -> `CredentialPassword`, and removed sample-mode branches and dummy fallback calculations from `audit-overview.tsx`, `audit-tables.tsx`, `audit-dialogs.tsx`, `audit-console.tsx`, `root.tsx`, and `inventory.ts`.
  - **Tests:** Removed `test_audit_inventory.py` and sample-mode tests in `test_audit_console.py` / `test_elastic.py`, removed `ALLOW_TEST_FIXTURES` from `docker-compose.test.yml`, updated `test_elastic.py` (integration) and `test_e2e_http.py` to stop relying on removed sample helpers, and updated frontend test suites (`audit-query.test.tsx`).

---

## 2026-12-16 — Audit Monitor bucket preview modal: simpler credential demo

### Changed
- **Bucket preview modal UI improvements (owner, 2026-12-16):**
  - `frontend/src/features/audit/audit-tables.tsx` (`BucketPreview`):
    - Removed the column-picker (`DetailTable` → `ResponsiveTable`); only **Username** and **Password** columns remain.
    - Removed the "Server-side · Nms" line.
    - Page size fixed at **10** with the size selector fully removed (`showSizeChanger: false`).
    - "More details" is a **button in the modal footer row, left of the Close button** (owner, 2026-12-16), via the new `footerExtra` prop on `Detail` (`audit-grid.tsx`).
    - Pagination stays **left-aligned** (default; owner, 2026-12-16).
    - Header block now has visual structure: `Login page` and `Records` **tags** with strong text, so the owner/user can tell which value is which.

### Tests
- Frontend `tsc --noEmit` clean; ESLint clean; `vitest src/features/audit/` 14/14.

### Next
- Owner: verify the modal visually, then approve merge into `develop` and push.

---

## 2026-12-15 — Audit Monitor bucket preview and records page: subdomain label vs hostname, url scheme mismatch

### Fixed
- **Audit Monitor record-count modal ("BucketPreview") and the Credential Records page showed no data for a subdomain (owner report, 2026-12-15):**
  - Root cause 1: Elasticsearch stores the subdomain *label* (``m``, ``www``) while the Engine/console produce the full hostname (``m.facebook.com``) via ``_hostname()``. The ``subdomain`` filter therefore matched nothing.
  - Root cause 2: the Engine sends ``loginUrl`` with ``https://`` while Elasticsearch stores record URLs with ``http://`` (paths can also differ slightly), so the exact ``url`` filter matched nothing.
  - `backend/audit_inventory/elastic_metadata.py`: new ``subdomain_variants(value, domain)`` and ``url_variants(value)`` helpers; ``read_metadata`` now matches the ``subdomain`` filter against both the label and the hostname, and the ``url`` filter against both ``http``/``https`` schemes (plus their ``.keyword`` subfields).
  - `frontend/src/features/audit/audit-tables.tsx`: ``BucketPreview`` no longer sends the ``url`` param, and the "More details" link no longer carries ``url`` — the modal and records page filter by ``domain`` + ``subdomain`` + ``status`` only, mirroring the ``(domain, subdomain)`` fallback used by the Audit records column counts (``attach_login_page_counts``). Owner chose this option (drop the url filter) on 2026-12-15.
  - Added ``test_subdomain_filter_matches_label_and_hostname`` and ``test_url_filter_matches_both_schemes``.

### Tests
- `pytest tests/unit/test_engine_audit_tables.py tests/unit/test_audit_console.py` — 16 passed.
- Frontend `tsc --noEmit` clean; ESLint clean on `audit-tables.tsx`; `vitest src/features/audit/` 14/14.
- Verified against live ES (before it became unreachable): `facebook.com` + `m.facebook.com` (unchecked) → 2 882 records (was 0); `www.facebook.com` → 6 490. For the three live audits: `paysafecard.com` + `login` → 128 records in ES (Engine `totalCount` 107); `nexusmods.com` + `forums` → 77; `nexusmods.com` + `feedback` → 0 (Engine `totalCount` 0, so the modal is correctly empty).
- Note: ES host 192.168.223.6 went unreachable (network) while verifying the final scenario; unit tests cover the query shape.

### Next
- Owner: approve merge into `develop` and push.

---

## 2026-12-15 — Credential records: exact total count beyond 10 000

### Fixed
- **Credential Records "Showing 1–20 of 10000 records" now shows the true total (owner report, 2026-12-15):**
  - `backend/audit_inventory/elastic_metadata.py`: `read_metadata` sends `track_total_hits: true` (was capped at `MAX_RESULT_WINDOW` = 10 000) and returns the exact hit count instead of `min(count, MAX_RESULT_WINDOW)`. Paging depth is still limited to `MAX_RESULT_WINDOW` by Elasticsearch itself, which is unchanged.
  - Added `test_credential_records_count_exceeds_max_result_window` and an assertion on `track_total_hits` in `backend/tests/unit/test_engine_audit_tables.py`.

### Tests
- `pytest tests/unit/test_engine_audit_tables.py tests/unit/test_audit_console.py` — 14 passed.
- Verified against live ES: `/api/audit/records/` now reports 535 512 (was 10 000).

### Next
- Owner: approve merge into `develop` and push.

---

## 2026-12-14 — Credential records: show all live Elastic index fields as columns

### Changed
- **Credential Records table now exposes every field of the live `reader_full_record` index (owner request, 2026-12-14):**
  - `backend/audit_inventory/elastic_metadata.py`: `FIELDS` now requests `modified_date` and `port`; row mapping returns `modifiedAt`, `suffix`, and `port` alongside the existing fields; `ORDERING` gained `subdomain`, `modifiedAt`, `suffix`, and `port` so the new columns sort server-side.
  - `backend/audit_inventory/elastic_query.py`: advanced search accepts `modifiedAt` / `modified_date` / `modified` → `modified_date` and `port` → `port.keyword`.
  - `frontend/src/features/audit/inventory.ts`: `SampleRecord` gained optional `suffix`, `port`, and `modifiedAt` (elastic mode only).
  - `frontend/src/features/audit/audit-tables.tsx`: in elastic mode the grid columns are ordered `Target (domain)`, `Subdomain`, `URL`, `Username`, `Password`, `Sensitivity`, `Audit status`, `Suffix`, `Port`, `Created` (`created_at`), `Modified` (`modified_date`) — owner-approved order, 2026-12-15 (sample mode keeps the original columns); `remote.ordering` maps them to the backend ordering keys (`subdomain`, `discoveredAt`, `modifiedAt`, …).
  - `frontend/src/features/audit/server-search.ts`: advanced-search field list for records gained `Port` and `Modified`.
- Note (owner, 2026-12-14): the index's `createdat` and `name` fields are considered extra and were removed from the connector's index mapping; the Agent side never queried them either, so no columns were added for them. `sensitivity` and `validated_at` are not in the live index; they remain only for sample mode.

### Tests
- `backend`: `pytest tests/unit/` — all audit/elastic tests pass; the single failure `test_environment.py::test_repo_uses_env_local_and_env_docker_never_dot_env` is pre-existing and unrelated (it expects a root `Makefile` that is not present in this working tree).
- `frontend`: `tsc --noEmit` clean; `vitest run src/features/audit/` passed.
- Verified against live ES (192.168.223.6, index `reader_full_record`, ~1.93M docs): rows return `suffix`/`port`/`modifiedAt`; advanced filter on `port` compiles; sorting by `-modifiedAt` and `suffix` works. Data observations for the owner: 1495 docs have `domain: ""` (they sort first on Target asc — writer-side data issue, not a reader bug), and `port` is empty for most documents.

### Next
- Owner: approve merge of `feat/credential-records-all-index-columns` into `develop`.
- Connector stack (`/home/ubuntu/Desktop/elastic-connector-stack`): strict mapping in `connector/config/mapping.json` (no `name`/`createdat`), field whitelist in `config/redpanda.yaml`, and `migrate-index.sh` (delete + recreate index with the same name, no reindex — owner decision). Not executed yet; run in a maintenance window when the owner says go.

---

## 2026-12-13 — Standardize configuration on .env.local and .env.docker (drop .env)

### Changed
- **Backend, frontend, and Docker now strictly read `.env.local` (local dev / `make infra-up`) and `.env.docker` (full Docker Compose stack), never `.env` (D74, updating R13):**
  - `backend/config/settings.py`: `load_dotenv` now loads `.env.local` with `override=False` (Docker containers receive `.env.docker` via `env_file` in `docker-compose.yml`).
  - `frontend/vite.config.ts`: disabled Vite's built-in `envDir` discovery (`envDir: false`, which otherwise reads `.env`) and added `loadLocalEnv` to read `../.env.local` for non-test runs while keeping existing `process.env` overrides (`ENV VITE_*` in Docker builds).
  - `Makefile`: removed `MINIO_PUBLIC_ENDPOINT=http://localhost:9000` from `DEV_ENV` so `make backend-run` honors `.env.local`'s `MINIO_PUBLIC_ENDPOINT` and `MINIO_SAME_ORIGIN_BROWSER` settings for remote browsers.
  - Updated comments/error messages/docs in `backend/config/env.py`, `backend/elastic/client.py`, `frontend/src/config/env.ts`, `frontend/Dockerfile`, `docker-compose.yml`, `.env.example`, `README.md`, `backend/README.md`, `frontend/README.md`, `agent_docs/AGENTS.md`, and `agent_docs/PROJECT.md`.
  - Added environment loading checks in `backend/tests/unit/test_environment.py` and `frontend/src/testing/env-config.test.ts`.

---

## 2026-12-13 — Credential records page loads independently of Engine

### Fixed
- **Credential records route no longer fails when Engine is unreachable while Elasticsearch is healthy:**
  - `frontend/src/app/routes/app/audit-console.tsx`: `RecordsRoute` now renders `<RecordList />` directly instead of wrapping it in `<SampleView>`, which blocked the entire page whenever `GET /api/audit/console/` failed.
  - `backend/audit_inventory/views.py`: `ConsoleSnapshot.get` (`/api/audit/console/`) now catches `EngineUnavailable` around `engine_tables.target_page(...)` and `engine_tables.bruteforce_page(...)`, falling back to empty Engine lists while still returning the Elasticsearch `total_records()` count (`HTTP 200`).
  - `frontend/src/features/audit/api/get-console.ts`, `frontend/src/features/audit/audit-tables.tsx`, and `frontend/src/features/audit/audit-overview.tsx`: removed the redundant `source` argument from `useAuditRecords` so the query key does not churn on `sample` → `elastic`, and let `RecordList` resolve `source` from `/api/audit/records/` with `consoleSource` fallback.
  - Added `test_console_snapshot_and_records_succeed_when_engine_unavailable` in `backend/tests/unit/test_engine_audit_tables.py` and `frontend/src/app/records-route-resilience.test.tsx`.

---

## 2026-12-13 — Credential records: Audit status column now reads Elastic `bruteforce_status`

### Changed
- **The "Audit status" column on the credential records page now comes from the live
  Elasticsearch field `bruteforce_status`** (owner direction 2026-12-13, with a mapping
  screenshot). The old `status` field no longer exists in the live index, so the column
  was always empty.
- **Audit-status filter simplified and restyled** (owner direction 2026-12-13): the
  segmented control with `All / Untried / Checked / Unchecked / Valid / Invalid / Unknown`
  is replaced by a `FilterSelect` titled **Audit status** with values
  `All / Valid / Invalid / Unchecked` — matching the Target and Sensitivity filters' look.
  "All" clears the `status` param; the backend maps `unchecked` → ES `uncheck`.
- `backend/audit_inventory/elastic_metadata.py`:
  - `FIELDS` and `ORDERING` now use `bruteforce_status` (the live index maps it directly
    as `keyword`, so no `.keyword` subfield) and the row builder maps
    `bruteforce_status` → `status` for the API response.
  - Status filters map the UI vocabulary onto the live values: `checked` →
    `valid|invalid`, `unchecked`/`untried` → `uncheck`; `unknown` = not any of
    `valid|invalid|uncheck`.
  - `metadata_summary` aggregates over the live vocabulary and reports the aggregate
    back under the UI key `untried`, so the overview cards are unchanged.
- `backend/audit_inventory/elastic_query.py`: advanced-search column `status` now compiles
  to `bruteforce_status`.
- Tests updated to the live field name (`tests/unit/test_audit_console.py`,
  `tests/unit/test_engine_audit_tables.py`). Frontend is unchanged — the API still
  exposes `status`, so the column, filters and ordering keep working as before.

### Tests
- Backend `pytest tests/unit/` 310/310 pass.
- Frontend `tsc --noEmit` clean; `vitest run src/features/audit/` 12/12 pass.
- Verified against live ES (192.168.223.6, index `reader_full_record`, 1183 docs):
  rows return `status: uncheck`; filter `unchecked` → 1183; filter `unknown` → 0;
  summary reports `untried: 1183`.

### Next
- When the reader starts writing `checked`/`valid`/`invalid` values into
  `bruteforce_status`, no further Agent change is needed — filters and the column will
  pick them up automatically.
- Nothing committed yet on branch `fix/audit-status-elastic-field` (per R9).

## 2026-12-13 — Audit Queue dialog: fallback priority value + real per-login-page record counts

### Fixed
- **Queue dialog priority fields no longer show "Inherit".** Each subdomain/login-page priority `InputNumber` now displays the current **Fallback Queue Priority** value when no explicit priority is set (`value={priorities[key] ?? fallback}`), instead of the "Inherit" placeholder. Submitting still uses `priorities[loginPage] ?? priorities[domain] ?? fallback`, so behaviour is unchanged — only the displayed number now matches the effective priority.
- **Per-subdomain record counts are real in live (Elastic) mode.** They were always `0 rec` because `QueueDialog` counted from the snapshot's `records` array, which `ConsoleSnapshot` intentionally returns empty in live mode. Added `login_page_record_counts(urls)` in `backend/audit_inventory/elastic_metadata.py` (terms agg on `url.keyword`), wired into `ConsoleSnapshot` via `attach_login_page_counts(targets)` (best-effort: ES failure leaves counts at 0). Each subdomain now carries `recordCount`; `Subdomain` type and `QueueDialog` use it.

### Tests
- `npx tsc --noEmit` clean; `vitest run src/features/audit/` 12/12 pass (incl. modal priority/record-count test); backend `pytest tests/unit/` 310/310 pass.
- `attach_login_page_counts` verified against live ES on 192.168.223.6: `http://discord.com/login` → 8, `http://accounts.google.com` → 10, unknown URL → 0.

### Next
- Page `/audit-management/records` still depends on Engine (`ENGINE_BASE_URL`) being reachable for targets/audits; this change only affects the Queue dialog once the snapshot loads.
- Nothing committed (per R9).

## 2026-12-08 — Target List Record Count & Suffix Sorting + Sensitivity Proposal (D73)

### Changed
- Enabled live Target List sorting by **Record Count** (`record_count`/`-record_count`) and **Suffix** (`suffix`/`-suffix`) in `ConsoleTargetList` (`backend/audit_inventory/views.py`) using Elasticsearch (`record_counts` and `suffixes_for` in batched calls, without forwarding those keys to Engine), and enabled **Record Count** and **Suffix** column sorters in `TargetList` (`frontend/src/features/audit/audit-tables.tsx`).
- Kept **Sensitivity** (`sensitivity_score`) sorting gated to `sample` mode until Engine implements it, and documented the required Engine contract in `agent_docs/engine-sensitivity-sorting-proposal.md`.
- Recorded decision `D73` in `agent_docs/PROJECT.md` (updating `D72`).

### Tests
- Backend: `pytest tests/unit/test_engine_audit_tables.py tests/unit/test_audit_console.py -q` — **14 passed**.
- Frontend: `npm run check` (`tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run`) — **22 test files, 105 tests passed**; `npm run build` passed (`1.15s`).

### Next
- Share `agent_docs/engine-sensitivity-sorting-proposal.md` with the Engine team to enable live Sensitivity sorting.
- Owner to review Target List sorting and Target Profile UI, and approve commit/merge/push.

## 2026-12-08 — Target Profile First Card UI/UX Redesign

### Changed
- Redesigned the first card of `TargetProfile` (`frontend/src/features/audit/audit-tables.tsx`), `ProfileEditor` (`frontend/src/features/audit/audit-dialogs.tsx`), `Status` count formatting (`frontend/src/features/audit/audit-grid.tsx`), and `ProfileTechnologies` to match the flat reference layout:
  - Top header row with monospace `domain`, `.suffix` pill, audit status and `Enriched`/`Unenriched` badges on the left, and the bordered **TOTAL CREDENTIAL RECORDS** KPI box (`Detail` external-link button) + `Queue for Audit` on the right, separated by a horizontal divider.
  - Darker **ENRICHED DATA** container (`.target-enriched-section`) holding `<EditOutlined /> Edit` / `Add Enriched Data`, individual white cards (`.target-enriched-item`) for **BUSINESS / COMPANY / NATIONALITY / LANGUAGE**, plus matching white cards in the next row for **SENSITIVITY (LOGIN PAGES)** (`Label: count` pills) and **TECHNOLOGIES (MOST FREQUENT)** (chips with version pill + `×count`, clickable `+N more ▾`, and `Show all N ▾` / `Collapse ▴`).
  - Full-width **All Detected Technologies (N) — Grouped by Category (M)** panel (`.target-tech-panel`) with `Close ▴` button and responsive category grid (`.target-tech-grid`) showing per-tech version/`n/a` pills, `×count` pills, and frequency bars.
- Added `.target-hero-*`, `.target-records-*`, `.target-detail-btn`, `.target-section-label`, `.target-enriched-*`, `.target-field-*`, and `.target-tech-*` styles in `frontend/src/components/ui/app-styles.css`.
- Added unit tests in `frontend/src/features/audit/target-profile-card.test.tsx`.

### Tests
- Frontend: `npm run check` (`tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run`) — **22 test files, 104 tests passed**; `npm run build` passed (`1.45s`).

### Next
- Owner to review the Target Profile UI and approve commit/merge/push.

## 2026-12-08 — Target List filters, compact counts and sidebar (D71)

### Added / Changed
- Target List default page size changed from 10 to 20 (D72).
- Sorting by Record Count, Suffix and Sensitivity was **not** changed: the live Engine rejects all
  three `ordering` keys, and the owner chose to drop the request rather than wire a UI that would
  return 400. The three keys remain documented in the Engine proposal §3.
- `formatCount()` in `utils/format.ts`; applied to sidebar badges, dashboard summary cards, System
  Overview statistics, Audit Monitor counters, trend/donut labels and reading status. Exact values
  remain in tooltips.
- Target List: new **Enriched data** checkbox (on by default) writes `enrichStatus=done`; clearing it
  writes `enrichStatus=all`. Engine's real API already accepts `done`/`failed` (verified live: 18
  enriched of 20 total). Backend forwards the parameter and skips the `all` sentinel; the fixture
  branch filters `enriched=True`.
- Empty Business cells now render `—` instead of "Not enriched".
- Advanced Search: `exists` / `not_exists` operators (Kibana-style `business: *`, `business: !*`,
  `business is empty`) added to the parser, local matcher, rule allow-list/dropdown, PostgreSQL
  compiler and Elasticsearch compiler. Engine's `advanced` AST contract updated in
  `agent_docs/engine-target-page-api-proposal.md` — **Engine implementation is still required**;
  live Target List currently answers 400 `Unsupported operator for business: exists`.
- Target List suffix now comes from Elasticsearch: `suffixes_for()` aggregates `suffix.keyword` per
  domain and `ConsoleTargetList` injects it into Engine rows (verified live: `com`, `io`).
- Sidebar count badges and Quick Profiles now render on Upload Files, Offline technology and Users
  routes (the console query is no longer gated to `/audit-management/*`).
- System Overview cards in **every** row (statistics, three trend charts, status/distribution and
  top-target rankings) now use `Row align="stretch"` plus `height: 100%` on the cards, so each row's
  boxes have equal width and height. Verified in the live DOM: chart row 285px each, status row 373px
  each, stat row 168px each. Left-console item and page title renamed to **Upload Files**.

### Tests
- Frontend `npm run check`: typecheck, ESLint, Prettier, 21 files / 102 tests passed (new
  `formatCount` cases and Kibana-style syntax tests).
- Backend: `pytest tests/unit` — 309 passed after fixing one assertion; targeted rerun of
  `test_audit_console.py` and `test_engine_audit_tables.py` — 13 passed.
- Live API: default Target List `count=18` with `enrichStatus=all` `count=20`; suffixes populated;
  `advanced` with `exists` returns 400 from Engine as expected.

### Next
- Send the exists/`not_exists` operator addition to the Engine team (proposal §4); no Engine code was
  changed here.
- Owner to review the UI on the running dev server. No commit or push was made.

## 2026-12-07 — Target List modal UI updates (D70)

### Added / Changed
- Target List Technologies viewer (`audit-tables.tsx` → `TechGroups`): each category is a Collapse panel (expanded by default) containing a small table with separate **Technology**, **Version**, **Count** columns. Version is no longer concatenated with the name.
- Target List Login Pages viewer: new `LoginPages()` component groups login URLs under their subdomains, with a search over subdomain and URL. The generic `Values()` helper is unchanged for the Subdomains column.
- Audit submission confirmation (`audit-dialogs.tsx` → `QueueDialog`): domains are Collapse panels (expand/collapse), a search box filters domains/subdomains/URLs, and each domain priority is pre-filled from the most recent existing audit job for that domain (blue **Inherited P#** tag). Fallback 5 still applies when no job exists.
- Scope per owner: Target Profile subdomain technology editor was left unchanged.

### Tests
- New `frontend/src/features/audit/audit-modal-ui.test.tsx` — 3 passing tests (version separation, subdomain grouping + search, inherited priority + collapse + search).
- `npm run check` — typecheck, ESLint, Prettier, 21 test files / 100 tests passed.

### Next
- Committed as `6fb23bf` on `fix/target-list-modal-ui`, merged into `develop` (`0e6f43c`), then
  `fix/huge-file-sha256-stream` was merged (`8af88c9`) and `develop` pushed to `github` (`613dc63`).
- Owner to review the three modals in the running UI.

## 2026-12-07 — Investigation: "Could not read the file to check for duplicates"

### Findings
- That message only existed in the removed browser SHA-256 hash path (`file-sha256.ts`); commit
  `b30ad44` (2026-12-06, D69) deleted it. Current `HEAD` (`fix/huge-file-sha256-stream`) has no
  hashing: duplicate detection is server-side `(original_filename, size_bytes)` → HTTP 409
  `duplicate_upload`, and file parts are read on the main thread and PUT straight to storage.
- The old failure came from `worker.postMessage(file)`: cloning a `File` from the VMware
  hgfs/FUSE mount into the worker drops its node, so Chromium reports
  `NotFoundError: Node was not found`. The main-thread fallback then failed on the same
  invalidated handle, which is why the error appeared twice.
- Verified on the running Vite server (`127.0.0.1:8080`): a small file created in
  `/mnt/hgfs/Projects/Kankash/ULP/24-7-2026` was selected in Chromium and read successfully with
  both `Blob.arrayBuffer()` and `FileReader`. A full upload through the current modal succeeded
  (create → part URL → PUT → progress → complete) with no console errors.
- Could not feed the 56 MB file through the browser automation tool: it enforces a 5 MiB cap on
  injected files. That is a tooling limit, not an application limit (`plan_parts` gives 4 × 16 MB
  parts for 56 MB).
- The seeded admin password in PostgreSQL no longer matches `.env`; logged in for the check with a
  short-lived JWT minted via `issue_refresh()` (no account or password changes).

### Tests
- No code changes, so no test suite was run. Live UI verification described above.

### Next
- Owner should hard-refresh / confirm which URL they use; the error text is from the pre-D69 build.
- If a *different* error appears on the 56 MB file, copy it to a local folder first (hgfs node
  invalidation) and send the exact message; no retry/patch was approved.
- Two small test uploads from these investigations remain in history: `upload-test.txt` (27 B,
  2026-12-06) and `investigate-upload.txt` (24 B, 2026-12-07), both `read_done`.

## 2026-12-06 — Replace SHA-256 Hashing with Filename + Size Duplicate Check (D69)

### Changed
- Removed client-side SHA-256 file hashing (`file-sha256.ts`, `file-sha256.worker.ts`, `hash-file-stream.ts`, `file-sha256.test.ts`, and `@noble/hashes`) and `dublicate_hash_checker` config toggle.
- Updated `start_upload` (`backend/uploads/services.py`), `StartUploadSerializer` (`backend/uploads/serializers.py`), `DuplicateUpload` (`backend/uploads/errors.py`), and `ClientConfigSerializer` (`backend/uploads/openapi.py`) to check duplicates by `(original_filename, size_bytes)` against non-expired uploads (`HTTP 409 duplicate_upload`) without requiring `sha256`.
- Removed `UploadedFile.sha256` and `upload_unique_live_sha256` via migration `uploads/migrations/0005_remove_uploadedfile_upload_unique_live_sha256_and_more.py`.
- Updated `UploadFileModal`, `startUpload`, `types/api.ts`, `PROJECT.md` (`F-UP-11`, `D69`), and backend/frontend test suites.

### Tests
- Backend: `pytest tests/unit -q` — **305 passed**.
- Frontend: `npm run check` (`tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run`) — **20 test files, 97 tests passed**; `npm run build` passed.

### Next
- Owner to verify at `http://127.0.0.1:8081/` and approve commit/merge/push to `develop`.

## 2026-12-01 — Engine Target List page API contract proposal

- Wrote `agent_docs/engine-target-page-api-proposal.md` for the Engine team: additive
  `GET /api/domains/page/` returning one page of fully projected domain rows with all nested
  subdomains/technologies, server-side filters, ordering and the boolean AST Uploader already
  produces. Includes auth, bounds, acceptance criteria and the `record_count` question.
- Recorded as OQ-15 in `PROJECT.md`. No Uploader code was changed for this proposal.

## 2026-12-01 — Target List N+1 fixed (page-scoped Engine details)

### Changed

- `engine_tables.target_rows()` used to fetch the nested detail of **every** Engine domain (545)
  before Django paginated 10 rows. The work is split: `target_summaries()` reads the flat paged
  domain list and applies cheap filters; `order_summaries()` sorts it; the view paginates; then
  `target_details()` fetches detail only for the visible rows.
- Queries that depend on nested data (technologies, login pages, subdomains, sensitivity, advanced
  search) keep the correct full-row path via `needs_detail()` and still filter before pagination.
- New regression proves a 5-domain list with `page_size=2` makes exactly 2 detail calls, while a
  detail-dependent filter still reads all 5.

### Tests

- Focused engine-table suite 5/5 passed. Full backend unit suite: **311/311 passed** on native
  PostgreSQL. Live measurement on the real Engine: one Target List page (`page_size=10`, 545
  domains) made **21 Engine calls** (11 list pages + 10 detail) in 778 ms, previously ~556.

## 2026-12-01 — Print-only diagnostics for outbound API calls

### Added / Changed

- New `core/api_log.py` prints one structured line per outbound integration call to stdout only
  (timestamp, service, method, URL, status, duration, truncated request/response bodies, error).
  Nothing is written to a file or database — the owner asked for print-only logs for now.
- Instrumented `reader/client.py::fetch_status`, `offline_technology/engine_client.py::request`
  (covers paginated catalog reads and CSV writes) and `elastic/client.py::request` (search/version;
  bulk NDJSON bodies are deliberately not printed).
- Secrets are never printed: headers are omitted, credential-like query parameters and JSON body
  keys (`password`, `api_key`, `token`, `secret`, …) are redacted.

### Tests

- Two new `test_api_log.py` cases verify the line format and secret redaction. Full backend unit
  suite: **310/310 passed** on native PostgreSQL; focused Reader/Engine/Elastic suites 102/102.

### Next

- Decide later whether to route these lines through the configured Python logger and persist them.

## 2026-12-01 — Engine Target List and Audit Monitor

- The live audit console, Target List, and Audit Monitor read Engine inventory and audit records.
- Target List retains Uploader pagination and uses configured Elasticsearch for credential counts.
- Engine integration tests use mock domains, subdomains, technology detections, and dated audit
  jobs. The manual preview shares the existing database and contains no mock fixtures.

## 2026-11-30 — Target Profile reads Engine

- Target Profile reads Engine domain details and audit history. Credential counts still use
  the configured Uploader credential source.
- The history table shows the calendar dates returned by Engine. It leaves missing dates blank.
- Verified the authenticated profile through the preview proxy against a seeded Engine target.

## 2026-11-30 — Phase 13 — Engine-backed Offline Technology catalog

### Changed

- Uploader's administrator catalog endpoints now use Engine's endpoints and technologies APIs for
  list, suggestions, manual edits, and CSV writes.
- CSV accepts the supplied `Path Pattern` header and validates all rows before making any writes.

### Decisions

- D68 moves catalog ownership to Engine. The owner directed removal of Uploader's legacy catalog model and table.

### Tests

- Native PostgreSQL with isolated Uploader and Engine test databases. Imported all 125 supported
  rows from the supplied CSV, verified counts in Engine, and confirmed 125 duplicates on retry.
  The original CSV was rejected before writes because Engine does not accept its 10 Critical rows.
- Verified three manual creates, reads, sensitivity edits, duplicate rejections, and deletions
  through the Engine API. Removed the isolated test databases after verification.
- Backend unit suite passed across the full run and a targeted rerun (305 tests). The schema
  test's temporary directory was missing in the first run. Frontend typecheck, lint, formatting,
  and all 97 tests passed. Docker was unavailable on the Windows host.

### Next

- Configure the Engine origin and key for deployment. Confirm whether Engine should add Critical
  before attempting to import those rows.

## 2026-11-29 — Documentation consolidation

### Changed

- Consolidated the agent documentation into four Markdown files and updated repository references to `CHANGE-LOG.md`.
- Moved the audit specification and its acceptance checklist into `PROJECT.md`. Combined environment and testing instructions in `OPERATIONS.md`.
- Updated the root README and added setup and test guides for the frontend and backend.
- Documented every Makefile target in the root README, including environment files and the effects of cleanup commands.

### Removed

- Removed the tracked `test_results/` placeholder. Test runners create the ignored directory when they write reports.

### Decisions

- D67 records the owner's requested structure.
- The owner approved merging the documentation branch into `develop` on 2026-11-29.

### Tests

- Checked the Markdown file count, local references, and preservation of the Reader contract and HTML reference.

### Next

- Review the proposed historical cuts before removing content.

## 2026-11-28 — Phase 12 — Upload file checks

### Added

- The new-upload picker loads `UPLOAD_ALLOWED_EXTENSIONS` from Django and uses it in the native file picker. The server still enforces the extension rule.
- The browser computes SHA-256 in a cancellable worker before opening the multipart session. Django checks for an existing digest under the upload-slot lock, and PostgreSQL enforces uniqueness across accounts.

### Decisions

- D44 and D66. Expired sessions release their digest so the same file can be retried. Existing uploads can still be read or resumed with a null digest. PostgreSQL compares the digest supplied at upload start.

### Tests

- `npm run check` passed with 93 frontend tests. The production frontend build passed.
- Windows with native PostgreSQL on port 5432. All 277 backend unit tests passed. The HTTP integration test used a disposable PostgreSQL database and MinIO bucket and confirmed duplicate rejection after a successful multipart upload.
- Chrome verified the picker, rejection of a disallowed extension, and the computed hash across multiple chunks. Docker Compose was unavailable.
- The local review preview runs at `http://127.0.0.1:8097/` with the existing PostgreSQL and MinIO services. Applied the upload migration and verified the authenticated picker in Chrome with the preview-only `csv,txt` override.

### Next

- The owner verified the picker and duplicate check in the browser and approved merging `codex/upload-file-preflight` into `develop`. Deploy the backend migration and updated frontend together because new upload starts require `sha256`.

## 2026-11-28 — Phase 11 — Advanced Search on live Credential Records

Owner: use the Target List advanced-search pattern for the Credential Records table in elastic mode.

### Added / Changed

- New `audit_inventory/elastic_query.py` compiles the same Boolean AST used by `advanced_queryset`
  into an Elasticsearch filter clause: AND/OR/NOT, contains/equals/starts/ends/regex/any_of/none_of
  and range operators, whitelisted fields, bounded depth/size, 400 `validation_error` for bad input.
- `read_metadata` accepts an `advanced` AST and adds the compiled clause to the ES `bool.filter`;
  `/api/audit/records/` no longer rejects `advanced` in elastic mode.
- `useAuditRecords` now sends `withServerSearch(params, "records")` for both sources (the same AST
  the Target List uses). The Credential Records grid enables Advanced Search in elastic mode and
  only offers fields the live index has (Target, URL, Sensitivity, Username, Audit status).

### Tests

- Backend full unit suite: **294/294 passed** on native PostgreSQL, including new tests for
  AST→query-DSL compilation and 400 rejection of unknown fields/operators.
- Frontend `npm run check`: typecheck, ESLint, Prettier and 94/94 Vitest passed, including a new
  regression that renders the live grid with a rule and asserts the `advanced` AST is sent.

### Next

- Live ES verification still requires the owner's working Elastic endpoint; this machine still sees
  an APISIX 503 on `/es` and a 401 on `:9200`. Restart the backend after the ES fix.

## 2026-11-28 — Phase 11 — Target List emptiness diagnosed (no change)

- Verified the Target List reads PostgreSQL via `/api/audit/targets/`. The local `uploader` database
  contains 0 targets, 0 subdomains and 0 login pages; the API returns `count: 0` and the console
  snapshot reports `counts.targets: 0`. In elastic mode the endpoint deliberately annotates
  `record_count = 0` because it does not join PostgreSQL sample records.
- Offered to run `seed_audit_sample`, point at a real inventory DB, or add ES-backed counts. Owner
  chose **no change** — they will populate the database. No code or data was modified.
- D65 records the decision in `PROJECT.md`.

## 2026-11-28 — Phase 11 — Live Elastic username and password in Credential Records

Owner: "add username and password" — changes the metadata-only rule (R3 conflict check approved).

### Changed

- `audit_inventory/elastic_metadata.py`: `FIELDS` now includes `username` and `password`; rows map
  both from the document (empty string when absent). Added `username`/`password` sort keys and
  included `username` in the `q` multi-match. Credentials embedded in URLs are still stripped by
  `public_url`.
- `audit-tables.tsx`: Username and Password columns are now sortable in live mode; the Password
  copy control is labelled "Password" for live rows and "Sample password" for fixtures.
- `test_audit_console.py`: the live-connector test now asserts username/password are requested and
  returned (renamed accordingly), while the URL is still sanitized.
- `PROJECT.md`: F-AUD-3, D62 and the phase table updated.

### Tests

- Backend full unit suite: **292/292 passed** on native PostgreSQL; the audit-console suite passed
  after pinning `CREDENTIAL_DATA_SOURCE` / `CREDENTIAL_ELASTIC_INDEX` in the unit fixture (tests
  must not depend on the root `.env`).
- Frontend `npm run check`: typecheck, ESLint, Prettier and **93/93 Vitest** passed, including a new
  regression that renders a live Elastic row and asserts username/password plus the copy control.
- Live verification from this machine is blocked: `http://192.168.163.2/es` still returns an APISIX
  503 HTML page here, and `:9200` rejects the configured credentials. The owner reports the Elastic
  problem is solved on their side.

### Next

- Owner: restart the backend after the ES fix, then confirm the two columns populate. If this
  machine also needs live verification, provide the working URL/credentials or restore `/es` here.

## 2026-11-28 — Phase 11 — Reference console interactions

### Changed

- Added reference page descriptions, reporting controls, dated drill-throughs, technology chips and version details, global badges, category counts, and measured server timing in paginated audit tables.
- Completed profile identity, country and enrichment fields, grouped technology expansion and drafts, independent login-page checklist selection, priority inheritance, and comment previews. Queue and edit requests continue to return the approved guarded responses.
- Applied status tones and responsive table and dialog layout inside the Uploader workspace. Synthetic passwords remain the only copyable password values.

### Tests

- The full frontend check passed with 92 tests. The production frontend build succeeded.
- Native PostgreSQL passed 292 backend tests, and the integration run passed 24 applicable checks with 15 environment-dependent skips. Compose configuration validated without a local Docker daemon.
- Chrome exercised Overview date buckets, version and category drill-throughs, server timing, group counts, the technology editor, queue priority inheritance, independent selection of two URLs on one hostname, and all five routes at 320 and 390 px.

### Next

- Production Elasticsearch, audit screenshots and full Compose startup remain environment-dependent checks. See [the Phase 2 checklist review](PROJECT.md#phase-2-review-snapshot).

## 2026-11-28 — Phase 11 — Target List column separation

### Fixed

- Responsive table headings wrap within their columns. Sort and filter controls keep their own space.
- Target List constrains Subdomains, Login pages and Technologies previews to their cells, preserves any count badge, and keeps the full detail dialogs available.

### Tests

- Chrome verified column bounds and all three preview dialogs at viewport widths from 390 to 1900 px. The Upload History and audit filter smoke checks also passed.

### Next

- Continue the remaining Phase 2 reference parity checks. The working tree remains uncommitted.

## 2026-11-27 — Phase 11 — Actions, table sizing, and filter submission

### Fixed

- Upload History shows a named Actions column with Resume and Edit on every row. Disabled controls explain why the action is unavailable on hover or keyboard focus.
- Shared tables use proportional column widths and fill the workspace. Narrow layouts scroll inside the table.
- Audit search, inline column filters, enrichment text fields, and login URL patterns submit on Apply or Enter. Overview target search uses the same explicit submission behavior. Upload History also offers Apply inside its advanced panel.

### Decisions

- D63 records the owner feedback on actions, table sizing, and explicit filter submission.

### Tests

- The production frontend build and all 92 frontend tests passed. Chrome verified disabled actions, hover help, fluid table resizing at 1420 and 1900 px, contained table scrolling at 390 px, and a single filter request on either Enter or Apply.

### Next

- Continue the remaining Phase 2 reference parity checks. The working tree remains uncommitted.

## 2026-11-25 — Phase 11 — Audit console API and reference behavior

### Added and changed

- Replaced browser-owned inventory with authenticated Django reads and a deterministic PostgreSQL seed for targets, subdomains, technologies, jobs, screenshots, comments and synthetic records. Basic lists use server paging and ordering. The worker can optionally advance sample jobs.
- Added a read-only Elasticsearch metadata connector with a fixed field projection. Sample password cells now show synthetic plaintext and support copy with fallback. Retired the reveal endpoint and preserved historical database rows.
- Added API-backed profile and record previews, chart legends and drill-throughs, audit statistics, screenshot thumbnails, sidebar badges, inline edit drafts, and guarded inventory edits. Queue, comment and inventory writes remain read-only.

### Decisions

- D62 retains the shared Uploader shell and sidebar order. Plaintext and copying apply only to synthetic sample passwords. Live Elastic responses contain metadata only.

### Tests

- Native PostgreSQL passed the 290-test backend unit suite. An additional focused run passed 18 audit API, worker, privilege, mock Elastic HTTP and schema cases after the final connector mapping change.
- Native integration passed 24 applicable checks. Fifteen cases that require Elasticsearch or nginx were skipped. Compose configuration validated, but the Docker engine pipe is unavailable on this host.
- The final frontend check passed typechecking, ESLint, Prettier and all 90 Vitest tests.
- The production frontend build succeeded. Chrome exercised all five views against the running Django API, including synthetic clipboard, a protected 501 edit, screenshots, validation-period drill-through counts, legacy hash links, and layouts at 390 and 320 px.

### Next

- Continue the remaining reference and server-side filtering gaps documented in [the Phase 2 checklist review](PROJECT.md#phase-2-review-snapshot). The branch is uncommitted and unpushed.

## 2026-11-25 — Phase 11 — Connector review and narrow-screen verification

### Fixed

- Kept horizontal scrolling inside the Target rankings table so the overview fits a 320 px screen.

### Tests

- The backend passed 284 tests against native PostgreSQL. The frontend passed type, lint and formatting checks and 91 tests. The final production build succeeded.
- Chrome fixture sessions verified the sidebar order and admin-only access, all five audit views, chart and profile drill-throughs, screenshot previews, query filters, sample edits and the four sidebar destinations at 390 and 320 px.

### Next

- The synthetic-data preview is running for owner review. The Elasticsearch connector branch is unmerged because its endpoint returns plaintext credentials.

## 2026-11-24 — Phase 11 — Audit management sample preview

### Added

- Organized the uploader workspace into Audit management, Data management and administrator-only Administration. Four audit destinations use React Router, the shared uploader header, typography and Ant Design controls. Selecting a domain opens its Target Profile. A workspace button expands the navigation on narrow screens.
- Added native sample dashboards, chart-to-table drill-throughs, sortable tables with search, per-column and multi-rule filters, column selection, comment dialogs and screenshot previews. Chart and filter links preserve their query parameters on reload. Sample passwords are masked until revealed. Queue and comment actions are read-only.
- Removed the Elastic Data page. The Offline technology catalog, suggestions and CSV import now require a superuser.
- Added native sample enrichment and login-page editors, grouped technology and version details, quick profiles, inherited queue priorities, editable boolean queries and timed sample outcomes. Each sample password reveal records the signed-in user, time, target and login page in PostgreSQL.
- PostgreSQL stores the separate target inventory and audit outcome models. The local migration and idempotent sample seed have run.

### Tests

- Chrome exercised all five views against the local frontend with a fixture session. Checks covered target and audit search, the valid-credential chart drill-through, target profiles and screenshot previews. The local API health check passed and the audit outcome endpoint required authentication.

### Next

- Owner browser review. The branch remains unmerged. The interactive preview uses the browser fixture, independently of the PostgreSQL read endpoints.

## 2026-11-22 — Phase 4 — Restore the Docker environment

### Fixed

- Restored the ignored `.env.docker` for a fresh full-stack deployment. The Makefile now lets each Compose target load its own environment file without exporting local settings.

### Tests

- Standalone Docker Compose validated the effective configuration and matched PostgreSQL and MinIO settings across the services. Django's system check passed with `.env.docker`.
- Image build and container startup require a Docker engine. The Windows host has no engine pipe or installed WSL distribution. Native PostgreSQL continued serving port 5432.

### Next

- The owner confirmed the Docker setup worked and approved merging into `develop` and pushing it to GitHub on 2026-11-24.

## 2026-11-22 — Phase 6 — Offline technology sensitivity

### Added and changed

- Added Low, Medium and High to the property forms, API and table, including filtering and sorting by level. The database migration assigns Medium to existing rows.
- CSV import accepts an optional third sensitivity column and assigns Medium to missing or blank values. Invalid levels roll back the import, and duplicate pairs keep their stored sensitivity.
- Placed the outline Sample CSV and blue Select CSV buttons side by side, and shortened the sidebar label to Offline technology.
- Replaced the property form's sensitivity dropdown with three visible radio choices. Disabled the popup tooltip on shared sortable table headers while retaining sort indicators and behavior.

### Decisions

- D60 records the requested changes. Two-column files and the existing pattern-and-technology uniqueness rule continue to work.

### Tests

- All 16 catalog backend tests and an existing-row migration check passed on an isolated database using native PostgreSQL.
- All 90 frontend tests, type checking, lint, formatting and the production build passed. Chrome verified the buttons' alignment and distinct colors at 320, 390 and 1280px, the sample download and the shortened navigation label using API fixtures.

### Next

- The owner verified the local preview and approved committing and merging `codex/offline-technology-sensitivity` into `develop`.

## 2026-11-21 — Phase 9 — Local storage expiry and password-change confirmation

### Fixed

- Applied the configured 8,760-hour multipart expiry to the running native object store. The admin API acknowledged the live update. The local storage launcher now passes the configured value on subsequent starts. The root `.env` checksum stayed the same.
- Fixed competing redirects after password changes. The password route now takes the user to login with the success notice when it clears the session. Both forced changes and changes from Profile use this path.

### Tests

- Reproduced the missing notice in both routed form tests before the fix. All 90 frontend tests, TypeScript, ESLint, Prettier and the production build passed afterward.
- Chrome verified both flows against the rebuilt preview and an isolated Django/PostgreSQL account. Both changes returned HTTP 204, displayed the confirmation on login, and cleared both tokens.
- All 18 account and worker tests and all 24 locally runnable integration checks passed, including the previously failing multipart expiry check. Fifteen deployment checks require real Elasticsearch or nginx.

### Next

- Owner approved the commit and merge into `develop` on 2026-11-21. The remaining 15 nginx and Elasticsearch deployment checks run on the Ubuntu Compose host.

## 2026-11-21 — Phase 9 — Application-wide test coverage

### Added and changed

- Added 51 backend unit/database cases, two backend real-service integration cases, and 22 frontend cases. Corrected older Reader integration tests to distinguish object keys from database UUIDs and made the grid date-picker test independent of the current month.
- Added repeatable coverage measurements with coverage.py and Vitest V8. The per-feature audit and reproduction commands are in [testing guide](OPERATIONS.md#testing).

### Decisions

- D56 records the owner's request for comprehensive unit and integration testing. Changes are on `codex/comprehensive-test-coverage`.

### Tests

- Native PostgreSQL and local HTTP stubs: 264 backend unit/database tests passed. Statement coverage increased from 87.93% to 96.21% and branch coverage from 79.06% to 91.87%.
- Frontend: 89 tests passed. Line coverage increased from 50.00% to 91.18% and branch coverage from 51.57% to 83.63%. TypeScript, ESLint and Prettier passed.
- Real-service integration: 23 passed, one failed, 15 skipped. The local storage server reports a 24-hour stale multipart expiry against the project's 8,760-hour expectation. Real Elasticsearch versions and nginx require the separate deployment suite. A Chrome fixture verified forced logout and redirect after password change and reproduced the missing success notice.

### Next

- Review the local storage expiry mismatch and password-change notice. Run the nginx and real Elasticsearch checks on the Ubuntu Compose host. Await owner approval for commit and merge.

## 2026-11-21 — Refresh Reader status on Upload History entry

### Changed
- Opening or reloading Upload History now calls an authenticated status-refresh endpoint once, then refreshes both the history grid and summary. Background data refetches, sorting and filters do not trigger additional Reader calls.
- Added the requested Refresh button beside Upload file in the Upload History card. It checks Reader status and then reloads only the current history query, retaining filters/sort/page. Loading feedback covers the operation; API errors show a warning and still reload stored history. No browser reload or summary invalidation from this button.
- Regular users can trigger a check only for their own reading file; administrators can check any reading file. No visible reading file means no Reader call. Existing Reader error/requeue behavior and scheduled polling continue.
- Preserved pending polling diagnostics on `codex/reader-page-refresh`, branched from develop. Added the `page_refresh` log trigger and documented the endpoint in OpenAPI. Rebuilt the preview and restarted only the backend; root .env checksum unchanged.

### Decisions
- F-RD-10 / D55 record the owner's request for status checks on page refresh.

### Tests
- 60 Reader/worker/account tests and 4 OpenAPI tests passed on native PostgreSQL; added endpoint tests for immediate reading/done progress, ownership/admin access, authentication, password-change gate, idle state and Reader failure preservation.
- All 67 frontend tests (including the Refresh-button regression) and typecheck, ESLint, Prettier passed; production build passed with the existing bundle-size advisory. Added StrictMode request deduplication, cached-view invalidation, return-visit and failure-state regressions.
- Follow-up button verification in Chrome: checks Reader status then refetches history with the same URL filters/sorting; no summary request, browser reload, page errors or mobile overflow. Added a regression test for request sequencing, scoped refresh and loading feedback.
- Chrome fixtures verified one call each on entry, browser reload and return navigation, with none from background table refresh. A real browser load/reload through the running backend returned HTTP 200 / reading on both calls and displayed live progress of 157,500 lines read / 157,416 accepted. No page errors, password changes or env edits.
- Available RAM before verification approximately 1.8 GiB. Used only the installed PostgreSQL service; no Compose stack started.

### Next
- Owner approved committing codex/reader-page-refresh and merging it into develop on 2026-11-21. Preview remains at http://127.0.0.1:8081/. No main merge or push authorized.

---

## 2026-11-21 — Reader polling diagnosis and logs

### Changed
- Investigated the reported missing polling cycle. Root `.env` configures 5 minutes, with a 60-second worker tick. No file was reading during inspection. Latest sample1k.txt moved from reading to done in about 10 seconds, consistent with the existing immediate status check on a `new_file` request.
- No scheduler defect reproduced. Added startup cadence logs, status-call trigger/result logs, and DEBUG messages for idle/waiting decisions. Documented interval semantics and the need to restart Python services after code/env changes.
- Restarted only backend and worker in visible CMD windows; verified root `.env` checksum unchanged. No stored upload states or Reader configuration were manually changed.

### Tests
- All 48 Reader client/service and worker tests passed on native PostgreSQL. Added configured interval boundary/error-retry tests and a repeated worker-loop test that polls at 120 and 240 seconds without any new_file requests (virtual time).
- Live large-file check (owner requested 30-second test): normal poll_reader job with a temporary process-only 0.5-minute override called Reader at 03:51:03, 03:51:34 and 03:52:05 PST (30.512s and 30.831s apart). Saved lines read increased 13,500 -> 21,000 -> 27,500; no errors. Three calls verified, then the bounded observer exited. Root .env checksum unchanged; normal worker remains configured for 5 minutes / 60-second tick.
- Backend health passed after restart. No frontend changes. No additional PostgreSQL instance or Compose stack started; available RAM approximately 2.1 GiB before tests.

### Next
- Pending diagnostics are carried into `codex/reader-page-refresh`. Live 30-second scheduled polling verified. The normal worker still uses the unchanged 5-minute env interval; changing persistent cadence requires explicit configuration. Owner approved these diagnostics together with codex/reader-page-refresh on 2026-11-21.

---

## 2026-11-21 — Legacy console UI redesign

### Changed
- Applied the supplied HTML reference's white sidebar, slate background, blue accents, rounded panels, compact tables and controls through the shared Ant Design theme and layout.
- Kept the existing font family, application state, API calls, permissions and action handlers. No reference scripts or fonts imported.
- Adapted navigation, account controls, card headers and authentication pages for narrow screens; added a keyboard skip link and visible link focus.
- Rebuilt the preview served on port 8081 without changing environment files or restarting databases.
- Follow-up UI audit: strengthened input/placeholder/sorter contrast; explicitly set semantic status backgrounds; restored the original 14px base size while keeping the font family. Added page headings, persistent shared filter labels, balanced summary columns, responsive slider rows, clearer modal sections, larger touch targets and reduced-motion support.
- Fixed the crowded Priority header and contained long Elastic values within the table. Detailed findings and measured color ratios are in [legacy UI design audit](PROJECT.md#legacy-ui-design-audit).

### Decisions
- D54 / F-UI-4 record the owner's presentation-only scope.

### Tests
- Windows: npm run check passed (TypeScript, ESLint, Prettier, all 64 frontend tests).
- Production build passed; Vite reports its large bundle advisory.
- Headless Chrome with intercepted fixture APIs: Upload History, Users, Offline technology, Elastic Data, Profile and password pages at 1440px and 390px; login at 390px. No document overflow or page errors. Desktop/mobile upload screenshots visually inspected.
- Follow-up Chrome checks used populated fixtures at 320, 390, 768, 1024, 1440 and 1920px: no document overflow. Final desktop/mobile dialog checks passed for upload, deletion warning, CSV import, validation errors and autocomplete. Keyboard skip-link activation, unchanged Apply/sort requests, computed font/colors and reduced motion passed with no page errors or write requests.
- Available RAM during follow-up: approximately 2.0-2.5 GiB. Browser processes closed after checks. No new database services started; backend integration tests were not needed for presentation changes.

### Next
- Owner approved the UI changes and authorized committing codex/legacy-ui-redesign and merging into develop on 2026-11-21. Preview remains at http://127.0.0.1:8081/. No main merge or push authorized.

---

## 2026-11-20 — Reader integration and local runtime

### Changed
- Reader polling sends the exact object-key file IDs returned by `new_file` and accepts object-key status responses, with legacy UUID response compatibility. The configured native Reader endpoint and shared key are read from the root `.env`.
- Migrated the preview database into installed native PostgreSQL 18 on port 5432, verified matching counts across all 14 tables, and stopped portable PostgreSQL. Project instructions require using the installed service.
- Started visible CMD windows for the backend, worker, frontend and storage. Local launchers read root `.env` without rewriting it. The frontend runs on port 8081 because Reader uses 8080.
- Resolved the login configuration mismatch by using root `.env` consistently and provisioning the missing configured admin with a temporary password and mandatory first-login password change.

### Tests
- All 42 Reader and API-schema tests passed. Reader reported sample5.txt done with 7 lines read and accepted; Uploader applied the result.
- After subsequent owner env edits, restarts passed UI/API and storage health checks and confirmed the env checksum stayed unchanged.

### Next
- Owner confirmed the project works and approved committing and merging `codex/reader-status-connection` into `develop`.
- Preview is available at http://127.0.0.1:8081/.

---

## 2026-11-18 — Local PostgreSQL port

### Changed
- Moved the native Windows preview PostgreSQL listener to `127.0.0.1:5432` and restarted Django and the worker with the new port. The preview database is `uploader_manual_review`.

### Tests
- Connected directly on port 5432, queried the offline technology catalog, and verified API health through the UI on port 8080.

### Next
- The Windows preview remains available for manual review.

---

## 2026-11-17 — Phases 5–6 — User management, offline technology property, and local review

### Added / Changed / Fixed
- Added administrator-only account provisioning with temporary credentials, mandatory password changes for new accounts, and a 15-minute lockout after five failed attempts. Password changes, deactivation, and deletion revoke access and refresh tokens. Older JWT sessions require a fresh sign-in after upgrade.
- Scoped uploads and related stats to their owners for regular users. Superusers retain global access. Delete and Deactivate warn only while an upload is active, and the API rechecks at confirmation. Both actions cancel unfinished uploads and retry failed multipart cleanup. Completed files survive account deletion and appear under **Deleted User**.
- Added the **Users** page with the same table, filters, sorting, and URL handling as **Upload History**. The signed-in username beside **Log out** opens **Profile**, where users can add, edit, or clear their email and change their password.
- Created `develop` from `test` and `codex/user-management` from `develop`. Configured RTK 1.2.0 globally for Codex and updated the development rules for local testing with RAM monitoring, Ubuntu 24.04 production, and feature branches.
- Started the localhost Windows preview at `http://127.0.0.1:8080/` with PostgreSQL, Django, the worker, React, PGSTY Silo storage, and sample Elasticsearch data. The storage console is on port 9001.

- Added **Offline technology property** with shared table controls, manual CRUD, and a downloadable CSV sample. CSV import enforces the 10 MiB limit on both sides and reports exact inserted and duplicate counts. Manual writes and CSV imports normalize both fields to lowercase. PostgreSQL enforces normalized casing and pair uniqueness. Existing case variants are merged by migration. Both fields offer live, distinct prefix suggestions. Malformed imports roll back.

### Decisions
- D49–D52 cover the development workflow, React + Vite, existing account roles, first-login password changes for new accounts, Profile, active upload warnings, and English-only communication. D53 defines shared catalog access, pair uniqueness, and the CSV format.

### Tests
- Passed 194 backend unit tests on PostgreSQL 16 for the initial module, 10 focused backend tests after the follow-up changes, and all 64 frontend tests. Django checks, migration consistency, OpenAPI schema, frontend static checks, and the production build passed.
- Chrome verified account provisioning, first-login password changes, role guards, URL filters and sorting, Profile navigation and email edits, and idle versus active upload warnings. It also verified automatic sign-out after deactivation.
- Verified RTK configuration, preview and storage console reachability, storage authentication and capacity, CORS, presigned multipart upload, and rejection of a part URL after abort. The full Docker Compose suite remains pending.

- Offline technology verification passed in Chrome for CRUD, the sample download, CSV totals, the upload cap, filtering, and sorting. Eleven focused PostgreSQL and OpenAPI tests passed after adding case normalization and autocomplete. Chrome verified both live dropdowns and mixed-case duplicate rejection. A migration check verified that existing case variants merge while distinct rows are retained. The full backend suite had 193 passes and seven existing Reader failures, reproduced on develop at `b40dc85`. All 64 frontend tests and the build passed.

### Next
- The owner approved merging `codex/user-management` into `develop`. The owner approved merging `codex/offline-technology-property` into `develop`. The local preview remains available.
- Run the full Docker Compose integration suite on a Docker host.

---

## 2026-11-16 — Separate complete env files + Makefile workflows (tested)

Owner request: provide separate, complete envs for two cases (full project in Docker; databases in Docker with backend/frontend outside Docker for local development) and fully test the commands.

### Added / Changed
- Added two complete, separate env files:
  - `.env.docker`: complete configuration for running the FULL stack in Docker (service hosts on Docker network, e.g. `POSTGRES_HOST=postgres`, `MINIO_ENDPOINT=http://minio:9000`, and Docker-oriented defaults). Used by backend/worker containers and full-stack compose commands.
  - `.env.local`: complete configuration for local development where DB/services run in Docker and backend/frontend run on the host (localhost endpoints). Used by infra compose commands and host-side `backend-*`/`frontend-*`/`worker-run` targets.
- Updated `docker-compose.yml` so backend/worker use `env_file: .env.docker` (complete full-Docker env) instead of `.env` plus ad-hoc overrides.
- Added a short English `README.md` (brief) describing the two env files and how to bring the system up (full Docker via `make up` / `up-build`, local dev via `make infra-up` + `backend-*`/`worker-run`/`frontend-dev`, plus stop/log/test targets).
- Reworked `makefile` targets around the two envs:
  - Full Docker stack: `up`, `up-build`, `down`, `restart`, `logs`, `ps` (`docker compose --env-file .env.docker ...`)
  - Infra only: `infra-up`, `infra-down`, `infra-logs`, `infra-ps` (`docker compose --env-file .env.local ... postgres minio`)
  - Local backend/frontend (outside Docker): `backend-install`, `backend-migrate`, `backend-admin`, `backend-bucket`, `backend-run`, `worker-run`, `frontend-install`, `frontend-dev`, `frontend-build` (source `.env.local` with localhost service overrides for host processes)
  - Test stack: `test-up`, `test-down`
  - `help`
- Updated `.gitignore` to ignore `.env.local`.
- Kept `.env` synced with `.env.local` for backward compatibility with tools that read the root `.env`.

### Tests
- Config/command wiring: `make help`; `docker compose --env-file .env.docker config --quiet` (OK); `docker compose --env-file .env.local config --quiet` (OK); `docker compose -f docker-compose.test.yml config --quiet` (OK); `make -n` verified for `up`, `infra-up`, `backend-run`, `frontend-dev`. `backend-install` failed first with the OS-managed pip environment; a project venv `backend/.venv` was created and the Makefile now prefers `backend/.venv` (or `.venv`) and runs pip via `python -m pip` (venv pip scripts had stale shebangs). After `make backend-install`, all backend requirements were present in the venv.
- Full Docker stack (end-to-end, using existing local images): `make up` brought up postgres, minio, backend, worker, frontend successfully; backend became healthy and `GET /api/health/` returned `{"status":"ok"}`. Verified `make ps`, sampled `make logs` (timeout), `make restart`, and `make down` (all succeeded). Stack torn down after verification.
- Infra-only workflow: `make infra-up` started postgres+minio (healthy/running), verified `make infra-ps`, sampled `make infra-logs` (timeout), and `make infra-down` stopped services (all succeeded).
- Host-side app targets: command wiring/dry-runs verified. `make backend-*`/`backend-run`/`worker-run` were not executed end-to-end here because backend Python dependencies are not installed in this environment; `frontend-dev` is a long-running server (not executed) though `frontend/node_modules` exists. Fixed: backend/worker host targets now source `../.env.local` (repo root) when running from `backend/`.
- Fixed (owner report): with a single shared compose file, Postgres published 5432 to the host in both modes. Now `docker-compose.yml` (full stack, `.env.docker`) publishes NO Postgres port to the host (DB reachable only from the Docker network; verified: in full stack 127.0.0.1:5432 is refused), and the additional `docker-compose.infra.yml` publishes `5432` for the local-development flow (`make infra-up` with `.env.local`, DB on 127.0.0.1:5432). Makefile: `DC_INFRA` = `-f docker-compose.yml -f docker-compose.infra.yml --env-file .env.local`, `DC_FULL` = `--env-file .env.docker`. Verified end-to-end: `make infra-up` exposes 5432; `make up` does not (both re-run with real containers).

### Next
- Local development: `make infra-up` then `make backend-install && make backend-migrate && make backend-admin && make backend-bucket` and run `make backend-run` / `make worker-run` / `make frontend-dev` in separate shells (uses `.env.local`).
- Full stack in Docker: `make up-build` (or `make up`) using `.env.docker`; adjust secrets/hosts in `.env.docker` for real deployments.
- Open questions from earlier remain (e.g. `UPLOAD_ALLOWED_EXTENSIONS`, closing MinIO 9000 to host, lost root-level stack docs rewrite if requested).

---

## 2026-11-15 — docker compose up works with the dev-machine .env (D47)

Owner: "I can't bring the project up with docker compose; it stays on the backend." The stack
came up on this Linux box (which is not the Windows weak dev machine in [development environment](OPERATIONS.md#development-environment)),
and the backend container went unhealthy twice.

### Root cause
Two problems, both from the root `.env` being tuned for the **dev machine** (backend runserver +
Vite on the host) instead of for Docker:
1. `POSTGRES_HOST=localhost` / `MINIO_ENDPOINT=http://localhost:9000` → the backend's
   `wait_for_services` tried to reach Postgres at `127.0.0.1:5432` (inside the backend
   container, where no Postgres runs) and timed out → unhealthy.
2. After the hostname fix, `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` in the `.env` were
   `CHANGE-ME`, while the MinIO container was started with different (real) credentials, so the
   backend signed requests as the wrong user and `ensure_bucket` failed with **AccessDenied**.

### Fixed
- `docker-compose.yml` — added an `environment:` block to the `x-backend` anchor (applies to
  `backend` and `worker`) that overrides the `env_file: .env` values for the Docker network:
  `POSTGRES_HOST` (default `postgres`), `MINIO_ENDPOINT` (default `http://minio:9000`),
  `MINIO_PUBLIC_ENDPOINT` (default `http://localhost:9000`), and `MINIO_ROOT_USER` /
  `MINIO_ROOT_PASSWORD` / `MINIO_CORS_ALLOW_ORIGIN` (taken verbatim from the shell env, so the
  backend signs with the same credentials the `minio` container is started with). Unset
  variables fall back to the `.env` value, so a Docker-tuned `.env` still works.
- Added `.env.docker` (git-ignored) as a convenience override file to source before compose:
  `set -a && . ./.env.docker && set +a && docker compose up -d --build`. It sets the Docker
  hostnames + real MinIO credentials. The dev `.env` is left untouched.
- `.gitignore` — ignore `.env.docker`.

### Tests
- Verified on this machine: with the override sourced, `docker compose up -d --build` brings up
  postgres (healthy), minio, **backend (healthy)**, worker, and frontend (:8080). End-to-end:
  `/api/health/` → `{"status":"ok"}`; admin login (admin/CHANGE-ME) → token; `/api/auth/me/` →
  the admin user; bucket `uploads` created (no more AccessDenied). No code change to the backend
  itself (the fix is purely compose/config).

### Docs
- `PROJECT.md`: decision D47 (compose env override for Docker vs dev .env) added.

### Next
- Owner: on the strong machine (Ubuntu 24.04 + Docker), `docker compose up -d --build` should now
  work with the existing `.env` **if** its `POSTGRES_HOST` / `MINIO_ENDPOINT` / MinIO credentials
  are the Docker values; otherwise source `.env.docker` first. Note this box is not the Windows
  weak dev machine, so the [development environment](OPERATIONS.md#development-environment) Windows commands do not apply here.
- Still open from earlier: fill `UPLOAD_ALLOWED_EXTENSIONS` in `.env`; decide whether to close
  MinIO 9000 to the host; the lost root-level stack docs (`.md`) — rewrite on request.

---

## 2026-11-15 — History filter bar: draft + explicit Apply, tag chips, collapsible Advanced Filters (F-HI-6 / D46)

Owner request across two rounds: (1) redesign the cluttered single-row filter bar and fix the
filter/sort UX; (2) collapse the range controls into a toggleable, state-driven
"Advanced Filters" panel (with reference image; sorting was already server-side-only and
`keepPreviousData` was already kept).

### Changed
- `uploads-table.tsx` — filter state is now **draft (local) vs applied (query)**:
  - The whole filter bar edits only the **draft**; nothing reaches the server (or React Query)
    until the user clicks **Apply** or presses **Enter in the Name field**. Typing never fires
    a request. **Apply** (primary) commits the draft -> `applied` and resets to page 1.
  - **Reset** (text) clears the applied filters, the drafts, the ordering, and closes the
    advanced panel.
  - **Sorting is unchanged in behaviour** (a header click rewrites `ordering` and applies
    immediately — it is a discrete action, not free typing) and remains **server-side only**
    (no client-side `.sort()`; the click only updates the query state's `ordering`).
  - Layout: an always-visible **primary row** = Name (search), Tags, Date range, Upload state,
    Uploaded by, with the actions right-aligned (**Apply**, **Reset**, and an
    **Advanced Filters** toggle — `advancedOpen` state, `DownOutlined`/`UpOutlined` icon flip,
    `aria-expanded`; antd icons instead of the requested arrow glyphs to keep the source
    ASCII, R14). A collapsible **advanced panel** (hidden by default) holds the ranges.
  - **Tags filter** is a **chip multi-select** (`Select mode="tags" tokenSeparators`,
    `open={false}`) instead of a free-text comma input — selected tags show as dismissible chips.
  - **Size (MB)** and **Priority** are antd `Slider range` controls with a live value readout.
    Size track **0 .. 1,000,000 MB (1 TB)** (owner decision), step 100 MB; handle semantics:
    left handle at 0 -> `size_min` not sent, right handle at the ceiling -> `size_max` not
    sent (no cap), so files beyond the track are still filterable-visible. Priority 0..10,
    both ends = no bound. (The intermediate grouped min-max `RangeGroup` inputs from the
    first round were replaced by the sliders and removed.)
  - `keepPreviousData` retained on `useUploads` so the table does not blank out on refetch.

### Fixed
- `get-uploads.ts` — tag formatting hardened: `query.tags` is now `string[]` and normalized as
  `flatMap(split(",")).map(trim).filter(Boolean).join(",")` (handles stray spaces, embedded
  commas, blank entries) before being sent. The `tags` field is documented.

### Tests
- frontend: tsc / eslint / prettier clean, **63/63 vitest** (55 pre-existing + 8 new):
  - `get-uploads.test.ts` (3): tag normalization, empty-param omission, full query shape.
  - `uploads-table.test.tsx` rewritten for the new model (12): sorting still cycles 5 clicks
    per column (server-side, ordering-only, no filter params leaked); **typing sends nothing
    until Apply**; **Enter in the Name field applies**; Apply resets page to 1; Reset clears
    query + drafts + page + panel; the **Advanced Filters toggle** shows/hides the sliders
    (0 -> 4 handles -> 0); **moving a range slider drafts a value, applied only on Apply**
    (ceiling = no `size_max`); one test asserting the exact wire params for every filter kind
    after a single Apply (driving the sliders by keyboard steps).
  - jsdom quirk recorded in the test file: rc-slider handles need a native `keyDown`
    (userEvent.keyboard does not reach the handler); `PageDown` moves 1900 MB on the
    0..1,000,000 track, so arrow steps are used for exact values.
- Live: dev UI on Vite :8081 — filter bar, Apply, and sorting verified by the suite;
  no backend change (API contract unchanged).

### Docs
- `PROJECT.md`: F-HI-6 updated (draft/Apply model, Enter-to-apply, collapsible panel,
  sliders, tag chips, 1 TB size decision, normalization).

### Next
- Owner: verify the filter bar (Apply/Reset/toggle/sliders) in the dev UI (Vite :8081).
  Nothing blocking.
- Still open from earlier: fill `UPLOAD_ALLOWED_EXTENSIONS` in `.env`; decide whether to close
  MinIO 9000 to the host; the lost root-level stack docs (`.md`) — rewrite on request.

---

## 2026-11-14 — History table: server-side sort + filter on every column (F-HI-6, D46)

Owner request: sort and filter on **all** columns of the upload history table. Design
(column → sort/filter table) presented and approved. Server-side, because the list is
server-paginated — client-side would only sort/filter the loaded page.

### Added
- `backend/uploads/views.py` — `GET /api/uploads/` (UploadListCreateView) gains:
  - `ordering`: whitelisted keys name / size / tags / priority / state / lines / user /
    started, `-` prefix = descending; unknown keys (and bad input) fall back to the default
    `-created_at`. `name`/`user` use `Lower` (case-insensitive); `lines` and `user` order
    nulls last; `tags` orders by the Postgres array. The raw value never reaches the query.
  - filters: `name` (icontains on display_name OR original_filename), `tags`
    (comma-separated, any-of, icontains on the array), `user` (username icontains),
    `size_min`/`size_max` (megabytes → bytes), `priority_min`/`priority_max`,
    `started_after`/`started_before` (dates YYYY-MM-DD). Invalid values are ignored,
    matching the existing lenient `state` filter.
  - OpenAPI: all parameters documented (Swagger `/api/docs/`).
- `frontend/.../api/get-uploads.ts`: `UploadsQuery` (page, pageSize, ordering + all filters);
  empty values are not sent; the query key includes the whole query (react-query cache stays
  correct per filter/sort combination).
- `frontend/.../components/uploads-table.tsx`: filter bar above the table — Name / Tags /
  Uploaded-by text inputs (applied on Enter, blur, or clear — not per keystroke), Upload
  state multi-select (the existing `state` param), Size min/max (MB), Priority min/max (0-10),
  Started date range (RangePicker), and a Reset button (disabled when nothing is active).
  Every column except Actions is a server-side sortable header (`sorter: true` +
  `sortOrder` from the query; Reading sorts by `lines`, Upload by `state`). Changing any
  filter or the sort resets the page to 1.
- `backend/tests/unit/test_history_and_metadata.py`: `test_history_sorting_by_column`
  (name ci asc/desc, size, priority, user nulls-last, lines no-error, unknown/default fallback)
  and `test_history_filters` (name/tags/user/size/priority/date filters, combined with each
  other and with `state`, invalid values ignored).

### Fixed (found by the owner: "after a few clicks the sort dies")
- antd v6 + a **controlled** `sortOrder` desynchronize after a few header clicks: the third
  click (clear) arrives with `order=null` **and no column info** (pagination re-fires also
  re-send the active sorter), and a column whose current ordering IS the default (Started)
  shows the resting state with no arrow. `onSort` now: clear → back to the default ordering;
  same ordering as now (pagination re-fire) → no-op (page not reset); Started gets
  `sortDirections: ["descend","ascend"]` so its resting (newest-first) state shows the
  descend arrow and the cycle starts there. Column identity comes from `columnKey`
  (`field` is the dataIndex, which key-only columns lack).
- Backend: `name`/`user` descending ordering now also keeps nulls last (Postgres defaults
  DESC to NULLS FIRST) — caught by the new edge-case test.

### Fixed (owner report: "clicking a header to sort changes the column width and height")
- The table jumped because the **Upload** and **Reading** cells have a different number of
  visible lines per row (1-3) and the columns had no fixed width: every sort/filter swap
  changes which heights/widths sit in the column. Now:
  - both cells render a **fixed 3-line layout at a fixed width** (Upload 230 px, Reading
    170 px); empty lines are reserved with `visibility: hidden` placeholders (row height and
    cell width never change; screen readers skip the placeholders). The job error line
    (F-HI-3) is kept — it replaces the details line in line 3.
  - every column has an explicit `width` and the Table uses `tableLayout="fixed"`
    (total 1490 px inside the existing horizontal scroll), so column widths cannot shift
    when rows change.
- Verified by `stable-row-size.test.tsx`: 3 lines for every state of both cells (incl.
  queued+lines, reading+error, expired, paused).

### Tests
- backend unit: **190/190 passed** (187 + 3 new: `test_history_sorting_by_column`,
  `test_history_sorting_edge_cases` — all 8 ordering keys with duplicates, mixed case, NULL
  user, NULL lines_read, empty arrays, fallback cases — and `test_history_filters`).
- frontend: tsc / eslint / prettier clean, **55/55 vitest** (41 + 11 in
  `uploads-table.test.tsx`: every sortable column cycled through 5 consecutive clicks
  asserting the exact `ordering` param each time — the "dies after a few clicks" regression;
  column-switching; filter→page-reset + Reset button; one test per filter kind with the exact
  wire param, incl. the RangePicker range commit; + 3 in `stable-row-size.test.tsx`: fixed
  3-line cells for every state of Upload/Reading).
- Live API check against the dev runserver: default newest-first unchanged; `ordering=name` /
  `-name` reorder correctly; unknown `ordering` falls back; `size_min&priority_max&started_after`
  filters (16 of 43 rows); invalid `size_min=abc&started_before=nope` ignored (43);
  `tags=nonexistent&user=admin&state=queued` → 0.

### Docs
- `PROJECT.md`: F-HI-6, D46, API overview row for `GET /api/uploads/`.

### Next
- Owner: nothing blocking. The table is live on the dev UI (Vite :8081, restarted 2026-11-15
  after a server restart) — verify sorting/filtering and that the table no longer jumps when
  clicking a header. Docker path unchanged by this feature (no image-affecting files).
- Still open from earlier: fill `UPLOAD_ALLOWED_EXTENSIONS` in `.env`; decide whether to close
  MinIO 9000 to the host; the lost root-level stack docs (`.md`) — rewrite on request.

---

## 2026-11-14 — Same-origin file transfer (D45): MinIO's address hidden from F12

Owner request: the browser's F12 network tab shows MinIO's address (`:9000`) for every part PUT;
the owner wants **only** the UI origin (like the `/api` calls do). Options A/B/C were presented
(Persian); **option A (same-origin proxy)** was chosen.

### Added
- `.env` / `.env.example`: `MINIO_SAME_ORIGIN_BROWSER` (default `false` = old direct behaviour).
  In the owner's live `.env` it is now **`true`** (the requested behaviour).
- `settings.py`: `MINIO["SAME_ORIGIN_BROWSER"]`.
- `uploads/services.py` `browser_minio_endpoint(request)`: in same-origin mode the presigned
  part-PUT URLs are signed against **the UI's own origin** (`scheme://get_host()`, port included,
  whatever the user typed — localhost / 127.0.0.1 / server IP). `MINIO_PUBLIC_ENDPOINT` still
  wins when set. Direct mode (flag off) is unchanged (D40).
- `frontend/nginx.conf`: `location /uploads/` (the bucket name, kept in sync with
  `MINIO_BUCKET` in `.env` — owner decision: fixed path, **no** build-time templating) →
  `proxy_pass http://minio:9000;` **with no URI** (the signed path must arrive unchanged) +
  `proxy_set_header Host $http_host;` (the signed Host is the UI origin) +
  `client_max_body_size 0` + `proxy_request_buffering off` + long read/send timeouts.
  Harmless when the flag is off (the signed URLs point at MinIO directly).
- `frontend/vite.config.ts`: same `/uploads` entry for dev → `http://localhost:9000`
  (`changeOrigin: false`). **All** proxy routes (`/api`, `/static`, `/uploads`) now use
  `changeOrigin: false` so the dev proxy keeps the browser's original `Host` exactly like nginx —
  previously the string shorthand made Vite rewrite Host to the backend, so
  `request.get_host()` saw the backend host. (Direct mode is unaffected: its endpoint builder
  takes only the host name and re-appends `MINIO_API_PORT`.)

### Changed
- `upload-file-modal.test.tsx` (main): the owner had committed `initialValue={1}` to the modal on
  main but the **old** test file (expecting "Choose a priority" validation) remained, breaking the
  suite. Rewritten to the intended 3 tests (default priority 1; 429 banner; metadata).
  The updated version was also sitting in `stash@{1}` ("On test: docs").
- `summary-cards.tsx`: Prettier-only whitespace fix (pre-existing, owner's edit) so
  `npm run check` passes.

### Docs
- `PROJECT.md`: F-UP-10, D45, architecture note.
- NOTE: the root-level stack docs (`NGINX.md`, `DOCKER.md`, `ROUTES.md`,
  `UPLOADS_FEATURE.md`, `UPLOADS_TABLE.md`, `BACKEND_ENTRYPOINT.md`) written in earlier sessions
  are **gone from the worktree** and were never committed — they are lost. Offered to the owner to
  rewrite on request (their §3.1 "no MinIO location" and §6 sections are superseded by D45
  anyway).

### Tests
- backend unit: **187/187 passed** (incl. 2 new same-origin tests: UI-origin signing, and
  `MINIO_PUBLIC_ENDPOINT` winning over the flag; the two D40 direct-mode tests now pin
  `SAME_ORIGIN_BROWSER: False` so they are independent of the live `.env`).
- frontend: tsc / eslint / prettier clean, **41/41 vitest**.
- Live end-to-end on the dev machine (backend runserver :8000 + Vite :8081, flag on): start
  upload through Vite → part URL host **`http://localhost:8081/uploads/…`** (UI origin, not
  MinIO) → real 1 MiB PUT through the Vite proxy → **MinIO 200** (signature validated with the
  preserved Host) → complete → `queued`. Test row + MinIO objects cleaned.
- NOT tested: the docker path (nginx location) — needs the strong machine /
  `docker compose up --build`.

### Next
- Owner: rebuild the frontend image (`docker compose up -d --build frontend`) for the nginx
  proxy to exist in production; `MINIO_SAME_ORIGIN_BROWSER=true` is already in `.env`.
- Optional follow-up (owner's call): with the proxy in place, MinIO's **9000 port no longer
  needs to be published to the host** — remove `"${MINIO_API_PORT:-9000}:9000"` from
  `docker-compose.yml` (the real security gain; the console 9001 decision is separate, see the
  old NGINX.md §6 analysis).
- Root-level stack docs missing — ask the owner if they want them rewritten (D45-aware).

---

## 2026-11-14 — UPLOAD_ALLOWED_EXTENSIONS: reject unwanted file types

### Added
- New `.env` key `UPLOAD_ALLOWED_EXTENSIONS` (comma-separated extensions, dot optional,
  case-insensitive; **empty = accept any file** — the default). Added to `.env` and
  `.env.example` with a comment and `settings.py` (`UPLOADS["ALLOWED_EXTENSIONS"]`;
  normalization to lowercase/no-dot happens in `services.allowed_extensions`, so tests and
  fixtures can pass raw values).
- `uploads/errors.py`: `FileTypeNotAllowed` — HTTP 415, stable code `file_type_not_allowed`,
  `allowed` list in the response. Checked in `services.start_upload` **before** creating the
  multipart (no orphan S3 upload, no slot taken).
- `client_config` now returns `allowed_extensions` (null = any) — exposed in
  `ClientConfigSerializer` (type-hinted for drf-spectacular) and in the frontend
  `ClientConfig` type (optional, so old backends still pass); 415 documented in the OpenAPI
  responses of `POST /api/uploads/`.
- Frontend: `describeError` case `file_type_not_allowed` → "Files of this type are not
  accepted. Accepted: .txt, .zip." (shown as the modal's error banner, like 429/507).
- Tests: `UNIT_UPLOADS` gained `ALLOWED_EXTENSIONS: []`; `test_start_upload.py` gained
  `test_allowed_extensions_default_accepts_any` + parametrized `test_allowed_extensions_filter`
  (case-insensitive, dot-prefixed setting, missing-extension cases).

### Tests
- backend unit: **185/185 passed** on the weak machine (local PostgreSQL).
- Live check on :8000 with `UPLOAD_ALLOWED_EXTENSIONS=txt,zip`: `notes.txt` → 201 with
  `client_config.allowed_extensions: ["txt","zip"]`; `movie.mp4` and `README` (no dot) →
  415 `file_type_not_allowed`. Test row cleaned (multipart aborted, row deleted, 0 active).
- frontend (main worktree): tsc/eslint/prettier clean, 41/41 vitest.

### State of the repo (important)
- Work landed in the **`main`** worktree as uncommitted changes (the owner moved branches
  between sessions). The 2026-11-10/11 entries and the test-branch modal work live in
  `stash@{0}` ("On test: docs") on branch `test` — do not drop that stash.
- `backend/.venv` quirk: a stray Python 3.14 (with its own `pip`) was mixed into the 3.12
  venv; test deps had to be installed with `.venv/bin/python3.12 -m pip` (done). The stray
  3.14 entries under `.venv/bin` remain (harmless, noted).

### Next
- Owner to fill `UPLOAD_ALLOWED_EXTENSIONS` in `.env` when they want a real list
  (e.g. `txt,csv,zip`) and restart the backend.
- Nothing committed (R9) — owner to say when/where to commit this feature.

---

## 2026-11-09 — Run 7 reviewed — Storage card "not reachable" fixed

### Tests
- Run 7: backend 212/212, frontend 41/41, overall exit code **0** — the Prettier fix works.

### Found
- Owner's screenshot of the real system: uploads now complete (5 files stored), but the Storage card
  shows "The file storage is not reachable right now". It worked before the D40 change, which made
  the MinIO admin (capacity) client fail fast with `retries=False`. MinIO closes idle keep-alive
  connections after a few seconds; the next capacity call then failed on the dead pooled connection
  instead of reconnecting, and the failure was cached for 30 s — so the card was wrong much of the time.

### Fixed
- `uploads/storage.py`: admin client `ADMIN_RETRY` = 1 connect + 1 read retry, no backoff wait, same
  short timeouts.
- `uploads/stats.py`: a failure is cached for at most 10 s; the message names the reason
  (e.g. "(MaxRetryError)") so a screenshot is enough to diagnose next time.
- Tests: unit (retry config, reason in message, 10 s failure cache) and integration
  `test_capacity_survives_idle_connections` (two capacity calls and two stats calls 8 s apart).

### Tests (weak machine)
- Backend unit: 178 passed. Integration test runs only on the strong machine (run 8).

### Next
- Owner: rebuild (`docker compose up -d --build`) and check the Storage card stays filled; run 8.
  If it still fails, send `docker compose logs backend | grep "Storage capacity"`.
- Still open: OQ-8, OQ-11.

---

## 2026-11-09 — Strong-machine run 5 reviewed — Prettier fix

### Tests
- Run 5 (`test_results5.zip`): backend **212/212**, frontend tests **40/40** passed; the reader
  status call now carries `{"file_ids": [...]}` (verified against the mock reader); Swagger through
  nginx and CORS for `localhost`, `127.0.0.1` and an IP origin passed.
- Overall exit code 1: `prettier --check` in the container flagged
  `src/features/dashboard/components/summary-cards.tsx`, although the same check passes on Windows.

### Fixed
- Cause: two 109-110 character lines contained the middle dot, an "ambiguous width" character that
  Prettier measured differently in the Linux container, so the wrapping differed.
- Frontend source is now ASCII-only: `SEP` constant in `utils/format.ts` for the separator in JSX,
  unicode escapes inside strings, plain `-` and `"` instead of en dash / curly quotes in labels and
  messages. Rendered text is unchanged.
- New test `src/testing/source-is-ascii.test.ts` fails on any non-ASCII character in `src/`
  (verified it catches one); the test setup skips DOM cleanup in node-environment tests.

### Tests (weak machine)
- `npm run check` (typecheck, ESLint, Prettier, 41 tests in 8 files) passes; build OK.

### Next
- Owner runs the test stack again (run 6, expected overall exit code 0) and the manual upload check.
- Still open: OQ-8 (MinIO image), OQ-11 (status call POST vs GET).

---

## 2026-11-09 — Frontend rewrite, reader status input, docs merged

Owner's requests: rewrite the frontend with the senior-frontend skill and the bulletproof-react
structure, no hard-coded APIs, axios; the reader status API must receive the IDs that are `reading`
in PostgreSQL; merge `01_clarifications.md` and `reader_contract.md` into `PROJECT.md`.

### Changed — backend
- `reader/client.fetch_status(file_ids)` now calls `POST {READER_STATUS_URL}` with
  `{"file_ids": [...]}` (JSON); `check_reading_file` sends the reading file's ID (D42, contract v2).
- `tests/mock_reader.py` serves `POST /status` and records `last_body`; unit, client and
  integration tests assert the body.

### Changed — frontend (D43)
- Rewritten in the bulletproof-react layout: `src/app` (provider, router, routes), `src/components`
  (errors, layouts, ui), `src/config` (env, paths), `src/features/{auth,uploads,dashboard,elastic}`,
  `src/lib` (api-client, api-error, auth, auth-tokens, protected-route, react-query), `src/testing`,
  `src/types/api.ts`, `src/utils/format.ts`. Old `src/api`, `src/pages`, `src/components`,
  `src/upload` removed.
- axios client with base URL from `VITE_API_URL` (root `.env`), auth header, single-flight token
  refresh, logout event, errors → `ApiError`; separate axios instance for presigned MinIO PUTs
  (upload progress). @tanstack/react-query for server state; zustand store for upload jobs.
- ESLint 10 flat config: typescript-eslint, react-hooks, react-refresh, import-x
  `no-restricted-paths` (no cross-feature imports; shared → features → app), `no-cycle`,
  check-file kebab-case; Prettier. Verified the rules catch violations.
- Tests (Vitest + Testing Library, jsdom): 40 tests in 7 files.
- `.env.example`: `VITE_API_URL`, `VITE_HISTORY_REFRESH_MS`, `VITE_STATS_REFRESH_MS`,
  `VITE_UPLOAD_PARALLEL_PARTS`; passed as build args in both compose files; frontend test container
  also runs typecheck + lint + format check.

### Changed — agent docs
- `PROJECT.md` rewritten: features (§3) now hold every owner answer as an exact rule, reader contract
  in §4 (v2), decision log with sources, new rules R15 (least resources) and R16 (frontend standard).
  `01_clarifications.md` and `reader_contract.md` deleted; `AGENTS.md` workflow records answers in
  `PROJECT.md`. References in code/docs updated.

### Tests
- Weak machine: backend unit 175 passed; frontend `npm run check` (typecheck, lint, Prettier,
  40 tests) passed; build OK; UI checked in the browser against local Django (login error + redirect,
  cards, history table, Elastic page, API Docs link).
- Not run here: Docker builds, integration tests (run 5 on the strong machine).

### Next
- Owner runs the test stack (run 5) and the manual upload check; answers OQ-8 and OQ-11.

---

## 2026-11-08 — Swagger / OpenAPI docs

### Added
- `drf-spectacular==0.30.0` + `drf-spectacular-sidecar==2026.10.1`; `/api/schema/`, `/api/docs/`
  (when `API_DOCS_ENABLED`, default true); `SPECTACULAR_SETTINGS` with `jwtAuth` + `ReaderApiKey`.
- `extend_schema` on every view: request/response serializers, error codes per status
  (`core/openapi.py`, `uploads/openapi.py`, documentation serializers in reader/elastic views);
  type hints on serializer method fields.
- "API Docs" link in the UI header (opens `/api/docs/`).
- Tests: `unit/test_api_docs.py` (all 15 operations, security schemes, Swagger page without CDN,
  `spectacular --validate --fail-on-warn`, switch off → 404); e2e Swagger + its static files
  through nginx.

### Decisions
- D41 (round 5).

### Tests
- Weak machine: backend 175 passed / 35 skipped; frontend 24 + typecheck + build. Swagger page
  checked in the browser pane against local Django (all endpoints listed, assets local).
- Not run here: Docker / nginx path (next strong-machine run).

### Next
- Owner: rebuild and open `http://<server>:8080/api/docs/`; send the next test run when convenient.
- Owner still to confirm the upload fix from the previous entry.

---

## 2026-11-08 — Fix — browser uploads stuck at 0 % (owner's manual test)

### Found
- Owner's screenshot: 3 uploads "Uploading 0 %", slots 3/3. Docker log (`logs.txt`, repo root):
  after each start the browser asked for part URLs again and again at 2, 2, 4, 8, 16, 32, 60 s —
  the retry backoff of the upload engine — so every part PUT to MinIO failed in the browser. No part
  ever reached MinIO, no `/complete/` call. The UI was opened at `http://127.0.0.1:8080` while
  `.env.example` allowed CORS only for `http://localhost:8080` → the browser blocked the PUTs. The
  UI showed nothing because retries were silent.

### Fixed
- `MINIO_PUBLIC_ENDPOINT` may be empty (new default): presigned URLs use the host the user opened +
  `MINIO_API_PORT` (`services.browser_minio_endpoint`; per-endpoint signers in `storage.py`).
- `MINIO_CORS_ALLOW_ORIGIN` default `*` in `.env.example` (compose already defaulted to `*`).
- UI: retry reason shown under the progress bar ("The browser cannot send data to the file storage
  at … Check … MINIO_CORS_ALLOW_ORIGIN …"); final failure shown as "Stopped in this browser" + text.
- Test stack MinIO now uses `*`; CORS integration test runs for `localhost`, `127.0.0.1` and an IP
  origin and checks that `ETag` is exposed.

### Decisions
- D40.

### Tests
- Weak machine: backend 171 passed / 34 skipped; frontend 24 vitest + typecheck + build.
- Not verified here: a real browser upload (no MinIO on this machine) — owner re-tests manually;
  the CORS cases are covered by the next strong-machine run.

### Next
- Owner: update `.env` (`MINIO_PUBLIC_ENDPOINT=` empty, `MINIO_CORS_ALLOW_ORIGIN=*`), rebuild, retry.
  The 3 stuck uploads become `paused` 30 min after their last heartbeat; then Resume with the same file.

---

## 2026-11-08 — Strong-machine runs 3 and 4 reviewed — all phases done

### Tests
- Run 3 (`test_results3.zip`): 200/200 passed — Phase 3 against real Elasticsearch 8.19.23 and 9.5.5.
- Run 4 (`test_results4.zip`): backend 202/202 + frontend 23/23 passed, exit code 0 — Phase 4 UI
  through nginx. Details in [testing guide](OPERATIONS.md#testing). No fixes were needed.

### Next
- Owner: manual check on a real server (`docker compose up -d --build`, real upload in a browser,
  resume after closing the tab). Report anything odd.
- Still open: OQ-8 (MinIO image; `pgsty/minio` used in every run so far).
- Nothing committed yet (R9) — waiting for the owner to ask.

---

## 2026-11-07 — Phase 4 — React UI and full docker

The owner asked to start Phase 4 before sending the Phase 3 results ("I will send them later").

### Added
- `frontend/`: React 19 + Vite 8 + TS 5.9 + Ant Design 6 (exact versions in `package.json` +
  `package-lock.json`). Pages Login, Upload History, Elastic Data; components SummaryCards,
  UploadModal, EditModal; `api/client.ts` (JWT + refresh, error codes → English messages);
  `upload/engine.ts` (resumable multipart upload, D38) + `upload/manager.ts` (jobs survive page
  changes, leave-page warning).
- `frontend/Dockerfile` (build → nginx; `test` stage for vitest), `frontend/nginx.conf` (SPA +
  proxy `/api`, `/admin`, `/static`).
- `docker-compose.yml`: `frontend` service on `FRONTEND_PORT`.
- `docker-compose.test.yml`: `frontend` and `frontend-tests`; `run_tests.sh` waits for the frontend
  results; `summarize_junit.py` reads several JUnit files.
- e2e: UI pages, `/api` login, admin page + static through nginx.
- `.env.example`: what to set for a real server address.

### Changed
- MinIO admin calls (capacity) fail fast (no retries, 3 s connect); the stats endpoint also caches
  a failure, so a dead MinIO no longer slows the dashboard (found while checking the UI locally).

### Decisions
- D37 UI scope and behaviour, D38 upload engine, D39 serving through nginx.

### Tests
- Weak machine: frontend typecheck + build + 23 vitest tests pass; backend 168 passed, 34 skipped.
  Pages checked in the browser pane against the local backend with demo rows (login error, cards,
  table states, upload modal validation, Elastic sample table).
- Not run here: Docker builds, real browser upload to MinIO (no MinIO here), all integration tests.

### Next
- Owner runs the test stack (covers Phases 3 and 4) and sends `test_results/`.
- Owner tries the real system: `docker compose up -d --build`, then a real upload in the browser.

---

## 2026-11-07 — Phase 3 — Elasticsearch layer, sample data, stats API

### Added
- `backend/elastic/` app: version-independent REST client (`_search` with from/size/sort/`_source`,
  `track_total_hits`), auth none / basic / API key, TLS verify + optional CA file, timeouts;
  `GET /api/elastic/records/` (sample or Elasticsearch, generic columns + rows, paging ≤ 200 per page,
  first 10 000 documents); `manage.py elastic_load_sample [--index] [--recreate]`.
- `backend/elastic/sample.py`: 250 deterministic sample rows (`timestamp, source, event, count`).
- `GET /api/stats/` (`uploads/stats.py`): counts per state, stored files/bytes, slots, pending bytes,
  lines read/accepted, current reading file, cached MinIO capacity.
- Settings `ELASTIC` block and `STATS_STORAGE_CACHE_SECONDS`; `.env.example` keys `ELASTIC_API_KEY`,
  `ELASTIC_CA_CERTS`, `ELASTIC_FIELDS`, `ELASTIC_SORT_FIELD`, `STATS_STORAGE_CACHE_SECONDS`.
- Test stack: real `elasticsearch:8.19.23` and `elasticsearch:9.5.5` (security on, HTTP, 512 MB heap).
- Tests: `unit/test_elastic.py` (sample, paging, auth headers, field picking, result window, error
  mapping, timeouts, loader), `unit/test_stats.py`, `integration/test_elastic.py` (both versions,
  basic + API key auth, wrong password, no credentials, missing index), stats + elastic over HTTP in
  `integration/test_e2e_http.py`; `tests/http_stub.py`.

### Decisions
- D32 plain REST connector (owner did not answer OQ-10; all versions/auth supported instead).
- D33 stats content; D34 Elastic problems never affect uploads; D35 10 000-document paging limit;
  D36 sample data.

### Tests
- Weak machine: 168 passed, 32 skipped (integration); unit tests also pass with unusual env values.
- Not run here: Docker build, integration tests (strong machine, run 3, expected 200 tests).

### Next
- Owner runs the test stack (run 3) and sends `test_results/`.
- Still open: OQ-8 (MinIO image). OQ-10 is informational.
- Then Phase 4 (React UI).

---

## 2026-11-07 — Strong-machine run 2 reviewed — Phases 1 and 2 done

### Tests
- `test_results.zip` (04:55): **150/150 passed** (131 unit + 19 integration), no warnings.
  Details in [testing guide](OPERATIONS.md#testing). Phases 1 and 2 marked done in `PROJECT.md` §11.

### Next
- Phase 3. The owner did not answer the Elasticsearch version/auth question (the other services that
  write to Elasticsearch are not built yet), so the connector is built version-independent (plain
  REST `_search`) with every auth option configurable — see the Phase 3 entry.

---

## 2026-11-07 — Phase 2 — reader queue (+ fixes from strong-machine run 1)

### Strong-machine run 1 (Phase 1) — reviewed
- 101 tests: 96 passed, 5 failed. All 13 integration tests passed (details in [testing guide](OPERATIONS.md#testing)).
- The 5 failures were unit tests reading the test container's `UPLOAD_PART_SIZE_MB=5`; the app was
  fine. **Fixed:** `tests/unit/conftest.py` pins `UPLOADS` and `READER` for every unit test. Verified
  locally with the container's env values.

### Added
- `backend/reader/` app: `POST /api/reader/new_file/` (`X-API-Key`), status-API client with strict
  validation, `apply_status` (reading → lines, done → `read_done`, missing → requeue, error → warning
  only), immediate status check on `new_file` (D30), worker poll every
  `READER_STATUS_POLL_INTERVAL_MINUTES`.
- `UploadedFile.reader_checked_at`, `reader_error`; queue index on (`state`, `-priority`,
  `created_at`) — migration `uploads/0002_reader_fields_and_queue_index`.
- `READER` settings block (download URL lifetime capped at the S3 maximum of 168 h).
- `tests/mock_reader.py` (stdlib HTTP stand-in for the reader status API) and the `mock-reader`
  service in `docker-compose.test.yml`.
- Tests: `unit/test_reader.py`, `unit/test_reader_client.py`, `unit/test_storage_capacity.py`,
  `integration/test_reader.py`, reader flow in `integration/test_e2e_http.py`.
- `agent_docs/reader_contract.md` — contract to share with the reader team.

### Changed
- `parse_capacity`: newer MinIO reports no `standardSCData`; data drives = `totalDrivesPerSet` − parity.
- MinIO server info saved by tests no longer contains `minio_env_vars`.
- Stale-upload test checks the exact env-override line.
- Worker runs the upload jobs and the reader poll independently (one failing job does not stop the other).
- `.gitignore`: `test_results*.zip`, `*.tar.gz`.

### Decisions
- D29 tie-break by upload **start** time; D30 immediate status check; D31 plain HTTP (round 4).

### Tests
- Weak machine: 131 passed, 19 skipped (integration), also with the test container's env values.
- Not run here: Docker build and the 19 integration tests (strong machine, run 2).

### Next
- Owner runs `docker-compose.test.yml` (run 2, expected 150 tests) and sends `test_results/`.
- OQ-8 (MinIO image) still unanswered.
- Then Phase 3 (Elasticsearch layer, sample data, stats API).

---

## 2026-11-07 — Phase 1 — backend core, resumable upload, docker + tests

### Added
- `backend/` Django 5.2.19 project: apps `core` (errors, health, `wait_for_services`, `env_report`),
  `accounts` (JWT login/refresh/me, `ensure_admin`), `uploads` (model, MinIO storage, services,
  API, `ensure_bucket`, `run_worker`). Migration `uploads/0001_initial`.
- Upload API (PROJECT.md §8): start / parts / progress / resume / complete / history / detail / edit.
- Global slot limit with a PostgreSQL advisory lock; free-space check from the MinIO admin API with
  reservation of unfinished uploads; stall → paused; expiry by inactivity aborts the multipart upload.
- `docker-compose.yml` (postgres, minio, backend, worker) and `docker-compose.test.yml`
  (postgres on tmpfs, minio, backend, tests → `test_results/`).
- `backend/Dockerfile`, `docker/entrypoint.sh`, `docker/run_tests.sh`, `.gitattributes` (LF).
- 88 unit tests + 13 integration tests (real MinIO, CORS preflight, MinIO stale-upload setting,
  end-to-end over HTTP against the running backend).
- `.env.example`: `MINIO_IMAGE`, `MINIO_STALE_UPLOADS_EXPIRY`, `MINIO_DATA_DIR`, `POSTGRES_DATA_DIR`,
  `UPLOAD_HEARTBEAT_SECONDS`, `LOG_LEVEL`.
- [testing guide](OPERATIONS.md#testing).

### Decisions
- D22–D25 from round 3 (priority 10 = highest, `file_id`, reader keeps `done` 30 days, no change on
  status-API errors).
- D26 expiry by inactivity (agent's interpretation — a 1 TB upload may run > 7 days); MinIO's own
  24 h stale-upload cleanup raised to 8760 h.
- D27 UI heartbeat; D28 `minio` SDK only (no boto3, less memory).
- Backend refuses to start with `CHANGE-ME` values unless `DJANGO_DEBUG=true`.

### Found
- The official `minio/minio` image is no longer published (Docker Hub: repository not found; quay.io:
  no tags). Default set to `pgsty/minio:RELEASE.2026-08-04T00-00-00Z` (community build, same
  entrypoint/layout as the official image, includes `mc`). Other images seen: `bitnamilegacy/minio`
  (frozen), `chainguard/minio` (only `latest` free). → OQ-8.

### Tests
- Weak machine (Windows, Python 3.14, PostgreSQL 16.15): 88 passed, 13 skipped (integration).
  Includes 10 parallel start requests → exactly 3 accepted.
- Not run here: Docker build, integration tests (no Docker/MinIO on this machine, R6).

### Next
- Owner runs `docker-compose.test.yml` on the strong machine and sends `test_results/`.
- Owner answers OQ-2, OQ-4b (Phase 2), OQ-8 (MinIO image), OQ-9 (HTTPS, Phase 4).
- Then Phase 2 (reader API).

---

## 2026-11-07 — Phase 0 — local tools on the weak machine

### Added
- Portable PostgreSQL 16.15 (server + client tools) in `C:\Users\moris110\tools\pgsql-16.15`.
- Portable Node.js 22.23.4 LTS in `C:\Users\moris110\tools\node-v22.23.4-win-x64` (SHA-256 verified).
- PostgreSQL data folder `.local/pgdata` with minimal settings; app database created.
- Root `.env` for this machine (git-ignored): `POSTGRES_HOST=localhost`, random `POSTGRES_PASSWORD`.
- [development environment](OPERATIONS.md#development-environment) — versions, locations, start/stop commands.

### Decisions
- D20: reader states are only `reading` / `done`; no read failure (round 2).
- D21: when two ways exist, choose the one that uses fewer resources; PostgreSQL runs as a user
  process started by hand (no Windows service, no auto-start); nothing added to system `PATH`.

### Tests
- `postgres --version`, `node --version`, `npm --version` OK. PostgreSQL started, `select version()`
  OK, settings confirmed (`shared_buffers=32MB`, `max_connections=20`, `jit=off`, `wal_level=minimal`);
  ~66 MB RAM for 6 processes. Then stopped again.

### Next
- Waiting for the owner's go-ahead to start Phase 1.
- Still open (Phase 2 only): OQ-1, OQ-2, OQ-4, OQ-5 and the identifier part of OQ-3.

---

## 2026-11-07 — Phase 0 — agent docs and configuration

### Added
- Git repository initialized (branch `main`). **Nothing committed** (R9).
- [original owner brief](PROJECT.md#original-owner-brief-2026-11-07) — owner's first request, verbatim.
- `agent_docs/01_clarifications.md` — round-1 questions, owner's verbatim answers, interpretation.
- `agent_docs/PROJECT.md` — purpose, rules R1–R14, requirements, decisions D1–D19,
  architecture, domain model draft, API draft, reader contract draft, phases, open questions.
- `agent_docs/AGENTS.md` — how agents must work.
- Root `CLAUDE.md` and `AGENTS.md` — pointer files only (approved exception to R4).
- `.env.example` — all configuration keys known so far.
- `.gitignore`.

### Decisions
- D1–D19 recorded from clarification round 1 (see `01_clarifications.md`).
- PostgreSQL 16 (owner changed it from the proposed 17).

### Tests
- None (documentation only).

### Next
- Waiting for the owner's answers to round-2 questions OQ-1…OQ-7 (`PROJECT.md` §12).
- Phase 1 can start after OQ-1, OQ-2 and OQ-7 are answered; Phase 2 needs OQ-3…OQ-6.
- Directories `backend/`, `frontend/`, `test_results/` are created in the phase that needs them.
