"""Response shapes of the upload and stats APIs, for the OpenAPI schema only (D41)."""

from rest_framework import serializers

from .serializers import UploadedFileSerializer


class ClientConfigSerializer(serializers.Serializer):
    heartbeat_seconds = serializers.IntegerField(help_text="Send POST progress/ this often while uploading.")
    part_url_expiry_seconds = serializers.IntegerField()
    max_part_urls_per_request = serializers.IntegerField()
    allowed_extensions = serializers.SerializerMethodField(
        help_text="Accepted extensions (no dot, lowercase); null = any file is accepted."
    )
    duplicate_hash_checker = serializers.BooleanField(
        help_text="Whether the client computes SHA-256 and the server rejects duplicates."
    )

    def get_allowed_extensions(self, obj) -> list[str] | None:
        return obj.get("allowed_extensions")


class StartUploadResponseSerializer(serializers.Serializer):
    upload = UploadedFileSerializer()
    client_config = ClientConfigSerializer()


class UploadEnvelopeSerializer(serializers.Serializer):
    upload = UploadedFileSerializer()


class ReaderRefreshSerializer(serializers.Serializer):
    result = serializers.ChoiceField(
        choices=["reading", "done", "requeued", "error"], allow_null=True,
        help_text="null if no visible file is reading; error preserves state and stores the Reader warning.",
    )


class StoredPartSerializer(serializers.Serializer):
    part_number = serializers.IntegerField()
    size = serializers.IntegerField()


class PartUrlSerializer(StoredPartSerializer):
    url = serializers.URLField(help_text="Presigned PUT URL: send the part bytes here, straight to MinIO.")


class PartUrlsResponseSerializer(serializers.Serializer):
    parts = PartUrlSerializer(many=True)
    expires_in_seconds = serializers.IntegerField()


class ResumeResponseSerializer(StartUploadResponseSerializer):
    uploaded_parts = StoredPartSerializer(many=True, help_text="Parts already stored; skip them.")


class _FilesByState(serializers.Serializer):
    total = serializers.IntegerField()
    uploading = serializers.IntegerField()
    paused = serializers.IntegerField()
    queued = serializers.IntegerField()
    reading = serializers.IntegerField()
    read_done = serializers.IntegerField()
    expired = serializers.IntegerField()


class _Stored(serializers.Serializer):
    files = serializers.IntegerField()
    bytes = serializers.IntegerField()


class _Slots(serializers.Serializer):
    slots_max = serializers.IntegerField()
    slots_in_use = serializers.IntegerField()
    pending_bytes = serializers.IntegerField()


class _CurrentReading(serializers.Serializer):
    id = serializers.UUIDField()
    display_name = serializers.CharField()
    lines_read = serializers.IntegerField(allow_null=True)
    lines_accepted = serializers.IntegerField(allow_null=True)
    reading_started_at = serializers.DateTimeField(allow_null=True)
    reader_status_at = serializers.DateTimeField(allow_null=True)
    reader_error = serializers.CharField()


class _Reading(serializers.Serializer):
    lines_read = serializers.IntegerField()
    lines_accepted = serializers.IntegerField()
    current = _CurrentReading(allow_null=True)


class _Storage(serializers.Serializer):
    total_bytes = serializers.IntegerField()
    free_bytes = serializers.IntegerField()
    used_bytes = serializers.IntegerField()
    used_percent = serializers.FloatField(allow_null=True)


class StatsSerializer(serializers.Serializer):
    files = _FilesByState()
    stored = _Stored()
    uploads = _Slots()
    reading = _Reading()
    storage = _Storage(allow_null=True, help_text="null when MinIO is not reachable (see storage_error).")
    storage_error = serializers.CharField()
    generated_at = serializers.DateTimeField()
