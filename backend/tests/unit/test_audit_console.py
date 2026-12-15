import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread

import pytest

from audit_inventory.elastic_query import advanced_filter

pytestmark = pytest.mark.django_db


def test_elastic_connector_reads_credentials_and_metadata(api, auth_api, settings):
    assert api.get("/api/audit/console/").status_code == 401
    assert api.get("/api/audit/records/").status_code == 401

    requests = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            requests.append((self.path, json.loads(self.rfile.read(int(self.headers["Content-Length"])))))
            body = json.dumps({"hits": {"total": {"value": 1}, "hits": [{
                "_id": "doc", "_source": {"domain": "example.test", "bruteforce_status": "valid",
                    "url": "https://user:secret@example.test/path?token=secret",
                    "created_at": "2026-11-21T00:00:00Z",
                    "password": "s3cret", "username": "alice"},
            }]}}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            settings.ELASTIC = {**settings.ELASTIC, "URL": f"http://127.0.0.1:{server.server_port}"}
            settings.CREDENTIAL_ELASTIC_INDEX = "audit-metadata"
            response = auth_api.get("/api/audit/records/", {"status": "checked"})
            snapshot = auth_api.get("/api/audit/console/")
        finally:
            server.shutdown()
            thread.join()
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "private, no-store"
    assert snapshot.status_code == 200
    assert snapshot.data["source"] == "elastic"
    assert [(path, {"password", "username"}.issubset(payload["_source"])) for path, payload in requests[:1]] == [
        ("/audit-metadata/_search", True),
    ]
    _, payload = requests[0]
    status_query = payload["query"]["bool"]["filter"][0]["bool"]
    assert {"terms": {"bruteforce_status": ["valid", "invalid"]}} in status_query["should"]
    assert {"terms": {"bruteforce_status.keyword": ["valid", "invalid"]}} in status_query["should"]
    [row] = response.data["results"]
    assert row["username"] == "alice" and row["password"] == "s3cret"
    assert row["url"] == "https://example.test/path"
    assert row["discoveredAt"] == "2026-11-21T00:00:00Z"


def test_exists_operator_compiles_to_elastic():
    es_tree = {"type": "COND", "column": "suffix", "operator": "exists", "value": "*"}
    assert advanced_filter(json.dumps(es_tree)) == {"bool": {"must": [
        {"exists": {"field": "suffix.keyword"}},
        {"bool": {"must_not": [{"term": {"suffix.keyword": ""}}]}},
    ]}}
    es_missing = {**es_tree, "operator": "not_exists"}
    assert "must_not" in advanced_filter(json.dumps(es_missing))["bool"]


def test_elastic_advanced_search_compiles_to_query_dsl(auth_api, settings):
    bodies = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            bodies.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            body = json.dumps({"hits": {"total": {"value": 0}, "hits": []}}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    tree = {
        "type": "AND",
        "left": {"type": "COND", "column": "domain", "operator": "contains", "value": "sbi"},
        "right": {"type": "NOT", "expr": {
            "type": "COND", "column": "status", "operator": "equals", "value": "invalid",
        }},
    }
    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            settings.ELASTIC = {**settings.ELASTIC, "URL": f"http://127.0.0.1:{server.server_port}"}
            settings.CREDENTIAL_ELASTIC_INDEX = "reader_full_record"
            response = auth_api.get("/api/audit/records/", {"advanced": json.dumps(tree)})
        finally:
            server.shutdown()
            thread.join()
    assert response.status_code == 200
    [body] = bodies
    compound = next(
        clause for clause in body["query"]["bool"]["filter"]
        if "bool" in clause and "filter" in clause["bool"]
    )
    left, right = compound["bool"]["filter"]
    assert left == {"wildcard": {"domain.keyword": {"value": "*sbi*", "case_insensitive": True}}}
    assert right == {"bool": {"must_not": [
        {"term": {"bruteforce_status": {"value": "invalid", "case_insensitive": True}}}
    ]}}


def test_elastic_advanced_search_rejects_bad_fields_and_operators(auth_api, settings):
    settings.CREDENTIAL_ELASTIC_INDEX = "reader_full_record"
    for tree in (
        {"type": "COND", "column": "business", "operator": "contains", "value": "x"},
        {"type": "COND", "column": "domain", "operator": "nonsense", "value": "x"},
        {"type": "COND", "column": "domain", "operator": "contains", "value": 42},
    ):
        response = auth_api.get("/api/audit/records/", {"advanced": json.dumps(tree)})
        assert response.status_code == 400
        assert "advanced" in response.data["errors"]


def test_live_summary_uses_count_only_elastic_search(api, auth_api, settings, monkeypatch):
    settings.CREDENTIAL_ELASTIC_INDEX = "audit-metadata"
    seen = []

    def request(_settings, method, path, body):
        seen.append(body)
        assert (method, path) == ("POST", "/audit-metadata/_search")
        assert body["_source"] is False and body["size"] == 0
        assert body["track_total_hits"] is True
        assert body["query"]["bool"]["filter"][0]["wildcard"]["domain.keyword"]["value"] == "*shopnova*"
        periods = ("current", "previous", "valid_current", "valid_previous")
        return {"hits": {"total": {"value": 15000}}, "aggregations": {
            "statuses": {"buckets": {name: {"doc_count": count} for name, count in
                                      (("valid", 3), ("invalid", 2), ("uncheck", 7))}},
            "periods": {"buckets": {name: {"doc_count": 3} for name in periods}},
            "timeline": {"buckets": {"0": {"doc_count": 5, "valid": {"doc_count": 3}}}},
            "top_records": {"buckets": [{"key": "shopnova.com", "doc_count": 15000,
                                         "checked": {"doc_count": 5}, "valid": {"doc_count": 3}}]},
            "top_valid": {"buckets": []},
        }}

    monkeypatch.setattr("audit_inventory.elastic_metadata.request", request)
    url = "/api/audit/metadata-summary/"
    start, end = "2026-11-20T00:00:00Z", "2026-11-27T00:00:00Z"
    assert api.get(url).status_code == 401
    assert auth_api.get(url, {"start": start, "end": end, "edge": [end, start]}).status_code == 400
    response = auth_api.get(url, {"target": "shopnova", "start": start, "end": end, "edge": [start, end]})
    assert response.status_code == 200
    assert len(seen) == 1
    assert response.data["total"] == 15000 and response.data["unknown"] == 14988
    assert response.data["top_records"][0]["domain"] == "shopnova.com"
    assert response.data["timeline"] == [{"processed": 5, "valid": 3}]
