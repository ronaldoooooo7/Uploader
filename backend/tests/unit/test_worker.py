from datetime import timedelta

import pytest
from django.core.management import call_command
from django.utils import timezone

from tests.conftest import start_payload
from uploads import services
from uploads.models import UploadedFile, UploadState

pytestmark = pytest.mark.django_db


@pytest.fixture
def make(auth_api, upload_settings):
    upload_settings(MAX_CONCURRENT=10)

    def create(**fields):
        resp = auth_api.post("/api/uploads/", start_payload(), format="json")
        assert resp.status_code == 201
        upload_id = resp.json()["upload"]["id"]
        if fields:
            UploadedFile.objects.filter(pk=upload_id).update(**fields)
        return UploadedFile.objects.get(pk=upload_id)

    return create


def ago(**kwargs):
    return timezone.now() - timedelta(**kwargs)


def test_mark_stalled_pauses_only_inactive_uploads(make):
    # create both first: starting an upload also runs mark_stalled
    stale, fresh = make(), make()
    UploadedFile.objects.filter(pk=stale.pk).update(last_activity_at=ago(minutes=31))
    UploadedFile.objects.filter(pk=fresh.pk).update(last_activity_at=ago(minutes=5))
    assert services.mark_stalled() == 1
    stale.refresh_from_db()
    fresh.refresh_from_db()
    assert stale.state == UploadState.PAUSED and fresh.state == UploadState.UPLOADING


def test_expire_aborts_inactive_unfinished_uploads(make, storage):
    paused = make(state=UploadState.PAUSED, last_activity_at=ago(days=8))
    assert services.expire_inactive() == 1
    paused.refresh_from_db()
    assert paused.state == UploadState.EXPIRED and paused.expired_at
    assert paused.s3_upload_id in storage.aborted


def test_long_active_upload_is_not_expired(make):
    """D26: a 1 TB upload may run longer than 7 days; only inactivity counts."""
    active = make(created_at=ago(days=10), last_activity_at=ago(minutes=1))
    assert services.expire_inactive() == 0
    active.refresh_from_db()
    assert active.state == UploadState.UPLOADING


def test_finished_uploads_never_expire(make):
    done = make(state=UploadState.QUEUED, last_activity_at=ago(days=30))
    assert services.expire_inactive() == 0
    done.refresh_from_db()
    assert done.state == UploadState.QUEUED


def test_abort_failure_is_retried_later(make, storage):
    paused = make(state=UploadState.PAUSED, last_activity_at=ago(days=8))
    storage.fail.add("abort_multipart")
    assert services.expire_inactive() == 0
    paused.refresh_from_db()
    assert paused.state == UploadState.PAUSED
    storage.fail.clear()
    assert services.expire_inactive() == 1


def test_run_worker_once(make):
    stale = make(last_activity_at=ago(minutes=45))
    call_command("run_worker", "--once")
    stale.refresh_from_db()
    assert stale.state == UploadState.PAUSED
