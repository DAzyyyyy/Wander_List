"""高德 Web API 的 POIProvider 实现，见 docs/design/backend/providers.md 的「高德接入要点」。"""

import asyncio
from itertools import pairwise

import httpx

from providers.errors import ProviderError
from providers.geo import gcj02_to_wgs84
from providers.models import POI, LatLng, Route, RouteLeg

_BASE_URL = "https://restapi.amap.com"

# 高德 POI 分类编码前两位，见高德开放平台《POI 分类编码表》
_CATEGORY_TO_AMAP_TYPE = {
    "attraction": "110000",  # 风景名胜
    "restaurant": "050000",  # 餐饮服务
    "hotel": "100000",  # 住宿服务
    "shopping": "060000",  # 购物服务
}
_AMAP_TYPE_PREFIX_TO_CATEGORY = {
    "11": "attraction",
    "05": "restaurant",
    "10": "hotel",
    "06": "shopping",
}
_DIRECTION_MODES = {"walking", "driving"}  # transit 需要额外传 city，协议签名给不了，先不支持


def _category_from_amap_typecode(typecode: str) -> str:
    # v5 的 typecode 可能是多个编码用 "|" 连起来（比如 "100103|050000"），第一个才是主分类
    main_code = typecode.split("|")[0] if typecode else ""
    prefix = main_code[:2] if main_code else ""
    return _AMAP_TYPE_PREFIX_TO_CATEGORY.get(prefix, "attraction")


def _parse_rating(biz_ext: dict) -> float | None:
    raw_rating = biz_ext.get("rating") if isinstance(biz_ext, dict) else None
    if not raw_rating:  # 常见空字符串 ""，也覆盖 None
        return None
    try:
        value = float(raw_rating)
    except (TypeError, ValueError):
        return None
    return value / 2 if value > 5 else value  # 统一到 5 分制


class AmapPOIProvider:
    def __init__(self, api_key: str, client: httpx.AsyncClient | None = None):
        self._api_key = api_key
        self._client = client or httpx.AsyncClient(base_url=_BASE_URL)

    async def search(self, city: str, category: str, keyword: str | None, limit: int) -> list[POI]:
        params = {
            "key": self._api_key,
            "city": city,
            "types": _CATEGORY_TO_AMAP_TYPE.get(category, ""),
            "page_size": min(limit, 25),  # v5 API 单页上限 25，超出的暂不翻页
            "page_num": 1,
            "show_fields": "business,photos",
        }
        if keyword:
            params["keywords"] = keyword
        data = await self._get("/v5/place/text", params)
        return [self._parse_poi(item) for item in data.get("pois", [])][:limit]

    async def nearby(
        self, lat: float, lng: float, radius_m: int, category: str, min_rating: float | None
    ) -> list[POI]:
        params = {
            "key": self._api_key,
            "location": f"{lng},{lat}",
            "radius": min(radius_m, 50000),
            "types": _CATEGORY_TO_AMAP_TYPE.get(category, ""),
            # 不传默认只回最近 10 家；餐厅过滤（早饭 / 忌口 / 营业时间）后经常一家不剩。
            # v5 单页上限 25（同 search），调用次数不变
            "page_size": 25,
            "show_fields": "business,photos",
        }
        data = await self._get("/v5/place/around", params)
        pois = [self._parse_poi(item) for item in data.get("pois", [])]
        if min_rating is not None:
            # 没有评分的 POI 没法判断，保留下来交给上游决定要不要用
            pois = [p for p in pois if p.rating is None or p.rating >= min_rating]
        return pois

    async def route(self, stops: list[LatLng], mode: str) -> Route:
        if mode not in _DIRECTION_MODES:
            raise ValueError(f"AmapPOIProvider.route 暂不支持 mode={mode!r}，只支持 walking/driving")
        if len(stops) < 2:
            raise ValueError("route 至少需要 2 个点")

        legs: list[RouteLeg] = []
        for a, b in pairwise(stops):
            params = {
                "key": self._api_key,
                "origin": f"{a.lng},{a.lat}",
                "destination": f"{b.lng},{b.lat}",
            }
            data = await self._get(f"/v3/direction/{mode}", params)
            paths = data.get("route", {}).get("paths", [])
            if not paths:
                raise ProviderError(
                    "PROVIDER_TIMEOUT", "高德路径规划无结果", status_code=504, retriable=True
                )
            path = paths[0]
            legs.append(RouteLeg(distance_m=int(path["distance"]), duration_s=int(path["duration"])))

        return Route(
            provider="amap",
            mode=mode,
            legs=legs,
            total_distance_m=sum(leg.distance_m for leg in legs),
            total_duration_s=sum(leg.duration_s for leg in legs),
        )

    async def _get(self, path: str, params: dict) -> dict:
        """3s 超时 + 重试 1 次，仍失败抛 PROVIDER_TIMEOUT（见 providers.md 的失败与降级）。"""
        last_error: Exception | None = None
        for attempt in range(2):
            try:
                resp = await self._client.get(path, params=params, timeout=3.0)
                resp.raise_for_status()
                data = resp.json()
            except httpx.HTTPError as exc:
                last_error = exc
            else:
                if data.get("status") == "1":
                    return data
                last_error = RuntimeError(data.get("info", "amap status != 1"))
            if attempt == 0:
                await asyncio.sleep(0.5)
        raise ProviderError(
            "PROVIDER_TIMEOUT", "高德接口超时或返回异常", status_code=504, retriable=True
        ) from last_error

    def _parse_poi(self, raw: dict) -> POI:
        lng_str, lat_str = raw["location"].split(",")
        lat, lng = gcj02_to_wgs84(float(lat_str), float(lng_str))

        biz_ext = raw.get("business") or raw.get("biz_ext") or {}
        photos = raw.get("photos") or []

        opening_hours = None
        opentime_week = biz_ext.get("opentime_week") if isinstance(biz_ext, dict) else None
        if opentime_week:
            # 高德 place 接口不返回逐天结构化营业时间，只有这段文本描述；
            # 先原样保留，等真正联调时再决定要不要额外做文本解析。
            opening_hours = {"text": opentime_week}

        return POI(
            provider="amap",
            poi_id=raw["id"],
            name=raw["name"],
            name_en=None,
            # v5 的 type 是中文文本（比如 "餐饮服务;中餐厅;川菜"），不是编码，不能用来判断分类；
            # typecode 才是真正的编码字段，踩过这个坑（Tracy 用真实数据测榜单时发现全变成
            # attraction），详见 PR 里的说明。
            category=_category_from_amap_typecode(raw.get("typecode", "")),
            lat=lat,
            lng=lng,
            rating=_parse_rating(biz_ext),
            review_count=None,
            opening_hours=opening_hours,
            ticket_price_cents=None,
            needs_reservation=False,
            needs_ticket=False,
            avg_duration_min=None,
            photo_url=photos[0]["url"] if photos else None,
            deep_link=None,
            raw=raw,
        )
