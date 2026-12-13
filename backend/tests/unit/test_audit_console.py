import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread

import pytest
from django.core.management import call_command

from audit_inventory.elastic_query import advanced_filter
from audit_inventory.models import AuditOutcome, SampleRecord, Target
from audit_inventory.query_filters import advanced_queryset
from audit_inventory.sample_progress import advance_sample_outcomes

pytestmark = pytest.mark.django_db


def test_console_seed_and_sample_pages(api, auth_api):
    for _ in range(2):
        call_command("seed_audit_sample")
    assert SampleRecord.objects.count() == 736
    for path in ("/api/audit/console/", "/api/audit/records/"):
        assert api.get(path).status_code == 401
    snapshot = auth_api.get("/api/audit/console/")
    assert snapshot.status_code == 200
    assert snapshot.headers["Cache-Control"] == "private, no-store"
    assert len(snapshot.data["targets"]) == 39
    assert len(snapshot.data["audits"]) == 61
    assert snapshot.data["comments"]
    targets = auth_api.get("/api/audit/targets/", {"search": "shopnova", "page_size": 1}).data
    assert targets["count"] == 1
    assert targets["results"][0]["domain"] == "shopnova.com"
    assert targets["results"][0]["recordCount"] > 0
    enriched = targets["results"][0]
    assert enriched["business"] and enriched["technologies"]
    enriched_records = auth_api.get("/api/audit/records/", {
        "target": enriched["domain"], "business": enriched["business"][:4],
        "category": enriched["technologies"][0]["category"],
    }).data
    assert enriched_records["count"] == enriched["recordCount"]
    sensitivity = auth_api.get("/api/audit/targets/", {"sensitivity": "High", "ordering": "-sensitivity_score"})
    assert sensitivity.status_code == 200
    assert sensitivity.data["count"] > 0
    assert all(any(sub["sensitivity"] == "High" for sub in target["subdomains"])
               for target in sensitivity.data["results"])
    jobs = auth_api.get("/api/audit/jobs/", {"stage": "queued", "page_size": 2}).data
    assert jobs["count"] >= 2
    assert all(job["stage"] == "queued" for job in jobs["results"])
    assert all(job["checked"] + job["unchecked"] == job["total"] for job in jobs["results"])
    page = auth_api.get("/api/audit/records/", {
        "status": "checked", "page_size": 10, "target": "SHOPNOVA.COM", "ordering": "-discoveredAt",
    }).data
    assert page["source"] == "sample"
    assert len(page["results"]) == 10
    assert all(r["status"] in ("valid", "invalid") and r["password"].startswith("sample-REC")
               for r in page["results"])
    dates = [r["discoveredAt"] for r in page["results"]]
    assert dates == sorted(dates, reverse=True)
    event_date = page["results"][0]["discoveredAt"]
    bounded = auth_api.get("/api/audit/records/", {"start": event_date.isoformat()}).data
    assert bounded["count"] > 0
    assert all(row["discoveredAt"] >= event_date for row in bounded["results"])


def test_elastic_connector_reads_credentials_and_metadata(auth_api, settings):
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
            settings.CREDENTIAL_DATA_SOURCE = "elastic"
            settings.CREDENTIAL_ELASTIC_INDEX = "audit-metadata"
            response = auth_api.get("/api/audit/records/", {"status": "checked"})
        finally:
            server.shutdown()
            thread.join()
    assert response.status_code == 200
    [(path, payload)] = requests
    assert path == "/audit-metadata/_search"
    assert {"password", "username"}.issubset(payload["_source"])
    status_query = payload["query"]["bool"]["filter"][0]["bool"]
    assert {"terms": {"bruteforce_status": ["valid", "invalid"]}} in status_query["should"]
    assert {"terms": {"bruteforce_status.keyword": ["valid", "invalid"]}} in status_query["should"]
    [row] = response.data["results"]
    assert row["username"] == "alice" and row["password"] == "s3cret"
    assert row["url"] == "https://example.test/path"
    assert row["discoveredAt"] == "2026-11-21T00:00:00Z"
    assert auth_api.get("/api/audit/console/").data["records"] == []


def test_exists_operator_filters_both_backends():
    Target.objects.create(domain="filled.example", business="Retail")
    Target.objects.create(domain="blank.example", business="")
    tree = {"type": "COND", "column": "business", "operator": "exists", "value": "*"}
    rows = advanced_queryset(Target.objects.all(), json.dumps(tree))
    assert [row.domain for row in rows] == ["filled.example"]
    missing = {**tree, "operator": "not_exists"}
    assert [row.domain for row in advanced_queryset(Target.objects.all(), json.dumps(missing))] == ["blank.example"]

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
            settings.CREDENTIAL_DATA_SOURCE = "elastic"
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
    settings.CREDENTIAL_DATA_SOURCE = "elastic"
    settings.CREDENTIAL_ELASTIC_INDEX = "reader_full_record"
    for tree in (
        {"type": "COND", "column": "business", "operator": "contains", "value": "x"},
        {"type": "COND", "column": "domain", "operator": "nonsense", "value": "x"},
        {"type": "COND", "column": "domain", "operator": "contains", "value": 42},
    ):
        response = auth_api.get("/api/audit/records/", {"advanced": json.dumps(tree)})
        assert response.status_code == 400
        assert "advanced" in response.data["errors"]


def test_advanced_filters_before_pagination(auth_api):
    call_command("seed_audit_sample")

    def rule(column, operator, value):
        return {"type": "COND", "column": column, "operator": operator, "value": value}

    search = {"type": "AND", "left": rule("domain", "regex", "^shopnova\\.com$"),
              "right": {"type": "OR", "left": rule("record_count", "gte", "1"),
                        "right": rule("business", "equals", "unmatched")}}
    result = auth_api.get("/api/audit/targets/", {"advanced": json.dumps(search), "page_size": 1})
    assert result.status_code == 200
    assert result.data["count"] == 1
    [row] = result.data["results"]
    assert row["domain"] == "shopnova.com"
    category = row["technologies"][0]["category"]
    expression = {"type": "AND", "left": rule("tech_categories", "any_of", category.lower()),
                  "right": {"type": "NOT", "expr": rule("status", "equals", "untried")}}
    where = {"target": row["domain"], "advanced": json.dumps(expression), "page_size": 1}
    first = auth_api.get("/api/audit/records/", where)
    second = auth_api.get("/api/audit/records/", {**where, "page": 2})
    assert first.status_code == second.status_code == 200
    assert first.data["count"] == second.data["count"] > 1
    assert first.data["results"][0]["id"] != second.data["results"][0]["id"]
    assert all(response.data["results"][0]["status"] != "untried" for response in (first, second))
    assert auth_api.get("/api/audit/records/", {"advanced": json.dumps(rule("password", "contains", "x"))}).status_code == 400


def test_live_summary_uses_count_only_elastic_search(api, auth_api, settings, monkeypatch):
    settings.CREDENTIAL_DATA_SOURCE = "elastic"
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


def test_worker_advances_only_sample_mode(settings):
    call_command("seed_audit_sample")
    settings.AUDIT_SAMPLE_PROGRESS = True
    before = SampleRecord.objects.filter(status="untried").count()
    running = AuditOutcome.objects.filter(stage="running").count()
    settings.CREDENTIAL_DATA_SOURCE = "elastic"
    advance_sample_outcomes()
    assert SampleRecord.objects.filter(status="untried").count() == before
    settings.CREDENTIAL_DATA_SOURCE = "sample"
    advance_sample_outcomes()
    advanced = before - SampleRecord.objects.filter(status="untried").count()
    assert 0 < advanced <= 2 * running
