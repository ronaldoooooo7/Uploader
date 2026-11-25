from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connections

from offline_technology.models import TechnologyProperty
from tests.conftest import client_for


@pytest.mark.django_db(transaction=True)
def test_overlapping_imports_report_accurate_counts_across_both_commits(admin_user):
    start = Barrier(2)

    def import_rows(unique_path):
        try:
            client = client_for(admin_user)
            content = f"/shared,Tech\n/{unique_path},Tech\n/SHARED,TECH\n".encode()
            upload = SimpleUploadedFile("patterns.csv", content, content_type="text/csv")
            start.wait(timeout=10)
            result = client.post("/api/offline-technology-properties/import/", {"file": upload}, format="multipart")
            assert result.status_code == 200
            return result.json()
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as workers:
        results = list(workers.map(import_rows, ["first", "second"]))
    assert sorted((r["total"], r["inserted"], r["duplicates"]) for r in results) == [(3, 1, 2), (3, 2, 1)]
    assert set(TechnologyProperty.objects.values_list("pattern", "technology")) == {
        ("/first", "tech"), ("/second", "tech"), ("/shared", "tech"),
    }
