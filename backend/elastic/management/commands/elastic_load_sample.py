import json

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from elastic import client
from elastic.client import ElasticError
from elastic.sample import SAMPLE_MAPPING, sample_rows


class Command(BaseCommand):
    help = (
        "Load the built-in sample rows into an Elasticsearch index (ELASTIC_INDEX or --index), "
        "to try the real connection before other services write data."
    )

    def add_arguments(self, parser):
        parser.add_argument("--index", help="Index name (default: ELASTIC_INDEX).")
        parser.add_argument("--recreate", action="store_true", help="Delete the index first if it exists.")

    def handle(self, *args, index=None, recreate=False, **options):
        cfg = settings.ELASTIC
        index = index or cfg["INDEX"]
        if not index:
            raise CommandError("No index: set ELASTIC_INDEX or pass --index.")
        path = client.index_path(index)
        try:
            if recreate:
                try:
                    client.request(cfg, "DELETE", path)
                except ElasticError as exc:
                    if exc.status != 404:
                        raise
            try:
                client.request(cfg, "PUT", path, {"mappings": SAMPLE_MAPPING})
            except ElasticError as exc:
                if exc.status != 400 or "resource_already_exists" not in str(exc):
                    raise
            lines = []
            for number, row in enumerate(sample_rows(), start=1):
                lines.append(json.dumps({"index": {"_index": index, "_id": str(number)}}))
                lines.append(json.dumps(row))
            result = client.request(cfg, "POST", "/_bulk?refresh=wait_for", "\n".join(lines) + "\n", ndjson=True)
        except ElasticError as exc:
            raise CommandError(f"Elasticsearch: {exc}") from exc
        if result.get("errors"):
            raise CommandError("Some sample rows were rejected by Elasticsearch.")
        self.stdout.write(f"Loaded {len(result.get('items', []))} sample rows into '{index}'.")
