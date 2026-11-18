from django.conf import settings
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from uploads.views import StatsView

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("core.urls")),
    path("api/auth/", include("accounts.urls")),
    path("api/uploads/", include("uploads.urls")),
    path("api/stats/", StatsView.as_view(), name="stats"),
    path("api/reader/", include("reader.urls")),
    path("api/offline-technology-properties/", include("offline_technology.urls")),
    path("api/elastic/", include("elastic.urls")),
]

if settings.API_DOCS_ENABLED:  # D41
    urlpatterns += [
        path("api/schema/", SpectacularAPIView.as_view(), name="api-schema"),
        path("api/docs/", SpectacularSwaggerView.as_view(url_name="api-schema"), name="api-docs"),
    ]
