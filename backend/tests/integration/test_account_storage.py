"""Account removal through the API with real uploaded bytes and PostgreSQL metadata."""
import pytest

from tests.conftest import start_payload
from tests.integration.conftest import put_part, read_object
from uploads.models import UploadedFile, UploadState
from uploads.storage import UploadGone

pytestmark = [pytest.mark.integration, pytest.mark.django_db]


def test_delete_aborts_only_unfinished_multipart(
    user, auth_api, admin_api, real_storage, django_capture_on_commit_callbacks,
):
    content = b"account cleanup integration fixture"
    rows = []
    try:
        for filename in ("completed.bin", "unfinished.bin"):
            started = auth_api.post("/api/uploads/", start_payload(filename=filename, size=len(content)), format="json")
            assert started.status_code == 201
            row = UploadedFile.objects.get(pk=started.data["upload"]["id"])
            rows.append(row)
            signed = auth_api.post(f"/api/uploads/{row.pk}/parts/", {"part_numbers": [1]}, format="json")
            assert signed.status_code == 200
            put_part(signed.data["parts"][0]["url"], content)

        completed, unfinished = rows
        assert auth_api.post(f"/api/uploads/{completed.pk}/complete/").status_code == 200
        target = f"/api/auth/users/{user.pk}/"
        assert admin_api.delete(target).status_code == 409
        assert len(real_storage.list_parts(unfinished.object_key, unfinished.s3_upload_id)) == 1
        with django_capture_on_commit_callbacks(execute=True):
            assert admin_api.delete(target + "?confirm_active_uploads=true").status_code == 204
        with pytest.raises(UploadGone):
            real_storage.list_parts(unfinished.object_key, unfinished.s3_upload_id)
        unfinished.refresh_from_db()
        completed.refresh_from_db()
        assert unfinished.state == UploadState.EXPIRED and not unfinished.cleanup_pending
        assert completed.state == UploadState.QUEUED and completed.created_by_id is None
        assert read_object(real_storage, completed.object_key) == content
        assert auth_api.get("/api/uploads/").status_code == 401
    finally:
        for row in rows:
            if row.s3_upload_id:
                real_storage.abort_multipart(row.object_key, row.s3_upload_id)
            real_storage.client.remove_object(real_storage.bucket, row.object_key)
