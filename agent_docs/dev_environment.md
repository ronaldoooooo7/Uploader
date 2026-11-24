# Development environment

## Full Docker stack on Ubuntu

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

## Visible Windows terminals (2026-11-20)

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



## Reader connection (2026-11-20)

The local Reader status endpoint is `http://172.18.0.1:8080/status`.
Reader occupies port 8080. Uploader's local preview uses port 8081. The Reader key is configured in `.env` and `.env.local`.
Status polling sends the exact MinIO object keys previously handed to Reader as `file_id`.

## Current PostgreSQL (2026-11-20)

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

## Local verification setup (2026-11-17)

The user-management verification used a workspace-local Python virtual environment
(`.local/verification`), npm (`.local/npm`) and PostgreSQL 16 (`.local/pg-verification`).
The isolated test database listened on loopback port 55439 with 32 MiB of shared buffers.
Backend tests and a Chrome smoke run used a real database. The MinIO abort test in
the unit suite used the project's storage fake. The Docker integration suite can
exercise real multipart aborts on a Compose host.

## Historical Windows setup (2026-11-07)

The following inventory and machine-specific paths describe the previous setup.

Machine: Windows Server 2022, 4 vCPU, 7.8 GB RAM. Disk C: had ~13 GB free on 2026-11-07.
This setup used minimal PostgreSQL and ran without Elasticsearch or MinIO.

## Installed tools (2026-11-07)

| Tool | Version | Location | Source |
|------|---------|----------|--------|
| Git | 2.55.0 | system | already installed |
| Python | 3.14.10 | `C:\Program Files\Python314` | already installed |
| PostgreSQL | 16.15 (server + client tools only) | `C:\Users\moris110\tools\pgsql-16.15` | `get.enterprisedb.com/postgresql/postgresql-16.15-1-windows-x64-binaries.zip` (pgAdmin, StackBuilder, docs and headers not extracted) |
| Node.js | 22.23.4 LTS (npm 10.9.9) | `C:\Users\moris110\tools\node-v22.23.4-win-x64` | `nodejs.org/dist/v22.23.4/node-v22.23.4-win-x64.zip` (SHA-256 checked) |

Not installed on purpose: Docker, MinIO, Elasticsearch (R6). No Windows service and no
auto-start: nothing runs until it is started by hand. Nothing was added to the system `PATH`.
The downloaded zip files were deleted after extraction.

## PostgreSQL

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

## Node.js

Not on `PATH`. Put it on `PATH` for the current shell only:

```powershell
$env:PATH = "C:\Users\moris110\tools\node-v22.23.4-win-x64;$env:PATH"
node --version
```

## Python venv

`.local\venv` (Python 3.14.10) with `backend/requirements.txt` + `backend/requirements-test.txt`
(gunicorn is not installed here — Linux only; `pyyaml` is installed only to validate compose files).
How to run the tests: `testing.md`.

## Frontend on this machine

`frontend/node_modules` is installed (`npm install`). Only ~0.7 GB RAM is free while PostgreSQL,
Django and a browser run, so:
- `vite build` may crash with "out of memory" → run it as `RAYON_NUM_THREADS=1 npx vite build`.
- `vite` dev mode (dependency optimizer) runs out of memory → check pages with the production build
  instead: `vite preview` (proxies `/api` to Django on `localhost:8000`). The agent's browser-pane
  config for this lives in `.claude/launch.json` (git-ignored).

## `.env` on this machine

The root `.env` is generated from `.env.example`: `POSTGRES_HOST=localhost` and random local values
for every `CHANGE-ME` key (Django secret, PostgreSQL, admin, MinIO, reader key). No MinIO runs here,
so anything that needs MinIO only works in unit tests (fake storage).


## Login troubleshooting (2026-11-20)

The visible launcher uses the root `.env` consistently. Starting services reads
configuration and does not rewrite env files or reset account passwords.
`ADMIN_PASSWORD` is used when initially provisioning an account. Later password
changes are stored as hashes in PostgreSQL. The configured `admin` account was
created with a temporary password and requires changing it at first login.

## Local multipart expiry (2026-11-21)

The native object store uses the same multipart expiry as the Compose deployment. The local
`.local/manual-review/run-service.py` storage launcher maps `MINIO_STALE_UPLOADS_EXPIRY`
from the root configuration to the server's `MINIO_API_STALE_UPLOADS_EXPIRY` environment
variable. The server's persisted `api stale_uploads_expiry` was also set to `8760h`.
The MinIO admin API confirmed live application of that setting, so existing uploads could continue.

## Reader polling diagnostics (2026-11-21)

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
