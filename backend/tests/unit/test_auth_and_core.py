from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.core.management import CommandError, call_command
from django.db import DatabaseError

from config.env import find_placeholders

pytestmark = pytest.mark.django_db


def test_login_returns_access_and_refresh(api, user):
    resp = api.post("/api/auth/token/", {"username": "alice", "password": "pw-alice-123"}, format="json")
    assert resp.status_code == 200
    assert resp.data["access"] and resp.data["refresh"]


def test_login_wrong_password_gives_401_with_code(api, user):
    resp = api.post("/api/auth/token/", {"username": "alice", "password": "wrong"}, format="json")
    assert resp.status_code == 401
    assert resp.json()["code"] == "no_active_account"


def test_me_requires_login(api):
    resp = api.get("/api/auth/me/")
    assert resp.status_code == 401
    assert resp.json()["code"] == "not_authenticated"


def test_me_with_token(api, user):
    access = api.post("/api/auth/token/", {"username": "alice", "password": "pw-alice-123"}, format="json").data[
        "access"
    ]
    api.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
    resp = api.get("/api/auth/me/")
    assert resp.status_code == 200
    assert resp.json()["username"] == "alice"


def test_refresh_returns_new_tokens(api, user):
    tokens = api.post("/api/auth/token/", {"username": "alice", "password": "pw-alice-123"}, format="json").data
    resp = api.post("/api/auth/token/refresh/", {"refresh": tokens["refresh"]}, format="json")
    assert resp.status_code == 200
    assert resp.data["access"]
    assert resp.data["refresh"]  # rotation keeps long sessions alive


def test_invalid_token_has_code(api):
    api.credentials(HTTP_AUTHORIZATION="Bearer not-a-token")
    resp = api.get("/api/auth/me/")
    assert resp.status_code == 401
    assert resp.json()["code"] == "token_not_valid"


def test_ensure_admin_creates_once_and_never_overwrites(settings):
    settings.ADMIN_USERNAME = "root"
    settings.ADMIN_PASSWORD = "first-password-1"
    call_command("ensure_admin")
    admin = get_user_model().objects.get(username="root")
    assert admin.is_superuser and admin.is_staff
    admin.set_password("changed-in-admin")
    admin.save()
    settings.ADMIN_PASSWORD = "second-password-2"
    call_command("ensure_admin")
    admin.refresh_from_db()
    assert admin.check_password("changed-in-admin")


def test_ensure_admin_needs_password(settings):
    settings.ADMIN_USERNAME = "nobody"
    settings.ADMIN_PASSWORD = ""
    with pytest.raises(CommandError):
        call_command("ensure_admin")


def test_health_reports_an_outage_without_leaking_database_details(api):
    with patch("core.views.connection.ensure_connection", side_effect=DatabaseError("internal connection detail")):
        response = api.get("/api/health/")
    assert response.status_code == 503
    assert response.json() == {"status": "error", "database": "unavailable"}


def test_health_is_public(api):
    resp = api.get("/api/health/")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


def test_unknown_upload_gives_not_found_code(auth_api):
    resp = auth_api.get("/api/uploads/00000000-0000-0000-0000-000000000000/")
    assert resp.status_code == 404
    assert resp.json()["code"] == "not_found"


def test_find_placeholders():
    assert find_placeholders({"A": "CHANGE-ME", "B": "real", "C": "CHANGE-ME-x", "D": None}) == ["A", "C"]
