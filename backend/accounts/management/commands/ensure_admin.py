from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Create the first admin from ADMIN_USERNAME / ADMIN_PASSWORD if it does not exist yet."

    def handle(self, *args, **options):
        username = settings.ADMIN_USERNAME
        password = settings.ADMIN_PASSWORD
        User = get_user_model()
        if User.objects.filter(username=username).exists():
            # Never overwrite: the password may have been changed in Django admin.
            self.stdout.write(f"Admin user '{username}' already exists; left unchanged.")
            return
        if not password:
            raise CommandError("ADMIN_PASSWORD is empty; cannot create the first admin user.")
        User.objects.create_superuser(username=username, email=settings.ADMIN_EMAIL, password=password)
        self.stdout.write(f"Admin user '{username}' created.")
