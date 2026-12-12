# Proposal — Engine Target List Sensitivity Sorting (`sensitivity_score`)

> Proposal for the Engine team. Uploader's Target List page (`GET /api/audit/targets/`) needs server-side sorting by **Sensitivity** (`sensitivity_score` and `-sensitivity_score`). Because Sensitivity levels belong to Engine's login-page inventory, Uploader cannot sort across all Engine pages without scanning every Engine page. This document specifies the exact contract needed in Engine.

## 1. Current Gap

- Uploader's Target List calls Engine's `GET {ENGINE_BASE_URL}/api/target-page/`.
- Engine currently accepts `domain`, `business`, `company`, `nationality`, `language`, `enrichStatus`, `lastTry`, `first_subdomain`, `first_login_page`, and `technologies__0__name` in `ordering`, and rejects `ordering=sensitivity_score` / `-sensitivity_score` with HTTP `400`.
- Until Engine supports `sensitivity_score`, Uploader keeps Sensitivity sorting disabled in live mode (`sample` mode already supports it in PostgreSQL).

## 2. Proposed API Contract

Extend `GET {ENGINE_BASE_URL}/api/target-page/` to accept `sensitivity_score` and `-sensitivity_score` in the `ordering` query parameter:

```http
GET /api/target-page/?page=1&page_size=20&loginPages=present&enrichStatus=done&ordering=-sensitivity_score
X-API-KEY: <shared key>
```

### Accepted `ordering` values
- `-sensitivity_score`: highest sensitivity score first (most High/Medium/Low login pages at top), tie-broken by `domain ASC`.
- `sensitivity_score`: lowest sensitivity score first (0 / Not detected at top), tie-broken by `domain ASC`.

## 3. Scoring Formula

Match Uploader's existing weighted count over each target's **login-page subdomains** (subdomains where `loginUrl` is non-null and non-blank; subdomains without a login page contribute `0`):

$$
\text{sensitivity\_score} =
  100000 \times c_{\text{high}}
  + 1000 \times c_{\text{medium}}
  + 10 \times c_{\text{low}}
  + 1 \times c_{\text{not\_detected}}
$$

Where:
- $c_{\text{high}}$ = count of distinct login-page subdomains with `sensitivity = "high"`
- $c_{\text{medium}}$ = count of distinct login-page subdomains with `sensitivity = "medium"`
- $c_{\text{low}}$ = count of distinct login-page subdomains with `sensitivity = "low"`
- $c_{\text{not\_detected}}$ = count of distinct login-page subdomains with `sensitivity` missing, null, or `"not_detected"`

Example Django ORM annotation (matches Uploader's `ConsoleTargetList`):

```python
login_filter = Q(subdomains__login_url__isnull=False) & ~Q(subdomains__login_url="")
weight = (
    Count("subdomains", filter=login_filter & Q(subdomains__sensitivity="high"), distinct=True) * 100000
    + Count("subdomains", filter=login_filter & Q(subdomains__sensitivity="medium"), distinct=True) * 1000
    + Count("subdomains", filter=login_filter & Q(subdomains__sensitivity="low"), distinct=True) * 10
    + Count(
        "subdomains",
        filter=login_filter & (Q(subdomains__sensitivity="not_detected") | Q(subdomains__sensitivity__isnull=True) | Q(subdomains__sensitivity="")),
        distinct=True,
    )
)
```

With deterministic secondary ordering `domain ASC` (`order_by("-sensitivity_score", "domain")` or `order_by("sensitivity_score", "domain")`).

## 4. Response & Performance Expectations

- Response JSON shape stays unchanged (`count`, `next`, `previous`, `results`).
- `sensitivity_score` does not need to be added to the JSON row (Uploader only needs Engine to sort by it), though including it optionally is harmless.
- Sorting must run in SQL/database (not in Python across all rows), alongside existing filters (`loginPages`, `enrichStatus`, `search`, `category`, `technology`, `sensitivity`, etc.).

## 5. Uploader Integration After Engine Deployment

Once Engine supports `ordering=sensitivity_score` and `ordering=-sensitivity_score` on `/api/target-page/`:
1. Enable `Sensitivity: "sensitivity_score"` unconditionally in `TargetList`'s `remote.ordering` map (`frontend/src/features/audit/audit-tables.tsx`).
2. `engine_tables.target_page()` (`backend/audit_inventory/engine_tables.py`) already forwards `ordering` verbatim to Engine, so no backend proxy changes are required.
