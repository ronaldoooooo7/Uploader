from django.shortcuts import get_object_or_404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import generics, status
from rest_framework.response import Response
from rest_framework.views import APIView

from core.openapi import NOT_FOUND, UNAUTHORIZED, VALIDATION, error

from . import services
from .models import UploadedFile, UploadState
from .openapi import (
    PartUrlsResponseSerializer,
    ResumeResponseSerializer,
    StartUploadResponseSerializer,
    StatsSerializer,
    UploadEnvelopeSerializer,
)
from .serializers import (
    FileIdentitySerializer,
    PartUrlsRequestSerializer,
    ProgressSerializer,
    StartUploadSerializer,
    UpdateUploadSerializer,
    UploadedFileSerializer,
)
from .stats import collect_stats

TAG = ["uploads"]
PAUSED = error("`upload_paused`: resume first · `upload_not_active`: the upload is finished or expired.")


def _valid(serializer_class, request):
    serializer = serializer_class(data=request.data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


@extend_schema_view(
    get=extend_schema(
        tags=TAG,
        summary="Upload history (all users)",
        parameters=[
            OpenApiParameter(
                "state",
                OpenApiTypes.STR,
                description="Comma-separated states: " + ", ".join(UploadState.values),
            )
        ],
    ),
)
class UploadListCreateView(generics.ListAPIView):
    """GET: upload history of all users (D11). POST: start a new upload."""

    serializer_class = UploadedFileSerializer

    def get_queryset(self):
        qs = UploadedFile.objects.select_related("created_by").order_by("-created_at")
        states = [s for s in self.request.query_params.get("state", "").split(",") if s]
        if states:
            qs = qs.filter(state__in=[s for s in states if s in UploadState.values])
        return qs

    @extend_schema(
        tags=TAG,
        summary="Start an upload",
        description="Checks the simultaneous-upload limit and the free space in MinIO, then creates a "
        "multipart upload. Next: `parts/` for presigned URLs, PUT the bytes to MinIO, `complete/`.",
        request=StartUploadSerializer,
        responses={
            201: StartUploadResponseSerializer,
            400: VALIDATION,
            401: UNAUTHORIZED,
            415: error("`file_type_not_allowed`: the file extension is not in UPLOAD_ALLOWED_EXTENSIONS."),
            429: error("`upload_slots_full`: the simultaneous-upload limit is reached."),
            503: error("`storage_unavailable`: MinIO is not reachable."),
            507: error("`insufficient_storage`: not enough free space in MinIO."),
        },
    )
    def post(self, request):
        data = _valid(StartUploadSerializer, request)
        upload = services.start_upload(request.user, **data)
        return Response(
            {"upload": UploadedFileSerializer(upload).data, "client_config": services.client_config()},
            status=status.HTTP_201_CREATED,
        )


class UploadDetailView(APIView):
    @extend_schema(tags=TAG, summary="One upload", responses={200: UploadedFileSerializer, 404: NOT_FOUND})
    def get(self, request, pk):
        upload = get_object_or_404(UploadedFile.objects.select_related("created_by"), pk=pk)
        return Response(UploadedFileSerializer(upload).data)

    @extend_schema(
        tags=TAG,
        summary="Edit name, tags or priority",
        description="Only before the file is handed to the reader (uploading, paused, queued).",
        request=UpdateUploadSerializer,
        responses={
            200: UploadedFileSerializer,
            400: VALIDATION,
            404: NOT_FOUND,
            409: error("`not_editable`: the file was handed to the reader."),
        },
    )
    def patch(self, request, pk):
        get_object_or_404(UploadedFile, pk=pk)
        data = _valid(UpdateUploadSerializer, request)
        upload = services.update_metadata(pk, **data)
        return Response(UploadedFileSerializer(upload).data)


class UploadPartsView(APIView):
    """Presigned URLs for a batch of parts; also counts as activity."""

    @extend_schema(
        tags=TAG,
        summary="Presigned URLs for parts",
        request=PartUrlsRequestSerializer,
        responses={200: PartUrlsResponseSerializer, 400: VALIDATION, 404: NOT_FOUND, 409: PAUSED},
    )
    def post(self, request, pk):
        upload = get_object_or_404(UploadedFile, pk=pk)
        data = _valid(PartUrlsRequestSerializer, request)
        parts = services.part_urls(upload, data["part_numbers"], endpoint=services.browser_minio_endpoint(request))
        return Response({"parts": parts, "expires_in_seconds": services.client_config()["part_url_expiry_seconds"]})


class UploadProgressView(APIView):
    """Heartbeat with the bytes sent so far (D27)."""

    @extend_schema(
        tags=TAG,
        summary="Progress heartbeat",
        description="Send every `heartbeat_seconds`; uploads without activity for the stall timeout are paused.",
        request=ProgressSerializer,
        responses={200: UploadEnvelopeSerializer, 404: NOT_FOUND, 409: PAUSED},
    )
    def post(self, request, pk):
        upload = get_object_or_404(UploadedFile, pk=pk)
        data = _valid(ProgressSerializer, request)
        upload = services.report_progress(upload, data["uploaded_bytes"])
        return Response({"upload": UploadedFileSerializer(upload).data})


class UploadResumeView(APIView):
    @extend_schema(
        tags=TAG,
        summary="Resume an unfinished upload",
        description="The same file must be selected again (name, size, last-modified).",
        request=FileIdentitySerializer,
        responses={
            200: ResumeResponseSerializer,
            404: NOT_FOUND,
            409: error("`file_mismatch` · `upload_not_resumable`"),
            410: error("`upload_expired`"),
            429: error("`upload_slots_full`"),
            507: error("`insufficient_storage`"),
        },
    )
    def post(self, request, pk):
        get_object_or_404(UploadedFile, pk=pk)
        data = _valid(FileIdentitySerializer, request)
        upload, parts = services.resume_upload(pk, **data)
        return Response(
            {
                "upload": UploadedFileSerializer(upload).data,
                "uploaded_parts": [{"part_number": p.part_number, "size": p.size} for p in parts],
                "client_config": services.client_config(),
            }
        )


class UploadCompleteView(APIView):
    @extend_schema(
        tags=TAG,
        summary="Complete the upload",
        description="Checks every part in MinIO; the file then waits for the reader (`queued`). Idempotent.",
        request=None,
        responses={
            200: UploadEnvelopeSerializer,
            404: NOT_FOUND,
            409: error("`parts_missing` (with `missing_parts`) · `upload_not_active`"),
        },
    )
    def post(self, request, pk):
        get_object_or_404(UploadedFile, pk=pk)
        upload = services.complete_upload(pk)
        return Response({"upload": UploadedFileSerializer(upload).data})


class StatsView(APIView):
    """GET /api/stats/ — summary cards (FR9). A MinIO outage only empties the storage card."""

    @extend_schema(tags=["dashboard"], summary="Summary cards", responses={200: StatsSerializer, 401: UNAUTHORIZED})
    def get(self, request):
        return Response(collect_stats())
