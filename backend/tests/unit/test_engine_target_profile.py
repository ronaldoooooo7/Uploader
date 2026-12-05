from audit_inventory import engine_profile


def test_profile_maps_multiple_engine_subdomains_and_audit_dates(monkeypatch):
    domain = {
        "domain": "fixture.example", "enrichStatus": "done",
        "business": None, "company": "Fixture", "nationality": None, "language": None,
        "subdomains": [
            {"id": 10, "subdomain": "portal", "loginUrl": "https://portal.fixture.example/login",
             "technologies": [{"version": "2", "technology": {"name": "Portal", "categories": []}}]},
            {"id": 11, "subdomain": "static.fixture.example", "loginUrl": None, "technologies": []},
        ],
    }
    jobs = [
        {"id": 31, "subdomainId": 10, "domain": "fixture.example", "subdomain": "portal",
         "loginUrl": "https://portal.fixture.example/login", "status": "done", "priority": 2,
         "totalCount": 4, "processedCount": 4, "validCount": 1, "createdAt": "2026-11-25",
         "startedAt": "2026-11-26", "endedAt": "2026-11-27"},
        {"id": 32, "subdomainId": 11, "domain": "fixture.example", "subdomain": "static.fixture.example",
         "loginUrl": None, "status": "done", "priority": 0, "totalCount": 0, "processedCount": 0,
         "validCount": 0, "createdAt": None, "startedAt": None, "endedAt": None},
    ]

    def request(method, resource, *, params=None):
        assert method == "GET"
        if resource == "domains/fixture.example/":
            return domain
        assert resource == "bruteforce-page/"
        assert params["target"] == "fixture.example"
        return {"results": jobs, "next": None}

    monkeypatch.setattr(engine_profile.engine_client, "request", request)

    target, audits = engine_profile.get_profile("fixture.example")

    assert [row["subdomain"] for row in target["subdomains"]] == [
        "portal.fixture.example", "static.fixture.example",
    ]
    assert target["technologies"] == [
        {"name": "Portal", "version": "2", "category": "Uncategorized", "count": 1},
    ]
    assert target["loginPages"] == ["https://portal.fixture.example/login"]
    assert [row["id"] for row in audits] == ["31", "32"]
    assert [row["endedAt"] for row in audits] == ["2026-11-27", None]
