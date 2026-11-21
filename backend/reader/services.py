"""Read queue for the single reader (D7, D9, D10, D22–D25, D29, D30).

HTTP calls to the reader happen outside database transactions; results are applied under a
PostgreSQL advisory lock after re-checking that the file is still being read.
"""

import logging
from datetime import timedelta

from django.conf import settings
from django.db import connection, transaction
from django.utils import timezone

from uploads.models import UploadedFile, UploadState
from uploads.storage import get_storage

from . import client
from .client import ReaderStatusError

logger = logging.getLogger(__name__)

READER_LOCK_ID = 7_420_002


def _lock():
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(%s)", [READER_LOCK_ID])


def current_reading():
    return UploadedFile.objects.filter(state=UploadState.READING).first()


def apply_status(file_id, outcome, now):
    """Apply one status-API outcome (a parsed response, or ReaderStatusError) to the reading file.

    Returns "reading", "done", "requeued", "error", or None when the file is no longer reading.
    """
    with transaction.atomic():
        _lock()
        upload = UploadedFile.objects.select_for_update().filter(pk=file_id, state=UploadState.READING).first()
        if upload is None:
            return None
        upload.reader_checked_at = now

        if isinstance(outcome, ReaderStatusError):  # D25: change nothing else, keep a warning
            upload.reader_error = str(outcome)[:500]
            upload.save(update_fields=["reader_checked_at", "reader_error", "updated_at"])
            logger.warning("Reader status for %s not available: %s", file_id, outcome)
            return "error"

        upload.reader_error = ""
        status = outcome.get(upload.object_key) or outcome.get(str(upload.pk))
        if status is None:  # FR15 / D24: the reader dropped the file -> back to the queue
            upload.state = UploadState.QUEUED
            upload.requeue_count += 1
            upload.reading_started_at = None
            upload.reader_status_at = None
            upload.lines_read = None
            upload.lines_accepted = None
            upload.save()
            logger.warning("File %s is missing from the reader status; requeued (%s).", file_id, upload.requeue_count)
            return "requeued"

        upload.lines_read = status.lines_read
        upload.lines_accepted = status.lines_accepted
        upload.reader_status_at = now
        if status.state == "done":  # FR14
            upload.state = UploadState.READ_DONE
            upload.read_finished_at = now
        upload.save()
        return "done" if status.state == "done" else "reading"


def check_reading_file(now=None, *, trigger="manual", user=None):
    """Ask the reader about the file being read and apply the answer. No call if nothing is reading."""
    reading = current_reading()
    if reading is None:
        return None
    if user is not None and not user.is_superuser and reading.created_by_id != user.pk:
        return None
    logger.info("Reader status check started (trigger=%s, file=%s).", trigger, reading.pk)
    try:
        outcome = client.fetch_status([reading.object_key])
    except ReaderStatusError as exc:
        outcome = exc
    result = apply_status(reading.pk, outcome, now or timezone.now())
    logger.info("Reader status check finished (trigger=%s, file=%s, result=%s).", trigger, reading.pk, result)
    return result


def poll_reader(now=None):
    """Worker job (D10): check every READER_STATUS_POLL_INTERVAL_MINUTES while a file is reading."""
    now = now or timezone.now()
    reading = current_reading()
    if reading is None:
        logger.debug("Reader poll skipped: no file is reading.")
        return None
    last = reading.reader_checked_at or reading.reading_started_at
    if last and now - last < timedelta(minutes=settings.READER["POLL_INTERVAL_MINUTES"]):
        logger.debug("Reader poll waiting until %s.", last + timedelta(minutes=settings.READER["POLL_INTERVAL_MINUTES"]))
        return None
    return check_reading_file(now, trigger="scheduled")


def next_file():
    """`new_file`: returns (handed_out, None), (None, still_reading) or (None, None) when the queue is empty."""
    now = timezone.now()
    check_reading_file(now, trigger="new_file")  # D30: notice a finished / dropped file right away
    with transaction.atomic():
        _lock()
        reading = current_reading()
        if reading is not None:
            return None, reading
        upload = (
            UploadedFile.objects.select_for_update()
            .filter(state=UploadState.QUEUED)
            .order_by("-priority", "created_at")  # D22, D29
            .first()
        )
        if upload is None:
            return None, None
        upload.state = UploadState.READING
        upload.reading_started_at = now
        upload.read_finished_at = None
        upload.reader_status_at = None
        upload.reader_checked_at = None
        upload.reader_error = ""
        upload.lines_read = None
        upload.lines_accepted = None
        upload.save()
        return upload, None


def file_payload(upload):
    """What the reader receives about a file (agent_docs/PROJECT.md §4.1)."""
    now = timezone.now()
    hours = settings.READER["DOWNLOAD_URL_EXPIRY_HOURS"]
    return {
        "file_id": upload.object_key,
        "bucket": upload.bucket,
        "object_key": upload.object_key,
        "download_url": get_storage().presign_get(upload.object_key, timedelta(hours=hours)),
        "download_url_expires_at": now + timedelta(hours=hours),
        "size_bytes": upload.size_bytes,
        "display_name": upload.display_name,
        "original_filename": upload.original_filename,
        "content_type": upload.content_type,
        "tags": upload.tags,
        "priority": upload.priority,
        "upload_started_at": upload.created_at,
        "uploaded_at": upload.uploaded_at,
        "reading_started_at": upload.reading_started_at,
    }
