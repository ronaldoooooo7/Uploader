import csv
from io import TextIOWrapper

from django.core.files.uploadhandler import FileUploadHandler
from rest_framework.exceptions import ValidationError

from core.exceptions import ApiError

from .catalog import import_properties
from .serializers import CatalogSensitivity, TechnologyPropertySerializer

MAX_CSV_BYTES = 10 * 1024 * 1024


class CsvTooLarge(ApiError):
    status_code = 413
    default_code = "csv_too_large"
    default_detail = "Choose a CSV file of 10 MB or less."


class CsvSizeLimitHandler(FileUploadHandler):
    """Reject oversized files during multipart parsing, before spooling the entire body."""

    def __init__(self, request):
        super().__init__(request)
        self.received = 0

    def receive_data_chunk(self, raw_data, start):
        self.received += len(raw_data)
        if self.received > MAX_CSV_BYTES:
            raise CsvTooLarge()
        return raw_data

    def file_complete(self, file_size):
        return None


def _records(text):
    reader = csv.reader(text, strict=True)
    fields = TechnologyPropertySerializer().fields
    header = ("pattern", "technology", "sensitivity")
    first = True
    try:
        for row in reader:
            if not row:
                continue
            if len(row) not in (2, 3):
                raise ValidationError({
                    "file": f"Line {reader.line_num} must contain two or three columns.",
                })
            values = [value.strip() for value in row]
            columns = tuple(value.lower() for value in values)
            if first and (columns == header[:len(values)] or columns == ("path pattern", *header[1:len(values)])):
                first = False
                continue
            first = False
            try:
                sensitivity = values[2] if len(values) == 3 else ""
                yield {
                    "pattern": fields["pattern"].run_validation(values[0]),
                    "technology": fields["technology"].run_validation(values[1]),
                    "sensitivity": (
                        fields["sensitivity"].run_validation(sensitivity)
                        if sensitivity else CatalogSensitivity.MEDIUM
                    ),
                }
            except ValidationError as exc:
                raise ValidationError({"file": f"Line {reader.line_num}: {exc.detail[0]}"}) from exc
    except (UnicodeDecodeError, csv.Error) as exc:
        raise ValidationError({"file": "Use a valid UTF-8 CSV file with two or three columns."}) from exc


def import_csv(upload):
    if upload.size > MAX_CSV_BYTES:
        raise CsvTooLarge()
    text = TextIOWrapper(upload.file, encoding="utf-8-sig", newline="")
    try:
        # Validate every row before sending the first write to Engine.
        rows = list(_records(text))
    finally:
        text.detach()
    return import_properties(rows)
