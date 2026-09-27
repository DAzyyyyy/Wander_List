"""poi_cache 读写层，见 docs/design/backend/providers.md 缓存策略与 003_tables.sql 的 poi_cache 表。

只包 search()：`poi_cache` 只按 (city, category) 建了索引（004_indexes.sql 的
idx_poi_city_cat），nearby() 是半径查询，这张表当不了它的缓存键，所以 nearby()
直接透传给底层 Provider，不读也不写缓存。Redis 热层按设计文档跳过，比赛规模
Postgres 够用。
"""

from datetime import UTC, datetime, timedelta

import httpx

from providers.models import POI, LatLng, Route
from providers.protocols import POIProvider

_DEFAULT_TTL_DAYS = 7


class CachingPOIProvider:
    def __init__(
        self, inner: POIProvider, supabase: httpx.AsyncClient, ttl_days: int = _DEFAULT_TTL_DAYS
    ):
        self._inner = inner
        self._supabase = supabase
        self._ttl_days = ttl_days

    async def search(self, city: str, category: str, keyword: str | None, limit: int) -> list[POI]:
        if keyword:
            # 带关键词的搜索太具体，命中率低还可能把窄结果污染成"这个城市这个分类的全集"，
            # 直接打真实 Provider，不读也不写缓存
            return await self._inner.search(city, category, keyword, limit)

        cached = await self._read_cache(city, category, limit)
        if cached:
            return cached

        pois = await self._inner.search(city, category, None, limit)
        await self._write_cache(pois, city, category)
        return pois

    async def nearby(
        self, lat: float, lng: float, radius_m: int, category: str, min_rating: float | None
    ) -> list[POI]:
        return await self._inner.nearby(lat, lng, radius_m, category, min_rating)

    async def route(self, stops: list[LatLng], mode: str) -> Route:
        return await self._inner.route(stops, mode)

    async def _read_cache(self, city: str, category: str, limit: int) -> list[POI] | None:
        resp = await self._supabase.get(
            "/poi_cache",
            params={
                "city": f"eq.{city}",
                "category": f"eq.{category}",
                "expires_at": f"gt.{datetime.now(UTC).isoformat()}",
                "select": "payload",
                "limit": str(limit),
            },
        )
        resp.raise_for_status()
        rows = resp.json()
        if not rows:
            return None
        # 命中即返回，不保证凑够 limit 条——缓存没那么多就是没那么多，不回源补齐
        return [POI.model_validate(row["payload"]) for row in rows]

    async def _write_cache(self, pois: list[POI], city: str, category: str) -> None:
        if not pois:
            return
        now = datetime.now(UTC)
        expires_at = now + timedelta(days=self._ttl_days)
        rows = [
            {
                "provider": poi.provider,
                "poi_id": poi.poi_id,
                "city": city,
                "category": category,
                "payload": poi.model_dump(mode="json"),
                "fetched_at": now.isoformat(),
                "expires_at": expires_at.isoformat(),
            }
            for poi in pois
        ]
        # upsert：(provider, poi_id) 是主键，命中就刷新过期时间和内容
        resp = await self._supabase.post(
            "/poi_cache", json=rows, headers={"Prefer": "resolution=merge-duplicates"}
        )
        resp.raise_for_status()
