"""Advance seeded simulation rows through the periodic worker."""

from collections import Counter
from random import Random

from django.conf import settings
from django.db import transaction
from django.db.models import Exists, OuterRef
from django.utils import timezone

from .models import AuditOutcome, SampleRecord


@transaction.atomic
def advance_sample_outcomes():
    if settings.CREDENTIAL_DATA_SOURCE != "sample" or not settings.AUDIT_SAMPLE_PROGRESS:
        return
    # Lock the finite set in a single stable order so workers cannot double-process it.
    jobs = list(AuditOutcome.objects.select_for_update().filter(
        Exists(SampleRecord.objects.filter(login_page_id=OuterRef("login_page_id"))),
        reference__startswith="AUD-",
    ).exclude(stage="done").order_by("pk").only(
        "pk", "reference", "login_page_id", "stage", "priority", "created_at", "started_at", "ended_at",
        "screenshots", "valid", "invalid", "total",
    ))
    now = timezone.now()
    for job in jobs:
        if job.stage != "running":
            continue
        records = SampleRecord.objects.filter(login_page_id=job.login_page_id)
        pending = list(records.filter(status="untried").order_by("reference")[:2])
        for record in pending:
            record.status = "valid" if Random(record.reference).random() < 0.25 else "invalid"
            record.validated_at = now
            if record.status == "valid" and len(job.screenshots) < 3:
                job.screenshots.append({
                    "id": "SIM-" + record.reference, "username": record.username, "capturedAt": now.isoformat(),
                })
        SampleRecord.objects.bulk_update(pending, ["status", "validated_at"])
        counts = Counter(records.values_list("status", flat=True))
        job.valid, job.invalid, job.total = counts["valid"], counts["invalid"], counts.total()
        if not counts["untried"]:
            job.stage, job.ended_at = "done", now
        job.save(update_fields=["valid", "invalid", "total", "stage", "ended_at", "screenshots"])
    if sum(job.stage == "running" for job in jobs) < 5:
        candidate = min((job for job in jobs if job.stage == "queued"),
                        key=lambda job: (-job.priority, job.created_at, job.pk), default=None)
        if candidate:
            candidate.stage, candidate.started_at = "running", now
            candidate.save(update_fields=["stage", "started_at"])
