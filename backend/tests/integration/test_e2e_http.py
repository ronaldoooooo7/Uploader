"""End-to-end over real HTTP against the running backend container (gunicorn + migrations +
ensure_admin + ensure_bucket), the way the UI will use it."""

import json
import os
import re
from hashlib import sha256
from uuid import uuid4

import pytest
import urllib3

from tests.integration.conftest import put_part

pytestmark = pytest.mark.integration

BASE = os.environ.get("E2E_BACKEND_URL", "").rstrip("/")
MIB = 1024 * 1024


@pytest.fixture(scope="module")
def http():
    if not BASE:
        pytest.skip("E2E_BACKEND_URL is not set")
    return urllib3.PoolManager(timeout=urllib3.Timeout(connect=5, read=60), retries=False)


def call(http, method, path, token=None, body=None, api_key=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if api_key:
        headers["X-API-Key"] = api_key
    response = http.request(method, BASE + path, body=json.dumps(body) if body is not None else None, headers=headers)
    data = json.loads(response.data) if response.data else None
    return response.status, data


@pytest.fixture(scope="module")
def admin_credentials(http):
    username = os.environ["ADMIN_USERNAME"]
    initial = os.environ["ADMIN_PASSWORD"]
    updated = initial + "-e2e-updated"
    status, data = call(http, "POST", "/api/auth/token/", body={"username": username, "password": initial})
    if status == 200:
        access = data["access"]
        status, me = call(http, "GET", "/api/auth/me/", access)
        assert status == 200
        if not me["force_password_change"]:
            return {"username": username, "password": initial}
        assert call(http, "GET", "/api/uploads/", access)[0] == 403
        assert call(http, "POST", "/api/auth/password/", access,
                    {"current_password": initial, "password": updated})[0] == 204
    return {"username": username, "password": updated}


@pytest.fixture(scope="module")
def token(http, admin_credentials):
    status, data = call(http, "POST", "/api/auth/token/", body=admin_credentials)
    assert status == 200, data
    return data["access"]


def test_health(http):
    assert call(http, "GET", "/api/health/") == (200, {"status": "ok"})


def test_admin_from_env_can_log_in(http, token):
    status, me = call(http, "GET", "/api/auth/me/", token)
    assert status == 200 and me["username"] == os.environ["ADMIN_USERNAME"]


def test_upload_through_the_running_stack(http, token):
    content = os.urandom(6 * MIB)
    payload = {
        "filename": "e2e.bin", "size": len(content), "last_modified": 1,
        "priority": 10, "tags": ["e2e"], "sha256": sha256(content).hexdigest(),
    }
    status, started = call(http, "POST", "/api/uploads/", token, payload)
    assert status == 201, started
    upload = started["upload"]
    status, signed = call(http, "POST", f"/api/uploads/{upload['id']}/parts/", token, {"part_numbers": [1, 2]})
    assert status == 200, signed
    for part in signed["parts"]:
        offset = (part["part_number"] - 1) * upload["part_size"]
        put_part(part["url"], content[offset : offset + part["size"]])
    status, done = call(http, "POST", f"/api/uploads/{upload['id']}/complete/", token)
    assert status == 200, done
    assert done["upload"]["state"] == "queued"
    status, duplicate = call(http, "POST", "/api/uploads/", token, {**payload, "filename": "renamed.bin"})
    assert status == 409 and duplicate["code"] == "duplicate_upload"
    status, history = call(http, "GET", "/api/uploads/?state=queued", token)
    assert status == 200 and any(r["id"] == upload["id"] for r in history["results"])


@pytest.mark.skipif(
    os.environ.get("E2E_ENGINE_CATALOG") != "1",
    reason="requires Uploader configured with a disposable Engine catalog",
)
def test_catalog_csv_and_crud_share_normalization_over_http(http, token):
    endpoint = "/api/offline-technology-properties/"
    prefix = "/fixture-" + uuid4().hex
    pattern = prefix + "/health"
    technology = "ExampleService"
    status, saved = call(http, "POST", endpoint, token, {"pattern": pattern.upper(), "technology": technology})
    assert status == 201 and saved["pattern"] == pattern
    target = endpoint + str(saved["id"]) + "/"
    try:
        content = f"pattern,technology\r\n{pattern},{technology}\r\n{prefix}/NEW,Other\r\n{prefix}/new,other\r\n"
        imported = http.request("POST", BASE + endpoint + "import/",
                                headers={"Authorization": f"Bearer {token}"},
                                fields={"file": ("sample.csv", content.encode(), "text/csv")})
        assert imported.status == 200
        assert json.loads(imported.data) == {"total": 3, "inserted": 1, "duplicates": 2}
        status, page = call(http, "GET", f"{endpoint}?pattern={prefix.upper()}&ordering=technology", token)
        assert status == 200 and page["count"] == 2
        assert [row["technology"] for row in page["results"]] == ["exampleservice", "other"]
        status, changed = call(http, "PATCH", target, token, {"technology": " Revised "})
        assert status == 200 and changed["technology"] == "revised"
        assert call(http, "DELETE", target, token)[0] == 204
        assert call(http, "GET", target, token)[0] == 404
    finally:
        status, page = call(http, "GET", f"{endpoint}?pattern={prefix}", token)
        assert status == 200
        for row in page["results"]:
            assert row["pattern"].startswith(prefix + "/")
            assert call(http, "DELETE", endpoint + str(row["id"]) + "/", token)[0] == 204


def test_stats_and_elastic_page_through_the_running_stack(http, token):
    status, stats = call(http, "GET", "/api/stats/", token)
    assert status == 200, stats
    assert stats["storage"]["total_bytes"] > 0 and stats["storage_error"] == ""
    assert stats["uploads"]["slots_max"] == 3
    status, records = call(http, "GET", "/api/elastic/records/?page_size=4", token)
    assert status == 200, records
    assert records["source"] == "sample" and len(records["columns"]) == 4 and len(records["results"]) == 4


FRONT = os.environ.get("E2E_FRONTEND_URL", "").rstrip("/")


@pytest.mark.skipif(not FRONT, reason="E2E_FRONTEND_URL is not set")
def test_ui_is_served_by_nginx(http):
    for path in ("/", "/elastic", "/login", "/users", "/profile", "/change-password", "/offline-technology-property"):
        response = http.request("GET", FRONT + path)
        assert response.status == 200
        page = response.data.decode()
        assert '<div id="root"></div>' in page and "<title>Uploader</title>" in page
    assert "no-cache" in http.request("GET", FRONT + "/").headers.get("Cache-Control", "")


@pytest.mark.skipif(not FRONT, reason="E2E_FRONTEND_URL is not set")
def test_api_and_admin_through_nginx(http, admin_credentials):
    response = http.request("GET", FRONT + "/api/health/")
    assert response.status == 200 and json.loads(response.data) == {"status": "ok"}
    login = http.request(
        "POST",
        FRONT + "/api/auth/token/",
        body=json.dumps(admin_credentials),
        headers={"Content-Type": "application/json"},
    )
    assert login.status == 200 and "access" in json.loads(login.data)
    admin = http.request("GET", FRONT + "/admin/login/", redirect=False)
    assert admin.status == 200 and b"Django" in admin.data
    css = http.request("GET", FRONT + "/static/admin/css/base.css")
    assert css.status == 200


@pytest.mark.skipif(not FRONT, reason="E2E_FRONTEND_URL is not set")
def test_swagger_through_nginx(http):
    page = http.request("GET", FRONT + "/api/docs/")
    assert page.status == 200
    html = page.data.decode()
    scripts = re.findall(r'src="([^"]+swagger-ui[^"]*\.js)"', html)
    assert scripts, "Swagger UI script tag not found"
    for src in scripts:  # bundled locally (sidecar), served by Django static through nginx
        assert http.request("GET", FRONT + src).status == 200, src
    schema = http.request("GET", FRONT + "/api/schema/?format=json")
    assert schema.status == 200 and "/api/reader/new_file/" in json.loads(schema.data)["paths"]


def _mock_reader(**config):
    url = os.environ["MOCK_READER_CONTROL_URL"]
    response = urllib3.request("POST", url, body=json.dumps(config), retries=False)
    assert response.status == 200


def test_reader_flow_through_the_running_stack(http, token):
    """The reader asks the running backend for files; the backend asks the (mock) reader status API."""
    key = os.environ["READER_API_KEY"]
    content = os.urandom(MIB)
    status, started = call(
        http, "POST", "/api/uploads/", token,
        {
            "filename": "reader-e2e.bin", "size": len(content), "last_modified": 2,
            "priority": 10, "tags": [], "sha256": sha256(content).hexdigest(),
        },
    )
    assert status == 201, started
    ours = started["upload"]["id"]
    status, signed = call(http, "POST", f"/api/uploads/{ours}/parts/", token, {"part_numbers": [1]})
    put_part(signed["parts"][0]["url"], content)
    assert call(http, "POST", f"/api/uploads/{ours}/complete/", token)[0] == 200

    _mock_reader(reset=True)
    done, seen = [], []
    for _ in range(20):  # earlier test files may be queued too; read them all
        status, body = call(http, "POST", "/api/reader/new_file/", api_key=key)
        if status == 204:
            break
        assert status == 200, body
        seen.append(body["file_id"])
        # while it is "reading", a new request must be refused
        _mock_reader(files=[*done, {"file_id": body["file_id"], "state": "reading", "lines_read": 1, "lines_accepted": 1}])
        status, refreshed = call(http, "POST", "/api/uploads/refresh-reader-status/", token)
        assert (status, refreshed) == (200, {"result": "reading"})
        busy_status, busy = call(http, "POST", "/api/reader/new_file/", api_key=key)
        assert busy_status == 409 and busy["code"] == "file_in_reading" and busy["file"]["file_id"] == body["file_id"]
        done.append({"file_id": body["file_id"], "state": "done", "lines_read": 7, "lines_accepted": 6})
        _mock_reader(files=done)  # the reader keeps finished files in its output (D24)
    assert started["upload"]["object_key"] in seen

    status, detail = call(http, "GET", f"/api/uploads/{ours}/", token)
    assert status == 200
    assert (detail["state"], detail["lines_read"], detail["lines_accepted"]) == ("read_done", 7, 6)
    assert call(http, "POST", "/api/reader/new_file/", api_key="wrong-key")[0] == 401


def test_deactivation_revokes_presigned_part_and_preserves_completed_upload(http, token):
    created_status, created = call(http, "POST", "/api/auth/users/", token, {})
    assert created_status == 201, created
    account = created["user"]
    credentials = {"username": account["username"], "password": created["password"]}
    status, session = call(http, "POST", "/api/auth/token/", body=credentials)
    assert status == 200, session
    password = credentials["password"] + "-updated"
    assert call(http, "POST", "/api/auth/password/", session["access"], {
        "current_password": credentials["password"], "password": password,
    })[0] == 204
    status, session = call(http, "POST", "/api/auth/token/", body={**credentials, "password": password})
    assert status == 200, session
    access = session["access"]

    ids = []
    signed_urls = []
    for filename in ("retained.bin", "revoked.bin"):
        content = os.urandom(MIB)
        status, started = call(http, "POST", "/api/uploads/", access, {
            "filename": filename, "size": len(content), "last_modified": 1, "priority": 1,
            "sha256": sha256(content).hexdigest(),
        })
        assert status == 201, started
        upload_id = started["upload"]["id"]
        ids.append(upload_id)
        status, parts = call(http, "POST", f"/api/uploads/{upload_id}/parts/", access, {"part_numbers": [1]})
        assert status == 200, parts
        url = parts["parts"][0]["url"]
        signed_urls.append(url)
        put_part(url, content)
    completed, unfinished = ids
    assert call(http, "POST", f"/api/uploads/{completed}/complete/", access)[0] == 200

    account_url = f"/api/auth/users/{account['id']}/"
    assert call(http, "PATCH", f"{account_url}?confirm_active_uploads=true", token, {"is_active": False})[0] == 200
    assert call(http, "GET", "/api/auth/me/", access)[0] == 401
    assert call(http, "POST", "/api/auth/token/refresh/", body={"refresh": session["refresh"]})[0] == 401
    assert http.request("PUT", signed_urls[-1], body=content).status == 404
    assert call(http, "GET", f"/api/uploads/{unfinished}/", token)[1]["state"] == "expired"
    assert call(http, "DELETE", account_url, token)[0] == 204
    status, retained = call(http, "GET", f"/api/uploads/{completed}/", token)
    assert status == 200 and retained["created_by"] is None and retained["uploaded_at"]
