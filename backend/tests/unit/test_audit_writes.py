from types import SimpleNamespace

import pytest
from rest_framework.test import APIRequestFactory, force_authenticate

from core.audit_views import edit_enrichment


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
@pytest.mark.parametrize(("method", "path"), [
    ("post", "/api/audit/queue/"),
    ("post", "/api/targets/1/comments/"),
    ("patch", "/api/targets/1/comments/2/"),
    ("post", "/api/audit/sample/queue/"),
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
