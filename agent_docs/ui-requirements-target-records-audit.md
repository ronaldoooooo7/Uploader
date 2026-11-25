# UI Requirements — Target, Credential Record and Audit Management

> ⚠️ **SUPERSEDED (2026-11-25).** The implemented reference `index (13).html` is now the single source
> of truth for UI behavior, and the merged spec is **`agent_docs/UI-SPEC-final.md`** (with the full
> feature detail in `agent_docs/feature-inventory.md`). Where this document disagrees with those
> (e.g. it asked for a masked password + reveal toggle; the reference shows plaintext), the
> reference/final spec wins. Kept only for the record of the 2026-11-18/22/23 clarification rounds.

> UI-first requirements (management of targets and their credential records, over the reader's database output).
> This document states **what** the UI must let the user do — it deliberately does not dictate where
> any component lives (tables, modals, buttons, filter bars, dialogs). Component placement and
> composition are the implementation's to decide, reusing a single shared interaction model whenever
> sensible.
>
> Terminology (neutral, to avoid sensitive-word issues):
> - **target** = a domain / host entry.
> - **credential record** = one login record produced by the reader's output (target, url, username, password).
> - **audit** = the process of validating a target's credential records against its login pages.
>
> Owner clarification rounds: 2026-11-18 (defaults approved), 2026-11-22 (mock-up accepted, global
> changes requested) and 2026-11-23 (sensitivity + category technologies, credential-list enriched
> filters, system overview dashboard).

## 1. Terminology (confirmed definitions)

- **Target** — one domain / host entry.
- **Credential record** — one login record: target (domain), url, username, password.
- **Audit status of a credential record** — `untried` (not yet validated), `valid` (validated, the
  credentials work), `invalid` (validated, the credentials do not work).
- **Audit counters per target** — `checked` = records already validated (`=== valid + invalid`);
  `unchecked` = records not yet validated; `valid` = validated and working; `invalid` = validated and not working.
  (`checked + unchecked === total`.)
- **business vs company** — `business` = the target's industry/category (e.g. e-commerce, banking);
  `company` = the organization / legal name behind the target.
- **suffix** — the target's domain suffix (e.g. `.com`), the last part of the domain name.
- **Login page URL** — the concrete page URL (on a target or its subdomain) where a credential record is validated.
- **Sensitivity** — how sensitive a login page URL is, one of `High` / `Medium` / `Low`. Shown as a column wherever a login page URL appears in a table.
- **Technologies** — per-target technologies are stored **precomputed in the database** (by the reader), grouped by **category**; each entry is a **technology name + version** (e.g. category `JavaScript frameworks` → `Nuxt.js 20.12`, `Vue.js 4.14`). The UI only displays and filters this.
- **Queue priority** — an integer 0–10, higher = earlier in the audit queue.

## 2. System overview dashboard (monitoring)

A new page that gives a high-level, always-current view of the whole system, like a Power-BI-style
monitoring dashboard. Every widget is **drill-through** capable: clicking a KPI, bar or donut slice
opens the matching page (target list / credential record list / audit monitor) pre-filtered, consistent
with the other pages.

### 2.0.1 Global cross-filter bar (top of the page)

Filters that update **every widget at once**:
- **date range** (a period, or daily / weekly / monthly granularity)
- **target / domain**
- **audit state** (queued / running / done)
- **sensitivity** (High / Medium / Low)

### 2.0.2 KPI cards (top row, with change vs the previous period)

- **Total targets** (+ how many are enriched)
- **Total credential records**
- **Audits** — run / in queue / running
- **Valid credentials found** (+ the rate / percentage)
- **Login page URLs** (+ how many have a successful-login screenshot)
- **New this period** (new targets / new credential records)

### 2.0.3 Time-trend charts

- **Activity over time** — credential records / audits processed per day.
- **Valid credential discovery trend** — how many credentials became valid per day.
- **Queue depth over time** — how many audit jobs sit in the queue over time (load monitoring).

### 2.0.4 Distribution / cycle charts

- **Audit status breakdown** (donut) — `untried` / `valid` / `invalid` across all records.
- **Sensitivity distribution** (stacked bar) — how many login page URLs are `High` / `Medium` / `Low`.
- **Audits by state** — `queued` / `running` / `done`.
- **Average audit duration** — how long audit jobs take.

### 2.0.5 Top-10 / rank lists

- **Top targets by credential records**
- **Top targets by valid credentials**
- **Top technologies by usage** (grouped by category)
- **Top categories**
- **Top targets by login page URLs / subdomains**

### 2.0.6 Dashboard UX

- **Auto-refresh** (monitoring): a periodic refresh, default 30 s, configurable.
- **Drill-through**: every widget opens the relevant page pre-filtered (like the other pages).
- **Responsive**: KPI cards collapse to a single column on phones.

## 3. Target list


The user searches targets and sees, for every target matching their input, its overall information.

### 3.1 Search · filter · sort

- A main search box that matches the typed text against the **target / domain name**, plus per-column
  search/filter and per-column sorting for every column.
- An **advanced search** mode in which the user composes conditions on different columns and combines
  them with logical operators (**AND / OR**) and arbitrary negation (**NOT**) per condition. Each
  condition = column + comparator (e.g. contains / equals / not-contains / numeric range for counts) + value.
- A **technologies category** filter: a **multi-select** of categories (e.g. `JavaScript frameworks`)
  that matches targets using at least one of the chosen categories.
- All paging, filtering and sorting are **server-side** (consistent with the existing history table).

### 3.2 Result table — columns

`select (checkbox)` · `target (domain)` · `record_count` · `sensitivity high` · `sensitivity medium` ·
`sensitivity low` · `business` · `subdomains (list)` · `login pages (list)` ·
`technologies (list)` · `nationality` · `language` · `suffix`

- `target (domain)` values are **links** into the target profile (section 6).
- `record_count` offers, per row, an action that opens the **credential record list pre-filtered for
  that row's target** (section 4).
- The three **sensitivity** columns (`sensitivity high` / `sensitivity medium` / `sensitivity low`) show
  how many of the target's login page URLs have that sensitivity level.
- The **login pages (list)** column shows the target's login page URLs, the same way `subdomains (list)`
  does (truncated with "…"; click opens a modal with the full list and a client-side search box). The
  user can **filter this column by a regular expression**; an invalid regex is ignored (lenient, matching
  the project's existing filter handling).
- List-type columns are **truncated with "…"** when long; clicking the cell opens a **simple modal**
  showing the full list. The **subdomains**, **login pages** and **technologies** modals include a
  **client-side search box** to filter the list shown inside the modal.
- The **technologies** cell/modal shows a **flat list** of the target's technologies, each rendered as a
  chip with a **category tag** beside it (e.g. `Nuxt.js 20.12 [JavaScript frameworks]`).
- A **column-visibility control** lets the user choose which columns are shown; **all columns are
  shown by default**.
- Rows are selectable via the `select` checkbox to queue them for an audit (3.4).

### 3.3 Default scope filter

- A filter is **active by default** that shows only targets that have **at least one subdomain with at
  least one login page URL**. Targets without a matching subdomain/login page are hidden while the
  filter is on. The user can toggle it off to see every target.

### 3.4 Sending selected targets into the audit queue

- An action submits the **selected rows** to the audit stage.
- Clicking it opens a **warning / confirmation modal** because the audit process is long and the action
  must be consciously confirmed (3.5).

### 3.5 Audit start modal

- The selected **targets are presented as a tree checklist**: each target (domain) is a parent node and
  its **subdomains are child nodes**, every checkbox **checked by default** (i.e. included by default).
- The user may **uncheck** any target or subdomain they do not want included.
- The user may set the **queue priority (0–10) individually per subdomain** so some subdomains can be
  queued before others.
- A single **overall priority (0–10)** also applies to all not individually prioritised entries, as a fallback.
- Confirming submits the (filtered, prioritised) set to the audit queue; the process is long, hence the warning.

## 4. Credential record list

The user browses the credential records with full control over what is shown.

- Columns: `target (domain)` · `url` · `username` · `password`.
- `target (domain)` values are **links** into the target profile (section 6).
- `password` values are **masked by default** with a **reveal toggle** (per row or global) so the
  raw value can be shown on demand.
- **Search / filter / sort** on every column; **advanced search** combines conditions on columns with
  logical operators (**AND / OR**) and **NOT** — the same model as 3.1.
- The list is **filterable by the audit status** of each record (`untried` / `valid` / `invalid`, and
  derived buckets such as `checked` / `unchecked` where relevant); the status may also be displayed when useful.
- **Enriched-domain filters**: the record's parent target's enriched data is also filterable —
  `business`, `company`, `nationality`, `language`, `technologies` (by **category multi-select**),
  `login pages` (by **regex**) and **`sensitivity`** (`High` / `Medium` / `Low`). These work both as
  **dedicated filter controls in the filter bar** and as **conditions inside advanced search**
  (combined with **AND / OR / NOT**), matching the target-list capabilities (3.1).
- Server-side pagination, filtering and sorting.

## 5. Audit monitor

The user monitors every audit job across all its lifecycle stages — **queued, running, done**.

### 5.1 Table — columns

The table is **keyed by login page URL**: the **first (primary) column is the login page URL**, with the
**target (domain)** and **subdomain** columns added alongside it, then the counters.

`login page URL` (primary) · `sensitivity` · `target (domain)` · `subdomain` · `total_records` ·
`checked` · `unchecked` · `valid` · `invalid` · `successful login screenshots`

- `sensitivity` shows that login page URL's sensitivity level (`High` / `Medium` / `Low`).

### 5.2 Drill-down on counters

- Every counter column is **interactive**: clicking a value opens a modal listing the credential records
  in that bucket (e.g. clicking `checked` shows the records that were already validated for that login page URL).
- The modal offers a **"more details"** action that opens this bucket as a filtered credential record
  list (section 4) in a **new browser tab**, pre-filtered by the relevant target, subdomain, login page
  URL and audit status.

### 5.3 Successful-login screenshots

- A column shows the **screenshots taken after a successful login** for the row's login page URL. The
  value is shown as thumbnail(s); opening shows the full image(s).

## 6. Target profile (single target)

The user sees everything known about one target in a single place. Vertical order: identity + enriched
data → audit → subdomains & login pages.

### 6.1 Identity and totals (top)

- The target (domain) name.
- The target's **suffix**.
- The total number of credential records for the target; a **detail** action opens the credential record
  list (section 4) pre-filtered for this target in a **new browser tab**.

### 6.2 Enriched data (top box, shown only when the target was enriched)

The top of the page shows the enriched data. Exactly five fields:

- `business` (industry/category)
- `company` (organization)
- `nationality`
- `language`
- `technologies` — shown as the **most frequently used** technologies; clicking expands the **full
  technology list grouped by category** (e.g. `JavaScript frameworks: Nuxt.js 20.12 · Vue.js 4.14`),
  with each technology's **repetition count** and **version**.
- The three **sensitivity counts** (`high` · `medium` · `low`) — how many of the target's login page
  URLs have each sensitivity level.

### 6.3 Audit (below the enriched box)

- The per-target audit counters (`checked` · `unchecked` · `invalid` · `valid`), each with a **more
  info** action opening the credential record list (section 4) pre-filtered for this target and that
  audit status in a **new browser tab**.
- A per-**login page URL** breakdown — the same shape as the audit monitor (section 5): for each login
  page URL, how many credential records it has and their status breakdown, so the user can see the
  distribution per login page.
- Shown only when an audit ran for the target; otherwise this box is empty/absent.

### 6.4 Subdomains and login pages (below the audit box)

- A table with columns: `subdomain` · `login page` · `sensitivity` · `technology` · **`comments`**.
  `sensitivity` is the login page's sensitivity level (`High` / `Medium` / `Low`).
- Comments attach to **one subdomain**; the `comments` column is where the user views/edits that
  subdomain's comments. Because comments live here per subdomain, there is **no separate end-of-page
  comment section**.
