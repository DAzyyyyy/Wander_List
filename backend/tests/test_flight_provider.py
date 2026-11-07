from datetime import date

import pytest

from providers.flight import DeepLinkFlightProvider
from providers.models import Quote


@pytest.mark.asyncio
async def test_domestic_route_has_no_price_but_has_deep_link():
    provider = DeepLinkFlightProvider()
    quotes = await provider.search("CTU", "PEK", date(2026, 10, 1), 3)

    assert len(quotes) == 1
    q = quotes[0]
    Quote.model_validate(q.model_dump())
    assert q.price_cents is None
    assert q.provider == "ctrip"
    assert "ctrip://" in q.deep_link
    assert "adult=3" in q.deep_link


@pytest.mark.asyncio
async def test_known_domestic_route_returns_fixed_quotes_with_price():
    # Xi'an 演示数据：来不及申请真实 API，国内也补了这一条固定假报价（见文件头注释）
    provider = DeepLinkFlightProvider()
    quotes = await provider.search("PVG", "XIY", date(2026, 10, 1), 2)

    assert len(quotes) == 2
    for q in quotes:
        Quote.model_validate(q.model_dump())
        assert q.price_cents is not None
        assert q.provider == "ctrip"
        assert "ctrip://" in q.deep_link


@pytest.mark.asyncio
async def test_known_overseas_route_returns_fixed_quotes_with_price():
    provider = DeepLinkFlightProvider()
    quotes = await provider.search("PVG", "NRT", date(2026, 10, 1), 2)

    assert len(quotes) == 2
    for q in quotes:
        Quote.model_validate(q.model_dump())
        assert q.price_cents is not None
        assert q.provider == "google_flights"
        assert q.deep_link == q.web_fallback  # Google Flights 没有 App scheme


@pytest.mark.asyncio
async def test_known_overseas_route_new_york_returns_fixed_quotes_with_price():
    # New York 演示数据：来不及申请真实 API 之后补的两个城市之一（见文件头注释）
    provider = DeepLinkFlightProvider()
    quotes = await provider.search("PEK", "JFK", date(2026, 10, 1), 1)

    assert len(quotes) == 2
    for q in quotes:
        Quote.model_validate(q.model_dump())
        assert q.price_cents is not None
        assert q.provider == "google_flights"


@pytest.mark.asyncio
async def test_unknown_overseas_route_falls_back_to_search_link_only():
    provider = DeepLinkFlightProvider()
    quotes = await provider.search("LAX", "SYD", date(2026, 10, 1), 1)

    assert len(quotes) == 1
    assert quotes[0].price_cents is None
    assert "google.com/travel/flights" in quotes[0].deep_link


@pytest.mark.asyncio
async def test_lowercase_codes_are_normalized():
    provider = DeepLinkFlightProvider()
    quotes = await provider.search("ctu", "pek", date(2026, 10, 1), 1)
    assert quotes[0].provider == "ctrip"
