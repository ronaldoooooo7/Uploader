from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from accounts.views import AdministratorOnly
from audit_inventory.engine_profile import domain_resource
from core.exceptions import ApiError
from core.openapi import VALIDATION, error
from offline_technology import engine_client


class EnrichmentPatchSerializer(serializers.Serializer):
    business = serializers.CharField(max_length=100, allow_null=True, allow_blank=True, required=False)
    company = serializers.CharField(max_length=100, allow_null=True, allow_blank=True, required=False)
    nationality = serializers.CharField(max_length=50, allow_null=True, allow_blank=True, required=False)
    language = serializers.CharField(max_length=50, allow_null=True, allow_blank=True, required=False)

    def validate(self, attrs):
        unknown = set(self.initial_data) - self.fields.keys()
        if unknown:
            raise serializers.ValidationError({key: "This field cannot be edited." for key in sorted(unknown)})
        return attrs


@extend_schema(request=EnrichmentPatchSerializer, responses={
    200: EnrichmentPatchSerializer, 400: VALIDATION, 404: error("Target not found."),
    503: error("Engine is unavailable."),
})
@api_view(["PATCH"])
@permission_classes([AdministratorOnly])
def edit_enrichment(request, target_id):
    serializer = EnrichmentPatchSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    row = engine_client.request("PATCH", domain_resource(target_id), payload=serializer.validated_data)
    return Response(EnrichmentPatchSerializer(row).data)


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
