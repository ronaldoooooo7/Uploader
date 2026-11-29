import uuid

from django.conf import settings
from django.contrib.postgres.fields import ArrayField
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q
from django.utils import timezone

PRIORITY_MIN = 0
PRIORITY_MAX = 10  # 10 = highest, read first (D22)


class UploadState(models.TextChoices):
    UPLOADING = "uploading", "Uploading"  # multipart in progress, holds a slot
    PAUSED = "paused", "Paused"  # no activity for the stall timeout; slot freed; resumable
    QUEUED = "queued", "Uploaded"  # complete, waiting for the reader
    READING = "reading", "Reading"  # handed to the reader (Phase 2)
    READ_DONE = "read_done", "Read done"  # reader finished (Phase 2)
    EXPIRED = "expired", "Expired"  # unfinished and inactive too long; multipart aborted


UNFINISHED_STATES = (UploadState.UPLOADING, UploadState.PAUSED)
EDITABLE_STATES = (UploadState.UPLOADING, UploadState.PAUSED, UploadState.QUEUED)  # D6


class UploadedFile(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    # metadata
    display_name = models.CharField(max_length=255)
    original_filename = models.CharField(max_length=255)
    content_type = models.CharField(max_length=255, default="application/octet-stream")
    size_bytes = models.BigIntegerField()
    sha256 = models.CharField(max_length=64, null=True, editable=False)
    client_last_modified = models.BigIntegerField(help_text="Browser File.lastModified (ms); used to match resumes.")
    tags = ArrayField(models.CharField(max_length=100), default=list, blank=True)
    priority = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(PRIORITY_MIN), MaxValueValidator(PRIORITY_MAX)]
    )

    # storage
    bucket = models.CharField(max_length=63)
    object_key = models.CharField(max_length=1024)
    cleanup_pending = models.BooleanField(default=False)
    s3_upload_id = models.CharField(max_length=1024, blank=True, default="")
    part_size = models.BigIntegerField()
    total_parts = models.PositiveIntegerField()

    # upload progress
    state = models.CharField(max_length=16, choices=UploadState.choices, default=UploadState.UPLOADING)
    uploaded_bytes = models.BigIntegerField(default=0)
    upload_speed_bps = models.FloatField(null=True, blank=True)
    last_activity_at = models.DateTimeField(default=timezone.now)
    last_progress_at = models.DateTimeField(null=True, blank=True)
    uploaded_at = models.DateTimeField(null=True, blank=True, help_text="When the upload completed.")
    expired_at = models.DateTimeField(null=True, blank=True)

    # reading (Phase 2)
    reading_started_at = models.DateTimeField(null=True, blank=True)
    read_finished_at = models.DateTimeField(null=True, blank=True)
    reader_status_at = models.DateTimeField(null=True, blank=True, help_text="Last status received for this file.")
    reader_checked_at = models.DateTimeField(null=True, blank=True, help_text="Last call to the reader status API.")
    reader_error = models.CharField(max_length=500, blank=True, default="", help_text="Last status API problem (D25).")
    lines_read = models.BigIntegerField(null=True, blank=True)
    lines_accepted = models.BigIntegerField(null=True, blank=True)
    requeue_count = models.PositiveIntegerField(default=0)

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="uploads"
    )
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            # read queue order: priority 10 first (D22), then earliest upload start (D29)
            models.Index(fields=["state", "-priority", "created_at"], name="upload_read_queue_idx"),
            models.Index(fields=["state", "last_activity_at"], name="upload_activity_idx"),
            models.Index(fields=["-created_at"], name="upload_created_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["sha256"],
                condition=Q(sha256__isnull=False) & ~Q(state=UploadState.EXPIRED),
                name="upload_unique_live_sha256",
            ),
            models.CheckConstraint(
                condition=Q(priority__gte=PRIORITY_MIN) & Q(priority__lte=PRIORITY_MAX),
                name="upload_priority_range",
            ),
            models.CheckConstraint(condition=Q(size_bytes__gte=1), name="upload_size_positive"),
            # One reader (D7): at most one file can be "reading" at any time.
            models.UniqueConstraint(
                fields=["state"], condition=Q(state=UploadState.READING), name="upload_single_reading"
            ),
        ]

    def __str__(self):
        return f"{self.display_name} ({self.state})"

    @property
    def is_editable(self):
        return self.state in EDITABLE_STATES

    @property
    def remaining_bytes(self):
        return max(self.size_bytes - self.uploaded_bytes, 0)

    @property
    def progress_percent(self):
        return round(min(self.uploaded_bytes, self.size_bytes) * 100 / self.size_bytes, 2)

    def expected_part_size(self, part_number):
        if part_number < self.total_parts:
            return self.part_size
        return self.size_bytes - self.part_size * (self.total_parts - 1)
