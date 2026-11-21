import pytest
from django.core.cache import cache

from tests.conftest import GIB, TIB
from uploads.models import UploadedFile, UploadState
from uploads.storage import Capacity

pytestmark = pytest.mark.django_db

URL = "/api/stats/"


def make(user, state, size, uploaded=None, lines=(None, None), name="f"):
    return UploadedFile.objects.create(
        display_name=name,
        original_filename=name,
        size_bytes=size,
        client_last_modified=1,
        priority=5,
        bucket="b",
        object_key=f"k/{name}",
        part_size=16 * 1024 * 1024,
        total_parts=1,
        uploaded_bytes=size if uploaded is None else uploaded,
        state=state,
        lines_read=lines[0],
        lines_accepted=lines[1],
        created_by=user,
    )


def test_empty_system(auth_api):
    body = auth_api.get(URL).json()
    assert body["files"] == {
        "total": 0, "uploading": 0, "paused": 0, "queued": 0, "reading": 0, "read_done": 0, "expired": 0
    }
    assert body["stored"] == {"files": 0, "bytes": 0}
    assert body["uploads"] == {"slots_max": 3, "slots_in_use": 0, "pending_bytes": 0}
    assert body["reading"] == {"lines_read": 0, "lines_accepted": 0, "current": None}
    assert body["storage"] == {"total_bytes": 10 * TIB, "free_bytes": 5 * TIB, "used_bytes": 5 * TIB, "used_percent": 50.0}
    assert body["storage_error"] == "" and body["generated_at"]


def test_counts_bytes_and_lines(auth_api, user):
    make(user, UploadState.UPLOADING, 10 * GIB, uploaded=4 * GIB)
    make(user, UploadState.PAUSED, 2 * GIB, uploaded=1 * GIB)
    make(user, UploadState.QUEUED, 3 * GIB)
    reading = make(user, UploadState.READING, 5 * GIB, lines=(100, 90), name="now-reading")
    make(user, UploadState.READ_DONE, 7 * GIB, lines=(1000, 950))
    make(user, UploadState.EXPIRED, 9 * GIB, uploaded=0)
    body = auth_api.get(URL).json()
    assert body["files"] == {
        "total": 6, "uploading": 1, "paused": 1, "queued": 1, "reading": 1, "read_done": 1, "expired": 1
    }
    assert body["stored"] == {"files": 3, "bytes": 15 * GIB}  # queued + reading + read done
    assert body["uploads"] == {"slots_max": 3, "slots_in_use": 1, "pending_bytes": 7 * GIB}
    assert (body["reading"]["lines_read"], body["reading"]["lines_accepted"]) == (1100, 1040)
    current = body["reading"]["current"]
    assert current["id"] == str(reading.pk) and current["display_name"] == "now-reading"
    assert (current["lines_read"], current["lines_accepted"]) == (100, 90)


def test_storage_down_only_empties_the_storage_card(auth_api, storage, user):
    make(user, UploadState.QUEUED, GIB)
    storage.fail.add("capacity")
    resp = auth_api.get(URL)
    assert resp.status_code == 200
    body = resp.json()
    assert body["storage"] is None and body["storage_error"]
    assert body["stored"]["files"] == 1


def test_shared_capacity_cache_keeps_reader_identity_and_counts_scoped(auth_api, admin_api, user, other_user, settings):
    settings.STATS_STORAGE_CACHE_SECONDS = 60
    make(other_user, UploadState.READING, 500, lines=(70, 50), name="private")
    make(user, UploadState.READ_DONE, 100, lines=(12, 9), name="own")
    global_stats = admin_api.get(URL).json()
    own = auth_api.get(URL).json()
    assert own["storage"] == global_stats["storage"]
    assert global_stats["reading"]["current"]["display_name"] == "private"
    assert own["reading"] == {"lines_read": 12, "lines_accepted": 9, "current": None}
    assert own["stored"] == {"files": 1, "bytes": 100}


def test_capacity_is_cached(auth_api, storage, settings):
    settings.STATS_STORAGE_CACHE_SECONDS = 30
    storage.capacity_value = Capacity(total_bytes=100, free_bytes=25)
    auth_api.get(URL)
    body = auth_api.get(URL).json()
    assert storage.capacity_calls == 1 and body["storage"]["used_percent"] == 75.0
    cache.clear()
    auth_api.get(URL)
    assert storage.capacity_calls == 2


def test_stats_need_login(api):
    assert api.get(URL).status_code == 401


def test_storage_error_names_the_reason(auth_api, storage):
    storage.fail.add("capacity")
    assert "(fake failure in capacity)" in auth_api.get(URL).json()["storage_error"]


def test_failure_is_cached_only_briefly(auth_api, storage, settings, monkeypatch):
    settings.STATS_STORAGE_CACHE_SECONDS = 30
    storage.fail.add("capacity")
    timeouts = []
    real_set = cache.set
    monkeypatch.setattr(cache, "set", lambda key, value, timeout=None: (timeouts.append(timeout), real_set(key, value, timeout)))
    auth_api.get(URL)
    assert timeouts == [10]  # a dead MinIO is asked again after 10 s, not 30
