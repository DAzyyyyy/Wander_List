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
async def test_known_domestic_city_xian_returns_search_link_without_fake_price():
    provider = DeepLinkHotelProvider()
    quotes = await provider.search("西安", _CHECKIN, _CHECKOUT, 2, "hotel")

    assert len(quotes) == 1
    assert quotes[0].price_cents is None
    assert quotes[0].provider == "ctrip"
    assert "lat" not in quotes[0].detail


@pytest.mark.asyncio
async def test_known_overseas_city_returns_search_link_without_fake_price():
    provider = DeepLinkHotelProvider()
    quotes = await provider.search("Tokyo", _CHECKIN, _CHECKOUT, 2, "hotel")

    assert len(quotes) == 1
    assert quotes[0].price_cents is None
    assert quotes[0].provider == "booking"
    assert quotes[0].deep_link == quotes[0].web_fallback


@pytest.mark.asyncio
async def test_new_york_returns_search_link_without_fake_price():
    provider = DeepLinkHotelProvider()
    quotes = await provider.search("New York", _CHECKIN, _CHECKOUT, 2, "hotel")

    assert len(quotes) == 1
    assert quotes[0].price_cents is None
    assert quotes[0].provider == "booking"


@pytest.mark.asyncio
async def test_unknown_overseas_city_falls_back_to_search_link_only():
    provider = DeepLinkHotelProvider()
    quotes = await provider.search("Sydney", _CHECKIN, _CHECKOUT, 1, "any")

    assert len(quotes) == 1
    assert quotes[0].price_cents is None
    assert "booking.com" in quotes[0].deep_link
