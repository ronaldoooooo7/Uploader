from types import SimpleNamespace

import pytest
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.test import APIRequestFactory, force_authenticate

from core.audit_views import edit_enrichment
from offline_technology.engine_client import EngineUnavailable


def test_enrichment_patch_forwards_only_allowed_fields(monkeypatch):
    calls = []

    def engine_patch(method, resource, *, payload):
        calls.append((method, resource, payload))
        return {"company": "New Company", "language": None, "business": "Retail", "nationality": "US"}

    monkeypatch.setattr("core.audit_views.engine_client.request", engine_patch)
    factory = APIRequestFactory()

    def patch(data, *, administrator):
        request = factory.patch("/", data, format="json")
        force_authenticate(request, user=SimpleNamespace(is_authenticated=True, is_superuser=administrator))
        return edit_enrichment(request, target_id="fixture.test")

    assert patch({"company": "New Company"}, administrator=False).status_code == 403
    assert patch({"enrichStatus": "done"}, administrator=True).status_code == 400
    assert patch({"language": "x" * 51}, administrator=True).status_code == 400
    assert calls == []
    saved = patch({"company": "New Company", "language": None}, administrator=True)
    assert saved.status_code == 200 and saved.data["company"] == "New Company"
    assert calls == [("PATCH", "domains/fixture.test/", {"company": "New Company", "language": None})]


@pytest.mark.django_db
@pytest.mark.parametrize("path", ["/api/audit/queue/", "/api/audit/sample/queue/"])
def test_submit_audit_requires_admin_and_forwards_statuses(path, api, auth_api, admin_api, monkeypatch):
    assert api.post(path, {}, format="json").status_code == 401
    assert auth_api.post(path, {}, format="json").status_code == 403

    calls = []
    domain_payload = {
        "id": 1,
        "domain": "example.test",
        "subdomains": [
            {"id": 10, "subdomain": "www"},
            {"id": 11, "subdomain": "@"},
        ],
    }

    def fake_get_domain(domain):
        if domain == "missing.test":
            raise NotFound()
        assert domain == "example.test"
        return domain_payload

    def fake_engine_request(method, resource, *, payload=None):
        calls.append((method, resource, payload))
        return {"results": [{"subdomainId": item["subdomainId"], "status": "sent_to_bruteforce", "bruteforceId": 99} for item in payload]}

    monkeypatch.setattr("core.audit_views.get_domain", fake_get_domain)
    monkeypatch.setattr("core.audit_views.engine_client.request", fake_engine_request)

    # Validation errors
    assert admin_api.post(path, {"entries": []}, format="json").status_code == 400
    assert admin_api.post(path, {
        "entries": [{"target": "example.test", "subdomain": "www.example.test", "priority": 5}],
        "selectedStatuses": ["bogus"],
    }, format="json").status_code == 400
    assert admin_api.post(path, {
        "entries": [{"target": "missing.test", "subdomain": "www.missing.test", "priority": 5}],
        "selectedStatuses": ["uncheck"],
    }, format="json").status_code == 400
    assert admin_api.post(path, {
        "entries": [{"target": "example.test", "subdomain": "nope.example.test", "priority": 5}],
        "selectedStatuses": ["uncheck"],
    }, format="json").status_code == 400
    assert calls == []

    # Valid submission with selectedStatuses and deduplication
    resp = admin_api.post(path, {
        "entries": [
            {"target": "example.test", "subdomain": "www.example.test", "priority": 8},
            {"target": "example.test", "subdomain": "www.example.test", "priority": 3},
            {"target": "example.test", "subdomain": "example.test", "priority": 4},
        ],
        "selectedStatuses": ["valid", "uncheck", "failed"],
    }, format="json")
    assert resp.status_code == 200
    assert calls == [(
        "POST",
        "bruteforce-queue/",
        [
            {"subdomainId": 10, "priority": 8, "selectedStatuses": ["valid", "uncheck", "failed"]},
            {"subdomainId": 11, "priority": 4, "selectedStatuses": ["valid", "uncheck", "failed"]},
        ],
    )]
    assert len(resp.data["results"]) == 2


@pytest.mark.django_db
def test_submit_audit_propagates_engine_conflict_and_unavailable(admin_api, monkeypatch):
    monkeypatch.setattr("core.audit_views.get_domain", lambda _: {
        "id": 1, "domain": "example.test", "subdomains": [{"id": 10, "subdomain": "www"}],
    })

    def raise_conflict(method, resource, *, payload=None):
        raise ValidationError({"message": "Active run exists.", "subdomains": [{"subdomainId": 10, "status": "queued"}]})

    monkeypatch.setattr("core.audit_views.engine_client.request", raise_conflict)
    resp = admin_api.post("/api/audit/queue/", {
        "entries": [{"target": "example.test", "subdomain": "www.example.test", "priority": 5}],
    }, format="json")
    assert resp.status_code == 400
    assert resp.data["errors"]["message"] == "Active run exists."

    def raise_unavailable(method, resource, *, payload=None):
        raise EngineUnavailable()

    monkeypatch.setattr("core.audit_views.engine_client.request", raise_unavailable)
    resp = admin_api.post("/api/audit/queue/", {
        "entries": [{"target": "example.test", "subdomain": "www.example.test", "priority": 5}],
    }, format="json")
    assert resp.status_code == 503


@pytest.mark.django_db
@pytest.mark.parametrize(("method", "path"), [
    ("post", "/api/targets/1/comments/"),
    ("patch", "/api/targets/1/comments/2/"),
    ("post", "/api/audit/sample/targets/example.test/comments/"),
    ("patch", "/api/audit/sample/targets/example.test/comments/sc-1/"),
    ("patch", "/api/audit/subdomains/example.test/login-page/"),
    ("patch", "/api/audit/subdomains/example.test/technologies/"),
])
def test_audit_mutations_are_operator_only_and_read_only(method, path, api, auth_api, admin_api):
    assert getattr(api, method)(path, {}, format="json").status_code == 401
    assert getattr(auth_api, method)(path, {}, format="json").status_code == 403
    response = getattr(admin_api, method)(path, {}, format="json")
    assert response.status_code == 501
    assert response.data["code"] == "not_implemented"
