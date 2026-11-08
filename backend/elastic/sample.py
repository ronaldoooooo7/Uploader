"""Built-in sample data for the Elastic page until real data exists (FR18, FR19, D36).

Deterministic: the same 250 rows every time, newest first. The four columns are placeholders
until the real document shape is known.
"""

import random
from datetime import datetime, timedelta, timezone

SAMPLE_FIELDS = ["timestamp", "source", "event", "count"]
SAMPLE_SIZE = 250
_SOURCES = ["reader", "parser", "validator", "indexer"]
_EVENTS = ["file_read", "lines_accepted", "lines_rejected", "file_indexed", "batch_saved"]
_NEWEST = datetime(2026, 11, 1, tzinfo=timezone.utc)

# Mapping used when the sample rows are loaded into a real index (elastic_load_sample).
SAMPLE_MAPPING = {
    "properties": {
        "timestamp": {"type": "date"},
        "source": {"type": "keyword"},
        "event": {"type": "keyword"},
        "count": {"type": "long"},
    }
}


def sample_rows():
    rnd = random.Random(20261107)
    rows = []
    for i in range(SAMPLE_SIZE):
        moment = _NEWEST - timedelta(minutes=17 * i)
        rows.append(
            {
                "timestamp": moment.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "source": rnd.choice(_SOURCES),
                "event": rnd.choice(_EVENTS),
                "count": rnd.randint(1, 50_000),
            }
        )
    return rows
