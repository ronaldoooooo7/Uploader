# Testing

Two kinds of tests (all under `backend/tests/`, pytest + pytest-django, real PostgreSQL always):

| Kind | Folder | Needs | Where it runs |
|------|--------|-------|---------------|
| Unit | `tests/unit/` | PostgreSQL only; MinIO replaced by `tests/fakes.py`; reader status API stubbed or served by `tests/mock_reader.py` in a thread; Elasticsearch answered by `tests/http_stub.py` (recording HTTP stub) | any development or test host with PostgreSQL |
| Integration | `tests/integration/` (marker `integration`) | real MinIO + `mock-reader` + real Elasticsearch **8.19.23 and 9.5.5** (security on, plain HTTP) + the running backend container | local or alternate Docker test host (`RUN_INTEGRATION_TESTS=1`) |

Integration tests are skipped automatically unless `RUN_INTEGRATION_TESTS=1`.

Frontend: `frontend/src/**/*.test.{ts,tsx}` (Vitest, jsdom, Testing Library; setup in
`src/testing/setup-tests.ts`, providers in `src/testing/test-utils.tsx`): upload engine, axios client
(token, refresh, logout, error codes), login form, upload modal, summary cards, Elastic table, formatting.
Locally: `npm run check` in `frontend/` (Node on PATH, see `dev_environment.md`). In the test stack the
`frontend-tests` container runs typecheck + ESLint + Prettier (`frontend/static_checks.txt`) and Vitest
(`frontend/junit.xml`), writes `frontend/exit_code.txt` and idles; the `tests` container waits for it
and puts both results in `summary.txt`.
The e2e tests also load the UI and call `/api` and `/admin` through nginx (`frontend` container).

Unit tests pin their own `UPLOADS` / `READER` settings (`tests/unit/conftest.py`), so environment
values (e.g. the test container's `UPLOAD_PART_SIZE_MB=5`) cannot change their results. Lesson from
run 1: never let a unit test depend on `.env` / container settings.

`tests/mock_reader.py` stands in for the reader's status API (contract: `PROJECT.md` §4.2; it records the request body as `last_body`):
`GET /status` answers as configured; `POST /_control` sets `files`, `status_code`, `raw`, `delay`
(or `reset`); `GET /_control` shows the config plus `calls` and `last_api_key`.

## Windows unit tests (historical portable PostgreSQL setup)

```powershell
& "C:\Users\moris110\tools\pgsql-16.15\bin\pg_ctl.exe" -D .local\pgdata -l .local\postgres.log -w start
cd backend
..\.local\venv\Scripts\python.exe -m pytest -q
cd ..
& "C:\Users\moris110\tools\pgsql-16.15\bin\pg_ctl.exe" -D .local\pgdata -w stop
```

The venv is `.local\venv` (Python 3.14, packages from `backend/requirements*.txt`). Stop PostgreSQL afterwards (D21).

## Docker integration and end-to-end tests

1. Check available host RAM and Docker Compose before starting. Monitor RAM during the run as described in `dev_environment.md`. `.env` is **not**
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

## Files in `test_results/`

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

## Reviewing a run (agent)

1. Read `summary.txt`, then the failing tests in `pytest_output.txt`.
2. Check `environment.txt` for unexpected versions.
3. Record the run in `change_log.md` (date, phase, counts, fixes) and fix failures.

## Test runs received

| Date | Phase | Result | Notes |
|------|-------|--------|-------|
| 2026-11-07 | 1 | 96/101 passed | Run 1 (`test_results.zip` in the repo root). All 13 integration tests passed: real multipart upload + resume + expiry, slot limit, free-space refusal, CORS (preflight 204, `Access-Control-Allow-Origin` and `ETag` exposed), MinIO stale-upload override (`MINIO_API_STALE_UPLOADS_EXPIRY=8760h` env overrides the stored `24h`), end-to-end over HTTP. Environment: Python 3.12.16, PostgreSQL 16.15 (Alpine), MinIO `pgsty` RELEASE.2026-08-04, single drive 250 GB (204 GB free), `backend` has no `standardSCData` key. **5 unit failures**: they read the container's `UPLOAD_PART_SIZE_MB=5` instead of fixed values → fixed by pinning settings in `tests/unit/conftest.py`; app code was not at fault. |
| 2026-11-07 | 1 + 2 | **150/150 passed** | Run 2 (`test_results.zip`, 04:55). 131 unit + 19 integration, no warnings, `pytest exit code: 0`. Confirms the run-1 fix and Phase 2: real download URL for the reader, reader cycle against the mock status API (409 while reading, done → `read_done`, missing → requeue, HTTP 503 and timeout keep the file reading), full reader flow over HTTP against the running backend. Same environment as run 1. `minio_server_info.json` no longer contains `minio_env_vars`. |
| 2026-11-07 | 1–3 | **200/200 passed** | Run 3 (`test_results3.zip`, Phase 3 package). Connector verified against real Elasticsearch 8.19.23 and 9.5.5: first page, paging, API-key auth, wrong password / no credentials / missing index → 503 with reason. |
| 2026-11-08 | 1–4 | **202/202 backend + 23/23 frontend passed** | Run 4 (`test_results4.zip`, Phase 4 package). Adds UI served by nginx (SPA routes, no-cache), `/api` login and Django admin + static through nginx, vitest results from `frontend-tests`. No warnings, overall exit code 0. Not covered: a real upload from a real browser (manual check by the owner). |
| 2026-11-09 | 4b | **212/212 backend + 40/40 frontend tests passed, overall exit 1** | Run 5 (`test_results5.zip`): frontend rewrite, reader status input, Swagger through nginx and CORS for 3 origins all green. Only `prettier --check` failed, on `summary-cards.tsx`: 109-110 character lines containing the middle dot (an "ambiguous width" character) were measured differently in the Linux container than on Windows. Fixed: frontend source is ASCII-only (`SEP` constant + unicode escapes); `src/testing/source-is-ascii.test.ts` enforces it. Confirm in run 6. |
| 2026-11-09 | 4b | **212/212 backend + 41/41 frontend, overall exit 0** | Run 7 (`tesst_results7.zip` in the parent folder; run 6 was not sent): the Prettier fix is confirmed; everything green. The owner's manual test now uploads files, but the Storage card often said "not reachable": capacity calls had no retry and failed on keep-alive connections MinIO had already closed (regression from the D40 "fail fast" change). Fixed; new tests: `test_capacity_survives_idle_connections` (integration, waits 8 s between calls), retry config and short failure caching (unit). Confirm in run 8. |
