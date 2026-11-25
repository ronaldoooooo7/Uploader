from django.db import IntegrityError, transaction
from django.db.models import Case, When
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import generics
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.views import AdministratorOnly
from core.exceptions import ApiError
from core.openapi import VALIDATION, error

from .csv_import import CsvSizeLimitHandler, import_csv
from .models import Sensitivity, TechnologyProperty, normalize_value
from .serializers import (
    CsvResultSerializer,
    CsvUploadSerializer,
    SuggestionQuerySerializer,
    SuggestionResultSerializer,
    TechnologyPropertySerializer,
)

TAG = ["offline technology properties"]
DUPLICATE = error("This pattern and technology combination already exists.")


class DuplicatePair(ApiError):
    status_code = 409
    default_code = "duplicate_technology_property"
    default_detail = "This pattern and technology combination already exists."


class TechnologyPropertyView:
    permission_classes = [AdministratorOnly]

    queryset = TechnologyProperty.objects.all()
    serializer_class = TechnologyPropertySerializer

    def save_property(self, serializer):
        try:
            with transaction.atomic():
                serializer.save()
        except IntegrityError as exc:
            if getattr(getattr(exc.__cause__, "diag", None), "constraint_name", None) != "unique_offline_technology_pair":
                raise
            raise DuplicatePair() from exc


@extend_schema_view(
    get=extend_schema(tags=TAG, parameters=[
        OpenApiParameter("pattern", str, description="Case-insensitive substring match."),
        OpenApiParameter("technology", str, description="Case-insensitive substring match."),
        OpenApiParameter("sensitivity", str, enum=Sensitivity.values, description="Exact sensitivity level."),
        OpenApiParameter("ordering", str, description="pattern, technology, or sensitivity, with an optional - prefix."),
    ]),
    post=extend_schema(tags=TAG, responses={201: TechnologyPropertySerializer, 409: DUPLICATE}),
)
class TechnologyPropertyListView(TechnologyPropertyView, generics.ListCreateAPIView):
    def get_queryset(self):
        queryset = super().get_queryset()
        params = self.request.query_params
        for field in ("pattern", "technology"):
            if value := normalize_value(params.get(field, "")):
                queryset = queryset.filter(**{f"{field}__contains": value})
        if sensitivity := normalize_value(params.get("sensitivity", "")):
            queryset = queryset.filter(sensitivity=sensitivity)
        ordering = params.get("ordering", "")
        if ordering in ("sensitivity", "-sensitivity"):
            queryset = queryset.alias(sensitivity_rank=Case(*(
                When(sensitivity=level, then=rank) for rank, level in enumerate(Sensitivity)
            )))
            ordering = f"{ordering}_rank"
        elif ordering not in ("pattern", "-pattern", "technology", "-technology"):
            ordering = "-pk"
        return queryset.order_by(ordering, "pk")

    def perform_create(self, serializer):
        self.save_property(serializer)


@extend_schema_view(
    get=extend_schema(tags=TAG),
    put=extend_schema(tags=TAG, responses={200: TechnologyPropertySerializer, 409: DUPLICATE}),
    patch=extend_schema(tags=TAG, responses={200: TechnologyPropertySerializer, 409: DUPLICATE}),
    delete=extend_schema(tags=TAG),
)
class TechnologyPropertyDetailView(TechnologyPropertyView, generics.RetrieveUpdateDestroyAPIView):
    def perform_update(self, serializer):
        self.save_property(serializer)


class TechnologySuggestionsView(APIView):
    permission_classes = [AdministratorOnly]

    @extend_schema(tags=TAG, parameters=[SuggestionQuerySerializer], responses={200: SuggestionResultSerializer})
    def get(self, request):
        serializer = SuggestionQuerySerializer(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        field = serializer.validated_data["field"]
        query = serializer.validated_data["q"]
        if not query:
            return Response({"suggestions": []})
        matches = (
            TechnologyProperty.objects.filter(**{f"{field}__startswith": query})
            .order_by(field)
            .values_list(field, flat=True)
            .distinct()[:12]
        )
        return Response({"suggestions": list(matches)})


class CsvImportView(APIView):
    permission_classes = [AdministratorOnly]

    parser_classes = [MultiPartParser]

    @extend_schema(
        tags=TAG,
        request=CsvUploadSerializer,
        responses={200: CsvResultSerializer, 400: VALIDATION, 413: error("CSV exceeds the 10 MB file limit.")},
    )
    def post(self, request):
        request.upload_handlers.insert(0, CsvSizeLimitHandler(request))
        serializer = CsvUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(import_csv(serializer.validated_data["file"]))
