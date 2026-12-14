# Uploader backend

Django and Django REST Framework provide authentication, upload coordination, and the Reader queue. The browser sends file parts directly to MinIO using presigned URLs. The backend stores upload state in PostgreSQL, and the worker handles periodic jobs such as expiring incomplete uploads and checking Reader status.

## Local setup

Use Python 3.12, matching the Docker image. Configure the root `.env.local` from the [environment template](../.env.example) for PostgreSQL (`5432`) and MinIO. Django loads `.env.local` automatically (in Docker, `.env.docker` is injected by Compose). Process environment variables take precedence.

From `backend/`, create a virtual environment:

```sh
python -m venv .venv
```

Activate it with `source .venv/bin/activate` on Ubuntu or `./.venv/Scripts/Activate.ps1` in PowerShell. With PostgreSQL and MinIO running, install dependencies and apply migrations:

```sh
python -m pip install -r requirements.txt -r requirements-test.txt
python manage.py wait_for_services
python manage.py migrate --noinput
```

For a fresh instance, use `python manage.py ensure_admin` after setting the `ADMIN_*` values, and `python manage.py ensure_bucket` to provision the configured MinIO bucket.

```sh
python manage.py runserver 127.0.0.1:8000
```

Run `python manage.py run_worker` in a separate terminal when testing background processing. With the server running, use [the health endpoint](http://127.0.0.1:8000/api/health/) and [Swagger UI](http://127.0.0.1:8000/api/docs/).

## Tests

```sh
python manage.py check
python -m pytest tests/unit
```

Backend unit tests use PostgreSQL and replace external services with test doubles. See the [operations guide](../agent_docs/OPERATIONS.md#testing) for the integration suite and its service requirements.
