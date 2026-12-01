# Operations

- [Development environment](#development-environment)
- [Testing](#testing)
- [Change log](CHANGE-LOG.md)

## Development environment

### Full Docker stack on Ubuntu

Keep `.env.docker` private and set its permissions to `600` on Ubuntu. It uses fresh-install credentials
and Docker-network addresses. For an existing deployment restore its database and MinIO credentials
and Django secret before starting. Set the actual browser host and origins, plus the Reader status
URL reachable from the containers. If Reader runs outside the stack, set `MINIO_PUBLIC_ENDPOINT`
to an address it can reach and verify that both services use the same Reader API key.

```bash
docker compose --env-file .env.docker config --quiet
make up-build
docker compose --env-file .env.docker ps
```

Production Compose keeps PostgreSQL inside its container network. Use the native PostgreSQL
service on port 5432 for testing on the Windows development machine.

### Visible Windows terminals (2026-11-20)

From the repository root in Command Prompt, run each service in a separate window:

```bat
.local\manual-review/run.cmd storage
.local\manual-review/run.cmd backend
.local\manual-review/run.cmd worker
.local\manual-review/run.cmd frontend
```

These local launchers read the root `.env` without writing it. The UI is at http://127.0.0.1:8081/
because Reader occupies port 8080. Django runs on 8000 and storage on 9000
(console 9001). Native PostgreSQL stays on 5432. Ctrl+C stops the selected service.
The frontend serves the existing production build, so source edits require rebuilding.



### Reader connection (2026-11-20)

The local Reader status endpoint is `http://172.18.0.1:8080/status`.
Reader occupies port 8080. Uploader's local preview uses port 8081. The Reader key is configured in `.env` and `.env.local`.
Status polling sends the exact MinIO object keys previously handed to Reader as `file_id`.

### Current PostgreSQL (2026-11-20)

Use the installed native PostgreSQL 18 service at 127.0.0.1:5432.
The preview database is `uploader_manual_review`; credentials are in the root
`.env` and `.env.local`. The previous preview database was restored with matching
row counts across all 14 tables. Its portable PostgreSQL instance is stopped.
The owner requires using the existing service to conserve memory.
Do not install or start another PostgreSQL instance on this machine.


The current Windows development machine may run PostgreSQL, MinIO, Elasticsearch and
end-to-end tests (R6–R8). Check installed tools and available RAM on this host before
using the setup below.

Record host available memory before starting services, sample it during the test, and
stop test services afterward. On Windows use Task Manager or
`Get-Counter '\Memory\Available MBytes'` when performance counters are available.
On Ubuntu use `free -m`. With Docker running, use `docker stats --no-stream` to see
which containers are using memory. If memory pressure builds, stop the test stack and
run smaller suites separately.

Production runs on Ubuntu 24.04. Check case-sensitive paths and imports, use portable
path handling, and verify LF line endings and executable permissions for Linux scripts.

### Engine-backed Offline Technology catalog

For local manual integration, run one instance of each service. Open the Uploader browser entry
point at `http://127.0.0.1:8080`. Uploader listens on `127.0.0.1:8000` and Engine on
`127.0.0.2:8000`, so both backends use their default port. Both use the installed PostgreSQL
service and the `uploader_manual_review` database. Uploader uses the `public` schema and Engine
uses the `engine` schema. Set Engine's database connection option to `-csearch_path=engine`.

Leave `ALLOW_TEST_FIXTURES=false` for manual runs. Automated tests may enable fixture data in
their isolated test environment.

Set `ENGINE_BASE_URL` to Engine's origin (omit `/api`) and `ENGINE_API_KEY` to a key
configured in Engine's `API_KEYS`. Set these in the Uploader root `.env` for native runs or
`.env.docker` for Compose. Restart the Uploader backend after changing the settings. The service key
is used only by the backend. `ENGINE_TIMEOUT_SECONDS` sets the timeout for individual calls.

The existing Uploader catalog endpoints require administrator JWTs. They return HTTP 503 when
Engine is unconfigured or unavailable. For the catalog HTTP smoke test, configure Uploader against
a disposable Engine database before setting `E2E_ENGINE_CATALOG=1` for the test runner.

### Local verification setup (2026-11-17)

The user-management verification used a workspace-local Python virtual environment
(`.local/verification`), npm (`.local/npm`) and PostgreSQL 16 (`.local/pg-verification`).
The isolated test database listened on loopback port 55439 with 32 MiB of shared buffers.
Backend tests and a Chrome smoke run used a real database. The MinIO abort test in
the unit suite used the project's storage fake. The Docker integration suite can
exercise real multipart aborts on a Compose host.

### Historical Windows setup (2026-11-07)

The following inventory and machine-specific paths describe the previous setup.

Machine: Windows Server 2022, 4 vCPU, 7.8 GB RAM. Disk C: had ~13 GB free on 2026-11-07.
This setup used minimal PostgreSQL and ran without Elasticsearch or MinIO.

### Installed tools (2026-11-07)

| Tool | Version | Location | Source |
|------|---------|----------|--------|
| Git | 2.55.0 | system | already installed |
| Python | 3.14.10 | `C:\Program Files\Python314` | already installed |
| PostgreSQL | 16.15 (server + client tools only) | `C:\Users\moris110\tools\pgsql-16.15` | `get.enterprisedb.com/postgresql/postgresql-16.15-1-windows-x64-binaries.zip` (pgAdmin, StackBuilder, docs and headers not extracted) |
| Node.js | 22.23.4 LTS (npm 10.9.9) | `C:\Users\moris110\tools\node-v22.23.4-win-x64` | `nodejs.org/dist/v22.23.4/node-v22.23.4-win-x64.zip` (SHA-256 checked) |

Not installed on purpose: Docker, MinIO, Elasticsearch (R6). No Windows service and no
auto-start: nothing runs until it is started by hand. Nothing was added to the system `PATH`.
The downloaded zip files were deleted after extraction.

### PostgreSQL

- Data folder: `<repo>\.local\pgdata` (git-ignored). Log: `<repo>\.local\postgres.log`.
- Listens on `localhost:5432` only. Auth: scram-sha-256.
- Bootstrap superuser = `POSTGRES_USER` from `.env` (same as the Docker image does); database
  `POSTGRES_DB` created. Password is only in the root `.env` (git-ignored).
- Minimal settings appended to `.local\pgdata\postgresql.conf`: `max_connections=20`,
  `shared_buffers=32MB`, `work_mem=2MB`, `maintenance_work_mem=16MB`, `wal_level=minimal`,
  no parallel workers, `autovacuum_max_workers=1`, `jit=off`. Measured: 6 processes, ~66 MB RAM total.
- Locale: `--no-locale`, encoding UTF8 (Docker image uses `en_US.utf8`; text sort order may differ).

Start / status / stop (PowerShell, from the repo root):

```powershell
& "C:\Users\moris110\tools\pgsql-16.15\bin\pg_ctl.exe" -D .local\pgdata -l .local\postgres.log -w start
& "C:\Users\moris110\tools\pgsql-16.15\bin\pg_ctl.exe" -D .local\pgdata status
& "C:\Users\moris110\tools\pgsql-16.15\bin\pg_ctl.exe" -D .local\pgdata -w stop
```

Stop PostgreSQL when you are done with it (least resources). It is stopped by default.

### Node.js

Not on `PATH`. Put it on `PATH` for the current shell only:

```powershell
$env:PATH = "C:\Users\moris110\tools\node-v22.23.4-win-x64;$env:PATH"
node --version
```

### Python venv

`.local\venv` (Python 3.14.10) with `backend/requirements.txt` + `backend/requirements-test.txt`
(gunicorn is not installed here — Linux only; `pyyaml` is installed only to validate compose files).
How to run the tests: [testing guide](#testing).

### Frontend on this machine

`frontend/node_modules` is installed (`npm install`). Only ~0.7 GB RAM is free while PostgreSQL,
Django and a browser run, so:
- `vite build` may crash with "out of memory" → run it as `RAYON_NUM_THREADS=1 npx vite build`.
- `vite` dev mode (dependency optimizer) runs out of memory → check pages with the production build
  instead: `vite preview` (proxies `/api` to Django on `localhost:8000`). The agent's browser-pane
  config for this lives in `.claude/launch.json` (git-ignored).

### `.env` on this machine

The root `.env` is generated from `.env.example`: `POSTGRES_HOST=localhost` and random local values
for every `CHANGE-ME` key (Django secret, PostgreSQL, admin, MinIO, reader key). No MinIO runs here,
so anything that needs MinIO only works in unit tests (fake storage).


### Login troubleshooting (2026-11-20)

The visible launcher uses the root `.env` consistently. Starting services reads
configuration and does not rewrite env files or reset account passwords.
`ADMIN_PASSWORD` is used when initially provisioning an account. Later password
changes are stored as hashes in PostgreSQL. The configured `admin` account was
created with a temporary password and requires changing it at first login.

### Local multipart expiry (2026-11-21)

The native object store uses the same multipart expiry as the Compose deployment. The local
`.local/manual-review/run-service.py` storage launcher maps `MINIO_STALE_UPLOADS_EXPIRY`
from the root configuration to the server's `MINIO_API_STALE_UPLOADS_EXPIRY` environment
variable. The server's persisted `api stale_uploads_expiry` was also set to `8760h`.
The MinIO admin API confirmed live application of that setting, so existing uploads could continue.

### Reader polling diagnostics (2026-11-21)

Root `.env` currently sets a 5-minute Reader status interval and 60-second worker tick.
The worker polls only while a row is `reading`. It measures the interval from the
last check, including checks triggered immediately by `new_file`. Thus frequent
Reader requests can satisfy status updates without a scheduled call becoming due.
Files that finish before the interval need no scheduled check.

`run_worker` logs the loaded cadence at startup. `reader.services` logs each call's
trigger (`scheduled`, `new_file`, or manual) and outcome. DEBUG additionally logs
idle/waiting decisions. The existing visible terminals do not reload Python code;
restart backend and worker after code/config edits. Restarting never rewrites `.env`.

Opening/reloading Upload History also triggers one immediate status check through
`POST /api/uploads/refresh-reader-status/`, logged as `trigger=page_refresh`. The
response is followed by a table/summary refetch. Background UI polling does not
call this endpoint. The check uses the same visibility and account gates as uploads.

---

## Testing

Two kinds of tests (all under `backend/tests/`, pytest + pytest-django, real PostgreSQL always):

| Kind | Folder | Needs | Where it runs |
|------|--------|-------|---------------|
| Unit | `tests/unit/` | PostgreSQL only; MinIO replaced by `tests/fakes.py`; reader status API stubbed or served by `tests/mock_reader.py` in a thread; Elasticsearch answered by `tests/http_stub.py` (recording HTTP stub) | any development or test host with PostgreSQL |
| Integration | `tests/integration/` (marker `integration`) | real MinIO + `mock-reader` + real Elasticsearch **8.19.23 and 9.5.5** (security on, plain HTTP) + the running backend container | local or alternate Docker test host (`RUN_INTEGRATION_TESTS=1`) |

Integration tests are skipped automatically unless `RUN_INTEGRATION_TESTS=1`.

Frontend: `frontend/src/**/*.test.{ts,tsx}` (Vitest, jsdom, Testing Library; setup in
`src/testing/setup-tests.ts`, providers in `src/testing/test-utils.tsx`): upload engine, axios client
(token, refresh, logout, error codes), login form, upload modal, summary cards, Elastic table, formatting.
Locally: `npm run check` in `frontend/` (Node on PATH, see [development environment](#development-environment)). In the test stack the
`frontend-tests` container runs typecheck + ESLint + Prettier (`frontend/static_checks.txt`) and Vitest
(`frontend/junit.xml`), writes `frontend/exit_code.txt` and idles; the `tests` container waits for it
and puts both results in `summary.txt`.
The e2e tests also load the UI and call `/api` and `/admin` through nginx (`frontend` container).

Unit tests pin their own `UPLOADS` / `READER` settings (`tests/unit/conftest.py`), so environment
values (e.g. the test container's `UPLOAD_PART_SIZE_MB=5`) cannot change their results. Lesson from
run 1: never let a unit test depend on `.env` / container settings.

`tests/mock_reader.py` stands in for the reader's status API (contract: `PROJECT.md` §4.2; it records the request body as `last_body`):
`POST /status` accepts the list of object keys and answers as configured; `POST /_control` sets `files`, `status_code`, `raw`, `delay`
(or `reset`); `GET /_control` shows the config plus `calls` and `last_api_key`.

### Coverage audit, 2026-11-21

The baseline on `develop` had 213 passing backend unit/database tests and 67 frontend tests. The expanded suites have 264 and 89 respectively. Two additional real-service integration cases exercise account deletion with actual multipart data and CSV import followed by CRUD over HTTP.

| Area | Baseline and gap | Additional verification |
|------|------------------|-------------------------|
| Accounts and session handling | JWT lifecycle and lockout already had API coverage. Django admin sessions and the routed forms had little direct coverage. | Shared admin/API lockout, reactivation with a stale admin session, failed password changes, self-removal protection, directory filtering, simultaneous token renewal, forced change and logout, profile email recovery, and returning to a filtered page after login. |
| Admin UI | The removal preview and confirmation race were covered on the server. | Provisioning and closing temporary credentials, reactivation, both removal actions after a conflict, and a failed preview followed by a successful retry. |
| Uploads and storage | Part planning, parallel slot limits, resumability, and the engine had tests. The SDK adapter and its connection to browser job state had gaps. | Paginated SDK listings, absent versus inaccessible objects, retry after completion failure, truncated objects, presigned hosts, resume with stored parts, browser leave warnings, metadata edit recovery, and real deletion with completed bytes preserved. |
| Reader and dashboard | Scheduling, queue transitions and page entry already had tests. Some older live tests still used a UUID where the Reader expects an object key. | Corrected the live contract assertions, checked status refresh over HTTP, discarded a late result for a completed file, verified ownership of cached dashboard data and table recovery after a failed refresh. |
| Offline technology | CRUD, normalization and import counts were tested mainly at the API. | Data migration from the original schema, competing imports on two database connections, validation across batch boundaries, and UI create, edit, delete, typeahead, filtering, sorting, CSV limits and import statistics. |
| Elasticsearch, startup and shared UI | The connector had HTTP stub and live-version tests. Operational commands and app routing had sparse coverage. | Result-window capping, index errors before bulk loading, configuration parsing, health and readiness failures, bucket bootstrap, worker job isolation, diagnostic output, deep links, menu navigation and component error recovery. |

#### Measurements and reproduction

| Executable coverage | Baseline | Expanded |
|---------------------|---------:|---------:|
| Backend statements | 87.93% | 96.21% |
| Backend branches | 79.06% | 91.87% |
| Frontend lines | 50.00% | 91.18% |
| Frontend branches | 51.57% | 83.63% |

Backend measurements use the seven Django packages below, including migrations. Frontend measurements include all application TypeScript and TSX, omitting test files, test helpers and type declarations. Live-service runs are reported separately so the coverage comparison uses the same suites and source sets.

With the project test dependencies installed, run from `backend/` against the configured PostgreSQL instance:

```shell
python -m coverage run --branch --source=accounts,config,core,elastic,offline_technology,reader,uploads -m pytest -q tests/unit
python -m coverage report -m
```

From `frontend/`, run `npm run test:coverage` for a single-worker run and a per-file report at `test_results/frontend/coverage/coverage-summary.json`. TypeScript, ESLint and Prettier also passed. Browser job tests simulate byte transfer at the HTTP boundary. Real-service tests use presigned HTTP PUTs and verify the stored bytes separately.

#### Integration results and remaining gaps

The initial Windows run used the installed PostgreSQL on port 5432, a disposable database and bucket, a loopback Django WSGI server, and the project's mock Reader. It found a stale multipart expiry of 24 hours. After applying the configured 8,760 hours to the local object store, **all 24 runnable integration checks passed**. Twelve skipped cases require real Elasticsearch 8/9 and three require nginx. The Docker Compose suite below remains the Ubuntu verification path for those checks.

The initial Chrome smoke test found that the login page lost the password-change confirmation during logout. Regression tests now check the visible message after both forced and voluntary changes, including a rejected change followed by a successful retry. Chrome against the rebuilt preview and an isolated Django/PostgreSQL account verified both HTTP 204 responses, the notice on the login page, and removal of access and refresh tokens. Remaining gaps include deployment-specific failures and browser-specific transfer behavior. Large file and time boundaries use small fixtures and simulated sizes or clocks.

### Windows unit tests (historical portable PostgreSQL setup)

```powershell
& "C:\Users\moris110\tools\pgsql-16.15\bin\pg_ctl.exe" -D .local\pgdata -l .local\postgres.log -w start
cd backend
..\.local\venv\Scripts\python.exe -m pytest -q
cd ..
& "C:\Users\moris110\tools\pgsql-16.15\bin\pg_ctl.exe" -D .local\pgdata -w stop
```

The venv is `.local\venv` (Python 3.14, packages from `backend/requirements*.txt`). Stop PostgreSQL afterwards (D21).

### Docker integration and end-to-end tests

1. Check available host RAM and Docker Compose before starting. Monitor RAM during the run as described in [development environment](#development-environment). `.env` is **not**
   needed for tests; if Docker Hub / PyPI are not reachable, create `.env` with only
   `IMAGE_REGISTRY_PREFIX`, `PIP_INDEX_URL` (and `MINIO_IMAGE` if needed).
2. Run:
   ```bash
   docker compose -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from tests
   docker compose -f docker-compose.test.yml down -v
   ```
3. Review the whole `test_results/` folder and record the results. For an owner-run test, ask for the folder.

What the test stack does: PostgreSQL 16 (tmpfs) + MinIO + `mock-reader` + `es8` + `es9` (512 MB heap
each) + the backend container (gunicorn, migrations, first admin, bucket) + a `tests` container that
runs `backend/docker/run_tests.sh`. Needs roughly 3 GB of free RAM.

### Files in `test_results/`

Test runners create this directory when they generate reports. Git ignores the generated output.

| File | Content |
|------|---------|
| `summary.txt` | pass/fail counts, failing tests, `RESULT: PASS/FAIL`, pytest exit code |
| `pytest_output.txt` | full verbose pytest output |
| `junit.xml` | machine-readable results |
| `environment.txt` | Python/Django/package/PostgreSQL/MinIO versions, MinIO capacity, upload settings |
| `worker_once.txt` | one worker round against the migrated DB |
| `wait_for_services.txt` | service start-up wait log |
| `minio_server_info.json`, `minio_capacity.json`, `minio_cors_headers.json`, `minio_api_config.txt` | MinIO diagnostics written by integration tests |
| `elastic_versions.json` | Elasticsearch versions the connector was tested against |
| `frontend/junit.xml`, `frontend/output.txt`, `frontend/static_checks.txt`, `frontend/exit_code.txt` | frontend unit tests (Vitest) and typecheck/lint/format |

### Reviewing a run (agent)

1. Read `summary.txt`, then the failing tests in `pytest_output.txt`.
2. Check `environment.txt` for unexpected versions.
3. Record the run in `CHANGE-LOG.md` (date, phase, counts, fixes) and fix failures.

### Test runs received

| Date | Phase | Result | Notes |
|------|-------|--------|-------|
| 2026-11-07 | 1 | 96/101 passed | Run 1 (`test_results.zip` in the repo root). All 13 integration tests passed: real multipart upload + resume + expiry, slot limit, free-space refusal, CORS (preflight 204, `Access-Control-Allow-Origin` and `ETag` exposed), MinIO stale-upload override (`MINIO_API_STALE_UPLOADS_EXPIRY=8760h` env overrides the stored `24h`), end-to-end over HTTP. Environment: Python 3.12.16, PostgreSQL 16.15 (Alpine), MinIO `pgsty` RELEASE.2026-08-04, single drive 250 GB (204 GB free), `backend` has no `standardSCData` key. **5 unit failures**: they read the container's `UPLOAD_PART_SIZE_MB=5` instead of fixed values → fixed by pinning settings in `tests/unit/conftest.py`; app code was not at fault. |
| 2026-11-07 | 1 + 2 | **150/150 passed** | Run 2 (`test_results.zip`, 04:55). 131 unit + 19 integration, no warnings, `pytest exit code: 0`. Confirms the run-1 fix and Phase 2: real download URL for the reader, reader cycle against the mock status API (409 while reading, done → `read_done`, missing → requeue, HTTP 503 and timeout keep the file reading), full reader flow over HTTP against the running backend. Same environment as run 1. `minio_server_info.json` no longer contains `minio_env_vars`. |
| 2026-11-07 | 1–3 | **200/200 passed** | Run 3 (`test_results3.zip`, Phase 3 package). Connector verified against real Elasticsearch 8.19.23 and 9.5.5: first page, paging, API-key auth, wrong password / no credentials / missing index → 503 with reason. |
| 2026-11-08 | 1–4 | **202/202 backend + 23/23 frontend passed** | Run 4 (`test_results4.zip`, Phase 4 package). Adds UI served by nginx (SPA routes, no-cache), `/api` login and Django admin + static through nginx, vitest results from `frontend-tests`. No warnings, overall exit code 0. Not covered: a real upload from a real browser (manual check by the owner). |
| 2026-11-09 | 4b | **212/212 backend + 40/40 frontend tests passed, overall exit 1** | Run 5 (`test_results5.zip`): frontend rewrite, reader status input, Swagger through nginx and CORS for 3 origins all green. Only `prettier --check` failed, on `summary-cards.tsx`: 109-110 character lines containing the middle dot (an "ambiguous width" character) were measured differently in the Linux container than on Windows. Fixed: frontend source is ASCII-only (`SEP` constant + unicode escapes); `src/testing/source-is-ascii.test.ts` enforces it. Confirm in run 6. |
| 2026-11-09 | 4b | **212/212 backend + 41/41 frontend, overall exit 0** | Run 7 (`tesst_results7.zip` in the parent folder; run 6 was not sent): the Prettier fix is confirmed; everything green. The owner's manual test now uploads files, but the Storage card often said "not reachable": capacity calls had no retry and failed on keep-alive connections MinIO had already closed (regression from the D40 "fail fast" change). Fixed; new tests: `test_capacity_survives_idle_connections` (integration, waits 8 s between calls), retry config and short failure caching (unit). Confirm in run 8. |
