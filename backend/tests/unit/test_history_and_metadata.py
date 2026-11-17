import pytest

from tests.conftest import client_for, start_payload
from uploads.models import UploadedFile, UploadState

pytestmark = pytest.mark.django_db


def make(client, **overrides):
    resp = client.post("/api/uploads/", start_payload(**overrides), format="json")
    assert resp.status_code == 201, resp.json()
    return resp.json()["upload"]["id"]


# -------------------------------------------------------------------- history
def test_history_shows_uploads_of_all_users_newest_first(admin_api, auth_api, other_user, upload_settings):
    upload_settings(MAX_CONCURRENT=10)
    first = make(auth_api, filename="one.bin")
    second = make(client_for(other_user), filename="two.bin")
    resp = admin_api.get("/api/uploads/")
    assert resp.status_code == 200
    body = resp.json()
    assert body["count"] == 2
    assert [r["id"] for r in body["results"]] == [second, first]
    assert {r["created_by"] for r in body["results"]} == {"alice", "bob"}


def test_history_pagination_and_state_filter(auth_api, upload_settings):
    upload_settings(MAX_CONCURRENT=10)
    ids = [make(auth_api) for _ in range(5)]
    UploadedFile.objects.filter(pk__in=ids[:2]).update(state=UploadState.QUEUED)
    page = auth_api.get("/api/uploads/?page_size=2").json()
    assert page["count"] == 5 and len(page["results"]) == 2 and page["next"]
    queued = auth_api.get("/api/uploads/?state=queued").json()
    assert queued["count"] == 2
    both = auth_api.get("/api/uploads/?state=queued,uploading").json()
    assert both["count"] == 5


def test_history_requires_login(api):
    assert api.get("/api/uploads/").status_code == 401


def _ids(auth_api, query):
    return [r["id"] for r in auth_api.get(f"/api/uploads/?{query}").json()["results"]]


def test_history_sorting_by_column(admin_api, other_user, upload_settings):
    upload_settings(MAX_CONCURRENT=10)
    bob = client_for(other_user)
    small = make(admin_api, filename="bbb.bin", size=1, priority=1)
    big = make(admin_api, filename="AAA.bin", size=1024 * 1024 * 1024, priority=9)
    by_bob = make(bob, filename="mmm.bin")  # default priority 5
    # name: case-insensitive, ascending
    assert _ids(admin_api, "ordering=name") == [big, small, by_bob]
    assert _ids(admin_api, "ordering=-name") == [by_bob, small, big]
    # size and priority
    assert _ids(admin_api, "ordering=size") == [small, by_bob, big]
    assert _ids(admin_api, "ordering=-priority") == [big, by_bob, small]
    # user: bob last (nulls last too); the two alice rows may come in either order
    user_order = _ids(admin_api, "ordering=user")
    assert user_order[-1] == by_bob and set(user_order[:2]) == {small, big}
    # lines: all None -> any order is stable; just ensure it does not error
    assert len(_ids(admin_api, "ordering=lines")) == 3
    # default stays newest-first; unknown keys fall back to the default
    assert _ids(admin_api, "ordering=bogus") == [by_bob, big, small]
    assert _ids(admin_api, "") == [by_bob, big, small]


def test_history_sorting_edge_cases(admin_api, upload_settings):
    upload_settings(MAX_CONCURRENT=10)
    # rows: duplicates in name/size/priority, mixed-case names, a NULL user, a NULL lines_read
    rows = {
        "alpha": make(admin_api, filename="Apple.bin"),
        "zeta": make(admin_api, filename="zeta.bin"),
        "beta": make(admin_api, filename="Beta.dat"),
        "dups": make(admin_api, filename="dupe.bin"),
    }
    # created_by NULL (delete the row's user reference directly)
    UploadedFile.objects.filter(pk=rows["alpha"]).update(created_by=None)
    # same size as rows["zeta"] (default 40 MiB) -> duplicate size
    UploadedFile.objects.filter(pk=rows["beta"]).update(size_bytes=40 * 1024 * 1024)
    # lines_read: one set, two NULL (the default)
    UploadedFile.objects.filter(pk=rows["zeta"]).update(lines_read=1200)
    # tags: one row tagged, two empty -> array ordering
    UploadedFile.objects.filter(pk=rows["beta"]).update(tags=["low", "high"])

    ids = lambda query: _ids(admin_api, query)  # noqa: E731

    # name: case-insensitive both directions; NULL user does not interfere
    assert ids("ordering=name") == [rows["alpha"], rows["beta"], rows["dups"], rows["zeta"]]
    assert ids("ordering=-name") == [rows["zeta"], rows["dups"], rows["beta"], rows["alpha"]]
    # size: duplicates (zeta == beta) keep a stable set; the 1-byte? no - all 40 MiB except alpha (40 too)
    # alpha default size is also 40 MiB: all four equal -> just ensure all rows come back
    assert set(ids("ordering=size")) == set(rows.values())
    assert set(ids("ordering=-size")) == set(rows.values())
    # priority: alpha/beta/dups/zeta all default 5 -> all rows back, no error on duplicates
    assert set(ids("ordering=priority")) == set(rows.values())
    # state: all uploading (default) -> all rows back
    assert set(ids("ordering=state")) == set(rows.values())
    # lines: zeta is the only non-NULL row; with nulls_last it is FIRST in both directions,
    # the three NULL rows follow in any order
    lines_asc = ids("ordering=lines")
    assert lines_asc[0] == rows["zeta"] and set(lines_asc) == set(rows.values())
    lines_desc = ids("ordering=-lines")
    assert lines_desc[0] == rows["zeta"] and set(lines_desc) == set(rows.values())
    # user: NULL created_by sorts last in BOTH directions
    assert ids("ordering=user")[-1] == rows["alpha"]
    assert ids("ordering=-user")[-1] == rows["alpha"]
    # tags: empty arrays first ascending (Postgres array ordering), tagged row last
    assert ids("ordering=tags")[-1] == rows["beta"]
    assert ids("ordering=-tags")[0] == rows["beta"]
    # started: distinct created_at per make() call -> reverse of creation order ascending
    assert ids("ordering=started") == [rows["alpha"], rows["zeta"], rows["beta"], rows["dups"]]
    assert ids("ordering=-started") == [rows["dups"], rows["beta"], rows["zeta"], rows["alpha"]]

    # fallback cases: unknown key, empty value, junk prefix, mixed case key
    default_order = [rows["dups"], rows["beta"], rows["zeta"], rows["alpha"]]
    for query in ("ordering=bogus", "ordering=", "ordering=-", "ordering=-bogus", "ordering=NAME", "ordering"):
        assert ids(query) == default_order, query


def test_history_filters(admin_api, auth_api, other_user, upload_settings):
    upload_settings(MAX_CONCURRENT=10)
    bob = client_for(other_user)
    small = make(auth_api, filename="alpha.bin", size=1 * 1024 * 1024, priority=1, tags=["x"])  # 1 MB
    big = make(auth_api, filename="beta-raw.dat", size=10 * 1024 * 1024, priority=9, tags=["y", "z"])  # 10 MB
    by_bob = make(bob, filename="gamma.bin", size=100 * 1024 * 1024, priority=3, tags=["x", "z"])  # 100 MB

    # name searches display and original name, case-insensitive
    assert _ids(admin_api, "name=BETA") == [big]
    assert _ids(admin_api, "name=raw.dat") == [big]
    # tags: any-of match
    assert _ids(admin_api, "tags=x") == [by_bob, small]
    assert _ids(admin_api, "tags=x,w") == [by_bob, small]
    assert _ids(admin_api, "tags=z") == [by_bob, big]
    # user
    assert _ids(admin_api, "user=BOB") == [by_bob]
    # size range (megabytes, inclusive)
    assert _ids(admin_api, "size_min=5") == [by_bob, big]
    assert _ids(admin_api, "size_max=10") == [big, small]
    assert _ids(admin_api, "size_min=5&size_max=10") == [big]
    # priority range (inclusive)
    assert _ids(admin_api, "priority_min=3") == [by_bob, big]
    assert _ids(admin_api, "priority_max=3") == [by_bob, small]
    # started date range (today contains all rows)
    from django.utils import timezone

    today = timezone.now().date().isoformat()
    assert len(_ids(admin_api, f"started_after={today}")) == 3
    assert len(_ids(admin_api, f"started_before={today}")) == 3
    assert _ids(admin_api, "started_after=2099-01-01") == []
    assert _ids(admin_api, "started_before=1999-01-01") == []
    # combined filters
    assert _ids(admin_api, "user=alice&priority_min=5") == [big]
    # invalid values are ignored (lenient), like the state filter
    assert len(_ids(admin_api, "size_min=abc")) == 3
    assert len(_ids(admin_api, "started_after=nope")) == 3
    # filters combine with the state filter
    UploadedFile.objects.filter(pk=small).update(state=UploadState.QUEUED)
    assert _ids(admin_api, "state=queued&name=alpha") == [small]


def test_detail_has_progress_and_reading_fields(auth_api):
    upload_id = make(auth_api)
    body = auth_api.get(f"/api/uploads/{upload_id}/").json()
    for field in ("progress_percent", "remaining_bytes", "estimated_seconds_left", "lines_read", "lines_accepted"):
        assert field in body
    assert body["is_editable"] is True


# ------------------------------------------------------------------- metadata
@pytest.mark.parametrize("state", [UploadState.UPLOADING, UploadState.PAUSED, UploadState.QUEUED])
def test_metadata_editable_before_reader(auth_api, state):
    upload_id = make(auth_api)
    UploadedFile.objects.filter(pk=upload_id).update(state=state)
    resp = auth_api.patch(
        f"/api/uploads/{upload_id}/", {"priority": 9, "tags": ["new"], "display_name": "Renamed"}, format="json"
    )
    assert resp.status_code == 200, resp.json()
    body = resp.json()
    assert (body["priority"], body["tags"], body["display_name"]) == (9, ["new"], "Renamed")


@pytest.mark.parametrize("state", [UploadState.READING, UploadState.READ_DONE, UploadState.EXPIRED])
def test_metadata_locked_after_reader(auth_api, state):
    upload_id = make(auth_api)
    UploadedFile.objects.filter(pk=upload_id).update(state=state)
    resp = auth_api.patch(f"/api/uploads/{upload_id}/", {"priority": 9}, format="json")
    assert resp.status_code == 409
    assert resp.json()["code"] == "not_editable"
    assert UploadedFile.objects.get(pk=upload_id).priority == 5


def test_empty_display_name_falls_back_to_file_name(auth_api):
    upload_id = make(auth_api, display_name="Custom")
    resp = auth_api.patch(f"/api/uploads/{upload_id}/", {"display_name": ""}, format="json")
    assert resp.json()["display_name"] == "data.bin"


@pytest.mark.parametrize("payload", [{}, {"priority": 11}, {"tags": [""]}])
def test_metadata_validation(auth_api, payload):
    upload_id = make(auth_api)
    resp = auth_api.patch(f"/api/uploads/{upload_id}/", payload, format="json")
    assert resp.status_code == 400
    assert resp.json()["code"] == "validation_error"


def test_metadata_unknown_upload(auth_api):
    resp = auth_api.patch("/api/uploads/00000000-0000-0000-0000-000000000000/", {"priority": 1}, format="json")
    assert resp.status_code == 404
