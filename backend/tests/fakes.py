"""In-memory stand-in for MinioStorage used by unit tests (no MinIO on the weak machine, R6)."""

import threading
import uuid

from uploads.storage import Capacity, StorageError, StoredPart, UploadGone

TIB = 1024**4


class FakeStorage:
    bucket = "test-bucket"

    def __init__(self):
        self.uploads = {}  # upload_id -> {"key": str, "parts": {n: StoredPart}}
        self.objects = {}  # key -> size
        self.aborted = []
        self.fail = set()  # method names that should raise StorageError
        self.capacity_value = Capacity(total_bytes=10 * TIB, free_bytes=5 * TIB)
        self.capacity_calls = 0
        self._lock = threading.Lock()

    def _maybe_fail(self, name):
        if name in self.fail:
            raise StorageError(f"fake failure in {name}")

    # -- test helpers ----------------------------------------------------------------
    def put_part(self, upload_id, part_number, size):
        self.uploads[upload_id]["parts"][part_number] = StoredPart(part_number, size, f"etag-{part_number}")

    def put_all_parts(self, upload):
        for n in range(1, upload.total_parts + 1):
            self.put_part(upload.s3_upload_id, n, upload.expected_part_size(n))

    # -- MinioStorage interface ------------------------------------------------------
    def ensure_bucket(self):
        return False

    def create_multipart(self, object_key, content_type):
        self._maybe_fail("create_multipart")
        with self._lock:
            upload_id = uuid.uuid4().hex
            self.uploads[upload_id] = {"key": object_key, "parts": {}}
        return upload_id

    def presign_part(self, object_key, upload_id, part_number, expires, endpoint=None):
        base = endpoint or "http://minio.test"
        return f"{base}/{self.bucket}/{object_key}?uploadId={upload_id}&partNumber={part_number}"

    def presign_get(self, object_key, expires, endpoint=None):
        return f"{endpoint or 'http://minio.test'}/{self.bucket}/{object_key}?signed=1"

    def list_parts(self, object_key, upload_id):
        self._maybe_fail("list_parts")
        if upload_id not in self.uploads:
            raise UploadGone(upload_id)
        return sorted(self.uploads[upload_id]["parts"].values(), key=lambda p: p.part_number)

    def complete_multipart(self, object_key, upload_id, parts):
        self._maybe_fail("complete_multipart")
        if upload_id not in self.uploads:
            raise UploadGone(upload_id)
        self.objects[object_key] = sum(p.size for p in parts)
        del self.uploads[upload_id]

    def abort_multipart(self, object_key, upload_id):
        self._maybe_fail("abort_multipart")
        self.aborted.append(upload_id)
        self.uploads.pop(upload_id, None)

    def object_size(self, object_key):
        return self.objects.get(object_key)

    def capacity(self):
        self.capacity_calls += 1
        self._maybe_fail("capacity")
        return self.capacity_value
