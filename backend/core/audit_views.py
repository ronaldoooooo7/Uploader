from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

from accounts.views import AdministratorOnly
from audit_inventory.engine_profile import _hostname, domain_resource, get_domain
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


CREDENTIAL_STATUSES = ("valid", "uncheck", "failed")


class AuditQueueEntrySerializer(serializers.Serializer):
    target = serializers.CharField(max_length=253)
    subdomain = serializers.CharField(max_length=253)
    loginPage = serializers.CharField(
        max_length=2048, required=False, allow_blank=True, allow_null=True
    )
    priority = serializers.IntegerField(min_value=0, max_value=10, default=5, required=False)
    selectedStatuses = serializers.ListField(
        child=serializers.ChoiceField(choices=CREDENTIAL_STATUSES),
        min_length=1,
        required=False,
    )


class AuditQueueSubmitSerializer(serializers.Serializer):
    entries = AuditQueueEntrySerializer(many=True, allow_empty=False)
    selectedStatuses = serializers.ListField(
        child=serializers.ChoiceField(choices=CREDENTIAL_STATUSES),
        min_length=1,
        required=False,
    )


@extend_schema(
    request=AuditQueueSubmitSerializer,
    responses={
        200: inline_serializer("AuditQueueResponse", fields={
            "jobId": serializers.UUIDField(required=False),
            "results": serializers.ListField(child=serializers.DictField()),
        }),
        400: VALIDATION,
        503: error("Engine is unavailable."),
    },
)
@api_view(["POST"])
@permission_classes([AdministratorOnly])
def submit_audit(request):
    serializer = AuditQueueSubmitSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    default_statuses = list(dict.fromkeys(
        serializer.validated_data.get("selectedStatuses") or ["uncheck"]
    ))

    domain_subdomains: dict[str, dict[str, int]] = {}
    for entry in serializer.validated_data["entries"]:
        target = entry["target"]
        key = target.casefold()
        if key in domain_subdomains:
            continue
        try:
            row = get_domain(target)
        except NotFound:
            raise serializers.ValidationError({"entries": f"Unknown target domain: {target}."}) from None
        mapping: dict[str, int] = {}
        for sub in row.get("subdomains", []):
            mapping[sub["subdomain"].casefold()] = sub["id"]
            mapping[_hostname(sub["subdomain"], row["domain"]).casefold()] = sub["id"]
        domain_subdomains[key] = mapping

    queue_payload = []
    seen_ids: set[int] = set()
    for entry in serializer.validated_data["entries"]:
        target = entry["target"]
        subdomain_name = entry["subdomain"]
        sub_id = domain_subdomains[target.casefold()].get(subdomain_name.casefold())
        if sub_id is None:
            raise serializers.ValidationError(
                {"entries": f"Unknown subdomain {subdomain_name} for target {target}."}
            )
        if sub_id in seen_ids:
            continue
        seen_ids.add(sub_id)
        statuses = list(dict.fromkeys(entry.get("selectedStatuses") or default_statuses))
        queue_payload.append({
            "subdomainId": sub_id,
            "priority": entry.get("priority", 5),
            "selectedStatuses": statuses,
        })

    result = engine_client.request("POST", "bruteforce-queue/", payload=queue_payload)
    return Response(result, status=status.HTTP_200_OK)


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
