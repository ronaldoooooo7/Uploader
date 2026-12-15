"""Upload business logic. Views stay thin; the worker calls the periodic jobs here."""

import logging
import uuid
from datetime import timedelta

from django.conf import settings
from django.db import connection, transaction
from django.db.models import F, Sum
from django.http import Http404
from django.http.request import split_domain_port
from django.utils import timezone

from . import errors
from .models import UNFINISHED_STATES, UploadedFile, UploadState
from .storage import StorageError, UploadGone, get_storage

logger = logging.getLogger(__name__)

MIB = 1024 * 1024
S3_MAX_PARTS = 10_000
S3_MIN_PART = 5 * MIB
S3_MAX_PART = 5 * 1024 * MIB
SLOT_LOCK_ID = 7_420_001  # pg_advisory_xact_lock key that serializes slot allocation (D2)
SPEED_SMOOTHING = 0.3


def _cfg(name):
    return settings.UPLOADS[name]


# --------------------------------------------------------------------- helpers
def plan_parts(size_bytes, min_part_mb=None):
    """Part size and count for a file: >= configured minimum, at most 10 000 parts (D4)."""
    base = max(S3_MIN_PART, (min_part_mb or _cfg("PART_SIZE_MB")) * MIB)
    needed = -(-size_bytes // S3_MAX_PARTS)
    part_size = max(base, -(-needed // MIB) * MIB)
    if part_size > S3_MAX_PART:
        raise errors.FileTooLarge(extra={"max_bytes": S3_MAX_PART * S3_MAX_PARTS})
    total_parts = max(1, -(-size_bytes // part_size))
    return part_size, total_parts


def build_object_key(file_id, filename, now):
    name = filename.replace("\\", "/").split("/")[-1].strip()
    name = "".join(ch for ch in name if ch.isprintable()) or "file"
    return f"{now:%Y/%m/%d}/{file_id}/{name}"


def _lock_slots():
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(%s)", [SLOT_LOCK_ID])


def _storage_call(fn, *args):
    try:
        return fn(*args)
    except UploadGone:
        raise
    except StorageError as exc:
        logger.warning("Storage call %s failed: %s", getattr(fn, "__name__", fn), exc)
        raise errors.StorageUnavailable() from exc


def _ensure_free_slot(now):
    mark_stalled(now)
    active = UploadedFile.objects.filter(state=UploadState.UPLOADING).count()
    limit = _cfg("MAX_CONCURRENT")
    if active >= limit:
        raise errors.UploadSlotsFull(extra={"max_concurrent_uploads": limit, "active_uploads": active})


def reserved_bytes(exclude_id=None):
    """Bytes still to arrive for unfinished uploads; their space is promised already (D5)."""
    qs = UploadedFile.objects.filter(state__in=UNFINISHED_STATES)
    if exclude_id is not None:
        qs = qs.exclude(pk=exclude_id)
    total = qs.aggregate(total=Sum(F("size_bytes") - F("uploaded_bytes")))["total"]
    return max(int(total or 0), 0)


def check_free_space(needed_bytes, exclude_id=None):
    if not _cfg("STORAGE_CHECK_ENABLED"):
        return
    capacity = _storage_call(get_storage().capacity)
    margin = capacity.total_bytes * _cfg("STORAGE_SAFETY_MARGIN_PERCENT") / 100
    available = capacity.free_bytes - reserved_bytes(exclude_id) - margin
    if needed_bytes > available:
        raise errors.InsufficientStorage(
            extra={"required_bytes": needed_bytes, "available_bytes": max(int(available), 0)}
        )


def allowed_extensions():
    """Accepted extensions (no dot, lowercase), or None when any file type is allowed."""
    allowed = [e.lstrip(".").lower() for e in _cfg("ALLOWED_EXTENSIONS")]
    return allowed or None


def check_allowed_extension(filename):
    """Refuse a file whose extension is not in UPLOAD_ALLOWED_EXTENSIONS (empty = allow all)."""
    allowed = allowed_extensions()
    if allowed is None:
        return
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in allowed:
        raise errors.FileTypeNotAllowed(extra={"allowed": allowed})


def client_config():
    return {
        "heartbeat_seconds": _cfg("HEARTBEAT_SECONDS"),
        "part_url_expiry_seconds": _cfg("PART_URL_EXPIRY_MINUTES") * 60,
        "max_part_urls_per_request": _cfg("MAX_PART_URLS_PER_REQUEST"),
        "allowed_extensions": allowed_extensions(),
    }


# ---------------------------------------------------------------- upload flow
def start_upload(
    user, *, filename, size, last_modified, priority, tags=(), display_name="", content_type=""
):
    check_allowed_extension(filename)
    part_size, total_parts = plan_parts(size)
    now = timezone.now()
    file_id = uuid.uuid4()
    object_key = build_object_key(file_id, filename, now)
    content_type = content_type or "application/octet-stream"
    with transaction.atomic():
        _lock_slots()
        if (
            UploadedFile.objects.exclude(state=UploadState.EXPIRED)
            .filter(original_filename=filename, size_bytes=size)
            .exists()
        ):
            raise errors.DuplicateUpload()
        _ensure_free_slot(now)
        check_free_space(size)
        storage = get_storage()
        upload_id = _storage_call(storage.create_multipart, object_key, content_type)
        try:
            return UploadedFile.objects.create(
                id=file_id,
                display_name=display_name or filename,
                original_filename=filename,
                content_type=content_type,
                size_bytes=size,
                client_last_modified=last_modified,
                tags=list(tags),
                priority=priority,
                bucket=storage.bucket,
                object_key=object_key,
                s3_upload_id=upload_id,
                part_size=part_size,
                total_parts=total_parts,
                state=UploadState.UPLOADING,
                last_activity_at=now,
                last_progress_at=now,
                created_by=user,
                created_at=now,
            )
        except Exception:
            try:
                storage.abort_multipart(object_key, upload_id)
            except StorageError:
                logger.warning("Could not abort orphan multipart upload %s", upload_id)
            raise


def _touch_active(upload, now, **fields):
    """Record activity on an uploading upload; raise if it is not uploading any more."""
    updated = UploadedFile.objects.filter(pk=upload.pk, state=UploadState.UPLOADING).update(
        last_activity_at=now, updated_at=now, **fields
    )
    if updated:
        return
    upload.refresh_from_db(fields=["state"])
    if upload.state == UploadState.PAUSED:
        raise errors.UploadPaused()
    raise errors.UploadNotActive(extra={"state": upload.state})


def browser_minio_endpoint(request):
    """Address the user's BROWSER uses to reach MinIO (D40/D45).

    MINIO_PUBLIC_ENDPOINT wins when set. Otherwise:
    - same-origin mode (D45): the UI's own origin — the web server proxies /<bucket>/ to
      MinIO, so the browser never shows MinIO's address or port;
    - direct mode: the host name the user opened the UI with, on MINIO_API_PORT.
    """
    configured = settings.MINIO["PUBLIC_ENDPOINT"]
    if configured:
        return configured
    if settings.MINIO["SAME_ORIGIN_BROWSER"]:
        return f"{request.scheme}://{request.get_host()}"
    domain, _port = split_domain_port(request.get_host())
    if ":" in domain and not domain.startswith("["):  # bare IPv6 literal
        domain = f"[{domain}]"
    return f"{request.scheme}://{domain}:{settings.MINIO['PUBLIC_PORT']}"


def part_urls(upload, part_numbers, endpoint=None):
    if any(n < 1 or n > upload.total_parts for n in part_numbers) or len(set(part_numbers)) != len(part_numbers):
        raise errors.InvalidPartNumbers(extra={"total_parts": upload.total_parts})
    now = timezone.now()
    _touch_active(upload, now)
    storage = get_storage()
    expires = timedelta(minutes=_cfg("PART_URL_EXPIRY_MINUTES"))
    return [
        {
            "part_number": n,
            "size": upload.expected_part_size(n),
            "url": storage.presign_part(upload.object_key, upload.s3_upload_id, n, expires, endpoint=endpoint),
        }
        for n in sorted(part_numbers)
    ]


def report_progress(upload, uploaded_bytes):
    """Heartbeat from the UI (D27): bytes sent so far, including the part in flight."""
    now = timezone.now()
    uploaded_bytes = min(max(uploaded_bytes, 0), upload.size_bytes)
    speed = upload.upload_speed_bps
    if upload.last_progress_at and uploaded_bytes > upload.uploaded_bytes:
        seconds = (now - upload.last_progress_at).total_seconds()
        if seconds > 0:
            instant = (uploaded_bytes - upload.uploaded_bytes) / seconds
            speed = instant if speed is None else SPEED_SMOOTHING * instant + (1 - SPEED_SMOOTHING) * speed
    _touch_active(upload, now, uploaded_bytes=uploaded_bytes, last_progress_at=now, upload_speed_bps=speed)
    upload.refresh_from_db()
    return upload


def _mark_expired(upload, now):
    upload.state = UploadState.EXPIRED
    upload.expired_at = now
    upload.upload_speed_bps = None
    upload.save(update_fields=["state", "expired_at", "upload_speed_bps", "updated_at"])


def resume_upload(upload_id, *, filename, size, last_modified):
    """Continue an unfinished upload with the same file; returns (upload, parts already stored)."""
    storage = get_storage()
    now = timezone.now()
    expired = False
    with transaction.atomic():
        _lock_slots()
        upload = UploadedFile.objects.select_for_update().get(pk=upload_id)
        if upload.state == UploadState.EXPIRED:
            raise errors.UploadExpired()
        if upload.state not in UNFINISHED_STATES:
            raise errors.UploadNotResumable(extra={"state": upload.state})
        if (upload.original_filename, upload.size_bytes, upload.client_last_modified) != (
            filename,
            size,
            last_modified,
        ):
            raise errors.FileMismatch()
        try:
            parts = _storage_call(storage.list_parts, upload.object_key, upload.s3_upload_id)
        except UploadGone:
            _mark_expired(upload, now)
            expired = True
        if not expired:
            stored = [p for p in parts if p.size == upload.expected_part_size(p.part_number)]
            done_bytes = sum(p.size for p in stored)
            if upload.state == UploadState.PAUSED:
                _ensure_free_slot(now)
                check_free_space(upload.size_bytes - done_bytes, exclude_id=upload.pk)
            upload.state = UploadState.UPLOADING
            upload.uploaded_bytes = done_bytes
            upload.last_activity_at = now
            upload.last_progress_at = now
            upload.upload_speed_bps = None
            upload.save()
    if expired:  # raised outside the transaction so the "expired" state is kept
        raise errors.UploadExpired()
    return upload, stored


def complete_upload(upload_id):
    storage = get_storage()
    now = timezone.now()
    with transaction.atomic():
        upload = UploadedFile.objects.select_for_update().get(pk=upload_id)
        if upload.state in (UploadState.QUEUED, UploadState.READING, UploadState.READ_DONE):
            return upload  # already complete: idempotent
        if upload.state not in UNFINISHED_STATES:
            raise errors.UploadNotActive(extra={"state": upload.state})

        try:
            parts = _storage_call(storage.list_parts, upload.object_key, upload.s3_upload_id)
        except UploadGone:
            parts = None  # maybe a previous complete call succeeded but its response was lost
        if parts is not None:
            by_number = {p.part_number: p for p in parts}
            missing = [
                n
                for n in range(1, upload.total_parts + 1)
                if n not in by_number or by_number[n].size != upload.expected_part_size(n)
            ]
            if missing:
                raise errors.PartsMissing(extra={"missing_count": len(missing), "missing_parts": missing[:100]})
            try:
                _storage_call(
                    storage.complete_multipart,
                    upload.object_key,
                    upload.s3_upload_id,
                    [by_number[n] for n in range(1, upload.total_parts + 1)],
                )
            except UploadGone:
                pass  # completed concurrently; verified below

        size = _storage_call(storage.object_size, upload.object_key)
        if size != upload.size_bytes:
            raise errors.PartsMissing(
                "The upload is no longer in storage. Please upload the file again.",
                extra={"missing_count": upload.total_parts, "missing_parts": []},
            )
        upload.state = UploadState.QUEUED
        upload.uploaded_bytes = size
        upload.uploaded_at = now
        upload.last_activity_at = now
        upload.upload_speed_bps = None
        upload.save()
        return upload


def update_metadata(upload_id, **fields):
    with transaction.atomic():
        upload = UploadedFile.objects.select_for_update().get(pk=upload_id)
        if not upload.is_editable:
            raise errors.NotEditable(extra={"state": upload.state})
        for name, value in fields.items():
            setattr(upload, name, value)
        if "display_name" in fields and not upload.display_name:
            upload.display_name = upload.original_filename
        upload.save()
        return upload


def delete_upload(upload_id):
    """Abort the MinIO multipart upload and delete an unfinished upload row."""
    storage = get_storage()
    with transaction.atomic():
        upload = UploadedFile.objects.select_for_update().filter(pk=upload_id).first()
        if upload is None:
            raise Http404()
        if upload.state not in UNFINISHED_STATES:
            raise errors.UploadNotDeletable(extra={"state": upload.state})
        if upload.s3_upload_id:
            _storage_call(storage.abort_multipart, upload.object_key, upload.s3_upload_id)
        upload.delete()


# -------------------------------------------------------------- periodic jobs
def mark_stalled(now=None):
    """Uploading → paused after the stall timeout without activity (D3). Frees the slot."""
    now = now or timezone.now()
    cutoff = now - timedelta(minutes=_cfg("STALL_TIMEOUT_MINUTES"))
    return UploadedFile.objects.filter(state=UploadState.UPLOADING, last_activity_at__lt=cutoff).update(
        state=UploadState.PAUSED, upload_speed_bps=None, updated_at=now
    )


def expire_inactive(now=None):
    """Unfinished uploads with no activity for UPLOAD_EXPIRY_DAYS → aborted + expired (D3, D26)."""
    now = now or timezone.now()
    cutoff = now - timedelta(days=_cfg("EXPIRY_DAYS"))
    storage = get_storage()
    ids = list(
        UploadedFile.objects.filter(state__in=UNFINISHED_STATES, last_activity_at__lt=cutoff).values_list(
            "pk", flat=True
        )
    )
    expired = 0
    for pk in ids:
        with transaction.atomic():
            upload = (
                UploadedFile.objects.select_for_update(skip_locked=True)
                .filter(pk=pk, state__in=UNFINISHED_STATES, last_activity_at__lt=cutoff)
                .first()
            )
            if upload is None:
                continue
            try:
                storage.abort_multipart(upload.object_key, upload.s3_upload_id)
            except StorageError as exc:
                logger.warning("Could not abort upload %s, will retry: %s", pk, exc)
                continue
            _mark_expired(upload, now)
            expired += 1
    return expired


def cleanup_cancelled_uploads(ids=None):
    pending = UploadedFile.objects.filter(cleanup_pending=True)
    if ids is not None:
        pending = pending.filter(pk__in=ids)
    for upload in pending.iterator():
        try:
            if upload.s3_upload_id:
                get_storage().abort_multipart(upload.object_key, upload.s3_upload_id)
        except StorageError:
            logger.exception("Could not abort cancelled upload %s; will retry", upload.pk)
            continue
        pending.filter(pk=upload.pk).update(cleanup_pending=False, s3_upload_id="")


def cancel_user_uploads(user):
    """Expire unfinished uploads while the caller holds the account lock."""
    active = UploadedFile.objects.filter(created_by=user, state__in=UNFINISHED_STATES)
    ids = list(active.select_for_update().values_list("pk", flat=True))
    if not ids:
        return
    now = timezone.now()
    active.filter(pk__in=ids).update(state=UploadState.EXPIRED, cleanup_pending=True, expired_at=now,
                                    upload_speed_bps=None, updated_at=now)
    transaction.on_commit(lambda: cleanup_cancelled_uploads(ids), robust=True)


def run_periodic_jobs(now=None):
    cleanup_cancelled_uploads()
    return {"stalled": mark_stalled(now), "expired": expire_inactive(now)}
