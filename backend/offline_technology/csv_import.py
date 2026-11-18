import csv
from io import TextIOWrapper
from itertools import islice

from django.core.files.uploadhandler import FileUploadHandler
from django.db import connection, transaction
from rest_framework.exceptions import ValidationError

from core.exceptions import ApiError

from .models import TechnologyProperty
from .serializers import TechnologyPropertySerializer

MAX_CSV_BYTES = 10 * 1024 * 1024
BATCH_SIZE = 500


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
    first = True
    try:
        for row in reader:
            if not row:
                continue
            if len(row) != 2:
                raise ValidationError({"file": f"Line {reader.line_num} must contain exactly two columns."})
            values = [value.strip() for value in row]
            if first and [value.lower() for value in values] == ["pattern", "technology"]:
                first = False
                continue
            first = False
            try:
                yield (
                    fields["pattern"].run_validation(values[0]),
                    fields["technology"].run_validation(values[1]),
                )
            except ValidationError as exc:
                raise ValidationError({"file": f"Line {reader.line_num}: {exc.detail[0]}"}) from exc
    except (UnicodeDecodeError, csv.Error) as exc:
        raise ValidationError({"file": "Use a valid UTF-8 CSV file with exactly two columns."}) from exc


@transaction.atomic
def import_csv(upload):
    if upload.size > MAX_CSV_BYTES:
        raise CsvTooLarge()
    total = inserted = 0
    table = connection.ops.quote_name(TechnologyProperty._meta.db_table)
    text = TextIOWrapper(upload.file, encoding="utf-8-sig", newline="")
    try:
        records = _records(text)
        with connection.cursor() as cursor:
            # Serialize bounded imports so overlapping batches cannot deadlock each other.
            cursor.execute(f"LOCK TABLE {table} IN SHARE ROW EXCLUSIVE MODE")
            while batch := list(islice(records, BATCH_SIZE)):
                patterns, technologies = zip(*batch)
                cursor.execute(
                    f"INSERT INTO {table} (pattern, technology) "
                    "SELECT * FROM unnest(%s::varchar[], %s::varchar[]) "
                    "ON CONFLICT (pattern, technology) DO NOTHING",
                    (list(patterns), list(technologies)),
                )
                total += len(batch)
                inserted += cursor.rowcount
    finally:
        text.detach()
    return {"total": total, "inserted": inserted, "duplicates": total - inserted}
