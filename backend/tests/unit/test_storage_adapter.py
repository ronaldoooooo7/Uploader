"""Exercise the SDK boundary without allocating a thousand multipart chunks."""
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import Mock, call
from urllib.parse import parse_qs, urlparse

import pytest
from minio.error import S3Error

from uploads.storage import MinioStorage, StorageError, StoredPart, UploadGone


@pytest.fixture
def adapter():
    return MinioStorage({
        "ACCESS_KEY": "test-access", "SECRET_KEY": "test-secret", "BUCKET": "test-files",
        "REGION": "us-east-1", "ENDPOINT": "http://store.test:9000", "PUBLIC_ENDPOINT": "https://public.test",
        "CONNECT_TIMEOUT_SECONDS": 1, "READ_TIMEOUT_SECONDS": 1,
    })


def test_list_parts_consumes_all_pages_with_server_supplied_marker(adapter):
    listing = Mock(side_effect=[
        SimpleNamespace(parts=[StoredPart(7, 1024, "first")], is_truncated=True, next_part_number_marker=7),
        SimpleNamespace(parts=[StoredPart(9, 4, "last")], is_truncated=False),
    ])
    adapter.client._list_parts = listing
    assert adapter.list_parts("file", "session") == [StoredPart(7, 1024, "first"), StoredPart(9, 4, "last")]
    assert listing.call_args_list == [
        call("test-files", "file", "session", max_parts=1000, part_number_marker=marker) for marker in (None, 7)
    ]


@pytest.mark.parametrize("code", ["NoSuchUpload", "AccessDenied"])
def test_abort_accepts_only_already_gone_sessions(adapter, code):
    adapter.client._abort_multipart_upload = Mock(side_effect=S3Error(code, code, "", "", "", None))
    if code == "NoSuchUpload":
        adapter.abort_multipart("file", "session")
        adapter.client._list_parts = Mock(side_effect=S3Error(code, code, "", "", "", None))
        with pytest.raises(UploadGone):
            adapter.list_parts("file", "session")
    else:
        with pytest.raises(StorageError, match=code):
            adapter.abort_multipart("file", "session")


@pytest.mark.parametrize("code", ["NoSuchKey", "NoSuchObject", "AccessDenied"])
def test_stat_distinguishes_absent_object_from_storage_error(adapter, code):
    adapter.client.stat_object = Mock(side_effect=S3Error(code, code, "", "", "", None))
    if code == "AccessDenied":
        with pytest.raises(StorageError, match=code):
            adapter.object_size("file")
    else:
        assert adapter.object_size("file") is None


def test_signed_reader_and_browser_urls_use_their_respective_hosts(adapter):
    expires = timedelta(minutes=7)
    part = urlparse(adapter.presign_part("nested/a b", "session", 3, expires, "https://ui.test"))
    download = urlparse(adapter.presign_get("nested/a b", expires))
    assert (part.netloc, download.netloc) == ("ui.test", "public.test")
    assert part.path == download.path == "/test-files/nested/a%20b"
    query = parse_qs(part.query)
    assert (query["partNumber"], query["uploadId"], query["X-Amz-Expires"]) == (["3"], ["session"], ["420"])
    assert "partNumber" not in parse_qs(download.query)
