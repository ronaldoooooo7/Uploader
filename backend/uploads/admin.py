from django.contrib import admin

from .models import UploadedFile


@admin.register(UploadedFile)
class UploadedFileAdmin(admin.ModelAdmin):
    list_display = ("display_name", "state", "priority", "size_bytes", "uploaded_bytes", "created_by", "created_at")
    list_filter = ("state", "priority")
    search_fields = ("display_name", "original_filename", "object_key")
    readonly_fields = [f.name for f in UploadedFile._meta.fields]
