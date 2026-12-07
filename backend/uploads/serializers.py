from django.conf import settings
from rest_framework import serializers

from .models import PRIORITY_MAX, PRIORITY_MIN, UploadedFile, UploadState


def _clean_tags(tags):
    seen, result = set(), []
    for tag in tags:
        if tag not in seen:
            seen.add(tag)
            result.append(tag)
    return result


class TagsField(serializers.ListField):
    child = serializers.CharField(max_length=100, allow_blank=False, trim_whitespace=True)

    def __init__(self, **kwargs):
        kwargs.setdefault("max_length", 50)
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        return _clean_tags(super().to_internal_value(data))


class FileIdentitySerializer(serializers.Serializer):
    filename = serializers.CharField(max_length=255, trim_whitespace=False)
    size = serializers.IntegerField(min_value=1)
    last_modified = serializers.IntegerField(min_value=0, help_text="Browser File.lastModified in ms.")

    def validate_filename(self, value):
        if not value.strip():
            raise serializers.ValidationError("This field may not be blank.")
        return value


class StartUploadSerializer(FileIdentitySerializer):
    sha256 = serializers.RegexField(
        r"\A[0-9a-fA-F]{64}\Z",
        required=False,
        allow_null=True,
        allow_blank=True,
        default=None,
        trim_whitespace=False,
        help_text="SHA-256 of the entire file as 64 hex characters.",
    )
    content_type = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    display_name = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    tags = TagsField(required=False, default=list)
    priority = serializers.IntegerField(min_value=PRIORITY_MIN, max_value=PRIORITY_MAX)

    def validate_sha256(self, value):
        return value.lower() if value else None

    def validate(self, attrs):
        if settings.UPLOADS.get("DUPLICATE_HASH_CHECKER", True) and not attrs.get("sha256"):
            raise serializers.ValidationError({"sha256": ["This field is required."]})
        return attrs


class UpdateUploadSerializer(serializers.Serializer):
    display_name = serializers.CharField(max_length=255, required=False, allow_blank=True)
    tags = TagsField(required=False)
    priority = serializers.IntegerField(min_value=PRIORITY_MIN, max_value=PRIORITY_MAX, required=False)

    def validate(self, attrs):
        if not attrs:
            raise serializers.ValidationError("Send at least one of: display_name, tags, priority.")
        return attrs


class PartUrlsRequestSerializer(serializers.Serializer):
    part_numbers = serializers.ListField(child=serializers.IntegerField(min_value=1), min_length=1)

    def validate_part_numbers(self, value):
        limit = settings.UPLOADS["MAX_PART_URLS_PER_REQUEST"]
        if len(value) > limit:
            raise serializers.ValidationError(f"Ask for at most {limit} parts per request.")
        return value


class ProgressSerializer(serializers.Serializer):
    uploaded_bytes = serializers.IntegerField(min_value=0)


class UploadedFileSerializer(serializers.ModelSerializer):
    state_label = serializers.SerializerMethodField()
    created_by = serializers.SerializerMethodField()
    progress_percent = serializers.FloatField(read_only=True)
    remaining_bytes = serializers.IntegerField(read_only=True)
    estimated_seconds_left = serializers.SerializerMethodField()
    is_editable = serializers.BooleanField(read_only=True)

    class Meta:
        model = UploadedFile
        fields = [
            "id",
            "display_name",
            "original_filename",
            "content_type",
            "size_bytes",
            "tags",
            "priority",
            "state",
            "state_label",
            "uploaded_bytes",
            "progress_percent",
            "remaining_bytes",
            "upload_speed_bps",
            "estimated_seconds_left",
            "part_size",
            "total_parts",
            "bucket",
            "object_key",
            "is_editable",
            "created_by",
            "created_at",
            "last_activity_at",
            "uploaded_at",
            "expired_at",
            "reading_started_at",
            "read_finished_at",
            "reader_status_at",
            "reader_checked_at",
            "reader_error",
            "lines_read",
            "lines_accepted",
            "requeue_count",
        ]
        read_only_fields = fields

    def get_state_label(self, obj) -> str:
        return UploadState(obj.state).label

    def get_created_by(self, obj) -> str | None:
        return obj.created_by.username if obj.created_by else None

    def get_estimated_seconds_left(self, obj) -> int | None:
        if obj.state != UploadState.UPLOADING or not obj.upload_speed_bps:
            return None
        return int(obj.remaining_bytes / obj.upload_speed_bps)
