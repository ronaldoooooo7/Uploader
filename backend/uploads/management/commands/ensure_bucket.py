from django.core.management.base import BaseCommand, CommandError

from uploads.storage import StorageError, get_storage


class Command(BaseCommand):
    help = "Create the MinIO bucket (MINIO_BUCKET) if it does not exist."

    def handle(self, *args, **options):
        storage = get_storage()
        try:
            created = storage.ensure_bucket()
        except StorageError as exc:
            raise CommandError(f"Could not prepare bucket '{storage.bucket}': {exc}") from exc
        self.stdout.write(f"Bucket '{storage.bucket}' {'created' if created else 'already exists'}.")
