import hashlib
import json
import os
from pathlib import Path

import pytest
import urllib3

from uploads.storage import get_storage


@pytest.fixture(scope="session")
def real_storage():
    storage = get_storage()
    storage.ensure_bucket()
    return storage


@pytest.fixture(scope="session")
def results_dir():
    path = os.environ.get("TEST_RESULTS_DIR")
    if not path:
        return None
    Path(path).mkdir(parents=True, exist_ok=True)
    return Path(path)


@pytest.fixture
def save_result(results_dir):
    """Write extra diagnostics next to junit.xml (only inside the test container)."""

    def save(name, data):
        if results_dir is None:
            return
        text = data if isinstance(data, str) else json.dumps(data, indent=2, default=str)
        (results_dir / name).write_text(text, encoding="utf-8")

    return save


def put_part(url, data, headers=None):
    response = urllib3.request(
        "PUT", url, body=data, headers={"Content-Length": str(len(data)), **(headers or {})}, retries=False
    )
    assert response.status == 200, f"part upload failed: {response.status} {response.data[:300]!r}"
    return response


def read_object(storage, key):
    response = storage.client.get_object(storage.bucket, key)
    try:
        return response.read()
    finally:
        response.close()
        response.release_conn()


def sha256(data):
    return hashlib.sha256(data).hexdigest()
