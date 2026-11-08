from django.urls import path

from .views import NewFileView

urlpatterns = [
    path("new_file/", NewFileView.as_view(), name="reader-new-file"),
]
