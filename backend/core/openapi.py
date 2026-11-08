"""Serializers used only to describe responses in the OpenAPI schema / Swagger UI (D41)."""

from drf_spectacular.utils import OpenApiResponse
from rest_framework import serializers


class ErrorSerializer(serializers.Serializer):
    code = serializers.CharField(help_text="Stable machine-readable code, e.g. upload_slots_full.")
    detail = serializers.CharField(help_text="Human-readable message.")


class ValidationErrorSerializer(ErrorSerializer):
    errors = serializers.DictField(help_text="Field name -> list of messages.")


def error(description):
    return OpenApiResponse(ErrorSerializer, description=description)


VALIDATION = OpenApiResponse(ValidationErrorSerializer, description="`validation_error`: invalid input.")
UNAUTHORIZED = error("`not_authenticated` / `token_not_valid`: missing or expired access token.")
NOT_FOUND = error("`not_found`.")


class HealthSerializer(serializers.Serializer):
    status = serializers.CharField()


class MeSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    username = serializers.CharField()
    email = serializers.CharField()
    date_joined = serializers.DateTimeField()
    last_login = serializers.DateTimeField(allow_null=True)
