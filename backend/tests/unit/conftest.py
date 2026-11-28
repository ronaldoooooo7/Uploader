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
