from datetime import timedelta

import pytest
from django.utils import timezone

from tests.conftest import GIB, MIB, client_for, start_payload
from uploads.models import UploadedFile, UploadState
from uploads.storage import Capacity

pytestmark = pytest.mark.django_db


def start(client, **overrides):
    return client.post("/api/uploads/", start_payload(**overrides), format="json")


def test_start_creates_upload(auth_api, storage):
    resp = start(auth_api, tags=["x", "y", "x"], content_type="text/csv")
    assert resp.status_code == 201, resp.json()
    body = resp.json()
    upload = body["upload"]
    assert upload["state"] == "uploading"
    assert upload["display_name"] == "data.bin"  # defaults to the file name
    assert upload["tags"] == ["x", "y"]
    assert upload["priority"] == 5
    assert upload["created_by"] == "alice"
    assert upload["total_parts"] == 3 and upload["part_size"] == 16 * MIB
    assert upload["object_key"].endswith("/data.bin")
    assert body["client_config"]["heartbeat_seconds"] == 60
    row = UploadedFile.objects.get(pk=upload["id"])
    assert row.s3_upload_id in storage.uploads
    assert row.content_type == "text/csv"


def test_display_name_is_kept_when_given(auth_api):
    resp = start(auth_api, display_name="Monthly export")
    assert resp.json()["upload"]["display_name"] == "Monthly export"


@pytest.mark.parametrize(
    "overrides, field",
    [
        ({"priority": None}, "priority"),
        ({"priority": 11}, "priority"),
        ({"priority": -1}, "priority"),
        ({"size": 0}, "size"),
        ({"filename": ""}, "filename"),
        ({"tags": "not-a-list"}, "tags"),
        ({"tags": ["x" * 101]}, "tags"),
        ({"last_modified": None}, "last_modified"),
        ({"sha256": None}, "sha256"),
        ({"sha256": "g" * 64}, "sha256"),
        ({"sha256": "a" * 64 + "\n"}, "sha256"),
    ],
)
def test_start_validation(auth_api, overrides, field):
    payload = start_payload(**overrides)
    payload = {k: v for k, v in payload.items() if v is not None}
    resp = auth_api.post("/api/uploads/", payload, format="json")
    assert resp.status_code == 400
    body = resp.json()
    assert body["code"] == "validation_error"
    assert field in body["errors"]


def test_start_requires_login(api):
    assert start(api).status_code == 401


def test_upload_config_matches_server_extensions(api, auth_api, upload_settings):
    assert api.get("/api/uploads/config/").status_code == 401
    upload_settings(ALLOWED_EXTENSIONS=[".CSV", "txt"], DUPLICATE_HASH_CHECKER=False)
    config = auth_api.get("/api/uploads/config/").json()
    assert config["allowed_extensions"] == ["csv", "txt"]
    assert config["duplicate_hash_checker"] is False
    upload_settings(ALLOWED_EXTENSIONS=[], DUPLICATE_HASH_CHECKER=True)
    config = auth_api.get("/api/uploads/config/").json()
    assert config["allowed_extensions"] is None
    assert config["duplicate_hash_checker"] is True


def test_duplicate_hash_checker_disabled_checks_filename_and_size(auth_api, other_user, upload_settings):
    upload_settings(DUPLICATE_HASH_CHECKER=False)
    first = start(auth_api, filename="huge.txt", size=100, sha256=None)
    assert first.status_code == 201
    # Same name and size (even from another user or even if sha256 was sent) is rejected as duplicate.
    dup = start(client_for(other_user), filename="huge.txt", size=100, sha256="a" * 64)
    assert dup.status_code == 409
    assert dup.json()["code"] == "duplicate_upload"
    # Different size or different name is allowed.
    assert start(client_for(other_user), filename="huge.txt", size=101, sha256=None).status_code == 201
    assert start(client_for(other_user), filename="other.txt", size=100, sha256=None).status_code == 201
    # Expired upload with same name and size does not block a fresh upload.
    UploadedFile.objects.filter(pk=first.json()["upload"]["id"]).update(state=UploadState.EXPIRED)
    assert start(auth_api, filename="huge.txt", size=100, sha256=None).status_code == 201
    assert UploadedFile.objects.filter(sha256__isnull=True).count() == 4


@pytest.mark.parametrize("state", [UploadState.UPLOADING, UploadState.PAUSED, UploadState.READ_DONE])
def test_duplicates_are_rejected_before_multipart(auth_api, other_user, storage, state):
    digest = "a" * 64
    accepted = start(auth_api, sha256=digest.upper())
    assert accepted.status_code == 201
    row = UploadedFile.objects.get(pk=accepted.json()["upload"]["id"])
    assert row.sha256 == digest
    UploadedFile.objects.filter(pk=row.pk).update(state=state)
    storage.fail.add("create_multipart")

    duplicate = start(client_for(other_user), filename="renamed.bin", sha256=digest)
    assert duplicate.status_code == 409
    assert duplicate.json()["code"] == "duplicate_upload"
    assert len(storage.uploads) == UploadedFile.objects.count() == 1


def test_same_name_and_expired_digest_can_be_uploaded(auth_api):
    digest = "b" * 64
    first = start(auth_api, sha256=digest)
    assert first.status_code == 201
    assert start(auth_api, sha256="c" * 64).status_code == 201
    UploadedFile.objects.filter(pk=first.json()["upload"]["id"]).update(state=UploadState.EXPIRED)
    assert start(auth_api, sha256=digest).status_code == 201


def test_fourth_simultaneous_upload_is_refused(auth_api):
    for _ in range(3):
        assert start(auth_api).status_code == 201
    resp = start(auth_api)
    assert resp.status_code == 429
    body = resp.json()
    assert body["code"] == "upload_slots_full"
    assert body["max_concurrent_uploads"] == 3 and body["active_uploads"] == 3


def test_limit_comes_from_settings(auth_api, upload_settings):
    upload_settings(MAX_CONCURRENT=1)
    assert start(auth_api).status_code == 201
    assert start(auth_api).status_code == 429


def test_stalled_upload_frees_its_slot(auth_api):
    ids = [start(auth_api).json()["upload"]["id"] for _ in range(3)]
    UploadedFile.objects.filter(pk=ids[0]).update(last_activity_at=timezone.now() - timedelta(minutes=31))
    assert start(auth_api).status_code == 201
    assert UploadedFile.objects.get(pk=ids[0]).state == UploadState.PAUSED


def test_only_uploading_state_holds_a_slot(auth_api):
    ids = [start(auth_api).json()["upload"]["id"] for _ in range(3)]
    UploadedFile.objects.filter(pk=ids[0]).update(state=UploadState.PAUSED)
    UploadedFile.objects.filter(pk=ids[1]).update(state=UploadState.QUEUED)
    UploadedFile.objects.filter(pk=ids[2]).update(state=UploadState.EXPIRED)
    for _ in range(3):
        assert start(auth_api).status_code == 201


def test_not_enough_space_is_refused(auth_api, storage):
    # 1000 GiB total, 100 GiB free, 5 % margin (50 GiB) -> 50 GiB usable
    storage.capacity_value = Capacity(total_bytes=1000 * GIB, free_bytes=100 * GIB)
    resp = start(auth_api, size=60 * GIB)
    assert resp.status_code == 507
    body = resp.json()
    assert body["code"] == "insufficient_storage"
    assert body["required_bytes"] == 60 * GIB
    assert body["available_bytes"] == 50 * GIB
    assert UploadedFile.objects.count() == 0


def test_space_of_unfinished_uploads_is_reserved(auth_api, storage):
    storage.capacity_value = Capacity(total_bytes=1000 * GIB, free_bytes=100 * GIB)
    first = start(auth_api, size=40 * GIB).json()["upload"]["id"]
    assert start(auth_api, size=40 * GIB).status_code == 507  # 50 - 40 reserved = 10 GiB left
    # bytes already uploaded are no longer "to come"; paused uploads still reserve the rest
    UploadedFile.objects.filter(pk=first).update(state=UploadState.PAUSED, uploaded_bytes=35 * GIB)
    assert start(auth_api, size=40 * GIB).status_code == 201


def test_finished_uploads_do_not_reserve_space(auth_api, storage):
    storage.capacity_value = Capacity(total_bytes=1000 * GIB, free_bytes=100 * GIB)
    first = start(auth_api, size=40 * GIB).json()["upload"]["id"]
    UploadedFile.objects.filter(pk=first).update(state=UploadState.EXPIRED)
    assert start(auth_api, size=45 * GIB).status_code == 201


def test_space_check_can_be_disabled(auth_api, storage, upload_settings):
    upload_settings(STORAGE_CHECK_ENABLED=False)
    storage.capacity_value = Capacity(total_bytes=GIB, free_bytes=0)
    storage.fail.add("capacity")
    assert start(auth_api, size=500 * GIB).status_code == 201


def test_storage_down_gives_503(auth_api, storage):
    storage.fail.add("capacity")
    resp = start(auth_api)
    assert resp.status_code == 503
    assert resp.json()["code"] == "storage_unavailable"


def test_multipart_create_failure_leaves_no_row(auth_api, storage):
    storage.fail.add("create_multipart")
    assert start(auth_api).status_code == 503
    assert UploadedFile.objects.count() == 0


def test_too_large_file(auth_api, upload_settings):
    upload_settings(STORAGE_CHECK_ENABLED=False)
    resp = start(auth_api, size=5 * GIB * 10_000 + 1)
    assert resp.status_code == 400
    assert resp.json()["code"] == "file_too_large"


def test_allowed_extensions_default_accepts_any(auth_api):
    resp = start(auth_api)
    assert resp.status_code == 201
    assert resp.json()["client_config"]["allowed_extensions"] is None


@pytest.mark.parametrize("filename, allowed, ok", [
    ("report.txt", ["txt", "zip"], True),
    ("report.TXT", ["txt"], True),          # case-insensitive
    ("report.txt", [".txt"], True),         # dot is stripped from the setting
    ("archive.zip", ["txt", "zip"], True),
    ("movie.mp4", ["txt", "zip"], False),
    ("noextension", ["txt", "zip"], False),  # no dot -> no extension -> refused
])
def test_allowed_extensions_filter(auth_api, upload_settings, filename, allowed, ok):
    upload_settings(ALLOWED_EXTENSIONS=allowed)
    resp = start(auth_api, filename=filename)
    if ok:
        assert resp.status_code == 201, resp.json()
    else:
        assert resp.status_code == 415
        body = resp.json()
        assert body["code"] == "file_type_not_allowed"
        assert body["allowed"] == [e.lstrip(".").lower() for e in allowed]
