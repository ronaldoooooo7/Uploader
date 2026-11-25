from django.urls import path

from . import audit_views
from audit_inventory.views import OutcomeList, RecordSampleReveal, TargetList

from .views import HealthView

urlpatterns = [
    path("targets/", TargetList.as_view(), name="target-list"),
    path("audit/outcomes/", OutcomeList.as_view(), name="audit-outcomes"),
    path("health/", HealthView.as_view(), name="health"),
    path("audit/queue/", audit_views.submit_audit, name="audit-queue-submit"),
    path("audit/sample/reveals/", RecordSampleReveal.as_view(), name="sample-reveal"),
    path("audit/sample/queue/", audit_views.submit_audit, name="sample-audit-queue"),
    path("audit/sample/targets/<str:target_id>/comments/", audit_views.add_comment, name="sample-comment-add"),
    path("audit/sample/targets/<str:target_id>/comments/<str:comment_id>/", audit_views.edit_comment, name="sample-comment-edit"),
    path("targets/<int:target_id>/comments/", audit_views.add_comment, name="audit-comment-add"),
    path("targets/<int:target_id>/comments/<int:comment_id>/", audit_views.edit_comment, name="audit-comment-edit"),
]
