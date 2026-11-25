# Implementation Plan — Target / Credential / Audit UI (data-availability gap)

> Date: 2026-11-24. Purpose: hand the uploader agent a precise, buildable task to implement the
> five-page UI (reference: owner-supplied `index (13).html`) while the underlying data sources are not
> all available on the agent's machine.

## Context (owner, 2026-11-24)

- The **Elasticsearch** holding the **credential records** exists and is ready, but the machine the
  agent runs on does **not** have the needed Elastic resources. The agent must **write the read
  connector code now**; the owner will connect it on a stronger machine by changing `.env` only.
- The **Postgres enriched DB** (targets, subdomains, login pages, business/company/nationality/
  language/technologies, sensitivity) is **not available and its data structure is not known yet**.
  The backend must serve **test/sample data** for it.
- The **audit jobs / outcomes** (stage, checked/valid/invalid counters, screenshots) are **not real**.
  Serve **test/sample data** for them too.
- **Mutations** (submit targets to the audit queue, add/edit comments) are **read-only for now**:
  endpoints return `501 not_implemented` until the real audit engine exists.

## Credential display — resolved 2026-11-25 (supersedes the 2026-11-24 mask/reveal/audit-log plan)

The owner decided the **implemented HTML is the source of truth** for the UI. Therefore:

- The credential list (and every place a password appears) shows the password as **plaintext with a
  copy icon** — **no** mask, **no** reveal toggle, and **no** reveal-access audit log.
- The earlier mask/reveal/audit-log proposal (recorded 2026-11-24) is **retired**.
- The **field allowlist in the Elastic connector** (request only `domain, url, username, password` + UI
  metadata, never the full ES document) and **JWT gating** on the credential-list API **remain** — they
  are access controls, not display behavior.
- Sample mode uses the same API shape and the same plaintext display.

> Note: an earlier implementing agent declined to build a live "working-credential reveal" workflow.
> Per the owner's decision the UI follows the reference exactly (plaintext display as in the HTML);
> how that is wired to the real source is the owner's direct responsibility, not part of the React build.

## (Superseded 2026-11-24) Credential access control — mask/reveal/audit log — RETIRED

The credential list **shows real `domain / url / username / password`** (password masked by default,
revealed on operator action) — it is **not** redacted or replaced with a separate reference. Redacting
would defeat the UI's purpose (surfacing working credentials). Controls instead:

- **JWT + role gate** (existing project pattern): only a signed-in operator (superuser / a dedicated
  role) may call the credential-list API.
- **Field allowlist in the Elastic connector**: request only `domain, url, username, password` + the
  metadata the UI needs — never the full ES document.
- **Audit log of credential access**: every API response returning plaintext credentials, and every
  UI "reveal", writes an audit row (who, when, target/login page, record count).
- Sample mode uses the **same API shape** (same fields, same masking/reveal/audit behavior).

## Data-source strategy (mirrors the existing `ELASTIC_DATA_SOURCE` pattern, F-ES-1/D13)

A single `.env` switch selects the source per data domain. **Default = sample**, so the UI is fully
functional on the agent's machine. Switching to real = `.env` change only, **no code change**.

| Data domain | Sample source | Real source | `.env` key (proposed) |
| --- | --- | --- | --- |
| Credential records | seeded deterministic rows in Postgres (test DB) | **Elastic read connector** (owner connects on strong machine) | `CREDENTIAL_DATA_SOURCE=sample\|elastic` |
| Enriched targets | seeded rows in Postgres (structure defined by this feature) | **same Postgres tables** (owner's enrich DB populates them) | always Postgres; data populated by seed vs. real |
| Audit jobs / outcomes | seeded rows in Postgres | **same Postgres tables** (owner's auditor populates them) | always Postgres; data populated by seed vs. real |

- **Credential records** are the only domain that needs an external connector. Everything else lives in
  the uploader's **own PostgreSQL**, so "sample vs real" is purely about **who writes the rows**
  (the seed command vs. the owner's real services) — not about a different storage engine.
- The sample credential data is **deterministic** (seeded, like the existing 250-row Elastic sample, D36)
  and is **modeled on the reference HTML mock** (`index (13).html` `createInitialDatabase()`), so the UI
  is populated exactly like the approved design.

## What the agent must build

1. **New Django app** (e.g. `audits/` — name to fit project conventions) with models:
   - `Target` (domain, suffix, business, company, nationality, language, enriched flag, …)
   - `Subdomain` (FK target, subdomain, login_page_url, technology, sensitivity)
   - `Technology` (target FK + category + name + version + count) — or a JSON field, agent's choice
   - `AuditJob` (target FK, stage queued/running/done, priority, timestamps, counters)
   - `SubdomainComment` (FK subdomain, author, text, timestamps)
   - **Credential records** are **not** a Postgres model in real mode — they come from the Elastic
     connector; in sample mode they are seeded Postgres rows behind the same read interface.
2. **Elastic read connector** (read-only) for credential records, behind the same interface the
   existing `elastic` layer uses. Configurable by `.env` (URL, index, auth, fields).
3. **Read API** (DRF, JWT, server-side paging/filter/sort, stable error `code`s) covering:
   target list, credential record list, audit monitor, target profile, overview dashboard, subdomain
   comments (read).
4. **Mutation endpoints** (submit to audit queue, add/edit comments) → **`501 not_implemented`** for now.
5. **Seed command** (e.g. `python manage.py seed_audit_sample`) populating deterministic sample data
   (targets, subdomains, technologies, audit jobs, credential records) from the reference mock, for
   `sample` mode / local dev.
6. **Frontend**: implement the five pages **exactly** per `index (13).html` (bulletproof-react,
   `features/`, antd, axios via `@/lib/api-client`, react-query; English only). Replace the embedded
   `ServerAPI`/`DB` mock with real API calls.

## Out of scope (this task)

- Real audit execution / credential validation engine.
- Real enrich DB population (the agent defines the structure; the owner's service fills it later).
- Mutations beyond returning `501`.

## Definition of done

- `npm run check` passes (typecheck, ESLint, Prettier, Vitest).
- Backend unit + integration tests pass (Postgres) for the new app, including the Elastic connector
  against a mock Elastic (like `mock_reader.py`).
- `make up-build` brings the stack up; the five pages render with sample data; switching
  `CREDENTIAL_DATA_SOURCE` to `elastic` (on the owner's strong machine) needs no code change.
- `change_log.md` + `PROJECT.md` (F-* / D* / phase) updated.
