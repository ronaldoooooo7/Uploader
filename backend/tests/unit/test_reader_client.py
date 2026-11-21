"""reader.client.fetch_status over real HTTP against tests/mock_reader.py (in a thread)."""

import json
import socket
import threading

import pytest
import urllib3

from reader.client import ReaderStatusError, fetch_status
from tests.mock_reader import make_server

KEY = "unit-reader-key"
FILE_ID = "2026/11/21/526d35d3-fe28-4fef-9a4f-301770208437/sample5.txt"


@pytest.fixture
def mock_reader(settings):
    server = make_server(api_key=KEY)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    host, port = server.server_address
    base = f"http://{host}:{port}"
    settings.READER = {**settings.READER, "STATUS_URL": f"{base}/status", "API_KEY": KEY, "TIMEOUT_SECONDS": 2}

    def control(**config):
        response = urllib3.request("POST", f"{base}/_control", body=json.dumps(config))
        assert response.status == 200
        return json.loads(urllib3.request("GET", f"{base}/_control").data)

    yield control
    server.shutdown()
    server.server_close()


def test_fetch_parses_files_and_sends_the_key(mock_reader):
    mock_reader(files=[{"file_id": FILE_ID, "state": "reading", "lines_read": 10, "lines_accepted": 8}])
    result = fetch_status([FILE_ID])
    (status,) = result.values()
    assert (str(status.file_id), status.state, status.lines_read, status.lines_accepted) == (FILE_ID, "reading", 10, 8)
    seen = mock_reader()
    assert seen["last_api_key"] == KEY
    assert seen["last_body"] == {"file_ids": [FILE_ID]}


def test_http_error_is_a_status_error(mock_reader):
    mock_reader(status_code=503)
    with pytest.raises(ReaderStatusError, match="HTTP 503"):
        fetch_status([FILE_ID])


def test_wrong_key_is_a_status_error(mock_reader, settings):
    settings.READER = {**settings.READER, "API_KEY": "other"}
    with pytest.raises(ReaderStatusError, match="HTTP 401"):
        fetch_status([FILE_ID])


def test_non_json_is_a_status_error(mock_reader):
    mock_reader(raw="<html>oops</html>")
    with pytest.raises(ReaderStatusError, match="JSON"):
        fetch_status([FILE_ID])


def test_slow_reader_times_out(mock_reader, settings):
    settings.READER = {**settings.READER, "TIMEOUT_SECONDS": 0.5}
    mock_reader(delay=2)
    with pytest.raises(ReaderStatusError, match="unreachable"):
        fetch_status([FILE_ID])


def test_unreachable_reader(settings):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]  # closed again before the request: nothing listens there
    settings.READER = {**settings.READER, "STATUS_URL": f"http://127.0.0.1:{port}/status", "TIMEOUT_SECONDS": 2}
    with pytest.raises(ReaderStatusError, match="unreachable"):
        fetch_status([FILE_ID])
