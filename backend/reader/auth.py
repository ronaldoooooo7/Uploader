import hmac

from django.conf import settings
from rest_framework.permissions import BasePermission

from .errors import InvalidApiKey

HEADER = "X-API-Key"


class HasReaderApiKey(BasePermission):
    """The reader authenticates with the static key shared with the uploader (D8)."""

    def has_permission(self, request, view):
        expected = settings.READER["API_KEY"]
        provided = request.headers.get(HEADER, "")
        if not expected or not provided or not hmac.compare_digest(provided.encode(), expected.encode()):
            raise InvalidApiKey()
        return True
