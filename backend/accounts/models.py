from django.conf import settings
from django.db import models


class AccountSecurity(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, primary_key=True)
    force_password_change = models.BooleanField(default=False)
    session_version = models.PositiveBigIntegerField(default=0)


class LoginAttempt(models.Model):
    username = models.CharField(max_length=150, primary_key=True)
    failures = models.PositiveSmallIntegerField(default=0)
    locked_until = models.DateTimeField(null=True)
