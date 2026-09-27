import httpx
import pytest

from providers.cache import CachingPOIProvider
from providers.models import POI, LatLng, Route, RouteLeg


def _poi(poi_id: str) -> POI:
    return POI(
        provider="amap",
        poi_id=poi_id,
        name=f"测试景点 {poi_id}",
        category="attraction",
        lat=30.67,
        lng=104.06,
    )


class FakeInnerProvider:
    """记录调用次数的假 Provider，用来断言缓存命中时有没有真的跳过它。"""

    def __init__(self, pois: list[POI] | None = None):
        self.search_calls: list[tuple] = []
        self.nearby_calls: list[tuple] = []
        self.route_calls: list[tuple] = []
        self._pois = pois if pois is not None else [_poi("P1"), _poi("P2")]

    async def search(self, city, category, keyword, limit):
        self.search_calls.append((city, category, keyword, limit))
        return self._pois

    async def nearby(self, lat, lng, radius_m, category, min_rating):
        self.nearby_calls.append((lat, lng, radius_m, category, min_rating))
        return self._pois

    async def route(self, stops, mode):
        self.route_calls.append((stops, mode))
        return Route(
            provider="amap", mode=mode, legs=[RouteLeg(distance_m=1, duration_s=1)],
            total_distance_m=1, total_duration_s=1,
        )


def _supabase_client(handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(base_url="https://fake.supabase.co/rest/v1", transport=httpx.MockTransport(handler))


@pytest.mark.asyncio
async def test_cache_miss_calls_inner_and_writes_back():
    write_bodies = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "GET":
            assert request.url.path == "/rest/v1/poi_cache"
            return httpx.Response(200, json=[])  # 缓存未命中
        write_bodies.append(request)
        return httpx.Response(201, json=[])

    inner = FakeInnerProvider()
    cache = CachingPOIProvider(inner, _supabase_client(handler))

    pois = await cache.search("成都", "attraction", None, 10)

    assert len(inner.search_calls) == 1
    assert [p.poi_id for p in pois] == ["P1", "P2"]
    assert len(write_bodies) == 1  # 回写了一次


@pytest.mark.asyncio
async def test_cache_hit_skips_inner_provider():
    cached_row = {
        "payload": {
            "provider": "amap",
            "poi_id": "CACHED1",
            "name": "缓存里的景点",
            "category": "attraction",
            "lat": 30.0,
            "lng": 104.0,
            "raw": {},
        }
    }

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "GET"
        return httpx.Response(200, json=[cached_row])

    inner = FakeInnerProvider()
    cache = CachingPOIProvider(inner, _supabase_client(handler))

    pois = await cache.search("成都", "attraction", None, 10)

    assert len(inner.search_calls) == 0  # 命中缓存，完全没打真实 Provider
    assert pois[0].poi_id == "CACHED1"


@pytest.mark.asyncio
async def test_keyword_search_bypasses_cache_entirely():
    def handler(request: httpx.Request) -> httpx.Response:
        raise AssertionError("带 keyword 的搜索不该碰 poi_cache")

    inner = FakeInnerProvider()
    cache = CachingPOIProvider(inner, _supabase_client(handler))

    pois = await cache.search("成都", "attraction", "火锅", 10)

    assert len(inner.search_calls) == 1
    assert [p.poi_id for p in pois] == ["P1", "P2"]


@pytest.mark.asyncio
async def test_nearby_and_route_are_pure_passthrough():
    def handler(request: httpx.Request) -> httpx.Response:
        raise AssertionError("nearby/route 不该碰 poi_cache")

    inner = FakeInnerProvider()
    cache = CachingPOIProvider(inner, _supabase_client(handler))

    pois = await cache.nearby(30.0, 104.0, 1000, "attraction", None)
    assert len(inner.nearby_calls) == 1
    assert [p.poi_id for p in pois] == ["P1", "P2"]

    route = await cache.route([LatLng(lat=0, lng=0), LatLng(lat=1, lng=1)], "walking")
    assert len(inner.route_calls) == 1
    assert route.total_distance_m == 1
