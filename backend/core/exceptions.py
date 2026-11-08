"""API errors. Every error response is JSON: {"code": "<stable_code>", "detail": "<text>", ...}."""

from django.http import Http404
from rest_framework import exceptions, status
from rest_framework.views import exception_handler


class ApiError(exceptions.APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_code = "error"
    default_detail = "Request failed."

    def __init__(self, detail=None, *, extra=None):
        super().__init__(detail or self.default_detail, self.default_code)
        self.extra = extra or {}


def _code_of(exc):
    if isinstance(exc, ApiError):
        return exc.default_code
    if isinstance(exc, Http404):
        return "not_found"
    detail = getattr(exc, "detail", None)
    if isinstance(detail, dict) and "code" in detail:
        return str(detail["code"])
    code = getattr(detail, "code", None)
    if code:
        return str(code)
    return getattr(exc, "default_code", "error")


def _text_of(data):
    if isinstance(data, dict):
        return str(data.get("detail", "Request failed."))
    if isinstance(data, list):
        return " ".join(str(item) for item in data)
    return str(data)


def api_exception_handler(exc, context):
    response = exception_handler(exc, context)
    if response is None:
        return None

    if isinstance(exc, exceptions.ValidationError):
        response.data = {"code": "validation_error", "detail": "Invalid input.", "errors": response.data}
    elif isinstance(exc, ApiError):
        response.data = {"code": exc.default_code, "detail": str(exc.detail), **exc.extra}
    else:
        response.data = {"code": _code_of(exc), "detail": _text_of(response.data)}
    return response
