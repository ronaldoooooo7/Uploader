"""Real MinIO: multipart upload, resume, expiry, capacity, CORS (strong machine only)."""

import os
from datetime import timedelta

import pytest
import urllib3
from django.conf import settings
from django.utils import timezone

from tests.conftest import MIB, TIB, start_payload
from tests.integration.conftest import put_part, read_object, sha256
from uploads import services
from uploads.models import UploadedFile, UploadState
from uploads.storage import UploadGone

pytestmark = [pytest.mark.integration, pytest.mark.django_db]

SIZE = 12 * MIB + 123  # with 5 MiB parts: 5 + 5 + 2 MiB+123 bytes
CONTENT = os.urandom(SIZE)


def start(client, size=SIZE, **extra):
    resp = client.post("/api/uploads/", start_payload(size=size, **extra), format="json")
    return resp


def upload_parts(client, upload_id, numbers):
    resp = client.post(f"/api/uploads/{upload_id}/parts/", {"part_numbers": numbers}, format="json")
    assert resp.status_code == 200, resp.json()
    for part in resp.json()["parts"]:
        offset = (part["part_number"] - 1) * settings.UPLOADS["PART_SIZE_MB"] * MIB
        put_part(part["url"], CONTENT[offset : offset + part["size"]])


def test_capacity_is_reported(real_storage, save_result):
    info = real_storage.server_info()
    for server in info.get("servers") or []:
        server.pop("minio_env_vars", None)  # never write MinIO's environment to the results
    save_result("minio_server_info.json", info)
    capacity = real_storage.capacity()
    save_result("minio_capacity.json", {"total_bytes": capacity.total_bytes, "free_bytes": capacity.free_bytes})
    assert capacity.total_bytes > 0
    assert 0 < capacity.free_bytes <= capacity.total_bytes


def test_capacity_survives_idle_connections(real_storage, auth_api, settings):
    """Owner's report 2026-11-09: after MinIO closed an idle keep-alive connection, the next capacity
    call failed. Ask, wait longer than MinIO's idle timeout, ask again - both must work."""
    import time

    settings.STATS_STORAGE_CACHE_SECONDS = 0
    assert real_storage.capacity().total_bytes > 0
    time.sleep(8)
    assert real_storage.capacity().total_bytes > 0
    for _ in range(2):
        body = auth_api.get("/api/stats/").json()
        assert body["storage"] is not None, body["storage_error"]
        time.sleep(8)


def test_presigned_urls_use_the_public_endpoint(auth_api, real_storage):
    upload_id = start(auth_api).json()["upload"]["id"]
    resp = auth_api.post(f"/api/uploads/{upload_id}/parts/", {"part_numbers": [1]}, format="json")
    assert resp.json()["parts"][0]["url"].startswith(settings.MINIO["PUBLIC_ENDPOINT"].rstrip("/") + "/")


def test_full_upload_flow(auth_api, real_storage):
    resp = start(auth_api, tags=["it"], priority=7)
    assert resp.status_code == 201, resp.json()
    upload = resp.json()["upload"]
    assert upload["total_parts"] == 3 and upload["part_size"] == 5 * MIB

    upload_parts(auth_api, upload["id"], [1, 2, 3])
    progress = auth_api.post(f"/api/uploads/{upload['id']}/progress/", {"uploaded_bytes": SIZE}, format="json")
    assert progress.status_code == 200

    done = auth_api.post(f"/api/uploads/{upload['id']}/complete/", format="json")
    assert done.status_code == 200, done.json()
    assert done.json()["upload"]["state"] == "queued"
    stored = read_object(real_storage, upload["object_key"])
    assert len(stored) == SIZE and sha256(stored) == sha256(CONTENT)


def test_resume_after_pause_continues_from_stored_parts(auth_api, real_storage):
    upload = start(auth_api).json()["upload"]
    upload_parts(auth_api, upload["id"], [1])
    UploadedFile.objects.filter(pk=upload["id"]).update(last_activity_at=timezone.now() - timedelta(hours=1))
    services.mark_stalled()
    assert UploadedFile.objects.get(pk=upload["id"]).state == UploadState.PAUSED

    identity = {"filename": "data.bin", "size": SIZE, "last_modified": 1_700_000_000_000}
    resumed = auth_api.post(f"/api/uploads/{upload['id']}/resume/", identity, format="json")
    assert resumed.status_code == 200, resumed.json()
    assert resumed.json()["uploaded_parts"] == [{"part_number": 1, "size": 5 * MIB}]
    assert resumed.json()["upload"]["uploaded_bytes"] == 5 * MIB

    upload_parts(auth_api, upload["id"], [2, 3])
    done = auth_api.post(f"/api/uploads/{upload['id']}/complete/", format="json")
    assert done.status_code == 200, done.json()
    assert sha256(read_object(real_storage, upload["object_key"])) == sha256(CONTENT)


def test_complete_refuses_missing_parts(auth_api, real_storage):
    upload = start(auth_api).json()["upload"]
    upload_parts(auth_api, upload["id"], [1, 3])
    resp = auth_api.post(f"/api/uploads/{upload['id']}/complete/", format="json")
    assert resp.status_code == 409
    assert resp.json()["missing_parts"] == [2]


def test_expiry_aborts_the_multipart_upload_in_minio(auth_api, real_storage):
    upload = start(auth_api).json()["upload"]
    upload_parts(auth_api, upload["id"], [1])
    row = UploadedFile.objects.get(pk=upload["id"])
    UploadedFile.objects.filter(pk=row.pk).update(
        state=UploadState.PAUSED, last_activity_at=timezone.now() - timedelta(days=8)
    )
    assert services.expire_inactive() == 1
    assert UploadedFile.objects.get(pk=row.pk).state == UploadState.EXPIRED
    with pytest.raises(UploadGone):
        real_storage.list_parts(row.object_key, row.s3_upload_id)


def test_fourth_upload_is_refused(auth_api, real_storage):
    for _ in range(3):
        assert start(auth_api).status_code == 201
    resp = start(auth_api)
    assert resp.status_code == 429
    assert resp.json()["code"] == "upload_slots_full"


def test_file_bigger_than_free_space_is_refused(auth_api, real_storage):
    too_big = real_storage.capacity().free_bytes + TIB
    resp = start(auth_api, size=too_big)
    assert resp.status_code == 507, resp.json()
    assert resp.json()["code"] == "insufficient_storage"


CORS_ORIGINS = os.environ.get("TEST_CORS_ORIGINS", "http://localhost:8080").split(",")


@pytest.mark.parametrize("origin", CORS_ORIGINS)
def test_browser_upload_is_allowed_by_cors(auth_api, real_storage, save_result, origin):
    """Owner's bug 2026-11-08: UI opened on 127.0.0.1 while CORS allowed only localhost -> 0 %."""
    upload_id = start(auth_api).json()["upload"]["id"]
    url = auth_api.post(f"/api/uploads/{upload_id}/parts/", {"part_numbers": [1]}, format="json").json()["parts"][0][
        "url"
    ]
    preflight = urllib3.request(
        "OPTIONS",
        url,
        headers={"Origin": origin, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "content-type"},
        retries=False,
    )
    put = put_part(url, CONTENT[: 5 * MIB], headers={"Origin": origin})
    save_result(
        f"minio_cors_headers_{origin.split('//')[1].replace(':', '_')}.json",
        {"preflight_status": preflight.status, "preflight": dict(preflight.headers), "put": dict(put.headers)},
    )
    assert preflight.status in (200, 204)
    assert preflight.headers.get("Access-Control-Allow-Origin") in (origin, "*")
    assert put.headers.get("Access-Control-Allow-Origin") in (origin, "*")
    assert "etag" in put.headers.get("Access-Control-Expose-Headers", "").lower()


def test_minio_keeps_long_unfinished_uploads(real_storage, save_result):
    """D26: MinIO's own stale-upload cleanup must not delete days-long uploads (default 24h)."""
    config = real_storage.admin.config_get("api")
    save_result("minio_api_config.txt", config)
    expected = os.environ.get("EXPECTED_STALE_UPLOADS_EXPIRY", "8760h")
    # an environment variable overrides the stored value; MinIO lists it as "# MINIO_API_...=..."
    assert (
        f"MINIO_API_STALE_UPLOADS_EXPIRY={expected}" in config or f"stale_uploads_expiry={expected}" in config
    ), f"stale_uploads_expiry is not {expected}; see minio_api_config.txt"
