"""按目的地国家切换 Provider，见 docs/design/backend/providers.md。

`trips.market` 字段在建 trip 时就算好，下游（Agent）拿到 country 直接调这个工厂，
不用自己判断走高德还是 Google。

key 可以由调用方显式传入（agent 服务这样用）；不传时从 backend 的配置读取。
"""

from providers.amap import AmapPOIProvider
from providers.google import GooglePlacesProvider
from providers.protocols import POIProvider


def get_settings():
    # 延迟导入：只有 backend 里不传 key 时才依赖 app.config，
    # agent 显式传 key 时完全不会碰到 backend 的 app 包
    from app.config import get_settings as _get_settings

    return _get_settings()


def poi_provider_for(
    country: str, *, amap_key: str | None = None, google_places_key: str | None = None
) -> POIProvider:
    if country == "CN":
        return AmapPOIProvider(amap_key if amap_key is not None else get_settings().amap_key)
    return GooglePlacesProvider(
        google_places_key
        if google_places_key is not None
        else get_settings().google_places_key
    )
