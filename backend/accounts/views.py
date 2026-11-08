from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from core.openapi import UNAUTHORIZED, MeSerializer


class MeView(APIView):
    """The logged-in user. There are no roles: every user is an admin (D11)."""

    @extend_schema(tags=["auth"], summary="Current user", responses={200: MeSerializer, 401: UNAUTHORIZED})
    def get(self, request):
        user = request.user
        return Response(
            {
                "id": user.id,
                "username": user.username,
                "email": user.email,
                "date_joined": user.date_joined,
                "last_login": user.last_login,
            }
        )
