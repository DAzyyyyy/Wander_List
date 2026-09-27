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
