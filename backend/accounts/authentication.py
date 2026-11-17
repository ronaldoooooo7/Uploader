from django.contrib.auth import get_user_model
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.utils import get_md5_hash_password

from .models import AccountSecurity


class PasswordChangeRequired(PermissionDenied):
    status_code = 403
    default_code = "password_change_required"
    default_detail = "Change your password to continue."


def security_for(user):
    return AccountSecurity.objects.filter(user_id=user.pk).first()


def session_claims(user, security):
    return {
        "session_version": security.session_version if security else 0,
        "password_version": get_md5_hash_password(user.password),
    }


def validate_session(user, token):
    if user is not None and user.is_active:
        security = security_for(user)
        if all(token.get(key) == value for key, value in session_claims(user, security).items()):
            return security
    raise AuthenticationFailed("This session has ended.", code="session_revoked")


def issue_refresh(user):
    token = RefreshToken.for_user(user)
    for key, value in session_claims(user, security_for(user)).items():
        token[key] = value
    return token


class AccountAuthentication(JWTAuthentication):
    def authenticate(self, request):
        result = super().authenticate(request)
        if result is None:
            return None
        user, token = result
        # Upload mutations hold the same owner lock as account deactivation.
        view = request.parser_context.get("view")
        if getattr(view, "lock_account", False) and request.method in {"POST", "PATCH"}:
            user = get_user_model().objects.select_for_update().filter(pk=user.pk).first()
        security = validate_session(user, token)
        if security and security.force_password_change and not getattr(view, "allow_password_change_pending", False):
            raise PasswordChangeRequired()
        return user, token
