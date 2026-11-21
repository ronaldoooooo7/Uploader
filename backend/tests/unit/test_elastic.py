"""Elastic page API: sample data, and the REST connector against a recording HTTP stub.
Real Elasticsearch 8 and 9 are tested in tests/integration/test_elastic.py."""

import base64
import socket

import pytest
from django.core.management import CommandError, call_command

from elastic.sample import SAMPLE_FIELDS, SAMPLE_SIZE, sample_rows
from elastic.services import column_label
from tests.http_stub import HttpStub

pytestmark = pytest.mark.django_db

URL = "/api/elastic/records/"


def es_hits(rows, total=None):
    total = len(rows) if total is None else total
    return {"hits": {"total": total, "hits": [{"_source": row} for row in rows]}}


@pytest.fixture
def es(settings):
    stub = HttpStub().start()
    settings.ELASTIC = {**settings.ELASTIC, "DATA_SOURCE": "elastic", "URL": stub.url, "INDEX": "events"}
    yield stub
    stub.stop()


# ---------------------------------------------------------------- sample data
def test_sample_data_page(auth_api):
    resp = auth_api.get(URL)
    assert resp.status_code == 200
    body = resp.json()
    assert body["source"] == "sample"
    assert [c["key"] for c in body["columns"]] == SAMPLE_FIELDS
    assert [c["label"] for c in body["columns"]] == ["Timestamp", "Source", "Event", "Count"]
    assert (body["count"], body["count_is_lower_bound"], body["page"], body["page_size"]) == (SAMPLE_SIZE, False, 1, 20)
    assert body["results"] == sample_rows()[:20]


def test_sample_data_paging(auth_api):
    assert auth_api.get(URL + "?page=13&page_size=20").json()["results"] == sample_rows()[240:250]
    assert auth_api.get(URL + "?page=14&page_size=20").json()["results"] == []


def test_sample_rows_are_stable_and_newest_first():
    rows = sample_rows()
    assert rows == sample_rows() and len(rows) == SAMPLE_SIZE
    assert all(set(r) == set(SAMPLE_FIELDS) for r in rows)
    stamps = [r["timestamp"] for r in rows]
    assert stamps == sorted(stamps, reverse=True) and len(set(stamps)) == len(stamps)


@pytest.mark.parametrize("query", ["?page=0", "?page_size=201", "?page=abc", "?page_size=0"])
def test_paging_validation(auth_api, query):
    resp = auth_api.get(URL + query)
    assert resp.status_code == 400 and resp.json()["code"] == "validation_error"


def test_records_need_login(api):
    assert api.get(URL).status_code == 401


def test_unknown_data_source(auth_api, settings):
    settings.ELASTIC = {**settings.ELASTIC, "DATA_SOURCE": "elasticsearch"}
    resp = auth_api.get(URL)
    assert resp.status_code == 503 and resp.json()["code"] == "elastic_not_configured"


def test_elastic_source_without_index(auth_api, settings):
    settings.ELASTIC = {**settings.ELASTIC, "DATA_SOURCE": "elastic", "INDEX": ""}
    resp = auth_api.get(URL)
    assert resp.status_code == 503 and "ELASTIC_INDEX" in resp.json()["detail"]


@pytest.mark.parametrize(
    "field, label", [("@timestamp", "Timestamp"), ("user.name", "User Name"), ("event_type", "Event Type")]
)
def test_column_labels(field, label):
    assert column_label(field) == label


# ------------------------------------------------------------- REST connector
def test_search_request_and_response(auth_api, es):
    es.respond(200, {"hits": {"total": {"value": 57, "relation": "eq"}, "hits": [{"_source": r} for r in sample_rows()[:5]]}})
    resp = auth_api.get(URL + "?page=2&page_size=5")
    assert resp.status_code == 200, resp.json()
    body = resp.json()
    assert (body["source"], body["count"], body["count_is_lower_bound"]) == ("elastic", 57, False)
    assert body["results"] == sample_rows()[:5]
    (request,) = es.requests
    assert (request.method, request.path) == ("POST", "/events/_search")
    assert request.json() == {
        "from": 5,
        "size": 5,
        "track_total_hits": 10_000,
        "_source": SAMPLE_FIELDS,
        "sort": [{"timestamp": {"order": "desc", "unmapped_type": "date"}}],
    }
    assert "Authorization" not in request.headers


def test_basic_auth_header(auth_api, es, settings):
    settings.ELASTIC = {**settings.ELASTIC, "USERNAME": "elastic", "PASSWORD": "s3cret"}
    es.respond(200, es_hits([]))
    auth_api.get(URL)
    expected = "Basic " + base64.b64encode(b"elastic:s3cret").decode()
    assert es.requests[0].headers["Authorization"] == expected


def test_api_key_wins_over_password(auth_api, es, settings):
    settings.ELASTIC = {**settings.ELASTIC, "USERNAME": "elastic", "PASSWORD": "x", "API_KEY": "abc123=="}
    es.respond(200, es_hits([]))
    auth_api.get(URL)
    assert es.requests[0].headers["Authorization"] == "ApiKey abc123=="


def test_fields_dotted_missing_and_objects(auth_api, es, settings):
    settings.ELASTIC = {**settings.ELASTIC, "FIELDS": ["@timestamp", "host.name", "missing", "labels"]}
    es.respond(200, es_hits([{"@timestamp": "t1", "host": {"name": "h1"}, "labels": {"a": 1}}]))
    body = auth_api.get(URL).json()
    assert [c["key"] for c in body["columns"]] == ["@timestamp", "host.name", "missing", "labels"]
    assert body["results"] == [{"@timestamp": "t1", "host.name": "h1", "missing": None, "labels": '{"a": 1}'}]


def test_old_style_total_and_no_sort(auth_api, es, settings):
    settings.ELASTIC = {**settings.ELASTIC, "SORT_FIELD": ""}
    es.respond(200, {"hits": {"total": 3, "hits": []}})
    assert auth_api.get(URL).json()["count"] == 3
    assert "sort" not in es.requests[0].json()


def test_count_is_capped_at_the_result_window(auth_api, es):
    es.respond(200, {"hits": {"total": {"value": 10_000, "relation": "gte"}, "hits": []}})
    body = auth_api.get(URL).json()
    assert (body["count"], body["count_is_lower_bound"]) == (10_000, True)


def test_pages_beyond_the_window_are_empty(auth_api, es):
    es.respond(200, {"hits": {"total": {"value": 10_000, "relation": "gte"}, "hits": []}})
    assert auth_api.get(URL + "?page=51&page_size=200").json()["results"] == []
    assert es.requests[-1].json()["size"] == 0
    auth_api.get(URL + "?page=500&page_size=20")  # start 9980 -> only 20 left
    assert (es.requests[-1].json()["from"], es.requests[-1].json()["size"]) == (9980, 20)
    auth_api.get(URL + "?page=100&page_size=101")  # start 9999 -> 1 left
    assert (es.requests[-1].json()["from"], es.requests[-1].json()["size"]) == (9999, 1)


def test_index_pattern_in_path(auth_api, es, settings):
    settings.ELASTIC = {**settings.ELASTIC, "INDEX": "logs-*,events"}
    es.respond(200, es_hits([]))
    auth_api.get(URL)
    assert es.requests[0].path == "/logs-*,events/_search"


@pytest.mark.parametrize(
    "status, body, expected",
    [
        (401, {"error": {"type": "security_exception"}, "status": 401}, "HTTP 401 (security_exception)"),
        (404, {"error": {"type": "index_not_found_exception"}, "status": 404}, "HTTP 404 (index_not_found_exception)"),
        (502, "<html>bad gateway</html>", "non-JSON"),
        (200, {"unexpected": True}, "Unexpected search response"),
    ],
)
def test_elasticsearch_errors_give_503(auth_api, es, status, body, expected):
    es.respond(status, body)
    resp = auth_api.get(URL)
    assert resp.status_code == 503
    assert resp.json()["code"] == "elastic_unavailable" and expected in resp.json()["detail"]


def test_slow_elasticsearch_times_out(auth_api, es, settings):
    settings.ELASTIC = {**settings.ELASTIC, "TIMEOUT_SECONDS": 0.5}
    es.respond(200, es_hits([]), delay=2)
    resp = auth_api.get(URL)
    assert resp.status_code == 503 and "unreachable" in resp.json()["detail"]


def test_unreachable_elasticsearch(auth_api, settings):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    settings.ELASTIC = {**settings.ELASTIC, "DATA_SOURCE": "elastic", "URL": f"http://127.0.0.1:{port}", "INDEX": "x"}
    resp = auth_api.get(URL)
    assert resp.status_code == 503 and "unreachable" in resp.json()["detail"]


def test_uploads_keep_working_when_elastic_is_broken(auth_api, settings):
    """D34: a broken Elastic setting only affects the Elastic page."""
    settings.ELASTIC = {**settings.ELASTIC, "DATA_SOURCE": "nonsense"}
    assert auth_api.get("/api/uploads/").status_code == 200
    assert auth_api.get("/api/stats/").status_code == 200


# ---------------------------------------------------------- sample loader
def test_load_sample_creates_index_and_bulk_loads(es):
    es.queue(200, {"acknowledged": True})  # PUT index
    es.respond(200, {"errors": False, "items": [{}] * SAMPLE_SIZE})  # _bulk
    call_command("elastic_load_sample")
    put, bulk = es.requests
    assert (put.method, put.path) == ("PUT", "/events")
    assert put.json()["mappings"]["properties"]["timestamp"]["type"] == "date"
    assert (bulk.method, bulk.path) == ("POST", "/_bulk?refresh=wait_for")
    assert bulk.headers["Content-Type"] == "application/x-ndjson"
    lines = bulk.body.decode().strip().split("\n")
    assert len(lines) == 2 * SAMPLE_SIZE


def test_load_sample_recreate_and_existing_index(es):
    es.queue(404, {"error": {"type": "index_not_found_exception"}})  # DELETE: nothing to delete
    es.queue(400, {"error": {"type": "resource_already_exists_exception"}})  # PUT: already there
    es.respond(200, {"errors": False, "items": []})
    call_command("elastic_load_sample", "--recreate")
    assert [r.method for r in es.requests] == ["DELETE", "PUT", "POST"]


def test_load_sample_reports_rejected_rows(es):
    es.queue(200, {"acknowledged": True})
    es.respond(200, {"errors": True, "items": []})
    with pytest.raises(CommandError, match="rejected"):
        call_command("elastic_load_sample")


def test_load_sample_needs_an_index(settings):
    settings.ELASTIC = {**settings.ELASTIC, "INDEX": ""}
    with pytest.raises(CommandError, match="ELASTIC_INDEX"):
        call_command("elastic_load_sample")


def test_exact_total_above_result_window_is_capped(auth_api, es):
    es.respond(200, {"hits": {"total": {"value": 11000, "relation": "eq"}, "hits": []}})
    response = auth_api.get(URL)
    assert response.status_code == 200
    assert response.data["count"] == 10000 and response.data["count_is_lower_bound"]


@pytest.mark.parametrize("recreate,method", [(True, "DELETE"), (False, "PUT")])
def test_sample_loader_stops_before_bulk_on_index_error(es, recreate, method):
    es.respond(403, {"error": {"type": "permission_denied"}})
    with pytest.raises(CommandError, match="403"):
        call_command("elastic_load_sample", recreate=recreate)
    assert [r.method for r in es.requests] == [method]
