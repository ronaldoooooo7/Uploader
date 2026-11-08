from django.db import connection
from django.db.utils import DatabaseError
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .openapi import HealthSerializer


class HealthView(APIView):
    """Liveness/readiness for docker health checks: the process is up and PostgreSQL answers."""

    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(tags=["system"], summary="Health check", auth=[], responses={200: HealthSerializer, 503: HealthSerializer})
    def get(self, request):
        try:
            connection.ensure_connection()
        except DatabaseError:
            return Response({"status": "error", "database": "unavailable"}, status=503)
        return Response({"status": "ok"})
