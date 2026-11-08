from django.urls import path
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from .views import MeView

TokenObtain = extend_schema_view(
    post=extend_schema(tags=["auth"], summary="Log in", description="Returns `access` (short-lived) and `refresh` tokens.")
)(TokenObtainPairView)
TokenRefresh = extend_schema_view(
    post=extend_schema(tags=["auth"], summary="Refresh the access token", description="Also returns a new `refresh` token (rotation).")
)(TokenRefreshView)

urlpatterns = [
    path("token/", TokenObtain.as_view(), name="token_obtain"),
    path("token/refresh/", TokenRefresh.as_view(), name="token_refresh"),
    path("me/", MeView.as_view(), name="me"),
]
