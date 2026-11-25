import pytest
from django.core.management import call_command

from audit_inventory.models import AuditOutcome, SampleCredentialReveal, Target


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


@pytest.mark.django_db
def test_sample_reveal_records_authenticated_actor_and_count(api, auth_api, user):
    url = "/api/audit/sample/reveals/"
    fields = {"sample_id": "REC-1", "target": "sample.example", "login_page": "https://sample.example/login"}
    assert api.post(url, fields, format="json").status_code == 401
    assert auth_api.post(url, {}, format="json").status_code == 400
    assert auth_api.post(url, {**fields, "actor_name": "someone else", "record_count": 12}, format="json").status_code == 201
    event = SampleCredentialReveal.objects.get()
    assert (event.actor, event.actor_name, event.record_count) == (user, user.username, 1)
    assert (event.sample_id, event.target, event.login_page) == tuple(fields.values())
