from drf_spectacular.utils import extend_schema
from rest_framework.decorators import api_view, permission_classes

from accounts.views import AdministratorOnly
from core.exceptions import ApiError
from core.openapi import error


class AuditWriteUnavailable(ApiError):
    status_code = 501
    default_code = "not_implemented"
    default_detail = "Audit management is read-only."


@extend_schema(request=None, responses={501: error("Audit queue submission is unavailable.")})
@api_view(["POST"])
@permission_classes([AdministratorOnly])
def submit_audit(request):
    raise AuditWriteUnavailable()


@extend_schema(request=None, responses={501: error("Adding comments is unavailable.")})
@api_view(["POST"])
@permission_classes([AdministratorOnly])
def add_comment(request, target_id):
    raise AuditWriteUnavailable()


@extend_schema(request=None, responses={501: error("Editing comments is unavailable.")})
@api_view(["PATCH"])
@permission_classes([AdministratorOnly])
def edit_comment(request, target_id, comment_id):
    raise AuditWriteUnavailable()


@extend_schema(request=None, responses={501: error("Editing audit inventory is unavailable.")})
@api_view(["PATCH"])
@permission_classes([AdministratorOnly])
def edit_inventory(request, **kwargs):
    raise AuditWriteUnavailable()
