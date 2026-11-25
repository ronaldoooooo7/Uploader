# Target, Credential & Audit Management Console — Feature Inventory

**Purpose:** Implementation inventory of the behavior present in the self-contained reference `index.html`. It describes existing behavior, not recommended behavior. The reference is a single-page HTML/CSS/JavaScript prototype with inline SVGs and an in-memory `DB`/`ServerAPI`; “server-side” labels in the UI describe the simulated API/paging contract, not a remote service.

## 1. Pages, navigation, and shell

### 1.1 Routes and navigation

Routing uses `window.location.hash` and `hashchange`; unknown paths resolve to Target List. Supported hashes:

| Hash | View | Parameters |
|---|---|---|
| `#overview` | System Overview | None |
| `#targets` | Target List | None |
| `#records` | Credential Record List | None |
| `#records?target=…&subdomain=…&url=…&status=…` | Credential Record List, filtered | `target`, `subdomain`, `url`; `status` defaults to `all`; empty values omitted by hash builder |
| `#audits` | Audit Monitor | None |
| `#target/{URL-encoded-domain}` | Target Profile | URL-encoded domain |

The sidebar’s **Workspace** links are **System Overview**, **Target List**, **Credential Records**, and **Audit Monitor**. Exactly one current main view gets `.active`; active Target Profile is reflected in a Quick Profile link, not as a fifth Workspace nav item. Sidebar badges show `Live` for System Overview, `DB.targets.length`, `DB.records.length`, and `DB.audits.length` for the remaining items. Audit Monitor badge gets live styling when at least one job is running.

`navigate()` records the prior hash in `state.routeHistory` when changing hash, then route parsing/reset behavior runs. Route parameters on Credential Record List populate target/subdomain/URL/status filters and reset its page to 1. Entering Target Profile clears its subdomain search, technology expansion, enriched-edit mode, login-URL edit state, profile-audit page/stage/search; it does not clear global table visibility preferences. In-app drills configure relevant filter state, reset page to 1 and navigate. When a link is marked `target="_blank"`, it opens a browser tab in a normal browser; within a sandboxed `about:srcdoc`/preview it is intercepted and navigates in-app with a toast explaining that behavior.

There are no page-level in-page tabs. Segmented controls on Overview are filter slicers; Credential Records and Audit Monitor segmented controls are status/stage filters.

### 1.2 App shell

- Document title: **Target, Credential & Audit Management Console**; `lang="en"`; responsive viewport meta tag.
- Brand: inline shield icon, **AuditScope**, subtitle **Target & Credential Ops**.
- Sidebar: dark navy vertical navigation; Workspace group; **Quick Profiles** module; bottom server indicator and text **Server-side paging & filtering active**.
- Quick Profiles subtitle: **Admin tracked · Audit process · Valid (last 7d)**. Each tracked row links to the Target Profile, has stage dot/domain and `<n> valid`; empty text is **No audited domains tracked. Click Edit to add.** The **Edit** button opens Admin: Tracked Quick Profiles.
- Server indicator text is `{runningCount} auditing · {queuedCount} queued` when either count is nonzero, else **All audits done**. Dot is blue if any running, amber if queued (and none running), otherwise green.
- Main content gets a page-specific title/subtitle and action area. No actual global header, username, account identity, or **Log out** control exists in the app shell. A generated screenshot illustration contains a mock “Signed in as” label, but that is screenshot art only, not a shell feature.
- Toasts are appended to `#toast-root`, fade/remove after about 4.2 s plus 220 ms transition. Copy, queue, refresh, and validation actions use toast feedback.
- Modal content is rendered into `#modal-root`; overlays close according to each modal’s backdrop behavior. Global Escape closes an open popover first, otherwise the modal. Clicking outside popovers closes them.

## 2. Data model and API

### 2.1 Database generation and persistence

`createInitialDatabase()` deterministically creates seeded target, subdomain, credential, and audit data using `mulberry32(20261121)`, but timestamps are relative to current runtime `Date.now()`. It includes enriched and unenriched targets, queued/running/done/no-audit cases, multiple subdomains/login pages, and varied records. UI edits mutate the in-memory objects; selected data is persisted in `localStorage` under the exact keys listed below. There is no network request/database service.

### 2.2 Entity shapes

Types below are the actual logical shape; fields may be null/absent where noted.

**Target (`DB.targets[]`)**

| Field | Type / values | Meaning |
|---|---|---|
| `domain` | string | Target domain; primary identity used for route and joins. |
| `suffix` | string | Domain suffix such as `.com`, `.co.uk`. |
| `enriched` | boolean | Whether target-level enrichment exists. |
| `business` | string or `null` | Business/sector label; editable. |
| `company` | string or `null` | Company/legal name; editable. |
| `nationality` | ISO-like country code string or `null` | Flag/code display; editable. |
| `language` | string or `null` | Language label; editable. |
| `subdomains` | array of Subdomain | Target’s discovered subdomains. |
| `technologiesByCategory` | array of `{ category: string, technologies: TechnologyDetection[] }` | Precomputed target-level tech grouping used for lists/filtering and Overview. |
| `technologies` | array of `{ name: string, version: string|null, category: string, count: number }` | Precomputed target-level detections/frequency, sorted by count descending then name. UI treats target-level stack as read-only. |
| `loginPages` | string[] | Derived URLs from subdomains with nonblank `loginPage`. |
| `discoveredAt` | ISO timestamp string | Target discovery time. |

`getTargetRow()` projects additional derived fields: `record_count`; `sensitivity_high`, `sensitivity_medium`, `sensitivity_low`, `sensitivity_not_detected`; `sensitivity_levels` (present levels); `sensitivity_score` (High×100000 + Medium×1000 + Low×10 + Not detected); `subdomain_names`; `tech_categories`; `tech_strings` (`name [version] [category]` formatting, with category bracket only when set).

**Subdomain (`target.subdomains[]`)**

| Field | Type / values | Meaning |
|---|---|---|
| `subdomain` | string | Fully qualified hostname. |
| `loginPage` | string, possibly empty | Login URL; inline editable, blank means no login page. |
| `sensitivity` | `High`, `Medium`, `Low`, `Not detected`, or `null` | Sensitivity of this login page. UI displays dash when no URL. |
| `technologies` | array of `{ name: string, version: string|null, category: string }` | Subdomain stack; editable via grouped technology modal. |
| `technology` | string (often primary technology; may be empty) | Compatibility/legacy primary name, retained with the stack. |

The initial spec provides a primary technology per subdomain, then generated stack entries add 2–3 pool technologies (ensures at least three where possible); duplicate names are removed case-insensitively. Category defaults through `getTechCategory()`, unknown names fall into **Miscellaneous**.

**Technology detection**

- Target detection: `{name, version, category, count}`. `count` is an integer generated for each enriched target’s named detection; it is the count used for “×N” frequency/repetition badges, not a distinct target count.
- Subdomain stack entry: `{name, version, category}`; no count field in the stack.
- Category group: `{category, technologies:[...]}`.
- Overview groups detections per category and technology name; target count uses a distinct domain set. `usage` sums `tech.count || 1`; version sub-breakdown includes `version` (nullable), distinct `targetCount`, and summed `usage`. Category `totalUsage` sums detection counts. Sort order: categories by target count desc, totalUsage desc, category asc; technologies by targetCount desc, usage desc, name asc; versions by targetCount desc, usage desc, version descending (string comparison). The overview chips do not split same technology into separate version chips.
- Technology categories in the code:
  - **JavaScript frameworks:** React, Next.js, Nuxt.js, Vue.js, Angular.
  - **Web frameworks:** Spring Security, Spring Boot, Symfony, Ruby on Rails, Laravel, ASP.NET, Django, FastAPI, .NET Core, SAP NetWeaver.
  - **Programming languages:** Node.js, Java, Go, PHP, TypeScript, Python.
  - **Security & IAM:** Okta, ForgeRock, ADFS, Keycloak, Auth0, Shibboleth, Azure AD, Clerk, BankID, Fortinet, Ivanti, OpenSSL.
  - **CDN & WAF:** Cloudflare, Akamai, AWS WAF, Fastly, AWS CloudFront, Varnish, F5 BIG-IP, Citrix ADC.
  - **Web servers:** Nginx, Apache, HAProxy.
  - **Databases & Caching:** PostgreSQL, Oracle DB, Redis, MySQL, SQL Server, Kafka.
  - **CMS & Ecommerce:** WordPress, SAP Commerce, Moodle, Magento, Drupal, PrestaShop, Salesforce.
  - **DevOps & Infrastructure:** Kubernetes, GitLab, Terraform, Docker, Exchange, Citrix.
  - **Miscellaneous:** Webpack, Open Graph, Stripe, and any unmapped technology.
- `pickTechVersion(name, seedStr)` chooses deterministic version from a specific variant list where defined; otherwise the fixed version table; otherwise `null`. The multiple-version variant sets in the file are: React `18.3.1 / 18.2.0 / 17.0.2`; Next.js `14.2.5 / 14.1.4 / 13.5.6`; Node.js `20.17.0 / 18.20.4 / 22.8.0`; Okta `2026.10 / 2025.12 / 2024.09`; PostgreSQL `16.4 / 15.8 / 14.13`; Java `21.0.4 / 17.0.12 / 11.0.24`; Spring Security `6.3.3 / 6.2.6 / 5.8.14`; Spring Boot `3.3.4 / 3.2.9 / 2.7.18`; Keycloak `25.0.4 / 24.0.5 / 22.0.5`; Vue.js `3.5.6 / 3.4.38 / 2.7.16`; Nuxt.js `3.13.2 / 3.11.2 / 2.18.1`; Nginx `1.27.1 / 1.26.2 / 1.24.0`; Go `1.23.1 / 1.22.7 / 1.21.13`; Symfony `7.1.4 / 6.4.12 / 5.4.44`; PHP `8.3.11 / 8.2.23 / 8.1.29`; Angular `18.2.3 / 17.3.12 / 16.2.12`; HAProxy `3.0.4 / 2.9.10 / 2.8.11`; Ruby on Rails `7.2.1 / 7.1.4 / 7.0.8`; Auth0 `2.4 / 2.3 / 2.1`; Redis `7.4.0 / 7.2.5 / 7.0.15`; WordPress `6.6.2 / 6.5.5 / 6.4.3`; Laravel `11.23.0 / 10.48.20 / 9.52.16`; MySQL `8.4.2 / 8.0.39 / 5.7.44`; TypeScript `5.6.2 / 5.5.4 / 5.3.3`; Kubernetes `1.31.1 / 1.30.4 / 1.29.8`; Apache `2.4.62 / 2.4.59 / 2.4.57`; GitLab `17.4.1 / 17.2.7 / 16.11.9`; Terraform `1.9.5 / 1.8.5 / 1.7.5`; Docker `27.2.0 / 26.1.4 / 25.0.6`; Fortinet `7.4.4 / 7.2.9 / 7.0.15`; ASP.NET `8.0.8 / 7.0.20 / 6.0.33`; .NET Core `8.0.8 / 7.0.20 / 6.0.33`; Django `5.1.1 / 5.0.9 / 4.2.16`; F5 BIG-IP `17.1.1 / 16.1.4 / 15.1.10`; SQL Server `2022 / 2019 / 2017`; Kafka `3.8.0 / 3.7.1 / 3.6.2`; Python `3.12.6 / 3.11.10 / 3.10.15`; FastAPI `0.115.0 / 0.112.2 / 0.109.2`; Magento `2.4.7 / 2.4.6 / 2.4.5`; Drupal `10.3.5 / 10.2.9 / 9.5.11`; Webpack `5.95.0 / 5.91.0 / 5.89.0`; OpenSSL `3.3.2 / 3.0.15 / 1.1.1w`; Open Graph `2.1 / 2.0 / 1.1`.
- When no variant set applies, the fixed-version table is: ForgeRock `7.5.0`; ADFS `2019`; Akamai `3.2`; Oracle DB `19c`; SAP NetWeaver `7.52`; Exchange `2019 CU14`; AWS WAF `2.0`; Fastly `2.1`; SAP Commerce `2211`; Citrix ADC `14.1`; Moodle `4.4.3`; Shibboleth `5.1.3`; Azure AD `Entra v2`; Citrix `2402`; Clerk `5.6.0`; BankID `6.0`; Stripe `2025-09`; Varnish `7.5.0`; PrestaShop `8.1.7`; Salesforce `61.0`. Cloudflare and AWS CloudFront explicitly map to null. Other unmapped names (including names that have no variant or fixed entry) also return null.
- `recomputeTargetTechnologies(target)` counts occurrences by lowercased tech name across subdomain stacks; count increments once per stack entry, latest encountered nonnull version replaces version, then results sort by count desc/name asc. `updateSubdomainTechnologies()` currently persists the edited subdomain stack but deliberately leaves the precomputed target-level `technologiesByCategory` and `technologies` unchanged.

**Credential record (`DB.records[]`)**

| Field | Type / values | Meaning |
|---|---|---|
| `id` | string, `REC-` plus zero-padded serial | Record identifier. |
| `target` | string | Parent target domain. |
| `subdomain` | string | Parent subdomain. |
| `url` | string | Login URL; synced when URL is edited to another nonblank URL. |
| `sensitivity` | one of four values above, normally string | In seed, null subdomain sensitivity falls back to `Medium` for a record. |
| `username` | string | Visible username. |
| `password` | string | Visible plaintext password in every record table; there is no reveal/mask toggle. Copy icon exists where specified. |
| `status` | `untried`, `valid`, `invalid` | Credential validation status. |
| `discoveredAt` | ISO timestamp string | Record discovery. |
| `validatedAt` | ISO timestamp or `null` | Set when validation occurs; null before checked. |

**Audit job (`DB.audits[]`)** — one job per target + login-page URL, not one per target.

| Field | Type / values | Meaning |
|---|---|---|
| `id` | string `AUD-{number}` | Job ID. |
| `loginPage` | string | Login URL key. |
| `sensitivity` | `High`, `Medium`, `Low`, `Not detected` (fallback `Medium`) | Login-page sensitivity snapshot. |
| `target` | string | Parent domain. |
| `subdomain` | string | Parent subdomain. |
| `stage` | `queued`, `running`, `done` | Queue/execution stage. |
| `priority` | integer 0–10 inclusive | Higher value is earlier. |
| `createdAt` | ISO timestamp | Queue/job creation. |
| `startedAt` | ISO timestamp or `null` | Process start. |
| `endedAt` | ISO timestamp or `null` | Process end. |
| `screenshots` | Screenshot[] | Successful login screenshot records, max 3 generated by progression. |

**Screenshot**: `{id:string, username:string, capturedAt:ISO string, dataUri:string}`. `dataUri` is generated inline SVG data. It depicts a mock authenticated dashboard; it is not an external image or actual browser capture. Audit Monitor and profile show up to two thumbnail buttons and `+N` if more; click opens lightbox.

**Subdomain comment**: `{id:string, author:string, timestamp:ISO string, text:string}`. Comments are keyed in `DB.subdomainComments` by `domain::subdomain`, shown newest-first; add-comment uses author default **Alex Mercer**.

**Other DB fields**: `trackedProfiles:string[]` contains distinct audited domains chosen for Quick Profiles. `getTechCategory(name)` returns the mapping above or `Miscellaneous`. `buildScreenshotDataUri(...)` is an inline-data helper.

### 2.3 Counters, stages, and relationships

For a domain (or a domain + login URL), count records by status:

- `total` = all matching records.
- `valid` = records whose `status === "valid"`.
- `invalid` = records whose `status === "invalid"`.
- `unchecked` = all other records (`untried` in the modeled status set).
- `checked = valid + invalid`.
- Invariant: `checked + unchecked === total`.
- Audit job `total_records`, `checked`, `unchecked`, `valid`, `invalid` are derived from records matching that job’s `target` and `loginPage` URL. `countSubdomainRecords()` instead counts by parent target + subdomain.

Domain audit stage derives from jobs: no jobs => `null`; any `running` job => `running`; otherwise any `queued` job => `queued`; otherwise `done`. Profile `hasAuditRun` is true when at least one login-page job is `running` or `done` (queued-only is not a run). Seed has per-login-page stage splitting for running domains: first login page may be `done`, last may be `queued`, middle pages `running`.

`tickAudits()` simulates progress: each running job checks at most two untried records per tick; each gets random 25% valid / otherwise invalid and current `validatedAt`; valid may add screenshot until three. A running job with no remaining untried records becomes done and receives `endedAt`. If current running jobs < 5, highest-priority queued job (ties older `createdAt`) is promoted. Re-enqueueing a completed job resets its matching records to untried, clears their validation timestamps and screenshots, and sets job queued; requeueing another existing job updates priority and stage/timestamps if needed.

### 2.4 Sensitivity

Exact levels: **High**, **Medium**, **Low**, **Not detected**; null is allowed on a subdomain with no URL, and display is `—`. Sensitivity belongs to subdomain/login-page and is copied to associated credential records and audit jobs. Target summary counts only subdomains with nonblank login URL; any such URL not High/Medium/Low counts as Not detected. On login URL edit, blank URL clears sensitivity to null; adding a URL to a subdomain with no sensitivity assigns `Medium`. Login URL change updates matching records and jobs only when old and new URLs are both nonblank; sensitivity edit updates linked records and jobs. Target List sensitivity column is a four-count compact group labeled **High**, **Med**, **Low**, **N/D**; overview, profile, records, and audit views use literal `Not detected` label.

## 3. Per-page behavior

### 3.1 System Overview

Title **System Overview**. Subtitle: **Live operational monitoring across targets, credentials, and audits · Click any metric, chart, or row to drill through.**

**Global filters and refresh**

- `Period`: buttons **7d**, **14d**, **30d**, **90d**; default `30d`.
- `Granularity`: **Daily**, **Weekly**, **Monthly**; default `Daily`.
- `Target`: searchable text input `Search domain…` with datalist of all target domains; substring matching (not exact-only); `×` clears when populated.
- No visible Audit State or Sensitivity slicer. API supports those optional filters, but render currently calls it with period/granularity/target only.
- `Reset filters` appears only if range != 30, granularity != daily, or target string nonempty; resets those fields plus hidden stage/sensitivity state to defaults.
- Refresh strip shows `Updated HH:MM:SS`, colored dot (green when refresh enabled, amber off), refresh now button and select **Auto: Off**, **Every 15s**, **Every 30s**, **Every 60s**, **Every 5m**. Default 30s. Both refresh timer and manual refresh call `tickAudits()` and update last-refresh time. Timer rerenders only while Overview is active and no modal is open. Manual action toast: **System overview refreshed.**

**Six KPI cards**

1. **Total Targets** = filtered targets; subline `{enrichedTargets} enriched ({enrichedPct}%)`; period delta is new targets current period vs previous equivalent period. Click => Target List.
2. **Credential Records** = matching records; subline checked and untried; period delta = newly discovered records in current vs previous period. Click => Credential Records `status=all`.
3. **Audits Pipeline** = filtered audit job count; subline done / queued / running; delta based on created jobs in current vs previous period. Click => Audit Monitor.
4. **Valid Credentials** = count of valid matching records; subline valid rate of checked (`valid/(valid+invalid)`, percent to one decimal; 0 if no checked); delta compares valid records validated in current vs previous period. Click => Credential Records `status=valid`.
5. **Login Page URLs** = filtered subdomain login URLs; subline URLs with at least one screenshot and percentage. Delta compares newly discovered login URLs over current vs prior period. Click => Audit Monitor filtered to done.
6. **New This Period ({period}d)** displays `+newRecordsThisPeriod` as large number and `+newTargets` / `+newRecords` detail; combined delta compares total new targets + new records current vs previous. Click => Target List.

Delta calculation: both 0 => `0%`; previous 0/current >0 => `+100%`; otherwise percentage change rounded to one decimal, with ▲/▼/— and green/up, red/down, flat semantics. Period comparison uses current selected length and immediately preceding equal-length interval. Enrichment percentage rounded integer.

**Three time-trend charts**

- **Activity Over Time**: inline SVG paired record-processed and audit-processed bars; header total records/audits across buckets. “Processed” records are those with `validatedAt`, grouped by validation time; audit event assigned using `endedAt || startedAt || createdAt`. Legend **Records processed** => Credential Records checked; **Audits processed** => Audit Monitor.
- **Valid Credential Discovery**: inline SVG green bars, valid records with `validatedAt`, grouped by validation time; **Valid credentials found (click to inspect)** => Credential Records valid.
- **Queue Depth Over Time**: SVG stacked bars queued backlog and running load snapshots at bucket end; header `Now {queued} · Peak {peakQueue}`. Legend **Queued backlog** => Audit Monitor queued; **Active running** => Audit Monitor running.
- Bucket rules: daily by default, one-day buckets for ranges ≤30 days, 3-day buckets when daily selected and range >30; weekly count is at least 4 / `ceil(days/7)`; monthly count is clamped 3–6 based on `ceil(days/30)+2`. Axis labels use short month/day; tooltips include labels and counts. Charts have accessible SVG `<title>` tooltips.

**Three distribution/cycle widgets**

- **Audit Status Breakdown** donut for credential records: **Valid**, **Invalid**, **Untried** and center total. Click slice/legend => Credential Records filtered to matching status.
- **Sensitivity Distribution** stacked bar by login-page URL count, categories High/Medium/Low/Not detected, percent to one decimal; empty message **No login URLs**. Segments/legend clickable => Target List sensitivity filter. Segment labels only shown when share ≥14%; colors: High red `#dc2626`, Medium amber `#d97706`, Low teal `#0f766e`, Not detected slate `#64748b`.
- **Audits by State** horizontal bars **Done**, **Running**, **Queued**, counts and percentage of total. Each row => Audit Monitor matching stage.
- Average Audit Duration is not rendered as a widget, although duration distribution/stat calculations remain in `queryOverview` return data. No standalone duration chart in current page.

**Latest Valid Credentials (Last 5)**

- Most recently validated valid records, at most five, sort by validatedAt (fall back discoveredAt), linked to matching audit job for screenshot.
- Columns in order, all shown by default: **Target**, **Login URL**, **Sensitivity**, **Username**, **Password**, **Screenshots**, **Validated At**. Visibility button `Columns (X/7)`, with Show all in popover.
- Target links to Target Profile. Login URL is clipped with full URL title. Username and plaintext password have copy icons (no reveal/mask). Screenshots show job thumbnails or `—`. Validated timestamp uses locale date/time formatting. Button **View all valid ({validCount}) ↗** => records status valid.
- Top-left count uses valid count and shown row count. Empty text: **No valid credentials match the current filter.**

**Top-10 rank lists**

- **Top Targets by Credential Records**: up to 10, descending record count; bar scaled to max; row click => Credential Records filtered by exact target.
- **Top Targets by Valid Credentials**: up to 10, descending valid count, then valid rate, then domain; displays valid count and checked/rate details as coded; click => records for target and valid status.
- **Top Targets by Login Pages**: up to 10, descending login page count, subdomain count, domain; displays `{n} login / {n} sub`; click => target profile.
- Empty states: **No matching targets.**

**Top Technologies by Usage (Grouped by Category)**

- Full-width widget; category groups sorted by distinct target count descending, then usage descending, then category name ascending.
- Each category heading shows `{targetCount} target(s) · {unique tech count} tech`, category heading click => Target List category filter.
- One compact chip per technology name, not per version; chip shows technology name and distinct target count. Tooltip identifies target/version counts. Chip click opens `overview-tech-versions` modal.
- Technology sorting within category: distinct target count desc, summed usage desc, name asc. Version modal sorts version entries by distinct target count desc, usage desc, version desc; displays proportional bar, rank, version (or **Version not detected**), target count, percentage of technology’s total targets and `×usage` detections. Per-version **Filter Targets ↗** uses technology + version filter; modal primary **Go to Target List ({n} targets) ↗** uses technology name + category, preserving active Overview target as main search. Close via Close/icon/outside backdrop.
- Empty message **No enriched technologies in current filter.**
- Earlier “Top Technology Categories” widget is not present.

### 3.2 Target List

Title **Target List**. Subtitle **Search, filter, inspect targets and submit selected domains into the audit queue.** Top action **Send to Audit Queue ({selectedCount})** disabled while selection empty.

**Scope/default/query behavior**

- Initial page 1, page size 10, sort `Record Count` descending, main search blank, no category selected, column filters off, advanced panel closed, default `Has login page` scope ON, default visible columns all on, selection empty.
- `Has login page` switch includes only targets having at least one subdomain with a nonblank URL. Badge shows `{withLoginPages}/{all}`; off shows `All {all}`. Turning it off allows no-login-page targets.
- Main search placeholder **Search target / domain name…**; case-insensitive substring of domain only.
- **Tech Categories** popover (`Tech Categories (N)` when selected), title and list say **match any**: target remains if it uses at least one selected category. Search input **Filter categories…**, checkbox per category and target count; Clear button when selected; no-results **No matching categories.**
- **Column Filters** opens inline filter row for visible columns. Number examples `>=2 or 1-3`; sensitivity examples `high, med>=1`, supports level tokens High/h, Medium/Med/m, Low/l, Not detected/nd/not_detected/unknown and comma-separated conditions (all parts required); Login Pages uses case-insensitive regex against any URL and invalid regex is ignored (matches all rather than error). Other fields substring match. Number supports plain exact number, `>=`, `<=`, `>`, `<`, `=`, and inclusive `lo-hi`.
- **Advanced Search** visual builder/manual query panel detailed in Shared Components.
- Active filters render chips and per-filter ×; **Clear all** clears target filters.
- Target query sorts and paginates after filtering, page size choices 10, 20, 50, 100, 200. Main search/category/inline/advanced filters operate in the JavaScript `ServerAPI.queryTargets` then pagination is applied.

**Columns (order; all visible initially)**

1. Checkbox (always present, not part of visibility control): row select; select-all checkbox selects visible current-page domains only.
2. **Target (Domain)**: link to `#target/{domain}`.
3. **Record Count**: count button `{n} records →`; click => Credential Records for target, status all.
4. **Sensitivity**: four compact count pills **High**, **Med**, **Low**, **N/D** with zero-state styling; title includes full level counts.
5. **Business**: value or **Not enriched**.
6. **Subdomains**: inline list preview and count; click opens list viewer.
7. **Login Pages**: inline preview and count; click opens list viewer.
8. **Technologies**: names preview and total; click opens grouped-by-category technology viewer.
9. **Nationality**: inline SVG flag + country code; unknown code is plain monospace; empty `—`.
10. **Language**: language or `—`.
11. **Suffix**: suffix pill.

Sort by clicking any visible column heading. Sensitivity sort uses weighted score High×100000 + Medium×1000 + Low×10 + Not detected. Column popover says **Visible Columns**, toggles each table field, has **Show all**, and prevents hiding the last visible field. Displayed as `Columns (X/10)` (checkbox is not counted). Empty table: **No targets match your search** / **Adjust your search query or clear active filters.**

**Selection/bulk audit action**

- Select individual rows; checkbox in header selects/deselects all target rows on current page. Selections are maintained in a Set across pages/filters until cleared or enqueued.
- Selection bar: `{n} target(s) selected for audit`, **Clear selection**, **Queue Selected for Audit**. Both top action and selection button open same audit warning/tree modal.

**List cell viewer**

- Empty list displays `—`. Subdomain/login list preview uses first two items and ellipsis if list length >2 or joined text >26 chars; count badge when truncated. Tech list preview uses first two names and ellipsis under same thresholds and displays total count badge. Click opens searchable modal; details in Modals.

### 3.3 Credential Record List

Page title **Credential Record List**; target-specific breadcrumb when filtered: **Targets / {domain} / Credential Records**. Target badge and status badge appear when applicable. Subtitle **Browse credential records with audit status filtering, column controls, and manual/visual logical queries.**

**Defaults and filters**

- Initial page 1, page size 20, sort Target ascending, status filter `all`, all six columns visible; no advanced/column filters.
- Main search placeholder **Search target, url, or username…**; case-insensitive substring over target, URL, username (not password/subdomain).
- Status segmented choices: **All**, **Untried**, **Checked**, **Unchecked**, **Valid**, **Invalid**. `Checked` means valid OR invalid; `Unchecked` and `Untried` both mean `status=untried`.
- Exact route prefilters: target/domain, subdomain, URL (case-insensitive exact), status. Filter chips each clear independently.
- **Domain Filters** (parent-target enriched fields) always available: Business text/datalist substring; Company text/datalist substring; Nationality select with **All Nationalities** then distinct target codes (code — country name); Language select with **All Languages** then distinct target languages; Tech Categories any-of multi-select with searchable categories/counts and Clear; Login pages regex text input with example `sso|admin`, case-insensitive, invalid regex ignored; Sensitivity select **All Sensitivity**, **High**, **Medium**, **Low**, **Not detected**. Enriched filters use parent target values; selected sensitivity compares record sensitivity.
- Column Filters and Advanced Search as shared rules. Column sensitivity select offers High/Medium/Low (does not include Not detected in that inline column-filter select); status select offers All, untried, checked, unchecked, valid, invalid.
- Active filters form removable chips; **Clear all** clears record filters. Main and all filters combine with AND.

**Columns (all shown initially, in order)**

1. **Target (Domain)** — link to Target Profile.
2. **URL** — full URL text in clipped mono cell with title.
3. **Sensitivity** — badge (High / Medium / Low / Not detected; null `—`).
4. **Username** — plain monospace text.
5. **Password** — plaintext monospace plus copy icon; no mask or reveal toggle.
6. **Audit Status** — status badge `untried`, `valid`, or `invalid`.

Column heading sorting is available for each visible field; default Target ascending. Column visibility control `Columns (X/6)` and **Show all**, cannot hide all fields. Page-size choices 10, 20, 50, 100, 200. Empty message **No credential records found** / **Try widening your status filter or clearing search criteria.**

### 3.4 Audit Monitor

Title **Audit Monitor**. Subtitle **Keyed by login page URL. Click any counter to drill down or click screenshots to inspect successful logins.**

- Right side states **Auto-refresh: 1 min · Updated HH:MM:SS**, and **Queue Targets** link to Target List.
- Four stat cards: **Queued Login Pages** (“Ordered by queue priority (0–10)”); **Running Login Pages** (“Actively validating credentials”); **Completed Login Pages** (“100% of records checked”); **Total Login Page Jobs** (“Click any counter or thumbnail to inspect”). Counts are unfiltered global job counts (the stage tabs/search filter table only).
- Stage tabs: **All Jobs**, **Queued**, **Running**, **Done**, with counts. Search placeholder **Filter by login URL, target, or subdomain…**; additionally searches sensitivity. No separate target filter on this page.
- Initial page 1, page size 20, stage filter all, search blank, sort stage ascending, every column visible. Table page sizes 10/20/50/100/200.
- Columns in order: **Login Page URL**, **Sensitivity**, **Target (Domain)**, **Subdomain**, **Priority**, **Process Start Date**, **Process End Date**, **Audit Records**, **Screenshots**. Column visibility `Columns (X/9)` / Show all; headings sortable. Default stage sort uses running, queued, done order in ascending and priority descending as tie-break; date blanks sort as zero. Priority numbers; screenshot count; Audit Records by total then valid.
- Login Page URL cell shows URL plus stage badge and progress bar showing valid and invalid percentages relative to total records; tooltip says Checked `checked/total`. Sensitivity badge. Target is link to Target Profile. Priority pill `P{n}`; styling tiers high at ≥8, med at ≥5, else neutral; title says 0–10 higher = earlier. Dates shown `YYYY-MM-DD HH:mm` local time or `—`, title is locale string. Audit Records cell has clickable pills **Total**, **Checked**, **Unchecked**, **Valid**, **Invalid**; each opens filtered audit-bucket modal for that target/subdomain/URL. Screenshot cell shows up to two click-to-open thumbnails + `+N`; no shots = `—`.
- Empty table: **No audit jobs in this stage** / **Select targets from the Target List to enqueue new login-page audits.**
- Automatically ticks all audit jobs every 60,000 ms, updates timestamp and rerenders only if Audit Monitor active and no modal open.

### 3.5 Target Profile

Route `#target/{domain}`. Header breadcrumb **Targets / {domain}**, title **Target Profile**, top-right **Queue for Audit** button (opens audit tree for this target). Missing domain state: title **Target Not Found**, message **No target found for "{domain}"**, button **Return to Target List**.

**Identity + enrichment card**

- Shows domain, suffix, derived audit status or **Not audited**, and **Enriched** or **Unenriched** badge. If unenriched, text **Enriched metadata is not available for this domain.** and **Add Enriched Data** edit CTA. Enriched target text: **Enriched target intelligence shown below.**
- Total Credential Records number and **Detail** link opening new tab to `#records?target={domain}` with status all; preview sandbox navigates in-app.
- Enriched Data panel is rendered if target enriched or editing. Fields: **Business**, **Company**, **Nationality**, **Language**, **Sensitivity (Login Pages)** count pills (**High**, **Medium**, **Low**, **Not detected**), **Technologies (Most Frequent)**.
- Edit control supports inline Business text + datalist, Company text, Nationality country select (`— Unspecified —`, code — name; retains unknown existing code option), Language text + datalist. Save trims fields and uppercases nationality; any nonempty value marks enriched. Cancel resets edit without save. This UI does not edit target technologies.
- Technology summary sorted frequency descending, initially top 3; pills show name, optional `v{version}`, and `×count`. **Show all N** / **Collapse**, `+N more`; expanded panel title **All Detected Technologies (N) — Grouped by Category (N)**, category cards, name/version or `n/a`, frequency bar and `×count`; no detections => **None detected**.

**Audit Results box (always present)**

- If any login-page job is running/done: header **Audit Results**, derived domain badge, login page count, **View in Audit Monitor →**. Shows target progress `checked / total` and percent plus progress bar, then cards **Checked**, **Unchecked**, **Invalid**, **Valid**. Each card has **More info** link opening new tab to records prefiltered by this target and bucket/status.
- Includes **Per-Login-Page Audit Breakdown** with stage filter chips **All**, **Queued**, **Running**, **Done** and counts, search **Filter login URL or subdomain…**, `Columns (X/8)`, all columns visible, sortable/pageable. Columns: **Login Page URL**, **Sensitivity**, **Subdomain**, **Priority**, **Process Start Date**, **Process End Date**, **Audit Records**, **Screenshots**. No Target column because profile already scopes it. Cells and audit-bucket drill-through match Audit Monitor. Page size default 10.
- If domain stage queued and no running/done: status notice with badge queued and `{n} login pages queued`, top-priority `P{max}`; text says results appear once execution begins. **View in Audit Monitor →**. No result counters/table at this point.
- If never queued/audited: **Not audited**, text **Not queued and never audited** and **This domain is not in the audit queue and has never started auditing.**, plus **Queue for Audit**.

**Subdomains & Login Pages table**

- Card heading **Subdomains & Login Pages** and total subdomain badge. Search placeholder **Filter subdomains, URLs, or tech…**; case-insensitive substring over hostname, login URL, sensitivity, technology name/version (and legacy primary technology). Table-top count shows total vs filtered. `Columns (X/8)`; all shown by default.
- Columns in exact order: **Subdomain**, **Login Page**, **Sensitivity**, **Technologies**, **Records**, **Comments**, **Audit Status**, **Queue for Audit**.
- Subdomain hostname monospace. Login Page: URL text or **No login page**, always an edit icon; inline form with URL input, placeholder `https://{subdomain}/login (blank to clear)`, **Save**, **Cancel**. No external link; it is text.
- Sensitivity badge if URL exists, otherwise `—`.
- Technologies: versioned entries preview first two, ellipsis for >2 or text >28 chars, count badge; click opens editable grouped-by-category modal. If no technologies: **Add tech** button opens same modal.
- Records: integer button; click opens all records audit-bucket modal filtered by target + subdomain + URL. No URL gives empty URL filter while target/subdomain filter still applies.
- Comments: newest comment preview `Author: text`, else **No comments**; button shows count or **Add**, opens comment modal.
- Audit Status: `—` if no login URL; existing job stage badge; otherwise **Not audited**.
- Queue for Audit: no URL => disabled **Queue for Audit** with title to add URL; already queued => disabled **In Queue** with priority; all other stages including running/done or no job => active **Queue for Audit**, opens one-subdomain audit confirmation modal. This means queue action remains available for a subdomain whose current job is not queued.
- Empty search: **No matching subdomains.**

## 4. Shared interaction rules and components

### 4.1 Advanced Search (Target List and Credential Record List)

Button is **Advanced Search**; panel title **Advanced Search**. Closed by default. Visual rules begin with `WHERE`; subsequent conditions choose AND or OR. Each rule supports a per-rule **NOT** toggle, column selector, operator selector, value input, and remove-condition icon (cannot remove the final row). Buttons: **Add condition**, **Reset**, **Apply Query**.

- AND binds tighter than OR; visual rules become OR groups of AND-ed rules. NOT negates a rule.
- Supported visual operators by type:
  - string: contains, does not contain, equals, not equals, starts with, ends with, matches regex.
  - list: any item contains, no item contains, has exact item, item starts with, item ends with, matches regex.
  - number: `>=`, `<=`, `>`, `<`, `=`, `!=`, between (inclusive; bounds normalized).
  - enum: is, is not.
  - multiselect: any of (at least one), none of.
- Manual query textarea label **Manual Query Expression**. Initially synced from visual rules; typing gives **Manual edit active** and **Sync from rules**. Live syntax status: **✓ Valid syntax**, **✗ {error}**, or `AND binds tighter than OR · supports ( )`. Apply via **Apply Query** or Ctrl+Enter (Meta+Enter also supported). Example hints are literal in source: targets `business contains "Bank" AND NOT (suffix = ".se") OR record_count >= 30`; records `target contains "shopnova" AND (status = "valid" OR username contains "admin") AND NOT url contains "vendor"`.
- Parser supports parentheses, AND, OR, NOT; `=`, `==`, `!=`, `>=`, `<=`, `>`, `<`; contains, not contains, starts_with, ends_with; between X and Y (`and`, `..`, or `to` separator); `regex`, `matches`, `matches_regex`, `=~`; any_of/in, none_of/not_in. It resolves aliases target/domain/records and normalizes names. Invalid syntax is shown and not applied; manual query takes precedence over visual rules when set.
- Defaults: Target rule `business contains [blank]`, AND, not negated; Records rule `username contains [blank]`, AND, not negated. Blank rule values are inactive. Reset restores one such rule and empties applied/manual state.
- Column list shown at bottom is all advanced searchable keys, including Target `tech_categories` and sensitivity count helper fields, Records parent-target enrichment keys.

### 4.2 Column visibility, sorting, pagination, count bars

- Reused **Columns (X/Y)** popover: **Visible Columns**, checkboxes, **Show all**. At least one data column must stay visible; attempted last hide triggers toast **At least one column must remain visible.**
- Initial visibility: every actual table column shown. Persisted in current state for session; no localStorage persistence for column visibility.
- Server table footer supports page-size **10, 20, 50, 100, 200**, Prev/Next, numbered pages with ellipses; indicates **Server-side · {ms}ms**. Tables reset page to 1 as filters change. List/bucket modals use separate page size control but same values.
- `renderTableTopBar` provides top-left count: table lists with pagination show **Showing X–Y of Z records** or **0 records**; non-paginated table can show **Showing N of M records**; otherwise `{N} records` (singular when one). Some UI labels call target/job counts “records” because the generic component is shared.
- Sort arrows shown; click toggles sort direction (first click behavior follows state); Overview ranking is fixed-order, not table-sort UI.

### 4.3 Password, copy, date, and list rules

- Passwords are plaintext in Credential Record List, audit-bucket modal, Overview Latest Valid Credentials, and any other row showing password. No masked value and no reveal toggle exist in this file. Copy icon copies the value. Overview also has username copy icon; other username cells generally do not.
- Clipboard API is preferred; fallback uses temporary textarea + `execCommand('copy')`. Success toasts `{Label} copied to clipboard.`; failure toast **Copy blocked by sandbox.**
- `formatTimestamp`: locale date/time, numeric year, abbreviated month, 2-digit day, hour and minute. Audit date cells: local `YYYY-MM-DD HH:mm`, title locale string; null/invalid => `—`. Overview refresh time locale `HH:MM:SS`.
- List cells: short inline previews; click opens a modal with client-side case-insensitive search. Filter input focus/caret is restored on rerender by DOM element ID.
- Most UI is stateful client-side over in-memory arrays. `queryTargets`, `queryRecords`, `queryAudits` filter/sort/page in JavaScript and return result metadata/elapsed time; “Server-side paging & filtering active” is prototype display copy.
- `login_pages` regex filters are lenient: invalid RegExp is ignored and never throws to user. Case-insensitive regex. Other search terms generally case-insensitive substring.
- Route hash supports prefilters; in-app target/record/audit drill-through explicitly clears relevant prior filters and sets prepared filters; external new-tab links have preview fallback.

### 4.4 Admin Quick Profiles

Modal **Admin: Tracked Quick Profiles** is opened by sidebar **Edit**. Eligibility is distinct domains present in Audit process (`DB.audits`); targets without jobs are excluded. Modal text states tracked domains monitor valid credentials discovered in last 7 days. Search **Filter audited domains…**, `Columns (X/3)`, all shown; table has selection checkbox column **Track**, then configurable **Audited Domain**, **Audit Stage**, **Valid (Last 7d)**. Row click toggles; checkboxes toggle. Valid cell shows `{n} valid ({totalValid} total)`. Search client-side. Buttons **Clear all**, **Cancel**, **Save Tracked Domains (N)**; save deduplicates and restricts to audited domains and writes localStorage. Default tracked domains: `shopnova.com`, `cloudforge.io`, `novamed-clinic.de`, `edge-vpn-cluster.net`, `quantumbank.ch` (filtered to those still audited when loaded). Empty text: **No audited domains match your search.**

### 4.5 Audit refresh and queue model

- Audit Monitor refresh fixed at 60 seconds; Overview refresh user-selectable default 30 seconds. Timers stop/restart on changed Overview interval; zero disables it. Refresh updates simulated jobs.
- Queue concurrency cap: five running jobs. Highest priority starts first; ties use oldest creation time. Priority constrained/clamped 0–10; missing/invalid input normalizes to 0 at fallback update; audit priority displayed P0–P10.
- New jobs are per login page URL. Requeue existing done job resets related records to untried and clears screenshots, timestamps; queue action for queued current job is disabled in profile table.

## 5. Modals and dialogs

### 5.1 Generic list viewer

Trigger: Target List Subdomains or Login Pages cell. Title is `Subdomains — {domain}` or `Login Pages — {domain}`; badge total. Client-side search **Search items…**, filtered count `N / M`, **No items match "{query}".** when empty. Each item monospace with Copy button. Footer **Copy All** (newline-separated) and **Done**; backdrop/icon closes.

### 5.2 Target technology viewer

Trigger: Target List Technologies cell. Title is `Technologies — {domain}`, total badge. Client-side search technology name/version/category; groups by category. Group order by summed usage descending then category; entries by count descending then name. Each entry shows name, version or `n/a`, frequency bar, `×count`, copy item. Footer **Copy All** (formatted category lines) and **Done**. No-match text **No technologies match "{query}".** Closing via Done/icon/backdrop.

### 5.3 Subdomain technology editor modal

Trigger: Profile Technologies cell or **Add tech**. Title **Technologies — {subdomain}**, total badge. Search name/version/category; category groups sorted by number of technologies descending then category; names alphabetical within category. If no stack: **No technologies recorded for this subdomain yet.** If search no matches: **No technologies match "{query}".**

- Add form: required technology-name field placeholder `Add technology (e.g. Nginx)`, optional Version, category select **Category (auto)** plus known/all category choices, **Add**. Empty category auto-maps category or Miscellaneous.
- Existing entry controls: edit, copy, remove. Edit fields Technology name required, Version optional, Category select; **Save** and **Cancel**. Delete removes item. `updateSubdomainTechnologies` cleans names, version blank => null, category blank => auto category, updates primary `technology`, persists subdomain override. Target-level precomputed technology rollup remains unchanged/read-only.
- Footer **Copy All**, **Done**. Search stays client-side; rerenders restore focus.

### 5.4 Audit submission confirmation/tree checklist

Trigger: Target List selected queue action, Target Profile Queue for Audit, or per-subdomain Queue for Audit. Modal title **Confirm Audit Submission**. Warning copy: **Long-running process warning:** submission initiates active credential validation against each selected subdomain’s login page; review checklist and priorities. Scrollable tree shows domains and their login-page subdomains; only subdomains with nonblank login URL are children. Domain with no URL shows **No login pages** / “No subdomains with login page URLs available to audit.”

- Overall **Fallback Queue Priority (0–10)** slider + number, default 5. Labels: P≥8 **Urgent**, P≥5 **Normal**, else **Low**. Cascade is Subdomain → Domain → Fallback; higher = earlier.
- Tree summary: **Targets & Subdomains Checklist (N subdomains across N targets · N records)**; buttons **Select all**, **Unselect all**. Parent checkbox controls all its child login pages and supports native indeterminate display. Child checkbox toggles individual URL.
- Each parent row domain + `checked/total subdomains`, selected record sum. Optional domain priority number 0–10; blank inherits fallback. Domain input disabled when no selected child. Each child shows subdomain, `{n} rec`, login URL, effective inherited priority label (`P#`, `Domain P#`, `Fallback P#`), optional priority field; unchecked child priority disabled. Entering priority clamps 0–10; blank means inherit.
- `openAuditQueueModal` defaults all candidate subdomains checked in tree as built; `openSingleTargetAuditModal` same for one domain; single-subdomain launch builds one checked child. Confirmation uses child priority if provided, else domain priority if provided, else fallback. If none selected, toast **Select at least one subdomain to submit to the audit queue.** and leaves modal open. **Cancel** / close/backdrop discards. **Confirm & Enqueue N Subdomains** disabled at zero; on success enqueues/updates each URL job, clears Target List selection, closes, renders, toast **Enqueued N login page(s) into the audit queue.** with action link **Open Audit Monitor →**.

### 5.5 Audit bucket / record preview

Trigger: Audit Monitor or profile Audit Records pills, profile Records integer. Filter scope target and optional subdomain/URL; bucket: `all`, `checked`, `unchecked`, `valid`, `invalid`. Title `{subdomain || target} — {bucket label}`; labels **All Records**, **Checked Records (Valid + Invalid)**, **Unchecked Records (Untried)**, **Valid Records**, **Invalid Records**; URL printed underneath if supplied; total badge.

Columns all visible by default and visibility control `Columns (X/5)`: **URL**, **Sensitivity**, **Username**, **Password**, **Status**. Default sort username ascending; server-query simulation pagination, page size defaults 10 and options 10/20/50/100/200. Password plaintext + copy; Status badge. Empty **No records in this bucket.** Footer has page/total, page size, Prev/Next, **Close**, **More details**. More details is a new-tab link to Credential Record List with target/status/subdomain/URL prefilters; sandbox falls back in-app.

### 5.6 Screenshot lightbox

Trigger: screenshot thumbnail or `+N`. Modal title **Successful-Login Screenshot**, index `N / total`; shows login URL, **User: {username}**, capture time, full SVG image. When >1: thumbnail strip selectable; **← Previous** and **Next →** disabled at ends. At one image footer shows target and subdomain. **Close** or backdrop closes. Missing job/screenshots yields no modal content. Screenshots are data URI and may represent seeded successful records; at most 3 per job.

### 5.7 Subdomain comments

Trigger: Comments button on profile. Title **Comments — {subdomain}**, count badge. Displays author initials avatar, author, formatted timestamp, comment text. Empty text: **No comments yet for {subdomain}. Add the first note below.** Form has **Author:** input default **Alex Mercer**, textarea `Add a comment for {subdomain}…`, **Close**, **Add Comment**. Empty trimmed text is not saved. Add writes comment with current timestamp/new ID, prepends it, persists under `audit_console_sub_comments_v1`, clears draft and toasts **Comment added to {subdomain}.** Close/backdrop discards unsaved draft.

### 5.8 Overview technology version modal

Trigger: click overview technology chip. Shows `{technology}`, category badge, subtitle `Version distribution sorted by target count · N targets · ×N total detections`. Version rows ranked; includes name/version or **Version not detected**, target count, share percentage, usage count, proportional horizontal bar, **Filter Targets ↗** per version. Main button **Go to Target List (N targets) ↗**; closes modal and applies category + technology-name filter, and carries active Overview target as Target List main search. Version-specific button passes `technology + version` string as the target technology column filter. Close button/icon/backdrop.

## 6. Fidelity: visual and responsive semantics

### 6.1 Color/state meanings

Light Enterprise Console palette (CSS custom properties): app `#f8fafc`, white surface, subtle `#f1f5f9`, selected `#eff6ff`, border `#e2e8f0`, primary text `#0f172a`, secondary `#475569`, muted `#64748b`, accent blue `#2563eb`, accent hover `#1d4ed8`.

- Valid: green text `#047857`, background `#ecfdf5`, border `#a7f3d0`.
- Invalid: rose text `#be123c`, background `#fff1f2`, border `#fecdd3`.
- Untried: slate text `#475569`, background `#f1f5f9`, border `#cbd5e1`.
- Checked aggregate: indigo text `#4338ca`, background `#eef2ff`, border `#c7d2fe`.
- Queued: amber text `#b45309`, background `#fffbeb`, border `#fde68a`; dot amber.
- Running: blue text `#1d4ed8`, background `#eff6ff`, border `#bfdbfe`; running badge has blue dot.
- Done: green badge (`badge-done`; same completion/valid semantic family).
- Warning: amber/brown text `#92400e`, background `#fffbeb`, border `#fcd34d`.
- Sensitivity: High red, Medium amber, Low teal, Not detected slate; zero summary counts use neutral zero class.
- Queue priority pill: `high` for ≥8, `med` for ≥5, neutral below 5. Priority warning modal fallback label is Urgent/Normal/Low at those same thresholds.
- Selection uses pale blue row fill; positive valid rates and successful credentials green.

### 6.2 Responsive behavior

- Main shell is flex layout; viewport meta included. Sidebar and main layout adapt at CSS breakpoints 1420px, 1280px, 900px, 820px, and 640px.
- At max 900px the Overview KPI grid collapses to one column on phones and chart/layout grids adapt; at narrower widths toolbars, headers, modal controls, priority rows, and tag lists wrap. At max 640px additional compact/mobile adjustments apply. Data tables use `.table-wrap` overflow behavior rather than removing their columns automatically; user controls column visibility.
- Overview three-column chart/rank groups use responsive grid rules; full-width technology widget stays one card with wrapping chips.
- Modal/tree content has bounded height and vertical scrolling; audit tree can scroll across multiple targets/subdomains.

## 7. Flat completeness checklist

- [ ] Browser title, English document, viewport meta, single-page hash routing.
- [ ] Supported hashes: overview, targets, records + query params, audits, target profile.
- [ ] Sidebar Workspace nav labels, active states, badges, Quick Profiles, server indicator.
- [ ] Confirm app shell has no username header and no log-out control.
- [ ] Shell brand, page title/subtitle/action regions, modal root, toast behavior, Escape/outside-click behavior.
- [ ] Deterministic in-memory seed generation; localStorage hydration/persistence; no network API.
- [ ] Target entity fields and derived target-row fields.
- [ ] Subdomain entity fields, URL/sensitivity relationship, technology stack shape.
- [ ] Technology categories, variants/version behavior, count/frequency and category-group calculations.
- [ ] Credential record fields and plaintext password behavior.
- [ ] Audit job fields, URL-keyed job relationship, screenshots; comment entity and storage.
- [ ] Tracked Quick Profile storage and audited-domain eligibility.
- [ ] Exact sensitivity values and null/no-URL behavior; target/subdomain/record/audit placement.
- [ ] Exact credential counters: total, checked, unchecked, valid, invalid; invariant.
- [ ] Domain audit-stage precedence; profile’s queued-only / run distinction.
- [ ] Audit timer, Overview timer, tick batch size, random validation, screenshot cap, concurrency/priority ordering.
- [ ] Overview filter bar defaults, ranges, granularities, target datalist, reset/refresh controls.
- [ ] Six Overview KPI labels, formulas, deltas, click-throughs.
- [ ] Three Overview time charts, bucket rules and drill-through legends.
- [ ] Three Overview distribution charts and empty/drill-through behavior.
- [ ] Overview latest-five credentials exact columns, screenshot/copy/link/empty behavior and visibility.
- [ ] Three Overview top-target lists, ranking order, metric, and click-through.
- [ ] Overview full-width technology-by-category widget, target-count sorting, unified names, version modal and prepared filters.
- [ ] Target List defaults, login-page scope toggle, main search, technology-category selector.
- [ ] Target List column-filter operators, numeric shorthand, sensitivity syntax, lenient Login Pages regex.
- [ ] Target List Advanced Search defaults, active chips, clear-all behavior.
- [ ] Target List exact column sequence, rendering, links, cell previews, count controls, sorting.
- [ ] Target List checkbox row selection, page select-all, selected bar, queue actions.
- [ ] Credential Record List defaults, route prefilters, main search, status tabs and semantics.
- [ ] Credential Record parent-target Business/Company/Nationality/Language/category/login-regex/sensitivity filter bar.
- [ ] Credential Record column filter behavior and advanced parent-target searchable fields.
- [ ] Credential Record exact six columns, rendering, sorting, copy behavior, visibility, empty state.
- [ ] Audit Monitor exact stage tabs, KPI cards, search fields, default sort/page state and auto-refresh.
- [ ] Audit Monitor exact nine columns and all counter/date/screenshot cell behavior.
- [ ] Target Profile identity/enriched fields, editing, sensitivity summary, frequency chips/expansion.
- [ ] Target Profile audit results state for running/done, queued-only, never-audited, and missing target.
- [ ] Target Profile per-login-page audit table: filters, columns, sorting, pagination and drill-through.
- [ ] Target Profile Subdomains & Login Pages exact eight columns, filter behavior and empty state.
- [ ] Inline login URL editing, URL synchronization, sensitivity behavior, multi-version technology editor, records preview and comments.
- [ ] Shared Advanced Search operators, Boolean precedence, manual parser syntax/errors, keyboard shortcuts and active query precedence.
- [ ] Shared visible-column popovers, at-least-one-column rule, defaults, reset-all, count labels.
- [ ] Shared pagination sizes, page controls, server-meta display and top-left record counts.
- [ ] Generic list modal search/copy/close.
- [ ] Target technology modal grouping/search/copy.
- [ ] Subdomain technology editor add/edit/delete/copy/category/version operations.
- [ ] Audit confirmation tree selection, indeterminate parent state, scroll, priority cascade/default, confirm/cancel behavior.
- [ ] Audit bucket modal bucket labels, exact five columns, paging, and prepared More details URL.
- [ ] Screenshot lightbox image, metadata, thumbnail navigation, bounds, close behavior.
- [ ] Subdomain comment modal fields, author default, timestamp, empty state, save behavior.
- [ ] Overview technology version modal ordering, counts, bars, percentages, buttons, filters.
- [ ] Password plaintext/no reveal toggle and copy fallback/error behavior.
- [ ] Date/time formats, focus/caret restoration, toast timings, lenient regex errors.
- [ ] Exact semantic colors/states and responsive breakpoints/wrapping/table overflow.
