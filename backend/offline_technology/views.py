from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import generics, status
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.views import AdministratorOnly
from core.openapi import VALIDATION, error

from . import catalog
from .csv_import import CsvSizeLimitHandler, import_csv
from .serializers import (
    CatalogSensitivity,
    CsvResultSerializer,
    CsvUploadSerializer,
    SuggestionQuerySerializer,
    SuggestionResultSerializer,
    TechnologyPropertySerializer,
    normalize_value,
)

TAG = ["offline technology properties"]
DUPLICATE = error("This pattern and technology combination already exists.")
UNAVAILABLE = error("The Engine catalog is unavailable.")


class TechnologyPropertyView(generics.GenericAPIView):
    permission_classes = [AdministratorOnly]
    serializer_class = TechnologyPropertySerializer

    def save(self, request, pk=None, *, partial=False):
        serializer = self.get_serializer(data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        row = catalog.save_property(serializer.validated_data, pk)
        return Response(row, status=status.HTTP_201_CREATED if pk is None else status.HTTP_200_OK)


@extend_schema_view(
    get=extend_schema(tags=TAG, parameters=[
        OpenApiParameter("pattern", str, description="Case-insensitive substring match."),
        OpenApiParameter("technology", str, description="Case-insensitive substring match."),
        OpenApiParameter("sensitivity", str, enum=CatalogSensitivity.values, description="Exact sensitivity level."),
        OpenApiParameter("ordering", str, description="pattern, technology, or sensitivity, with an optional - prefix."),
    ], responses={200: TechnologyPropertySerializer(many=True), 503: UNAVAILABLE}),
    post=extend_schema(tags=TAG, responses={201: TechnologyPropertySerializer, 409: DUPLICATE, 503: UNAVAILABLE}),
)
class TechnologyPropertyListView(TechnologyPropertyView):
    def get(self, request):
        rows = catalog.list_properties()
        params = request.query_params
        for field in ("pattern", "technology"):
            if value := normalize_value(params.get(field, "")):
                rows = [row for row in rows if value in normalize_value(row[field])]
        if sensitivity := normalize_value(params.get("sensitivity", "")):
            rows = [row for row in rows if row["sensitivity"] == sensitivity]
        ordering = params.get("ordering", "-id")
        field = ordering.lstrip("-")
        rows.sort(key=lambda row: row["id"])
        if field in ("pattern", "technology"):
            rows.sort(key=lambda row: normalize_value(row[field]), reverse=ordering.startswith("-"))
        elif field == "sensitivity":
            ranks = {level: rank for rank, level in enumerate(CatalogSensitivity.values)}
            rows.sort(key=lambda row: ranks[row["sensitivity"]], reverse=ordering.startswith("-"))
        else:
            rows.reverse()
        page = self.paginate_queryset(rows)
        return self.get_paginated_response(self.get_serializer(page, many=True).data)

    def post(self, request):
        return self.save(request)


@extend_schema_view(
    get=extend_schema(tags=TAG, responses={200: TechnologyPropertySerializer, 503: UNAVAILABLE}),
    put=extend_schema(tags=TAG, responses={200: TechnologyPropertySerializer, 409: DUPLICATE, 503: UNAVAILABLE}),
    patch=extend_schema(tags=TAG, responses={200: TechnologyPropertySerializer, 409: DUPLICATE, 503: UNAVAILABLE}),
    delete=extend_schema(tags=TAG, responses={204: None, 503: UNAVAILABLE}),
)
class TechnologyPropertyDetailView(TechnologyPropertyView):
    def get(self, request, pk):
        return Response(catalog.get_property(pk))

    def put(self, request, pk):
        return self.save(request, pk)

    def patch(self, request, pk):
        return self.save(request, pk, partial=True)

    def delete(self, request, pk):
        catalog.delete_property(pk)
        return Response(status=status.HTTP_204_NO_CONTENT)


class TechnologySuggestionsView(APIView):
    permission_classes = [AdministratorOnly]

    @extend_schema(
        tags=TAG, parameters=[SuggestionQuerySerializer], responses={200: SuggestionResultSerializer, 503: UNAVAILABLE},
    )
    def get(self, request):
        serializer = SuggestionQuerySerializer(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        field = serializer.validated_data["field"]
        query = serializer.validated_data["q"]
        if not query:
            return Response({"suggestions": []})
        matches = {normalize_value(row[field]) for row in catalog.list_properties()}
        return Response({"suggestions": sorted(value for value in matches if value.startswith(query))[:12]})


class CsvImportView(APIView):
    permission_classes = [AdministratorOnly]

    parser_classes = [MultiPartParser]

    @extend_schema(
        tags=TAG,
        request=CsvUploadSerializer,
        responses={
            200: CsvResultSerializer, 400: VALIDATION, 413: error("CSV exceeds the 10 MB file limit."), 503: UNAVAILABLE,
        },
    )
    def post(self, request):
        request.upload_handlers.insert(0, CsvSizeLimitHandler(request))
        serializer = CsvUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(import_csv(serializer.validated_data["file"]))
