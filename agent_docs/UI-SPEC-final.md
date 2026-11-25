# FINAL UI SPEC — Target / Credential / Audit Management Console (React)

> **Single authoritative spec for the HTML→React build.** Merges the implemented reference
> (`index (13).html`) with the project's architecture/data strategy.
>
> **Rule: when this doc and the reference HTML disagree, the reference HTML wins** (owner decision,
> 2026-11-25). The full verbatim feature inventory of the reference is in
> `agent_docs/feature-inventory.md` — treat it as the detailed source of truth for exact labels,
> defaults, formulas, and per-page behavior. This document is the index + the project-level
> decisions that the inventory (being UI-only) does not contain.
>
> Owner clarification rounds: 2026-11-18, 2026-11-22, 2026-11-23, 2026-11-24, 2026-11-25.

## 0. Precedence and scope

1. **Source of truth for UI behavior** = `feature-inventory.md` (extracted from `index (13).html`).
   It is exhaustive; implement **every** checklist item in its §7.
2. **Source of truth for data/backend** = this doc §1 (data strategy) +
   `agent_docs/impl-plan-target-records-audit.md` (connector, seed, access control, definition of done).
3. **Resolved conflicts** (2026-11-25), all decided in favor of the reference HTML:
   - **Password** = **plaintext + copy icon; no mask, no reveal toggle, no access audit log**
     (retires the 2026-11-24 mask/reveal plan). See `impl-plan` for the still-active
     field-allowlist + JWT access controls.
   - **Average audit duration** = **not rendered** as a widget (the calculation may remain in the data
     layer, matching the reference).
   - **Technology categories** = the reference's category sets (inventory §2.2) are authoritative.
   - **Undiscussed reference features are kept**: inline enriched-field editing (Business/Company/
     Nationality/Language), inline subdomain login-URL editing, the subdomain technology editor,
     **Quick Profiles** (sidebar tracked domains + admin modal), and the **Latest Valid Credentials
     (Last 5)** Overview widget.

## 1. Data and backend strategy (project-level; not in the UI inventory)

- **New Django app** (e.g. `audits/`) with models: `Target`, `Subdomain`, `Technology` (or JSON),
  `AuditJob`, `SubdomainComment`. Shapes per inventory §2.2.
- **Credential records** come from a **read-only Elasticsearch connector** gated by
  `CREDENTIAL_DATA_SOURCE=sample|elastic` (default `sample`). Field allowlist:
  `domain, url, username, password` + UI metadata only — never the full ES document. The owner
  connects the real index on a stronger machine via `.env` only; the connector must be written now.
- **Enriched targets + audit jobs** live in the uploader's own **PostgreSQL**. Sample vs real = who
  writes the rows (the seed command vs the owner's real services), not a different engine.
- **Seed command** (e.g. `seed_audit_sample`) populates deterministic sample data modeled on the
  reference's `createInitialDatabase()` (seed `mulberry32(20261121)`), so the React app is fully
  populated in `sample` mode.
- **Mutations** (submit to audit queue, add/edit comments, inline edits) → **`501 not_implemented`**
  for now (read-only build). The three guard endpoints already returning `401/403/501` stay as-is.
- **Credential-list API is JWT-gated** (signed-in operator). No public registration path.
- API: DRF + JWT, **server-side paging/filter/sort**, stable error `code`s, every endpoint documented.

## 2. Pages (all five — exact behavior in `feature-inventory.md`)

| Page | Inventory § | Key points (see inventory for the full detail) |
|---|---|---|
| **System Overview** | 3.1 | 6 KPI cards (formulas + period deltas + click-through), 3 time-trend charts, 3 distribution widgets, Latest-Valid-Credentials (Last 5) table, Top-10 rank lists, full-width technologies-by-category widget + version modal. Global filter bar (period 7/14/30/90d, granularity, target datalist) + auto-refresh (15s/30s/60s/5m, default 30s). |
| **Target List** | 3.2 | 11 columns (checkbox + 10 data columns), `Has login page` scope ON by default, main search, Tech Categories popover, inline column filters (numeric shorthand, sensitivity syntax, lenient login-page regex), Advanced Search (visual + manual parser), column visibility, row selection, queue action. |
| **Credential Record List** | 3.3 | 6 columns incl. **plaintext password + copy**; status segmented filter (All/Untried/Checked/Unchecked/Valid/Invalid); parent-target enriched filters (Business/Company/Nationality/Language/tech-categories/login-page-regex/sensitivity); route prefilters; Advanced Search. |
| **Audit Monitor** | 3.4 | 9 columns keyed by **login page URL**; 4 global stat cards; stage tabs (All/Queued/Running/Done); 60s auto-refresh tick; counter drill-down pills; screenshot thumbnails. |
| **Target Profile** | 3.5 | Identity + enriched card (with inline editing), sensitivity summary, technology frequency (top 3 + expand grouped by category), Audit Results box (per-login-page breakdown table), Subdomains & Login Pages table (8 cols incl. comments, inline URL edit, tech editor, per-row queue action), not-found state. |

**Shared components** (inventory §4): Advanced Search (visual builder + manual query parser,
AND/OR/NOT, operators by type), column-visibility popover (at-least-one rule), pagination (10/20/50/
100/200), copy-to-clipboard with fallback, date/time formats, lenient regex, route-hash prefilters.

**Modals** (inventory §5): generic list viewer, target technology viewer, subdomain technology
editor, audit submission **tree checklist** (priority cascade Subdomain→Domain→Fallback, default 5),
audit bucket/record preview, screenshot lightbox, subdomain comments, Overview technology-version
modal.

**Fidelity** (inventory §6): exact semantic colors/states and responsive breakpoints — replicate the
reference palette and layout behavior.

## 3. Frontend conventions (project standard — R16 / F-UI-2/3 / D43)

- **bulletproof-react** structure: `features/<feature>/{api,components,hooks,stores,utils}`; shared
  components in `components/`; no cross-feature imports (compose in `app/routes`); `@/` alias;
  kebab-case files.
- **All HTTP** through `@/lib/api-client` (axios, base URL `VITE_API_URL`); react-query hooks;
  `get-*.ts` request pattern. Replace the reference's embedded `ServerAPI`/`DB` with real API calls.
- **Ant Design** UI kit, English only, LTR.
- Before hand-off: `npm run check` (typecheck, ESLint, Prettier, Vitest) must pass.

## 4. Definition of done

- `npm run check` passes.
- Backend unit + integration tests pass (PostgreSQL), including the Elastic connector against a mock
  Elasticsearch (like `mock_reader.py`).
- `make up-build` brings the stack up; **all five pages render with sample data** and match the
  reference's behavior (verify against inventory §7 checklist item by item).
- Switching `CREDENTIAL_DATA_SOURCE` to `elastic` needs **no code change**.
- `change_log.md` + `PROJECT.md` (F-* / D* / phase) updated.

## 5. Superseded documents

- `agent_docs/ui-requirements-target-records-audit.md` — superseded by this spec (the HTML is now the
  source of truth; several of its items, e.g. masked password, were overridden 2026-11-25).
- `agent_docs/impl-plan-target-records-audit.md` — still **active** for data/backend/access-control,
  with its credential-display section updated 2026-11-25.
