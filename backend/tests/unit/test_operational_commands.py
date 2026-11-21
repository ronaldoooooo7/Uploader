from io import StringIO
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from django.core.management import call_command, CommandError

from core.management.commands import wait_for_services
from uploads.management.commands import ensure_bucket, run_worker
from uploads.storage import StorageError


def test_worker_continues_reader_job_and_recovers_on_next_tick(monkeypatch):
    uploads = Mock(side_effect=[StorageError("temporary failure"), {"expired": 1}])
    reader = Mock(return_value="reading")
    monkeypatch.setattr(run_worker.services, "run_periodic_jobs", uploads)
    monkeypatch.setattr(run_worker.reader_services, "poll_reader", reader)
    assert run_worker.run_jobs() == {"uploads": "failed", "reader": "reading"}
    assert run_worker.run_jobs() == {"uploads": {"expired": 1}, "reader": "reading"}
    assert reader.call_count == 2


@pytest.mark.parametrize("outcomes,success", [([False, OSError("unavailable"), True], True), ([False] * 3, False)])
def test_startup_wait_has_bounded_retries(monkeypatch, outcomes, success):
    clock = SimpleNamespace(monotonic=Mock(side_effect=[0, 1, 2, 3, 4]), sleep=Mock())
    check = Mock(side_effect=outcomes)
    monkeypatch.setattr(wait_for_services, "time", clock)
    monkeypatch.setattr(wait_for_services.Command, "_db_ready", staticmethod(check))
    output = StringIO()
    if success:
        call_command("wait_for_services", "--skip-minio", "--timeout=4", stdout=output)
        assert "PostgreSQL is ready" in output.getvalue()
    else:
        with pytest.raises(CommandError, match="PostgreSQL did not become ready"):
            call_command("wait_for_services", "--skip-minio", "--timeout=4", stdout=output)
    assert check.call_count == 3


@pytest.mark.parametrize("created", [True, False])
def test_bucket_bootstrap_reports_created_or_existing(storage, monkeypatch, created):
    monkeypatch.setattr(ensure_bucket, "get_storage", lambda: storage)
    monkeypatch.setattr(storage, "ensure_bucket", lambda: created)
    output = StringIO()
    call_command("ensure_bucket", stdout=output)
    assert ("created" if created else "already exists") in output.getvalue()


def test_bucket_bootstrap_surfaces_storage_error(storage, monkeypatch):
    monkeypatch.setattr(ensure_bucket, "get_storage", lambda: storage)
    monkeypatch.setattr(storage, "ensure_bucket", Mock(side_effect=StorageError("unavailable")))
    with pytest.raises(CommandError, match="unavailable"):
        call_command("ensure_bucket")


@pytest.mark.django_db
@pytest.mark.parametrize("reachable", [True, False], ids=["available", "unavailable"])
def test_environment_report_keeps_diagnostics_available_without_printing_credentials(settings, storage, monkeypatch, reachable):
    settings.MINIO = {**settings.MINIO, "SECRET_KEY": "diagnostic-secret-fixture"}
    info = Mock(return_value={"servers": [{"version": "test-version"}], "mode": "standalone"})
    if not reachable:
        info.side_effect = StorageError("unavailable")
    monkeypatch.setattr(storage, "server_info", info, raising=False)
    output = StringIO()
    call_command("env_report", stdout=output)
    report = output.getvalue()
    assert "postgres shared_buffers:" in report and "uploads settings:" in report
    assert ("minio: test-version mode=standalone" if reachable else "minio: ERROR unavailable") in report
    assert ("minio capacity:" in report) == reachable
    assert "diagnostic-secret-fixture" not in report
