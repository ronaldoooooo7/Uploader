from django.db import connection, transaction
from rest_framework.exceptions import NotFound, ValidationError

from core.exceptions import ApiError

from . import engine_client
from .serializers import CatalogSensitivity, normalize_value

CATALOG_LOCK_ID = 7_420_003


class DuplicatePair(ApiError):
    status_code = 409
    default_code = "duplicate_technology_property"
    default_detail = "This pattern and technology combination already exists."


def _lock_writes():
    # Serialize read-before-write checks across Uploader workers using this database.
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(%s)", [CATALOG_LOCK_ID])


def _property(endpoint, technology):
    return {
        "id": endpoint["id"],
        "pattern": endpoint["path"],
        "technology": technology,
        "sensitivity": endpoint["sensitivity"],
    }


def _pair(row):
    return normalize_value(row["pattern"]), normalize_value(row["technology"])


def _technologies():
    return {row["id"]: row["name"] for row in engine_client.collection("technologies/")}


def _properties(technologies):
    for row in engine_client.collection("endpoints/"):
        technology = technologies.get(row["technologyId"])
        if technology is None:
            # A technology created during the paginated reads can appear in the newer snapshot.
            technology = engine_client.request("GET", f"technologies/{row['technologyId']}/")["name"]
            technologies[row["technologyId"]] = technology
        yield _property(row, technology)


def list_properties():
    return list(_properties(_technologies()))


def get_property(pk):
    row = engine_client.request("GET", f"endpoints/{pk}/")
    technology = engine_client.request("GET", f"technologies/{row['technologyId']}/")
    return _property(row, technology["name"])


def _technology_index(technologies):
    result = {}
    for pk, name in sorted(technologies.items()):
        result.setdefault(normalize_value(name), (pk, name))
    return result


def _resolve_technology(name, index):
    if name not in index:
        try:
            row = engine_client.request("POST", "technologies/", payload={"name": name})
        except ValidationError as exc:
            # Another Engine client can create the same name after we read the catalog.
            if "technology" not in exc.detail:
                raise
            row = next(engine_client.collection("technologies/", name=name), None)
            if row is None:
                raise exc
        index[name] = row["id"], row["name"]
    return index[name]


def _create_endpoint(fields, technologies):
    technology_id, name = _resolve_technology(fields["technology"], technologies)
    row = engine_client.request("POST", "endpoints/", payload={
        "path": fields["pattern"],
        "technologyId": technology_id,
        "sensitivity": fields["sensitivity"],
    })
    return _property(row, name)


@transaction.atomic
def save_property(fields, pk=None):
    _lock_writes()
    technologies = _technologies()
    properties = list(_properties(technologies))
    current = next((row for row in properties if row["id"] == pk), None)
    if pk is not None and current is None:
        raise NotFound()
    desired = {"sensitivity": CatalogSensitivity.MEDIUM, **(current or {}), **fields}
    pair = _pair(desired)
    if current is None or pair != _pair(current):
        if any(_pair(row) == pair for row in properties):
            raise DuplicatePair()
    if current is None:
        return _create_endpoint(desired, _technology_index(technologies))

    name = current["technology"]
    payload = {}
    if "pattern" in fields:
        payload["path"] = fields["pattern"]
    if "sensitivity" in fields:
        payload["sensitivity"] = fields["sensitivity"]
    if pair[1] != normalize_value(name):
        payload["technologyId"], name = _resolve_technology(pair[1], _technology_index(technologies))
    if not payload:
        return current
    row = engine_client.request("PATCH", f"endpoints/{pk}/", payload=payload)
    return _property(row, name)


@transaction.atomic
def delete_property(pk):
    _lock_writes()
    engine_client.request("DELETE", f"endpoints/{pk}/")


@transaction.atomic
def import_properties(rows):
    total = len(rows)
    if not total:
        return {"total": 0, "inserted": 0, "duplicates": 0}
    _lock_writes()
    technologies = _technologies()
    existing = {_pair(row) for row in _properties(technologies)}
    index = _technology_index(technologies)
    inserted = duplicates = 0
    for row in rows:
        pair = _pair(row)
        if pair in existing:
            duplicates += 1
            continue
        try:
            _create_endpoint(row, index)
        except (engine_client.EngineUnavailable, ValidationError, NotFound) as exc:
            raise engine_client.EngineUnavailable(
                f"The import stopped after Engine confirmed saving {inserted} of {total} rows. "
                "You can retry the same file to skip properties already saved.",
            ) from exc
        existing.add(pair)
        inserted += 1
    return {"total": total, "inserted": inserted, "duplicates": duplicates}
