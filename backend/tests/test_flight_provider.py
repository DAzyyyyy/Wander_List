from datetime import date

import httpx
import pytest

from providers.flight import DeepLinkFlightProvider, TravelpayoutsFlightProvider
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


@pytest.mark.asyncio
async def test_travelpayouts_returns_cached_reference_price():
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["X-Access-Token"] == "secret-token"
        assert request.url.params["origin"] == "JFK"
        assert request.url.params["destination"] == "NRT"
        assert request.url.params["departure_at"] == "2026-12-25"
        assert request.url.params["return_at"] == "2027-01-03"
        assert request.url.params["one_way"] == "false"
        assert request.url.params["currency"] == "cny"
        assert "token" not in request.url.params
        return httpx.Response(
            200,
            json={
                "success": True,
                "currency": "cny",
                "data": [
                    {
                        "origin": "JFK",
                        "destination": "NRT",
                        "origin_airport": "JFK",
                        "destination_airport": "NRT",
                        "price": 4321.5,
                        "airline": "JL",
                        "flight_number": "5",
                        "departure_at": "2026-12-25T12:35:00-05:00",
                        "transfers": 0,
                        "duration": 845,
                        "link": "/search/JFK2512NRT1?expected_price_currency=cny",
                    }
                ],
                "error": None,
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        provider = TravelpayoutsFlightProvider(token="secret-token", client=client)
        quotes = await provider.search(
            "jfk", "nrt", date(2026, 12, 25), 2, date(2027, 1, 3)
        )

    assert len(quotes) == 1
    quote = quotes[0]
    Quote.model_validate(quote.model_dump())
    assert quote.provider == "travelpayouts"
    assert quote.price_cents == 432150
    assert quote.currency == "CNY"
    assert quote.detail["depart"] == "12:35"
    assert quote.detail["stops"] == 0
    assert quote.detail["passengers"] == 2
    assert quote.detail["price_scope"] == "per_person"
    assert quote.deep_link.startswith("https://www.aviasales.com/search/")


@pytest.mark.asyncio
async def test_travelpayouts_without_token_uses_existing_fallback():
    provider = TravelpayoutsFlightProvider(token="")

    quotes = await provider.search("LAX", "SYD", date(2026, 12, 25), 1)

    assert len(quotes) == 1
    assert quotes[0].provider == "google_flights"
    assert quotes[0].price_cents is None


@pytest.mark.asyncio
async def test_travelpayouts_error_uses_existing_fallback():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, json={"success": False, "error": "rate limit"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        provider = TravelpayoutsFlightProvider(token="secret-token", client=client)
        quotes = await provider.search("LAX", "SYD", date(2026, 12, 25), 1)

    assert len(quotes) == 1
    assert quotes[0].provider == "google_flights"
    assert quotes[0].price_cents is None


@pytest.mark.asyncio
async def test_travelpayouts_empty_data_uses_existing_fallback():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"success": True, "data": [], "error": None})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        provider = TravelpayoutsFlightProvider(token="secret-token", client=client)
        quotes = await provider.search("LAX", "SYD", date(2026, 12, 25), 1)

    assert len(quotes) == 1
    assert quotes[0].provider == "google_flights"
