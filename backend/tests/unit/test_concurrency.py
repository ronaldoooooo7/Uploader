"""The slot limit must hold when many users press "upload" at the same moment (D2)."""

import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from django.db import connection

from tests.conftest import client_for, start_payload
from uploads.models import UploadedFile, UploadState


@pytest.mark.django_db(transaction=True)
def test_parallel_starts_never_exceed_the_limit(user):
    workers = 10
    barrier = threading.Barrier(workers)
    results = []
    lock = threading.Lock()

    def attempt():
        try:
            client = client_for(user)
            barrier.wait()
            status = client.post("/api/uploads/", start_payload(), format="json").status_code
            with lock:
                results.append(status)
        finally:
            connection.close()

    threads = [threading.Thread(target=attempt) for _ in range(workers)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=60)

    assert sorted(results) == [201] * 3 + [429] * 7
    assert UploadedFile.objects.filter(state=UploadState.UPLOADING).count() == 3


@pytest.mark.django_db(transaction=True)
def test_simultaneous_starts_for_same_digest_get_one_multipart(user, other_user, storage):
    barrier = threading.Barrier(2)
    payload = start_payload()

    def attempt(account):
        try:
            client = client_for(account)
            barrier.wait(timeout=10)
            return client.post("/api/uploads/", payload, format="json").status_code
        finally:
            connection.close()

    with ThreadPoolExecutor(max_workers=2) as executor:
        assert sorted(executor.map(attempt, (user, other_user))) == [201, 409]
    assert len(storage.uploads) == 1
