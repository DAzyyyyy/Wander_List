"""按目的地国家切换 Provider，见 docs/design/backend/providers.md。

`trips.market` 字段在建 trip 时就算好，下游（Agent）拿到 country 直接调这个工厂，
不用自己判断走高德还是 Google。
"""

from app.config import get_settings
from providers.amap import AmapPOIProvider
from providers.google import GooglePlacesProvider
from providers.protocols import POIProvider


def poi_provider_for(country: str) -> POIProvider:
    settings = get_settings()
    if country == "CN":
        return AmapPOIProvider(settings.amap_key)
    return GooglePlacesProvider(settings.google_places_key)
