from datetime import timedelta

import pytest
from django.utils import timezone

from tests.conftest import GIB, MIB, start_payload
from uploads.models import UploadedFile, UploadState
from uploads.storage import Capacity

pytestmark = pytest.mark.django_db

SIZE = 40 * MIB  # 16 + 16 + 8 MiB
IDENTITY = {"filename": "data.bin", "size": SIZE, "last_modified": 1_700_000_000_000}


@pytest.fixture
def upload(auth_api):
    resp = auth_api.post("/api/uploads/", start_payload(size=SIZE), format="json")
    assert resp.status_code == 201
    return UploadedFile.objects.get(pk=resp.json()["upload"]["id"])


def url(upload, action=""):
    return f"/api/uploads/{upload.pk}/{action + '/' if action else ''}"


# ------------------------------------------------------------------ part URLs
def test_part_urls_are_signed_per_part_and_touch_activity(auth_api, upload):
    UploadedFile.objects.filter(pk=upload.pk).update(last_activity_at=timezone.now() - timedelta(minutes=10))
    resp = auth_api.post(url(upload, "parts"), {"part_numbers": [3, 1]}, format="json")
    assert resp.status_code == 200
    parts = resp.json()["parts"]
    assert [p["part_number"] for p in parts] == [1, 3]
    assert parts[0]["size"] == 16 * MIB and parts[1]["size"] == 8 * MIB
    assert "partNumber=3" in parts[1]["url"] and upload.s3_upload_id in parts[1]["url"]
    upload.refresh_from_db()
    assert timezone.now() - upload.last_activity_at < timedelta(seconds=30)


def test_part_urls_follow_the_host_the_user_opened(auth_api, upload, settings):
    """D40: no MINIO_PUBLIC_ENDPOINT -> same host name as the UI, MinIO API port (direct mode)."""
    settings.MINIO = {**settings.MINIO, "PUBLIC_ENDPOINT": "", "PUBLIC_PORT": 9000, "SAME_ORIGIN_BROWSER": False}
    for host, expected in (("127.0.0.1:8080", "http://127.0.0.1:9000/"), ("localhost", "http://localhost:9000/")):
        resp = auth_api.post(url(upload, "parts"), {"part_numbers": [1]}, format="json", HTTP_HOST=host)
        assert resp.json()["parts"][0]["url"].startswith(expected)


def test_configured_public_endpoint_wins(auth_api, upload, settings):
    settings.MINIO = {**settings.MINIO, "PUBLIC_ENDPOINT": "http://files.internal:9100"}
    resp = auth_api.post(url(upload, "parts"), {"part_numbers": [1]}, format="json", HTTP_HOST="127.0.0.1:8080")
    assert resp.json()["parts"][0]["url"].startswith("http://files.internal:9100/")


def test_browser_endpoint_with_ipv6_host(settings, rf):
    from uploads.services import browser_minio_endpoint

    settings.MINIO = {**settings.MINIO, "PUBLIC_ENDPOINT": "", "PUBLIC_PORT": 9000, "SAME_ORIGIN_BROWSER": False}
    settings.ALLOWED_HOSTS = ["*"]
    assert browser_minio_endpoint(rf.get("/", HTTP_HOST="[::1]:8080")) == "http://[::1]:9000"


def test_same_origin_browser_mode_signs_the_ui_origin(auth_api, upload, settings):
    """D45: the signed part URLs point at the UI's own origin (host:port unchanged)."""
    settings.MINIO = {
        **settings.MINIO,
        "PUBLIC_ENDPOINT": "",
        "PUBLIC_PORT": 9000,
        "SAME_ORIGIN_BROWSER": True,
    }
    for host, expected in (
        ("127.0.0.1:8080", "http://127.0.0.1:8080/"),
        ("localhost:8080", "http://localhost:8080/"),
    ):
        resp = auth_api.post(url(upload, "parts"), {"part_numbers": [1]}, format="json", HTTP_HOST=host)
        assert resp.json()["parts"][0]["url"].startswith(expected)


def test_configured_public_endpoint_wins_over_same_origin(auth_api, upload, settings):
    settings.MINIO = {
        **settings.MINIO,
        "PUBLIC_ENDPOINT": "http://files.internal:9100",
        "PUBLIC_PORT": 9000,
        "SAME_ORIGIN_BROWSER": True,
    }
    resp = auth_api.post(url(upload, "parts"), {"part_numbers": [1]}, format="json", HTTP_HOST="127.0.0.1:8080")
    assert resp.json()["parts"][0]["url"].startswith("http://files.internal:9100/")


@pytest.mark.parametrize("numbers", [[0], [4], [1, 1]])
def test_part_urls_reject_bad_numbers(auth_api, upload, numbers):
    resp = auth_api.post(url(upload, "parts"), {"part_numbers": numbers}, format="json")
    assert resp.status_code == 400
    assert resp.json()["code"] in {"invalid_part_numbers", "validation_error"}


def test_part_urls_limit_per_request(auth_api, upload):
    resp = auth_api.post(url(upload, "parts"), {"part_numbers": list(range(1, 102))}, format="json")
    assert resp.status_code == 400
    assert resp.json()["code"] == "validation_error"


def test_part_urls_on_paused_upload(auth_api, upload):
    UploadedFile.objects.filter(pk=upload.pk).update(state=UploadState.PAUSED)
    resp = auth_api.post(url(upload, "parts"), {"part_numbers": [1]}, format="json")
    assert resp.status_code == 409
    assert resp.json()["code"] == "upload_paused"


def test_part_urls_on_finished_upload(auth_api, upload):
    UploadedFile.objects.filter(pk=upload.pk).update(state=UploadState.QUEUED)
    resp = auth_api.post(url(upload, "parts"), {"part_numbers": [1]}, format="json")
    assert resp.status_code == 409
    assert resp.json()["code"] == "upload_not_active"


@pytest.mark.parametrize("failure", ["list_parts", "complete_multipart"])
def test_temporary_completion_failure_preserves_parts_and_allows_retry(auth_api, upload, storage, failure):
    storage.put_all_parts(upload)
    storage.fail.add(failure)
    response = auth_api.post(url(upload, "complete"))
    assert response.status_code == 503 and response.data["code"] == "storage_unavailable"
    upload.refresh_from_db()
    assert upload.state == UploadState.UPLOADING and upload.uploaded_at is None
    storage.fail.clear()
    assert len(storage.list_parts(upload.object_key, upload.s3_upload_id)) == upload.total_parts
    assert auth_api.post(url(upload, "complete")).data["upload"]["state"] == "queued"


@pytest.mark.parametrize("stored_size", [None, SIZE - 1])
def test_missing_multipart_cannot_queue_a_missing_or_truncated_object(auth_api, upload, storage, stored_size):
    del storage.uploads[upload.s3_upload_id]
    if stored_size is not None:
        storage.objects[upload.object_key] = stored_size
    response = auth_api.post(url(upload, "complete"))
    assert response.status_code == 409 and response.data["code"] == "parts_missing"
    upload.refresh_from_db()
    assert upload.state == UploadState.UPLOADING and upload.uploaded_at is None


# ------------------------------------------------------------------- progress
def test_progress_updates_bytes_speed_and_eta(auth_api, upload):
    resp = auth_api.post(url(upload, "progress"), {"uploaded_bytes": 0}, format="json")
    assert resp.status_code == 200
    UploadedFile.objects.filter(pk=upload.pk).update(last_progress_at=timezone.now() - timedelta(seconds=10))
    resp = auth_api.post(url(upload, "progress"), {"uploaded_bytes": 10 * MIB}, format="json")
    body = resp.json()["upload"]
    assert body["uploaded_bytes"] == 10 * MIB
    assert body["remaining_bytes"] == 30 * MIB
    assert body["progress_percent"] == 25.0
    assert body["upload_speed_bps"] == pytest.approx(MIB, rel=0.05)
    assert body["estimated_seconds_left"] == pytest.approx(30, abs=2)


def test_progress_is_clamped_to_file_size(auth_api, upload):
    resp = auth_api.post(url(upload, "progress"), {"uploaded_bytes": SIZE * 2}, format="json")
    assert resp.json()["upload"]["uploaded_bytes"] == SIZE


def test_progress_on_paused_upload(auth_api, upload):
    UploadedFile.objects.filter(pk=upload.pk).update(state=UploadState.PAUSED)
    resp = auth_api.post(url(upload, "progress"), {"uploaded_bytes": 1}, format="json")
    assert resp.status_code == 409
    assert resp.json()["code"] == "upload_paused"


# --------------------------------------------------------------------- resume
def test_resume_needs_the_same_file(auth_api, upload):
    resp = auth_api.post(url(upload, "resume"), {**IDENTITY, "size": SIZE + 1}, format="json")
    assert resp.status_code == 409
    assert resp.json()["code"] == "file_mismatch"


def test_resume_paused_upload_returns_stored_parts(auth_api, upload, storage):
    storage.put_part(upload.s3_upload_id, 1, 16 * MIB)
    storage.put_part(upload.s3_upload_id, 2, 3 * MIB)  # interrupted part: wrong size, must be re-sent
    UploadedFile.objects.filter(pk=upload.pk).update(state=UploadState.PAUSED)
    resp = auth_api.post(url(upload, "resume"), IDENTITY, format="json")
    assert resp.status_code == 200, resp.json()
    body = resp.json()
    assert body["upload"]["state"] == "uploading"
    assert body["uploaded_parts"] == [{"part_number": 1, "size": 16 * MIB}]
    assert body["upload"]["uploaded_bytes"] == 16 * MIB


def test_resume_paused_upload_needs_a_free_slot(auth_api, upload):
    UploadedFile.objects.filter(pk=upload.pk).update(state=UploadState.PAUSED)
    for _ in range(3):
        assert auth_api.post("/api/uploads/", start_payload(), format="json").status_code == 201
    resp = auth_api.post(url(upload, "resume"), IDENTITY, format="json")
    assert resp.status_code == 429
    assert resp.json()["code"] == "upload_slots_full"


def test_resume_running_upload_keeps_its_slot(auth_api, upload):
    for _ in range(2):
        assert auth_api.post("/api/uploads/", start_payload(), format="json").status_code == 201
    # all 3 slots are used, one of them by this upload: a page refresh must still resume
    resp = auth_api.post(url(upload, "resume"), IDENTITY, format="json")
    assert resp.status_code == 200


def test_resume_paused_upload_needs_space(auth_api, upload, storage):
    UploadedFile.objects.filter(pk=upload.pk).update(state=UploadState.PAUSED)
    storage.capacity_value = Capacity(total_bytes=GIB, free_bytes=60 * MIB)  # margin ~51 MiB
    resp = auth_api.post(url(upload, "resume"), IDENTITY, format="json")
    assert resp.status_code == 507
    assert resp.json()["code"] == "insufficient_storage"


def test_resume_finished_upload(auth_api, upload):
    UploadedFile.objects.filter(pk=upload.pk).update(state=UploadState.QUEUED)
    resp = auth_api.post(url(upload, "resume"), IDENTITY, format="json")
    assert resp.status_code == 409
    assert resp.json()["code"] == "upload_not_resumable"


def test_resume_expired_upload(auth_api, upload):
    UploadedFile.objects.filter(pk=upload.pk).update(state=UploadState.EXPIRED)
    resp = auth_api.post(url(upload, "resume"), IDENTITY, format="json")
    assert resp.status_code == 410
    assert resp.json()["code"] == "upload_expired"


def test_resume_when_storage_lost_the_upload(auth_api, upload, storage):
    del storage.uploads[upload.s3_upload_id]
    UploadedFile.objects.filter(pk=upload.pk).update(state=UploadState.PAUSED)
    resp = auth_api.post(url(upload, "resume"), IDENTITY, format="json")
    assert resp.status_code == 410
    upload.refresh_from_db()
    assert upload.state == UploadState.EXPIRED


# ------------------------------------------------------------------- complete
def test_complete_with_missing_parts(auth_api, upload, storage):
    storage.put_part(upload.s3_upload_id, 1, 16 * MIB)
    storage.put_part(upload.s3_upload_id, 3, 7 * MIB)  # last part too short
    resp = auth_api.post(url(upload, "complete"), format="json")
    assert resp.status_code == 409
    body = resp.json()
    assert body["code"] == "parts_missing"
    assert body["missing_parts"] == [2, 3] and body["missing_count"] == 2


def test_complete_success_and_idempotent(auth_api, upload, storage):
    storage.put_all_parts(upload)
    resp = auth_api.post(url(upload, "complete"), format="json")
    assert resp.status_code == 200, resp.json()
    body = resp.json()["upload"]
    assert body["state"] == "queued" and body["state_label"] == "Uploaded"
    assert body["uploaded_bytes"] == SIZE and body["progress_percent"] == 100.0
    assert body["uploaded_at"]
    assert storage.objects[upload.object_key] == SIZE
    again = auth_api.post(url(upload, "complete"), format="json")
    assert again.status_code == 200 and again.json()["upload"]["state"] == "queued"


def test_complete_paused_upload_is_allowed(auth_api, upload, storage):
    storage.put_all_parts(upload)
    UploadedFile.objects.filter(pk=upload.pk).update(state=UploadState.PAUSED)
    assert auth_api.post(url(upload, "complete"), format="json").json()["upload"]["state"] == "queued"


def test_complete_after_lost_response(auth_api, upload, storage):
    """MinIO completed but the API response was lost: a retry must still succeed."""
    storage.put_all_parts(upload)
    storage.complete_multipart(upload.object_key, upload.s3_upload_id, storage.list_parts("", upload.s3_upload_id))
    resp = auth_api.post(url(upload, "complete"), format="json")
    assert resp.status_code == 200
    assert resp.json()["upload"]["state"] == "queued"


def test_complete_expired_upload(auth_api, upload):
    UploadedFile.objects.filter(pk=upload.pk).update(state=UploadState.EXPIRED)
    resp = auth_api.post(url(upload, "complete"), format="json")
    assert resp.status_code == 409
    assert resp.json()["code"] == "upload_not_active"


# --------------------------------------------------------------------- delete
@pytest.mark.parametrize("state", [UploadState.UPLOADING, UploadState.PAUSED])
def test_delete_unfinished_upload_aborts_storage_and_allows_reupload(auth_api, upload, storage, state):
    UploadedFile.objects.filter(pk=upload.pk).update(state=state)
    upload_id = upload.s3_upload_id
    assert upload_id in storage.uploads
    resp = auth_api.delete(url(upload))
    assert resp.status_code == 204
    assert not UploadedFile.objects.filter(pk=upload.pk).exists()
    assert upload_id not in storage.uploads
    reupload = auth_api.post("/api/uploads/", start_payload(size=SIZE), format="json")
    assert reupload.status_code == 201


@pytest.mark.parametrize(
    "state",
    [UploadState.QUEUED, UploadState.READING, UploadState.READ_DONE, UploadState.EXPIRED],
)
def test_delete_rejects_finished_and_expired_uploads(auth_api, upload, state):
    UploadedFile.objects.filter(pk=upload.pk).update(state=state)
    resp = auth_api.delete(url(upload))
    assert resp.status_code == 409
    assert resp.json()["code"] == "upload_not_deletable"
    assert UploadedFile.objects.filter(pk=upload.pk).exists()


def test_delete_permissions_and_storage_failure(auth_api, admin_api, other_user, upload, storage, monkeypatch):
    from tests.conftest import client_for
    from uploads.storage import StorageError

    other_api = client_for(other_user)
    assert other_api.delete(url(upload)).status_code == 404
    assert UploadedFile.objects.filter(pk=upload.pk).exists()

    def fail_abort(*_args, **_kwargs):
        raise StorageError("MinIO down")

    monkeypatch.setattr(storage, "abort_multipart", fail_abort)
    failed = admin_api.delete(url(upload))
    assert failed.status_code == 503
    assert failed.json()["code"] == "storage_unavailable"
    assert UploadedFile.objects.filter(pk=upload.pk).exists()

    monkeypatch.undo()
    assert admin_api.delete(url(upload)).status_code == 204
    assert not UploadedFile.objects.filter(pk=upload.pk).exists()
