"""Google Places API (New) 的 POIProvider 实现，见 docs/design/backend/providers.md。"""

import asyncio

import httpx

from providers.errors import ProviderError
from providers.models import POI, LatLng, Route, RouteLeg

_PLACES_BASE_URL = "https://places.googleapis.com"
_ROUTES_COMPUTE_URL = "https://routes.googleapis.com/directions/v2:computeRoutes"

# X-Goog-FieldMask 必须显式声明，否则按最贵档计费（见 providers.md 接入要点）
_SEARCH_FIELD_MASK = (
    "places.id,places.displayName,places.location,places.rating,places.userRatingCount,"
    "places.regularOpeningHours,places.photos,places.primaryType,places.types"
)
_ROUTE_FIELD_MASK = "routes.legs.distanceMeters,routes.legs.duration"

_CATEGORY_TO_GOOGLE_TYPE = {
    "attraction": "tourist_attraction",
    "restaurant": "restaurant",
    "hotel": "lodging",
    "shopping": "shopping_mall",
}
_GOOGLE_TYPE_TO_CATEGORY = {
    "tourist_attraction": "attraction",
    "restaurant": "restaurant",
    "cafe": "restaurant",
    "bar": "restaurant",
    "bakery": "restaurant",
    "lodging": "hotel",
    "hotel": "hotel",
    "shopping_mall": "shopping",
    "store": "shopping",
    "clothing_store": "shopping",
}
_GOOGLE_DAY_TO_KEY = {0: "sun", 1: "mon", 2: "tue", 3: "wed", 4: "thu", 5: "fri", 6: "sat"}
_MODE_TO_GOOGLE_TRAVEL = {"walking": "WALK", "driving": "DRIVE", "transit": "TRANSIT"}


def _category_from_google_types(primary_type: str | None, types: list[str] | None) -> str:
    if primary_type and primary_type in _GOOGLE_TYPE_TO_CATEGORY:
        return _GOOGLE_TYPE_TO_CATEGORY[primary_type]
    for t in types or []:
        if t in _GOOGLE_TYPE_TO_CATEGORY:
            return _GOOGLE_TYPE_TO_CATEGORY[t]
    return "attraction"


def _parse_opening_hours(regular_opening_hours: dict | None) -> dict | None:
    if not regular_opening_hours:
        return None
    result: dict[str, list[list[str]]] = {}
    for period in regular_opening_hours.get("periods") or []:
        open_pt, close_pt = period.get("open"), period.get("close")
        if not open_pt or not close_pt:
            continue  # 24 小时营业等缺 close 的情况暂时跳过，不硬猜
        day_key = _GOOGLE_DAY_TO_KEY.get(open_pt.get("day"))
        if day_key is None:
            continue
        open_str = f"{open_pt.get('hour', 0):02d}:{open_pt.get('minute', 0):02d}"
        close_str = f"{close_pt.get('hour', 0):02d}:{close_pt.get('minute', 0):02d}"
        close_day = _GOOGLE_DAY_TO_KEY.get(close_pt.get("day"))
        if close_day and close_day != day_key:
            result.setdefault(day_key, []).append([open_str, "23:59"])
            if close_str != "00:00":
                result.setdefault(close_day, []).append(["00:00", close_str])
        else:
            result.setdefault(day_key, []).append([open_str, close_str])
    return result or None


def _parse_duration_seconds(duration: str | None) -> int:
    if not duration:
        return 0
    return int(float(duration.rstrip("s")))  # Google Duration 序列化成 "917s" 这种字符串


class GooglePlacesProvider:
    def __init__(self, api_key: str, client: httpx.AsyncClient | None = None):
        self._api_key = api_key
        self._client = client or httpx.AsyncClient(base_url=_PLACES_BASE_URL)

    async def search(self, city: str, category: str, keyword: str | None, limit: int) -> list[POI]:
        included_type = _CATEGORY_TO_GOOGLE_TYPE.get(category, "tourist_attraction")
        text_query = f"{keyword} in {city}" if keyword else f"{included_type.replace('_', ' ')} in {city}"
        body = {
            "textQuery": text_query,
            "maxResultCount": min(limit, 20),  # searchText 单次上限 20
            # 没有中文名时 Google 会自动退回地名本身的语言，不用再额外判断兜底逻辑
            "languageCode": "zh-CN",
        }
        if category != "any":
            body["includedType"] = included_type
        data = await self._post("/v1/places:searchText", body, _SEARCH_FIELD_MASK)
        return [self._parse_poi(item) for item in data.get("places", [])][:limit]

    async def nearby(
        self, lat: float, lng: float, radius_m: int, category: str, min_rating: float | None
    ) -> list[POI]:
        body = {
            "includedTypes": [_CATEGORY_TO_GOOGLE_TYPE.get(category, "tourist_attraction")],
            "maxResultCount": 20,
            "locationRestriction": {
                "circle": {
                    "center": {"latitude": lat, "longitude": lng},
                    "radius": min(radius_m, 50000),
                }
            },
            "languageCode": "zh-CN",
        }
        data = await self._post("/v1/places:searchNearby", body, _SEARCH_FIELD_MASK)
        pois = [self._parse_poi(item) for item in data.get("places", [])]
        if min_rating is not None:
            pois = [p for p in pois if p.rating is None or p.rating >= min_rating]
        return pois

    async def route(self, stops: list[LatLng], mode: str) -> Route:
        if mode not in _MODE_TO_GOOGLE_TRAVEL:
            raise ValueError(f"GooglePlacesProvider.route 不支持 mode={mode!r}")
        if len(stops) < 2:
            raise ValueError("route 至少需要 2 个点")

        def _waypoint(p: LatLng) -> dict:
            return {"location": {"latLng": {"latitude": p.lat, "longitude": p.lng}}}

        body = {
            "origin": _waypoint(stops[0]),
            "destination": _waypoint(stops[-1]),
            "intermediates": [_waypoint(p) for p in stops[1:-1]],
            "travelMode": _MODE_TO_GOOGLE_TRAVEL[mode],
        }
        data = await self._post(_ROUTES_COMPUTE_URL, body, _ROUTE_FIELD_MASK)
        routes = data.get("routes", [])
        if not routes:
            raise ProviderError(
                "PROVIDER_TIMEOUT", "Google Routes 路径规划无结果", status_code=504, retriable=True
            )
        legs = [
            RouteLeg(
                distance_m=leg.get("distanceMeters", 0),
                duration_s=_parse_duration_seconds(leg.get("duration")),
            )
            for leg in routes[0].get("legs", [])
        ]
        return Route(
            provider="google",
            mode=mode,
            legs=legs,
            total_distance_m=sum(leg.distance_m for leg in legs),
            total_duration_s=sum(leg.duration_s for leg in legs),
        )

    async def _post(self, url: str, body: dict, field_mask: str) -> dict:
        """3s 超时 + 重试 1 次，仍失败抛 PROVIDER_TIMEOUT（见 providers.md 的失败与降级）。"""
        headers = {
            "X-Goog-Api-Key": self._api_key,
            "X-Goog-FieldMask": field_mask,
            "Content-Type": "application/json",
        }
        last_error: Exception | None = None
        for attempt in range(2):
            try:
                resp = await self._client.post(url, json=body, headers=headers, timeout=3.0)
                resp.raise_for_status()
                return resp.json()
            except httpx.HTTPError as exc:
                last_error = exc
            if attempt == 0:
                await asyncio.sleep(0.5)
        raise ProviderError(
            "PROVIDER_TIMEOUT", "Google Places 接口超时或返回异常", status_code=504, retriable=True
        ) from last_error

    def _parse_poi(self, item: dict) -> POI:
        location = item.get("location") or {}
        display_name = item.get("displayName") or {}

        return POI(
            provider="google",
            poi_id=item.get("id") or item.get("name", "").removeprefix("places/"),
            name=display_name.get("text", ""),
            name_en=None,
            category=_category_from_google_types(item.get("primaryType"), item.get("types")),
            lat=location.get("latitude", 0.0),
            lng=location.get("longitude", 0.0),
            rating=item.get("rating"),  # Google 已经是 5 分制，不用换算
            review_count=item.get("userRatingCount"),
            opening_hours=_parse_opening_hours(item.get("regularOpeningHours")),
            ticket_price_cents=None,
            needs_reservation=False,
            needs_ticket=False,
            avg_duration_min=None,
            # Photos (New) 媒体接口要把 key 拼进 URL 才能取图，直接塞进返回给 iOS 的字段
            # 会把共用的 Google key 暴露给客户端；先把 photo resource name 留在 raw 里，
            # 真要展示图片得走后端代理转发再拼 key。
            photo_url=None,
            deep_link=None,
            raw=item,
        )
