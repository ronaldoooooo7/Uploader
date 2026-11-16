# Uploader

File upload system with a Django backend, React frontend, PostgreSQL, MinIO and a background worker.
Two complete environment files are provided (git-ignored): `.env.docker` (full project in Docker) and
`.env.local` (databases in Docker, backend/frontend on the host for local development). Copy
`.env.example` to whichever you need, edit the values marked `CHANGE ME`, then use the Makefile
targets below. Run `make help` for the full list.

- **Full system with Docker:** `make up` (or `make up-build` to rebuild images) — uses `.env.docker`,
  brings up postgres, minio, backend, worker and frontend; UI at http://127.0.0.1:8080, API at
  http://127.0.0.1:8000, DB is reachable only inside the Docker network.
- **Local development (DBs in Docker, apps on the host):** `make infra-up` (postgres + minio,
  Postgres published on 5432), then `make backend-install backend-migrate backend-admin backend-bucket`,
  then run `make backend-run` (and optionally `make worker-run`) plus `make frontend-dev` in
  separate shells.
- Stop with `make down` (full stack) or `make infra-down` (DBs); watch with `make logs` / `make infra-logs`.
- Integration tests on the strong machine: `make test-up`, teardown `make test-down`.
