import json
from itertools import count
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import pytest
from django.core.cache import cache

from tests.fakes import FakeStorage

# Unit tests use these values no matter what the environment says (the test container sets
# UPLOAD_PART_SIZE_MB=5 for the integration tests, for example). Change them per test with
# the `upload_settings` fixture or the `settings` fixture.
UNIT_UPLOADS = {
    "MAX_CONCURRENT": 3,
    "PART_SIZE_MB": 16,
    "STALL_TIMEOUT_MINUTES": 30,
    "EXPIRY_DAYS": 7,
    "PART_URL_EXPIRY_MINUTES": 60,
    "HEARTBEAT_SECONDS": 60,
    "ALLOWED_EXTENSIONS": [],
    "MAX_PART_URLS_PER_REQUEST": 100,
    "STORAGE_CHECK_ENABLED": True,
    "STORAGE_SAFETY_MARGIN_PERCENT": 5,
    "DUPLICATE_HASH_CHECKER": True,
}

UNIT_READER = {
    "API_KEY": "unit-reader-key",
    "STATUS_URL": "http://reader.test/status",
    "POLL_INTERVAL_MINUTES": 5,
    "TIMEOUT_SECONDS": 2,
    "DOWNLOAD_URL_EXPIRY_HOURS": 168,
}

UNIT_ELASTIC = {
    "DATA_SOURCE": "sample",
    "URL": "http://elastic.test:9200",
    "INDEX": "",
    "USERNAME": "",
    "PASSWORD": "",
    "API_KEY": "",
    "VERIFY_CERTS": True,
    "CA_CERTS": "",
    "TIMEOUT_SECONDS": 2,
    "FIELDS": ["timestamp", "source", "event", "count"],
    "SORT_FIELD": "timestamp",
}


@pytest.fixture(autouse=True)
def fixed_upload_settings(settings):
    settings.ALLOW_TEST_FIXTURES = True
    settings.UPLOADS = dict(UNIT_UPLOADS)
    settings.READER = dict(UNIT_READER)
    settings.ELASTIC = dict(UNIT_ELASTIC)
    settings.CREDENTIAL_DATA_SOURCE = "sample"
    settings.CREDENTIAL_ELASTIC_INDEX = ""
    settings.STATS_STORAGE_CACHE_SECONDS = 0
    cache.clear()


@pytest.fixture(autouse=True)
def storage(monkeypatch):
    """Unit tests never talk to MinIO."""
    fake = FakeStorage()
    for target in (
        "uploads.services.get_storage",
        "uploads.storage.get_storage",
        "uploads.stats.get_storage",
        "reader.services.get_storage",
    ):
        monkeypatch.setattr(target, lambda: fake)
    return fake


@pytest.fixture
def engine_catalog(monkeypatch, settings):
    settings.ENGINE_CATALOG = {"URL": "http://engine.test", "API_KEY": "test-key", "TIMEOUT_SECONDS": 2}
    tables = {"technologies": {}, "endpoints": {}}
    ids = {key: count(1) for key in tables}

    def request(method, url, *, body, headers, **options):
        assert headers["X-API-KEY"] == "test-key"
        assert options["redirect"] is False
        route = urlsplit(url)
        assert route.netloc == "engine.test"
        api, resource, *keys = route.path.strip("/").split("/")
        assert api == "api"
        rows = tables[resource]
        payload = json.loads(body) if body is not None else {}
        status = 200
        if keys:
            pk = int(keys[0])
            if pk not in rows:
                status, result = 404, {}
            elif method == "PATCH":
                rows[pk].update(payload)
                result = rows[pk]
            elif method == "DELETE":
                del rows[pk]
                status, result = 204, {}
            else:
                result = rows[pk]
        elif method == "POST":
            pk = next(ids[resource])
            result = rows[pk] = {"id": pk, **payload}
            status = 201
        else:
            query = parse_qs(route.query)
            page = int(query.pop("page")[0])
            matching = [
                row for row in rows.values()
                if all(str(row[key]) == value[0] for key, value in query.items())
            ]
            start = (page - 1) * 2
            result = {
                "results": matching[start:start + 2],
                "next": "http://ignored.test/next/" if len(matching) > start + 2 else None,
            }
        return SimpleNamespace(status=status, data=json.dumps(result).encode())

    monkeypatch.setattr("offline_technology.engine_client._http.request", request)
    return tables
