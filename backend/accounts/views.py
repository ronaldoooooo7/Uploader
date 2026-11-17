from secrets import token_hex, token_urlsafe

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import F
from django.db.models.functions import Lower
from django.http import Http404
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view, inline_serializer
from rest_framework import generics, serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from core.exceptions import ApiError
from core.openapi import UNAUTHORIZED, VALIDATION, error
from core.query import parse_date
from uploads.models import UNFINISHED_STATES, UploadedFile, UploadState
from uploads.services import cancel_user_uploads

from .authentication import PasswordChangeRequired, validate_session
from .models import AccountSecurity
from .serializers import (
    CreateUserSerializer,
    ManagedUserSerializer,
    PasswordSerializer,
    ProfileEmailSerializer,
    UserStatusSerializer,
    validate_password,
)

User = get_user_model()


class AdministratorOnly(BasePermission):
    def has_permission(self, request, view):
        return bool(request.user.is_authenticated and request.user.is_superuser)


class MeView(APIView):
    allow_password_change_pending = True

    @extend_schema(tags=["auth"], summary="Current user", responses={200: ManagedUserSerializer, 401: UNAUTHORIZED})
    def get(self, request):
        return Response(ManagedUserSerializer(request.user).data)


    @extend_schema(
        tags=["auth"],
        summary="Update your email address",
        request=ProfileEmailSerializer,
        responses={200: ManagedUserSerializer, 400: VALIDATION, 401: UNAUTHORIZED,
                   403: error("Change your password to continue.")},
    )
    @transaction.atomic
    def patch(self, request):
        user = get_object_or_404(User.objects.select_for_update(), pk=request.user.pk)
        security = validate_session(user, request.auth)
        if security and security.force_password_change:
            raise PasswordChangeRequired()
        serializer = ProfileEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user.email = serializer.validated_data["email"]
        user.save(update_fields=["email"])
        return Response(ManagedUserSerializer(user).data)


class ChangePasswordView(APIView):
    allow_password_change_pending = True

    @extend_schema(tags=["auth"], request=PasswordSerializer, responses={204: None})
    @transaction.atomic
    def post(self, request):
        user = get_object_or_404(User.objects.select_for_update(), pk=request.user.pk)
        validate_session(user, request.auth)
        serializer = PasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        current = serializer.validated_data["current_password"]
        password = serializer.validated_data["password"]
        if not user.check_password(current):
            raise serializers.ValidationError({"current_password": "Incorrect current password."})
        if current == password:
            raise serializers.ValidationError({"password": "Choose a different password."})
        validate_password(password, user)
        user.set_password(password)
        user.save(update_fields=["password"])
        security, _ = AccountSecurity.objects.get_or_create(user=user)
        security.force_password_change = False
        security.session_version += 1
        security.save(update_fields=["force_password_change", "session_version"])
        return Response(status=204)


@extend_schema_view(get=extend_schema(
    tags=["users"],
    summary="List users",
    parameters=[
        OpenApiParameter("name", str, description="Case-insensitive username search."),
        OpenApiParameter("state", str, description="Comma-separated active/inactive filters."),
        OpenApiParameter("started_after", str, description="Joined on or after YYYY-MM-DD."),
        OpenApiParameter("started_before", str, description="Joined on or before YYYY-MM-DD."),
        OpenApiParameter("ordering", str, description="name, started, state, email, role or last_login. Prefix with - to reverse."),
    ],
))
class UserListView(generics.ListAPIView):
    permission_classes = [AdministratorOnly]
    serializer_class = ManagedUserSerializer

    def get_queryset(self):
        params = self.request.query_params
        queryset = User.objects.select_related("accountsecurity")
        if name := params.get("name", "").strip():
            queryset = queryset.filter(username__icontains=name)
        states = set(params.get("state", "").split(","))
        states &= {"active", "inactive"}
        if len(states) == 1:
            queryset = queryset.filter(is_active="active" in states)
        if started := parse_date(params.get("started_after")):
            queryset = queryset.filter(date_joined__date__gte=started)
        if ended := parse_date(params.get("started_before")):
            queryset = queryset.filter(date_joined__date__lte=ended)
        ordering = params.get("ordering", "-started")
        columns = {
            "name": Lower("username"), "started": F("date_joined"), "state": F("is_active"),
            "email": Lower("email"), "role": F("is_superuser"), "last_login": F("last_login"),
        }
        if ordering.removeprefix("-") not in columns:
            ordering = "-started"
        column = columns[ordering.removeprefix("-")]
        order = column.desc(nulls_last=True) if ordering.startswith("-") else column.asc(nulls_last=True)
        return queryset.order_by(order, "pk")

    @extend_schema(tags=["users"], request=CreateUserSerializer, responses={201: inline_serializer(
        name="CreatedUser", fields={"user": ManagedUserSerializer(), "password": serializers.CharField()}
    )})
    @transaction.atomic
    def post(self, request):
        serializer = CreateUserSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        fields = serializer.validated_data
        username = fields.get("username") or f"user-{token_hex(12)}"
        password = token_urlsafe(24)
        try:
            with transaction.atomic():
                user = User.objects.create_user(username=username, password=password, email=fields.get("email", ""))
        except IntegrityError as exc:
            raise serializers.ValidationError({"username": "This username is already in use."}) from exc
        AccountSecurity.objects.create(user=user, force_password_change=True)
        return Response(
            {"user": ManagedUserSerializer(user).data, "password": password},
            status=201,
            headers={"Cache-Control": "no-store"},
        )


class ActiveUploadsRequireConfirmation(ApiError):
    status_code = 409
    default_code = "active_uploads_require_confirmation"
    default_detail = "Confirm the account change to cancel the active uploads."


class UserDetailView(APIView):
    permission_classes = [AdministratorOnly]

    @extend_schema(
        tags=["users"],
        summary="Check active uploads before deleting or deactivating a user",
        responses={200: inline_serializer(
            name="UserDeletionPreview", fields={"active_uploads": serializers.IntegerField()}
        )},
    )
    def get(self, request, pk):
        user = get_object_or_404(User.objects.only("id"), pk=pk)
        uploads = UploadedFile.objects.filter(created_by=user, state=UploadState.UPLOADING)
        return Response({"active_uploads": uploads.count()}, headers={"Cache-Control": "no-store"})

    def target(self, request, pk):
        acting_id = request.user.pk
        if acting_id == pk:
            raise PermissionDenied("You cannot deactivate or delete your own account.")
        locked = {
            user.pk: user for user in User.objects.select_for_update().filter(pk__in=(acting_id, pk)).order_by("pk")
        }
        acting = locked.get(acting_id)
        validate_session(acting, request.auth)
        if not acting.is_superuser:
            raise PermissionDenied()
        if pk not in locked:
            raise Http404
        return locked[pk]

    def require_upload_confirmation(self, request, user):
        if request.query_params.get("confirm_active_uploads") != "true":
            # Lock paused rows too because another administrator can resume an upload.
            states = UploadedFile.objects.select_for_update().filter(
                created_by=user, state__in=UNFINISHED_STATES
            ).values_list("state", flat=True)
            active = sum(state == UploadState.UPLOADING for state in states)
            if active:
                raise ActiveUploadsRequireConfirmation(extra={"active_uploads": active})

    @extend_schema(
        tags=["users"],
        request=UserStatusSerializer,
        parameters=[OpenApiParameter(
            "confirm_active_uploads", bool, description="Set to true after acknowledging the active uploads."
        )],
        responses={200: ManagedUserSerializer, 409: error("Active uploads require confirmation.")},
    )
    @transaction.atomic
    def patch(self, request, pk):
        serializer = UserStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = self.target(request, pk)
        active = serializer.validated_data["is_active"]
        if user.is_active != active:
            if not active:
                self.require_upload_confirmation(request, user)
            user.is_active = active
            user.save(update_fields=["is_active"])
            security, _ = AccountSecurity.objects.get_or_create(user=user)
            AccountSecurity.objects.filter(pk=security.pk).update(session_version=F("session_version") + 1)
            if not active:
                cancel_user_uploads(user)
        return Response(ManagedUserSerializer(user).data)

    @extend_schema(
        tags=["users"],
        parameters=[OpenApiParameter(
            "confirm_active_uploads", bool, description="Set to true after acknowledging the active uploads."
        )],
        responses={204: None, 409: error("Active uploads require confirmation.")},
    )
    @transaction.atomic
    def delete(self, request, pk):
        user = self.target(request, pk)
        self.require_upload_confirmation(request, user)
        cancel_user_uploads(user)
        user.delete()
        return Response(status=204)
