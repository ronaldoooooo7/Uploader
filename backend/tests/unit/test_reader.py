"""Reader queue: new_file, status handling, polling (Phase 2). The status API is stubbed here;
tests/unit/test_reader_client.py and the integration tests use a real HTTP mock reader."""

from datetime import timedelta
from types import SimpleNamespace

import pytest
from django.core.management import call_command
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.test import APIClient

from reader import services
from reader.client import ReaderStatusError, parse_status
from tests.conftest import client_for
from uploads.models import UploadedFile, UploadState

pytestmark = pytest.mark.django_db

KEY = "unit-reader-key"
URL = "/api/reader/new_file/"


class StatusStub:
    """Replaces reader.client.fetch_status."""

    def __init__(self):
        self.files = []
        self.error = None
        self.calls = 0
        self.asked = []

    def __call__(self, file_ids):
        self.calls += 1
        self.asked.append([str(f) for f in file_ids])
        if self.error:
            raise ReaderStatusError(self.error)
        return parse_status({"files": self.files})

    def report(self, upload, state, lines_read=0, lines_accepted=0):
        self.files = [
            {"file_id": upload.object_key, "state": state, "lines_read": lines_read, "lines_accepted": lines_accepted}
        ]


@pytest.fixture
def status(monkeypatch):
    stub = StatusStub()
    monkeypatch.setattr("reader.client.fetch_status", stub)
    return stub


@pytest.fixture
def reader():
    client = APIClient()
    client.credentials(HTTP_X_API_KEY=KEY)
    return client


@pytest.fixture
def queued(user):
    counter = {"n": 0}

    def create(priority=5, state=UploadState.QUEUED, started_ago=None, uploaded_ago=None):
        counter["n"] += 1
        now = timezone.now()
        name = f"file{counter['n']}.csv"
        return UploadedFile.objects.create(
            display_name=name,
            original_filename=name,
            size_bytes=100,
            client_last_modified=1,
            tags=["t"],
            priority=priority,
            bucket="test-bucket",
            object_key=f"2026/11/07/x/{name}",
            part_size=5 * 1024 * 1024,
            total_parts=1,
            uploaded_bytes=100,
            state=state,
            created_by=user,
            created_at=now - (started_ago or timedelta(0)),
            uploaded_at=now - (uploaded_ago or timedelta(0)),
        )

    return create


def refresh(upload):
    upload.refresh_from_db()
    return upload


# ------------------------------------------------------------------- auth
def test_new_file_needs_the_api_key(api, user):
    assert api.post(URL).json()["code"] == "invalid_api_key"
    api.credentials(HTTP_X_API_KEY="wrong")
    resp = api.post(URL)
    assert resp.status_code == 401 and resp.json()["code"] == "invalid_api_key"
    # a logged-in user is not the reader
    assert client_for(user).post(URL).status_code == 401


def test_new_file_refused_when_no_key_is_configured(reader, settings):
    settings.READER = {**settings.READER, "API_KEY": ""}
    assert reader.post(URL).status_code == 401


# ------------------------------------------------------------------ queue
def test_empty_queue_gives_204(reader, status):
    resp = reader.post(URL)
    assert resp.status_code == 204
    assert status.calls == 0  # nothing reading -> no status call


def test_highest_priority_first(reader, queued):
    queued(priority=3)
    top = queued(priority=10)
    queued(priority=7)
    assert reader.post(URL).json()["file_id"] == top.object_key


def test_equal_priority_earliest_upload_start_first(reader, queued):
    """D29: the upload that STARTED first wins, even if it finished uploading later."""
    late_start = queued(priority=5, started_ago=timedelta(hours=1), uploaded_ago=timedelta(hours=1))
    early_start = queued(priority=5, started_ago=timedelta(days=2), uploaded_ago=timedelta(minutes=1))
    assert reader.post(URL).json()["file_id"] == early_start.object_key
    assert late_start.pk != early_start.pk


@pytest.mark.parametrize(
    "state", [UploadState.UPLOADING, UploadState.PAUSED, UploadState.EXPIRED, UploadState.READ_DONE]
)
def test_only_uploaded_files_are_handed_out(reader, queued, state):
    queued(priority=10, state=state)
    assert reader.post(URL).status_code == 204


def test_handed_out_file_payload_and_state(reader, queued):
    upload = queued(priority=8)
    resp = reader.post(URL)
    assert resp.status_code == 200
    body = resp.json()
    assert body["file_id"] == upload.object_key
    assert body["bucket"] == "test-bucket" and body["object_key"] == upload.object_key
    assert body["download_url"].startswith("http://minio.test/test-bucket/")
    assert body["download_url_expires_at"]
    assert (body["size_bytes"], body["priority"], body["tags"]) == (100, 8, ["t"])
    upload = refresh(upload)
    assert upload.state == UploadState.READING and upload.reading_started_at


# ------------------------------------------------------- while a file is read
def test_second_call_while_reading_gives_409_and_updates_lines(reader, queued, status):
    first = queued()
    queued()
    reader.post(URL)
    status.report(first, "reading", 1200, 1100)
    resp = reader.post(URL)
    assert resp.status_code == 409
    body = resp.json()
    assert body["code"] == "file_in_reading"
    assert body["file"]["file_id"] == first.object_key and body["file"]["download_url"]
    assert status.calls == 1  # D30: checked right away
    assert status.asked == [[first.object_key]]  # the reader is told which file(s) we think it reads
    first = refresh(first)
    assert (first.state, first.lines_read, first.lines_accepted) == (UploadState.READING, 1200, 1100)
    assert first.reader_status_at


def test_finished_file_is_closed_and_the_next_one_returned(reader, queued, status):
    first = queued(priority=9)
    second = queued(priority=1)
    reader.post(URL)
    status.report(first, "done", 5000, 4900)
    resp = reader.post(URL)
    assert resp.status_code == 200 and resp.json()["file_id"] == second.object_key
    first = refresh(first)
    assert first.state == UploadState.READ_DONE and first.read_finished_at
    assert (first.lines_read, first.lines_accepted) == (5000, 4900)


def test_finished_file_and_empty_queue_gives_204(reader, queued, status):
    first = queued()
    reader.post(URL)
    status.report(first, "done", 1, 1)
    assert reader.post(URL).status_code == 204
    assert refresh(first).state == UploadState.READ_DONE


def test_file_missing_from_status_is_requeued(reader, queued, status):
    """FR15: missing from a successful response -> back to the queue (and handed out again)."""
    only = queued()
    reader.post(URL)
    status.report(only, "reading", 10, 9)
    reader.post(URL)
    status.files = []
    resp = reader.post(URL)
    assert resp.status_code == 200 and resp.json()["file_id"] == only.object_key
    only = refresh(only)
    assert only.state == UploadState.READING and only.requeue_count == 1
    assert only.lines_read is None and only.lines_accepted is None


def test_requeued_file_follows_queue_order(reader, queued, status):
    low = queued(priority=2)
    reader.post(URL)
    high = queued(priority=9)
    status.files = []  # reader dropped `low`
    assert reader.post(URL).json()["file_id"] == high.object_key
    assert refresh(low).state == UploadState.QUEUED


def test_status_api_error_changes_nothing(reader, queued, status):
    """D25: unreachable/error -> file stays reading, warning stored, no requeue."""
    first = queued()
    reader.post(URL)
    status.report(first, "reading", 7, 7)
    reader.post(URL)
    status.error = "status API unreachable: ConnectTimeoutError"
    resp = reader.post(URL)
    assert resp.status_code == 409
    first = refresh(first)
    assert first.state == UploadState.READING and first.requeue_count == 0
    assert first.reader_error.startswith("status API unreachable")
    assert first.lines_read == 7
    status.error = None
    reader.post(URL)
    assert refresh(first).reader_error == ""


def test_missing_status_url_counts_as_status_error(reader, queued, settings):
    settings.READER = {**settings.READER, "STATUS_URL": ""}
    first = queued()
    reader.post(URL)
    assert reader.post(URL).status_code == 409
    assert "READER_STATUS_URL" in refresh(first).reader_error


def test_metadata_is_locked_once_handed_out(reader, queued, auth_api):
    upload = queued()
    reader.post(URL)
    resp = auth_api.patch(f"/api/uploads/{upload.pk}/", {"priority": 1}, format="json")
    assert resp.status_code == 409 and resp.json()["code"] == "not_editable"


def test_history_shows_reading_progress(reader, queued, status, auth_api):
    upload = queued()
    reader.post(URL)
    status.report(upload, "reading", 300, 250)
    reader.post(URL)
    body = auth_api.get(f"/api/uploads/{upload.pk}/").json()
    assert (body["state"], body["state_label"]) == ("reading", "Reading")
    assert (body["lines_read"], body["lines_accepted"]) == (300, 250)


# ---------------------------------------------------------------- polling
@pytest.mark.parametrize("state", ["reading", "done"])
def test_page_refresh_checks_immediately_and_updates_progress(auth_api, queued, status, state):
    upload = queued(state=UploadState.READING)
    now = timezone.now()
    UploadedFile.objects.filter(pk=upload.pk).update(reading_started_at=now, reader_checked_at=now)
    status.report(upload, state, 123, 120)
    response = auth_api.post("/api/uploads/refresh-reader-status/")
    assert response.status_code == 200 and response.data == {"result": state}
    assert response["Cache-Control"] == "no-store"
    assert status.asked == [[upload.object_key]]
    assert refresh(upload).lines_read == 123
    assert upload.state == (UploadState.READ_DONE if state == "done" else UploadState.READING)


def test_page_refresh_skips_other_users_file_but_admin_can_refresh(auth_api, admin_api, queued, status, other_user):
    upload = queued(state=UploadState.READING)
    UploadedFile.objects.filter(pk=upload.pk).update(created_by=other_user)
    status.report(upload, "reading", 15, 12)
    assert auth_api.post("/api/uploads/refresh-reader-status/").data == {"result": None}
    assert status.calls == 0
    assert admin_api.post("/api/uploads/refresh-reader-status/").data == {"result": "reading"}
    assert status.calls == 1


def test_page_refresh_requires_auth_and_skips_idle_files(api, auth_api, queued, status):
    queued()
    assert api.post("/api/uploads/refresh-reader-status/").status_code == 401
    assert auth_api.post("/api/uploads/refresh-reader-status/").data == {"result": None}
    assert status.calls == 0


def test_page_refresh_keeps_progress_when_reader_unavailable(auth_api, queued, status):
    upload = queued(state=UploadState.READING)
    UploadedFile.objects.filter(pk=upload.pk).update(lines_read=42)
    status.error = "status API unreachable"
    assert auth_api.post("/api/uploads/refresh-reader-status/").data == {"result": "error"}
    assert refresh(upload).state == UploadState.READING and upload.lines_read == 42
    assert upload.reader_error == "status API unreachable"


def test_page_refresh_respects_password_change_gate(auth_api, user, queued, status):
    from accounts.models import AccountSecurity

    AccountSecurity.objects.update_or_create(user=user, defaults={"force_password_change": True})
    queued(state=UploadState.READING)
    response = auth_api.post("/api/uploads/refresh-reader-status/")
    assert response.status_code == 403 and response.data["code"] == "password_change_required"
    assert status.calls == 0


def test_poll_waits_for_the_interval(queued, status):
    upload = queued(state=UploadState.READING)
    UploadedFile.objects.filter(pk=upload.pk).update(reading_started_at=timezone.now() - timedelta(minutes=1))
    assert services.poll_reader() is None and status.calls == 0
    UploadedFile.objects.filter(pk=upload.pk).update(reading_started_at=timezone.now() - timedelta(minutes=6))
    status.report(upload, "reading", 5, 5)
    assert services.poll_reader() == "reading" and status.calls == 1
    assert services.poll_reader() is None and status.calls == 1  # checked just now


def test_poll_without_reading_file_does_nothing(queued, status):
    queued()
    assert services.poll_reader() is None and status.calls == 0


@pytest.mark.parametrize("minutes", [1, 3, 7])
def test_poll_uses_configured_interval_and_retries_errors(queued, status, settings, minutes):
    settings.READER = {**settings.READER, "POLL_INTERVAL_MINUTES": minutes}
    now = timezone.now()
    upload = queued(state=UploadState.READING)
    UploadedFile.objects.filter(pk=upload.pk).update(reading_started_at=now)
    due = now + timedelta(minutes=minutes)
    assert services.poll_reader(due - timedelta(microseconds=1)) is None
    assert status.calls == 0
    status.error = "status API unreachable"
    assert services.poll_reader(due) == "error"
    assert refresh(upload).state == UploadState.READING
    assert services.poll_reader(due + timedelta(minutes=minutes) - timedelta(microseconds=1)) is None
    assert status.calls == 1
    status.error = None
    status.report(upload, "done", 42, 40)
    assert services.poll_reader(due + timedelta(minutes=minutes)) == "done"
    assert status.calls == 2


def test_worker_loop_polls_repeatedly_without_new_file_requests(queued, status, settings, monkeypatch, caplog):
    from uploads.management.commands import run_worker

    settings.READER = {**settings.READER, "POLL_INTERVAL_MINUTES": 2}
    settings.WORKER_TICK_SECONDS = 30
    start = timezone.now()
    upload = queued(state=UploadState.READING)
    UploadedFile.objects.filter(pk=upload.pk).update(reading_started_at=start)
    status.report(upload, "reading", 42, 40)

    class Clock:
        elapsed = 0

        def is_set(self):
            return self.elapsed >= 330

        def wait(self, seconds):
            self.elapsed += seconds

    clock = Clock()
    monkeypatch.setattr(run_worker, "threading", SimpleNamespace(Event=lambda: clock))
    monkeypatch.setattr(run_worker, "signal", SimpleNamespace(SIGTERM=15, SIGINT=2, signal=lambda *_: None))
    monkeypatch.setattr(services.timezone, "now", lambda: start + timedelta(seconds=clock.elapsed))
    caplog.set_level("INFO", logger="reader.services")
    call_command("run_worker")
    assert status.asked == [[upload.object_key], [upload.object_key]]
    assert refresh(upload).reader_checked_at == start + timedelta(seconds=240)
    assert "trigger=scheduled" in caplog.text


def test_worker_marks_finished_file(queued, status):
    upload = queued(state=UploadState.READING)
    UploadedFile.objects.filter(pk=upload.pk).update(reading_started_at=timezone.now() - timedelta(minutes=10))
    status.report(upload, "done", 42, 40)
    call_command("run_worker", "--once")
    upload = refresh(upload)
    assert upload.state == UploadState.READ_DONE and upload.lines_read == 42


def test_database_allows_only_one_reading_file(queued):
    queued(state=UploadState.READING)
    second = queued()
    with pytest.raises(IntegrityError), transaction.atomic():
        UploadedFile.objects.filter(pk=second.pk).update(state=UploadState.READING)


def test_late_reader_response_cannot_reopen_a_finished_file(queued, status, reader):
    finished = queued(priority=10)
    following = queued()
    assert reader.post(URL).data["file_id"] == finished.object_key
    status.report(finished, "done", 90, 75)
    assert reader.post(URL).data["file_id"] == following.object_key
    assert services.apply_status(finished.pk, {}, timezone.now()) is None
    finished.refresh_from_db()
    assert (finished.state, finished.lines_read, finished.requeue_count) == (UploadState.READ_DONE, 90, 0)
    assert refresh(following).state == UploadState.READING


# ----------------------------------------------------------- status parsing
@pytest.mark.parametrize(
    "payload",
    [
        [],
        {"files": "x"},
        {"files": ["x"]},
        {"files": [{"file_id": "", "state": "done", "lines_read": 1, "lines_accepted": 1}]},
        {"files": [{"file_id": "6f1c1a52-62b1-4d55-9d5c-6c2b0b4b7e11", "state": "failed", "lines_read": 1, "lines_accepted": 1}]},
        {"files": [{"file_id": "6f1c1a52-62b1-4d55-9d5c-6c2b0b4b7e11", "state": "done", "lines_read": -1, "lines_accepted": 1}]},
        {"files": [{"file_id": "6f1c1a52-62b1-4d55-9d5c-6c2b0b4b7e11", "state": "done", "lines_read": True, "lines_accepted": 1}]},
        {"files": [{"file_id": "6f1c1a52-62b1-4d55-9d5c-6c2b0b4b7e11", "state": "done", "lines_read": 1}]},
    ],
)
def test_status_payload_must_follow_the_contract(payload):
    with pytest.raises(ReaderStatusError):
        parse_status(payload)


def test_status_payload_accepts_uppercase_ids():
    parsed = parse_status(
        {"files": [{"file_id": "6F1C1A52-62B1-4D55-9D5C-6C2B0B4B7E11", "state": "done", "lines_read": 3, "lines_accepted": 2}]}
    )
    (status,) = parsed.values()
    assert str(status.file_id) == "6f1c1a52-62b1-4d55-9d5c-6c2b0b4b7e11" and status.lines_accepted == 2
