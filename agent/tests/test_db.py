"""SupabaseRepo 写入顺序：items 失败时不能动到现有的活跃行程。"""

import asyncio
import json

import httpx
import pytest

from app.db import RepoError, SupabaseConfig, SupabaseRepo


def _repo(handler):
    client = httpx.AsyncClient(
        base_url="https://x.supabase.co/rest/v1", transport=httpx.MockTransport(handler)
    )
    return SupabaseRepo(SupabaseConfig("https://x.supabase.co", "a", "s"), client=client)


def test_items_failure_deletes_draft_and_keeps_old_active():
    calls = []

    def handler(req):
        calls.append((req.method, req.url.path, req.url.query.decode()))
        if req.method == "GET":  # latest_version
            return httpx.Response(200, json=[{"version": 1}])
        if req.method == "POST" and req.url.path.endswith("/itineraries"):
            body = json.loads(req.content)
            assert body["is_active"] is False  # 先以草稿插入
            return httpx.Response(201, json=[{"id": "new-itin"}])
        if req.method == "POST" and req.url.path.endswith("/itinerary_items"):
            return httpx.Response(400, json={"code": "PGRST102", "message": "keys must match"})
        return httpx.Response(204)

    repo = _repo(handler)
    with pytest.raises(RepoError, match="PGRST102"):
        asyncio.run(repo.save_itinerary("trip-1", "run-1", "m", lambda _id: [{"a": 1}]))

    methods = [(m, p.rsplit("/", 1)[-1]) for m, p, _ in calls]
    assert ("DELETE", "itineraries") in methods
    assert not any(m == "PATCH" for m, _ in methods), "失败时不能把旧行程置为非活跃"


def test_success_switches_active_after_items_written():
    order = []

    def handler(req):
        order.append((req.method, req.url.path.rsplit("/", 1)[-1]))
        if req.method == "GET":
            return httpx.Response(200, json=[])
        if req.method == "POST" and req.url.path.endswith("/itineraries"):
            return httpx.Response(201, json=[{"id": "new-itin"}])
        if req.method == "POST":
            return httpx.Response(201, json=[])
        return httpx.Response(204)

    repo = _repo(handler)
    itin = asyncio.run(repo.save_itinerary("trip-1", "run-1", "m", lambda _id: [{"a": 1}]))
    assert itin == "new-itin"
    assert order.index(("POST", "itinerary_items")) < order.index(("PATCH", "itineraries"))


# ---- replan 用的批量写（Task 3.1 提速） --------------------------------------------


def test_insert_items_groups_rows_by_keys():
    """景点行和用餐行的列不同，PostgREST 一批里 key 必须一致，所以按 key 分组各发一次。"""
    bodies = []

    def handler(req):
        rows = json.loads(req.content)
        bodies.append(rows)
        assert req.headers["Prefer"] == "return=representation"
        return httpx.Response(201, json=[{**r, "id": f"id-{r['title']}"} for r in rows])

    repo = _repo(handler)
    rows = [
        {"title": "a", "kind": "poi", "poi_id": "p1"},
        {"title": "lunch", "kind": "meal"},
        {"title": "b", "kind": "poi", "poi_id": "p2"},
    ]
    out = asyncio.run(repo.insert_items(rows))
    assert sorted(len(b) for b in bodies) == [1, 2]
    assert all(len({tuple(sorted(r)) for r in b}) == 1 for b in bodies)
    assert {r["id"] for r in out} == {"id-a", "id-lunch", "id-b"}
    assert asyncio.run(repo.insert_items([])) == []


def test_update_item_returning_and_delete_items():
    calls = []

    def handler(req):
        calls.append((req.method, req.url.query.decode(), req.headers.get("Prefer")))
        if req.method == "PATCH" and req.headers.get("Prefer") == "return=representation":
            return httpx.Response(200, json=[{"id": "x", "updated_at": "t"}])
        return httpx.Response(204)

    repo = _repo(handler)
    assert asyncio.run(repo.update_item("x", {"title": "t"}, returning=True))["updated_at"] == "t"
    assert asyncio.run(repo.update_item("y", {"title": "t"})) is None
    asyncio.run(repo.delete_items(["a", "b"]))
    asyncio.run(repo.delete_items([]))  # 没有要删的就不发请求
    assert calls[1][2] is None
    assert calls[2][0] == "DELETE" and "in.%28a%2Cb%29" in calls[2][1]
    assert len(calls) == 3


def test_repo_does_not_close_a_client_it_does_not_own():
    client = httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(204)))
    asyncio.run(SupabaseRepo(SupabaseConfig("https://x", "a", "s"), client=client).aclose())
    assert not client.is_closed  # 共享连接池由 app 的 lifespan 统一关闭


def test_shared_client_is_reused_and_recreated_after_close():
    from app.http_clients import close_all, shared_client

    a = shared_client("t", base_url="https://a")
    assert shared_client("t") is a
    asyncio.run(close_all())
    assert a.is_closed
    b = shared_client("t", base_url="https://a")
    assert b is not a and not b.is_closed
    asyncio.run(close_all())
