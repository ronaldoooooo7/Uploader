from offline_technology import engine_client

from . import engine_profile


def target_page(params, *, size, page=None):
    query = {"page_size": size, "loginPages": params.get("loginPages", "present")}
    for key in (
        "target", "domain", "business", "company", "nationality", "language",
        "technology", "version", "advanced", "subdomain", "login_page",
        "last_try_after", "last_try_before", "sensitivity", "suffix",
    ):
        if value := params.get(key):
            query[key] = value
    # Engine accepts enrichStatus=done|failed. "all" is the UI's "show everything" sentinel.
    if (enrich := params.get("enrichStatus")) and enrich != "all":
        query["enrichStatus"] = enrich
    if categories := params.getlist("category"):
        query["category"] = categories
    if search := params.get("search") or params.get("q"):
        query["search"] = search
    if order := params.get("ordering"):
        query["ordering"] = order
    if page:
        query["page"] = page
    payload = engine_client.request("GET", "target-page/", params=query)
    return {**payload, "results": [engine_profile.target_data(row) for row in payload["results"]]}


def bruteforce_page(params, *, size, page=None):
    query = {"page_size": size}
    for key in (
        "target", "stage", "from", "until", "dateField", "snapshot",
        "atStage", "sensitivity", "ordering",
    ):
        if value := params.get(key):
            query[key] = value
    for key, value in params.items():
        if key.startswith("column.") and value:
            query[key] = value
    if search := params.get("search") or params.get("q"):
        query["search"] = search
    if page:
        query["page"] = page
    payload = engine_client.request("GET", "bruteforce-page/", params=query)
    return {**payload, "results": [engine_profile.audit_data(row) for row in payload["results"]]}
