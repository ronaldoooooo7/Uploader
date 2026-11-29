import os
from hashlib import sha256

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient
from accounts.authentication import issue_refresh

MIB = 1024 * 1024
GIB = 1024 * MIB
TIB = 1024 * GIB


def pytest_collection_modifyitems(config, items):
    """Integration tests need a real MinIO: they run only in docker-compose.test.yml."""
    if os.environ.get("RUN_INTEGRATION_TESTS") == "1":
        return
    skip = pytest.mark.skip(reason="needs MinIO; runs on the strong machine via docker-compose.test.yml")
    for item in items:
        if "integration" in item.keywords:
            item.add_marker(skip)


@pytest.fixture
def user(db):
    return get_user_model().objects.create_user(username="alice", password="pw-alice-123")


@pytest.fixture
def other_user(db):
    return get_user_model().objects.create_user(username="bob", password="pw-bob-123")


def client_for(user):
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {issue_refresh(user).access_token}")
    return client


@pytest.fixture
def api():
    return APIClient()


@pytest.fixture
def auth_api(user):
    return client_for(user)


@pytest.fixture
def upload_settings(settings):
    """Change UPLOADS values for one test: upload_settings(MAX_CONCURRENT=1)."""

    def apply(**values):
        settings.UPLOADS = {**settings.UPLOADS, **values}
        return settings.UPLOADS

    return apply


def start_payload(**overrides):
    payload = {
        "filename": "data.bin",
        "size": 40 * MIB,
        "last_modified": 1_700_000_000_000,
        "priority": 5,
        "sha256": sha256(os.urandom(32)).hexdigest(),
        "tags": ["a", "b"],
    }
    payload.update(overrides)
    return payload


@pytest.fixture
def admin_user(db):
    return get_user_model().objects.create_superuser(username="admin", password="pw-admin-123")


@pytest.fixture
def admin_api(admin_user):
    return client_for(admin_user)
