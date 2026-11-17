from django.urls import path
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from core.openapi import UNAUTHORIZED, error

from .serializers import LoginSerializer, RefreshSerializer, TokenPairSerializer
from .views import ChangePasswordView, MeView, UserDetailView, UserListView

TokenObtain = extend_schema_view(
    post=extend_schema(
        tags=["auth"], summary="Log in", request=LoginSerializer,
        responses={200: TokenPairSerializer, 401: UNAUTHORIZED, 429: error("Temporary account lockout.")},
    )
)(TokenObtainPairView)
TokenRefresh = extend_schema_view(
    post=extend_schema(
        tags=["auth"], summary="Rotate the access and refresh tokens",
        request=RefreshSerializer, responses={200: TokenPairSerializer, 401: UNAUTHORIZED},
    )
)(TokenRefreshView)

urlpatterns = [
    path("token/", TokenObtain.as_view(serializer_class=LoginSerializer), name="token_obtain"),
    path("token/refresh/", TokenRefresh.as_view(serializer_class=RefreshSerializer), name="token_refresh"),
    path("password/", ChangePasswordView.as_view(), name="change_password"),
    path("users/", UserListView.as_view(), name="users"),
    path("users/<int:pk>/", UserDetailView.as_view(), name="user_detail"),
    path("me/", MeView.as_view(), name="me"),
]
