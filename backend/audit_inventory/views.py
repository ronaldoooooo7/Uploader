from datetime import timedelta
from time import perf_counter

from django.http import QueryDict
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.utils.urls import remove_query_param, replace_query_param
from rest_framework.views import APIView

from core.exceptions import ApiError
from core.openapi import error
from core.pagination import StandardPagination
from elastic.client import ElasticError
from offline_technology.engine_client import EngineUnavailable

from . import engine_tables
from .elastic_metadata import (
    login_page_record_counts,
    metadata_summary,
    read_metadata,
    record_counts,
    subdomain_record_counts,
    suffixes_for,
    total_records,
)
from .engine_profile import get_profile

SENSITIVITY_CHOICES = ["low", "medium", "high", "not_detected"]


class AuditMetadataUnavailable(ApiError):
    status_code = 503
    default_code = "audit_metadata_unavailable"
    default_detail = "The audit metadata source is unavailable."


def attach_login_page_counts(targets):
    """Add a per-login-page ``recordCount`` to each subdomain, from Elasticsearch.

    Checks exact login-page URL counts first, then falls back to ``(domain,
    subdomain)`` counts when the URL count is 0 (for example when stored
    Elasticsearch URLs include query strings or vary slightly from ``loginUrl``).
    """
    urls = [
        page["loginPage"]
        for target in targets
        for page in target.get("subdomains", [])
        if page.get("loginPage")
    ]
    url_counts = login_page_record_counts(urls)
    missing_pairs = [
        (target.get("domain"), page.get("subdomain"))
        for target in targets
        for page in target.get("subdomains", [])
        if page.get("loginPage") and not url_counts.get(page["loginPage"])
    ]
    pair_counts = subdomain_record_counts(missing_pairs) if missing_pairs else {}
    for target in targets:
        domain = target.get("domain")
        for page in target.get("subdomains", []):
            login_page = page.get("loginPage")
            if not login_page:
                page["recordCount"] = 0
                continue
            count = url_counts.get(login_page, 0)
            if not count and domain and page.get("subdomain"):
                count = pair_counts.get((domain, page["subdomain"]), 0)
            page["recordCount"] = count


class ConsoleSnapshot(APIView):
    """Bounded bootstrap for the console. The records list has a separate paginated endpoint."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: inline_serializer("AuditConsoleSnapshot", fields={
        "source": serializers.ChoiceField(choices=["elastic"]),
        "targets": serializers.ListField(child=serializers.DictField()),
        "audits": serializers.ListField(child=serializers.DictField()),
        "counts": serializers.DictField(),
    }), 503: error("Audit data source is unavailable.")})
    def get(self, request):
        try:
            target_page = engine_tables.target_page(QueryDict("loginPages=all"), size=250)
        except EngineUnavailable:
            target_page = {"count": 0, "results": []}
        try:
            audit_page = engine_tables.bruteforce_page(QueryDict(), size=500)
        except EngineUnavailable:
            audit_page = {"count": 0, "results": [], "stages": {}}
        try:
            count = total_records()
        except ElasticError:
            count = None
        targets = target_page["results"]
        if targets:
            try:
                attach_login_page_counts(targets)
            except ElasticError:
                pass
        response = Response({
            "source": "elastic",
            "targets": targets,
            "audits": audit_page["results"],
            "counts": {
                "targets": target_page["count"],
                "records": count,
                "jobs": audit_page["count"],
                "stages": audit_page["stages"],
            },
        })
        response["Cache-Control"] = "private, no-store"
        return response


class RecordsQuery(serializers.Serializer):
    page = serializers.IntegerField(min_value=1, default=1)
    page_size = serializers.IntegerField(min_value=1, max_value=200, default=20)
    target = serializers.CharField(required=False, max_length=253)
    subdomain = serializers.CharField(required=False, max_length=253)
    url = serializers.CharField(required=False, max_length=2048)
    sensitivity = serializers.ChoiceField(choices=SENSITIVITY_CHOICES, required=False)
    status = serializers.ChoiceField(
        choices=["all", "untried", "unchecked", "checked", "valid", "invalid", "unknown"],
        default="all",
    )
    q = serializers.CharField(required=False, max_length=200)
    ordering = serializers.CharField(default="target", max_length=32)
    start = serializers.DateTimeField(required=False)
    end = serializers.DateTimeField(required=False)
    dateField = serializers.ChoiceField(choices=["validated", "discovered"], default="discovered")
    business = serializers.CharField(required=False, max_length=128)
    company = serializers.CharField(required=False, max_length=255)
    nationality = serializers.CharField(required=False, max_length=64)
    language = serializers.CharField(required=False, max_length=64)
    advanced = serializers.CharField(required=False, max_length=16000)
    domainContains = serializers.CharField(required=False, max_length=253)


class MetadataSummaryQuery(serializers.Serializer):
    target = serializers.CharField(required=False, max_length=253, default="")
    sensitivity = serializers.ChoiceField(choices=SENSITIVITY_CHOICES, default="")
    start = serializers.DateTimeField()
    end = serializers.DateTimeField()
    edges = serializers.ListField(child=serializers.DateTimeField(), min_length=2, max_length=32)

    def validate(self, attrs):
        start, end, edges = (attrs[field] for field in ("start", "end", "edges"))
        if not timedelta() < end - start <= timedelta(days=90):
            raise serializers.ValidationError("The reporting period must be between zero and 90 days.")
        if edges[-1] != end or edges[-1] - edges[0] > timedelta(days=200) or any(
            left >= right for left, right in zip(edges, edges[1:])
        ):
            raise serializers.ValidationError(
                "The timeline edges must be strictly increasing and end at the reporting boundary."
            )
        return attrs


class MetadataSummary(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={
        200: inline_serializer("AuditMetadataSummary", fields={
            **{name: serializers.IntegerField() for name in ("total", "valid", "invalid", "untried", "unknown")},
            "periods": serializers.DictField(child=serializers.IntegerField()),
            "timeline": serializers.ListField(child=serializers.DictField()),
            "top_records": serializers.ListField(child=serializers.DictField()),
            "top_valid": serializers.ListField(child=serializers.DictField()),
        }),
        400: error("Invalid metadata summary period."),
        503: error("Audit metadata is unavailable."),
    })
    def get(self, request):
        data = request.query_params.dict()
        data["edges"] = request.query_params.getlist("edge")
        query = MetadataSummaryQuery(data=data)
        query.is_valid(raise_exception=True)
        try:
            response = Response(metadata_summary(**query.validated_data))
        except ElasticError as exc:
            raise AuditMetadataUnavailable() from exc
        response["Cache-Control"] = "private, no-store"
        return response


class CredentialRecords(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(parameters=[RecordsQuery], responses={
        200: inline_serializer("AuditRecordPage", fields={
            "source": serializers.ChoiceField(choices=["elastic"]),
            "count": serializers.IntegerField(),
            "elapsedMs": serializers.IntegerField(),
            "results": serializers.ListField(child=serializers.DictField()),
        }),
        400: error("An audit record filter is invalid."),
        503: error("Audit data source is unavailable."),
    })
    def get(self, request):
        started = perf_counter()
        query = RecordsQuery(data=request.query_params)
        query.is_valid(raise_exception=True)
        filters = dict(query.validated_data)
        page, size, ordering = (filters.pop(key) for key in ("page", "page_size", "ordering"))
        advanced = filters.pop("advanced", None)
        filters["domain"] = filters.pop("target", None)
        try:
            count, rows = read_metadata(page, size, filters, ordering, advanced)
        except ElasticError as exc:
            raise AuditMetadataUnavailable() from exc
        response = Response({
            "source": "elastic",
            "count": count,
            "results": rows,
            "elapsedMs": round((perf_counter() - started) * 1000),
        })
        response["Cache-Control"] = "private, no-store"
        return response


class TargetProfileView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: inline_serializer("AuditTargetProfile", fields={
        "target": serializers.DictField(),
        "audits": serializers.ListField(child=serializers.DictField()),
    })})
    def get(self, request, *args, **kwargs):
        target, audits = get_profile(kwargs["domain"])
        domain = target["domain"]
        try:
            count = record_counts([domain]).get(domain)
        except ElasticError:
            count = None
        try:
            attach_login_page_counts([target])
        except ElasticError:
            pass
        return Response({"target": {**target, "recordCount": count}, "audits": audits})


class SubdomainComments(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: inline_serializer("SubdomainCommentList", fields={
        "results": serializers.ListField(child=serializers.DictField()),
    })})
    def get(self, request, hostname):
        return Response({"results": []})


def _engine_page_links(request, page):
    current = int(page.get("page") or request.query_params.get("page") or 1)
    url = request.build_absolute_uri()
    previous = None
    if page["previous"]:
        previous = (
            remove_query_param(url, "page")
            if current == 2
            else replace_query_param(url, "page", current - 1)
        )
    next_url = replace_query_param(url, "page", current + 1) if page["next"] else None
    return previous, next_url


class ConsoleTargetList(APIView):
    permission_classes = [IsAuthenticated]
    pagination_class = StandardPagination

    @extend_schema(operation_id="audit_targets_list", responses={200: inline_serializer("AuditConsoleTargetPage", fields={
        "count": serializers.IntegerField(),
        "next": serializers.URLField(allow_null=True),
        "previous": serializers.URLField(allow_null=True),
        "elapsedMs": serializers.IntegerField(),
        "source": serializers.ChoiceField(choices=["elastic"]),
        "results": serializers.ListField(child=serializers.DictField()),
    })})
    def get(self, request, *args, **kwargs):
        started = perf_counter()
        paginator = self.pagination_class()
        size = paginator.get_page_size(request)
        primary_order = (request.query_params.get("ordering") or "").split(",")[0].strip()
        elastic_sort = primary_order.lstrip("-") if primary_order.lstrip("-") in ("record_count", "suffix") else None
        descending = primary_order.startswith("-")

        params = request.query_params
        if "enrichStatus" not in params:
            params = request.query_params.copy()
            params["enrichStatus"] = "done"  # the checkbox is on by default

        if elastic_sort:
            all_rows = self._all_engine_targets(params)
            if elastic_sort == "record_count":
                self._add_record_counts(all_rows)
                all_rows.sort(
                    key=lambda r: (-(r.get("recordCount") or 0) if descending else (r.get("recordCount") or 0), r["domain"])
                )
                page = paginator.paginate_queryset(all_rows, request, view=self)
                self._add_suffixes(page)
                self._add_login_page_counts(page)
            else:
                self._add_suffixes(all_rows)
                all_rows = self._sort_by_suffix(
                    all_rows, descending=descending, get_suffix=lambda r: r.get("suffix") or "", get_domain=lambda r: r["domain"]
                )
                page = paginator.paginate_queryset(all_rows, request, view=self)
                self._add_record_counts(page)
                self._add_login_page_counts(page)
            response = paginator.get_paginated_response(page)
            response.data["source"] = "elastic"
            response.data["elapsedMs"] = round((perf_counter() - started) * 1000)
            return response

        page = engine_tables.target_page(params, size=size, page=request.query_params.get("page"))
        self._add_record_counts(page["results"])
        self._add_suffixes(page["results"])
        self._add_login_page_counts(page["results"])
        previous, next_url = _engine_page_links(request, page)
        return Response({
            "count": page["count"],
            "results": page["results"],
            "previous": previous,
            "next": next_url,
            "elapsedMs": round((perf_counter() - started) * 1000),
            "source": "elastic",
        })

    @staticmethod
    def _all_engine_targets(params):
        query = params.copy()
        query.pop("ordering", None)
        query.pop("page", None)
        rows = []
        page_num = 1
        while True:
            payload = engine_tables.target_page(query, size=200, page=page_num)
            batch = payload.get("results") or []
            rows.extend(batch)
            if not batch or len(rows) >= payload.get("count", 0):
                break
            page_num += 1
        return rows

    @staticmethod
    def _safe_elastic_map(domains, fetcher, batch_size=250):
        result = {}
        for i in range(0, len(domains), batch_size):
            batch = domains[i : i + batch_size]
            try:
                result.update(fetcher(batch))
            except ElasticError:
                pass  # Targets remain usable when Elastic cannot supply counts or suffixes.
        return result

    @staticmethod
    def _sort_by_suffix(rows, *, descending, get_suffix, get_domain):
        non_empty = [row for row in rows if get_suffix(row)]
        empty = [row for row in rows if not get_suffix(row)]
        non_empty.sort(key=get_domain)
        non_empty.sort(key=lambda row: get_suffix(row).lower(), reverse=descending)
        empty.sort(key=get_domain)
        return non_empty + empty

    @classmethod
    def _add_record_counts(cls, rows):
        counts = cls._safe_elastic_map([row["domain"] for row in rows], record_counts) if rows else {}
        for row in rows:
            row["recordCount"] = counts.get(row["domain"])

    @classmethod
    def _add_suffixes(cls, rows):
        suffixes = cls._safe_elastic_map([row["domain"] for row in rows], suffixes_for) if rows else {}
        for row in rows:
            row["suffix"] = suffixes.get(row["domain"], "")

    @staticmethod
    def _add_login_page_counts(rows):
        if not rows:
            return
        try:
            attach_login_page_counts(rows)
        except ElasticError:
            pass


class ConsoleOutcomeList(APIView):
    permission_classes = [IsAuthenticated]
    pagination_class = StandardPagination

    @extend_schema(operation_id="audit_jobs_list", responses={200: inline_serializer("AuditConsoleOutcomePage", fields={
        "count": serializers.IntegerField(),
        "next": serializers.URLField(allow_null=True),
        "previous": serializers.URLField(allow_null=True),
        "stages": serializers.DictField(child=serializers.IntegerField()),
        "elapsedMs": serializers.IntegerField(),
        "results": serializers.ListField(child=serializers.DictField()),
    })})
    def get(self, request, *args, **kwargs):
        started = perf_counter()
        size = self.pagination_class().get_page_size(request)
        page = engine_tables.bruteforce_page(
            request.query_params, size=size, page=request.query_params.get("page"),
        )
        previous, next_url = _engine_page_links(request, page)
        return Response({
            "count": page["count"],
            "results": page["results"],
            "previous": previous,
            "next": next_url,
            "stages": page["stages"],
            "elapsedMs": round((perf_counter() - started) * 1000),
        })


class AuditJobList(APIView):
    permission_classes = [IsAuthenticated]
    pagination_class = StandardPagination

    @extend_schema(operation_id="audit_submission_jobs_list", responses={200: inline_serializer("AuditJobPage", fields={
        "count": serializers.IntegerField(),
        "next": serializers.URLField(allow_null=True),
        "previous": serializers.URLField(allow_null=True),
        "stages": serializers.DictField(child=serializers.IntegerField()),
        "elapsedMs": serializers.IntegerField(),
        "results": serializers.ListField(child=serializers.DictField()),
    })})
    def get(self, request, *args, **kwargs):
        started = perf_counter()
        size = self.pagination_class().get_page_size(request)
        params = request.query_params.copy()
        if not params.get("status") and (stage := params.get("stage")) and stage != "all":
            params["status"] = stage
        page = engine_tables.bruteforce_jobs(
            params, size=size, page=request.query_params.get("page"),
        )
        previous, next_url = _engine_page_links(request, page)
        return Response({
            "count": page["count"],
            "results": page["results"],
            "previous": previous,
            "next": next_url,
            "stages": page.get("stages") or {},
            "elapsedMs": round((perf_counter() - started) * 1000),
        })


class AuditJobDetail(APIView):
    permission_classes = [IsAuthenticated]
    pagination_class = StandardPagination

    @extend_schema(operation_id="audit_submission_job_detail", responses={200: inline_serializer("AuditJobDetailPage", fields={
        "job": serializers.DictField(),
        "count": serializers.IntegerField(),
        "next": serializers.URLField(allow_null=True),
        "previous": serializers.URLField(allow_null=True),
        "stages": serializers.DictField(child=serializers.IntegerField()),
        "elapsedMs": serializers.IntegerField(),
        "results": serializers.ListField(child=serializers.DictField()),
    })})
    def get(self, request, job_id, *args, **kwargs):
        started = perf_counter()
        job = engine_tables.bruteforce_job_detail(str(job_id))
        size = self.pagination_class().get_page_size(request)
        page = engine_tables.bruteforce_page(
            request.query_params, size=size, page=request.query_params.get("page"), job_id=str(job_id),
        )
        previous, next_url = _engine_page_links(request, page)
        return Response({
            "job": job,
            "count": page["count"],
            "results": page["results"],
            "previous": previous,
            "next": next_url,
            "stages": page["stages"],
            "elapsedMs": round((perf_counter() - started) * 1000),
        })
