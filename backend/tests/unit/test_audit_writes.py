import pytest


@pytest.mark.django_db
@pytest.mark.parametrize(("method", "path"), [
    ("post", "/api/audit/queue/"),
    ("post", "/api/targets/1/comments/"),
    ("patch", "/api/targets/1/comments/2/"),
    ("post", "/api/audit/sample/queue/"),
    ("post", "/api/audit/sample/targets/example.test/comments/"),
    ("patch", "/api/audit/sample/targets/example.test/comments/sc-1/"),
    ("patch", "/api/audit/targets/example.test/enrichment/"),
    ("patch", "/api/audit/subdomains/example.test/login-page/"),
    ("patch", "/api/audit/subdomains/example.test/technologies/"),
])
def test_audit_mutations_are_operator_only_and_read_only(method, path, api, auth_api, admin_api):
    assert getattr(api, method)(path, {}, format="json").status_code == 401
    assert getattr(auth_api, method)(path, {}, format="json").status_code == 403
    response = getattr(admin_api, method)(path, {}, format="json")
    assert response.status_code == 501
    assert response.data["code"] == "not_implemented"
