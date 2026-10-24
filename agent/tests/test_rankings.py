"""Task 3.3 榜单：排序、过滤、按 market 选 Provider、错误格式。"""

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import itinerary as api
from app.api import rankings as rankings_api
from app.errors import install_error_handlers
from providers import ProviderError
from providers.models import POI


def poi(poi_id, rating=4.5, reviews=None, category="attraction", name=None, provider="amap"):
    return POI(
        provider=provider,
        poi_id=poi_id,
        name=name or poi_id,
        category=category,
        lat=30.66,
        lng=104.06,
        rating=rating,
        review_count=reviews,
        raw={"secret": "x"},
    )


class FakeSearch:
    def __init__(self, pois=(), error=None):
        self.pois, self.error, self.calls = list(pois), error, []

    async def search(self, city, category, keyword, limit):
        self.calls.append((city, category, keyword, limit))
        if self.error:
            raise self.error
        return self.pois


class FakeRepo:
    closed = False

    async def aclose(self):
        FakeRepo.closed = True


@pytest.fixture
def env():
    state = {"provider": FakeSearch(), "trips": []}
    app = FastAPI()
    install_error_handlers(app)
    app.include_router(rankings_api.router, prefix="/api")
    app.dependency_overrides[api.current_user] = lambda: "u1"
    app.dependency_overrides[api.get_repo_factory] = lambda: FakeRepo

    def factory(trip, repo):
        state["trips"].append(trip)
        return state["provider"]

    app.dependency_overrides[api.get_poi_provider_factory] = lambda: factory
    return TestClient(app), state


def get(client, **params):
    return client.get("/api/rankings", params={"city": "成都", "type": "attraction", **params})


def ids(r):
    return [p["poi_id"] for p in r.json()["items"]]


def test_google_sorts_by_rating_times_log_reviews(env):
    client, state = env
    state["provider"] = FakeSearch(
        [
            poi("few-reviews", rating=5.0, reviews=3, provider="google"),
            poi("popular", rating=4.6, reviews=50000, provider="google"),
            poi("solid", rating=4.4, reviews=8000, provider="google"),
        ]
    )
    r = get(client, city="东京", market="overseas")
    assert r.status_code == 200, r.json()
    assert ids(r) == ["popular", "solid", "few-reviews"]  # 3 条评论的 5 分排最后
    assert state["trips"] == [{"market": "overseas"}]
    assert state["provider"].calls == [("东京", "attraction", None, 20)]  # Google 单次上限 20


def test_amap_without_reviews_sorts_by_rating_and_unrated_last(env):
    client, state = env
    state["provider"] = FakeSearch(
        [poi("no-rating", rating=None), poi("mid", 4.2), poi("top", 4.8), poi("mid2", 4.2)]
    )
    r = get(client)
    assert ids(r) == ["top", "mid", "mid2", "no-rating"]  # 同分保持 Provider 原顺序
    assert state["trips"] == [{"market": None}]  # 不传 market 按国内 → 高德
    assert state["provider"].calls[0][3] == 25  # 高德单次上限 25


def test_filters_wrong_category_blocklist_stations_and_duplicates(env):
    client, state = env
    state["provider"] = FakeSearch(
        [
            poi("ok", 4.5),
            poi("ok", 4.5),  # 重复
            poi("park", 4.9, name="宽窄巷子停车场"),
            poi("closed", 4.9, name="某博物馆(暂停开放)"),
            poi("metro", 4.9, name="金沙博物馆站"),
            poi("noodle", 4.9, category="restaurant"),
        ]
    )
    assert ids(get(client)) == ["ok"]


def test_restaurant_tab_and_limit(env):
    client, state = env
    state["provider"] = FakeSearch(
        [poi(f"r{i}", rating=4.0 + i / 10, category="restaurant") for i in range(6)]
    )
    r = get(client, type="restaurant", limit=3)
    assert ids(r) == ["r5", "r4", "r3"]
    assert state["provider"].calls[0][1] == "restaurant"


def test_items_match_poi_schema_without_raw(env):
    client, state = env
    state["provider"] = FakeSearch([poi("ok", 4.5)])
    item = get(client).json()["items"][0]
    assert "raw" not in item
    assert {"provider", "poi_id", "name", "category", "lat", "lng", "rating"} <= item.keys()
    assert item["provider"] == "amap"  # 加入行程时原样传给 replan insert


def test_validation_errors_use_agent_error_format(env):
    client, _ = env
    r = client.get("/api/rankings", params={"city": "成都", "type": "hotel"})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"
    assert client.get("/api/rankings", params={"type": "attraction"}).status_code == 422
    assert get(client, limit=0).status_code == 422
    assert get(client, limit=26).status_code == 422
    assert get(client, market="moon").status_code == 422


@pytest.mark.parametrize(
    "error",
    [
        ProviderError("PROVIDER_TIMEOUT", "高德超时", status_code=504, retriable=True),
        httpx.ConnectError("supabase down"),
    ],
)
def test_provider_or_cache_failure_is_retriable_504(env, error):
    client, state = env
    state["provider"] = FakeSearch(error=error)
    FakeRepo.closed = False
    r = get(client)
    assert r.status_code == 504
    assert r.json()["error"]["code"] == "PROVIDER_TIMEOUT"
    assert r.json()["error"]["retriable"] is True
    assert FakeRepo.closed


def test_requires_auth():
    app = FastAPI()
    install_error_handlers(app)
    app.include_router(rankings_api.router, prefix="/api")
    r = TestClient(app).get("/api/rankings", params={"city": "成都", "type": "attraction"})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "UNAUTHENTICATED"
