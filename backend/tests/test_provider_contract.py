"""双市场契约测试，见 docs/design/backend/providers.md 验收标准：
同一个 POI model 必须能校验高德和 Google 两边的真实响应。

这条测试打的是真实线上接口（不是 mock），需要真实 AMAP_KEY / GOOGLE_PLACES_KEY。
CI 目前没有配这两个 secret，本地 .env 填好 key 之后才会真的跑，没填就跳过——
跳过不代表通过，答辩前务必本地跑一次留截图（这是"双市场"架构的唯一证明）。
"""

import pytest

from app.config import get_settings
from providers import POI
from providers.factory import poi_provider_for

_settings = get_settings()
_HAS_REAL_KEYS = bool(_settings.amap_key and _settings.google_places_key)

pytestmark = pytest.mark.skipif(
    not _HAS_REAL_KEYS,
    reason="需要本地 .env 里配好真实 AMAP_KEY 和 GOOGLE_PLACES_KEY 才会打线上接口",
)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "city,country",
    [("成都", "CN"), ("Paris", "FR")],
)
async def test_poi_shape_across_markets(city: str, country: str):
    provider = poi_provider_for(country)
    pois = await provider.search(city, "restaurant", None, 10)

    assert len(pois) > 0
    for p in pois:
        POI.model_validate(p.model_dump())  # 同一个 model 两边都要过
