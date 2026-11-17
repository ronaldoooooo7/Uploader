from django.contrib import admin
from django.contrib.admin.forms import AdminAuthenticationForm
from django.contrib.auth import get_user_model
from django.contrib.auth.admin import UserAdmin
from django.contrib.auth.signals import user_logged_in
from django.core.exceptions import ValidationError
from django.db import transaction
from django.dispatch import receiver
from django.shortcuts import redirect

from .authentication import security_for
from .login import authenticate_with_lockout


class UploaderAdminAuthenticationForm(AdminAuthenticationForm):
    def clean(self):
        username = self.cleaned_data.get("username")
        password = self.cleaned_data.get("password")
        if username is not None and password:
            with transaction.atomic():
                self.user_cache, wait = authenticate_with_lockout(self.request, username, password)
                if self.user_cache is not None:
                    security = security_for(self.user_cache)
                    self.user_cache.login_session_version = security.session_version if security else 0
            if wait:
                raise ValidationError("Too many failed attempts. Try again later.", code="throttled")
            if self.user_cache is None:
                raise self.get_invalid_login_error()
            if not self.user_cache.is_superuser:
                raise self.get_invalid_login_error()
            self.confirm_login_allowed(self.user_cache)
            security = security_for(self.user_cache)
            if security and security.force_password_change:
                raise ValidationError("Sign in to Uploader to change your password first.")
        return self.cleaned_data


@receiver(user_logged_in)
def store_session_version(sender, request, user, **kwargs):
    security = security_for(user)
    request.session["uploader_session_version"] = getattr(
        user, "login_session_version", security.session_version if security else 0,
    )


def has_admin_permission(request):
    user = request.user
    if not user.is_active or not user.is_staff or not user.is_superuser:
        return False
    security = security_for(user)
    return (
        not security
        or not security.force_password_change
        and request.session.get("uploader_session_version", 0) == security.session_version
    )


def change_password_in_uploader(request):
    return redirect("/change-password")


User = get_user_model()
admin.site.password_change = change_password_in_uploader
admin.site.login_form = UploaderAdminAuthenticationForm
admin.site.has_permission = has_admin_permission
admin.site.unregister(User)


@admin.register(User)
class ManagedUserAdmin(UserAdmin):
    """Account mutations go through the API so sessions and multipart uploads are revoked."""

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
