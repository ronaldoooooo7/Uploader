import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor


@pytest.mark.django_db
def test_upgrade_from_original_catalog_merges_duplicates_and_preserves_distinct_pairs():
    # Run both real migrations in an isolated schema. The enclosing test transaction
    # rolls back the schema and the local search_path together with the fixture data.
    with connection.cursor() as cursor:
        cursor.execute("CREATE SCHEMA catalog_upgrade_test")
        cursor.execute("SET LOCAL search_path = catalog_upgrade_test")
    old = [("offline_technology", "0001_initial")]
    latest = [("offline_technology", "0002_normalize_properties")]
    executor = MigrationExecutor(connection)
    state = executor.migrate(old)
    original = state.apps.get_model("offline_technology", "TechnologyProperty")
    original.objects.create(pattern="/Case ", technology=" Straße")
    canonical = original.objects.create(pattern="/case", technology="strasse")
    distinct = original.objects.create(pattern="/Case", technology="OTHER")

    state = MigrationExecutor(connection).migrate(latest)
    catalog = state.apps.get_model("offline_technology", "TechnologyProperty")
    assert list(catalog.objects.order_by("id").values_list("id", "pattern", "technology")) == [
        (canonical.pk, "/case", "strasse"), (distinct.pk, "/case", "other"),
    ]
