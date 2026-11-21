from datetime import datetime, timedelta, timezone as datetime_timezone
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import LoginAttempt
from tests.conftest import start_payload
from uploads.models import UploadedFile, UploadState
from uploads.services import cleanup_cancelled_uploads

pytestmark = pytest.mark.django_db
USERS = "/api/auth/users/"
LOGIN = "/api/auth/token/"


def login(username, password):
    client = APIClient()
    response = client.post(LOGIN, {"username": username, "password": password}, format="json")
    assert response.status_code == 200, response.data
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.data['access']}")
    return client, response.data


def test_provision_forces_password_change_and_revokes_all_tokens(admin_api, auth_api):
    assert auth_api.get(USERS).status_code == 403
    assert auth_api.post(USERS, {}, format="json").status_code == 403
    assert auth_api.get("/api/auth/me/").json()["force_password_change"] is False
    created = admin_api.post(USERS, {}, format="json")
    assert created.status_code == 201
    assert created["Cache-Control"] == "no-store"
    temporary = created.data["password"]
    username = created.data["user"]["username"]

    client, tokens = login(username, temporary)
    second, other_tokens = login(username, temporary)
    assert client.get("/api/auth/me/").json()["force_password_change"] is True
    assert client.patch("/api/auth/me/", {"email": "new@example.com"}, format="json").json()["code"] == (
        "password_change_required"
    )
    for path in ("/api/uploads/", "/api/stats/", "/api/elastic/records/"):
        assert client.get(path).json()["code"] == "password_change_required"

    new_password = "permanent-password-123"
    assert client.post("/api/auth/password/", {
        "current_password": temporary, "password": new_password,
    }, format="json").status_code == 204
    for session, old in [(client, tokens), (second, other_tokens)]:
        assert session.get("/api/auth/me/").status_code == 401
        assert session.post(f"{LOGIN}refresh/", {"refresh": old["refresh"]}, format="json").status_code == 401

    fresh, fresh_tokens = login(username, new_password)
    assert fresh.get("/api/uploads/").status_code == 200
    assert fresh.get("/api/auth/me/").json()["force_password_change"] is False
    assert fresh.post("/api/auth/password/", {
        "current_password": new_password, "password": "changed-again-password-123",
    }, format="json").status_code == 204
    assert fresh.post(f"{LOGIN}refresh/", {"refresh": fresh_tokens["refresh"]}, format="json").status_code == 401


def test_fifth_failure_locks_account_until_expiry(api, user):
    for _ in range(4):
        assert api.post(LOGIN, {"username": user.username, "password": "wrong"}, format="json").status_code == 401
    locked = api.post(LOGIN, {"username": user.username, "password": "wrong"}, format="json")
    assert locked.status_code == 429 and int(locked["Retry-After"]) > 0
    assert api.post(LOGIN, {"username": user.username, "password": "pw-alice-123"}, format="json").status_code == 429
    LoginAttempt.objects.filter(pk=user.username).update(locked_until=timezone.now() - timedelta(seconds=1))
    login(user.username, "pw-alice-123")
    assert not LoginAttempt.objects.filter(pk=user.username).exists()


def test_deactivate_cleans_parts_and_prevents_old_tokens_reviving(
    admin_api, user, storage, django_capture_on_commit_callbacks,
):
    client, tokens = login(user.username, "pw-alice-123")
    upload = client.post("/api/uploads/", start_payload(), format="json").data["upload"]
    row = UploadedFile.objects.get(pk=upload["id"])
    multipart_id = row.s3_upload_id
    storage.put_part(multipart_id, 1, row.part_size)
    target = f"{USERS}{user.pk}/"
    assert admin_api.get(target).data["active_uploads"] == 1
    assert admin_api.patch(target, {"is_active": False}, format="json").status_code == 409
    assert client.get("/api/auth/me/").status_code == 200
    storage.fail.add("abort_multipart")
    with django_capture_on_commit_callbacks(execute=True):
        assert admin_api.patch(f"{target}?confirm_active_uploads=true", {"is_active": False}, format="json").status_code == 200
    row.refresh_from_db()
    assert row.state == UploadState.EXPIRED and row.cleanup_pending
    assert client.get("/api/uploads/").status_code == 401
    storage.fail.clear()
    cleanup_cancelled_uploads()
    assert multipart_id in storage.aborted
    row.refresh_from_db()
    assert not row.cleanup_pending and not row.s3_upload_id

    assert admin_api.patch(f"{USERS}{user.pk}/", {"is_active": True}, format="json").status_code == 200
    assert client.get("/api/auth/me/").status_code == 401
    assert client.post(f"{LOGIN}refresh/", {"refresh": tokens["refresh"]}, format="json").status_code == 401
    login(user.username, "pw-alice-123")


def test_user_scope_and_delete_preserve_completed_files(
    admin_api, auth_api, user, other_user, storage, django_capture_on_commit_callbacks,
):
    bob, tokens = login(other_user.username, "pw-bob-123")
    complete_id = bob.post("/api/uploads/", start_payload(), format="json").data["upload"]["id"]
    row = UploadedFile.objects.get(pk=complete_id)
    storage.put_all_parts(row)
    assert bob.post(f"/api/uploads/{complete_id}/complete/").status_code == 200
    active_id = bob.post("/api/uploads/", start_payload(filename="active.bin"), format="json").data["upload"]["id"]
    assert auth_api.get("/api/uploads/").data["count"] == 0
    assert auth_api.get("/api/stats/").data["files"]["total"] == 0
    assert admin_api.get("/api/uploads/").data["count"] == 2
    for key in (active_id, complete_id, str(uuid4())):
        url = f"/api/uploads/{key}/"
        assert auth_api.get(url).status_code == 404
        assert auth_api.patch(url, {}, format="json").status_code == 404
        for action in ("parts", "progress", "resume", "complete"):
            assert auth_api.post(f"{url}{action}/", {}, format="json").status_code == 404

    target = f"{USERS}{other_user.pk}/"
    assert auth_api.get(target).status_code == 403
    assert admin_api.get(target).data["active_uploads"] == 1
    refused = admin_api.delete(target)
    assert refused.status_code == 409 and refused.data["active_uploads"] == 1
    assert bob.get(f"/api/uploads/{active_id}/").status_code == 200
    with django_capture_on_commit_callbacks(execute=True):
        assert admin_api.delete(f"{target}?confirm_active_uploads=true").status_code == 204
    assert bob.get("/api/uploads/").status_code == 401
    assert bob.post(f"{LOGIN}refresh/", {"refresh": tokens["refresh"]}, format="json").status_code == 401
    row.refresh_from_db()
    assert row.state == UploadState.QUEUED and row.created_by_id is None
    assert row.object_key in storage.objects
    assert UploadedFile.objects.get(pk=active_id).state == UploadState.EXPIRED


def test_signed_in_user_can_update_only_their_email(api, auth_api, user, other_user):
    path = "/api/auth/me/"
    assert api.patch(path, {"email": "alice@example.com"}, format="json").status_code == 401
    assert auth_api.patch(path, {"email": "invalid"}, format="json").status_code == 400

    response = auth_api.patch(path, {
        "email": "alice@example.com", "username": "changed", "id": other_user.pk, "is_superuser": True,
    }, format="json")
    assert response.status_code == 200
    assert response.data["email"] == "alice@example.com"
    user.refresh_from_db()
    other_user.refresh_from_db()
    assert user.email == "alice@example.com" and other_user.email == ""
    assert user.username == "alice" and not user.is_superuser

    assert auth_api.patch(path, {"email": ""}, format="json").status_code == 200
    assert auth_api.get(path).data["email"] == ""


def test_idle_and_paused_accounts_need_no_upload_confirmation(admin_api, user, other_user, auth_api):
    idle_url = f"{USERS}{other_user.pk}/"
    assert admin_api.get(idle_url).data["active_uploads"] == 0
    assert admin_api.patch(idle_url, {"is_active": False}, format="json").status_code == 200
    assert admin_api.delete(idle_url).status_code == 204

    upload = auth_api.post("/api/uploads/", start_payload(), format="json").data["upload"]
    UploadedFile.objects.filter(pk=upload["id"]).update(state=UploadState.PAUSED)
    paused_url = f"{USERS}{user.pk}/"
    assert admin_api.get(paused_url).data["active_uploads"] == 0
    assert admin_api.patch(paused_url, {"is_active": False}, format="json").status_code == 200
    assert UploadedFile.objects.get(pk=upload["id"]).state == UploadState.EXPIRED


@pytest.mark.parametrize("action", ["delete", "deactivate"])
def test_admin_cannot_remove_self_even_with_confirmation(admin_api, admin_user, action):
    url = f"{USERS}{admin_user.pk}/?confirm_active_uploads=true"
    result = admin_api.delete(url) if action == "delete" else admin_api.patch(url, {"is_active": False}, format="json")
    assert result.status_code == 403
    assert admin_api.get(USERS).status_code == 200
    admin_user.refresh_from_db()
    assert admin_user.is_active


@pytest.mark.parametrize("current, new, field", [
    ("incorrect", "Another-password-829", "current_password"),
    ("pw-alice-123", "pw-alice-123", "password"),
    ("pw-alice-123", "123", "password"),
])
def test_invalid_password_change_preserves_session_and_credentials(auth_api, user, current, new, field):
    result = auth_api.post("/api/auth/password/", {"current_password": current, "password": new}, format="json")
    assert result.status_code == 400
    assert field in result.data["errors"]
    assert auth_api.get("/api/auth/me/").status_code == 200
    user.refresh_from_db()
    assert user.check_password("pw-alice-123")


def test_directory_filters_inclusive_dates_and_status_before_pagination(admin_api, admin_user, user, other_user):
    for account, day, active in [(admin_user, 9, True), (user, 10, False), (other_user, 11, True)]:
        account.date_joined = datetime(2025, 6, day, 12, tzinfo=datetime_timezone.utc)
        account.is_active = active
        account.save()
    params = {"started_after": "2025-06-10", "started_before": "2025-06-11", "ordering": "-name", "page_size": 1}
    page = admin_api.get(USERS, params)
    assert page.data["count"] == 2
    assert page.data["results"][0]["username"] == other_user.username
    page = admin_api.get(USERS, {**params, "name": "LI", "state": "inactive"})
    assert [row["username"] for row in page.data["results"]] == [user.username]
    assert admin_api.get(USERS, {**params, "name": "LI", "state": "active"}).data["count"] == 0
