from collections import Counter
from decimal import Decimal
import json
import re

from django.db import connection
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import NotFound, ValidationError

from offline_technology import engine_client

from . import engine_profile
from .query_filters import NEGATED, NUMBER, TEXT, bad_filter, compile_advanced, filter_budget, number_filter, text_matches


# Columns that only exist in the domain *detail* response. When a query touches one of
# them the detail rows have to be read before filtering/sorting; otherwise the flat list
# is enough and details can be fetched for the visible page only (avoids an N+1 storm).
DETAIL_COLUMNS = {
    "subdomains", "login_pages", "technologies", "tech_categories", "sensitivity",
    "first_subdomain", "first_login_page", "technologies__0__name",
}


def target_summaries(params):
    """Flat domain rows from Engine (a few paged calls), with cheap filters applied."""
    scope = params.get("target") or params.get("domain")
    search = (params.get("search") or params.get("q") or "").casefold()
    rows = []
    for row in engine_client.collection("domains/"):
        domain = row["domain"]
        if scope and scope.casefold() != domain.casefold() or search not in domain.casefold():
            continue
        if params.get("business") and params["business"].casefold() != (row["business"] or "").casefold():
            continue
        rows.append(row)
    return rows


def _ast_columns(node, found):
    if not isinstance(node, dict):
        return
    column = node.get("column")
    if isinstance(column, str):
        found.add(column)
    for key in ("left", "right", "expr"):
        _ast_columns(node.get(key), found)


def needs_detail(params):
    """True when filtering/sorting cannot be done from the flat list alone."""
    if any(params.get(key) for key in ("category", "technology", "sensitivity")):
        return True
    if params.get("loginPages") not in (None, "all"):
        return True
    ordering = params.get("ordering", "")
    if any(key.lstrip("-") in DETAIL_COLUMNS for key in ordering.split(",")):
        return True
    # Advanced search needs the full row shape even when it only names summary fields.
    if params.get("advanced"):
        return True
    found = set()
    try:
        _ast_columns(json.loads(params.get("advanced") or "null"), found)
    except ValueError:
        return True  # Let the normal validator report the bad expression.
    return bool(found & DETAIL_COLUMNS)


def order_summaries(rows, params):
    """Order flat summaries by list-only fields, ready for pagination."""
    columns = {
        key: (lambda row, field=key: row.get(field))
        for key in ("domain", "business", "company", "nationality", "language")
    }
    columns["suffix"] = lambda row: ""
    rows = sorted(rows, key=lambda row: row["domain"].casefold())
    return _ordered(rows, params.get("ordering", ""), columns)


def target_details(summaries):
    """Fetch nested domain detail only for the rows that will be displayed."""
    rows = []
    for summary in summaries:
        try:
            rows.append(engine_profile.target_data(engine_profile.get_domain(summary["domain"])))
        except NotFound:
            continue  # The domain was removed after the list read.
    return rows


def target_rows(params, summaries=None):
    """Full nested rows for queries that need detail data for filtering/sorting."""
    rows = list(summaries if summaries is not None else engine_client.collection("domains/"))
    result = []
    for row in rows:
        domain = row["domain"]
        try:
            target = engine_profile.target_data(engine_profile.get_domain(domain))
        except NotFound:
            continue  # The domain was removed after the collection read.
        if params.get("loginPages") != "all" and not target["loginPages"]:
            continue
        categories = params.getlist("category")
        if categories and not any(item["category"] in categories for item in target["technologies"]):
            continue
        if technology := params.get("technology"):
            version = params.get("version")
            if not any(item["name"] == technology and (
                not version or item["version"] == (None if version == "Unspecified" else version)
            ) for item in target["technologies"]):
                continue
        if params.get("sensitivity"):
            continue  # Engine does not supply per-login-page sensitivity.
        result.append(target)
    return result


def _regex_matches(pattern, values):
    with connection.cursor() as cursor:
        cursor.execute("SELECT EXISTS (SELECT FROM unnest(%s::text[]) AS item WHERE item ~* %s)", (values, pattern))
        return cursor.fetchone()[0]


def _target_condition(column, operator, value, second):
    if not value.strip():
        return lambda row: True
    if column == "record_count" or column in {
        "sensitivity_high", "sensitivity_medium", "sensitivity_low", "sensitivity_not_detected",
    }:
        number_filter(column, operator, value, second)  # Share validation and accepted bounds.
        first = Decimal(value)
        last = Decimal(second) if operator == "between" and second else None

        def match(row):
            actual = row.get("recordCount") if column == "record_count" else None
            if actual is None:
                return False
            if operator == "between":
                return actual >= first if last is None else min(first, last) <= actual <= max(first, last)
            return {
                "eq": actual == first, "neq": actual != first, "gt": actual > first,
                "gte": actual >= first, "lt": actual < first, "lte": actual <= first,
            }[operator]

        return match

    readers = {
        **{field: lambda row, key=field: [row[key]] if row[key] is not None else []
           for field in ("domain", "business", "company", "nationality", "language", "suffix")},
        "subdomains": lambda row: [item["subdomain"] for item in row["subdomains"]],
        "login_pages": lambda row: row["loginPages"],
        "technologies": lambda row: [item["name"] for item in row["technologies"]],
        "tech_categories": lambda row: [item["category"] for item in row["technologies"]],
        "sensitivity": lambda row: [],
    }
    if column not in readers:
        raise bad_filter("Unknown search field.")
    negate = operator in NEGATED
    operator = NEGATED.get(operator, operator)
    if operator not in TEXT and operator != "any_of":
        raise bad_filter("Unsupported text operator.")
    if operator == "regex":
        try:
            re.compile(value)
        except re.error:
            return lambda row: True
        return lambda row: _regex_matches(value, readers[column](row))
    return lambda row: any(text_matches(item, operator, value) for item in readers[column](row)) != negate


def filter_targets(rows, params):
    if encoded := params.get("advanced"):
        predicate = compile_advanced(
            encoded, _target_condition,
            lambda left, right: lambda row: left(row) and right(row),
            lambda left, right: lambda row: left(row) or right(row),
            lambda predicate: lambda row: not predicate(row),
        )
        with filter_budget(True):
            rows = [row for row in rows if predicate(row)]
    columns = {
        **{key: lambda row, field=key: row[field] for key in ("domain", "business", "company", "nationality", "language", "suffix")},
        "first_subdomain": lambda row: min((item["subdomain"] for item in row["subdomains"]), default=None),
        "first_login_page": lambda row: min(row["loginPages"], default=None),
        "technologies__0__name": lambda row: next((tech["name"] for tech in row["technologies"]), None),
        "record_count": lambda row: row.get("recordCount"),
    }
    rows.sort(key=lambda row: row["domain"].casefold())
    return _ordered(rows, params.get("ordering", ""), columns)


def _ordered(rows, ordering, columns):
    for key in reversed(ordering.split(",")):
        reader = columns.get(key.lstrip("-"))
        if reader:
            values = [(reader(row), row) for row in rows]
            present = sorted(
                ((value, row) for value, row in values if value is not None),
                key=lambda pair: pair[0].casefold() if isinstance(pair[0], str) else pair[0],
                reverse=key.startswith("-"),
            )
            rows = [row for _, row in present] + [row for value, row in values if value is None]
    return rows


def audit_rows():
    domains = {row["id"]: row["domain"] for row in engine_client.collection("domains/")}
    subdomains = {row["id"]: row for row in engine_client.collection("subdomains/")}
    rows = []
    for job in engine_client.collection("bruteforces/"):
        subdomain = subdomains.get(job["subdomainId"])
        domain = domains.get(subdomain["domainId"]) if subdomain else None
        if domain:
            rows.append(engine_profile.audit_data(job, domain, subdomain))
    return rows


def filter_audits(rows, params):
    if scope := params.get("target"):
        rows = [row for row in rows if row["target"].casefold() == scope.casefold()]
    if search := (params.get("search") or params.get("q") or "").casefold():
        rows = [row for row in rows if any(search in row[key].casefold() for key in ("target", "subdomain", "loginPage"))]
    dates = {}
    for key in ("from", "until", "snapshot"):
        if value := params.get(key):
            try:
                parsed = parse_datetime(value)
            except ValueError:
                parsed = None
            if parsed is None:
                raise ValidationError({key: "Enter a valid timestamp."})
            dates[key] = parsed.date().isoformat()
    def event_day(row):
        if params.get("dateField") == "processed":
            return row["endedAt"] or row["startedAt"] or row["createdAt"]
        return row["createdAt"]

    if "from" in dates:
        rows = [row for row in rows if event_day(row) and event_day(row) >= dates["from"]]
    if "until" in dates:
        rows = [row for row in rows if event_day(row) and event_day(row) < dates["until"]]
    if at := dates.get("snapshot"):
        stage = params.get("atStage")
        if stage not in ("queued", "running", "done"):
            raise ValidationError({"atStage": "Choose a historical audit stage."})
        rows = [row for row in rows if row["createdAt"] and row["createdAt"] < at and _stage_at(row, at) == stage]

    fields = {
        "Login Page URL": "loginPage", "Sensitivity": "sensitivity", "Target (Domain)": "target",
        "Subdomain": "subdomain", "Priority": "priority", "Process Start Date": "startedAt",
        "Process End Date": "endedAt", "Audit Records": "total",
    }
    if params.get("sensitivity") or params.get("column.Screenshots"):
        rows = []
    for label, field in fields.items():
        if term := params.get("column." + label):
            rows = [row for row in rows if row[field] is not None and term.casefold() in str(row[field]).casefold()]

    stages = Counter(row["stage"] for row in rows)
    stages["all"] = len(rows)
    if (stage := params.get("stage")) and stage != "all":
        rows = [row for row in rows if row["stage"] == stage]
    ranks = {"running": 0, "queued": 1, "done": 2}
    rows.sort(key=lambda row: (ranks.get(row["stage"], 3), -row["priority"], int(row["id"])))
    sort_fields = {
        "login_page__url": "loginPage", "login_page__sensitivity": "sensitivity",
        "login_page__subdomain__hostname": "subdomain", "login_page__subdomain__target__domain": "target",
        "priority": "priority", "started_at": "startedAt", "ended_at": "endedAt",
        "created_at": "createdAt", "total": "total", "valid": "valid",
    }
    columns = {key: lambda row, field=field: row[field] for key, field in sort_fields.items()}
    return _ordered(rows, params.get("ordering", ""), columns), stages


def _stage_at(row, day):
    if not row["startedAt"] or row["startedAt"] >= day:
        return "queued"
    return "done" if row["endedAt"] and row["endedAt"] < day else "running"
