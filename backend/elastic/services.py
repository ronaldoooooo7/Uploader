from django.conf import settings

from . import client
from .client import ElasticNotConfigured


def column_label(field):
    return field.lstrip("@_").replace("_", " ").replace(".", " ").strip().title() or field


def get_records(page, page_size):
    """Rows for the Elastic endpoint; the UI renders whatever `columns` says (D13)."""
    cfg = settings.ELASTIC
    fields = cfg["FIELDS"]
    if not fields:
        raise ElasticNotConfigured("ELASTIC_FIELDS is empty.")
    total, lower_bound, results = client.search(cfg, page, page_size)
    return {
        "source": "elastic",
        "columns": [{"key": f, "label": column_label(f)} for f in fields],
        "count": total,
        "count_is_lower_bound": lower_bound,
        "page": page,
        "page_size": page_size,
        "results": results,
    }
