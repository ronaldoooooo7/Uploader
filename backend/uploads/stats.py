"""Numbers for the summary cards on the Upload History page (FR9, D12, D33)."""

import logging

from django.conf import settings
from django.core.cache import cache
from django.db.models import Count, F, Q, Sum
from django.utils import timezone

from .models import UNFINISHED_STATES, UploadedFile, UploadState
from .storage import StorageError, get_storage

logger = logging.getLogger(__name__)

STORED_STATES = (UploadState.QUEUED, UploadState.READING, UploadState.READ_DONE)
READ_STATES = (UploadState.READING, UploadState.READ_DONE)
CAPACITY_CACHE_KEY = "stats:minio-capacity"


def _capacity():
    """MinIO capacity, cached for STATS_STORAGE_CACHE_SECONDS. Returns (dict | None, error text)."""
    cached = cache.get(CAPACITY_CACHE_KEY)
    if cached is not None:
        return (None, cached["error"]) if "error" in cached else (cached, "")
    try:
        capacity = get_storage().capacity()
    except StorageError as exc:
        logger.warning("Storage capacity not available: %s", exc)
        reason = str(exc).split(":", 1)[0][:60]  # e.g. "MaxRetryError" / "S3Error" - no secrets
        error = f"The file storage is not reachable right now ({reason})." if reason else (
            "The file storage is not reachable right now."
        )
        if settings.STATS_STORAGE_CACHE_SECONDS > 0:  # do not ask a dead MinIO on every refresh,
            # but retry soon: a failure is kept for at most 10 s
            cache.set(CAPACITY_CACHE_KEY, {"error": error}, min(settings.STATS_STORAGE_CACHE_SECONDS, 10))
        return None, error
    used = capacity.total_bytes - capacity.free_bytes
    data = {
        "total_bytes": capacity.total_bytes,
        "free_bytes": capacity.free_bytes,
        "used_bytes": used,
        "used_percent": round(used * 100 / capacity.total_bytes, 1) if capacity.total_bytes else None,
    }
    if settings.STATS_STORAGE_CACHE_SECONDS > 0:
        cache.set(CAPACITY_CACHE_KEY, data, settings.STATS_STORAGE_CACHE_SECONDS)
    return data, ""


def collect_stats(user=None):
    queryset = UploadedFile.objects.all()
    if user is not None and not user.is_superuser:
        queryset = queryset.filter(created_by=user)
    agg = queryset.aggregate(
        total=Count("pk"),
        uploading=Count("pk", filter=Q(state=UploadState.UPLOADING)),
        paused=Count("pk", filter=Q(state=UploadState.PAUSED)),
        queued=Count("pk", filter=Q(state=UploadState.QUEUED)),
        reading=Count("pk", filter=Q(state=UploadState.READING)),
        read_done=Count("pk", filter=Q(state=UploadState.READ_DONE)),
        expired=Count("pk", filter=Q(state=UploadState.EXPIRED)),
        stored_files=Count("pk", filter=Q(state__in=STORED_STATES)),
        stored_bytes=Sum("size_bytes", filter=Q(state__in=STORED_STATES)),
        pending_bytes=Sum(F("size_bytes") - F("uploaded_bytes"), filter=Q(state__in=UNFINISHED_STATES)),
        lines_read=Sum("lines_read", filter=Q(state__in=READ_STATES)),
        lines_accepted=Sum("lines_accepted", filter=Q(state__in=READ_STATES)),
    )
    current = queryset.filter(state=UploadState.READING).first()
    storage, storage_error = _capacity()
    return {
        "files": {
            key: agg[key] for key in ("total", "uploading", "paused", "queued", "reading", "read_done", "expired")
        },
        "stored": {"files": agg["stored_files"], "bytes": agg["stored_bytes"] or 0},
        "uploads": {
            "slots_max": settings.UPLOADS["MAX_CONCURRENT"],
            "slots_in_use": agg["uploading"],
            "pending_bytes": max(agg["pending_bytes"] or 0, 0),
        },
        "reading": {
            "lines_read": agg["lines_read"] or 0,
            "lines_accepted": agg["lines_accepted"] or 0,
            "current": None
            if current is None
            else {
                "id": str(current.pk),
                "display_name": current.display_name,
                "lines_read": current.lines_read,
                "lines_accepted": current.lines_accepted,
                "reading_started_at": current.reading_started_at,
                "reader_status_at": current.reader_status_at,
                "reader_error": current.reader_error,
            },
        },
        "storage": storage,
        "storage_error": storage_error,
        "generated_at": timezone.now(),
    }
