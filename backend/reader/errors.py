from rest_framework import status

from core.exceptions import ApiError


class InvalidApiKey(ApiError):
    status_code = status.HTTP_401_UNAUTHORIZED
    default_code = "invalid_api_key"
    default_detail = "Missing or wrong X-API-Key header."


class FileInReading(ApiError):
    """D9 / FR12: the reader must finish its current file before it gets a new one."""

    status_code = status.HTTP_409_CONFLICT
    default_code = "file_in_reading"
    default_detail = "A file is already being read. Finish it before asking for a new file."
