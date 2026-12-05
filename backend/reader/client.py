"""HTTP client for the reader's status API (contract: agent_docs/PROJECT.md §4.2)."""

import json
import uuid
from dataclasses import dataclass
from time import monotonic

import urllib3
from django.conf import settings

from core.api_log import print_api_call

STATES = ("reading", "done")

_http = urllib3.PoolManager(maxsize=2)


class ReaderStatusError(Exception):
    """The status API could not be used: unreachable, HTTP error or a response that breaks the contract."""


@dataclass(frozen=True)
class ReaderFileStatus:
    file_id: str
    state: str
    lines_read: int
    lines_accepted: int


def _count(entry, key, index):
    value = entry.get(key)
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise ReaderStatusError(f"files[{index}].{key} must be a non-negative integer")
    return value


def parse_status(payload):
    """Validate the whole response; returns {file_id: ReaderFileStatus}."""
    if not isinstance(payload, dict) or not isinstance(payload.get("files"), list):
        raise ReaderStatusError("response must be a JSON object with a 'files' list")
    result = {}
    for index, entry in enumerate(payload["files"]):
        if not isinstance(entry, dict):
            raise ReaderStatusError(f"files[{index}] must be an object")
        file_id = entry.get("file_id")
        if not isinstance(file_id, str) or not file_id.strip():
            raise ReaderStatusError(f"files[{index}].file_id must be a non-empty string")
        # Keep UUID response compatibility for readers deployed before object-key IDs.
        try:
            file_id = str(uuid.UUID(file_id))
        except ValueError:
            pass
        state = entry.get("state")
        if state not in STATES:
            raise ReaderStatusError(f"files[{index}].state must be one of {', '.join(STATES)}")
        result[file_id] = ReaderFileStatus(
            file_id, state, _count(entry, "lines_read", index), _count(entry, "lines_accepted", index)
        )
    return result


def fetch_status(file_ids):
    """Ask the reader about `file_ids` (the files `reading` in PostgreSQL):
    POST {READER_STATUS_URL} with {"file_ids": [...]}; see agent_docs/PROJECT.md §4.2."""
    cfg = settings.READER
    if not cfg["STATUS_URL"]:
        raise ReaderStatusError("READER_STATUS_URL is not set")
    url = cfg["STATUS_URL"]
    body = {"file_ids": [str(file_id) for file_id in file_ids]}
    started = monotonic()
    try:
        response = _http.request(
            "POST",
            url,
            body=json.dumps(body),
            headers={"X-API-Key": cfg["API_KEY"], "Accept": "application/json", "Content-Type": "application/json"},
            timeout=urllib3.Timeout(total=cfg["TIMEOUT_SECONDS"]),
            retries=False,
        )
    except urllib3.exceptions.HTTPError as exc:
        print_api_call(
            "reader", "POST", url, duration_ms=round((monotonic() - started) * 1000),
            request_body=body, error=f"{type(exc).__name__}: {exc}",
        )
        raise ReaderStatusError(f"status API unreachable: {type(exc).__name__}") from exc
    print_api_call(
        "reader", "POST", url, status=response.status,
        duration_ms=round((monotonic() - started) * 1000),
        request_body=body, response_body=response.data,
    )
    if response.status != 200:
        raise ReaderStatusError(f"status API returned HTTP {response.status}")
    try:
        payload = json.loads(response.data)
    except ValueError as exc:
        raise ReaderStatusError("status API did not return JSON") from exc
    return parse_status(payload)
