"""排期用的数据结构。

POI 字段和 docs/design/backend/providers.md 的 POI model 一一对应。
agent 和 backend 是两个 Python 包，这里先复制一份；B 的 Provider 稳定后可以抽到共享包。
"""

from __future__ import annotations

import json
from dataclasses import MISSING, dataclass, field, fields
from datetime import date
from pathlib import Path

from providers.geo import gcj02_to_wgs84

FIXTURES_DIR = Path(__file__).resolve().parents[2] / "fixtures"

WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

# category 没有建议游玩时长时的默认值（分钟）
DEFAULT_DURATION_MIN = {"attraction": 90, "shopping": 90, "restaurant": 60, "hotel": 0}
# 评分为空时的默认值：取中间偏上，避免"没评分 = 最差"把冷门景点全部淘汰
DEFAULT_RATING = 4.0
# 开放时间为空时的假设窗口（高德很多 POI 没有营业时间）
DEFAULT_OPEN_WINDOW = ("09:00", "21:00")

PACE_ITEMS_PER_DAY = {"chill": 2, "balanced": 3, "packed": 4}


@dataclass
class POI:
    provider: str
    poi_id: str
    name: str
    name_en: str | None
    category: str
    lat: float
    lng: float
    rating: float | None
    review_count: int | None
    opening_hours: dict | None
    ticket_price_cents: int | None
    needs_reservation: bool
    needs_ticket: bool
    avg_duration_min: int | None
    photo_url: str | None
    deep_link: str | None
    raw: dict = field(default_factory=dict)
    # agent 自己加的字段（B 的 POI 没有）：这个 POI 是按哪些兴趣搜出来的，
    # 用于 priority() 的兴趣加权。interests 的取值（nature/history/...）和
    # category（attraction/shopping/...）是两套词，不能直接比。
    tags: list[str] = field(default_factory=list)

    @classmethod
    def from_dict(cls, d: dict) -> POI:
        kwargs = {}
        for f in fields(cls):
            if f.name in d and d[f.name] is not None:
                kwargs[f.name] = d[f.name]
            elif f.default is not MISSING:
                kwargs[f.name] = f.default
            elif f.default_factory is not MISSING:
                kwargs[f.name] = f.default_factory()
            else:
                kwargs[f.name] = None
        return cls(**kwargs)

    @property
    def duration_min(self) -> int:
        if self.avg_duration_min:
            return self.avg_duration_min
        return DEFAULT_DURATION_MIN.get(self.category, 90)

    @property
    def effective_rating(self) -> float:
        return self.rating if self.rating is not None else DEFAULT_RATING

    def windows_on(self, d: date) -> list[tuple[int, int]]:
        """当天的开放时间段（分钟）。空列表 = 当天闭馆。"""
        if self.opening_hours is None:
            return [(to_min(DEFAULT_OPEN_WINDOW[0]), to_min(DEFAULT_OPEN_WINDOW[1]))]
        spans = self.opening_hours.get(WEEKDAY_KEYS[d.weekday()]) or []
        return [(to_min(a), to_min(b)) for a, b in spans]


@dataclass
class TripContext:
    trip_id: str | None
    city: str
    start_date: date
    days: int
    pace: str = "balanced"
    base_lat: float = 0.0
    base_lng: float = 0.0
    interests: list[str] = field(default_factory=list)
    daily_start: str = "09:00"
    daily_end: str = "21:00"
    # replan / 对话用：某几天单独收窄的时间范围 {第几天(1 起): (最早开始, 最晚结束)}，见 day_window.py
    day_windows: dict[int, tuple[str | None, str | None]] = field(default_factory=dict)

    @property
    def items_per_day(self) -> int:
        return PACE_ITEMS_PER_DAY.get(self.pace, 3)


@dataclass
class PlannedItem:
    poi: POI
    day_index: int
    order: int
    start_min: int
    end_min: int
    travel_min_from_prev: int
    reason: str | None = None
    reason_source: str | None = None  # llm | template

    @property
    def start(self) -> str:
        return to_hhmm(self.start_min)

    @property
    def end(self) -> str:
        return to_hhmm(self.end_min)


@dataclass
class DayPlan:
    day_index: int
    date: date
    items: list[PlannedItem]
    total_travel_min: int
    meals: list[tuple[str, int, int]] = field(default_factory=list)  # (lunch|dinner, start, end)
    dropped: list[str] = field(default_factory=list)  # 因排不下被砍掉的 poi_id
    # insert_restaurants 选的餐厅：lunch|dinner → POI。没找到的那顿保持「午餐 / 晚餐」占位
    restaurants: dict[str, POI] = field(default_factory=dict)


@dataclass
class Violation:
    code: str
    day_index: int
    poi_id: str | None
    detail: str


@dataclass
class Plan:
    ctx: TripContext
    days: list[DayPlan]
    violations: list[Violation] = field(default_factory=list)
    meta: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {
            "trip_id": self.ctx.trip_id,
            "city": self.ctx.city,
            "days": [
                {
                    "day_index": d.day_index,
                    "date": d.date.isoformat(),
                    "total_travel_min": d.total_travel_min,
                    "meals": [
                        {
                            "kind": k,
                            "start": to_hhmm(s),
                            "end": to_hhmm(e),
                            "restaurant": d.restaurants[k].name if k in d.restaurants else None,
                        }
                        for k, s, e in d.meals
                    ],
                    "items": [
                        {
                            "order": it.order,
                            "poi_id": it.poi.poi_id,
                            "name": it.poi.name,
                            "category": it.poi.category,
                            "lat": it.poi.lat,
                            "lng": it.poi.lng,
                            "start": it.start,
                            "end": it.end,
                            "travel_min_from_prev": it.travel_min_from_prev,
                            "reason": it.reason,
                            "reason_source": it.reason_source,
                        }
                        for it in d.items
                    ],
                    "dropped": d.dropped,
                }
                for d in self.days
            ],
            "violations": [v.__dict__ for v in self.violations],
            "meta": self.meta,
        }


def to_min(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def to_hhmm(minutes: int) -> str:
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def load_fixture(city: str = "chengdu") -> tuple[list[POI], dict]:
    """读手写 fixture。坐标统一转成 WGS-84 再交给排期 / 写库。

    fixture 是照着高德地图手写的，坐标是 GCJ-02（见 json 的 coord_system）；库里约定存 WGS-84，
    A 的地图（#56）按 WGS-84 画，不转会往东南偏约 370 米。
    """
    data = json.loads((FIXTURES_DIR / f"{city}.json").read_text(encoding="utf-8"))
    if data.get("coord_system") == "GCJ-02":
        for p in [*data["pois"], data.get("default_base") or {}]:
            if "lat" in p and "lng" in p:
                p["lat"], p["lng"] = gcj02_to_wgs84(p["lat"], p["lng"])
        data["coord_system"] = "WGS-84"
    return [POI.from_dict(p) for p in data["pois"]], data
