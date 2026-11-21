from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from core.openapi import ErrorSerializer, error

from . import services
from .auth import HasReaderApiKey
from .errors import FileInReading


class ReaderFileSerializer(serializers.Serializer):
    """Documentation of `services.file_payload` (agent_docs/PROJECT.md §4.1)."""

    file_id = serializers.CharField(help_text="Exact object key, also returned as object_key.")
    bucket = serializers.CharField()
    object_key = serializers.CharField()
    download_url = serializers.URLField(help_text="Presigned GET URL (valid up to 7 days).")
    download_url_expires_at = serializers.DateTimeField()
    size_bytes = serializers.IntegerField()
    display_name = serializers.CharField()
    original_filename = serializers.CharField()
    content_type = serializers.CharField()
    tags = serializers.ListField(child=serializers.CharField())
    priority = serializers.IntegerField(help_text="0-10, 10 = read first.")
    upload_started_at = serializers.DateTimeField()
    uploaded_at = serializers.DateTimeField(allow_null=True)
    reading_started_at = serializers.DateTimeField(allow_null=True)


class FileInReadingSerializer(ErrorSerializer):
    file = ReaderFileSerializer(help_text="The file still being read.")


class NewFileView(APIView):
    """POST /api/reader/new_file/ — next file for the reader (FR11, FR12, D9).

    200: the file handed out (now `reading`) · 204: nothing to read ·
    409 `file_in_reading`: finish the current file first (its details are in `file`).
    """

    authentication_classes = []
    permission_classes = [HasReaderApiKey]

    @extend_schema(
        tags=["reader"],
        summary="Next file to read (reader service)",
        description="Highest priority first; equal priority -> the upload that started first. While a file "
        "is being read the uploader first asks the reader's status API, then answers 409 if it is still "
        "reading. Contract: agent_docs/PROJECT.md §4.",
        auth=[{"ReaderApiKey": []}],
        request=None,
        responses={
            200: ReaderFileSerializer,
            204: OpenApiResponse(description="Nothing to read now."),
            401: error("`invalid_api_key`"),
            409: OpenApiResponse(FileInReadingSerializer, description="`file_in_reading`"),
        },
    )
    def post(self, request):
        upload, still_reading = services.next_file()
        if still_reading is not None:
            raise FileInReading(extra={"file": services.file_payload(still_reading)})
        if upload is None:
            return Response(status=204)
        return Response(services.file_payload(upload))
