import json
from urllib.parse import urlencode, urlsplit

import urllib3
from django.conf import settings
from rest_framework.exceptions import NotFound, ValidationError

from core.exceptions import ApiError

_http = urllib3.PoolManager(maxsize=2)


class EngineUnavailable(ApiError):
    status_code = 503
    default_code = "engine_unavailable"
    default_detail = "The Engine catalog is unavailable. Try again later."


def request(method, resource, *, params=None, payload=None):
    config = settings.ENGINE_CATALOG
    url = config["URL"].rstrip("/")
    if not url or not config["API_KEY"]:
        raise EngineUnavailable("The Engine catalog URL and API key must be configured.")
    if urlsplit(url).scheme not in {"http", "https"}:
        raise EngineUnavailable("The Engine catalog URL must use HTTP or HTTPS.")

    url += f"/api/{resource}"
    if params:
        url += "?" + urlencode(params, doseq=True)

    try:
        response = _http.request(
            method,
            url,
            body=json.dumps(payload).encode() if payload is not None else None,
            headers={
                "X-API-KEY": config["API_KEY"],
                "Accept": "application/json",
                "Content-Type": "application/json",
            },
            timeout=urllib3.Timeout(total=config["TIMEOUT_SECONDS"]),
            retries=False,
            redirect=False,
        )
    except urllib3.exceptions.HTTPError as exc:
        raise EngineUnavailable() from exc

    if response.status == 404:
        raise NotFound()
    if response.status in (401, 403):
        raise EngineUnavailable("Engine rejected the catalog API credentials.")
    if response.status == 204:
        return None
    if response.status not in (200, 201, 400):
        raise EngineUnavailable()

    try:
        data = json.loads(response.data)
    except (ValueError, UnicodeError) as exc:
        raise EngineUnavailable() from exc
    if not isinstance(data, dict):
        raise EngineUnavailable()
    if response.status == 400:
        fields = {"path": "pattern", "technologyId": "technology", "name": "technology"}
        raise ValidationError({fields.get(key, key): value for key, value in data.items()})
    return data


def collection(resource, **filters):
    page = 1
    while True:
        data = request("GET", resource, params={**filters, "page": page})
        rows = data.get("results") if data is not None else None
        if not isinstance(rows, list) or "next" not in data:
            raise EngineUnavailable()
        yield from rows
        if data["next"] is None:
            return
        if not rows or not isinstance(data["next"], str):
            raise EngineUnavailable()
        # Use the configured origin for every page so the key stays on Engine.
        page += 1
