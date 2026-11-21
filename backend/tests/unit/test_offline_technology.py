import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, transaction

from offline_technology.csv_import import BATCH_SIZE, MAX_CSV_BYTES
from offline_technology.models import TechnologyProperty

pytestmark = pytest.mark.django_db
URL = "/api/offline-technology-properties/"


def upload_csv(client, content):
    return client.post(
        f"{URL}import/",
        {"file": SimpleUploadedFile("properties.csv", content, content_type="text/csv")},
        format="multipart",
    )


def test_crud_filters_sort_and_pair_uniqueness(api, auth_api):
    assert api.get(URL).status_code == 401
    first = auth_api.post(URL, {"pattern": " /wp-admin/ ", "technology": "WordPress"}, format="json")
    assert first.status_code == 201
    target = f"{URL}{first.data['id']}/"
    assert first.data["pattern"] == "/wp-admin/" and first.data["technology"] == "wordpress"
    assert auth_api.post(URL, {"pattern": "/WP-ADMIN/", "technology": "WORDPRESS"}, format="json").status_code == 409
    assert auth_api.post(URL, first.data, format="json").status_code == 409
    assert auth_api.post(URL, {"pattern": "/wp-admin/", "technology": "Another"}, format="json").status_code == 201
    assert auth_api.post(URL, {"pattern": "/api/v1/status/buildinfo", "technology": "Prometheus"}, format="json").status_code == 201
    assert auth_api.get(f"{URL}?pattern=WP-ADMIN&technology=press").data["results"] == [first.data]
    assert [row["technology"] for row in auth_api.get(f"{URL}?ordering=technology").data["results"]] == [
        "another", "prometheus", "wordpress",
    ]
    assert auth_api.get(f"{URL}?ordering=-pattern&page_size=1").data["results"][0]["pattern"] == "/wp-admin/"
    assert auth_api.patch(target, {"technology": "Another"}, format="json").status_code == 409
    assert auth_api.patch(target, {"technology": "Updated"}, format="json").status_code == 200
    assert auth_api.get(target).data["technology"] == "updated"
    assert auth_api.delete(target).status_code == 204
    assert auth_api.get(target).status_code == 404


def test_csv_uses_database_uniqueness_and_exact_counts(auth_api):
    TechnologyProperty.objects.create(pattern="/wp-admin/", technology="wordpress")
    response = upload_csv(auth_api, b"\xef\xbb\xbfpattern,technology\r\n"
                          b"/WP-ADMIN/,WordPress\r\n/wp-admin/, WORDPRESS \r\n"
                          b'"/API,Health/",Prometheus\r\n"/api,health/",PROMETHEUS\r\n'
                          b"/wp-admin/,Another\r\n")
    assert response.status_code == 200, response.data
    assert response.data == {"total": 5, "inserted": 2, "duplicates": 3}
    assert upload_csv(auth_api, b"/health/,Prometheus\n").data == {"total": 1, "inserted": 1, "duplicates": 0}
    assert TechnologyProperty.objects.filter(pattern="/api,health/").exists()


def test_bad_csv_rolls_back_prior_batches(auth_api):
    rows = "".join(f"/path/{index},Technology\n" for index in range(BATCH_SIZE + 1))
    response = upload_csv(auth_api, (rows + "/extra,Technology,Unexpected\n").encode())
    assert response.status_code == 400
    assert "exactly two columns" in response.data["errors"]["file"]
    assert not TechnologyProperty.objects.exists()
    assert upload_csv(auth_api, b"/path,\xff\n").status_code == 400


def test_csv_size_limit(auth_api, monkeypatch):
    assert MAX_CSV_BYTES == 10 * 1024 * 1024
    data = b"/health/,Prometheus\n"
    monkeypatch.setattr("offline_technology.csv_import.MAX_CSV_BYTES", len(data))
    assert upload_csv(auth_api, data).status_code == 200
    oversized = upload_csv(auth_api, data + b"\n")
    assert oversized.status_code == 413
    assert oversized.data["code"] == "csv_too_large"


def test_database_rejects_noncanonical_case():
    TechnologyProperty.objects.create(pattern="/wp-admin/", technology="wordpress")
    with pytest.raises(IntegrityError), transaction.atomic():
        TechnologyProperty.objects.create(pattern="/WP-ADMIN/", technology="WordPress")


def test_typeahead_returns_distinct_normalized_prefixes(api, auth_api):
    for pattern, technology in [("/wp-admin/", "wordpress"), ("/wp-login/", "wordpress"), ("/health/", "prometheus")]:
        TechnologyProperty.objects.create(pattern=pattern, technology=technology)
    TechnologyProperty.objects.bulk_create([
        TechnologyProperty(pattern=f"/status/{index}", technology=f"web-{index:02d}") for index in range(15)
    ])
    url = f"{URL}suggestions/"
    assert api.get(url, {"field": "technology", "q": "w"}).status_code == 401
    assert auth_api.get(url, {"field": "id", "q": "w"}).status_code == 400
    assert auth_api.get(url, {"field": "technology", "q": "  WORD "}).data == {"suggestions": ["wordpress"]}
    assert auth_api.get(url, {"field": "pattern", "q": "/WP"}).data == {
        "suggestions": ["/wp-admin/", "/wp-login/"],
    }
    assert auth_api.get(url, {"field": "technology"}).data == {"suggestions": []}
    assert len(auth_api.get(url, {"field": "technology", "q": "W"}).data["suggestions"]) == 12


def test_full_case_folding_matches_manual_and_search(auth_api):
    response = auth_api.post(URL, {"pattern": "/Straße", "technology": "Straße"}, format="json")
    assert response.status_code == 201
    assert response.data["pattern"] == "/strasse"
    assert auth_api.post(URL, {"pattern": "/STRASSE", "technology": "STRASSE"}, format="json").status_code == 409
    assert auth_api.get(URL, {"pattern": "STRAẞE", "technology": "STRASSE"}).data["results"] == [response.data]


@pytest.mark.parametrize("bad_row", [
    b'/bad,"unterminated', b"/bad,  ", b"," + b"x" * 129, b"/" + b"p" * 512 + b",tech",
])
def test_csv_invalid_rows_rollback_and_preserve_existing_values(auth_api, bad_row, monkeypatch):
    monkeypatch.setattr("offline_technology.csv_import.BATCH_SIZE", 1)
    saved = TechnologyProperty.objects.create(pattern="/existing", technology="system")
    response = upload_csv(auth_api, b"/new,tech\n" + bad_row)
    assert response.status_code == 400
    assert response.data["code"] == "validation_error"
    assert list(TechnologyProperty.objects.values_list("id", flat=True)) == [saved.pk]


def test_cross_batch_duplicate_counts_and_header_only_file(auth_api, monkeypatch):
    monkeypatch.setattr("offline_technology.csv_import.BATCH_SIZE", 2)
    header = b"\n Pattern , TECHNOLOGY \r\n"
    assert upload_csv(auth_api, header).data == {"total": 0, "inserted": 0, "duplicates": 0}
    content = header + b"/one,A\n/two,B\n\n/ONE,a\r\n/three,C\n"
    assert upload_csv(auth_api, content).data == {"total": 4, "inserted": 3, "duplicates": 1}
    assert upload_csv(auth_api, content).data == {"total": 4, "inserted": 0, "duplicates": 4}
