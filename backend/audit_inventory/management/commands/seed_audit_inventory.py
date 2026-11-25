from datetime import UTC, datetime, timedelta

from django.core.management.base import BaseCommand
from django.db import transaction

from audit_inventory.models import AuditOutcome, LoginPage, Subdomain, Target


class Command(BaseCommand):
    help = "Create deterministic sample inventory and reporting rows under reserved .example domains."

    @transaction.atomic
    def handle(self, *args, **options):
        for index, stage in enumerate(("queued", "running", "done")):
            name = ("north", "east", "west")[index]
            domain = f"{name}.example"
            target, _ = Target.objects.get_or_create(domain=domain, defaults={
                "company": name.title(), "business": "Sample services", "nationality": "US",
                "language": "English", "enriched": True, "technologies_by_category": {"Web server": ["nginx"]},
            })
            sub, _ = Subdomain.objects.get_or_create(target=target, hostname=f"portal.{domain}")
            page, _ = LoginPage.objects.get_or_create(subdomain=sub, url=f"https://{sub.hostname}/login",
                                                      defaults={"sensitivity": ("low", "medium", "high")[index]})
            created = datetime(2026, 11, 1 + index, tzinfo=UTC)
            AuditOutcome.objects.get_or_create(reference=f"SAMPLE-AUD-{index + 1}", login_page=page, defaults={
                "created_at": created, "started_at": created + timedelta(hours=1) if index else None,
                "ended_at": created + timedelta(hours=2) if stage == "done" else None,
                "stage": stage, "total": 10, "valid": index, "invalid": 4 * index,
            })
