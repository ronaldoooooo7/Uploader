# How agents work on this project — read this first

You are continuing work that other AI agents (or other sessions) may have started.
Everything you need is in `agent_docs/`. Do not rely on memory of earlier sessions.

## 1. Read before doing anything

1. `agent_docs/AGENTS.md` (this file) — how to work.
2. `agent_docs/PROJECT.md` — the single source of truth: rules (R*), exact features (F-*), the reader
   contract (§4 — shared with the reader team; change it only with the owner's approval), decisions
   (D*), open questions (OQ*), phase status.
3. [CHANGE-LOG.md](CHANGE-LOG.md) records recent work and next steps.
4. [OPERATIONS.md](OPERATIONS.md) covers setup, RAM monitoring, PostgreSQL, test commands and test results.
5. When you need the audit specification or the original request, see the [audit appendix](PROJECT.md#appendix-a-audit-management-console) or [original owner brief](PROJECT.md#original-owner-brief-2026-11-07) in `PROJECT.md`.

## 2. Golden rules (full list: PROJECT.md §2)

- **Ask, don't guess.** If anything is ambiguous, ask the owner and do not do that part (R11).
  Give a proposed default with each question so the owner can simply approve it.
- **Conflict check (R3).** Before acting on a new request, compare it with the rules and
  decisions in `PROJECT.md`. If it conflicts, stop and ask: *"Is rule/decision X changing,
  or is this a new need that does not fit the original goals?"* Only continue after the answer,
  then update `PROJECT.md`.
- **Git (R9).** Use a separate branch per feature from `develop`. Merge into `develop` only
  with explicit owner approval. Never merge into `main`. Commit or push only with explicit authorization.
- **PostgreSQL.** Use the installed native PostgreSQL on port 5432. Never install or start another PostgreSQL instance on this machine (owner, 2026-11-20).
- **Local testing (R6–R8).** Databases and end-to-end tests may run locally. Monitor host RAM,
  keep resource use low, and check Windows/Ubuntu portability. Production targets Ubuntu 24.04.
- **RTK (D49).** Use the global Codex integration. When the hook is unavailable, prefix supported
  commands with `rtk` (for example, `rtk git status`).
- **Local startup.** Read `.env.local` consistently (and `.env.docker` for Compose). Starting or restarting services must not rewrite env files or reset account passwords.
- **Config (R13).** Every critical setting comes from `.env.local` (local runs / `make infra-up`) or `.env.docker` (Docker Compose `make up`). When you add a setting,
  add it to `.env.example` with a comment and a safe default. Never hardcode secrets. Never
  commit `.env`, `.env.local`, or `.env.docker`.
- **UI language (R14).** UI text is English only — not a single Persian string.
- **Agent files (R4).** Anything an agent needs goes in `agent_docs/`. Root `CLAUDE.md` and
  `AGENTS.md` only point here; do not put content in them.

## 3. Language

- Use English for all replies (owner direction).
- Code, comments, commit messages, docs in `agent_docs/` and the UI: **English**.
- When recording the owner's answers, write them as precise features/decisions in `PROJECT.md` (with date and source).

## 4. Workflow for every task

1. Read the files in §1. Identify the phase and the open questions that touch the task.
2. Run the conflict check (§2). Ask about anything ambiguous; wait for answers.
3. Record answers **directly in `PROJECT.md`** (R2): turn each answer or new request into a precise
   feature (§3) or contract rule (§4), add the decision with its source and date (§5), and remove
   answered items from the open questions (§11). There is no separate Q&A file.
4. Implement only what is clear. Keep changes small and in the phase's scope.
5. Run the relevant static, unit, integration and end-to-end checks locally when tooling and RAM permit.
6. Update `CHANGE-LOG.md` (format in §6) and the phase table in `PROJECT.md` §10.
7. Report to the owner what changed, what was verified, what was not, and what you need from them.

## 5. Docker and end-to-end verification (R7, R10, D18)

1. Verify the full stack with `make up-build` using `.env.docker` prepared from `.env.example`.
2. Provide `docker-compose.test.yml` that starts the needed services plus a `tests` container;
   the tests write results (JUnit XML + readable summary + logs) into `test_results/`.
3. Run the Compose suite locally when tooling and RAM permit, or give the owner the exact Ubuntu 24.04 command:
   ```bash
   docker compose -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from tests
   ```
4. Review `test_results/`, fix failures, and record the run in `CHANGE-LOG.md` (environment,
   pass/fail counts, and fixes).
5. Images must build with the mirror settings in `.env.docker` (D17) — internet access may be limited.

## 6. CHANGE-LOG.md format

Newest entry on top:

```
## YYYY-MM-DD — Phase N — short title
### Added / Changed / Fixed / Removed
- ...
### Decisions
- D?? ... (link to clarification round)
### Tests
- what ran where, results
### Next
- what the next agent should do first; open questions waiting for the owner
```

## 7. Technical conventions

- Backend: Python 3.12 (Docker), Django 5.2 LTS, DRF, simplejwt, PostgreSQL 16, pytest + pytest-django.
- File bytes never go through Django (D1). Long work goes to the `worker` (D16) — never block a request.
- Frontend (R16, F-UI-2/3, D43): React + Vite + TypeScript + Ant Design; English only; LTR.
  bulletproof-react layout (`app/`, `components/`, `config/`, `features/<f>/{api,components,hooks,stores,utils}`,
  `lib/`, `testing/`, `types/`, `utils/`); kebab-case files; `@/` imports; features never import each other
  (compose them in `app/routes`); all HTTP through `@/lib/api-client` (axios, base URL `VITE_API_URL`);
  requests as `get-*.ts` (fetcher + query options + react-query hook). Before handing over run
  `npm run check` (typecheck, ESLint, Prettier, Vitest) — the lint rules enforce the structure.
- Keep resource use low (small connection pools, few gunicorn workers, minimal PostgreSQL config).
- Every API error returns JSON with a stable machine-readable `code` (e.g. `upload_slots_full`,
  `insufficient_storage`, `file_in_reading`) plus a human-readable `detail`.

## 8. Before you end a session

- `CHANGE-LOG.md` has an entry for your work with a correct **Next** section.
- `PROJECT.md` phase table and open questions are current.
- Nothing was committed unless the owner asked.
