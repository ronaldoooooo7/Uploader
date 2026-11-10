"""MinIO access: multipart uploads, presigned URLs and free capacity (D1, D5, D28).

Uses only the `minio` SDK. The multipart calls are the SDK's low-level methods
(`_create_multipart_upload`, ...): the SDK version is pinned and integration tests cover them.
"""

import json
import logging
from dataclasses import dataclass
from datetime import timedelta
from functools import lru_cache
from urllib.parse import urlparse

import urllib3
from django.conf import settings
from minio import Minio
from minio.credentials import StaticProvider
from minio.datatypes import Part
from minio.error import MinioAdminException, MinioException, S3Error
from minio.minioadmin import MinioAdmin

logger = logging.getLogger(__name__)

# Admin (capacity) calls: retry once on a dropped/stale connection, never wait long.
ADMIN_RETRY = urllib3.Retry(total=2, connect=1, read=1, status=0, redirect=0, backoff_factor=0.1)


class StorageError(Exception):
    """MinIO is unreachable or returned an unexpected error."""


class UploadGone(StorageError):
    """The multipart upload no longer exists in MinIO (aborted, completed or cleaned up)."""


@dataclass(frozen=True)
class Capacity:
    total_bytes: int
    free_bytes: int


@dataclass(frozen=True)
class StoredPart:
    part_number: int
    size: int
    etag: str


def _split_endpoint(url):
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc or parsed.path not in ("", "/"):
        raise StorageError(f"MinIO endpoint must look like http(s)://host[:port], got {url!r}")
    return parsed.netloc, parsed.scheme == "https"


def _wrap(exc):
    if isinstance(exc, S3Error) and exc.code == "NoSuchUpload":
        return UploadGone(str(exc))
    return StorageError(f"{type(exc).__name__}: {exc}")


def parse_capacity(info):
    """Usable capacity from the MinIO admin `info` JSON (sum of online drives, erasure-coded share)."""
    total = free = 0
    for server in info.get("servers") or []:
        for drive in server.get("drives") or []:
            if drive.get("state", "ok") != "ok":
                continue
            total += int(drive.get("totalspace") or 0)
            free += int(drive.get("availspace") or 0)
    if total <= 0:
        raise StorageError("MinIO reported no online drive capacity.")
    backend = info.get("backend") or {}
    parity = backend.get("standardSCParity") or 0
    data = backend.get("standardSCData")
    if isinstance(data, list):
        data = data[0] if data else None
    if not data:
        # Newer MinIO versions only report drives per erasure set; data drives = set - parity.
        per_set = backend.get("totalDrivesPerSet")
        if isinstance(per_set, list):
            per_set = per_set[0] if per_set else None
        data = per_set - parity if per_set else None
    ratio = 1.0
    if data and data > 0:
        ratio = data / (data + parity)
    return Capacity(total_bytes=int(total * ratio), free_bytes=int(free * ratio))


class MinioStorage:
    def __init__(self, cfg):
        access_key, secret_key = cfg["ACCESS_KEY"], cfg["SECRET_KEY"]
        if not access_key or not secret_key:
            raise StorageError("MINIO_ROOT_USER / MINIO_ROOT_PASSWORD are not set.")
        self.bucket = cfg["BUCKET"]
        region = cfg["REGION"]
        http = urllib3.PoolManager(
            timeout=urllib3.Timeout(connect=cfg["CONNECT_TIMEOUT_SECONDS"], read=cfg["READ_TIMEOUT_SECONDS"]),
            retries=urllib3.Retry(total=3, backoff_factor=0.5, status_forcelist=[500, 502, 503, 504]),
            maxsize=4,
        )
        host, secure = _split_endpoint(cfg["ENDPOINT"])
        self._keys = (access_key, secret_key, region)
        self._signers = {}
        # URLs without a browser request (reader downloads) use this endpoint.
        self.default_public_endpoint = cfg["PUBLIC_ENDPOINT"] or cfg["ENDPOINT"]
        _split_endpoint(self.default_public_endpoint)  # validate early
        self.client = Minio(
            host, access_key=access_key, secret_key=secret_key, secure=secure, region=region, http_client=http
        )
        # Capacity is asked on every upload start and dashboard refresh: short timeouts, but one quick
        # retry on a broken connection. MinIO closes idle keep-alive connections after a few seconds;
        # with no retry at all the next call failed on that dead pooled connection and the dashboard
        # showed "storage not reachable" much of the time (owner's report, 2026-11-09).
        admin_http = urllib3.PoolManager(
            timeout=urllib3.Timeout(connect=min(cfg["CONNECT_TIMEOUT_SECONDS"], 3), read=10),
            retries=ADMIN_RETRY,
            maxsize=2,
        )
        self.admin = MinioAdmin(
            endpoint=host,
            credentials=StaticProvider(access_key, secret_key),
            region=region,
            secure=secure,
            http_client=admin_http,
        )

    # -- bucket -----------------------------------------------------------------------
    def ensure_bucket(self):
        try:
            if not self.client.bucket_exists(self.bucket):
                self.client.make_bucket(self.bucket)
                return True
            return False
        except (MinioException, urllib3.exceptions.HTTPError) as exc:
            raise _wrap(exc) from exc

    # -- multipart --------------------------------------------------------------------
    def create_multipart(self, object_key, content_type):
        try:
            return self.client._create_multipart_upload(self.bucket, object_key, {"Content-Type": content_type})
        except (MinioException, urllib3.exceptions.HTTPError) as exc:
            raise _wrap(exc) from exc

    def _signer(self, endpoint):
        """Client that signs URLs for `endpoint`; with a fixed region it never opens a connection."""
        endpoint = endpoint or self.default_public_endpoint
        if endpoint not in self._signers:
            host, secure = _split_endpoint(endpoint)
            access_key, secret_key, region = self._keys
            self._signers[endpoint] = Minio(
                host, access_key=access_key, secret_key=secret_key, secure=secure, region=region
            )
        return self._signers[endpoint]

    def presign_part(self, object_key, upload_id, part_number, expires, endpoint=None):
        return self._signer(endpoint).get_presigned_url(
            "PUT",
            self.bucket,
            object_key,
            expires=expires,
            extra_query_params={"uploadId": upload_id, "partNumber": str(part_number)},
        )

    def list_parts(self, object_key, upload_id):
        parts, marker = [], None
        try:
            while True:
                result = self.client._list_parts(
                    self.bucket, object_key, upload_id, max_parts=1000, part_number_marker=marker
                )
                parts.extend(StoredPart(p.part_number, int(p.size or 0), p.etag) for p in result.parts)
                if not result.is_truncated:
                    return parts
                marker = result.next_part_number_marker
        except (MinioException, urllib3.exceptions.HTTPError) as exc:
            raise _wrap(exc) from exc

    def complete_multipart(self, object_key, upload_id, parts):
        try:
            self.client._complete_multipart_upload(
                self.bucket, object_key, upload_id, [Part(p.part_number, p.etag) for p in parts]
            )
        except (MinioException, urllib3.exceptions.HTTPError) as exc:
            raise _wrap(exc) from exc

    def abort_multipart(self, object_key, upload_id):
        """Abort; an upload that is already gone counts as success."""
        try:
            self.client._abort_multipart_upload(self.bucket, object_key, upload_id)
        except (MinioException, urllib3.exceptions.HTTPError) as exc:
            err = _wrap(exc)
            if not isinstance(err, UploadGone):
                raise err from exc

    def object_size(self, object_key):
        """Size of a stored object, or None if it does not exist."""
        try:
            return self.client.stat_object(self.bucket, object_key).size
        except S3Error as exc:
            if exc.code in ("NoSuchKey", "NoSuchObject"):
                return None
            raise _wrap(exc) from exc
        except (MinioException, urllib3.exceptions.HTTPError) as exc:
            raise _wrap(exc) from exc

    def presign_get(self, object_key, expires, endpoint=None):
        return self._signer(endpoint).get_presigned_url("GET", self.bucket, object_key, expires=expires)

    # -- capacity ---------------------------------------------------------------------
    def server_info(self):
        try:
            return json.loads(self.admin.info())
        except (MinioException, MinioAdminException, urllib3.exceptions.HTTPError, ValueError) as exc:
            raise _wrap(exc) from exc

    def capacity(self):
        return parse_capacity(self.server_info())


@lru_cache(maxsize=1)
def _default_storage():
    return MinioStorage(settings.MINIO)


def get_storage():
    """The storage used by services. Tests replace this function with a fake."""
    return _default_storage()


def expires_minutes(minutes):
    return timedelta(minutes=minutes)
