"""FlightProvider implementations.

Travelpayouts provides cached reference prices from recent Aviasales searches. It is used when
``TRAVELPAYOUTS_API_TOKEN`` is configured. The old deep-link provider remains the safe fallback
when the token is missing, the route has no cached data, or the upstream request fails.

Important: Travelpayouts Data API is not live inventory. UI copy must continue to say that the
third-party page is authoritative.

国内联盟 API 假设拿不到（providers.md 携程/去哪儿一节），海外 Amadeus 又已经关停，
所以国内和海外默认都是"不接真实报价"策略，只是表现形式不同：
- 国内：price_cents 返回 None，只给 deep_link 去携程搜索页，前端展示"去携程查看"
- 海外：demo 常见航线给几条手写的固定假报价，deep_link 指向 Google Flights 搜索页
  ——注意 Google Flights 没有官方 App URL scheme，这个 deep_link 本质是个网页 URL，
  iOS 那边 canOpenURL 大概率直接判 false 走 Safari，效果跟 web_fallback 一样，
  Task 4.5 做跳转逻辑时要知道这一点，别指望它能跳进什么 App。

来不及申请机票/酒店真实 API（Tracy 2026-11 决定），**国内也补了几条固定假数据**，
目前只覆盖 Task 6.5 回归测试要用的两个演示城市（西安、纽约），只是测试用，不代表
国内联盟 API 已经真的接通了——没在表里的国内城市仍然走原来的"只给链接"兜底。
"""

from datetime import date, datetime
from urllib.parse import urljoin

import httpx

from providers.iata import is_domestic_iata
from providers.models import Quote

# 回归测试用的两个演示城市，固定假报价。见文件头注释：来不及申请真实 API 之后的决定。
_DOMESTIC_FIXED_QUOTES: dict[tuple[str, str], list[dict]] = {
    ("PVG", "XIY"): [
        {"carrier": "MU", "depart": "08:10", "arrive": "10:45", "stops": 0, "price_cents": 98000},
        {"carrier": "CA", "depart": "13:30", "arrive": "16:05", "stops": 0, "price_cents": 85000},
    ],
}

# demo 用的固定假数据，只覆盖几条常见航线。真实场景这里应该接 Amadeus/Skyscanner
# 之类的报价源，现在没有可用的免费海外机票数据源，先硬编码占位。
_OVERSEAS_FIXED_QUOTES: dict[tuple[str, str], list[dict]] = {
    ("PVG", "NRT"): [
        {"carrier": "MU", "depart": "09:20", "arrive": "13:05", "stops": 0, "price_cents": 210000},
        {"carrier": "JL", "depart": "15:40", "arrive": "19:25", "stops": 0, "price_cents": 245000},
    ],
    ("PEK", "CDG"): [
        {"carrier": "AF", "depart": "01:15", "arrive": "07:10", "stops": 0, "price_cents": 620000},
    ],
    ("PVG", "ICN"): [
        {"carrier": "OZ", "depart": "10:05", "arrive": "13:20", "stops": 0, "price_cents": 168000},
    ],
    ("PEK", "JFK"): [
        {"carrier": "CA", "depart": "01:05", "arrive": "05:10", "stops": 0, "price_cents": 580000},
        {"carrier": "UA", "depart": "16:20", "arrive": "19:55", "stops": 0, "price_cents": 645000},
    ],
}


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
            fixed = _DOMESTIC_FIXED_QUOTES.get((origin, dest), [])
            if not fixed:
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
            return [
                Quote(
                    provider="ctrip",
                    kind="flight",
                    title=f"{q['carrier']} {origin} → {dest}",
                    price_cents=q["price_cents"],
                    currency="CNY",
                    detail={
                        "origin": origin,
                        "dest": dest,
                        "carrier": q["carrier"],
                        "depart": q["depart"],
                        "arrive": q["arrive"],
                        "stops": q["stops"],
                    },
                    deep_link=deep_link,
                    web_fallback=web_fallback,
                )
                for q in fixed
            ]

        search_url = _google_flights_search_url(origin, dest, depart_date, return_date)
        fixed = _OVERSEAS_FIXED_QUOTES.get((origin, dest), [])
        if not fixed:
            # 没准备这条航线的假数据，退回和国内一样的"只给搜索链接"策略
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
        return [
            Quote(
                provider="google_flights",
                kind="flight",
                title=f"{q['carrier']} {origin} → {dest}",
                price_cents=q["price_cents"],
                currency="CNY",
                detail={
                    "origin": origin,
                    "dest": dest,
                    "carrier": q["carrier"],
                    "depart": q["depart"],
                    "arrive": q["arrive"],
                    "stops": q["stops"],
                },
                deep_link=search_url,
                web_fallback=search_url,
            )
            for q in fixed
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
