"""Reader flow with real MinIO and the HTTP mock reader service (strong machine only)."""

import json
import os

import pytest
import urllib3
from django.conf import settings
from rest_framework.test import APIClient

from tests.integration.conftest import sha256
from tests.integration.test_minio import CONTENT, SIZE, start, upload_parts
from uploads.models import UploadedFile, UploadState

pytestmark = [pytest.mark.integration, pytest.mark.django_db]

CONTROL_URL = os.environ.get("MOCK_READER_CONTROL_URL", "http://mock-reader:8080/_control")


def control(**config):
    response = urllib3.request("POST", CONTROL_URL, body=json.dumps(config), retries=False)
    assert response.status == 200, response.data
    return json.loads(urllib3.request("GET", CONTROL_URL, retries=False).data)


@pytest.fixture(autouse=True)
def reset_mock_reader():
    control(reset=True)


@pytest.fixture
def reader():
    client = APIClient()
    client.credentials(HTTP_X_API_KEY=settings.READER["API_KEY"])
    return client


@pytest.fixture
def uploaded(auth_api, real_storage):
    """A really uploaded file (queued) in MinIO."""
    upload = start(auth_api, priority=6).json()["upload"]
    row = UploadedFile.objects.get(pk=upload["id"])
    try:
        upload_parts(auth_api, upload["id"], [1, 2, 3])
        assert auth_api.post(f"/api/uploads/{upload['id']}/complete/", format="json").status_code == 200
        yield upload
    finally:
        real_storage.abort_multipart(row.object_key, row.s3_upload_id)
        real_storage.client.remove_object(real_storage.bucket, row.object_key)


def report(file_id, state, lines_read=0, lines_accepted=0):
    control(files=[{"file_id": file_id, "state": state, "lines_read": lines_read, "lines_accepted": lines_accepted}])


def test_download_url_given_to_the_reader_works(reader, uploaded):
    resp = reader.post("/api/reader/new_file/")
    assert resp.status_code == 200, resp.json()
    body = resp.json()
    assert body["file_id"] == uploaded["object_key"]
    download = urllib3.request("GET", body["download_url"], retries=False)
    assert download.status == 200
    assert len(download.data) == SIZE and sha256(download.data) == sha256(CONTENT)


def test_reader_cycle_with_status_api(reader, uploaded):
    file_id = reader.post("/api/reader/new_file/").json()["file_id"]

    report(file_id, "reading", 1000, 990)
    busy = reader.post("/api/reader/new_file/")
    assert busy.status_code == 409 and busy.json()["code"] == "file_in_reading"
    state = control()
    assert state["calls"] == 1 and state["last_api_key"] == settings.READER["API_KEY"]
    assert state["last_body"] == {"file_ids": [file_id]}
    row = UploadedFile.objects.get(pk=uploaded["id"])
    assert (row.lines_read, row.lines_accepted) == (1000, 990)

    report(file_id, "done", 2000, 1980)
    assert reader.post("/api/reader/new_file/").status_code == 204
    row.refresh_from_db()
    assert row.state == UploadState.READ_DONE and row.lines_read == 2000


def test_file_dropped_by_the_reader_is_requeued(reader, uploaded):
    file_id = reader.post("/api/reader/new_file/").json()["file_id"]
    control(files=[])
    again = reader.post("/api/reader/new_file/")
    assert again.status_code == 200 and again.json()["file_id"] == file_id
    assert UploadedFile.objects.get(pk=uploaded["id"]).requeue_count == 1


def test_status_api_error_keeps_the_file_reading(reader, uploaded):
    file_id = reader.post("/api/reader/new_file/").json()["file_id"]
    control(status_code=503)
    assert reader.post("/api/reader/new_file/").status_code == 409
    row = UploadedFile.objects.get(pk=uploaded["id"])
    assert row.state == UploadState.READING and "HTTP 503" in row.reader_error


def test_slow_status_api_times_out(reader, uploaded, settings):
    settings.READER = {**settings.READER, "TIMEOUT_SECONDS": 1}
    file_id = reader.post("/api/reader/new_file/").json()["file_id"]
    control(delay=3)
    assert reader.post("/api/reader/new_file/").status_code == 409
    assert "unreachable" in UploadedFile.objects.get(pk=uploaded["id"]).reader_error
