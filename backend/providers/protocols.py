from datetime import date
from typing import Protocol

from providers.models import POI, LatLng, Quote, Route


class POIProvider(Protocol):
    async def search(
        self, city: str, category: str, keyword: str | None, limit: int
    ) -> list[POI]: ...

    async def nearby(
        self, lat: float, lng: float, radius_m: int, category: str, min_rating: float | None
    ) -> list[POI]: ...

    async def route(self, stops: list[LatLng], mode: str) -> Route: ...


class FlightProvider(Protocol):
    async def search(
        self,
        origin: str,
        dest: str,
        depart_date: date,
        pax: int,
        return_date: date | None = None,
    ) -> list[Quote]: ...


class HotelProvider(Protocol):
    async def search(
        self, city: str, checkin: date, checkout: date, pax: int, pref: str
    ) -> list[Quote]: ...
