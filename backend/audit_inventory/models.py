from django.conf import settings
from django.db import models


class Target(models.Model):
    domain = models.CharField(max_length=253, unique=True)
    enriched = models.BooleanField(default=False)
    business = models.CharField(max_length=128, blank=True)
    company = models.CharField(max_length=255, blank=True)
    nationality = models.CharField(max_length=64, blank=True)
    language = models.CharField(max_length=64, blank=True)
    technologies_by_category = models.JSONField(default=dict)


class Subdomain(models.Model):
    target = models.ForeignKey(Target, related_name="subdomains", on_delete=models.CASCADE)
    hostname = models.CharField(max_length=253, unique=True)


class LoginPage(models.Model):
    subdomain = models.ForeignKey(Subdomain, related_name="login_pages", on_delete=models.CASCADE)
    url = models.URLField(max_length=2048, unique=True)
    sensitivity = models.CharField(max_length=6, choices=[(s, s.title()) for s in ("low", "medium", "high")], default="medium")


class AuditOutcome(models.Model):
    login_page = models.ForeignKey(LoginPage, related_name="outcomes", on_delete=models.CASCADE)
    reference = models.CharField(max_length=64, unique=True)
    stage = models.CharField(max_length=8, choices=[(s, s.title()) for s in ("queued", "running", "done")])
    priority = models.PositiveSmallIntegerField(default=5)
    total = models.PositiveIntegerField(default=0)
    valid = models.PositiveIntegerField(default=0)
    invalid = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField()
    started_at = models.DateTimeField(null=True, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(total__gte=models.F("valid") + models.F("invalid")), name="audit_checked_within_total"),
        ]

    @property
    def checked(self):
        return self.valid + self.invalid


class SampleCredentialReveal(models.Model):
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    actor_name = models.CharField(max_length=150)
    timestamp = models.DateTimeField(auto_now_add=True)
    sample_id = models.CharField(max_length=64)
    target = models.CharField(max_length=253)
    login_page = models.CharField(max_length=2048)
    record_count = models.PositiveSmallIntegerField(default=1, editable=False)
