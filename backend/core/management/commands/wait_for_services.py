import time

import urllib3
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection


class Command(BaseCommand):
    help = "Wait until PostgreSQL and MinIO answer (used by the Docker entrypoint)."

    def add_arguments(self, parser):
        parser.add_argument("--timeout", type=int, default=180, help="Seconds to wait in total.")
        parser.add_argument("--skip-minio", action="store_true")

    def handle(self, *args, timeout, skip_minio, **options):
        deadline = time.monotonic() + timeout
        self._wait("PostgreSQL", self._db_ready, deadline)
        if not skip_minio:
            self._wait("MinIO", self._minio_ready, deadline)

    def _wait(self, name, check, deadline):
        last_error = None
        while time.monotonic() < deadline:
            try:
                if check():
                    self.stdout.write(f"{name} is ready.")
                    return
            except Exception as exc:  # noqa: BLE001 - any failure means "not ready yet"
                last_error = exc
            time.sleep(2)
        raise CommandError(f"{name} did not become ready in time. Last error: {last_error}")

    @staticmethod
    def _db_ready():
        try:
            connection.ensure_connection()
            return True
        finally:
            connection.close()

    @staticmethod
    def _minio_ready():
        url = settings.MINIO["ENDPOINT"].rstrip("/") + "/minio/health/live"
        response = urllib3.request("GET", url, timeout=urllib3.Timeout(connect=3, read=3), retries=False)
        return response.status == 200
