"""Typed access to environment variables (.env.local locally or .env.docker in Compose, R13)."""

import os

from django.core.exceptions import ImproperlyConfigured

_REQUIRED = object()
PLACEHOLDER_PREFIX = "CHANGE-ME"


def env_str(name, default=_REQUIRED):
    value = os.environ.get(name)
    if value is None or value.strip() == "":
        if default is _REQUIRED:
            raise ImproperlyConfigured(f"Setting {name} is required. Set it in .env.local or .env.docker.")
        return default
    return value.strip()


def env_int(name, default):
    raw = env_str(name, None)
    if raw is None:
        return default
    try:
        return int(raw)
    except ValueError as exc:
        raise ImproperlyConfigured(f"Setting {name} must be an integer, got {raw!r}.") from exc


def env_float(name, default):
    raw = env_str(name, None)
    if raw is None:
        return default
    try:
        return float(raw)
    except ValueError as exc:
        raise ImproperlyConfigured(f"Setting {name} must be a number, got {raw!r}.") from exc


def env_bool(name, default):
    raw = env_str(name, None)
    if raw is None:
        return default
    value = raw.lower()
    if value in {"1", "true", "yes", "on"}:
        return True
    if value in {"0", "false", "no", "off"}:
        return False
    raise ImproperlyConfigured(f"Setting {name} must be true or false, got {raw!r}.")


def env_list(name, default):
    raw = env_str(name, None)
    if raw is None:
        return list(default)
    return [item.strip() for item in raw.split(",") if item.strip()]


def find_placeholders(values):
    """Return the names whose value still starts with the CHANGE-ME placeholder."""
    return sorted(name for name, value in values.items() if str(value or "").startswith(PLACEHOLDER_PREFIX))
