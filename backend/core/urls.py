from django.urls import path

from . import audit_views
from audit_inventory.views import (
    ConsoleOutcomeList, ConsoleSnapshot, ConsoleTargetList, CredentialRecords, MetadataSummary, OutcomeList,
    SubdomainComments, TargetList,
    TargetProfileView,
)

from .views import HealthView

urlpatterns = [
    path("targets/", TargetList.as_view(), name="target-list"),
    path("audit/console/", ConsoleSnapshot.as_view(), name="audit-console"),
    path("audit/records/", CredentialRecords.as_view(), name="audit-records"),
    path("audit/metadata-summary/", MetadataSummary.as_view(), name="audit-metadata-summary"),
    path("audit/targets/", ConsoleTargetList.as_view(), name="audit-console-targets"),
    path("audit/jobs/", ConsoleOutcomeList.as_view(), name="audit-console-jobs"),
    path("audit/targets/<str:domain>/", TargetProfileView.as_view(), name="audit-target-profile"),
    path("audit/subdomains/<str:hostname>/comments/", SubdomainComments.as_view(), name="audit-subdomain-comments"),
    path("audit/targets/<str:target_id>/enrichment/", audit_views.edit_enrichment, name="audit-enrichment-edit"),
    path("audit/subdomains/<str:hostname>/login-page/", audit_views.edit_inventory, name="audit-url-edit"),
    path("audit/subdomains/<str:hostname>/technologies/", audit_views.edit_inventory, name="audit-tech-edit"),
    path("audit/outcomes/", OutcomeList.as_view(), name="audit-outcomes"),
    path("health/", HealthView.as_view(), name="health"),
    path("audit/queue/", audit_views.submit_audit, name="audit-queue-submit"),
    path("audit/sample/queue/", audit_views.submit_audit, name="sample-audit-queue"),
    path("audit/sample/targets/<str:target_id>/comments/", audit_views.add_comment, name="sample-comment-add"),
    path("audit/sample/targets/<str:target_id>/comments/<str:comment_id>/", audit_views.edit_comment, name="sample-comment-edit"),
    path("targets/<int:target_id>/comments/", audit_views.add_comment, name="audit-comment-add"),
    path("targets/<int:target_id>/comments/<int:comment_id>/", audit_views.edit_comment, name="audit-comment-edit"),
]
