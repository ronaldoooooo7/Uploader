"""Upload API errors with stable codes (see AGENTS.md §7)."""

from rest_framework import status

from core.exceptions import ApiError


class UploadSlotsFull(ApiError):
    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    default_code = "upload_slots_full"
    default_detail = "The maximum number of simultaneous uploads is reached. You cannot upload right now; please try again later."


class InsufficientStorage(ApiError):
    status_code = status.HTTP_507_INSUFFICIENT_STORAGE
    default_code = "insufficient_storage"
    default_detail = "There is not enough free space in storage for this file."


class StorageUnavailable(ApiError):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_code = "storage_unavailable"
    default_detail = "The file storage is not reachable right now. Please try again later."


class FileTooLarge(ApiError):
    status_code = status.HTTP_400_BAD_REQUEST
    default_code = "file_too_large"
    default_detail = "The file is larger than the storage can accept in one object."


class FileTypeNotAllowed(ApiError):
    status_code = status.HTTP_415_UNSUPPORTED_MEDIA_TYPE
    default_code = "file_type_not_allowed"
    default_detail = "Files of this type are not accepted."


class DuplicateUpload(ApiError):
    status_code = status.HTTP_409_CONFLICT
    default_code = "duplicate_upload"
    default_detail = "A file with the same name and size has already been submitted."


class InvalidPartNumbers(ApiError):
    status_code = status.HTTP_400_BAD_REQUEST
    default_code = "invalid_part_numbers"
    default_detail = "Part numbers are out of range or repeated."


class UploadPaused(ApiError):
    status_code = status.HTTP_409_CONFLICT
    default_code = "upload_paused"
    default_detail = "This upload is paused. Resume it to continue."


class UploadNotActive(ApiError):
    status_code = status.HTTP_409_CONFLICT
    default_code = "upload_not_active"
    default_detail = "This upload is not in progress."


class UploadNotResumable(ApiError):
    status_code = status.HTTP_409_CONFLICT
    default_code = "upload_not_resumable"
    default_detail = "Only unfinished uploads can be resumed."


class FileMismatch(ApiError):
    status_code = status.HTTP_409_CONFLICT
    default_code = "file_mismatch"
    default_detail = "The selected file does not match this upload (name, size or last-modified time differ)."


class PartsMissing(ApiError):
    status_code = status.HTTP_409_CONFLICT
    default_code = "parts_missing"
    default_detail = "Some parts are missing or incomplete in storage; upload them before completing."


class UploadExpired(ApiError):
    status_code = status.HTTP_410_GONE
    default_code = "upload_expired"
    default_detail = "This upload has expired and can no longer be resumed. Please upload the file again."


class NotEditable(ApiError):
    status_code = status.HTTP_409_CONFLICT
    default_code = "not_editable"
    default_detail = "This file can no longer be changed because it has been handed to the reader."


class UploadNotDeletable(ApiError):
    status_code = status.HTTP_409_CONFLICT
    default_code = "upload_not_deletable"
    default_detail = "Only unfinished uploads can be deleted."
