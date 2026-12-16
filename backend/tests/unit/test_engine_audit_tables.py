from types import SimpleNamespace

from django.http import QueryDict
from rest_framework.test import APIRequestFactory, force_authenticate

from audit_inventory import engine_tables
from audit_inventory.views import (
    AuditJobDetail,
    AuditJobList,
    ConsoleOutcomeList,
    ConsoleSnapshot,
    ConsoleTargetList,
    CredentialRecords,
)
from offline_technology.engine_client import EngineUnavailable
from offline_technology.views import TechnologyPropertyListView


def get_table(view, query, *, administrator=False):
    request = APIRequestFactory().get("/", query)
    force_authenticate(request, user=SimpleNamespace(is_authenticated=True, is_superuser=administrator))
    response = view.as_view()(request)
    assert response.status_code == 200, response.data
    return response.data


def test_engine_tables_with_test_only_inventory(monkeypatch):
    domain = {
        "id": 1, "domain": "fixture.example", "business": "Retail", "company": "Fixture",
        "enrichStatus": "done", "language": "en", "nationality": None,
    }
    subdomain = {
        "id": 2, "domainId": 1, "subdomain": "portal", "loginUrl": "https://portal.fixture.example/login",
        "technologies": [{"version": "2", "technology": {"name": "Portal", "categories": [{"name": "Web"}]}}],
    }
    audit = {
        "id": 3, "subdomainId": 2, "domain": "fixture.example", "subdomain": "portal",
        "loginUrl": "https://portal.fixture.example/login", "status": "done", "priority": 2,
        "totalCount": 9, "processedCount": 8, "validCount": 1, "createdAt": "2026-11-25",
        "startedAt": "2026-11-26", "endedAt": "2026-11-27",
    }
    monkeypatch.setattr("audit_inventory.views.record_counts", lambda domains: {name: 42 for name in domains})
    monkeypatch.setattr("audit_inventory.views.suffixes_for", lambda domains: {name: "com" for name in domains})
    monkeypatch.setattr("audit_inventory.views.total_records", lambda: 99)
    calls = []

    def request(method, resource, *, params):
        calls.append((method, resource, params))
        if resource == "target-page/":
            return {
                "count": 545, "page": 2, "next": "http://engine.test/next/",
                "previous": "http://engine.test/previous/",
                "results": [{**domain, "subdomains": [subdomain]}],
            }
        assert resource == "bruteforces/"
        if params.get("stage") == "queued":
            return {
                "count": 0, "page": 1, "next": None, "previous": None,
                "stages": {"done": 1, "all": 1}, "results": [],
            }
        return {
            "count": 1, "page": 1, "next": None, "previous": None,
            "stages": {"done": 1, "all": 1}, "results": [audit],
        }

    monkeypatch.setattr(engine_tables.engine_client, "request", request)
    target_page = get_table(ConsoleTargetList, {
        "category": ["Web", "CMS"], "ordering": "-first_subdomain", "page_size": 1, "page": 2,
    })
    assert target_page["count"] == 545 and "engine.test" not in target_page["next"]
    assert calls == [("GET", "target-page/", {
        "category": ["Web", "CMS"], "loginPages": "present", "enrichStatus": "done",
        "ordering": "-first_subdomain", "page_size": 1, "page": "2",
    })]
    assert target_page["results"][0]["loginPages"] == [subdomain["loginUrl"]]
    assert target_page["results"][0]["recordCount"] == 42
    assert target_page["results"][0]["suffix"] == "com"

    job_page = get_table(ConsoleOutcomeList, {"stage": "done", "from": "2026-11-25T00:00:00Z"})
    assert job_page["stages"] == {"done": 1, "all": 1}
    job = job_page["results"][0]
    assert (job["target"], job["startedAt"], job["endedAt"], job["checked"]) == (
        "fixture.example", "2026-11-26", "2026-11-27", 8,
    )
    assert get_table(ConsoleOutcomeList, {"stage": "queued"})["results"] == []

    calls.clear()
    snapshot = get_table(ConsoleSnapshot, {})
    assert [resource for _, resource, _ in calls] == ["target-page/", "bruteforces/"]
    assert snapshot["counts"] == {"targets": 545, "records": 99, "jobs": 1, "stages": {"done": 1, "all": 1}}


def test_target_page_passes_boolean_search_to_engine(monkeypatch):
    params = QueryDict(mutable=True)
    params["advanced"] = '{"type":"COND","column":"domain","operator":"contains","value":"fixture"}'

    def request(method, resource, *, params):
        assert params["advanced"].endswith('"fixture"}')
        return {"count": 0, "results": []}

    monkeypatch.setattr(engine_tables.engine_client, "request", request)
    assert engine_tables.target_page(params, size=10)["results"] == []


def test_target_page_enrichment_filter(monkeypatch):
    seen = []

    def request(method, resource, *, params):
        seen.append(params.copy())
        return {"count": 0, "results": []}

    monkeypatch.setattr(engine_tables.engine_client, "request", request)
    engine_tables.target_page(QueryDict("enrichStatus=all"), size=10)
    engine_tables.target_page(QueryDict("enrichStatus=failed"), size=10)
    assert "enrichStatus" not in seen[0]
    assert seen[1]["enrichStatus"] == "failed"


def test_target_list_sorts_by_elastic_record_count_and_suffix(monkeypatch):
    rows = [
        {"id": 1, "domain": "alpha.example", "enrichStatus": "done", "business": None, "company": None, "nationality": None, "language": None, "subdomains": []},
        {"id": 2, "domain": "beta.example", "enrichStatus": "done", "business": None, "company": None, "nationality": None, "language": None, "subdomains": []},
        {"id": 3, "domain": "gamma.example", "enrichStatus": "done", "business": None, "company": None, "nationality": None, "language": None, "subdomains": []},
    ]
    calls = []

    def request(method, resource, *, params):
        calls.append(params.copy())
        assert "ordering" not in params
        return {"count": len(rows), "next": None, "previous": None, "results": rows}

    monkeypatch.setattr(engine_tables.engine_client, "request", request)
    monkeypatch.setattr(
        "audit_inventory.views.record_counts",
        lambda domains: {d: {"alpha.example": 5, "beta.example": 50, "gamma.example": 10}[d] for d in domains},
    )
    monkeypatch.setattr(
        "audit_inventory.views.suffixes_for",
        lambda domains: {d: s for d, s in {"alpha.example": "org", "beta.example": "com"}.items() if d in domains},
    )

    by_count = get_table(ConsoleTargetList, {"ordering": "-record_count", "page_size": 2, "page": 1})
    assert [r["domain"] for r in by_count["results"]] == ["beta.example", "gamma.example"]
    assert [r["recordCount"] for r in by_count["results"]] == [50, 10]

    by_suffix_asc = get_table(ConsoleTargetList, {"ordering": "suffix", "page_size": 3, "page": 1})
    assert [r["domain"] for r in by_suffix_asc["results"]] == ["beta.example", "alpha.example", "gamma.example"]
    assert [r["suffix"] for r in by_suffix_asc["results"]] == ["com", "org", ""]

    by_suffix_desc = get_table(ConsoleTargetList, {"ordering": "-suffix", "page_size": 3, "page": 1})
    assert [r["domain"] for r in by_suffix_desc["results"]] == ["alpha.example", "beta.example", "gamma.example"]
    assert [r["suffix"] for r in by_suffix_desc["results"]] == ["org", "com", ""]


def test_credential_records_table_with_mock_elasticsearch(monkeypatch, settings):
    settings.CREDENTIAL_ELASTIC_INDEX = "test-credential-records"

    def search(config, method, path, body):
        assert (method, path) == ("POST", "/test-credential-records/_search")
        assert (body["from"], body["size"]) == (0, 1)
        assert body["track_total_hits"] is True
        assert body["query"]["bool"]["filter"]
        return {"hits": {"total": {"value": 2}, "hits": [{
            "_id": "test-record-1",
            "_source": {
                "domain": "fixture.example", "subdomain": "portal.fixture.example",
                "url": "https://portal.fixture.example/login?test=1",
                "username": "unit-test-user", "password": "synthetic-test-value",
                "sensitivity": "medium", "bruteforce_status": "uncheck", "created_at": "2026-11-25T00:00:00Z",
            },
        }]}}

    monkeypatch.setattr("audit_inventory.elastic_metadata.request", search)
    page = get_table(CredentialRecords, {"target": "fixture.example", "page_size": 1})
    row, = page["results"]
    assert page["source"] == "elastic" and page["count"] == 2
    assert row["url"] == "https://portal.fixture.example/login"
    assert (row["username"], row["password"], row["status"]) == (
        "unit-test-user", "synthetic-test-value", "uncheck",
    )


def test_credential_records_count_exceeds_max_result_window(monkeypatch, settings):
    settings.CREDENTIAL_ELASTIC_INDEX = "test-credential-records"

    def search(config, method, path, body):
        assert body["track_total_hits"] is True
        return {"hits": {"total": {"value": 535_512, "relation": "eq"}, "hits": [{
            "_id": "r1",
            "_source": {"domain": "x.com", "url": "http://x.com", "username": "u",
                         "password": "***", "bruteforce_status": "uncheck"},
        }]}}

    monkeypatch.setattr("audit_inventory.elastic_metadata.request", search)
    page = get_table(CredentialRecords, {"page_size": 20})
    assert page["count"] == 535_512
    assert len(page["results"]) == 1


def test_subdomain_filter_matches_label_and_hostname(monkeypatch, settings):
    """The console sends the full hostname (m.facebook.com) while ES stores the
    label (m); the filter must match either so bucket previews are not empty."""
    settings.CREDENTIAL_ELASTIC_INDEX = "test-credential-records"
    captured = {}

    def search(config, method, path, body):
        captured["body"] = body
        return {"hits": {"total": {"value": 0}, "hits": []}}

    monkeypatch.setattr("audit_inventory.elastic_metadata.request", search)
    get_table(CredentialRecords, {"target": "facebook.com", "subdomain": "m.facebook.com", "page_size": 1})
    clause = captured["body"]["query"]["bool"]["filter"][0]
    values = {list(q["term"].values())[0] for q in clause["bool"]["should"]}
    assert "m.facebook.com" in values
    assert "m" in values


def test_url_filter_matches_both_schemes(monkeypatch, settings):
    """The Engine sends https:// login URLs while ES stores http://; a manual
    url filter must match either scheme so the records page is not empty."""
    settings.CREDENTIAL_ELASTIC_INDEX = "test-credential-records"
    captured = {}

    def search(config, method, path, body):
        captured["body"] = body
        return {"hits": {"total": {"value": 0}, "hits": []}}

    monkeypatch.setattr("audit_inventory.elastic_metadata.request", search)
    get_table(CredentialRecords, {
        "target": "paysafecard.com",
        "url": "https://login.paysafecard.com/customer-auth/",
        "page_size": 1,
    })
    clause = captured["body"]["query"]["bool"]["filter"][0]
    values = {list(q["term"].values())[0] for q in clause["bool"]["should"]}
    assert "https://login.paysafecard.com/customer-auth/" in values
    assert "http://login.paysafecard.com/customer-auth/" in values


def test_offline_technology_table_with_mock_engine(engine_catalog):
    engine_catalog["technologies"].update({
        1: {"id": 1, "name": "Fixture Portal"},
        2: {"id": 2, "name": "Fixture Service"},
    })
    engine_catalog["endpoints"].update({
        10: {"id": 10, "path": "/test-login", "technologyId": 1, "sensitivity": "high"},
        11: {"id": 11, "path": "/test-health", "technologyId": 2, "sensitivity": "low"},
        12: {"id": 12, "path": "/test-help", "technologyId": 2, "sensitivity": "medium"},
    })

    page = get_table(TechnologyPropertyListView, {"ordering": "sensitivity", "page_size": 2}, administrator=True)
    assert page["count"] == 3 and page["next"] is not None
    assert [row["sensitivity"] for row in page["results"]] == ["low", "medium"]
    filtered = get_table(TechnologyPropertyListView, {"technology": "PORTAL"}, administrator=True)
    assert filtered["results"] == [
        {"id": 10, "pattern": "/test-login", "technology": "Fixture Portal", "sensitivity": "high"},
    ]


def test_target_list_attaches_per_login_page_record_counts_with_subdomain_fallback(monkeypatch, settings):
    settings.CREDENTIAL_ELASTIC_INDEX = "test-credential-records"
    rows = [{
        "id": 1,
        "domain": "cedar.test",
        "enrichStatus": "done",
        "business": None,
        "company": None,
        "nationality": None,
        "language": None,
        "subdomains": [
            {"id": 1, "subdomain": "www", "loginUrl": "https://www.cedar.test/login", "technologies": []},
            {"id": 2, "subdomain": "portal", "loginUrl": "https://portal.cedar.test/login", "technologies": []},
        ],
    }]

    monkeypatch.setattr(
        engine_tables.engine_client,
        "request",
        lambda method, resource, *, params: {"count": 1, "page": 1, "next": None, "previous": None, "results": rows},
    )

    seen_bodies = []

    def search(config, method, path, body):
        seen_bodies.append(body)
        aggs = body.get("aggs") or {}
        if "targets" in aggs:
            return {"aggregations": {"targets": {"buckets": {"cedar.test": {"doc_count": 9}}}}}
        if "domains" in aggs:
            return {"aggregations": {"domains": {"buckets": {"cedar.test": {"suffix": {"buckets": [{"key": "test"}]}}}}}}
        if "urls" in aggs:
            # Exact URL matches www=4, while portal has 0 (e.g. Elastic stored URL has query params).
            return {"aggregations": {"urls": {"buckets": {
                "https://www.cedar.test/login": {"doc_count": 4},
                "https://portal.cedar.test/login": {"doc_count": 0},
            }}}}
        if "subdomains" in aggs:
            assert "cedar.test::portal.cedar.test" in aggs["subdomains"]["filters"]["filters"]
            return {"aggregations": {"subdomains": {"buckets": {"cedar.test::portal.cedar.test": {"doc_count": 5}}}}}
        raise AssertionError(f"Unexpected agg: {body}")

    monkeypatch.setattr("audit_inventory.elastic_metadata.request", search)
    page = get_table(ConsoleTargetList, {"page_size": 10})
    subdomains = page["results"][0]["subdomains"]
    assert [(s["subdomain"], s["recordCount"]) for s in subdomains] == [("www.cedar.test", 4), ("portal.cedar.test", 5)]
    url_query = next(b for b in seen_bodies if "urls" in (b.get("aggs") or {}))
    www_filter = url_query["aggs"]["urls"]["filters"]["filters"]["https://www.cedar.test/login"]
    assert {"terms": {"url": ["https://www.cedar.test/login"]}} in www_filter["bool"]["should"]
    assert {"terms": {"url.keyword": ["https://www.cedar.test/login"]}} in www_filter["bool"]["should"]


def test_console_snapshot_and_records_succeed_when_engine_unavailable(monkeypatch, settings):
    settings.CREDENTIAL_ELASTIC_INDEX = "test-credential-records"

    def fail_engine(method, resource, *, params=None):
        raise EngineUnavailable("Engine offline")

    monkeypatch.setattr(engine_tables.engine_client, "request", fail_engine)

    def search(config, method, path, body):
        assert (method, path) == ("POST", "/test-credential-records/_search")
        if body.get("size") == 0 and body.get("track_total_hits") is True:
            return {"hits": {"total": {"value": 42}, "hits": []}}
        return {"hits": {"total": {"value": 1}, "hits": [{
            "_id": "test-record-9",
            "_source": {
                "domain": "elastic-only.example", "subdomain": "auth.elastic-only.example",
                "url": "https://auth.elastic-only.example/login",
                "username": "unit-test-user", "password": "synthetic-test-value",
                "sensitivity": "high", "bruteforce_status": "valid", "created_at": "2026-12-01T00:00:00Z",
            },
        }]}}

    monkeypatch.setattr("audit_inventory.elastic_metadata.request", search)

    snapshot = get_table(ConsoleSnapshot, {})
    assert snapshot["source"] == "elastic"
    assert snapshot["targets"] == []
    assert snapshot["audits"] == []
    assert snapshot["counts"]["records"] == 42
    assert snapshot["counts"]["targets"] == 0

    records = get_table(CredentialRecords, {"page_size": 10})
    assert records["source"] == "elastic"
    assert records["count"] == 1
    assert records["results"][0]["target"] == "elastic-only.example"


def test_audit_jobs_list_and_detail_proxy_engine(monkeypatch):
    job_id = "11111111-2222-3333-4444-555555555555"
    seen = []

    def request(method, resource, *, params=None):
        seen.append((method, resource, params))
        if resource == "bruteforce-jobs/":
            return {
                "count": 1,
                "next": None,
                "previous": None,
                "stages": {"running": 1, "queued": 0, "done": 0, "all": 1},
                "results": [{
                    "jobId": job_id,
                    "totalCount": 25,
                    "processedCount": 10,
                    "validCount": 3,
                    "status": "running",
                    "domainCount": 1,
                    "subdomainCount": 2,
                    "createdAt": "2026-12-16T00:00:00Z",
                    "startedAt": "2026-12-16",
                    "endedAt": None,
                }],
            }
        if resource == f"bruteforce-jobs/{job_id}/":
            return {
                "jobId": job_id,
                "totalCount": 25,
                "processedCount": 10,
                "validCount": 3,
                "status": "running",
                "domainCount": 1,
                "subdomainCount": 2,
                "createdAt": "2026-12-16T00:00:00Z",
                "startedAt": "2026-12-16",
                "endedAt": None,
                "stageCounts": {"queued": 1, "running": 1, "done": 0},
            }
        if resource == f"bruteforce-page/{job_id}/":
            return {
                "count": 1,
                "page": 1,
                "next": None,
                "previous": None,
                "stages": {"running": 1, "queued": 1, "done": 0, "all": 2},
                "results": [{
                    "id": 9,
                    "subdomainId": 2,
                    "jobId": job_id,
                    "domain": "cedar.test",
                    "subdomain": "www",
                    "loginUrl": "https://www.cedar.test/login",
                    "totalCount": 15,
                    "processedCount": 10,
                    "validCount": 3,
                    "status": "running",
                    "priority": 7,
                    "selectedStatuses": ["uncheck", "failed"],
                    "createdAt": "2026-12-16T00:00:00Z",
                    "startedAt": "2026-12-16",
                    "endedAt": None,
                }],
            }
        raise AssertionError(f"Unexpected call {resource}")

    monkeypatch.setattr(engine_tables.engine_client, "request", request)
    listed = get_table(AuditJobList, {"stage": "running", "page_size": 20})
    assert listed["count"] == 1
    assert listed["stages"] == {"running": 1, "queued": 0, "done": 0, "all": 1}
    assert listed["results"][0]["domainCount"] == 1
    assert "domains" not in listed["results"][0]
    assert "priority" not in listed["results"][0]
    assert seen[0][2]["status"] == "running"

    req = APIRequestFactory().get("/", {"page_size": 10})
    force_authenticate(req, user=SimpleNamespace(is_authenticated=True, is_superuser=False))
    detail_resp = AuditJobDetail.as_view()(req, job_id=job_id)
    assert detail_resp.status_code == 200
    assert detail_resp.data["job"]["stageCounts"] == {"queued": 1, "running": 1, "done": 0}
    assert "domains" not in detail_resp.data["job"]
    assert "priority" not in detail_resp.data["job"]
    assert detail_resp.data["results"][0]["jobId"] == job_id
    assert detail_resp.data["results"][0]["selectedStatuses"] == ["uncheck", "failed"]
    assert "sensitivity" not in detail_resp.data["results"][0]
    assert "screenshots" not in detail_resp.data["results"][0]
