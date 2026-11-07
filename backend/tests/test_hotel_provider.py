from datetime import date

import pytest

from providers.hotel import DeepLinkHotelProvider
from providers.models import Quote

_CHECKIN = date(2026, 10, 1)
_CHECKOUT = date(2026, 10, 4)


@pytest.mark.asyncio
async def test_domestic_city_has_no_price_but_has_deep_link():
    provider = DeepLinkHotelProvider()
    quotes = await provider.search("成都", _CHECKIN, _CHECKOUT, 3, "hotel")

    assert len(quotes) == 1
    q = quotes[0]
    Quote.model_validate(q.model_dump())
    assert q.price_cents is None
    assert q.provider == "ctrip"
    assert "ctrip://" in q.deep_link
    assert "adult=3" in q.deep_link


@pytest.mark.asyncio
async def test_known_domestic_city_xian_returns_fixed_quotes_with_geo_fields():
    # 西安演示数据：来不及申请真实 API，国内也补了这一个城市的固定假报价（见文件头注释）
    provider = DeepLinkHotelProvider()
    quotes = await provider.search("西安", _CHECKIN, _CHECKOUT, 2, "hotel")

    assert len(quotes) == 2
    for q in quotes:
        Quote.model_validate(q.model_dump())
        assert q.price_cents is not None
        assert q.provider == "ctrip"
        assert "ctrip://" in q.deep_link
        assert "lat" in q.detail
        assert "distance_to_center_m" in q.detail


@pytest.mark.asyncio
async def test_known_overseas_city_returns_fixed_quotes_with_geo_fields():
    provider = DeepLinkHotelProvider()
    quotes = await provider.search("Tokyo", _CHECKIN, _CHECKOUT, 2, "hotel")

    assert len(quotes) == 2
    for q in quotes:
        Quote.model_validate(q.model_dump())
        assert q.price_cents is not None
        assert q.provider == "booking"
        assert q.deep_link == q.web_fallback  # Booking scheme 没验证过，先当网页链接用
        assert "lat" in q.detail
        assert "distance_to_center_m" in q.detail


@pytest.mark.asyncio
async def test_known_overseas_city_new_york_returns_fixed_quotes_with_geo_fields():
    # New York 演示数据：来不及申请真实 API 之后补的两个城市之一（见文件头注释）
    provider = DeepLinkHotelProvider()
    quotes = await provider.search("New York", _CHECKIN, _CHECKOUT, 2, "hotel")

    assert len(quotes) == 2
    for q in quotes:
        Quote.model_validate(q.model_dump())
        assert q.price_cents is not None
        assert q.provider == "booking"
        assert "lat" in q.detail


@pytest.mark.asyncio
async def test_unknown_overseas_city_falls_back_to_search_link_only():
    provider = DeepLinkHotelProvider()
    quotes = await provider.search("Sydney", _CHECKIN, _CHECKOUT, 1, "any")

    assert len(quotes) == 1
    assert quotes[0].price_cents is None
    assert "booking.com" in quotes[0].deep_link
