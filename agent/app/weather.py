"""天气：Open-Meteo 逐日预报（免费、不要 key、全球、最多 16 天）。

只有出发前 16 天以内的日子查得到；更远的日子没有预报（谁都不知道），返回里就没有那一天，
排期照常排，等快出发了再查（打开行程页时调 /api/trips/{id}/weather，或重新生成）。

失败（超时 / 被限流 / 格式不对）一律返回空：天气只是锦上添花，不能让生成失败。
"""

from __future__ import annotations

import logging
import time
from dataclasses import asdict, dataclass
from datetime import date

import httpx

log = logging.getLogger(__name__)

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
HORIZON_DAYS = 16  # Open-Meteo forecast_days 上限
TIMEOUT_S = 4.0
CACHE_TTL_S = 3 * 3600
RAIN_PROB_MIN = 50  # 降水概率 ≥ 50% 且天气代码是雨 / 雪 / 雷阵雨，才算「下雨天」

# WMO 天气代码 → 中文 / 英文简述
_CODE_TEXT: list[tuple[range, str, str]] = [
    (range(1), "晴", "Clear"),
    (range(1, 3), "多云", "Partly cloudy"),
    (range(3, 4), "阴", "Overcast"),
    (range(45, 49), "雾", "Fog"),
    (range(51, 58), "毛毛雨", "Drizzle"),
    (range(61, 66), "雨", "Rain"),
    (range(66, 68), "冻雨", "Freezing rain"),
    (range(71, 78), "雪", "Snow"),
    (range(80, 83), "阵雨", "Showers"),
    (range(85, 87), "阵雪", "Snow showers"),
    (range(95, 100), "雷阵雨", "Thunderstorm"),
]
_WET_CODES = {*range(51, 68), *range(71, 78), *range(80, 83), 85, 86, *range(95, 100)}


@dataclass(frozen=True)
class DayWeather:
    date: date
    code: int
    precip_prob: int | None  # 当天最大降水概率 %，远期有时为空
    t_max: float | None
    t_min: float | None

    @property
    def rainy(self) -> bool:
        if self.code not in _WET_CODES:
            return False
        return self.precip_prob is None or self.precip_prob >= RAIN_PROB_MIN

    @property
    def text_zh(self) -> str:
        return next((zh for r, zh, _ in _CODE_TEXT if self.code in r), "多云")

    @property
    def text_en(self) -> str:
        return next((en for r, _, en in _CODE_TEXT if self.code in r), "Cloudy")

    def to_dict(self) -> dict:
        d = asdict(self)
        d["date"] = self.date.isoformat()
        return {**d, "rainy": self.rainy, "text_zh": self.text_zh, "text_en": self.text_en}


def parse_daily(payload: dict) -> dict[date, DayWeather]:
    daily = payload.get("daily") or {}
    days = daily.get("time") or []
    codes = daily.get("weather_code") or []
    probs = daily.get("precipitation_probability_max") or []
    tmax = daily.get("temperature_2m_max") or []
    tmin = daily.get("temperature_2m_min") or []

    def at(xs: list, i: int):
        return xs[i] if i < len(xs) else None

    out: dict[date, DayWeather] = {}
    for i, raw in enumerate(days):
        code = at(codes, i)
        if code is None:
            continue
        prob = at(probs, i)
        out[date.fromisoformat(raw)] = DayWeather(
            date=date.fromisoformat(raw),
            code=int(code),
            precip_prob=None if prob is None else int(prob),
            t_max=at(tmax, i),
            t_min=at(tmin, i),
        )
    return out


_cache: dict[tuple[float, float], tuple[float, dict[date, DayWeather]]] = {}


async def fetch_forecast(
    lat: float, lng: float, client: httpx.AsyncClient | None = None
) -> dict[date, DayWeather]:
    """lat / lng 附近未来 16 天的逐日天气（日期是当地日期）。同一地点 3 小时内走缓存。"""
    if not lat and not lng:
        return {}
    key = (round(lat, 2), round(lng, 2))
    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < CACHE_TTL_S:
        return hit[1]
    params = {
        "latitude": key[0],
        "longitude": key[1],
        "daily": "weather_code,precipitation_probability_max,temperature_2m_max,temperature_2m_min",
        "timezone": "auto",
        "forecast_days": HORIZON_DAYS,
    }
    try:
        if client is None:
            async with httpx.AsyncClient(timeout=TIMEOUT_S) as c:
                resp = await c.get(FORECAST_URL, params=params)
        else:
            resp = await client.get(FORECAST_URL, params=params, timeout=TIMEOUT_S)
        resp.raise_for_status()
        out = parse_daily(resp.json())
    except (httpx.HTTPError, ValueError, TypeError) as e:
        log.warning("weather_unavailable: %s %s", key, type(e).__name__)
        return {}
    _cache[key] = (time.monotonic(), out)
    return out


async def trip_weather(start: date, days: int, lat: float, lng: float) -> dict[int, DayWeather]:
    """行程第几天（0 起）→ 天气。查不到的天（超出 16 天 / 接口失败）不在结果里。"""
    forecast = await fetch_forecast(lat, lng)
    out: dict[int, DayWeather] = {}
    for i in range(days):
        w = forecast.get(date.fromordinal(start.toordinal() + i))
        if w is not None:
            out[i] = w
    return out
