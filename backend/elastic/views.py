import logging

from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from core.openapi import UNAUTHORIZED, VALIDATION, error

from . import services
from .client import ElasticError, ElasticNotConfigured
from .errors import ElasticNotConfiguredError, ElasticUnavailableError

logger = logging.getLogger(__name__)


class RecordsQuerySerializer(serializers.Serializer):
    page = serializers.IntegerField(min_value=1, required=False, default=1)
    page_size = serializers.IntegerField(min_value=1, max_value=200, required=False, default=20)


class _Column(serializers.Serializer):
    key = serializers.CharField()
    label = serializers.CharField()


class RecordsSerializer(serializers.Serializer):
    source = serializers.ChoiceField(choices=["sample", "elastic"])
    columns = _Column(many=True)
    count = serializers.IntegerField()
    count_is_lower_bound = serializers.BooleanField(help_text="True when there are more than 10 000 documents.")
    page = serializers.IntegerField()
    page_size = serializers.IntegerField()
    results = serializers.ListField(child=serializers.DictField(), help_text="One object per row, keyed by column key.")


class ElasticRecordsView(APIView):
    """GET /api/elastic/records/?page=&page_size= — table for the Elastic page (FR17–FR19)."""

    @extend_schema(
        tags=["elastic"],
        summary="Elastic page table",
        parameters=[RecordsQuerySerializer],
        responses={
            200: RecordsSerializer,
            400: VALIDATION,
            401: UNAUTHORIZED,
            503: error("`elastic_not_configured` · `elastic_unavailable` (detail has the reason)"),
        },
    )
    def get(self, request):
        query = RecordsQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        try:
            data = services.get_records(**query.validated_data)
        except ElasticNotConfigured as exc:
            raise ElasticNotConfiguredError(str(exc)) from exc
        except ElasticError as exc:
            logger.warning("Elasticsearch query failed: %s", exc)
            raise ElasticUnavailableError(str(exc)) from exc
        return Response(data)
