"""Compile the console's Boolean search tree into bounded PostgreSQL filters."""

import json
import re
from math import ceil, floor
from contextlib import contextmanager
from decimal import Decimal, InvalidOperation

from django.db import DatabaseError, connection, transaction
from django.db.models import BooleanField, Exists, OuterRef, Q
from django.db.models.expressions import RawSQL
from rest_framework.exceptions import ValidationError

from .models import LoginPage, Subdomain

TEXT = {
    "contains": "icontains", "equals": "iexact", "starts_with": "istartswith",
    "ends_with": "iendswith", "regex": "iregex",
}
NEGATED = {"not_contains": "contains", "not_equals": "equals", "none_of": "any_of"}
NUMBER = {"eq": "exact", "neq": "exact", "gt": "gt", "gte": "gte", "lt": "lt", "lte": "lte"}
ENRICHMENT = ("business", "company", "nationality", "language", "suffix")
RECORD_FIELDS = {
    "domain": "login_page__subdomain__target__domain", "url": "login_page__url",
    "subdomain": "login_page__subdomain__hostname", "status": "status", "username": "username",
    **{field: "login_page__subdomain__target__" + field for field in ENRICHMENT},
}
TARGET_FIELDS = {field: field for field in ("domain", *ENRICHMENT)}
LEVELS = {"high": "high", "medium": "medium", "low": "low", "not detected": "not_detected"}
SENSITIVITY_LABELS = {"high": "High", "medium": "Medium", "low": "Low", "not_detected": "Not detected"}


def bad_filter(detail):
    return ValidationError({"advanced": detail})


def number_filter(field, operator, value, second):
    try:
        first = Decimal(value)
        last = Decimal(second) if operator == "between" and second else None
    except (InvalidOperation, TypeError, ValueError):
        raise bad_filter("Enter a valid number.") from None
    if any(not item.is_finite() or abs(item) > 10 ** 15 for item in (first, last) if item is not None):
        raise bad_filter("Enter a finite number within range.")
    if operator == "between":
        if last is None:
            return Q(**{field + "__gte": ceil(first)})
        low, high = sorted((first, last))
        return Q(**{field + "__range": (ceil(low), floor(high))})
    if operator not in NUMBER:
        raise bad_filter("Unsupported numeric operator.")
    if operator in ("eq", "neq") and first != int(first):
        return Q(pk__isnull=operator == "eq")
    bound = ceil(first) if operator in ("gte", "lt") else floor(first)
    predicate = Q(**{field + "__" + NUMBER[operator]: bound})
    return ~predicate if operator == "neq" else predicate


def technology_filter(key, operator, value, record):
    # The identifiers are fixed. User values are bound independently by the driver.
    field = "category" if key == "tech_categories" else "name"
    table = '"audit_inventory_target"."technologies"'
    if record:
        table = "(SELECT t.technologies FROM audit_inventory_target t JOIN audit_inventory_subdomain s ON s.target_id=t.id JOIN audit_inventory_loginpage p ON p.subdomain_id=s.id WHERE p.id=audit_inventory_samplerecord.login_page_id)"
    element = f"item->>'{field}'"
    if operator == "any_of" or key == "tech_categories":
        condition = f"lower({element}) = ANY(%s)"
        bound = [[part.strip().lower() for part in value.split(",") if part.strip()]]
    elif operator == "regex":
        condition, bound = f"{element} ~* %s", [value]
    elif operator == "equals":
        condition, bound = f"lower({element}) = lower(%s)", [value]
    else:
        expressions = {
            "contains": f"strpos(lower({element}), lower(%s)) > 0",
            "starts_with": f"starts_with(lower({element}), lower(%s))",
            "ends_with": f"starts_with(reverse(lower({element})), reverse(lower(%s)))",
        }
        if operator not in expressions:
            raise bad_filter("Unsupported technology operator.")
        condition, bound = expressions[operator], [value]
    return Q(RawSQL(
        f"EXISTS (SELECT 1 FROM jsonb_array_elements({table}) item WHERE {condition})",
        bound, output_field=BooleanField(),
    ))


def exists_filter(column, record):
    """Kibana-style 'field exists': a nonblank value on simple fields, a row on list fields."""
    fields = RECORD_FIELDS if record else TARGET_FIELDS
    if column in ("login_pages", "sensitivity"):
        if record:
            return Q(login_page__isnull=False)
        rows = LoginPage.objects.filter(subdomain__target_id=OuterRef("pk"))
        if column == "sensitivity":
            rows = rows.exclude(sensitivity="")
        return Q(Exists(rows))
    if column == "subdomains":
        return (Q(login_page__subdomain__isnull=False) if record else
                Q(Exists(Subdomain.objects.filter(target_id=OuterRef("pk")))))
    if column in ("technologies", "tech_categories"):
        return Q(RawSQL(
            "EXISTS (SELECT 1 FROM jsonb_array_elements((SELECT t.technologies FROM "
            "audit_inventory_target t JOIN audit_inventory_subdomain s ON s.target_id=t.id "
            "JOIN audit_inventory_loginpage p ON p.subdomain_id=s.id "
            "WHERE p.id=audit_inventory_samplerecord.login_page_id)) item)",
            [], output_field=BooleanField(),
        )) if record else ~Q(technologies=[])
    if column in fields:
        field = fields[column]
        return Q(**{field + "__isnull": False}) & ~Q(**{field: ""})
    if not record and column in ("record_count", "sensitivity_score"):
        return Q(**{column + "__isnull": False})
    raise bad_filter("Unknown search field.")


def leaf(column, operator, value, second, record):
    if operator in ("exists", "not_exists"):
        result = exists_filter(column, record)
        return ~result if operator == "not_exists" else result
    if not value.strip():
        return Q(pk__isnull=False)
    if operator == "regex":
        try:
            re.compile(value)
        except re.error:
            return Q(pk__isnull=False)
    if not record and (column == "record_count" or column in {"sensitivity_" + level for level in SENSITIVITY_LABELS}):
        return number_filter(column, operator, value, second)
    negate = operator in NEGATED
    operator = NEGATED.get(operator, operator)
    if column in ("technologies", "tech_categories"):
        result = technology_filter(column, operator, value, record)
    else:
        lookup = TEXT.get(operator)
        if not lookup and operator != "any_of":
            raise bad_filter("Unsupported text operator.")
        fields = RECORD_FIELDS if record else TARGET_FIELDS
        if column == "login_pages" or column == "sensitivity":
            target = OuterRef("login_page__subdomain__target_id" if record else "pk")
            if column == "sensitivity":
                sensitive = [
                    level for level, label in SENSITIVITY_LABELS.items()
                    if text_matches(label, operator, value)
                ]
                result = (Q(login_page__sensitivity__in=sensitive) if record else
                          Q(Exists(LoginPage.objects.filter(subdomain__target_id=target, sensitivity__in=sensitive))))
            else:
                result = Q(Exists(login_match(LoginPage.objects.filter(subdomain__target_id=target), "url", operator, lookup, value)))
        elif column == "subdomains" and not record:
            result = Q(Exists(login_match(Subdomain.objects.filter(target_id=OuterRef("pk")), "hostname", operator, lookup, value)))
        elif column in fields:
            result = Q(**{fields[column] + "__" + lookup: value}) if lookup else Q()
            if not lookup:
                for item in value.split(","):
                    result |= Q(**{fields[column] + "__iexact": item.strip()})
        else:
            raise bad_filter("Unknown search field.")
    return ~result if negate else result


def login_match(rows, field, operator, lookup, value):
    if operator == "any_of":
        predicate = Q()
        for item in value.split(","):
            predicate |= Q(**{field + "__iexact": item.strip()})
        return rows.filter(predicate)
    return rows.filter(**{field + "__" + lookup: value})


def text_matches(label, operator, value):
    label, value = label.lower(), value.strip().lower()
    if operator == "regex":
        # Evaluate fixed, short sensitivity labels only.
        return re.search(value, label, re.I) is not None
    if operator == "equals":
        return label == value
    if operator == "starts_with":
        return label.startswith(value)
    if operator == "ends_with":
        return label.endswith(value)
    if operator == "any_of":
        return label in [part.strip() for part in value.split(",")]
    return value in label


def compile_advanced(encoded, condition, and_, or_, not_):
    if len(encoded) > 16_000:
        raise bad_filter("The search is too long.")
    try:
        tree = json.loads(encoded)
    except (ValueError, RecursionError):
        raise bad_filter("Invalid search expression.") from None
    remaining = 60

    def visit(node, depth=0):
        nonlocal remaining
        remaining -= 1
        if remaining < 0 or depth > 14 or not isinstance(node, dict):
            raise bad_filter("Search conditions are invalid or too deeply nested.")
        kind = node.get("type")
        if kind in ("AND", "OR"):
            left = visit(node.get("left"), depth + 1)
            right = visit(node.get("right"), depth + 1)
            return (and_ if kind == "AND" else or_)(left, right)
        if kind == "NOT":
            return not_(visit(node.get("expr"), depth + 1))
        if kind == "COND":
            column, operator, value = (node.get(key) for key in ("column", "operator", "value"))
            second = node.get("value2")
            if (all(isinstance(item, str) and len(item) <= 2048 and "\0" not in item for item in (column, operator, value))
                    and (second is None or isinstance(second, str) and len(second) <= 2048)):
                return condition(column, operator, value, second)
        raise bad_filter("Invalid search condition.")

    return visit(tree)


def advanced_queryset(rows, encoded, *, record=False):
    if not encoded:
        return rows
    predicate = compile_advanced(
        encoded, lambda *args: leaf(*args, record), Q.__and__, Q.__or__, Q.__invert__,
    )
    return rows.filter(predicate)


@contextmanager
def filter_budget(enabled):
    if not enabled:
        yield
        return
    try:
        with transaction.atomic(), connection.cursor() as cursor:
            cursor.execute("SELECT current_setting('statement_timeout')")
            previous = cursor.fetchone()[0]
            cursor.execute("SELECT set_config('statement_timeout', '2s', true)")
            yield
            cursor.execute("SELECT set_config('statement_timeout', %s, true)", [previous])
    except DatabaseError as exc:
        if getattr(exc.__cause__, "sqlstate", None) in {"57014", "2201B"}:
            raise bad_filter("The expression is invalid or exceeded its query time limit.") from None
        raise
