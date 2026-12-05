from contextlib import nullcontext
from types import SimpleNamespace

from django.http import QueryDict
from rest_framework.test import APIRequestFactory, force_authenticate

from audit_inventory import engine_tables
from audit_inventory.views import ConsoleOutcomeList, ConsoleTargetList, CredentialRecords
from offline_technology.views import TechnologyPropertyListView


def get_table(view, query, *, administrator=False):
    request = APIRequestFactory().get("/", query)
    force_authenticate(request, user=SimpleNamespace(is_authenticated=True, is_superuser=administrator))
    response = view.as_view()(request)
    assert response.status_code == 200, response.data
    return response.data


def test_engine_tables_with_test_only_inventory(monkeypatch, settings):
    settings.ALLOW_TEST_FIXTURES = False
    domain = {
        "id": 1, "domain": "fixture.example", "business": "Retail", "company": "Fixture",
        "enrichStatus": "done", "language": "en", "nationality": None,
    }
    subdomain = {
        "id": 2, "domainId": 1, "subdomain": "portal", "loginUrl": "https://portal.fixture.example/login",
        "technologies": [{"version": "2", "technology": {"name": "Portal", "categories": [{"name": "Web"}]}}],
    }
    audit = {
        "id": 3, "subdomainId": 2, "status": "done", "priority": 2, "totalCount": 9,
        "processedCount": 8, "validCount": 1, "createdAt": "2026-11-25",
        "startedAt": "2026-11-26", "endedAt": "2026-11-27",
    }
    collections = {"domains/": [domain], "subdomains/": [subdomain], "bruteforces/": [audit]}
    monkeypatch.setattr(engine_tables.engine_client, "collection", lambda resource: iter(collections[resource]))
    monkeypatch.setattr(engine_tables.engine_profile, "get_domain", lambda _: {**domain, "subdomains": [subdomain]})
    monkeypatch.setattr("audit_inventory.views.record_counts", lambda domains: {name: 42 for name in domains})
    target_page = get_table(ConsoleTargetList, {"category": "Web", "ordering": "-record_count", "page_size": 1})
    assert target_page["count"] == 1
    assert target_page["results"][0]["loginPages"] == [subdomain["loginUrl"]]
    assert target_page["results"][0]["recordCount"] == 42
    job_page = get_table(ConsoleOutcomeList, {"stage": "done", "from": "2026-11-25T00:00:00Z"})
    assert job_page["stages"] == {"done": 1, "all": 1}
    job = job_page["results"][0]
    assert (job["target"], job["startedAt"], job["endedAt"], job["checked"]) == (
        "fixture.example", "2026-11-26", "2026-11-27", 8,
    )
    assert get_table(ConsoleOutcomeList, {"stage": "queued"})["results"] == []


def test_target_list_fetches_detail_only_for_visible_page(monkeypatch, settings):
    settings.ALLOW_TEST_FIXTURES = False
    summaries = [
        {"id": index, "domain": f"d{index}.example", "business": "", "company": "",
         "enrichStatus": "done", "language": None, "nationality": None}
        for index in range(5)
    ]
    calls = []

    def collection(resource):
        assert resource == "domains/"
        return iter(summaries)

    def get_domain(domain):
        calls.append(domain)
        return {**next(row for row in summaries if row["domain"] == domain), "subdomains": []}

    monkeypatch.setattr(engine_tables.engine_client, "collection", collection)
    monkeypatch.setattr(engine_tables.engine_profile, "get_domain", get_domain)
    monkeypatch.setattr("audit_inventory.views.record_counts", lambda domains: {})

    page = get_table(ConsoleTargetList, {"page_size": 2})
    assert page["count"] == 5
    assert len(page["results"]) == 2
    assert calls == ["d0.example", "d1.example"]  # not one detail call per domain

    calls.clear()
    detail_page = get_table(ConsoleTargetList, {"page_size": 2, "category": "Web"})
    assert detail_page["count"] == 0
    assert len(calls) == 5  # detail-dependent filters still read every row before paging


def test_target_boolean_query_matches_engine_projection(monkeypatch):
    params = QueryDict(mutable=True)
    params["advanced"] = '{"type":"COND","column":"domain","operator":"contains","value":"fixture"}'
    monkeypatch.setattr(engine_tables, "filter_budget", lambda _: nullcontext())
    rows = engine_tables.filter_targets([{"domain": "fixture.example"}, {"domain": "other.example"}], params)
    assert rows == [{"domain": "fixture.example"}]


def test_credential_records_table_with_mock_elasticsearch(monkeypatch, settings):
    settings.ALLOW_TEST_FIXTURES = False
    settings.CREDENTIAL_DATA_SOURCE = "elastic"
    settings.CREDENTIAL_ELASTIC_INDEX = "test-credential-records"

    def search(config, method, path, body):
        assert (method, path) == ("POST", "/test-credential-records/_search")
        assert (body["from"], body["size"]) == (0, 1)
        assert body["query"]["bool"]["filter"]
        return {"hits": {"total": {"value": 2}, "hits": [{
            "_id": "test-record-1",
            "_source": {
                "domain": "fixture.example", "subdomain": "portal.fixture.example",
                "url": "https://portal.fixture.example/login?test=1",
                "username": "unit-test-user", "password": "synthetic-test-value",
                "sensitivity": "medium", "status": "untried", "created_at": "2026-11-25T00:00:00Z",
            },
        }]}}

    monkeypatch.setattr("audit_inventory.elastic_metadata.request", search)
    page = get_table(CredentialRecords, {"target": "fixture.example", "page_size": 1})
    row, = page["results"]
    assert page["source"] == "elastic" and page["count"] == 2
    assert row["url"] == "https://portal.fixture.example/login"
    assert (row["username"], row["password"], row["status"]) == (
        "unit-test-user", "synthetic-test-value", "untried",
    )


def test_offline_technology_table_with_mock_engine(engine_catalog, settings):
    settings.ALLOW_TEST_FIXTURES = False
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
