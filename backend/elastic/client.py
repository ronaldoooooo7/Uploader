"""Minimal Elasticsearch REST client (D32).

Only stable REST endpoints are used (`_search`, index create/delete, `_bulk`), so the same code
works with Elasticsearch 7.x, 8.x and 9.x. No elasticsearch-py dependency (its major version must
match the server's, and the server version is not known yet).
"""

import base64
import json
from functools import lru_cache
from time import monotonic
from urllib.parse import quote

import urllib3

from core.api_log import print_api_call

MAX_RESULT_WINDOW = 10_000  # Elasticsearch default index.max_result_window


class ElasticError(Exception):
    """Elasticsearch could not be used (unreachable, HTTP error, unexpected answer)."""

    def __init__(self, message, status=None):
        super().__init__(message)
        self.status = status


class ElasticNotConfigured(ElasticError):
    """The .env.local / .env.docker settings are incomplete or invalid."""


@lru_cache(maxsize=4)
def _pool(verify, ca_certs):
    if not verify:
        urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
        return urllib3.PoolManager(cert_reqs="CERT_NONE", maxsize=2)
    if ca_certs:
        return urllib3.PoolManager(cert_reqs="CERT_REQUIRED", ca_certs=ca_certs, maxsize=2)
    return urllib3.PoolManager(maxsize=2)


def auth_headers(cfg):
    """API key wins over username/password; neither = no authentication."""
    if cfg["API_KEY"]:
        return {"Authorization": f"ApiKey {cfg['API_KEY']}"}
    if cfg["USERNAME"]:
        token = base64.b64encode(f"{cfg['USERNAME']}:{cfg['PASSWORD']}".encode()).decode()
        return {"Authorization": f"Basic {token}"}
    return {}


def index_path(index):
    return "/" + quote(index, safe=",*-_.")


def request(cfg, method, path, body=None, ndjson=False):
    """Call Elasticsearch; returns the decoded JSON body or raises ElasticError."""
    if body is not None and not isinstance(body, (bytes, str)):
        body = json.dumps(body)
    headers = {
        "Accept": "application/json",
        "Content-Type": "application/x-ndjson" if ndjson else "application/json",
        **auth_headers(cfg),
    }
    url = cfg["URL"].rstrip("/") + path
    # NDJSON bulk bodies can contain whole credential documents: never print those bytes.
    logged_body = None if ndjson else body
    started = monotonic()
    try:
        response = _pool(cfg["VERIFY_CERTS"], cfg["CA_CERTS"] or None).request(
            method,
            url,
            body=body,
            headers=headers,
            timeout=urllib3.Timeout(total=cfg["TIMEOUT_SECONDS"]),
            retries=False,
        )
    except urllib3.exceptions.HTTPError as exc:
        print_api_call(
            "elastic", method, url, duration_ms=round((monotonic() - started) * 1000),
            request_body=logged_body, error=f"{type(exc).__name__}: {exc}",
        )
        raise ElasticError(f"Elasticsearch unreachable: {type(exc).__name__}") from exc
    print_api_call(
        "elastic", method, url, status=response.status,
        duration_ms=round((monotonic() - started) * 1000),
        request_body=logged_body, response_body=response.data,
    )
    try:
        payload = json.loads(response.data) if response.data else {}
    except ValueError as exc:
        raise ElasticError(f"Elasticsearch returned non-JSON (HTTP {response.status})", response.status) from exc
    if response.status >= 400:
        error = payload.get("error") if isinstance(payload, dict) else None
        reason = error.get("type") if isinstance(error, dict) else error
        suffix = f" ({reason})" if reason else ""
        raise ElasticError(f"Elasticsearch returned HTTP {response.status}{suffix}", response.status)
    return payload


def _pick(source, field):
    if field in source:
        value = source[field]
    else:
        value = source
        for part in field.split("."):
            if not isinstance(value, dict) or part not in value:
                return None
            value = value[part]
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False, default=str)
    return value


def search(cfg, page, page_size):
    """One page of documents, newest first by SORT_FIELD. Returns (total, total_is_lower_bound, rows).

    Only the first MAX_RESULT_WINDOW documents can be paged through (D35).
    """
    if not cfg["INDEX"]:
        raise ElasticNotConfigured("ELASTIC_INDEX is not set.")
    start = (page - 1) * page_size
    size = max(0, min(page_size, MAX_RESULT_WINDOW - start))
    body = {
        "from": start if size else 0,
        "size": size,
        "track_total_hits": MAX_RESULT_WINDOW,
        "_source": cfg["FIELDS"],
    }
    if cfg["SORT_FIELD"]:
        body["sort"] = [{cfg["SORT_FIELD"]: {"order": "desc", "unmapped_type": "date"}}]
    payload = request(cfg, "POST", index_path(cfg["INDEX"]) + "/_search", body)
    try:
        hits = payload["hits"]
        total = hits["total"]
        if isinstance(total, dict):
            value, lower_bound = int(total["value"]), total.get("relation") == "gte"
        else:  # Elasticsearch 6 style
            value, lower_bound = int(total), False
        rows = [{f: _pick(hit.get("_source") or {}, f) for f in cfg["FIELDS"]} for hit in hits["hits"]]
    except (KeyError, TypeError, ValueError) as exc:
        raise ElasticError("Unexpected search response from Elasticsearch.") from exc
    if value > MAX_RESULT_WINDOW:
        value, lower_bound = MAX_RESULT_WINDOW, True
    return value, lower_bound, rows if size else []


def server_version(cfg):
    payload = request(cfg, "GET", "/")
    return (payload.get("version") or {}).get("number", "?")
