from rest_framework import status

from core.exceptions import ApiError


class ElasticNotConfiguredError(ApiError):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_code = "elastic_not_configured"
    default_detail = "The Elasticsearch connection is not configured correctly."


class ElasticUnavailableError(ApiError):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_code = "elastic_unavailable"
    default_detail = "Elasticsearch is not available right now."
