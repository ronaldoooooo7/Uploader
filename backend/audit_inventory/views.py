from datetime import timedelta
from time import perf_counter

from django.conf import settings
from django.db.models import Case, Count, Exists, F, Func, IntegerField, Min, OuterRef, Q, TextField, Value, When
from django.db.models.functions import Cast, Coalesce
from django.http import QueryDict
from django.utils.dateparse import parse_datetime
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import generics, serializers
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.utils.urls import remove_query_param, replace_query_param
from rest_framework.views import APIView

from core.exceptions import ApiError
from core.openapi import error
from elastic.client import ElasticError
from offline_technology.engine_client import EngineUnavailable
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
from . import engine_tables
from .models import AuditOutcome, LoginPage, SampleRecord, Subdomain, SubdomainComment, Target
from .query_filters import advanced_queryset, filter_budget


class LoginPageSerializer(serializers.ModelSerializer):
    class Meta:
        model = LoginPage
        fields = ("id", "url", "sensitivity")


class SubdomainSerializer(serializers.ModelSerializer):
    login_pages = LoginPageSerializer(many=True, read_only=True)

    class Meta:
        model = Subdomain
        fields = ("id", "hostname", "login_pages")


class TargetSerializer(serializers.ModelSerializer):
    subdomains = SubdomainSerializer(many=True, read_only=True)

    class Meta:
        model = Target
        fields = ("id", "domain", "enriched", "business", "company", "nationality", "language",
                  "technologies_by_category", "subdomains")


class TargetList(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = TargetSerializer
    queryset = Target.objects.prefetch_related("subdomains__login_pages").order_by("domain")
    filter_backends = [SearchFilter, OrderingFilter]
    search_fields = ["domain", "suffix", "business", "company", "nationality", "language", "subdomains__hostname"]
    ordering_fields = ["domain", "suffix", "business", "company", "nationality", "language", "discovered_at"]

    def get_queryset(self):
        if not settings.ALLOW_TEST_FIXTURES:
            return self.queryset.none()
        rows = super().get_queryset()
        if self.request.query_params.get("loginPages") == "present":
            rows = rows.filter(subdomains__login_pages__isnull=False).distinct()
        if domain := self.request.query_params.get("domain"):
            rows = rows.filter(domain__iexact=domain)
        return rows


class OutcomeSerializer(serializers.ModelSerializer):
    domain = serializers.CharField(source="login_page.subdomain.target.domain", read_only=True)
    checked = serializers.IntegerField(read_only=True)
    login_page = LoginPageSerializer(read_only=True)

    class Meta:
        model = AuditOutcome
        fields = ("id", "reference", "domain", "login_page", "stage", "priority", "total", "checked",
                  "valid", "invalid", "created_at", "started_at", "ended_at")


class OutcomeList(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = OutcomeSerializer
    queryset = AuditOutcome.objects.select_related("login_page__subdomain__target").order_by("-created_at", "pk")
    filter_backends = [SearchFilter, OrderingFilter]
    search_fields = ["login_page__url", "login_page__subdomain__hostname", "login_page__subdomain__target__domain"]
    ordering_fields = ["created_at", "started_at", "ended_at", "priority", "total", "valid"]

    def get_queryset(self):
        if not settings.ALLOW_TEST_FIXTURES:
            return self.queryset.none()
        rows = super().get_queryset()
        if stage := self.request.query_params.get("stage"):
            rows = rows.filter(stage=stage)
        if target := self.request.query_params.get("target"):
            rows = rows.filter(login_page__subdomain__target__domain__iexact=target)
        return rows


SENSITIVITY = dict(LoginPage._meta.get_field("sensitivity").choices)
TARGETS = Target.objects.prefetch_related("subdomains__login_pages").order_by("domain")
OUTCOMES = OutcomeList.queryset
SAMPLE_RECORDS = SampleRecord.objects.select_related("login_page__subdomain__target")


def target_data(target):
    subdomains = []
    for subdomain in target.subdomains.all():
        for page in list(subdomain.login_pages.all()) or [None]:
            subdomains.append({
                "subdomain": subdomain.hostname,
                "loginPage": page.url if page else None,
                "sensitivity": SENSITIVITY[page.sensitivity] if page else None,
                "technologies": subdomain.technologies,
                "technology": subdomain.technology,
            })
    return {
        "domain": target.domain, "suffix": target.suffix, "enriched": target.enriched,
        "business": target.business, "company": target.company, "nationality": target.nationality,
        "language": target.language, "discoveredAt": target.discovered_at,
        "subdomains": subdomains, "technologies": target.technologies,
        "loginPages": [sub["loginPage"] for sub in subdomains if sub["loginPage"]],
    }


def job_data(job):
    page = job.login_page
    return {
        "id": job.reference, "target": page.subdomain.target.domain, "subdomain": page.subdomain.hostname,
        "loginPage": page.url, "sensitivity": SENSITIVITY[page.sensitivity], "stage": job.stage,
        "priority": job.priority, "createdAt": job.created_at, "startedAt": job.started_at,
        "endedAt": job.ended_at, "screenshots": job.screenshots,
        "total": job.total, "valid": job.valid, "invalid": job.invalid, "checked": job.checked,
        "unchecked": job.total - job.checked,
    }


def sample_data(row):
    page = row.login_page
    return {
        "id": row.reference, "target": page.subdomain.target.domain, "subdomain": page.subdomain.hostname,
        "url": page.url, "sensitivity": SENSITIVITY[page.sensitivity],
        "status": row.status, "discoveredAt": row.discovered_at, "validatedAt": row.validated_at,
        "username": row.username, "password": row.sample_password,
    }


class AuditMetadataUnavailable(ApiError):
    status_code = 503
    default_code = "audit_metadata_unavailable"
    default_detail = "The audit metadata source is unavailable."


def credential_source():
    source = settings.CREDENTIAL_DATA_SOURCE
    if source not in ("sample", "elastic"):
        raise AuditMetadataUnavailable()
    return source


def attach_login_page_counts(targets):
    """Add a per-login-page ``recordCount`` to each subdomain, from Elasticsearch.

    Checks exact login-page URL counts first, then falls back to ``(domain,
    subdomain)`` counts when the URL count is 0 (for example when stored
    Elasticsearch URLs include query strings or vary slightly from ``loginUrl``).
    """
    urls = [page["loginPage"] for target in targets for page in target.get("subdomains", [])
            if page.get("loginPage")]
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
        "source": serializers.ChoiceField(choices=["sample", "elastic"]),
        "targets": serializers.ListField(child=serializers.DictField()),
        "records": serializers.ListField(child=serializers.DictField()),
        "audits": serializers.ListField(child=serializers.DictField()),
        "comments": serializers.DictField(),
        "counts": serializers.DictField(),
    }), 503: error("Audit data source is unavailable.")})
    def get(self, request):
        source = credential_source()
        if not settings.ALLOW_TEST_FIXTURES:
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
                "source": source, "targets": targets, "audits": audit_page["results"],
                "records": [], "comments": {},
                "counts": {"targets": target_page["count"], "records": count, "jobs": audit_page["count"],
                           "stages": audit_page["stages"]},
            })
            response["Cache-Control"] = "private, no-store"
            return response
        targets = TARGETS
        outcomes = OUTCOMES
        comment_rows = SubdomainComment.objects.all()
        comments = {}
        for comment in comment_rows.select_related("subdomain__target").order_by("-timestamp")[:1000]:
            subdomain = comment.subdomain
            key = f"{subdomain.target.domain}::{subdomain.hostname}"
            comments.setdefault(key, []).append({
                "id": comment.reference, "author": comment.author, "timestamp": comment.timestamp, "text": comment.text,
            })
        # The sample population is finite. Never aggregate a live index in a browser bootstrap.
        rows = SAMPLE_RECORDS.order_by("reference")[:1000] if source == "sample" else []
        stages = dict(outcomes.order_by().values_list("stage").annotate(count=Count("pk")))
        try:
            count = SAMPLE_RECORDS.count() if source == "sample" else total_records()
        except ElasticError:
            count = None
        response = Response({
            "source": source,
            "targets": [target_data(target) for target in targets[:250]],
            "audits": [job_data(outcome) for outcome in outcomes[:500]],
            "records": [sample_data(row) for row in rows],
            "comments": comments,
            "counts": {"targets": targets.count(), "records": count, "jobs": sum(stages.values()), "stages": stages},
        })
        response["Cache-Control"] = "private, no-store"
        return response


class RecordsQuery(serializers.Serializer):
    page = serializers.IntegerField(min_value=1, default=1)
    page_size = serializers.IntegerField(min_value=1, max_value=200, default=20)
    target = serializers.CharField(required=False, max_length=253)
    subdomain = serializers.CharField(required=False, max_length=253)
    url = serializers.CharField(required=False, max_length=2048)
    sensitivity = serializers.ChoiceField(choices=list(SENSITIVITY.values()), required=False)
    status = serializers.ChoiceField(choices=["all", "untried", "unchecked", "checked", "valid", "invalid", "unknown"],
                                     default="all")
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
    sensitivity = serializers.ChoiceField(choices=list(SENSITIVITY.values()), default="")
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
            raise serializers.ValidationError("The timeline edges must be strictly increasing and end at the reporting boundary.")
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
        }), 400: error("Invalid metadata summary period."),
        503: error("Audit metadata is unavailable."),
    })
    def get(self, request):
        if credential_source() != "elastic":
            raise serializers.ValidationError({"source": "This summary is only used in Elastic mode."})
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
            "source": serializers.ChoiceField(choices=["sample", "elastic"]),
            "count": serializers.IntegerField(),
            "elapsedMs": serializers.IntegerField(),
            "results": serializers.ListField(child=serializers.DictField()),
        }),
        400: error("An audit record filter is invalid."),
        503: error("Audit data source is unavailable."),
    })
    def get(self, request):
        started = perf_counter()
        source = credential_source()
        query = RecordsQuery(data=request.query_params)
        query.is_valid(raise_exception=True)
        filters = dict(query.validated_data)
        page, size, ordering = (filters.pop(key) for key in ("page", "page_size", "ordering"))
        if source == "elastic":
            advanced = filters.pop("advanced", None)
            filters["domain"] = filters.pop("target", None)
            try:
                count, rows = read_metadata(page, size, filters, ordering, advanced)
            except ElasticError as exc:
                raise AuditMetadataUnavailable() from exc
        else:
            filters["categories"] = request.query_params.getlist("category")[:20]
            with filter_budget(bool(filters.get("advanced"))):
                count, rows = self.sample_rows(page, size, filters, ordering)
        response = Response({"source": source, "count": count, "results": rows,
                             "elapsedMs": round((perf_counter() - started) * 1000)})
        response["Cache-Control"] = "private, no-store"
        return response

    @staticmethod
    def sample_rows(page, size, filters, ordering):
        fields = {
            "target": "login_page__subdomain__target__domain", "subdomain": "login_page__subdomain__hostname",
            "url": "login_page__url", "sensitivity": "login_page__sensitivity", "username": "username",
            "status": "status", "discoveredAt": "discovered_at", "password": "sample_password",
        }
        rows = SAMPLE_RECORDS
        timestamp = "validated_at" if filters["dateField"] == "validated" else "discovered_at"
        if start := filters.get("start"):
            rows = rows.filter(**{f"{timestamp}__gte": start})
        if end := filters.get("end"):
            rows = rows.filter(**{f"{timestamp}__lt": end})
        for name in ("target", "subdomain", "url", "sensitivity"):
            if value := filters.get(name):
                if name == "sensitivity":
                    value = value.lower().replace(" ", "_")
                rows = rows.filter(**{f"{fields[name]}__iexact": value})
        prefix = "login_page__subdomain__target__"
        for name in ("business", "company", "nationality", "language"):
            if value := filters.get(name):
                lookup = "icontains" if name in ("business", "company") else "iexact"
                rows = rows.filter(**{f"{prefix}{name}__{lookup}": value})
        if filters["categories"]:
            categories = Q()
            for category in filters["categories"]:
                categories |= Q(**{f"{prefix}technologies__contains": [{"category": category}]})
            rows = rows.filter(categories)
        status = filters["status"]
        if status == "checked":
            rows = rows.filter(status__in=("valid", "invalid"))
        elif status != "all":
            rows = rows.filter(status="untried" if status == "unchecked" else status)
        if term := filters.get("q"):
            rows = rows.filter(
                Q(login_page__subdomain__target__domain__icontains=term)
                | Q(login_page__url__icontains=term)
                | Q(username__icontains=term)
            )
        field = fields.get(ordering.lstrip("-"), fields["target"])
        rows = advanced_queryset(rows, filters.get("advanced"), record=True)
        rows = rows.order_by(("-" if ordering.startswith("-") else "") + field, "reference")
        offset = (page - 1) * size
        return rows.count(), [sample_data(row) for row in rows[offset:offset + size]]


class TargetProfileView(generics.RetrieveAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = TargetSerializer
    queryset = TARGETS
    lookup_field = "domain"

    @extend_schema(responses={200: inline_serializer("AuditTargetProfile", fields={
        "target": serializers.DictField(),
        "audits": serializers.ListField(child=serializers.DictField()),
    })})
    def get(self, request, *args, **kwargs):
        target, audits = get_profile(kwargs["domain"])
        domain = target["domain"]
        if credential_source() == "sample":
            count = SAMPLE_RECORDS.filter(login_page__subdomain__target__domain=domain).count()
        else:
            try:
                count = record_counts([domain]).get(domain)
            except ElasticError:
                count = None
            try:
                attach_login_page_counts([target])
            except ElasticError:
                pass
        return Response({"target": {**target, "recordCount": count}, "audits": audits})


class CommentSerializer(serializers.ModelSerializer):
    id = serializers.CharField(source="reference")

    class Meta:
        model = SubdomainComment
        fields = ("id", "author", "timestamp", "text")


class SubdomainComments(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = CommentSerializer
    queryset = SubdomainComment.objects.order_by("-timestamp", "pk")

    def get_queryset(self):
        if not settings.ALLOW_TEST_FIXTURES:
            return self.queryset.none()
        return super().get_queryset().filter(subdomain__hostname__iexact=self.kwargs["hostname"])


def _engine_page_links(request, page):
    current = page["page"]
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


def console_page(view, rows, transform):
    page = view.paginate_queryset(rows)
    return view.get_paginated_response([transform(item) for item in page])


class ConsoleTargetList(TargetList):
    ordering_fields = [*TargetList.ordering_fields, "record_count", "sensitivity_score",
                       "first_subdomain", "first_login_page", "technologies__0__name"]
    ordering = ("-record_count", "domain")
    search_fields = ["domain"]

    def get_queryset(self):
        rows = super().get_queryset()
        if domain := self.request.query_params.get("target"):
            rows = rows.filter(domain__iexact=domain)
        if business := self.request.query_params.get("business"):
            rows = rows.filter(business__iexact=business)
        if self.request.query_params.get("loginPages") != "all":
            rows = rows.filter(subdomains__login_pages__isnull=False)
        if self.request.query_params.get("enrichStatus") != "all":
            rows = rows.filter(enriched=True)
        categories = self.request.query_params.getlist("category")[:20]
        if categories:
            category_query = Q()
            for category in categories:
                category_query |= Q(technologies__contains=[{"category": category}])
            rows = rows.filter(category_query)
        if technology := self.request.query_params.get("technology"):
            detection = {"name": technology}
            if version := self.request.query_params.get("version"):
                detection["version"] = None if version == "Unspecified" else version
            rows = rows.filter(technologies__contains=[detection])
        if sensitivity := self.request.query_params.get("sensitivity"):
            rows = rows.filter(Exists(LoginPage.objects.filter(
                subdomain__target_id=OuterRef("pk"), sensitivity=sensitivity.lower().replace(" ", "_"),
            )))
        login = "subdomains__login_pages"
        weight = sum(
            Count(login, filter=Q(**{f"{login}__sensitivity": level}), distinct=True) * multiplier
            for level, multiplier in (("high", 100000), ("medium", 1000), ("low", 10), ("not_detected", 1))
        )
        rows = rows.annotate(sensitivity_score=weight, first_subdomain=Min("subdomains__hostname"),
                             first_login_page=Min(login + "__url"))
        source = credential_source()
        rows = rows.annotate(**{
            "sensitivity_" + level: Count(login, filter=Q(**{f"{login}__sensitivity": level}), distinct=True)
            for level in SENSITIVITY
        }, record_count=(
            Count("subdomains__login_pages__sample_records", distinct=True)
            if source == "sample" else Value(0, output_field=IntegerField())
        ))
        return advanced_queryset(rows.distinct(), self.request.query_params.get("advanced"))

    @extend_schema(responses={200: inline_serializer("AuditConsoleTargetPage", fields={
        "count": serializers.IntegerField(),
        "next": serializers.URLField(allow_null=True),
        "previous": serializers.URLField(allow_null=True),
        "elapsedMs": serializers.IntegerField(),
        "results": serializers.ListField(child=serializers.DictField()),
    })})
    def list(self, request, *args, **kwargs):
        started = perf_counter()
        primary_order = (request.query_params.get("ordering") or "").split(",")[0].strip()
        elastic_sort = primary_order.lstrip("-") if primary_order.lstrip("-") in ("record_count", "suffix") else None
        descending = primary_order.startswith("-")
        if not settings.ALLOW_TEST_FIXTURES:
            size = self.paginator.get_page_size(request)
            params = request.query_params
            if "enrichStatus" not in params:
                params = request.query_params.copy()
                params["enrichStatus"] = "done"  # the checkbox is on by default
            if elastic_sort:
                all_rows = self._all_engine_targets(params)
                if elastic_sort == "record_count":
                    self._add_record_counts(all_rows)
                    all_rows.sort(key=lambda r: (-(r.get("recordCount") or 0) if descending else (r.get("recordCount") or 0), r["domain"]))
                    page = self.paginate_queryset(all_rows)
                    self._add_suffixes(page)
                    self._add_login_page_counts(page)
                else:
                    self._add_suffixes(all_rows)
                    all_rows = self._sort_by_suffix(all_rows, descending=descending, get_suffix=lambda r: r.get("suffix") or "", get_domain=lambda r: r["domain"])
                    page = self.paginate_queryset(all_rows)
                    self._add_record_counts(page)
                    self._add_login_page_counts(page)
                response = self.get_paginated_response(page)
                response.data["source"] = credential_source()
                response.data["elapsedMs"] = round((perf_counter() - started) * 1000)
                return response
            page = engine_tables.target_page(
                params, size=size, page=request.query_params.get("page"),
            )
            self._add_record_counts(page["results"])
            self._add_suffixes(page["results"])
            self._add_login_page_counts(page["results"])
            previous, next_url = _engine_page_links(request, page)
            return Response({
                "count": page["count"], "results": page["results"], "previous": previous,
                "next": next_url, "elapsedMs": round((perf_counter() - started) * 1000),
                "source": credential_source(),
            })
        live = credential_source() == "elastic"
        counts = {}
        suffixes = {}
        with filter_budget(bool(request.query_params.get("advanced"))):
            rows = self.filter_queryset(self.get_queryset())
            if live and elastic_sort:
                row_list = list(rows)
                domains = [target.domain for target in row_list]
                if elastic_sort == "record_count":
                    counts = self._safe_elastic_map(domains, record_counts)
                    row_list.sort(key=lambda t: (-(counts.get(t.domain, 0)) if descending else counts.get(t.domain, 0), t.domain))
                else:
                    suffixes = self._safe_elastic_map(domains, suffixes_for)
                    row_list = self._sort_by_suffix(
                        row_list,
                        descending=descending,
                        get_suffix=lambda t: suffixes.get(t.domain) or t.suffix or "",
                        get_domain=lambda t: t.domain,
                    )
                page = self.paginate_queryset(row_list)
            else:
                page = self.paginate_queryset(rows)
        if live and elastic_sort != "record_count":
            counts = self._safe_elastic_map([target.domain for target in page], record_counts)
        if live and elastic_sort != "suffix":
            suffixes = self._safe_elastic_map([target.domain for target in page], suffixes_for)
        response = self.get_paginated_response([
            {
                **target_data(target),
                "suffix": (suffixes.get(target.domain) or target.suffix) if live else target.suffix,
                "recordCount": counts.get(target.domain) if live else target.record_count,
            }
            for target in page
        ])
        response.data["source"] = credential_source()
        response.data["elapsedMs"] = round((perf_counter() - started) * 1000)
        return response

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


class AuditOutcomeOrdering(OrderingFilter):
    def filter_queryset(self, request, queryset, view):
        ordering = self.get_ordering(request, queryset, view)
        if not ordering or "pk" in ordering:
            return queryset.order_by(*ordering) if ordering else queryset
        fields = []
        for item in ordering:
            field = item.lstrip("-")
            descending = item.startswith("-")
            if field in ("started_at", "ended_at"):
                fields.append(F(field).desc(nulls_last=True) if descending else F(field).asc(nulls_first=True))
            else:
                fields.append(item)
                if field == "total":
                    fields.append("-valid" if descending else "valid")
        return queryset.order_by(*fields, "pk")


class ConsoleOutcomeList(OutcomeList):
    filter_backends = [SearchFilter, AuditOutcomeOrdering]
    ordering_fields = [*OutcomeList.ordering_fields, "stage_order", "login_page__url", "login_page__sensitivity",
                       "login_page__subdomain__hostname", "login_page__subdomain__target__domain", "screenshot_count"]
    ordering = ("stage_order", "-priority", "pk")
    search_fields = [*OutcomeList.search_fields, "login_page__sensitivity"]

    def get_queryset(self):
        params = self.request.query_params
        queryset = self.queryset if settings.ALLOW_TEST_FIXTURES else self.queryset.none()
        rows = queryset.annotate(stage_order=Case(
            When(stage="running", then=Value(0)), When(stage="queued", then=Value(1)),
            default=Value(2), output_field=IntegerField(),
        ), processed_at=Coalesce("ended_at", "started_at", "created_at"),
            screenshot_count=Func("screenshots", function="jsonb_array_length", output_field=IntegerField()))
        if target := params.get("target"):
            rows = rows.filter(login_page__subdomain__target__domain__iexact=target)
        timestamp = "processed_at" if params.get("dateField") == "processed" else "created_at"
        times = {}
        for key in ("from", "until", "snapshot"):
            if value := params.get(key):
                try:
                    times[key] = parse_datetime(value)
                except ValueError:
                    times[key] = None
                if times[key] is None:
                    raise serializers.ValidationError({key: "Enter a valid timestamp."})
        for key, operator in (("from", "gte"), ("until", "lt")):
            if key in times:
                rows = rows.filter(**{f"{timestamp}__{operator}": times[key]})
        if at := times.get("snapshot"):
            start = Q(started_at__lt=at)
            end = Q(ended_at__lt=at)
            states = {"queued": ~start, "running": start & ~end, "done": start & end}
            if params.get("atStage") not in states:
                raise serializers.ValidationError({"atStage": "Choose a historical audit stage."})
            rows = rows.filter(states[params["atStage"]], created_at__lt=at)
        if sensitivity := params.get("sensitivity"):
            rows = rows.filter(login_page__sensitivity=sensitivity.lower().replace(" ", "_"))
        fields = {
            "Login Page URL": "login_page__url", "Sensitivity": "login_page__sensitivity",
            "Target (Domain)": "login_page__subdomain__target__domain", "Subdomain": "login_page__subdomain__hostname",
            "Priority": "priority", "Process Start Date": "started_at", "Process End Date": "ended_at",
            "Audit Records": "total", "Screenshots": "screenshot_count",
        }
        for label, field in fields.items():
            if value := params.get("column." + label):
                if label == "Sensitivity":
                    value = value.replace(" ", "_")
                if label in ("Priority", "Process Start Date", "Process End Date", "Audit Records", "Screenshots"):
                    alias = field + "_text"
                    rows = rows.annotate(**{alias: Cast(field, TextField())})
                    field = alias
                rows = rows.filter(**{f"{field}__icontains": value[:200]})
        return rows

    @extend_schema(responses={200: inline_serializer("AuditConsoleOutcomePage", fields={
        "count": serializers.IntegerField(),
        "next": serializers.URLField(allow_null=True),
        "previous": serializers.URLField(allow_null=True),
        "stages": serializers.DictField(child=serializers.IntegerField()),
        "elapsedMs": serializers.IntegerField(),
        "results": serializers.ListField(child=serializers.DictField()),
    })})
    def list(self, request, *args, **kwargs):
        started = perf_counter()
        if not settings.ALLOW_TEST_FIXTURES:
            size = self.paginator.get_page_size(request)
            page = engine_tables.bruteforce_page(
                request.query_params, size=size, page=request.query_params.get("page"),
            )
            previous, next_url = _engine_page_links(request, page)
            return Response({
                "count": page["count"], "results": page["results"], "previous": previous,
                "next": next_url, "stages": page["stages"],
                "elapsedMs": round((perf_counter() - started) * 1000),
            })
        rows = self.filter_queryset(self.get_queryset())
        stages = {row["stage"]: row["count"] for row in rows.order_by().values("stage").annotate(count=Count("pk"))}
        stages["all"] = sum(stages.values())
        if stage := request.query_params.get("stage"):
            rows = rows.filter(stage=stage)
        response = console_page(self, rows, job_data)
        response.data["stages"] = stages
        response.data["elapsedMs"] = round((perf_counter() - started) * 1000)
        return response
