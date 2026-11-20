"""FlightProvider implementations.

Travelpayouts provides cached reference prices from recent Aviasales searches. It is used when
``TRAVELPAYOUTS_API_TOKEN`` is configured. The old deep-link provider remains the safe fallback
when the token is missing, the route has no cached data, or the upstream request fails.

Important: Travelpayouts Data API is not live inventory. UI copy must continue to say that the
third-party page is authoritative.

没有可验证报价时，国内外都只返回第三方搜索入口且 ``price_cents=None``，绝不使用
固定演示价格。Google Flights 没有官方 App URL scheme，因此海外链接本质是网页 URL；
iOS 应按普通 HTTPS 链接打开。用户可手动填写最终查询价格。
"""

from datetime import date, datetime
from urllib.parse import urljoin

import httpx

from providers.iata import is_domestic_iata
from providers.models import Quote


def _ctrip_flight_deep_link(origin: str, dest: str, depart_date: date, pax: int) -> tuple[str, str]:
    # 携程联盟 API 假设拿不到（见 providers.md），这个 scheme 参数名没有真实联调过，
    # 答辩前如果要真的演示跳转，得找一台装了携程 App 的手机核实。
    query = f"dcity={origin}&acity={dest}&date={depart_date.isoformat()}&adult={pax}"
    web_fallback = (
        f"https://flights.ctrip.com/international/search/oneway-{origin}-{dest}"
        f"?depdate={depart_date.isoformat()}&adult={pax}"
    )
    return f"ctrip://wireless/flight_inquire?{query}", web_fallback


def _google_flights_search_url(
    origin: str,
    dest: str,
    depart_date: date,
    return_date: date | None = None,
) -> str:
    query = f"Flights%20from%20{origin}%20to%20{dest}%20on%20{depart_date.isoformat()}"
    if return_date is not None:
        query += f"%20returning%20{return_date.isoformat()}"
    return f"https://www.google.com/travel/flights/search?q={query}"


class DeepLinkFlightProvider:
    async def search(
        self,
        origin: str,
        dest: str,
        depart_date: date,
        pax: int,
        return_date: date | None = None,
    ) -> list[Quote]:
        origin, dest = origin.upper(), dest.upper()

        if is_domestic_iata(origin) and is_domestic_iata(dest):
            deep_link, web_fallback = _ctrip_flight_deep_link(origin, dest, depart_date, pax)
            return [
                Quote(
                    provider="ctrip",
                    kind="flight",
                    title=f"{origin} → {dest} 去携程查看",
                    price_cents=None,
                    currency="CNY",
                    detail={"origin": origin, "dest": dest},
                    deep_link=deep_link,
                    web_fallback=web_fallback,
                )
            ]

        search_url = _google_flights_search_url(origin, dest, depart_date, return_date)
        return [
            Quote(
                provider="google_flights",
                kind="flight",
                title=f"{origin} → {dest} 去 Google Flights 查看",
                price_cents=None,
                currency="CNY",
                detail={"origin": origin, "dest": dest},
                deep_link=search_url,
                web_fallback=search_url,
            )
        ]


_TRAVELPAYOUTS_PRICES_URL = (
    "https://api.travelpayouts.com/aviasales/v3/prices_for_dates"
)
_AVIASALES_BASE_URL = "https://www.aviasales.com/"


def _departure_time(value: object) -> str | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        return datetime.fromisoformat(value).strftime("%H:%M")
    except ValueError:
        return None


def _price_cents(value: object) -> int | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value <= 0:
        return None
    return round(value * 100)


def _aviasales_link(value: object, fallback: str) -> str:
    if not isinstance(value, str) or not value.strip():
        return fallback
    return urljoin(_AVIASALES_BASE_URL, value)


class TravelpayoutsFlightProvider:
    """Fetch cached Aviasales reference prices without exposing the API token to iOS."""

    def __init__(
        self,
        token: str,
        fallback: DeepLinkFlightProvider | None = None,
        client: httpx.AsyncClient | None = None,
        timeout_seconds: float = 5.0,
    ) -> None:
        self._token = token.strip()
        self._fallback = fallback or DeepLinkFlightProvider()
        self._client = client
        self._timeout_seconds = timeout_seconds

    async def search(
        self,
        origin: str,
        dest: str,
        depart_date: date,
        pax: int,
        return_date: date | None = None,
    ) -> list[Quote]:
        origin, dest = origin.upper(), dest.upper()
        if not self._token:
            return await self._fallback.search(origin, dest, depart_date, pax, return_date)

        try:
            payload = await self._fetch(origin, dest, depart_date, return_date)
            quotes = self._parse_quotes(payload, origin, dest, depart_date, return_date, pax)
        except (httpx.HTTPError, TypeError, ValueError):
            quotes = []

        if quotes:
            return quotes
        return await self._fallback.search(origin, dest, depart_date, pax, return_date)

    async def _fetch(
        self,
        origin: str,
        dest: str,
        depart_date: date,
        return_date: date | None,
    ) -> dict:
        params = {
            "origin": origin,
            "destination": dest,
            "departure_at": depart_date.isoformat(),
            "one_way": "false" if return_date is not None else "true",
            "direct": "false",
            "sorting": "price",
            "unique": "false",
            "currency": "cny",
            "limit": 30,
            "page": 1,
        }
        if return_date is not None:
            params["return_at"] = return_date.isoformat()
        headers = {
            "X-Access-Token": self._token,
            "Accept-Encoding": "gzip, deflate",
        }
        if self._client is not None:
            response = await self._client.get(
                _TRAVELPAYOUTS_PRICES_URL,
                params=params,
                headers=headers,
                timeout=self._timeout_seconds,
            )
        else:
            async with httpx.AsyncClient(timeout=self._timeout_seconds) as client:
                response = await client.get(
                    _TRAVELPAYOUTS_PRICES_URL,
                    params=params,
                    headers=headers,
                )
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, dict):
            raise TypeError("Travelpayouts response must be a JSON object")
        return payload

    @staticmethod
    def _parse_quotes(
        payload: dict,
        origin: str,
        dest: str,
        depart_date: date,
        return_date: date | None,
        pax: int,
    ) -> list[Quote]:
        if payload.get("success") is not True or not isinstance(payload.get("data"), list):
            return []

        fallback_url = _google_flights_search_url(origin, dest, depart_date, return_date)
        quotes: list[Quote] = []
        for item in payload["data"]:
            if not isinstance(item, dict):
                continue
            price_cents = _price_cents(item.get("price"))
            if price_cents is None:
                continue

            carrier = item.get("airline") if isinstance(item.get("airline"), str) else None
            flight_number = (
                str(item["flight_number"])
                if item.get("flight_number") is not None
                else None
            )
            deep_link = _aviasales_link(item.get("link"), fallback_url)
            quotes.append(
                Quote(
                    provider="travelpayouts",
                    kind="flight",
                    title=f"{carrier or 'Flight'} {origin} → {dest}",
                    price_cents=price_cents,
                    currency=str(item.get("currency") or payload.get("currency") or "CNY").upper(),
                    detail={
                        "origin": origin,
                        "dest": dest,
                        "origin_airport": item.get("origin_airport"),
                        "destination_airport": item.get("destination_airport"),
                        "carrier": carrier,
                        "flight_number": flight_number,
                        "depart": _departure_time(item.get("departure_at")),
                        "return_depart": _departure_time(item.get("return_at")),
                        "arrive": None,
                        "stops": item.get("transfers"),
                        "duration_min": item.get("duration_to") or item.get("duration"),
                        "passengers": pax,
                        "price_scope": "per_person",
                        "cached_reference_price": True,
                    },
                    deep_link=deep_link,
                    web_fallback=deep_link,
                )
            )
        return quotes
