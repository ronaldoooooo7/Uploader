from django.urls import path

from .views import ElasticRecordsView

urlpatterns = [
    path("records/", ElasticRecordsView.as_view(), name="elastic-records"),
]
