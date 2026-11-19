from datetime import UTC, date, datetime, timedelta

import httpx
from fastapi import APIRouter, Depends, Query

from app.auth import current_user
from app.config import get_settings
from app.supabase_client import get_supabase
from providers.flight import DeepLinkFlightProvider, TravelpayoutsFlightProvider
from providers.hotel import DeepLinkHotelProvider
from providers.iata import search_airports
from providers.models import Quote

router = APIRouter(tags=["Search"])

_flight_provider = TravelpayoutsFlightProvider(
    token=get_settings().travelpayouts_api_token,
    fallback=DeepLinkFlightProvider(),
)
_hotel_provider = DeepLinkHotelProvider()

_QUOTE_RECORD_TTL_MINUTES = 30


def _sort_by_price(quotes: list[Quote]) -> list[Quote]:
    # 没有真实价格的兜底结果（deep link 占位）排最后，不参与"最便宜"的排序意义
    return sorted(quotes, key=lambda q: (q.price_cents is None, q.price_cents or 0))


async def _record_quotes(supabase: httpx.AsyncClient, quotes: list[Quote]) -> None:
    """写一份 30 分钟有效期的记录到 price_quotes。这不是读写对称的缓存（poi_cache 那种）：
    这几个 Provider 本来就是本地拼 deep link，没有真实付费 API 调用要省，谈不上"缓存命中
    省一次调用"。这里单纯是留档——只记录有真实价格的报价，Task 4.6 选酒店之类的后续动作
    能回查；没价格的占位结果记了也没意义，而且 price_cents 是 NOT NULL，塞不进去。

    写失败不该拖垮搜索请求本身（用户已经拿到结果了），所以吞掉异常，只是不留档，
    这里是这个文件里唯一一处不用 raise_for_status() 让异常往上抛的地方。
    """
    priced = [q for q in quotes if q.price_cents is not None]
    if not priced:
        return
    expires_at = (datetime.now(UTC) + timedelta(minutes=_QUOTE_RECORD_TTL_MINUTES)).isoformat()
    rows = [
        {
            "kind": q.kind,
            "provider": q.provider,
            "payload": q.model_dump(mode="json"),
            "price_cents": q.price_cents,
            "currency": q.currency,
            "deep_link": q.deep_link,
            "expires_at": expires_at,
        }
        for q in priced
    ]
    try:
        resp = await supabase.post("/price_quotes", json=rows)
        resp.raise_for_status()
    except httpx.HTTPError:
        pass


def _flight_quote_to_api(q: Quote) -> dict:
    d = q.detail
    return {
        "provider": q.provider,
        "carrier": d.get("carrier"),
        "depart": d.get("depart"),
        "arrive": d.get("arrive"),
        "stops": d.get("stops"),
        "price_cents": q.price_cents,
        "currency": q.currency,
        "deep_link": q.deep_link,
        "web_fallback": q.web_fallback,
    }


def _hotel_quote_to_api(q: Quote) -> dict:
    d = q.detail
    return {
        "provider": q.provider,
        "title": q.title,
        "price_cents": q.price_cents,
        "currency": q.currency,
        "lat": d.get("lat"),
        "lng": d.get("lng"),
        "rating": d.get("rating"),
        "distance_to_center_m": d.get("distance_to_center_m"),
        "deep_link": q.deep_link,
        "web_fallback": q.web_fallback,
    }


@router.get("/search/airports")
async def search_airports_endpoint(
    q: str = Query(min_length=1),
    user_id: str = Depends(current_user),
) -> dict:
    # 真机测试反馈：机票搜索框之前只能直接输三字码（JFK/EWR），现在按地名模糊搜，
    # 一个城市命中多个机场的话全部返回，iOS 那边做成候选列表让用户选（见 providers/iata.py）。
    return {"airports": search_airports(q)}


@router.get("/search/flights")
async def search_flights(
    origin: str = Query(alias="from"),
    dest: str = Query(alias="to"),
    depart_date: date = Query(alias="date"),
    return_date: date | None = None,
    pax: int = Query(gt=0),
    user_id: str = Depends(current_user),
    supabase: httpx.AsyncClient = Depends(get_supabase),
) -> dict:
    quotes = _sort_by_price(
        await _flight_provider.search(origin, dest, depart_date, pax, return_date)
    )
    await _record_quotes(supabase, quotes)
    return {"options": [_flight_quote_to_api(q) for q in quotes]}


@router.get("/search/hotels")
async def search_hotels(
    city: str,
    checkin: date,
    checkout: date,
    pax: int = Query(gt=0),
    pref: str = "any",
    user_id: str = Depends(current_user),
    supabase: httpx.AsyncClient = Depends(get_supabase),
) -> dict:
    quotes = _sort_by_price(await _hotel_provider.search(city, checkin, checkout, pax, pref))
    await _record_quotes(supabase, quotes)
    return {"options": [_hotel_quote_to_api(q) for q in quotes]}


# Task 4.3 范围外：GET /rankings 是景点/餐厅榜单，接的是 POIProvider 不是这两个报价
# Provider，等排期到了再补，跟机票/酒店比价不是一件事。
