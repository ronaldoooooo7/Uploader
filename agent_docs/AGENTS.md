# How agents work on this project — read this first

You are continuing work that other AI agents (or other sessions) may have started.
Everything you need is in `agent_docs/`. Do not rely on memory of earlier sessions.

## 1. Read before doing anything

1. `agent_docs/AGENTS.md` (this file) — how to work.
2. `agent_docs/PROJECT.md` — the single source of truth: rules (R*), exact features (F-*), the reader
   contract (§4 — shared with the reader team; change it only with the owner's approval), decisions
   (D*), open questions (OQ*), phase status.
3. `agent_docs/change_log.md` — latest entry first; its **Next** section says where work stopped.
4. `agent_docs/dev_environment.md` — tools on the weak dev machine and how to start/stop PostgreSQL.
   `agent_docs/testing.md` — how tests are organized, run locally and on the strong machine, and the
   log of test runs received from the owner.
5. When intent is unclear: `00_original_brief.md` (owner's first request, verbatim).

## 2. Golden rules (full list: PROJECT.md §2)

- **Ask, don't guess.** If anything is ambiguous, ask the owner and do not do that part (R11).
  Give a proposed default with each question so the owner can simply approve it.
- **Conflict check (R3).** Before acting on a new request, compare it with the rules and
  decisions in `PROJECT.md`. If it conflicts, stop and ask: *"Is rule/decision X changing,
  or is this a new need that does not fit the original goals?"* Only continue after the answer,
  then update `PROJECT.md`.
- **Git (R9).** Never `git commit`, `merge` or `push` unless the owner explicitly asks, each time.
  Staging and reading git state is fine.
- **Weak machine (R6).** Never start Elasticsearch or MinIO on the owner's dev machine.
  PostgreSQL there uses the minimal config. Heavy/integration tests go to the strong machine (R7).
- **Config (R13).** Every critical setting comes from the root `.env`. When you add a setting,
  add it to `.env.example` with a comment and a safe default. Never hardcode secrets. Never
  commit `.env`.
- **UI language (R14).** UI text is English only — not a single Persian string.
- **Agent files (R4).** Anything an agent needs goes in `agent_docs/`. Root `CLAUDE.md` and
  `AGENTS.md` only point here; do not put content in them.

## 3. Language

- The owner usually writes in **Persian**: answer in Persian.
- Code, comments, commit messages, docs in `agent_docs/` and the UI: **English**.
- When recording the owner's answers, write them as precise features/decisions in `PROJECT.md` (with date and source).

## 4. Workflow for every task

1. Read the files in §1. Identify the phase and the open questions that touch the task.
2. Run the conflict check (§2). Ask about anything ambiguous; wait for answers.
3. Record answers **directly in `PROJECT.md`** (R2): turn each answer or new request into a precise
   feature (§3) or contract rule (§4), add the decision with its source and date (§5), and remove
   answered items from the open questions (§11). There is no separate Q&A file.
4. Implement only what is clear. Keep changes small and in the phase's scope.
5. Verify what you can on the weak machine (static checks, unit tests against local PostgreSQL).
6. Update `change_log.md` (format in §6) and the phase table in `PROJECT.md` §11.
7. Report to the owner what changed, what was verified, what was not, and what you need from them.

## 5. End of a phase that needs the strong machine (R7, R10, D18)

1. Dockerize: `docker compose up` must start the whole system from a fresh clone + `.env`.
2. Provide `docker-compose.test.yml` that starts the needed services plus a `tests` container;
   the tests write results (JUnit XML + readable summary + logs) into `test_results/`.
3. Give the owner exact commands for Ubuntu 24.04, e.g.:
   ```bash
   cp .env.example .env
   docker compose -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from tests
   ```
4. The owner sends back the contents of `test_results/`. Review them, fix failures, record the
   run in `change_log.md` (date, phase, pass/fail counts, what was fixed).
5. Images must build with the mirror settings in `.env` (D17) — internet access may be limited.

## 6. change_log.md format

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

- `change_log.md` has an entry for your work with a correct **Next** section.
- `PROJECT.md` phase table and open questions are current.
- Nothing was committed unless the owner asked.
