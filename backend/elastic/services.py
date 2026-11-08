from django.conf import settings

from . import client
from .client import ElasticNotConfigured
from .sample import SAMPLE_FIELDS, sample_rows


def column_label(field):
    return field.lstrip("@_").replace("_", " ").replace(".", " ").strip().title() or field


def get_records(page, page_size):
    """Rows for the Elastic page; the UI renders whatever `columns` says (D13)."""
    cfg = settings.ELASTIC
    source = cfg["DATA_SOURCE"]
    if source == "sample":
        rows = sample_rows()
        fields = SAMPLE_FIELDS
        start = (page - 1) * page_size
        total, lower_bound, results = len(rows), False, rows[start : start + page_size]
    elif source == "elastic":
        fields = cfg["FIELDS"]
        if not fields:
            raise ElasticNotConfigured("ELASTIC_FIELDS is empty.")
        total, lower_bound, results = client.search(cfg, page, page_size)
    else:
        raise ElasticNotConfigured(f"ELASTIC_DATA_SOURCE must be 'sample' or 'elastic', got {source!r}.")
    return {
        "source": source,
        "columns": [{"key": f, "label": column_label(f)} for f in fields],
        "count": total,
        "count_is_lower_bound": lower_bound,
        "page": page,
        "page_size": page_size,
        "results": results,
    }
