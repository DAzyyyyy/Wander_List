import json

import httpx
import pytest

from providers import POI, LatLng
from providers.google import GooglePlacesProvider

_SEARCH_RESPONSE = {
    "places": [
        {
            "id": "ChIJ123",
            "displayName": {"text": "东京塔", "languageCode": "zh"},
            "location": {"latitude": 35.6586, "longitude": 139.7454},
            "rating": 4.6,
            "userRatingCount": 12000,
            "primaryType": "tourist_attraction",
            "types": ["tourist_attraction", "point_of_interest"],
            "regularOpeningHours": {
                "periods": [
                    {
                        "open": {"day": 1, "hour": 9, "minute": 0},
                        "close": {"day": 1, "hour": 23, "minute": 0},
                    },
                    {
                        # 24 小时营业没有 close，应该被跳过而不是崩溃
                        "open": {"day": 2, "hour": 0, "minute": 0},
                    },
                ]
            },
        },
        {
            # 没有 rating 字段，模拟评分缺失
            "id": "ChIJ456",
            "displayName": {"text": "无名咖啡馆"},
            "location": {"latitude": 35.66, "longitude": 139.70},
            "primaryType": "cafe",
        },
        {
            # 没有中文翻译，Google 退回店名本身语言（这里是日文店名），不是系统 bug
            "id": "ChIJ789",
            "displayName": {"text": "Bistro Rigoletto", "languageCode": "en"},
            "location": {"latitude": 35.661, "longitude": 139.701},
            "primaryType": "restaurant",
        },
    ]
}

_ROUTE_RESPONSE = {"routes": [{"legs": [{"distanceMeters": 800, "duration": "600s"}]}]}


def _client_with_handler(handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        base_url="https://places.googleapis.com", transport=httpx.MockTransport(handler)
    )


@pytest.mark.asyncio
async def test_search_parses_and_validates_against_shared_model():
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/places:searchText"
        assert request.headers["X-Goog-FieldMask"]  # 必须显式声明，否则按最贵档计费
        assert json.loads(request.content)["languageCode"] == "zh-CN"
        return httpx.Response(200, json=_SEARCH_RESPONSE)

    provider = GooglePlacesProvider("fake-key", client=_client_with_handler(handler))
    pois = await provider.search("Tokyo", "attraction", None, 10)

    assert len(pois) == 3
    for p in pois:
        POI.model_validate(p.model_dump())  # 同一个 model 两边都过

    first = pois[0]
    assert first.rating == 4.6
    assert first.name == "东京塔"  # 请求 zh-CN 后 Google 返回中文名
    assert first.lat == 35.6586  # Google 已经是 WGS-84，不需要坐标转换
    assert first.opening_hours == {"mon": [["09:00", "23:00"]]}  # 缺 close 的那条被跳过

    second = pois[1]
    assert second.rating is None
    assert second.category == "restaurant"  # cafe 归到 restaurant

    third = pois[2]
    assert third.name == "Bistro Rigoletto"  # 没有中文翻译，保留 Google 退回的原名


@pytest.mark.asyncio
async def test_opening_hours_crossing_midnight_splits_into_two_days():
    # open 周五 22:00，close 周六 01:00：原样塞进同一天会变成 ["22:00","01:00"]，
    # 字符串排序上看起来像"关门比开门早"，前端按这个画时间条会画反。拆成两天才对。
    resp = {
        "places": [
            {
                "id": "ChIJbar",
                "displayName": {"text": "深夜酒吧"},
                "location": {"latitude": 35.0, "longitude": 139.0},
                "primaryType": "bar",
                "regularOpeningHours": {
                    "periods": [
                        {
                            "open": {"day": 5, "hour": 22, "minute": 0},
                            "close": {"day": 6, "hour": 1, "minute": 0},
                        },
                    ]
                },
            }
        ]
    }

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=resp)

    provider = GooglePlacesProvider("fake-key", client=_client_with_handler(handler))
    pois = await provider.search("Tokyo", "restaurant", None, 5)

    assert pois[0].opening_hours == {"fri": [["22:00", "23:59"]], "sat": [["00:00", "01:00"]]}


@pytest.mark.asyncio
async def test_any_category_search_omits_included_type():
    # category="any"（Agent 遇到识别不了的兴趣标签，比如夜生活/日出候选）不该被硬塞进
    # tourist_attraction 过滤，不然压根搜不到那些地方。见 agent/app/graph/candidates.py 的注释。
    captured = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["body"] = json.loads(request.content)
        return httpx.Response(200, json=_SEARCH_RESPONSE)

    provider = GooglePlacesProvider("fake-key", client=_client_with_handler(handler))
    await provider.search("Tokyo", "any", "夜市", 5)

    assert "includedType" not in captured["body"]


@pytest.mark.asyncio
async def test_known_category_search_still_sets_included_type():
    captured = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["body"] = json.loads(request.content)
        return httpx.Response(200, json=_SEARCH_RESPONSE)

    provider = GooglePlacesProvider("fake-key", client=_client_with_handler(handler))
    await provider.search("Tokyo", "restaurant", None, 5)

    assert captured["body"]["includedType"] == "restaurant"


@pytest.mark.asyncio
async def test_nearby_filters_by_min_rating_but_keeps_unrated():
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/places:searchNearby"
        assert json.loads(request.content)["languageCode"] == "zh-CN"
        return httpx.Response(200, json=_SEARCH_RESPONSE)

    provider = GooglePlacesProvider("fake-key", client=_client_with_handler(handler))
    pois = await provider.nearby(35.66, 139.74, 1000, "attraction", min_rating=4.0)

    names = {p.name for p in pois}
    assert "东京塔" in names
    assert "无名咖啡馆" in names  # 没评分，保留给上游判断


@pytest.mark.asyncio
async def test_retries_once_then_succeeds():
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] == 1:
            raise httpx.ConnectTimeout("boom", request=request)
        return httpx.Response(200, json=_SEARCH_RESPONSE)

    provider = GooglePlacesProvider("fake-key", client=_client_with_handler(handler))
    pois = await provider.search("Tokyo", "attraction", None, 10)

    assert calls["n"] == 2
    assert len(pois) == 3


@pytest.mark.asyncio
async def test_persistent_failure_raises_provider_timeout():
    from providers.errors import ProviderError

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("boom", request=request)

    provider = GooglePlacesProvider("fake-key", client=_client_with_handler(handler))
    with pytest.raises(ProviderError) as exc_info:
        await provider.search("Tokyo", "attraction", None, 10)
    assert exc_info.value.code == "PROVIDER_TIMEOUT"


@pytest.mark.asyncio
async def test_route_with_intermediate_stop():
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url == "https://routes.googleapis.com/directions/v2:computeRoutes"
        return httpx.Response(200, json=_ROUTE_RESPONSE)

    provider = GooglePlacesProvider("fake-key", client=_client_with_handler(handler))
    route = await provider.route(
        [LatLng(lat=35.65, lng=139.74), LatLng(lat=35.66, lng=139.75)], "walking"
    )

    assert route.total_distance_m == 800
    assert route.total_duration_s == 600


@pytest.mark.asyncio
async def test_route_rejects_unsupported_mode():
    provider = GooglePlacesProvider(
        "fake-key", client=_client_with_handler(lambda r: httpx.Response(200))
    )
    with pytest.raises(ValueError, match="不支持"):
        await provider.route([LatLng(lat=0, lng=0), LatLng(lat=1, lng=1)], "flying")
