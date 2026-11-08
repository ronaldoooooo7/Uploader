import pytest

from tests.conftest import client_for, start_payload
from uploads.models import UploadedFile, UploadState

pytestmark = pytest.mark.django_db


def make(client, **overrides):
    resp = client.post("/api/uploads/", start_payload(**overrides), format="json")
    assert resp.status_code == 201, resp.json()
    return resp.json()["upload"]["id"]


# -------------------------------------------------------------------- history
def test_history_shows_uploads_of_all_users_newest_first(auth_api, other_user, upload_settings):
    upload_settings(MAX_CONCURRENT=10)
    first = make(auth_api, filename="one.bin")
    second = make(client_for(other_user), filename="two.bin")
    resp = auth_api.get("/api/uploads/")
    assert resp.status_code == 200
    body = resp.json()
    assert body["count"] == 2
    assert [r["id"] for r in body["results"]] == [second, first]
    assert {r["created_by"] for r in body["results"]} == {"alice", "bob"}


def test_history_pagination_and_state_filter(auth_api, upload_settings):
    upload_settings(MAX_CONCURRENT=10)
    ids = [make(auth_api) for _ in range(5)]
    UploadedFile.objects.filter(pk__in=ids[:2]).update(state=UploadState.QUEUED)
    page = auth_api.get("/api/uploads/?page_size=2").json()
    assert page["count"] == 5 and len(page["results"]) == 2 and page["next"]
    queued = auth_api.get("/api/uploads/?state=queued").json()
    assert queued["count"] == 2
    both = auth_api.get("/api/uploads/?state=queued,uploading").json()
    assert both["count"] == 5


def test_history_requires_login(api):
    assert api.get("/api/uploads/").status_code == 401


def test_detail_has_progress_and_reading_fields(auth_api):
    upload_id = make(auth_api)
    body = auth_api.get(f"/api/uploads/{upload_id}/").json()
    for field in ("progress_percent", "remaining_bytes", "estimated_seconds_left", "lines_read", "lines_accepted"):
        assert field in body
    assert body["is_editable"] is True


# ------------------------------------------------------------------- metadata
@pytest.mark.parametrize("state", [UploadState.UPLOADING, UploadState.PAUSED, UploadState.QUEUED])
def test_metadata_editable_before_reader(auth_api, state):
    upload_id = make(auth_api)
    UploadedFile.objects.filter(pk=upload_id).update(state=state)
    resp = auth_api.patch(
        f"/api/uploads/{upload_id}/", {"priority": 9, "tags": ["new"], "display_name": "Renamed"}, format="json"
    )
    assert resp.status_code == 200, resp.json()
    body = resp.json()
    assert (body["priority"], body["tags"], body["display_name"]) == (9, ["new"], "Renamed")


@pytest.mark.parametrize("state", [UploadState.READING, UploadState.READ_DONE, UploadState.EXPIRED])
def test_metadata_locked_after_reader(auth_api, state):
    upload_id = make(auth_api)
    UploadedFile.objects.filter(pk=upload_id).update(state=state)
    resp = auth_api.patch(f"/api/uploads/{upload_id}/", {"priority": 9}, format="json")
    assert resp.status_code == 409
    assert resp.json()["code"] == "not_editable"
    assert UploadedFile.objects.get(pk=upload_id).priority == 5


def test_empty_display_name_falls_back_to_file_name(auth_api):
    upload_id = make(auth_api, display_name="Custom")
    resp = auth_api.patch(f"/api/uploads/{upload_id}/", {"display_name": ""}, format="json")
    assert resp.json()["display_name"] == "data.bin"


@pytest.mark.parametrize("payload", [{}, {"priority": 11}, {"tags": [""]}])
def test_metadata_validation(auth_api, payload):
    upload_id = make(auth_api)
    resp = auth_api.patch(f"/api/uploads/{upload_id}/", payload, format="json")
    assert resp.status_code == 400
    assert resp.json()["code"] == "validation_error"


def test_metadata_unknown_upload(auth_api):
    resp = auth_api.patch("/api/uploads/00000000-0000-0000-0000-000000000000/", {"priority": 1}, format="json")
    assert resp.status_code == 404
