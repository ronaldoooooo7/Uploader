.PHONY: help up up-build down logs ps restart \
	infra-up infra-down infra-logs infra-ps \
	backend-install backend-migrate backend-admin backend-bucket backend-run worker-run \
	frontend-install frontend-dev frontend-build \
	test-up test-down

SHELL := /bin/bash

# Complete, separate env files:
#   .env.local  : local development (DBs in Docker, backend/frontend on host via localhost)
#   .env.docker : full project in Docker (all services in Docker network)
ENV_LOCAL := .env.local
ENV_DOCKER := .env.docker

# Load local env for Make-time variables if present (ports, etc.). Shell commands source explicitly.
ifneq (,$(wildcard $(ENV_LOCAL)))
include $(ENV_LOCAL)
export
else ifneq (,$(wildcard .env))
include .env
export
endif

DC_FULL := docker compose --env-file $(ENV_DOCKER)
DC_INFRA := docker compose -f docker-compose.yml -f docker-compose.infra.yml --env-file $(ENV_LOCAL)
DC_TEST := docker compose -f docker-compose.test.yml

# Prefer project virtualenvs when available (local dev convenience).
ifneq (,$(wildcard backend/.venv/bin/python))
PYTHON := $(CURDIR)/backend/.venv/bin/python
PIP := $(CURDIR)/backend/.venv/bin/pip
else ifneq (,$(wildcard .venv/bin/python))
PYTHON := $(CURDIR)/.venv/bin/python
PIP := $(CURDIR)/.venv/bin/pip
else
PYTHON ?= python3
PIP ?= pip3
endif

help: ## Show available targets
	@echo "Available targets:"
	@grep -hE '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {n=$$1; sub(/:.*/, "", n); printf "  \033[36m%-22s\033[0m %s\n", n, $$2}'

# ---------- Full stack in Docker (postgres, minio, backend, worker, frontend) ----------

up: ## Start the full stack with Docker (detached, uses .env.docker)
	$(DC_FULL) up -d

up-build: ## Build and start the full stack with Docker (detached, uses .env.docker)
	$(DC_FULL) up -d --build

down: ## Stop and remove the full Docker stack
	$(DC_FULL) down

restart: ## Restart the full Docker stack
	$(DC_FULL) restart

logs: ## Tail logs for the full Docker stack
	$(DC_FULL) logs -f --tail=200

ps: ## Show status of full Docker stack containers
	$(DC_FULL) ps

# ---------- Infra only in Docker (for local backend/frontend development) ----------

infra-up: ## Start only databases/services in Docker (postgres, minio, uses .env.local)
	$(DC_INFRA) up -d postgres minio

infra-down: ## Stop infra containers (postgres, minio)
	$(DC_INFRA) stop postgres minio

infra-logs: ## Tail logs for infra containers
	$(DC_INFRA) logs -f --tail=200 postgres minio

infra-ps: ## Show status of infra containers
	$(DC_INFRA) ps postgres minio

# ---------- Local development (backend/frontend outside Docker, infra in Docker) ----------
# Uses .env.local (complete local-dev env). Override service hosts to localhost so host
# processes reach Docker-exposed ports even if values differ.

DEV_ENV = set -a && . ../$(ENV_LOCAL) && export POSTGRES_HOST=localhost MINIO_ENDPOINT=http://localhost:9000 MINIO_PUBLIC_ENDPOINT=http://localhost:9000 && set +a

backend-install: ## Install backend Python dependencies locally
	cd backend && $(PYTHON) -m pip install -r requirements.txt -r requirements-test.txt

backend-migrate: ## Run Django migrations locally against infra
	cd backend && $(DEV_ENV) && $(PYTHON) manage.py wait_for_services && $(PYTHON) manage.py migrate --noinput

backend-admin: ## Ensure admin user exists locally (uses ADMIN_* from .env)
	cd backend && $(DEV_ENV) && $(PYTHON) manage.py ensure_admin

backend-bucket: ## Ensure MinIO bucket exists locally
	cd backend && $(DEV_ENV) && $(PYTHON) manage.py ensure_bucket

backend-run: ## Run Django dev server locally (http://localhost:8000)
	cd backend && $(DEV_ENV) && $(PYTHON) manage.py runserver 0.0.0.0:8000

worker-run: ## Run background worker locally
	cd backend && $(DEV_ENV) && $(PYTHON) manage.py run_worker

frontend-install: ## Install frontend dependencies
	cd frontend && npm install

frontend-dev: ## Run Vite dev server locally (http://localhost:8080)
	cd frontend && npm run dev

frontend-build: ## Build frontend locally
	cd frontend && npm run build

# ---------- Test stack (strong machine) ----------

test-up: ## Run the integration test stack (docker-compose.test.yml)
	$(DC_TEST) up --build --abort-on-container-exit --exit-code-from tests

test-down: ## Tear down the integration test stack and volumes
	$(DC_TEST) down -v
