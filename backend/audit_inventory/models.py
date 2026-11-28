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
    suffix = models.CharField(max_length=64, blank=True)
    discovered_at = models.DateTimeField(null=True)
    technologies = models.JSONField(default=list)


class Subdomain(models.Model):
    target = models.ForeignKey(Target, related_name="subdomains", on_delete=models.CASCADE)
    hostname = models.CharField(max_length=253, unique=True)
    technologies = models.JSONField(default=list)
    technology = models.CharField(max_length=128, blank=True)


class LoginPage(models.Model):
    subdomain = models.ForeignKey(Subdomain, related_name="login_pages", on_delete=models.CASCADE)
    url = models.URLField(max_length=2048, unique=True)
    sensitivity = models.CharField(max_length=12, choices=[
        ("low", "Low"), ("medium", "Medium"), ("high", "High"), ("not_detected", "Not detected"),
    ], default="medium")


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
    screenshots = models.JSONField(default=list)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(total__gte=models.F("valid") + models.F("invalid")), name="audit_checked_within_total"),
        ]

    @property
    def checked(self):
        return self.valid + self.invalid


class SubdomainComment(models.Model):
    subdomain = models.ForeignKey(Subdomain, related_name="comments", on_delete=models.CASCADE)
    reference = models.CharField(max_length=64)
    author = models.CharField(max_length=150)
    timestamp = models.DateTimeField()
    text = models.TextField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["subdomain", "reference"], name="unique_audit_subdomain_comment"),
        ]


class SampleRecord(models.Model):
    reference = models.CharField(max_length=64, unique=True)
    login_page = models.ForeignKey(LoginPage, related_name="sample_records", on_delete=models.CASCADE)
    username = models.CharField(max_length=255)
    sample_password = models.CharField(max_length=255)
    status = models.CharField(max_length=8, choices=[
        ("untried", "Untried"), ("valid", "Valid"), ("invalid", "Invalid"),
    ], db_index=True)
    discovered_at = models.DateTimeField()
    validated_at = models.DateTimeField(null=True)


class SampleCredentialReveal(models.Model):
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    actor_name = models.CharField(max_length=150)
    timestamp = models.DateTimeField(auto_now_add=True)
    sample_id = models.CharField(max_length=64)
    target = models.CharField(max_length=253)
    login_page = models.CharField(max_length=2048)
    record_count = models.PositiveSmallIntegerField(default=1, editable=False)
