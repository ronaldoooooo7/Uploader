import platform
import sys
from importlib import metadata

import django
from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import connection

PACKAGES = ["Django", "djangorestframework", "djangorestframework-simplejwt", "psycopg", "minio", "gunicorn"]


class Command(BaseCommand):
    help = "Print versions and non-secret settings (saved as test_results/environment.txt)."

    def handle(self, *args, **options):
        out = self.stdout.write
        out(f"python: {sys.version.split()[0]} ({platform.platform()})")
        out(f"django: {django.get_version()}")
        for name in PACKAGES:
            try:
                out(f"package {name}: {metadata.version(name)}")
            except metadata.PackageNotFoundError:
                out(f"package {name}: not installed")
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT version()")
                out(f"postgres: {cursor.fetchone()[0]}")
                cursor.execute("SHOW shared_buffers")
                out(f"postgres shared_buffers: {cursor.fetchone()[0]}")
                cursor.execute("SHOW max_connections")
                out(f"postgres max_connections: {cursor.fetchone()[0]}")
        except Exception as exc:  # noqa: BLE001 - report, do not fail
            out(f"postgres: ERROR {exc}")
        try:
            from uploads.storage import get_storage

            storage = get_storage()
            info = storage.server_info()
            versions = sorted({s.get("version", "?") for s in info.get("servers") or []})
            out(f"minio: {', '.join(versions)} mode={info.get('mode')}")
            capacity = storage.capacity()
            out(f"minio capacity: total={capacity.total_bytes} free={capacity.free_bytes}")
        except Exception as exc:  # noqa: BLE001
            out(f"minio: ERROR {exc}")
        safe = {k: v for k, v in settings.UPLOADS.items()}
        out(f"uploads settings: {safe}")
        out(f"minio endpoint: {settings.MINIO['ENDPOINT']} public: {settings.MINIO['PUBLIC_ENDPOINT']}")
