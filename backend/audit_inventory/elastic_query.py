"""Compile the console's Boolean search AST into an Elasticsearch filter clause.

Same AST the Target List sends to ``advanced_queryset`` (PostgreSQL), but the leaf
predicates are emitted as Elasticsearch query-DSL clauses so Credential Records can use
the identical advanced-search UI in live mode.
"""

import json

from rest_framework.exceptions import ValidationError

# Only fields present in the credential index are allowed. Anything else is rejected
# with the same 400/{"advanced": ...} shape as the PostgreSQL compiler.
FIELDS = {
    "target": "domain.keyword",
    "domain": "domain.keyword",
    "url": "url.keyword",
    "login_pages": "url.keyword",
    "subdomain": "subdomain.keyword",
    "username": "username.keyword",
    "password": "password.keyword",
    "sensitivity": "sensitivity.keyword",
    "status": "bruteforce_status",
    "suffix": "suffix.keyword",
    "discoveredAt": "created_at",
    "created_at": "created_at",
    "validatedAt": "validated_at",
    "validated_at": "validated_at",
    "modifiedAt": "modified_date",
    "modified_date": "modified_date",
    "modified": "modified_date",
    "port": "port.keyword",
}
NEGATED = {"not_contains": "contains", "not_equals": "equals", "none_of": "any_of"}
RANGE = {"gt": "gt", "gte": "gte", "lt": "lt", "lte": "lte"}
MAX_NODES = 60
MAX_DEPTH = 14


def bad(detail):
    return ValidationError({"advanced": detail})


def _escape(value):
    return value.replace("\\", "\\\\").replace("*", "\\*").replace("?", "\\?")


def _term(field, value):
    return {"term": {field: {"value": value, "case_insensitive": True}}}


def _wildcard(field, value, pattern):
    return {"wildcard": {field: {"value": pattern % _escape(value), "case_insensitive": True}}}


def _any_of(field, value):
    values = [part.strip() for part in value.split(",") if part.strip()]
    if not values:
        return {"match_none": {}}
    return {
        "bool": {
            "should": [_term(field, part) for part in values],
            "minimum_should_match": 1,
        }
    }


def _range(field, operator, value, second):
    if len(value) > 64 or (second is not None and len(second) > 64):
        raise bad("Range value is too long.")
    if operator == "between":
        return {"range": {field: {"gte": value, "lte": second or value}}}
    if operator == "eq":
        return _term(field, value)
    if operator == "neq":
        return {"bool": {"must_not": [_term(field, value)]}}
    key = RANGE.get(operator)
    if not key:
        raise bad("Unsupported numeric operator.")
    return {"range": {field: {key: value}}}


def leaf(node):
    column, operator, value = (node.get(key) for key in ("column", "operator", "value"))
    second = node.get("value2")
    if not all(isinstance(item, str) for item in (column, operator, value)):
        raise bad("Invalid search condition.")
    if any(len(item) > 2048 or "\0" in item for item in (column, operator, value)):
        raise bad("Search condition is too long.")
    if second is not None and (not isinstance(second, str) or len(second) > 2048):
        raise bad("Search condition is too long.")
    field = FIELDS.get(column) or FIELDS.get(column.lower())
    if not field:
        raise bad("Unknown search field.")
    if operator in ("exists", "not_exists"):
        # A keyword field with an empty string is not a useful value, so exclude it too.
        clause = {"bool": {"must": [
            {"exists": {"field": field}},
            {"bool": {"must_not": [{"term": {field: ""}}]}},
        ]}}
        return {"bool": {"must_not": [clause]}} if operator == "not_exists" else clause
    if not value.strip():
        return {"match_all": {}}

    negate = operator in NEGATED
    operator = NEGATED.get(operator, operator)
    if operator == "contains":
        clause = _wildcard(field, value, "*%s*")
    elif operator == "starts_with":
        clause = _wildcard(field, value, "%s*")
    elif operator == "ends_with":
        clause = _wildcard(field, value, "*%s")
    elif operator == "equals":
        clause = _term(field, value)
    elif operator == "regex":
        if len(value) > 128:
            raise bad("Regular expression is too long.")
        clause = {"regexp": {field: {"value": value, "case_insensitive": True,
                                     "max_determinized_states": 10000}}}
    elif operator == "any_of":
        clause = _any_of(field, value)
    elif operator in RANGE or operator in ("eq", "neq", "between"):
        clause = _range(field, operator, value, second)
    else:
        raise bad("Unsupported operator.")
    return {"bool": {"must_not": [clause]}} if negate else clause


def advanced_filter(encoded):
    """Return an ES query clause, or None when there is no search expression."""
    if not encoded:
        return None
    if len(encoded) > 16_000:
        raise bad("The search is too long.")
    try:
        tree = json.loads(encoded)
    except (ValueError, RecursionError):
        raise bad("Invalid search expression.") from None
    remaining = MAX_NODES

    def visit(node, depth=0):
        nonlocal remaining
        remaining -= 1
        if remaining < 0 or depth > MAX_DEPTH or not isinstance(node, dict):
            raise bad("Search conditions are invalid or too deeply nested.")
        kind = node.get("type")
        if kind in ("AND", "OR"):
            left, right = visit(node.get("left"), depth + 1), visit(node.get("right"), depth + 1)
            if kind == "AND":
                return {"bool": {"filter": [left, right]}}
            return {"bool": {"should": [left, right], "minimum_should_match": 1}}
        if kind == "NOT":
            return {"bool": {"must_not": [visit(node.get("expr"), depth + 1)]}}
        if kind == "COND":
            return leaf(node)
        raise bad("Invalid search condition.")

    return visit(tree)
