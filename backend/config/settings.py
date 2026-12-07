"""Django settings. Every critical value comes from the root .env (R13); see .env.example."""

from datetime import timedelta
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

from .env import env_bool, env_float, env_int, env_list, env_str, find_placeholders

BASE_DIR = Path(__file__).resolve().parent.parent  # backend/
REPO_ROOT = BASE_DIR.parent

# Local runs read the root .env. In Docker the variables come from compose; real
# environment variables always win over the file.
load_dotenv(REPO_ROOT / ".env", override=False)

# ---------------------------------------------------------------------------- core
DEBUG = env_bool("DJANGO_DEBUG", False)
SECRET_KEY = env_str("DJANGO_SECRET_KEY")
# localhost entries are always allowed so container health checks keep working.
ALLOWED_HOSTS = list(dict.fromkeys(env_list("DJANGO_ALLOWED_HOSTS", []) + ["localhost", "127.0.0.1"]))
CORS_ALLOWED_ORIGINS = env_list("DJANGO_CORS_ALLOWED_ORIGINS", [])
CSRF_TRUSTED_ORIGINS = env_list("DJANGO_CSRF_TRUSTED_ORIGINS", [])

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.postgres",
    "rest_framework",
    "drf_spectacular",
    "drf_spectacular_sidecar",  # Swagger UI files served locally (no CDN; internet may be limited)
    "corsheaders",
    "core",
    "accounts",
    "offline_technology",
    "audit_inventory",
    "uploads",
    "reader",
    "elastic",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

# ------------------------------------------------------------------------ database
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "HOST": env_str("POSTGRES_HOST", "localhost"),
        "PORT": env_int("POSTGRES_PORT", 5432),
        "NAME": env_str("POSTGRES_DB", "uploader"),
        "USER": env_str("POSTGRES_USER", "uploader"),
        "PASSWORD": env_str("POSTGRES_PASSWORD"),
        "CONN_MAX_AGE": env_int("DB_CONN_MAX_AGE_SECONDS", 60),
        "CONN_HEALTH_CHECKS": True,
        "OPTIONS": {"connect_timeout": 5},
    }
}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
]

# ------------------------------------------------------------------ i18n / static
LANGUAGE_CODE = "en-us"
TIME_ZONE = env_str("TIME_ZONE", "UTC")
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

# ---------------------------------------------------------------------------- API
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "accounts.authentication.AccountAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PAGINATION_CLASS": "core.pagination.StandardPagination",
    "PAGE_SIZE": 20,
    "EXCEPTION_HANDLER": "core.exceptions.api_exception_handler",
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
}

# ---------------------------------------------------------------- API docs (D41)
# Swagger UI at /api/docs/, OpenAPI schema at /api/schema/.
API_DOCS_ENABLED = env_bool("API_DOCS_ENABLED", True)
SPECTACULAR_SETTINGS = {
    "TITLE": "Uploader API",
    "DESCRIPTION": (
        "Resumable uploads to MinIO, the read queue for the reader service, dashboard stats and "
        "Elasticsearch data.\n\n"
        "**Users:** call `POST /api/auth/token/`, then press *Authorize* and paste the `access` token "
        "(jwtAuth).\n\n**Reader:** use the `X-API-Key` header (ReaderApiKey).\n\n"
        "Errors are always JSON: `{\"code\": \"<stable_code>\", \"detail\": \"<text>\", ...}`."
    ),
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "SERVE_PERMISSIONS": ["rest_framework.permissions.AllowAny"],
    "SERVE_AUTHENTICATION": [],
    "SWAGGER_UI_DIST": "SIDECAR",
    "SWAGGER_UI_FAVICON_HREF": "SIDECAR",
    "REDOC_DIST": "SIDECAR",
    "SWAGGER_UI_SETTINGS": {"persistAuthorization": True, "displayRequestDuration": True},
    "COMPONENT_SPLIT_REQUEST": True,
    "APPEND_COMPONENTS": {
        "securitySchemes": {"ReaderApiKey": {"type": "apiKey", "in": "header", "name": "X-API-Key"}}
    },
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=env_int("JWT_ACCESS_TOKEN_MINUTES", 15)),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=env_int("JWT_REFRESH_TOKEN_DAYS", 7)),
    # Each refresh returns a new refresh token, so an active session (e.g. a days-long
    # upload) keeps working. No blacklist table (keeps the DB small).
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": False,
    "UPDATE_LAST_LOGIN": True,
    "AUTH_HEADER_TYPES": ("Bearer",),
}

LOGIN_MAX_FAILURES = max(1, env_int("LOGIN_MAX_FAILURES", 5))
LOGIN_LOCKOUT_MINUTES = max(1, env_int("LOGIN_LOCKOUT_MINUTES", 15))

# ----------------------------------------------------------------- initial admin
ADMIN_USERNAME = env_str("ADMIN_USERNAME", "admin")
ADMIN_PASSWORD = env_str("ADMIN_PASSWORD", "")
ADMIN_EMAIL = env_str("ADMIN_EMAIL", "")

# -------------------------------------------------------------------------- MinIO
MINIO = {
    "ENDPOINT": env_str("MINIO_ENDPOINT", "http://localhost:9000"),
    # Empty = the host name the user opened the UI with + MINIO_API_PORT (D40).
    "PUBLIC_ENDPOINT": env_str("MINIO_PUBLIC_ENDPOINT", ""),
    "PUBLIC_PORT": env_int("MINIO_API_PORT", 9000),
    "ACCESS_KEY": env_str("MINIO_ROOT_USER", ""),
    "SECRET_KEY": env_str("MINIO_ROOT_PASSWORD", ""),
    "REGION": env_str("MINIO_REGION", "us-east-1"),
    "BUCKET": env_str("MINIO_BUCKET", "uploads"),
    # true = the browser reaches the file storage THROUGH the UI's own origin: the signed
    # part/download URLs point at http://<UI-origin>/{BUCKET}/... and the UI's web server
    # (nginx / Vite) proxies them to MinIO (D45). F12 then never shows MinIO's address and
    # MinIO's port can stay closed to browsers. The proxy location must match BUCKET.
    "SAME_ORIGIN_BROWSER": env_bool("MINIO_SAME_ORIGIN_BROWSER", False),
    "CONNECT_TIMEOUT_SECONDS": env_float("MINIO_CONNECT_TIMEOUT_SECONDS", 5),
    "READ_TIMEOUT_SECONDS": env_float("MINIO_READ_TIMEOUT_SECONDS", 60),
}

# ------------------------------------------------------------------------ uploads
UPLOADS = {
    "MAX_CONCURRENT": env_int("MAX_CONCURRENT_UPLOADS", 3),
    "PART_SIZE_MB": env_int("UPLOAD_PART_SIZE_MB", 16),
    "STALL_TIMEOUT_MINUTES": env_int("UPLOAD_STALL_TIMEOUT_MINUTES", 30),
    "EXPIRY_DAYS": env_int("UPLOAD_EXPIRY_DAYS", 7),
    "PART_URL_EXPIRY_MINUTES": env_int("UPLOAD_PART_URL_EXPIRY_MINUTES", 60),
    "HEARTBEAT_SECONDS": env_int("UPLOAD_HEARTBEAT_SECONDS", 60),
    # Accepted file extensions; empty = accept any file (normalized in services.allowed_extensions).
    "ALLOWED_EXTENSIONS": env_list("UPLOAD_ALLOWED_EXTENSIONS", []),
    "MAX_PART_URLS_PER_REQUEST": 100,
    "STORAGE_CHECK_ENABLED": env_bool("STORAGE_CHECK_ENABLED", True),
    "STORAGE_SAFETY_MARGIN_PERCENT": env_float("STORAGE_SAFETY_MARGIN_PERCENT", 5),
    "DUPLICATE_HASH_CHECKER": env_bool("dublicate_hash_checker", True),
}

# ------------------------------------------------------------------ Engine catalog
ENGINE_CATALOG = {
    "URL": env_str("ENGINE_BASE_URL", ""),
    "API_KEY": env_str("ENGINE_API_KEY", ""),
    "TIMEOUT_SECONDS": env_float("ENGINE_TIMEOUT_SECONDS", 10),
}

# ------------------------------------------------------------------------- reader
READER = {
    # one static key, both directions (D8): reader -> new_file, uploader -> reader status API
    "API_KEY": env_str("READER_API_KEY", ""),
    "STATUS_URL": env_str("READER_STATUS_URL", ""),
    "POLL_INTERVAL_MINUTES": env_int("READER_STATUS_POLL_INTERVAL_MINUTES", 5),
    "TIMEOUT_SECONDS": env_float("READER_STATUS_TIMEOUT_SECONDS", 10),
    # S3 presigned URLs are valid for at most 7 days (168 h)
    "DOWNLOAD_URL_EXPIRY_HOURS": min(env_int("READER_DOWNLOAD_URL_EXPIRY_HOURS", 168), 168),
}

# ------------------------------------------------------------------ elasticsearch
# Plain REST (`_search`), so any Elasticsearch major version works (D32). A wrong value here
# only breaks the Elastic page (HTTP 503), never the uploader (D34).
ALLOW_TEST_FIXTURES = env_bool("ALLOW_TEST_FIXTURES", False)
ELASTIC = {
    "DATA_SOURCE": env_str("ELASTIC_DATA_SOURCE", "sample") if ALLOW_TEST_FIXTURES else "elastic",
    "URL": env_str("ELASTIC_URL", "http://elasticsearch:9200"),
    "INDEX": env_str("ELASTIC_INDEX", ""),
    "USERNAME": env_str("ELASTIC_USERNAME", ""),
    "PASSWORD": env_str("ELASTIC_PASSWORD", ""),
    "API_KEY": env_str("ELASTIC_API_KEY", ""),  # wins over username/password when set
    "VERIFY_CERTS": env_bool("ELASTIC_VERIFY_CERTS", True),
    "CA_CERTS": env_str("ELASTIC_CA_CERTS", ""),
    "TIMEOUT_SECONDS": env_float("ELASTIC_TIMEOUT_SECONDS", 10),
    "FIELDS": env_list("ELASTIC_FIELDS", ["timestamp", "source", "event", "count"]),
    "SORT_FIELD": env_str("ELASTIC_SORT_FIELD", "timestamp"),
}
CREDENTIAL_DATA_SOURCE = env_str("CREDENTIAL_DATA_SOURCE", "sample") if ALLOW_TEST_FIXTURES else "elastic"
CREDENTIAL_ELASTIC_INDEX = env_str("CREDENTIAL_ELASTIC_INDEX", "")
AUDIT_SAMPLE_PROGRESS = env_bool("AUDIT_SAMPLE_PROGRESS", False)

# ------------------------------------------------------------------------- stats
# MinIO capacity shown on the dashboard is cached this long (fewer admin calls).
STATS_STORAGE_CACHE_SECONDS = env_int("STATS_STORAGE_CACHE_SECONDS", 30)

# ------------------------------------------------------------------------- worker
WORKER_TICK_SECONDS = env_int("WORKER_TICK_SECONDS", 60)

# ------------------------------------------------------------------------ logging
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"plain": {"format": "%(asctime)s %(levelname)s %(name)s: %(message)s"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "plain"}},
    "root": {"handlers": ["console"], "level": env_str("LOG_LEVEL", "INFO")},
}

# ------------------------------------------------- refuse unsafe production config
if not DEBUG:
    _left = find_placeholders(
        {
            "DJANGO_SECRET_KEY": SECRET_KEY,
            "POSTGRES_PASSWORD": DATABASES["default"]["PASSWORD"],
            "MINIO_ROOT_USER": MINIO["ACCESS_KEY"],
            "MINIO_ROOT_PASSWORD": MINIO["SECRET_KEY"],
            "ADMIN_PASSWORD": ADMIN_PASSWORD,
            "READER_API_KEY": READER["API_KEY"],
        }
    )
    if _left:
        raise ImproperlyConfigured(
            "These .env values still contain the CHANGE-ME placeholder: " + ", ".join(_left)
        )
