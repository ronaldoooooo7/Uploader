from functools import reduce
from operator import or_

from django.db import transaction
from django.db.models import F, Q
from django.db.models.functions import Lower
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import generics, status
from rest_framework.response import Response
from rest_framework.views import APIView

from core.openapi import NOT_FOUND, UNAUTHORIZED, VALIDATION, error
from core.query import parse_date
from reader import services as reader_services

from . import services
from .models import UploadedFile, UploadState
from .openapi import (
    ClientConfigSerializer,
    PartUrlsResponseSerializer,
    ReaderRefreshSerializer,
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

class UploadMutationMixin:
    lock_account = True

    @method_decorator(transaction.atomic)
    def dispatch(self, *args, **kwargs):
        return super().dispatch(*args, **kwargs)


def visible_uploads(user):
    queryset = UploadedFile.objects.all()
    return queryset if user.is_superuser else queryset.filter(created_by=user)


TAG = ["uploads"]
PAUSED = error("`upload_paused`: resume first · `upload_not_active`: the upload is finished or expired.")


def _valid(serializer_class, request):
    serializer = serializer_class(data=request.data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


# Column keys the UI may sort by, mapped to queryable fields. The raw value never reaches
# the query: an unknown key (or an invalid direction prefix) falls back to the default
# ordering, matching the lenient handling of the `state` filter (unknown values are dropped).
ORDERINGS = {
    "name": "display_name",
    "size": "size_bytes",
    "tags": "tags",
    "priority": "priority",
    "state": "state",
    "lines": "lines_read",
    "user": "created_by__username",
    "started": "created_at",
}


def _int(value):
    """Query-param int; None when absent or not an integer (lenient, like the state filter)."""
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _apply_ordering(qs, raw):
    key = raw[1:] if raw.startswith("-") else raw
    if key not in ORDERINGS:
        return qs.order_by("-created_at")
    field = ORDERINGS[key]
    desc = raw.startswith("-")
    if key in ("name", "user"):
        order = Lower(field)
        # nulls last in BOTH directions (Postgres defaults DESC to NULLS FIRST)
        return qs.order_by(order.desc(nulls_last=True) if desc else order.asc(nulls_last=True))
    if key == "lines":
        order = F(field)
        return qs.order_by(order.desc(nulls_last=True) if desc else order.asc(nulls_last=True))
    return qs.order_by(F(field).desc() if desc else F(field).asc())


@extend_schema_view(
    get=extend_schema(
        tags=TAG,
        summary="Upload history visible to the current user",
        description="Sorting: `ordering` is one of name, size, tags, priority, state, lines, user, "
        "started (prefix `-` for descending; default `-started`). Unknown values are ignored. "
        "Filters: `name` (searches display and original names), `tags` (comma-separated, matches "
        "any), `user` (searches the uploader's username), `size_min`/`size_max` (megabytes), "
        "`priority_min`/`priority_max` (0-10), `started_after`/`started_before` (dates YYYY-MM-DD), "
        "`state` (comma-separated). Invalid values are ignored.",
        parameters=[
            OpenApiParameter("state", OpenApiTypes.STR, description="Comma-separated states: " + ", ".join(UploadState.values)),
            OpenApiParameter("ordering", OpenApiTypes.STR, description="Sort key; prefix `-` for descending."),
            OpenApiParameter("name", OpenApiTypes.STR, description="Case-insensitive search in display/original name."),
            OpenApiParameter("tags", OpenApiTypes.STR, description="Comma-separated tags; rows having any of them."),
            OpenApiParameter("user", OpenApiTypes.STR, description="Case-insensitive username search."),
            OpenApiParameter("size_min", OpenApiTypes.INT, description="Minimum size in megabytes."),
            OpenApiParameter("size_max", OpenApiTypes.INT, description="Maximum size in megabytes."),
            OpenApiParameter("priority_min", OpenApiTypes.INT, description="Minimum priority (0-10)."),
            OpenApiParameter("priority_max", OpenApiTypes.INT, description="Maximum priority (0-10)."),
            OpenApiParameter("started_after", OpenApiTypes.STR, description="Only uploads started on/after this date."),
            OpenApiParameter("started_before", OpenApiTypes.STR, description="Only uploads started on/before this date."),
        ],
    ),
)
class UploadListCreateView(UploadMutationMixin, generics.ListAPIView):
    """GET: upload history visible to the current user. POST: start a new upload."""

    serializer_class = UploadedFileSerializer

    def get_queryset(self):
        params = self.request.query_params
        qs = visible_uploads(self.request.user).select_related("created_by")

        states = [s for s in params.get("state", "").split(",") if s]
        if states:
            qs = qs.filter(state__in=[s for s in states if s in UploadState.values])

        name = params.get("name", "").strip()
        if name:
            qs = qs.filter(Q(display_name__icontains=name) | Q(original_filename__icontains=name))

        tags = [t.strip() for t in params.get("tags", "").split(",") if t.strip()]
        if tags:
            qs = qs.filter(reduce(or_, (Q(tags__icontains=t) for t in tags), Q()))

        user = params.get("user", "").strip()
        if user:
            qs = qs.filter(created_by__username__icontains=user)

        size_min, size_max = _int(params.get("size_min")), _int(params.get("size_max"))
        if size_min is not None:
            qs = qs.filter(size_bytes__gte=size_min * 1024 * 1024)
        if size_max is not None:
            qs = qs.filter(size_bytes__lte=size_max * 1024 * 1024)

        priority_min, priority_max = _int(params.get("priority_min")), _int(params.get("priority_max"))
        if priority_min is not None:
            qs = qs.filter(priority__gte=priority_min)
        if priority_max is not None:
            qs = qs.filter(priority__lte=priority_max)

        started_after, started_before = parse_date(params.get("started_after")), parse_date(params.get("started_before"))
        if started_after is not None:
            qs = qs.filter(created_at__date__gte=started_after)
        if started_before is not None:
            qs = qs.filter(created_at__date__lte=started_before)

        return _apply_ordering(qs, params.get("ordering", "").strip())

    @extend_schema(
        tags=TAG,
        summary="Start an upload",
        description="Checks for duplicate (filename, size), the simultaneous-upload limit and free space in MinIO, then "
        "creates a multipart upload. Next: `parts/` for presigned URLs, PUT the bytes to MinIO, `complete/`.",
        request=StartUploadSerializer,
        responses={
            201: StartUploadResponseSerializer,
            400: VALIDATION,
            401: UNAUTHORIZED,
            409: error("`duplicate_upload`: matches a retained file or unfinished upload by filename and size."),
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


class UploadConfigView(APIView):
    @extend_schema(tags=TAG, summary="Upload configuration", responses={200: ClientConfigSerializer, 401: UNAUTHORIZED})
    def get(self, request):
        return Response(services.client_config())


class UploadDetailView(UploadMutationMixin, APIView):
    @extend_schema(tags=TAG, summary="One upload", responses={200: UploadedFileSerializer, 404: NOT_FOUND})
    def get(self, request, pk):
        upload = get_object_or_404(visible_uploads(request.user).select_related("created_by"), pk=pk)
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
        get_object_or_404(visible_uploads(request.user), pk=pk)
        data = _valid(UpdateUploadSerializer, request)
        upload = services.update_metadata(pk, **data)
        return Response(UploadedFileSerializer(upload).data)

    @extend_schema(
        tags=TAG,
        summary="Delete an unfinished upload",
        description="Only allowed while uploading or paused (before upload finishes). Aborts the MinIO multipart upload and removes the record.",
        responses={
            204: None,
            404: NOT_FOUND,
            409: error("`upload_not_deletable`: only unfinished uploads can be deleted."),
            503: error("`storage_unavailable`: MinIO is not reachable."),
        },
    )
    def delete(self, request, pk):
        get_object_or_404(visible_uploads(request.user), pk=pk)
        services.delete_upload(pk)
        return Response(status=status.HTTP_204_NO_CONTENT)


class UploadPartsView(UploadMutationMixin, APIView):
    """Presigned URLs for a batch of parts; also counts as activity."""

    @extend_schema(
        tags=TAG,
        summary="Presigned URLs for parts",
        request=PartUrlsRequestSerializer,
        responses={200: PartUrlsResponseSerializer, 400: VALIDATION, 404: NOT_FOUND, 409: PAUSED},
    )
    def post(self, request, pk):
        upload = get_object_or_404(visible_uploads(request.user), pk=pk)
        data = _valid(PartUrlsRequestSerializer, request)
        parts = services.part_urls(upload, data["part_numbers"], endpoint=services.browser_minio_endpoint(request))
        return Response({"parts": parts, "expires_in_seconds": services.client_config()["part_url_expiry_seconds"]})


class UploadProgressView(UploadMutationMixin, APIView):
    """Heartbeat with the bytes sent so far (D27)."""

    @extend_schema(
        tags=TAG,
        summary="Progress heartbeat",
        description="Send every `heartbeat_seconds`; uploads without activity for the stall timeout are paused.",
        request=ProgressSerializer,
        responses={200: UploadEnvelopeSerializer, 404: NOT_FOUND, 409: PAUSED},
    )
    def post(self, request, pk):
        upload = get_object_or_404(visible_uploads(request.user), pk=pk)
        data = _valid(ProgressSerializer, request)
        upload = services.report_progress(upload, data["uploaded_bytes"])
        return Response({"upload": UploadedFileSerializer(upload).data})


class UploadResumeView(UploadMutationMixin, APIView):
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
        get_object_or_404(visible_uploads(request.user), pk=pk)
        data = _valid(FileIdentitySerializer, request)
        upload, parts = services.resume_upload(pk, **data)
        return Response(
            {
                "upload": UploadedFileSerializer(upload).data,
                "uploaded_parts": [{"part_number": p.part_number, "size": p.size} for p in parts],
                "client_config": services.client_config(),
            }
        )


class UploadCompleteView(UploadMutationMixin, APIView):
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
        get_object_or_404(visible_uploads(request.user), pk=pk)
        upload = services.complete_upload(pk)
        return Response({"upload": UploadedFileSerializer(upload).data})


class StatsView(APIView):
    """GET /api/stats/ — summary cards (FR9). A MinIO outage only empties the storage card."""

    @extend_schema(tags=["dashboard"], summary="Summary cards", responses={200: StatsSerializer, 401: UNAUTHORIZED})
    def get(self, request):
        return Response(collect_stats(request.user))


class RefreshReaderStatusView(APIView):
    @extend_schema(
        tags=TAG,
        summary="Refresh Reader progress when opening upload history",
        description="Checks the Reader immediately for a visible reading file, regardless of the scheduled "
        "interval. Regular users can refresh their own file; administrators can refresh any reading file. "
        "Reader failures preserve progress and store the existing warning. No call if no visible file is reading.",
        request=None,
        responses={200: ReaderRefreshSerializer, 401: UNAUTHORIZED},
    )
    def post(self, request):
        result = reader_services.check_reading_file(trigger="page_refresh", user=request.user)
        return Response({"result": result}, headers={"Cache-Control": "no-store"})
