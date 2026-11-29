# Uploader

Uploader stores large files in MinIO and queues completed uploads for the Reader service. The web workspace provides upload history, account management, offline technology properties, and audit views. PostgreSQL stores upload metadata and application records.

## Makefile commands

Run these commands from the repository root. The [Makefile](Makefile) uses GNU Make and Bash. The container workflows also require Docker Compose. Run `make help` to see the available targets.

### Full Docker stack

For a fresh deployment, copy [`.env.example`](.env.example) to `.env.docker` and review the hostnames, ports, allowed origins, and credentials. Keep the existing `.env.docker` when upgrading. The full stack runs the frontend, Django API, worker, PostgreSQL, and MinIO.

```sh
make up-build
make ps
```

| Command | What it does |
| --- | --- |
| `make up` | Starts the stack in the background using existing images when available. It applies changes to the Compose service configuration. |
| `make up-build` | Builds the application images before starting the stack. Use it for the first deployment and after changes to application code, dependencies, or build-time `VITE_*` settings. |
| `make ps` | Shows container state, health, and published ports. |
| `make logs` | Prints the last 200 log lines per service and follows new output. Press Ctrl+C to exit the log view. |
| `make restart` | Restarts the existing containers with their current configuration. Use `make up` to apply changed runtime settings in `.env.docker`. |
| `make down` | Stops and removes the stack's containers and network. It preserves persistent volumes. |

With the default ports, open the [Uploader UI](http://127.0.0.1:8080/) or [Swagger API documentation](http://127.0.0.1:8000/api/docs/). PostgreSQL is reachable within the Docker network.

### Local development with existing services

On the Windows development machine, use the existing PostgreSQL service on port `5432` and a reachable MinIO instance. For a new local setup, copy `.env.example` to the repository root as `.env` and point it at those services. Follow the [backend](backend/README.md#local-setup) and [frontend](frontend/README.md#local-setup) guides to start Django and Vite in separate terminals.

### Local development with Docker infrastructure

On a host where Docker should provide the database and object storage, copy `.env.example` to `.env.local` and configure the local service credentials. `make infra-up` publishes PostgreSQL on port `5432` by default, so use the existing-services workflow on the Windows development machine.

| Command | What it does |
| --- | --- |
| `make infra-up` | Starts PostgreSQL and MinIO in the background using `.env.local`. Django and Vite run on the host. |
| `make infra-ps` | Shows the storage containers' state and published ports. |
| `make infra-logs` | Follows PostgreSQL and MinIO logs. |
| `make infra-down` | Stops the infrastructure containers and keeps the containers and their data available for the next start. |

### Run the applications on the host

The Django Make targets that connect to services load `.env.local` and set the PostgreSQL and MinIO hosts to localhost. The Vite targets read their `VITE_*` settings from the root `.env`. Run the API, worker, and Vite in separate terminals.

| Command | What it does |
| --- | --- |
| `make backend-install` | Installs the backend runtime and test dependencies. It uses `backend/.venv` or a root `.venv` when its Unix Python executable exists. |
| `make backend-migrate` | Waits for PostgreSQL and MinIO, then applies Django migrations. |
| `make backend-admin` | Ensures the configured administrator exists. Use it when provisioning a fresh instance. |
| `make backend-bucket` | Ensures the configured MinIO bucket exists. |
| `make backend-run` | Starts the Django development server on port `8000` in the foreground. |
| `make worker-run` | Starts the background worker in the foreground for periodic jobs such as upload expiry and Reader status checks. |
| `make frontend-install` | Installs frontend dependencies with npm. |
| `make frontend-dev` | Starts the Vite development server, which defaults to port `8080`. |
| `make frontend-build` | Type-checks and builds the frontend into `frontend/dist/`. |

### Run the integration suite

| Command | What it does |
| --- | --- |
| `make test-up` | Builds and runs the dedicated test stack from `docker-compose.test.yml`, with disposable services and mock Reader responses. It returns the test runner's exit status and writes reports to the ignored `test_results/` directory. |
| `make test-down` | Removes the test stack and its Docker volumes. Reports written to the host remain available. |

See the [testing guide](agent_docs/OPERATIONS.md#testing) for unit tests, integration requirements, and report locations.

## Project guides

- [Backend](backend/README.md) covers dependencies, migrations, the API, and the worker.
- [Frontend](frontend/README.md) covers Vite, local API routing, and verification.
- [Operations](agent_docs/OPERATIONS.md) covers deployment, local troubleshooting, and integration tests.
- [Project specification](agent_docs/PROJECT.md) contains the Reader contract and feature requirements.
- [Change log](agent_docs/CHANGE-LOG.md) records changes and verification.
