"""排期用的数据结构。

POI 字段和 docs/design/backend/providers.md 的 POI model 一一对应。
agent 和 backend 是两个 Python 包，这里先复制一份；B 的 Provider 稳定后可以抽到共享包。
"""

from __future__ import annotations

import json
from dataclasses import MISSING, dataclass, field, fields, replace
from datetime import date
from pathlib import Path

from app.weather import DayWeather
from providers.geo import gcj02_to_wgs84


def to_min(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def to_hhmm(minutes: int) -> str:
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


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
            if set(self.tags) & {"sunrise", "sunrise_beach", "sunrise_mountain"}:
                return [(5 * 60, 21 * 60)]
            if set(self.tags) & {"nightlife", "night_market", "bar", "night_walk", "night_photo"}:
                return [(9 * 60, 23 * 60)]
            return [(to_min(DEFAULT_OPEN_WINDOW[0]), to_min(DEFAULT_OPEN_WINDOW[1]))]
        spans = self.opening_hours.get(WEEKDAY_KEYS[d.weekday()]) or []
        return [(to_min(a), to_min(b)) for a, b in spans]


@dataclass(frozen=True)
class MealWindows:
    """饭点窗口（当天的分钟数）。默认值就是「随缘」，和之前写死在 nodes.py 的常量一模一样。

    - lunch_earliest–lunch_latest：理想饭点，看的是「几点从上一站出发去吃」
    - lunch_soft_start：最早几点坐下吃（下一站会把饭点跨过去时提前吃）
    - lunch_soft_end：被长景点拖过理想饭点，这个时间前出发还补一顿
    - dinner_required_end：这一天的时间覆盖到这里（且 dinner_earliest 前就开始），晚饭是硬约束
    - lunch / dinner：用户在 profiles.meals_enabled 里关掉的那顿不排
    """

    lunch_soft_start: int = 11 * 60
    lunch_earliest: int = 11 * 60 + 30
    lunch_latest: int = 13 * 60
    lunch_soft_end: int = 14 * 60
    dinner_soft_start: int = 17 * 60
    dinner_earliest: int = 17 * 60 + 30
    dinner_latest: int = 19 * 60 + 30
    dinner_required_end: int = 20 * 60 + 30
    breakfast: bool = False
    lunch: bool = True
    dinner: bool = True


# profiles.meal_pace（migration 015）：早一点 / 还行 / 晚一点 → 午饭、晚饭大概几点坐下吃。
# flexible（随缘，默认）不在这里：用 MealWindows() 的宽窗口，和之前的行为完全一样
MEAL_PACE_TARGETS = {
    "early": ("11:00", "17:00"),
    "normal": ("12:30", "18:30"),
    "late": ("14:00", "20:00"),
}


def meal_windows(meal_pace: str | None, meals_enabled: list[str] | None) -> MealWindows:
    """档位 → 饭点窗口。窗口比「随缘」窄：围着目标时间前后 15–30 分钟，排期误差在一刻钟内。

    晚饭硬约束跟着档位走：这一天覆盖到「目标时间 + 1 小时」就一定有晚饭
    （「晚一点」= 20:00–21:00，正好压到默认的 21:00 结束；用随缘的 20:30 会永远不强制）。
    meals_enabled 为空（字段还没有 / 老数据）= 午饭晚饭都排；早饭比赛前不排，忽略。
    """
    mw = MealWindows()
    target = MEAL_PACE_TARGETS.get(meal_pace or "")
    if target is not None:
        lunch, dinner = (to_min(t) for t in target)
        mw = MealWindows(
            lunch_soft_start=lunch - 30,
            lunch_earliest=lunch,
            lunch_latest=lunch + 45,
            lunch_soft_end=lunch + 90,
            dinner_soft_start=dinner - 30,
            dinner_earliest=dinner,
            dinner_latest=dinner + 45,
            dinner_required_end=dinner + 60,
        )
    if meals_enabled is not None:
        mw = replace(
            mw,
            breakfast="breakfast" in meals_enabled,
            lunch="lunch" in meals_enabled,
            dinner="dinner" in meals_enabled,
        )
    return mw


# 第一天落地后多久开始玩（放行李、进市区），最后一天提前多久结束（去机场 / 车站）。
# 和 AI 对话 prompt（itinerary_chat v3 第 3 条）同一个口径
ARRIVAL_BUFFER_MIN = 60
DEPARTURE_BUFFER_MIN = 90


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
    weekday_window: tuple[str, str] | None = None
    weekend_window: tuple[str, str] | None = None
    # trips.inbound_arrival_time / outbound_departure_time（migration 015）：第一天几点到、最后一天几点走。
    # 只有生成时用；生成会写可见的「抵达 / 离开」卡，之后 replan / 对话认卡片（apply_windows 会清掉这两个）
    arrive_at: str | None = None
    leave_at: str | None = None
    meals: MealWindows = field(default_factory=MealWindows)
    # 行程第几天（0 起）→ 天气预报。只有出发前 16 天内查得到的日子才有，排期把户外景点往不下雨的天放
    weather: dict[int, DayWeather] = field(default_factory=dict)
    # profiles.diet：no_spicy / no_seafood / vegetarian / halal / other:花生（App 的 DIET_OPTIONS）
    # 12-15 之前 App 问了、agent 从来没用；挑餐厅时按它过滤（meal_rules.diet_ok）
    diet: list[str] = field(default_factory=list)

    @property
    def items_per_day(self) -> int:
        return PACE_ITEMS_PER_DAY.get(self.pace, 3)

    @property
    def first_day_start(self) -> str | None:
        """第一天最早几点开始玩：到达时间 + 1 小时（过了零点按 23:59 算，那天就排不了东西）。"""
        if not self.arrive_at:
            return None
        return to_hhmm(min(to_min(self.arrive_at) + ARRIVAL_BUFFER_MIN, 23 * 60 + 59))

    @property
    def last_day_end(self) -> str | None:
        """最后一天几点前结束：出发时间 − 1.5 小时（太早的航班按 00:00 算，那天就排不了东西）。"""
        if not self.leave_at:
            return None
        return to_hhmm(max(to_min(self.leave_at) - DEPARTURE_BUFFER_MIN, 0))

    def with_trip_window(self, start: str | None, end: str | None) -> TripContext:
        """整个行程每天改成从 start 开始 / 到 end 结束（备注里「想睡懒觉」、对话里「全部往后推」）。

        这是对这一次行程明确说的，比 profile 里工作日 / 周末的默认时间优先，所以两个默认窗口也一起改；
        不然设了工作日 / 周末时间的用户，window() 只看那两个，这里的调整就丢了。
        """

        def override(w: tuple[str, str] | None) -> tuple[str, str] | None:
            return None if w is None else (start or w[0], end or w[1])

        return replace(
            self,
            daily_start=start or self.daily_start,
            daily_end=end or self.daily_end,
            weekday_window=override(self.weekday_window),
            weekend_window=override(self.weekend_window),
        )

    def window(self, day_index: int) -> tuple[int, int]:
        """第 day_index 天（0 起）从几点排到几点（分钟）。

        每天的默认时间，叠上这一天单独收窄的（day_windows）和首尾日的到达 / 离开，取最窄的。
        replan 传进来的 ctx 已经被 replan.day_ctx 收窄过，这里再叠一次结果不变。
        """
        from datetime import timedelta

        preferred = (
            self.weekend_window
            if (self.start_date + timedelta(days=day_index)).weekday() >= 5
            else self.weekday_window
        )
        start, end = (to_min(v) for v in (preferred or (self.daily_start, self.daily_end)))
        # 显式工作日/周末时间优先；否则选中早鸟或夜生活代表愿意早出/晚归。
        if preferred is None:
            if set(self.interests) & {"sunrise", "sunrise_beach", "sunrise_mountain"}:
                start = min(start, 5 * 60)
            if set(self.interests) & {
                "nightlife",
                "night_market",
                "bar",
                "night_walk",
                "night_photo",
            }:
                end = max(end, 23 * 60)
        w_start, w_end = self.day_windows.get(day_index + 1, (None, None))
        if day_index == 0 and self.first_day_start:
            w_start = max(w_start or "00:00", self.first_day_start)
        if day_index == self.days - 1 and self.last_day_end:
            w_end = min(w_end or "23:59", self.last_day_end)
        if w_start:
            start = max(start, to_min(w_start))
        if w_end:
            end = min(end, to_min(w_end))
        return start, end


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
