"""The Elastic page against REAL Elasticsearch 8 and 9 with security on (strong machine only).

Both auth methods are exercised: username/password and API key.
"""

import json
import os
import time
from pathlib import Path

import pytest
from django.core.management import call_command
from django.test import override_settings

from elastic import client
from elastic.sample import SAMPLE_FIELDS, SAMPLE_SIZE, sample_rows

pytestmark = [pytest.mark.integration, pytest.mark.django_db]

INDEX = "uploader-sample-it"
PASSWORD = os.environ.get("ES_TEST_PASSWORD", "")
TARGETS = [
    pytest.param(os.environ.get("ES8_URL", ""), id="es8"),
    pytest.param(os.environ.get("ES9_URL", ""), id="es9"),
]
URL = "/api/elastic/records/"


def base_config(url):
    return {
        "DATA_SOURCE": "elastic",
        "URL": url,
        "INDEX": INDEX,
        "USERNAME": "elastic",
        "PASSWORD": PASSWORD,
        "API_KEY": "",
        "VERIFY_CERTS": True,
        "CA_CERTS": "",
        "TIMEOUT_SECONDS": 15,
        "FIELDS": list(SAMPLE_FIELDS),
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
        call_command("elastic_load_sample", "--recreate")
    api_key = client.request(cfg, "POST", "/_security/api_key", {"name": "uploader-integration-test"})["encoded"]
    return {"cfg": cfg, "api_key": api_key}


def test_first_page_comes_from_elasticsearch(auth_api, settings, target):
    settings.ELASTIC = target["cfg"]
    resp = auth_api.get(URL)
    assert resp.status_code == 200, resp.json()
    body = resp.json()
    assert (body["source"], body["count"], body["count_is_lower_bound"]) == ("elastic", SAMPLE_SIZE, False)
    assert [c["key"] for c in body["columns"]] == SAMPLE_FIELDS
    assert body["results"] == sample_rows()[:20]  # newest first by timestamp


def test_paging_matches_the_sample_order(auth_api, settings, target):
    settings.ELASTIC = target["cfg"]
    body = auth_api.get(URL + "?page=3&page_size=50").json()
    assert body["results"] == sample_rows()[100:150]
    assert auth_api.get(URL + "?page=6&page_size=50").json()["results"] == []


def test_api_key_authentication(auth_api, settings, target):
    settings.ELASTIC = {**target["cfg"], "USERNAME": "", "PASSWORD": "", "API_KEY": target["api_key"]}
    resp = auth_api.get(URL + "?page_size=5")
    assert resp.status_code == 200, resp.json()
    assert resp.json()["results"] == sample_rows()[:5]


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
