import pytest
from django.core.management import call_command

from audit_inventory.models import AuditOutcome, Target


@pytest.mark.django_db
def test_signed_in_inventory_and_sample_outcomes(api, auth_api):
    for _ in range(2):
        call_command("seed_audit_inventory")
    assert Target.objects.count() == AuditOutcome.objects.count() == 3
    for url in ("/api/targets/", "/api/audit/outcomes/"):
        assert api.get(url).status_code == 401
    targets = auth_api.get("/api/targets/").data["results"]
    assert all(target["subdomains"][0]["login_pages"] for target in targets)
    outcomes = auth_api.get("/api/audit/outcomes/").data["results"]
    assert {row["stage"] for row in outcomes} == {"queued", "running", "done"}
    assert all(row["checked"] == row["valid"] + row["invalid"] <= row["total"] for row in outcomes)


def test_sample_reveal_route_is_retired(api):
    assert api.post("/api/audit/sample/reveals/").status_code == 404
