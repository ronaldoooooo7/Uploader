import logging
import signal
import threading

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import close_old_connections, connection

from audit_inventory.sample_progress import advance_sample_outcomes
from reader import services as reader_services
from uploads import services

logger = logging.getLogger("uploads.worker")


def run_jobs():
    result = {}
    jobs = [("uploads", services.run_periodic_jobs), ("reader", reader_services.poll_reader)]
    if settings.CREDENTIAL_DATA_SOURCE == "sample" and settings.AUDIT_SAMPLE_PROGRESS:
        jobs.append(("audit_sample", advance_sample_outcomes))
    for name, job in jobs:
        try:
            result[name] = job()
        except Exception:  # noqa: BLE001 - one failing job must not stop the others
            logger.exception("Job %s failed", name)
            result[name] = "failed"
    return result


class Command(BaseCommand):
    help = "Periodic jobs (D16): pause stalled uploads, expire inactive ones, poll the reader. Runs until stopped."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true", help="Run the jobs one time and exit.")

    def handle(self, *args, once, **options):
        stop = threading.Event()
        if not once:
            for sig in (signal.SIGTERM, signal.SIGINT):
                signal.signal(sig, lambda *_: stop.set())
        tick = settings.WORKER_TICK_SECONDS
        logger.info(
            "Worker started (tick %ss, Reader status interval %s minutes; polls only while a file is reading).",
            tick, settings.READER["POLL_INTERVAL_MINUTES"],
        )
        while not stop.is_set():
            result = run_jobs()
            uploads = result["uploads"]
            if result["reader"] or not isinstance(uploads, dict) or any(uploads.values()):
                logger.info("Jobs done: %s", result)
            if not connection.in_atomic_block:  # inside a test transaction: keep it
                close_old_connections()
            if once:
                break
            stop.wait(tick)
        logger.info("Worker stopped.")
