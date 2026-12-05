"""天气接口。

- GET /api/weather?lat=&lng=：某地未来 16 天逐日天气（首页的天气卡用，和排期用的是同一份数据）。
- GET /api/itinerary/{itinerary_id}/weather：行程每天的天气 + 下雨天的户外景点提醒。
  App 打开行程页时调：出发前 16 天以内才查得到，更远的日子 weather 为 null。
  生成后的行程不会被偷偷改：这里只给建议（带伞、和哪天对调），改不改由用户决定。
"""

from __future__ import annotations

import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.itinerary import current_user, get_repo_factory
from app.api.replan import load_itinerary
from app.errors import AgentError
from app.graph.indoor import outdoor_by_name
from app.weather import HORIZON_DAYS, DayWeather, fetch_forecast, trip_weather

router = APIRouter()


@router.get("/weather")
async def weather(
    lat: Annotated[float, Query(ge=-90, le=90)],
    lng: Annotated[float, Query(ge=-180, le=180)],
    user_id: Annotated[str, Depends(current_user)],
) -> dict:
    forecast = await fetch_forecast(lat, lng)
    return {
        "horizon_days": HORIZON_DAYS,
        "days": [w.to_dict() for _, w in sorted(forecast.items())],
    }


def day_report(
    rows: list[dict], start: date, days: int, forecast: dict[int, DayWeather]
) -> list[dict]:
    """每天：天气、户外景点、提醒，以及下雨天建议和哪天对调（那天不下雨、户外景点更少）。"""
    outdoor: dict[int, list[str]] = {i: [] for i in range(days)}
    for r in rows:
        i = (r.get("day_index") or 0) - 1
        if r.get("kind") == "poi" and i in outdoor and outdoor_by_name(r.get("title") or ""):
            outdoor[i].append(r["title"])

    report = []
    for i in range(days):
        w = forecast.get(i)
        entry: dict = {
            "day_index": i + 1,
            "date": date.fromordinal(start.toordinal() + i).isoformat(),
            "weather": w.to_dict() if w else None,
            "outdoor_stops": outdoor[i],
            "tip_zh": None,
            "tip_en": None,
            "swap_with": None,
        }
        if w is not None and w.rainy:
            prob = f"降水概率 {w.precip_prob}%，" if w.precip_prob is not None else ""
            prob_en = f" ({w.precip_prob}% chance)" if w.precip_prob is not None else ""
            if outdoor[i]:
                dry = [
                    j for j in range(days)
                    if j != i and forecast.get(j) is not None and not forecast[j].rainy
                    and len(outdoor[j]) < len(outdoor[i])
                ]  # fmt: skip
                swap = min(dry, key=lambda j: (len(outdoor[j]), abs(j - i))) if dry else None
                names = "、".join(outdoor[i][:3])
                entry["tip_zh"] = (
                    f"Day {i + 1} 预计{w.text_zh}（{prob}记得带伞），{names} 是户外景点"
                )
                entry["tip_en"] = (
                    f"Day {i + 1}: {w.text_en.lower()} expected{prob_en}. Bring an umbrella; {len(outdoor[i])} outdoor stop(s)"
                )
                if swap is not None:
                    entry["swap_with"] = swap + 1
                    entry["tip_zh"] += f"，可以考虑和 Day {swap + 1} 对调"
                    entry["tip_en"] += f". Consider swapping with Day {swap + 1}"
            else:
                entry["tip_zh"] = (
                    f"Day {i + 1} 预计{w.text_zh}（{prob}记得带伞），当天主要是室内景点"
                )
                entry["tip_en"] = (
                    f"Day {i + 1}: {w.text_en.lower()} expected{prob_en}. Bring an umbrella; mostly indoor stops"
                )
        report.append(entry)
    return report


@router.get("/itinerary/{itinerary_id}/weather")
async def itinerary_weather(
    itinerary_id: str,
    user_id: Annotated[str, Depends(current_user)],
    repo_factory: Annotated[object, Depends(get_repo_factory)],
) -> dict:
    try:
        itinerary_id = str(uuid.UUID(itinerary_id))
    except ValueError as e:
        raise AgentError(422, "VALIDATION_ERROR", "itinerary_id 不是合法的 uuid") from e
    repo = repo_factory()
    try:
        rows, _trip, ctx, _provider = await load_itinerary(repo, itinerary_id, user_id)
    finally:
        await repo.aclose()
    forecast = await trip_weather(ctx.start_date, ctx.days, ctx.base_lat, ctx.base_lng)
    days = day_report(rows, ctx.start_date, ctx.days, forecast)
    return {
        "horizon_days": HORIZON_DAYS,
        "has_forecast": bool(forecast),
        "days": days,
        "tips_zh": [d["tip_zh"] for d in days if d["tip_zh"]],
        "tips_en": [d["tip_en"] for d in days if d["tip_en"]],
    }
