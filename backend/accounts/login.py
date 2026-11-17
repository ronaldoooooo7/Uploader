from datetime import timedelta

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model
from django.utils import timezone

from .models import LoginAttempt


def authenticate_with_lockout(request, username, password):
    """Return (user, lockout seconds); the caller owns the database transaction."""
    attempt, _ = LoginAttempt.objects.select_for_update().get_or_create(username=username.casefold()[:150])
    now = timezone.now()
    if attempt.locked_until:
        if attempt.locked_until > now:
            return None, (attempt.locked_until - now).total_seconds()
        attempt.failures = 0
        attempt.locked_until = None

    # Django may upgrade a password hash on successful authentication.
    # Acquire the account lock first so an upgrade cannot overwrite a new password.
    users = get_user_model().objects.select_for_update()
    current = users.filter(username=username).first()
    user = authenticate(request=request, username=username, password=password)
    if user is not None and current and user.pk == current.pk:
        attempt.delete()
        return user, 0

    attempt.failures += 1
    if attempt.failures >= settings.LOGIN_MAX_FAILURES:
        attempt.locked_until = now + timedelta(minutes=settings.LOGIN_LOCKOUT_MINUTES)
    attempt.save()
    return None, (attempt.locked_until - now).total_seconds() if attempt.locked_until else 0
