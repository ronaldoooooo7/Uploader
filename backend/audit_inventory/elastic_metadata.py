"""Read audit metadata from Elasticsearch without requesting credential values."""

from datetime import timedelta
from hashlib import sha256
from urllib.parse import urlsplit, urlunsplit

from django.conf import settings

from elastic.client import MAX_RESULT_WINDOW, ElasticError, ElasticNotConfigured, index_path, request

from .elastic_query import advanced_filter

FIELDS = ("domain", "url", "subdomain", "username", "password", "suffix", "sensitivity",
          "bruteforce_status", "created_at", "validated_at", "modified_date", "port")
ORDERING = {
    "target": ("domain.keyword", "keyword"),
    "url": ("url.keyword", "keyword"),
    "username": ("username.keyword", "keyword"),
    "password": ("password.keyword", "keyword"),
    "sensitivity": ("sensitivity.keyword", "keyword"),
    "status": ("bruteforce_status", "keyword"),
    "subdomain": ("subdomain.keyword", "keyword"),
    "discoveredAt": ("created_at", "date"),
    "validatedAt": ("validated_at", "date"),
    "modifiedAt": ("modified_date", "date"),
    "suffix": ("suffix.keyword", "keyword"),
    "port": ("port.keyword", "keyword"),
}


def metadata_search(body):
    index = settings.CREDENTIAL_ELASTIC_INDEX or settings.ELASTIC["INDEX"]
    if not index or any(c in index for c in "*, "):
        raise ElasticNotConfigured("Set CREDENTIAL_ELASTIC_INDEX to a single index or alias.")
    payload = request(settings.ELASTIC, "POST", index_path(index) + "/_search", body)
    if (not isinstance(payload, dict) or payload.get("timed_out")
            or (payload.get("_shards") or {}).get("failed")):
        raise ElasticError("Elasticsearch could not complete the metadata query.")
    return payload


def subdomain_variants(value, domain):
    """ES stores the subdomain *label* (``m``), while the Engine/console uses the
    full hostname (``m.facebook.com``). Match either so bucket previews and the
    records page find the same rows the console counted."""
    if not value:
        return []
    variants = {value}
    if domain and value.endswith("." + domain):
        variants.add(value[: -len(domain) - 1])
    elif domain and value != domain:
        variants.add(f"{value}.{domain}")
    return [variant for variant in variants if variant]


def url_variants(value):
    """ES stores some record URLs with ``http://`` while the Engine sends
    ``https://`` (and vice versa). Match both schemes so a manual URL filter
    still finds the rows the console counted."""
    if not value:
        return []
    variants = {value}
    parsed = urlsplit(value)
    if parsed.scheme in ("http", "https"):
        other = "https" if parsed.scheme == "http" else "http"
        variants.add(urlunsplit((other, parsed.netloc, parsed.path, parsed.query, parsed.fragment)))
    return [variant for variant in variants if variant]


def terms(field, values):
    return {"bool": {"should": [{"terms": {name: values}} for name in (field, field + ".keyword")],
                     "minimum_should_match": 1}}


def public_url(value):
    if not isinstance(value, str):
        return ""
    try:
        parsed = urlsplit(value)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            return ""
        host = parsed.netloc.rsplit("@", 1)[-1]
        return urlunsplit((parsed.scheme, host, parsed.path, "", ""))
    except ValueError:
        return ""


def read_metadata(page, size, filters, ordering, advanced=None):
    offset = (page - 1) * size
    limit = max(0, min(size, MAX_RESULT_WINDOW - offset))
    clauses = []
    for field, value in filters.items():
        if not value or field not in {"domain", "subdomain", "url", "sensitivity"}:
            continue
        if field == "subdomain":
            variants = subdomain_variants(value, filters.get("domain"))
            clauses.append({"bool": {"should": [
                {"term": {name: variant}}
                for variant in variants for name in ("subdomain", "subdomain.keyword")
            ], "minimum_should_match": 1}})
        elif field == "url":
            variants = url_variants(value)
            clauses.append({"bool": {"should": [
                {"term": {name: variant}}
                for variant in variants for name in ("url", "url.keyword")
            ], "minimum_should_match": 1}})
        else:
            clauses.append({"bool": {"should": [{"term": {field: value}},
                                                {"term": {f"{field}.keyword": value}}],
                                      "minimum_should_match": 1}})
    status = filters.get("status")
    # Live index uses bruteforce_status with values uncheck/checked/valid/invalid;
    # map UI vocabulary (untried/unchecked) onto it.
    if status in {"valid", "invalid", "untried", "unchecked", "checked"}:
        if status == "checked":
            values = ["valid", "invalid"]
        elif status == "unchecked":
            values = ["uncheck"]
        elif status == "untried":
            values = ["uncheck"]
        else:
            values = [status]
        clauses.append(terms("bruteforce_status", values))
    elif status == "unknown":
        clauses.append({"bool": {"must_not": [terms("bruteforce_status", ["valid", "invalid", "uncheck"])]}})
    if filters.get("domainContains"):
        clauses.append(domain_contains(filters["domainContains"]))
    if filters.get("q"):
        clauses.append({"multi_match": {"query": filters["q"], "fields": ["domain", "url", "subdomain", "username"]}})
    bounds = {operator: filters[key].isoformat() for key, operator in (("start", "gte"), ("end", "lt"))
              if key in filters}
    if bounds:
        field = "validated_at" if filters["dateField"] == "validated" else "created_at"
        clauses.append({"range": {field: bounds}})
    if advanced_clause := advanced_filter(advanced):
        clauses.append(advanced_clause)
    field, field_type = ORDERING.get(ordering.lstrip("-"), ORDERING["discoveredAt"])
    direction = "desc" if ordering.startswith("-") else "asc"
    body = {
        "_source": list(FIELDS),
        "from": offset if limit else 0,
        "size": limit,
        "track_total_hits": True,
        "query": {"bool": {"filter": clauses}},
        "sort": [{field: {"order": direction, "unmapped_type": field_type, "missing": "_last"}},
                 {"record_hash.keyword": {"order": "asc", "unmapped_type": "keyword"}}],
    }
    payload = metadata_search(body)
    try:
        hits = payload["hits"]
        total = hits["total"]
        count = total["value"] if isinstance(total, dict) else total
        rows = []
        for hit in hits["hits"]:
            source = hit["_source"]
            metadata = {}
            for output, field in (("subdomain", "subdomain"), ("sensitivity", "sensitivity"),
                                  ("status", "bruteforce_status"), ("discoveredAt", "created_at"),
                                  ("validatedAt", "validated_at"), ("modifiedAt", "modified_date"),
                                  ("suffix", "suffix"), ("port", "port")):
                value = source.get(field)
                metadata[output] = value if isinstance(value, str) else None
            metadata["target"] = source["domain"]
            if not isinstance(metadata["target"], str):
                raise TypeError("Invalid target")
            # Live credentials are returned to signed-in operators (owner decision 2026-11-28).
            metadata.update(
                username=source.get("username") if isinstance(source.get("username"), str) else "",
                password=source.get("password") if isinstance(source.get("password"), str) else "",
            )
            metadata.update(id=sha256(str(hit["_id"]).encode()).hexdigest(), url=public_url(source.get("url")))
            rows.append(metadata)
        return int(count), rows if limit else []
    except (KeyError, TypeError, ValueError) as exc:
        raise ElasticError("Unexpected audit metadata response from Elasticsearch.") from exc


def domain_contains(value):
    escaped = "".join("\\" + char if char in "*?\\" else char for char in value.lower())
    return {"wildcard": {"domain.keyword": {"value": "*" + escaped + "*", "case_insensitive": True}}}


def date_range(field, start, end):
    return {"range": {field: {"gte": start.isoformat(), "lt": end.isoformat()}}}


def metadata_summary(target, sensitivity, start, end, edges):
    valid = terms("bruteforce_status", ["valid"])
    checked = terms("bruteforce_status", ["valid", "invalid"])
    # Aggregate over the live vocabulary, but expose the UI keys (untried) so the
    # overview cards keep working.
    status_filters = {status: terms("bruteforce_status", [status])
                      for status in ("valid", "invalid", "uncheck")}
    filters = []
    if target:
        filters.append(domain_contains(target))
    if sensitivity:
        filters.append(terms("sensitivity", [sensitivity]))
    previous = start - (end - start)
    period_filters = {}
    for name, left, right in (("current", start, end), ("previous", previous, start)):
        period_filters[name] = date_range("created_at", left, right)
        period_filters["valid_" + name] = {"bool": {"filter": [valid, date_range("validated_at", left, right)]}}
    if end - start > timedelta(days=90):
        raise ValueError("Invalid summary window.")

    def ranks(sort):
        return {"terms": {"field": "domain.keyword", "size": 10, "order": sort}, "aggs": {
            "valid": {"filter": valid}, "checked": {"filter": checked},
        }}

    payload = metadata_search({
        "size": 0, "_source": False, "track_total_hits": True, "timeout": "3s",
        "query": {"bool": {"filter": filters}},
        "aggs": {
            "statuses": {"filters": {"filters": status_filters}},
            "periods": {"filters": {"filters": period_filters}},
            "timeline": {"filters": {"filters": {
                str(i): date_range("validated_at", left, right)
                for i, (left, right) in enumerate(zip(edges, edges[1:]))
            }}, "aggs": {"valid": {"filter": valid}}},
            "top_records": ranks({"_count": "desc"}),
            "top_valid": ranks({"valid": "desc"}),
        },
    })
    try:
        total = int(payload["hits"]["total"]["value"])
        aggs = payload["aggregations"]
        statuses = {name: int(aggs["statuses"]["buckets"][name]["doc_count"]) for name in status_filters}
        # Expose the UI vocabulary: aggregate key "uncheck" is reported as "untried".
        if "uncheck" in statuses:
            statuses["untried"] = statuses.pop("uncheck")
        periods = {name: int(aggs["periods"]["buckets"][name]["doc_count"]) for name in period_filters}
        timeline = aggs["timeline"]["buckets"]
        trends = [
            {"processed": int(timeline[str(i)]["doc_count"]), "valid": int(timeline[str(i)]["valid"]["doc_count"])}
            for i in range(len(edges) - 1)
        ]
        ranking = {}
        for name in ("top_records", "top_valid"):
            ranking[name] = [
                {"domain": str(row["key"]), "records": int(row["doc_count"]),
                 "valid": int(row["valid"]["doc_count"]), "checked": int(row["checked"]["doc_count"])}
                for row in aggs[name]["buckets"]
            ]
        return {"total": total, **statuses, "unknown": max(0, total - sum(statuses.values())),
                "periods": periods, "timeline": trends, **ranking}
    except (KeyError, TypeError, ValueError) as exc:
        raise ElasticError("Unexpected audit aggregate response from Elasticsearch.") from exc


def record_counts(domains):
    if not domains:
        return {}
    payload = metadata_search({
        "size": 0, "_source": False, "track_total_hits": False, "timeout": "3s",
        "aggs": {"targets": {"filters": {"filters": {domain: terms("domain", [domain]) for domain in domains}}}},
    })
    try:
        buckets = payload["aggregations"]["targets"]["buckets"]
        return {domain: int(buckets[domain]["doc_count"]) for domain in domains}
    except (KeyError, TypeError, ValueError) as exc:
        raise ElasticError("Unexpected target count response from Elasticsearch.") from exc


def login_page_record_counts(urls):
    """Per-login-page record counts from Elasticsearch, keyed by the stored URL.

    Uses ``terms("url", ...)`` so both ``url`` and ``url.keyword`` mappings match.
    """
    values = list(dict.fromkeys(url for url in urls if url))[:1000]
    if not values:
        return {}
    payload = metadata_search({
        "size": 0, "_source": False, "track_total_hits": False, "timeout": "3s",
        "aggs": {"urls": {"filters": {"filters": {url: terms("url", [url]) for url in values}}}},
    })
    try:
        buckets = payload["aggregations"]["urls"]["buckets"]
        return {url: int(buckets[url]["doc_count"]) for url in values}
    except (KeyError, TypeError, ValueError) as exc:
        raise ElasticError("Unexpected login-page count response from Elasticsearch.") from exc


def subdomain_record_counts(pairs):
    """Per-(domain, subdomain) record counts from Elasticsearch, keyed by ``(domain, subdomain)``."""
    unique_pairs = list(dict.fromkeys((domain, sub) for domain, sub in pairs if domain and sub))[:1000]
    if not unique_pairs:
        return {}
    filters = {}
    for domain, sub in unique_pairs:
        if sub == domain:
            variants = [sub, "@"]
        elif "." not in sub:
            variants = [sub, f"{sub}.{domain}"]
        else:
            variants = [sub, sub.split(".", 1)[0]]
        key = f"{domain}::{sub}"
        filters[key] = {"bool": {"filter": [terms("domain", [domain]), terms("subdomain", list(dict.fromkeys(variants)))]}}
    payload = metadata_search({
        "size": 0, "_source": False, "track_total_hits": False, "timeout": "3s",
        "aggs": {"subdomains": {"filters": {"filters": filters}}},
    })
    try:
        buckets = payload["aggregations"]["subdomains"]["buckets"]
        return {(domain, sub): int(buckets[f"{domain}::{sub}"]["doc_count"]) for domain, sub in unique_pairs}
    except (KeyError, TypeError, ValueError) as exc:
        raise ElasticError("Unexpected subdomain count response from Elasticsearch.") from exc


def suffixes_for(domains):
    """Most frequent stored suffix per domain, for enriching Target List rows."""
    values = list(dict.fromkeys(domains))[:1000]
    if not values:
        return {}
    payload = metadata_search({
        "size": 0, "_source": False, "track_total_hits": False, "timeout": "3s",
        "query": {"terms": {"domain.keyword": values}},
        "aggs": {"domains": {"terms": {"field": "domain.keyword", "size": len(values)}, "aggs": {
            "suffix": {"terms": {"field": "suffix.keyword", "size": 1}},
        }}},
    })
    try:
        result = {}
        for bucket in payload["aggregations"]["domains"]["buckets"]:
            suffixes = bucket["suffix"]["buckets"]
            if suffixes:
                result[str(bucket["key"])] = str(suffixes[0]["key"])
        return result
    except (KeyError, TypeError, ValueError) as exc:
        raise ElasticError("Unexpected target suffix response from Elasticsearch.") from exc


def total_records():
    payload = metadata_search({"size": 0, "_source": False, "track_total_hits": True, "timeout": "3s"})
    try:
        total = payload["hits"]["total"]
        return int(total["value"] if isinstance(total, dict) else total)
    except (KeyError, TypeError, ValueError) as exc:
        raise ElasticError("Unexpected metadata count from Elasticsearch.") from exc
