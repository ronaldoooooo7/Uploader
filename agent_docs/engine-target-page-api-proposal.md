# Proposal — Engine "Target List page" API (2026-12-01)

> Proposal for the Engine team. Uploader's Target List currently reads a flat domain list and
> then fetches the nested detail of **every** domain before paginating. This document proposes a
> single server-side page endpoint in Engine that returns fully projected rows with filters and
> sorting applied there. No Uploader code changes are part of this document.

## 1. Problem and evidence

- Uploader calls `GET /api/domains/` (flat, 50 rows/page, 545 domains → 11 calls).
- For each domain it calls `GET /api/domains/<domain>/` to get subdomains, login URLs and
  technologies, then filters/sorts in Python and paginates 10 rows.
- Measured: **21 Engine calls / 778 ms** for one page of 10 rows after the current mitigation
  (details for the visible page only). Before: ~556 calls. Any Advanced Search or nested sort
  still needs all details, restoring the N+1.
- Engine's `/api/domains/` OPTIONS states it is a *flat, paginated, queryable list* with exact
  filters, `field__isnull`, and multi-column ordering on listed fields only. It does not support
  nested expansion, `page_size`, `include`/`expand`, or boolean search.

## 2. Proposed endpoint

```
GET {ENGINE_BASE_URL}/api/domains/page/
X-API-KEY: <shared key>

Query parameters (all optional unless marked):
  page                  integer >= 1, default 1
  page_size             integer 1..200, default 20
  search                case-insensitive substring on domain (and company/business if desired)
  domain / target       exact domain match
  business, company, nationality, language, suffix, enrichStatus
                        exact match (case-insensitive) on the listed domain fields
  subdomain             exact / contains match on nested subdomain hostname
  login_page            regex on nested login URL (invalid regex ignored, per Uploader convention)
  technology, category  exact nested technology name / category name
  sensitivity           exact nested sensitivity level (if Engine owns it)
  discovered_after, discovered_before, last_try_after, last_try_before
                        ISO-8601 date bounds on domain timestamps
  ordering              comma-separated whitelisted keys, `-` prefix = descending
  advanced              JSON AST (section 4) for boolean search

Response 200:
{
  "count": 545,
  "page": 1,
  "page_size": 10,
  "next": <url|null>,
  "previous": <url|null>,
  "results": [ <DomainPageRow>, ... ]
}
```

Keep `/api/domains/` and `/api/domains/<domain>/` unchanged — other Engine consumers and Uploader
profile/target-detail code use them. This endpoint is additive.

`<DomainPageRow>` must be the full projected row Uploader needs for one table row:

```json
{
  "id": 265,
  "domain": "shopify.com",
  "enrichStatus": "done",
  "business": "E-commerce", "company": "...", "nationality": "US", "language": "en",
  "suffix": "com",
  "errorDescriptions": [], "lastTry": "2026-11-30T18:45:57Z",
  "subdomains": [
    {
      "id": 6, "subdomain": "www", "loginUrl": "https://.../login",
      "sensitivity": "high",
      "technologies": [
        {"version": "20.12", "technology": {
          "id": 46, "name": "Nuxt.js",
          "categories": [{"id": 31, "name": "JavaScript frameworks"}]
        }}
      ]
    }
  ]
}
```

This is exactly the shape `GET /api/domains/<domain>/` returns today, so Uploader's existing
`target_data()` projection works unchanged.

## 3. Ordering keys to support

`domain`, `business`, `company`, `nationality`, `language`, `suffix`, `enrichStatus`, `lastTry`,
`first_subdomain`, `first_login_page`, `technologies__0__name`, `sensitivity_score`,
`record_count` (see section 5). Unknown keys are ignored (fall back to `domain`) — the same
lenient behaviour as Uploader's other tables.

## 4. Boolean Advanced Search (same AST Uploader already produces)

Example:

```json
{"type":"AND",
 "left":{"type":"COND","column":"domain","operator":"contains","value":"sbi"},
 "right":{"type":"NOT","expr":{"type":"COND","column":"status","operator":"equals","value":"invalid"}}}
```

- Nodes: `{"type":"AND"/"OR","left":<node>,"right":<node>}`, `{"type":"NOT","expr":<node>}`,
  `{"type":"COND","column":...,"operator":...,"value":...,"value2":...}`.
- Operators: `contains`, `not_contains`, `equals`, `not_equals`, `starts_with`, `ends_with`,
  `regex`, `any_of`, `none_of`, `gt`, `gte`, `lt`, `lte`, `between`, `eq`, `neq`,
  **`exists`, `not_exists`** (proposed 2026-12-08, pending Engine sign-off).
- `exists` / `not_exists` carry `value: "*"` (no other value is required). Semantics: the field
  is present and nonblank; for list fields (`subdomains`, `login_pages`, `technologies`,
  `tech_categories`, `sensitivity`) it means at least one nonblank element/related row. Manual
  syntax `business: *` maps to `exists`, `business: !*` and `business is empty` to `not_exists`.
- Columns: `domain`/`target`, `business`, `company`, `nationality`, `language`, `suffix`,
  `subdomains`, `login_pages`, `technologies`, `tech_categories`, `sensitivity`,
  `status`, `record_count`, `discoveredAt`, `validatedAt`.
- Bounds (mirroring Uploader): expression ≤ 16,000 chars, ≤ 60 nodes, depth ≤ 14; invalid input
  → 400 with `{"advanced": "<reason>"}`.

Uploader already has compilers for this AST (`query_filters.compile_advanced` for PostgreSQL and
`elastic_query.advanced_filter` for Elasticsearch); the Engine endpoint would add a third backend.

## 5. Credential counts (`record_count`)

Engine does **not** currently have credential counts — Uploader reads them from Elasticsearch.
Two options for the contract:

1. **Recommended:** Uploader enriches the returned page with ES counts (one ES `terms` call for
   the page's domains). Filtering/sorting by `record_count` across *all* rows then requires
   either a separate clearly-documented limitation or an Engine-side count field.
2. Engine exposes/stores a per-domain credential count; then `record_count` filters and sorts can
   be fully server-side.

Please confirm which option Engine can support.

## 6. Performance / acceptance criteria for Engine

- One request returns one page with all nested data: no per-domain follow-up calls from Uploader.
- `page_size=10` over ≥500 domains: < 300 ms server-side and a single HTTP round trip from
  Uploader.
- Filters and ordering are applied in the database, not in Python after the fact.
- Indexes on `domain`, `subdomain.domain_id`, `domain_technology.subdomain_id`, plus the columns
  used by ordering/filters.
- Auth: same `X-API-KEY` as today; the key never appears in URLs or browser requests.

## 7. Uploader integration plan (after Engine agreement)

- Add `engine_client.page(params)` returning the response above; keep `collection()` for the
  audit console and other consumers.
- Feature flag in Uploader: `ENGINE_PAGE_API=true` uses the new endpoint, `false` keeps the
  current page-scoped mitigation as a fallback.
- Remove the local filter/sort compilers from the Target List path only when the Engine endpoint
  covers all supported columns; keep them for sample/fixture mode.

## 8. Open questions for the Engine team

1. Endpoint name: `/api/domains/page/` acceptable, or extend `/api/domains/` with `include`?
2. Maximum `page_size`, and is `count` always exact?
3. Does Engine own sensitivity, or should Uploader keep it null?
4. Can Engine provide `record_count`, or does option 5.1 apply?
5. Should the boolean AST be accepted verbatim (section 4), or would Engine prefer a different
   filter DSL? Verbatim avoids a second translation layer.
