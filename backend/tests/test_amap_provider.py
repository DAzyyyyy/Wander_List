import httpx
import pytest

from providers import POI, LatLng
from providers.amap import AmapPOIProvider
from providers.geo import gcj02_to_wgs84

_SEARCH_RESPONSE = {
    "status": "1",
    "info": "OK",
    "pois": [
        {
            "id": "B0FFH00001",
            "name": "宽窄巷子",
            "type": "风景名胜;风景名胜;历史建筑",  # v5 的 type 是中文文本，不是编码
            "typecode": "110204",
            "location": "104.058,30.6717",
            "business": {"rating": "4.6", "opentime_week": "周一至周日 09:00-22:00"},
            "photos": [{"url": "https://example.com/photo.jpg"}],
        },
        {
            # 没有 business 字段、评分为空字符串，模拟高德常见的空值情况
            "id": "B0FFH00002",
            "name": "无评分小吃店",
            "type": "餐饮服务;中餐厅;小吃快餐",
            "typecode": "050102",
            "location": "104.059,30.6720",
            "business": {"rating": ""},
        },
    ],
}

_ROUTE_RESPONSE = {
    "status": "1",
    "route": {"paths": [{"distance": "500", "duration": "420"}]},
}


def _client_with_handler(handler) -> httpx.AsyncClient:
    transport = httpx.MockTransport(handler)
    return httpx.AsyncClient(base_url="https://restapi.amap.com", transport=transport)


@pytest.mark.asyncio
async def test_search_parses_and_validates_against_shared_model():
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v5/place/text"
        return httpx.Response(200, json=_SEARCH_RESPONSE)

    provider = AmapPOIProvider("fake-key", client=_client_with_handler(handler))
    pois = await provider.search("成都", "attraction", None, 10)

    assert len(pois) == 2
    for p in pois:
        POI.model_validate(p.model_dump())  # 契约测试雏形：同一个 model 必须能校验

    first = pois[0]
    assert first.rating == 4.6
    assert first.category == "attraction"  # typecode 110204，不能被中文 type 带偏
    assert first.opening_hours == {"text": "周一至周日 09:00-22:00"}
    expected_lat, expected_lng = gcj02_to_wgs84(30.6717, 104.058)
    assert first.lat == pytest.approx(expected_lat)
    assert first.lng == pytest.approx(expected_lng)

    second = pois[1]
    assert second.rating is None  # 空字符串评分 → None，不能让 Agent 崩
    assert second.category == "restaurant"  # typecode 050102


@pytest.mark.asyncio
async def test_category_uses_typecode_not_chinese_type_text():
    # 回归测试：v5 的 type 是中文文本（"餐饮服务;中餐厅;..."），不是编码，
    # 之前误用 type 判断分类，中文文本查不到映射表，全部退回 attraction。
    resp = {
        "status": "1",
        "pois": [
            {
                "id": "B2",
                "name": "测试酒店",
                "type": "住宿服务;宾馆酒店;其他宾馆",
                "typecode": "100103|050000",  # 多值，第一个才是主分类
                "location": "104.0,30.0",
                "business": {},
            }
        ],
    }

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=resp)

    provider = AmapPOIProvider("fake-key", client=_client_with_handler(handler))
    pois = await provider.search("成都", "hotel", None, 5)
    assert pois[0].category == "hotel"


@pytest.mark.asyncio
async def test_ten_point_rating_is_halved():
    resp = {
        "status": "1",
        "pois": [
            {
                "id": "B1",
                "name": "测试餐厅",
                "type": "餐饮服务;中餐厅;四川菜",
                "typecode": "050101",
                "location": "104.0,30.0",
                "business": {"rating": "9.2"},
            }
        ],
    }

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=resp)

    provider = AmapPOIProvider("fake-key", client=_client_with_handler(handler))
    pois = await provider.search("成都", "restaurant", None, 5)
    assert pois[0].rating == pytest.approx(4.6)


@pytest.mark.asyncio
async def test_nearby_filters_by_min_rating_but_keeps_unrated():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=_SEARCH_RESPONSE)

    provider = AmapPOIProvider("fake-key", client=_client_with_handler(handler))
    pois = await provider.nearby(30.67, 104.06, 1000, "attraction", min_rating=4.0)

    names = {p.name for p in pois}
    assert "宽窄巷子" in names  # 4.6 分，过滤条件之上
    assert "无评分小吃店" in names  # 没有评分，无法判断，保留


@pytest.mark.asyncio
async def test_retries_once_then_succeeds():
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] == 1:
            raise httpx.ConnectTimeout("boom", request=request)
        return httpx.Response(200, json=_SEARCH_RESPONSE)

    provider = AmapPOIProvider("fake-key", client=_client_with_handler(handler))
    pois = await provider.search("成都", "attraction", None, 10)

    assert calls["n"] == 2
    assert len(pois) == 2


@pytest.mark.asyncio
async def test_persistent_failure_raises_provider_timeout():
    from providers.errors import ProviderError

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("boom", request=request)

    provider = AmapPOIProvider("fake-key", client=_client_with_handler(handler))
    with pytest.raises(ProviderError) as exc_info:
        await provider.search("成都", "attraction", None, 10)
    assert exc_info.value.code == "PROVIDER_TIMEOUT"


@pytest.mark.asyncio
async def test_route_single_leg():
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v3/direction/walking"
        return httpx.Response(200, json=_ROUTE_RESPONSE)

    provider = AmapPOIProvider("fake-key", client=_client_with_handler(handler))
    route = await provider.route(
        [LatLng(lat=30.67, lng=104.05), LatLng(lat=30.68, lng=104.06)], "walking"
    )

    assert route.total_distance_m == 500
    assert route.total_duration_s == 420
    assert len(route.legs) == 1


@pytest.mark.asyncio
async def test_route_rejects_unsupported_mode():
    provider = AmapPOIProvider("fake-key", client=_client_with_handler(lambda r: httpx.Response(200)))
    with pytest.raises(ValueError, match="不支持"):
        await provider.route([LatLng(lat=0, lng=0), LatLng(lat=1, lng=1)], "transit")
