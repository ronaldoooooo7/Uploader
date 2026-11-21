"""Django admin and the JSON API share account policy and revocation state."""
import pytest
from django.contrib.auth import SESSION_KEY

from accounts.models import AccountSecurity

pytestmark = pytest.mark.django_db
ADMIN_LOGIN = "/admin/login/"
TOKEN = "/api/auth/token/"


def test_lockout_is_shared_between_admin_and_api(client, api, admin_user, settings):
    settings.LOGIN_MAX_FAILURES = 2
    settings.LOGIN_LOCKOUT_MINUTES = 15
    credentials = {"username": admin_user.username, "password": "incorrect"}
    assert api.post(TOKEN, credentials, format="json").status_code == 401
    response = client.post(ADMIN_LOGIN, credentials)
    assert response.context["form"].non_field_errors().as_data()[0].code == "throttled"
    assert SESSION_KEY not in client.session
    locked = api.post(TOKEN, {**credentials, "password": "pw-admin-123"}, format="json")
    assert locked.status_code == 429
    assert 0 < int(locked["Retry-After"]) <= 900


@pytest.mark.parametrize("pending", [False, True], ids=["staff-without-admin-role", "pending-superuser"])
def test_admin_login_requires_superuser_and_completed_password_change(client, admin_user, pending):
    admin_user.is_superuser = pending
    admin_user.save(update_fields=["is_superuser"])
    AccountSecurity.objects.create(user=admin_user, force_password_change=pending)
    response = client.post(ADMIN_LOGIN, {"username": admin_user.username, "password": "pw-admin-123"})
    assert response.context["form"].non_field_errors()
    assert SESSION_KEY not in client.session


def test_reactivation_does_not_restore_django_admin_session(client, admin_api, other_user):
    other_user.is_staff = other_user.is_superuser = True
    other_user.save()
    url = f"/api/auth/users/{other_user.pk}/"
    assert client.post(ADMIN_LOGIN, {"username": other_user.username, "password": "pw-bob-123"}).status_code == 302
    assert client.get("/admin/").status_code == 200
    assert admin_api.patch(url, {"is_active": False}, format="json").status_code == 200
    assert admin_api.patch(url, {"is_active": True}, format="json").status_code == 200
    assert client.get("/admin/").url.startswith(ADMIN_LOGIN)
    assert client.post(ADMIN_LOGIN, {"username": other_user.username, "password": "pw-bob-123"}).status_code == 302
    assert client.get("/admin/").status_code == 200
