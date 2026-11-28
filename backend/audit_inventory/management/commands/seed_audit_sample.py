import json
from collections import Counter
from pathlib import Path

from django.core.management.base import BaseCommand
from django.db import transaction

from audit_inventory.models import AuditOutcome, LoginPage, SampleRecord, Subdomain, SubdomainComment, Target


class Command(BaseCommand):
    help = "Load the deterministic synthetic audit console fixture into PostgreSQL."

    @transaction.atomic
    def handle(self, *args, **options):
        path = Path(__file__).resolve().parents[2] / "reference_seed.json"
        fixture = json.loads(path.read_text(encoding="utf-8"))
        pages = {}
        subdomains = {}
        for item in fixture["targets"]:
            target, _ = Target.objects.get_or_create(domain=item["domain"], defaults={
                "suffix": item["suffix"], "enriched": item["enriched"],
                "business": item["business"] or "", "company": item["company"] or "",
                "nationality": item["nationality"] or "", "language": item["language"] or "",
                "discovered_at": item["discoveredAt"], "technologies": item["technologies"],
                "technologies_by_category": item["technologiesByCategory"],
            })
            for item_subdomain in item["subdomains"]:
                hostname = item_subdomain["subdomain"]
                subdomain, _ = Subdomain.objects.get_or_create(hostname=hostname, target=target, defaults={
                    "technologies": item_subdomain["technologies"],
                    "technology": item_subdomain.get("technology", ""),
                })
                subdomains[f"{target.domain}::{hostname}"] = subdomain
                if url := item_subdomain["loginPage"]:
                    page, _ = LoginPage.objects.get_or_create(url=url, subdomain=subdomain, defaults={
                        "sensitivity": (item_subdomain["sensitivity"] or "Not detected").lower().replace(" ", "_"),
                    })
                    pages[target.domain, url] = page

        counts = Counter()
        records = []
        for row in fixture["records"]:
            key = (row["target"], row["url"])
            counts[key, row["status"]] += 1
            records.append(SampleRecord(
                reference=row["id"], login_page=pages[key], username=row["username"],
                sample_password=f"sample-{row['id']}", status=row["status"],
                discovered_at=row["discoveredAt"], validated_at=row["validatedAt"],
            ))
        SampleRecord.objects.bulk_create(records, batch_size=200, ignore_conflicts=True)

        for item in fixture["audits"]:
            key = (item["target"], item["loginPage"])
            valid, invalid, untried = (counts[key, status] for status in ("valid", "invalid", "untried"))
            AuditOutcome.objects.get_or_create(reference=item["id"], login_page=pages[key], defaults={
                "stage": item["stage"], "priority": item["priority"],
                "total": valid + invalid + untried, "valid": valid, "invalid": invalid,
                "created_at": item["createdAt"], "started_at": item["startedAt"],
                "ended_at": item["endedAt"], "screenshots": item["screenshots"],
            })
        for key, comments in fixture["comments"].items():
            for item in comments:
                SubdomainComment.objects.get_or_create(subdomain=subdomains[key], reference=item["id"], defaults={
                    "author": item["author"], "timestamp": item["timestamp"], "text": item["text"],
                })
        self.stdout.write(self.style.SUCCESS("Audit sample data loaded."))
