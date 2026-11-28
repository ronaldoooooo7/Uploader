# Audit console Phase 2 review

The acceptance items below follow [feature-inventory.md §7](feature-inventory.md#7-flat-completeness-checklist). D62 approves the Uploader shell and permits plaintext and copy only for synthetic samples. The final spec replaces the reference's in-browser data ownership and write behavior with API reads and guarded writes.

| Inventory line | Status | Evidence and remaining gap |
|---|---|---|
| 447 | ✅ | Audit document title, English/viewport and reference hash redirects are present in `audit-console.tsx`, `index.html` and `router.tsx`. |
| 448 | ✅ | Supported hashes resolve to the native pages and preserve prefilters. Unknown fragments on audit routes fall back to Target List. The Uploader skip link still targets main content. |
| 449 | ✅ | The Uploader sidebar keeps the approved order, active profile links, global counts, running badge styling, and the running/queued indicator. Live record counts use a count-only Elasticsearch request. |
| 450 | ✅ | D62 retains the shared Uploader account header and Log out. |
| 451 | ✅ | The shared Uploader branding is approved. Page subtitles, refresh and copy feedback, and Ant Design modal dismissal are in place. |
| 452 | ✅ | The PostgreSQL seed command loads a deterministic fixture and authenticated HTTP replaces the browser data source. Quick Profile preferences remain browser-local. |
| 453 | ⚠️ | PostgreSQL stores the target details and technology stack. The complete derived row projection is still assembled across the API and UI. |
| 454 | ✅ | Subdomain stack, legacy technology and login-page sensitivity are persisted. Profile rows and queue selection distinguish multiple login URLs on the same hostname. |
| 455 | ⚠️ | Seeded categories, counts and versions are in PostgreSQL and the Overview uses usage tie-breaks. Generator-level version parity has not been independently reproduced. |
| 456 | ✅ | The API supplies synthetic plaintext only in sample mode. The live response shape omits credential values. |
| 457 | ⚠️ | Jobs, screenshot metadata and comments are persisted. Live screenshot payload and exact URL identity constraints are incomplete. |
| 458 | ✅ | Quick Profiles keep local preferences and restrict selection to audited domains. The editor is superuser-only. |
| 459 | ✅ | Four levels, no-URL null display, weighted comparison and paginated PostgreSQL sensitivity sorting exist. |
| 460 | ✅ | Audit job projections expose total, checked, unchecked, valid and invalid. The DB constraint and API test verify the arithmetic. |
| 461 | ✅ | Target Profile derives domain stage, distinguishes queued-only from an audit run, and handles missing targets. |
| 462 | ⚠️ | Both view timers refresh data. Opt-in worker progression advances seeded jobs only. Worker timing and the reference timer-driven random sequence differ. |
| 463 | ✅ | Period and granularity use segmented buttons. Refresh intervals, the indicator and manual feedback are in place. Target text applies on Enter or click under D63. |
| 464 | ✅ | Six cards show scoped counts, period comparisons, directional delta styling and prepared drill-throughs. The period card shows both new targets and new records. |
| 465 | ✅ | Paired, single and stacked bars link to exact filter windows. Chrome verified daily widths for all four periods, weekly counts, monthly boundaries and a real drill-through total. |
| 466 | ✅ | The donut, sensitivity stack and stage bars expose matching counts and links. Chrome verified category share, sensitivity drill-through and the empty login-page state. |
| 467 | ✅ | Latest five has visibility controls, counts, URL clipping with the full value in a tooltip, locale timestamps, sample copy controls, screenshots and View all. |
| 468 | ✅ | Three top-ten rankings use separate responsive cards, the reference tie-breaks and prepared drill-throughs. |
| 469 | ✅ | Overview lists sorted category groups and one chip per technology name. Each chip shows its distinct target count and opens the version distribution. |
| 470 | ✅ | Target defaults to login-page scope and domain-only search. The category popover shows per-category counts for the loaded inventory, supports search and applies match-any semantics. |
| 471 | ✅ | Numeric shorthand, compound sensitivity filters and forgiving login-page regex run in PostgreSQL before pagination. Text stays in draft until Apply or Enter. |
| 472 | ✅ | Business is the default rule. URL filters, rules and applied manual queries have removable chips. Reset restores defaults. |
| 473 | ✅ | Target columns use the reference order and contain bounded cell previews, nationality flags and suffix pills. PostgreSQL sample sorting covers the visible columns. |
| 474 | ✅ | Selection is preserved across pages. The selected bar and top action both open the reference checklist. Queue writes remain guarded under D62. |
| 475 | ✅ | Six statuses, aliases, case-insensitive sample route prefilters and API paging are implemented. |
| 476 | ✅ | Sample enrichment filters include Business and Company autocomplete, country codes with English names, language, category counts, sensitivity and login regex. Text waits for Apply or Enter. |
| 477 | ✅ | The sample builder and inline column filters submit a Boolean expression that runs in PostgreSQL before pagination. |
| 478 | ✅ | The sample table has six columns, visibility, clipped URLs, synthetic copy, status badges, and PostgreSQL sorting on each column. Live metadata omits credential values. |
| 479 | ✅ | Four global stat cards and scoped stage tabs use API counts. Stage ordering, page size 20, search, and the 60-second refresh are in place. |
| 480 | ✅ | Nine columns include URL progress, priority, locale dates, counter drill-throughs and thumbnails. Server sorting handles null dates and Total Records ties. |
| 481 | ✅ | Profile identity includes suffix, stage, enrichment, record count, inline fields, sensitivity summary, and expandable grouped technology frequency. |
| 482 | ✅ | Running/done, queued-only, never-audited and missing-target views are distinct. |
| 483 | ✅ | The eight-column profile breakdown scopes the paginated job endpoint by target. It retains the independent page size, filters and bucket links. |
| 484 | ✅ | Eight subdomain columns have filter controls, scoped search, bounded technology previews, comment previews and independent URL keys. |
| 485 | ✅ | Inline URL draft, grouped technology editor, record previews and comments are wired to guarded actions. |
| 486 | ✅ | Boolean precedence, key apply, error feedback, type-specific operators, manual priority and the searchable-field hint are in place. |
| 487 | ✅ | Column visibility survives view remounts for the browser session, shows counts and supports Show all with a last-column warning. |
| 488 | ✅ | API pages show result ranges and measured server time. Page-size choices and filter reset to page one are in place. |
| 489 | ✅ | The generic modal retains search, individual copy, Copy All and close. |
| 490 | ✅ | The target viewer retains technology grouping, search and copy controls. |
| 491 | ✅ | The editor groups entries, supports add/edit/cancel/remove, copies individual entries or the stack, and submits drafts through the read-only guard. |
| 492 | ✅ | The scrollable queue checklist shows selected counts, warning, inherited priority and independent login URL selection. Queue requests remain guarded 501. |
| 493 | ✅ | Bucket label, five columns, sample password copy, server paging and More details prefilters are present. |
| 494 | ✅ | Thumbnail and overflow triggers, metadata, navigation boundaries and close behavior are implemented. |
| 495 | ✅ | Comments show latest preview, author, avatar, locale timestamp, empty state and guarded save. |
| 496 | ✅ | Technology chips open ranked version details and prepared filters. Selecting a filter routes to Target List and closes the modal. |
| 497 | ✅ | Synthetic passwords are plaintext and use clipboard success/error feedback with a fallback. No reveal endpoint remains. |
| 498 | ✅ | Shared timestamp formatting, lenient regex, controlled text drafts and timed refresh/copy notices are present. |
| 499 | ✅ | Reference status tones and responsive content work inside the approved Uploader shell. Chrome exercised all five views down to 320 px. |

## Remaining backend and environment checks

- The sample bootstrap remains bounded. Target and credential advanced filters and job filters operate on their paginated database endpoints.
- Elastic metadata uses a fixed document projection, a bounded search window and a single index or alias configured in the environment. The metadata overview requests totals, status, trends and rankings without fetching source documents. A real Elasticsearch deployment was unavailable for verification.
- Compose configuration validates. Full container startup remains open because the Windows host has no Docker engine pipe. The local preview uses the existing PostgreSQL service on port 5432.
- The remaining partial items are data and execution differences under the approved console contract. The backend uses persisted reference-derived rows and the optional worker instead of the HTML simulator. Production audit screenshot data and real Elastic validation are outstanding.
