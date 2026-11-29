from django.urls import path

from . import views

urlpatterns = [
    path("", views.UploadListCreateView.as_view(), name="upload-list"),
    path("config/", views.UploadConfigView.as_view(), name="upload-config"),
    path("refresh-reader-status/", views.RefreshReaderStatusView.as_view(), name="upload-refresh-reader-status"),
    path("<uuid:pk>/", views.UploadDetailView.as_view(), name="upload-detail"),
    path("<uuid:pk>/parts/", views.UploadPartsView.as_view(), name="upload-parts"),
    path("<uuid:pk>/progress/", views.UploadProgressView.as_view(), name="upload-progress"),
    path("<uuid:pk>/resume/", views.UploadResumeView.as_view(), name="upload-resume"),
    path("<uuid:pk>/complete/", views.UploadCompleteView.as_view(), name="upload-complete"),
]
