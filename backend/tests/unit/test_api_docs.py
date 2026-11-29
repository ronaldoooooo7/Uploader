"""Swagger UI / OpenAPI schema (D41)."""

import importlib

import pytest
import yaml
from django.core.management import call_command
from django.urls import clear_url_caches

pytestmark = pytest.mark.django_db

EXPECTED_OPERATIONS = {
    ("get", "/api/targets/"),
    ("get", "/api/audit/console/"),
    ("get", "/api/audit/records/"),
    ("get", "/api/audit/metadata-summary/"),
    ("get", "/api/audit/targets/"),
    ("get", "/api/audit/jobs/"),
    ("get", "/api/audit/targets/{domain}/"),
    ("get", "/api/audit/subdomains/{hostname}/comments/"),
    ("patch", "/api/audit/targets/{target_id}/enrichment/"),
    ("patch", "/api/audit/subdomains/{hostname}/login-page/"),
    ("patch", "/api/audit/subdomains/{hostname}/technologies/"),
    ("get", "/api/audit/outcomes/"),
    ("post", "/api/audit/queue/"),
    ("post", "/api/audit/sample/queue/"),
    ("post", "/api/audit/sample/targets/{target_id}/comments/"),
    ("patch", "/api/audit/sample/targets/{target_id}/comments/{comment_id}/"),
    ("post", "/api/targets/{target_id}/comments/"),
    ("patch", "/api/targets/{target_id}/comments/{comment_id}/"),
    ("get", "/api/health/"),
    ("post", "/api/auth/token/"),
    ("post", "/api/auth/token/refresh/"),
    ("get", "/api/auth/me/"),
    ("patch", "/api/auth/me/"),
    ("post", "/api/auth/password/"),
    ("get", "/api/auth/users/"),
    ("post", "/api/auth/users/"),
    ("get", "/api/auth/users/{id}/"),
    ("patch", "/api/auth/users/{id}/"),
    ("delete", "/api/auth/users/{id}/"),
    ("get", "/api/uploads/"),
    ("post", "/api/uploads/"),
    ("get", "/api/uploads/config/"),
    ("post", "/api/uploads/refresh-reader-status/"),
    ("get", "/api/uploads/{id}/"),
    ("patch", "/api/uploads/{id}/"),
    ("post", "/api/uploads/{id}/parts/"),
    ("post", "/api/uploads/{id}/progress/"),
    ("post", "/api/uploads/{id}/resume/"),
    ("post", "/api/uploads/{id}/complete/"),
    ("get", "/api/stats/"),
    ("post", "/api/reader/new_file/"),
    ("get", "/api/elastic/records/"),
    ("get", "/api/offline-technology-properties/"),
    ("post", "/api/offline-technology-properties/"),
    ("get", "/api/offline-technology-properties/{id}/"),
    ("put", "/api/offline-technology-properties/{id}/"),
    ("patch", "/api/offline-technology-properties/{id}/"),
    ("delete", "/api/offline-technology-properties/{id}/"),
    ("post", "/api/offline-technology-properties/import/"),
    ("get", "/api/offline-technology-properties/suggestions/"),
}


def test_schema_is_public_and_lists_every_endpoint(api):
    resp = api.get("/api/schema/?format=json")
    assert resp.status_code == 200
    schema = resp.json()
    assert schema["openapi"].startswith("3.") and schema["info"]["title"] == "Uploader API"
    operations = {(method, path) for path, ops in schema["paths"].items() for method in ops}
    assert operations == EXPECTED_OPERATIONS
    assert set(schema["components"]["securitySchemes"]) == {"jwtAuth", "ReaderApiKey"}
    assert schema["paths"]["/api/reader/new_file/"]["post"]["security"] == [{"ReaderApiKey": []}]
    assert "429" in schema["paths"]["/api/uploads/"]["post"]["responses"]


def test_swagger_ui_page(api):
    resp = api.get("/api/docs/")
    assert resp.status_code == 200
    page = resp.content.decode()
    assert "swagger-ui" in page and "/api/schema/" in page
    assert "cdn" not in page.lower()  # files come from drf-spectacular-sidecar, not the internet


def test_schema_is_valid_without_warnings(tmp_path):
    out = tmp_path / "schema.yml"
    call_command("spectacular", "--validate", "--fail-on-warn", "--file", str(out))
    assert yaml.safe_load(out.read_text(encoding="utf-8"))["paths"]


def test_docs_can_be_turned_off(api, settings):
    settings.API_DOCS_ENABLED = False
    import config.urls

    try:
        importlib.reload(config.urls)
        clear_url_caches()
        assert api.get("/api/docs/").status_code == 404
        assert api.get("/api/schema/").status_code == 404
    finally:
        settings.API_DOCS_ENABLED = True
        importlib.reload(config.urls)
        clear_url_caches()
