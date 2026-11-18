from django.urls import path

from .views import (
    CsvImportView,
    TechnologyPropertyDetailView,
    TechnologyPropertyListView,
    TechnologySuggestionsView,
)

urlpatterns = [
    path("", TechnologyPropertyListView.as_view(), name="offline-technology-list"),
    path("suggestions/", TechnologySuggestionsView.as_view(), name="offline-technology-suggestions"),
    path("import/", CsvImportView.as_view(), name="offline-technology-import"),
    path("<int:pk>/", TechnologyPropertyDetailView.as_view(), name="offline-technology-detail"),
]
