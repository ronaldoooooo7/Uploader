import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection

from offline_technology.csv_import import MAX_CSV_BYTES
from offline_technology.engine_client import EngineUnavailable, request as engine_request

pytestmark = [pytest.mark.django_db, pytest.mark.usefixtures("engine_catalog")]
URL = "/api/offline-technology-properties/"


def upload_csv(client, content):
    return client.post(
        f"{URL}import/",
        {"file": SimpleUploadedFile("properties.csv", content, content_type="text/csv")},
        format="multipart",
    )


def add_property(client, pattern, technology, sensitivity="medium"):
    response = client.post(URL, {"pattern": pattern, "technology": technology, "sensitivity": sensitivity}, format="json")
    assert response.status_code == 201, response.data
    return response.data


def test_crud_filters_sort_and_pair_uniqueness(api, admin_api):
    assert api.get(URL).status_code == 401
    first = admin_api.post(URL, {"pattern": " /wp-admin/ ", "technology": "WordPress"}, format="json")
    assert first.status_code == 201
    assert first.data["sensitivity"] == "medium"
    target = f"{URL}{first.data['id']}/"
    assert first.data["pattern"] == "/wp-admin/" and first.data["technology"] == "wordpress"
    assert admin_api.post(URL, {"pattern": "/WP-ADMIN/", "technology": "WORDPRESS"}, format="json").status_code == 409
    assert admin_api.post(URL, first.data, format="json").status_code == 409
    assert admin_api.post(URL, {"pattern": "/wp-admin/", "technology": "Another"}, format="json").status_code == 201
    assert admin_api.post(URL, {"pattern": "/api/v1/status/buildinfo", "technology": "Prometheus"}, format="json").status_code == 201
    assert admin_api.get(f"{URL}?pattern=WP-ADMIN&technology=press").data["results"] == [first.data]
    assert [row["technology"] for row in admin_api.get(f"{URL}?ordering=technology").data["results"]] == [
        "another", "prometheus", "wordpress",
    ]
    assert admin_api.get(f"{URL}?ordering=-pattern&page_size=1").data["results"][0]["pattern"] == "/wp-admin/"
    assert admin_api.patch(target, {"technology": "Another"}, format="json").status_code == 409
    assert admin_api.patch(target, {"technology": "Updated"}, format="json").status_code == 200
    assert admin_api.get(target).data["technology"] == "updated"
    assert admin_api.delete(target).status_code == 204
    assert admin_api.get(target).status_code == 404


def test_sensitivity_crud_validation_filter_and_ordering(admin_api):
    for level in (" HIGH ", "medium", "low"):
        response = admin_api.post(URL, {"pattern": f"/{level.strip()}", "technology": "tech", "sensitivity": level}, format="json")
        assert response.status_code == 201, response.data
        assert response.data["sensitivity"] == level.strip().lower()

    assert [row["sensitivity"] for row in admin_api.get(URL, {"ordering": "sensitivity"}).data["results"]] == [
        "low", "medium", "high",
    ]
    assert [row["sensitivity"] for row in admin_api.get(URL, {"ordering": "-sensitivity"}).data["results"]] == [
        "high", "medium", "low",
    ]
    [high] = admin_api.get(URL, {"sensitivity": "HIGH"}).data["results"]
    target = f"{URL}{high['id']}/"
    invalid = admin_api.patch(target, {"sensitivity": "critical"}, format="json")
    assert invalid.status_code == 400
    assert "sensitivity" in invalid.data["errors"]
    assert admin_api.patch(target, {"technology": "updated"}, format="json").data["sensitivity"] == "high"
    assert admin_api.patch(target, {"sensitivity": "low"}, format="json").data["sensitivity"] == "low"
    assert admin_api.post(
        URL, {"pattern": "/high", "technology": "updated", "sensitivity": "high"}, format="json",
    ).status_code == 409


def test_csv_uses_engine_catalog_and_exact_counts(admin_api):
    add_property(admin_api, "/wp-admin/", "wordpress")
    response = upload_csv(admin_api, b"\xef\xbb\xbfpattern,technology\r\n"
                          b"/WP-ADMIN/,WordPress\r\n/wp-admin/, WORDPRESS \r\n"
                          b'"/API,Health/",Prometheus\r\n"/api,health/",PROMETHEUS\r\n'
                          b"/wp-admin/,Another\r\n")
    assert response.status_code == 200, response.data
    assert response.data == {"total": 5, "inserted": 2, "duplicates": 3}
    assert upload_csv(admin_api, b"/health/,Prometheus\n").data == {"total": 1, "inserted": 1, "duplicates": 0}
    assert admin_api.get(URL, {"pattern": "/api,health/"}).data["count"] == 1
    assert admin_api.get(URL, {"pattern": "/health/"}).data["results"][0]["sensitivity"] == "medium"
    assert "offline_technology_technologyproperty" not in connection.introspection.table_names()


def test_csv_optional_sensitivity_preserves_existing_pairs(admin_api):
    add_property(admin_api, "/saved", "tech", "high")
    response = upload_csv(admin_api, (
        b" Pattern , TECHNOLOGY , Sensitivity\r\n"
        b"/saved,TECH,low\r\n/explicit,Tech, LOW \r\n/EXPLICIT,tech,high\r\n"
        b"/blank,Tech, \r\n/missing,Tech\r\n/explicit-high,Tech,HIGH\r\n"
    ))
    assert response.status_code == 200, response.data
    assert response.data == {"total": 6, "inserted": 4, "duplicates": 2}
    assert {row["pattern"]: row["sensitivity"] for row in admin_api.get(URL).data["results"]} == {
        "/saved": "high", "/explicit": "low", "/blank": "medium", "/missing": "medium", "/explicit-high": "high",
    }
    assert upload_csv(admin_api, b"/no-header,Tech,high\n").status_code == 200
    assert admin_api.get(URL, {"pattern": "/no-header"}).data["results"][0]["sensitivity"] == "high"


def test_bad_csv_does_not_send_writes(admin_api, engine_catalog):
    rows = "".join(f"/path/{index},Technology\n" for index in range(501))
    response = upload_csv(admin_api, (rows + "/extra,Technology,low,Unexpected\n").encode())
    assert response.status_code == 400
    assert "two or three columns" in response.data["errors"]["file"]
    assert not engine_catalog["endpoints"]
    assert not engine_catalog["technologies"]
    assert upload_csv(admin_api, b"/path,\xff\n").status_code == 400


def test_csv_size_limit(admin_api, monkeypatch):
    assert MAX_CSV_BYTES == 10 * 1024 * 1024
    data = b"/health/,Prometheus\n"
    monkeypatch.setattr("offline_technology.csv_import.MAX_CSV_BYTES", len(data))
    assert upload_csv(admin_api, data).status_code == 200
    oversized = upload_csv(admin_api, data + b"\n")
    assert oversized.status_code == 413
    assert oversized.data["code"] == "csv_too_large"


def test_csv_retry_after_partial_engine_write(admin_api, monkeypatch):
    def interrupt_second_insert(method, resource, **kwargs):
        if method == "POST" and resource == "endpoints/" and kwargs["payload"]["path"] == "/second":
            raise EngineUnavailable()
        return engine_request(method, resource, **kwargs)

    content = b"/first,Tech\n/second,Tech\n"
    with monkeypatch.context() as patch:
        patch.setattr("offline_technology.engine_client.request", interrupt_second_insert)
        interrupted = upload_csv(admin_api, content)
        assert interrupted.status_code == 503
        assert "confirmed saving 1 of 2 rows" in interrupted.data["detail"]
    assert upload_csv(admin_api, content).data == {"total": 2, "inserted": 1, "duplicates": 1}


def test_unconfigured_engine_returns_catalog_error(admin_api, settings):
    settings.ENGINE_CATALOG = {**settings.ENGINE_CATALOG, "API_KEY": ""}
    response = admin_api.get(URL)
    assert response.status_code == 503
    assert response.data["code"] == "engine_unavailable"


def test_typeahead_returns_distinct_normalized_prefixes(api, admin_api):
    for pattern, technology in [("/wp-admin/", "wordpress"), ("/wp-login/", "wordpress"), ("/health/", "prometheus")]:
        add_property(admin_api, pattern, technology)
    fixture = "".join(f"/status/{index},web-{index:02d}\n" for index in range(15))
    assert upload_csv(admin_api, fixture.encode()).status_code == 200
    url = f"{URL}suggestions/"
    assert api.get(url, {"field": "technology", "q": "w"}).status_code == 401
    assert admin_api.get(url, {"field": "id", "q": "w"}).status_code == 400
    assert admin_api.get(url, {"field": "technology", "q": "  WORD "}).data == {"suggestions": ["wordpress"]}
    assert admin_api.get(url, {"field": "pattern", "q": "/WP"}).data == {
        "suggestions": ["/wp-admin/", "/wp-login/"],
    }
    assert admin_api.get(url, {"field": "technology"}).data == {"suggestions": []}
    assert len(admin_api.get(url, {"field": "technology", "q": "W"}).data["suggestions"]) == 12


def test_full_case_folding_matches_manual_and_search(admin_api):
    response = admin_api.post(URL, {"pattern": "/Straße", "technology": "Straße"}, format="json")
    assert response.status_code == 201
    assert response.data["pattern"] == "/strasse"
    assert admin_api.post(URL, {"pattern": "/STRASSE", "technology": "STRASSE"}, format="json").status_code == 409
    assert admin_api.get(URL, {"pattern": "STRAẞE", "technology": "STRASSE"}).data["results"] == [response.data]


@pytest.mark.parametrize("bad_row", [
    b'/bad,"unterminated', b"/bad,  ", b"," + b"x" * 129, b"/" + b"p" * 512 + b",tech",
    b"/bad,tech,critical",
])
def test_csv_invalid_rows_preserve_existing_values(admin_api, bad_row, engine_catalog):
    saved = add_property(admin_api, "/existing", "system")
    response = upload_csv(admin_api, b"/new,tech\n" + bad_row)
    assert response.status_code == 400
    assert response.data["code"] == "validation_error"
    assert list(engine_catalog["endpoints"]) == [saved["id"]]


def test_duplicate_counts_and_header_only_file(admin_api):
    header = b"\n Path Pattern , TECHNOLOGY \r\n"
    assert upload_csv(admin_api, header).data == {"total": 0, "inserted": 0, "duplicates": 0}
    content = header + b"/one,A\n/two,B\n\n/ONE,a\r\n/three,C\n"
    assert upload_csv(admin_api, content).data == {"total": 4, "inserted": 3, "duplicates": 1}
    assert upload_csv(admin_api, content).data == {"total": 4, "inserted": 0, "duplicates": 4}


@pytest.mark.parametrize(("method", "suffix"), [
    ("get", ""), ("post", ""), ("get", "1/"), ("patch", "1/"), ("put", "1/"), ("delete", "1/"),
    ("post", "import/"), ("get", "suggestions/?field=technology&q=w"),
])
def test_regular_user_cannot_access_catalog(auth_api, method, suffix):
    assert getattr(auth_api, method)(URL + suffix).status_code == 403
