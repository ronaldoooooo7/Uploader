"""The Elastic page against REAL Elasticsearch 8 and 9 with security on (strong machine only).

Both auth methods are exercised: username/password and API key.
"""

from datetime import datetime, timedelta, timezone
import json
import os
import time
from pathlib import Path

import pytest
from django.test import override_settings

from elastic import client

pytestmark = [pytest.mark.integration, pytest.mark.django_db]

INDEX = "uploader-test-it"
TEST_FIELDS = ["timestamp", "source", "event", "count"]
TEST_ROW_COUNT = 250
TEST_MAPPING = {"properties": {"timestamp": {"type": "date"}, "count": {"type": "integer"}}}


def _integration_rows():
    base = datetime(2026, 11, 1, 0, 0, tzinfo=timezone.utc)
    return [
        {
            "timestamp": (base - timedelta(minutes=i * 15)).isoformat().replace("+00:00", "Z"),
            "source": "integration",
            "event": f"event-{i}",
            "count": i + 1,
        }
        for i in range(TEST_ROW_COUNT)
    ]


PASSWORD = os.environ.get("ES_TEST_PASSWORD", "")
TARGETS = [
    pytest.param(os.environ.get("ES8_URL", ""), id="es8"),
    pytest.param(os.environ.get("ES9_URL", ""), id="es9"),
]
URL = "/api/elastic/records/"


def base_config(url):
    return {
        "URL": url,
        "INDEX": INDEX,
        "USERNAME": "elastic",
        "PASSWORD": PASSWORD,
        "API_KEY": "",
        "VERIFY_CERTS": True,
        "CA_CERTS": "",
        "TIMEOUT_SECONDS": 15,
        "FIELDS": list(TEST_FIELDS),
        "SORT_FIELD": "timestamp",
    }


def _record_version(url, version):
    results = os.environ.get("TEST_RESULTS_DIR")
    if not results:
        return
    path = Path(results) / "elastic_versions.json"
    data = json.loads(path.read_text()) if path.exists() else {}
    data[url] = version
    path.write_text(json.dumps(data, indent=2))


def wait_until_ready(cfg, seconds=300):
    """Elasticsearch needs 30-90 s to start; wait for a yellow/green cluster."""
    deadline = time.monotonic() + seconds
    last_error = None
    while time.monotonic() < deadline:
        try:
            client.request(cfg, "GET", "/_cluster/health?wait_for_status=yellow&timeout=5s")
            return
        except client.ElasticError as exc:
            last_error = exc
            time.sleep(3)
    pytest.fail(f"Elasticsearch at {cfg['URL']} not ready after {seconds}s: {last_error}")


@pytest.fixture(scope="module", params=TARGETS)
def target(request):
    url = request.param
    if not url:
        pytest.skip("Elasticsearch URL not set for this target")
    cfg = base_config(url)
    wait_until_ready(cfg)
    _record_version(url, client.server_version(cfg))
    with override_settings(ELASTIC=cfg):
        try:
            client.request(cfg, "DELETE", f"/{INDEX}")
        except client.ElasticError:
            pass
        client.request(cfg, "PUT", f"/{INDEX}", {"mappings": TEST_MAPPING})
        ndjson = []
        for idx, row in enumerate(_integration_rows(), start=1):
            ndjson.append(json.dumps({"index": {"_index": INDEX, "_id": f"row-{idx}"}}))
            ndjson.append(json.dumps(row))
        bulk = client.request(
            cfg,
            "POST",
            "/_bulk?refresh=wait_for",
            ("\n".join(ndjson) + "\n").encode(),
            content_type="application/x-ndjson",
        )
        assert not bulk.get("errors")
    api_key = client.request(cfg, "POST", "/_security/api_key", {"name": "uploader-integration-test"})["encoded"]
    return {"cfg": cfg, "api_key": api_key}


def test_first_page_comes_from_elasticsearch(auth_api, settings, target):
    settings.ELASTIC = target["cfg"]
    resp = auth_api.get(URL)
    assert resp.status_code == 200, resp.json()
    body = resp.json()
    assert (body["source"], body["count"], body["count_is_lower_bound"]) == ("elastic", TEST_ROW_COUNT, False)
    assert [c["key"] for c in body["columns"]] == TEST_FIELDS
    assert body["results"] == _integration_rows()[:20]  # newest first by timestamp


def test_paging_matches_sorted_order(auth_api, settings, target):
    settings.ELASTIC = target["cfg"]
    body = auth_api.get(URL + "?page=3&page_size=50").json()
    assert body["results"] == _integration_rows()[100:150]
    assert auth_api.get(URL + "?page=6&page_size=50").json()["results"] == []


def test_api_key_authentication(auth_api, settings, target):
    settings.ELASTIC = {**target["cfg"], "USERNAME": "", "PASSWORD": "", "API_KEY": target["api_key"]}
    resp = auth_api.get(URL + "?page_size=5")
    assert resp.status_code == 200, resp.json()
    assert resp.json()["results"] == _integration_rows()[:5]


@pytest.mark.parametrize(
    "change, expected",
    [
        ({"PASSWORD": "wrong-password"}, "HTTP 401"),
        ({"USERNAME": "", "PASSWORD": ""}, "HTTP 401"),
        ({"INDEX": "no-such-index"}, "index_not_found"),
    ],
    ids=["wrong-password", "no-credentials", "missing-index"],
)
def test_problems_give_503_with_a_reason(auth_api, settings, target, change, expected):
    settings.ELASTIC = {**target["cfg"], **change}
    resp = auth_api.get(URL)
    assert resp.status_code == 503
    assert resp.json()["code"] == "elastic_unavailable" and expected in resp.json()["detail"]
