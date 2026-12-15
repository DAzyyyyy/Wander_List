"""数据库行 ↔ 排期结构 的纯函数映射（不碰网络，方便单测）。

对应表结构：supabase/migrations/003_tables.sql
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

from app.graph.indoor import is_outdoor
from app.graph.models import Plan, PlannedItem, TripContext, meal_windows, to_hhmm, to_min
from app.weather import DayWeather

MEAL_TITLE = {"breakfast": "早餐", "lunch": "午餐", "dinner": "晚餐"}
MEAL_SEP = " · "  # 选了餐厅的用餐行标题：「午餐 · 陈麻婆豆腐」
# 第一天 / 最后一天的交通卡（kind = transit）：「抵达成都」「离开成都」。
# replan.day_ctx 按标题前缀认它们决定这一天从几点排到几点，改名字两边一起改
ARRIVE_PREFIX = "抵达"
LEAVE_PREFIX = "离开"


def restaurant_meal_values(kind: str | None, r, near: str | None) -> dict:
    """选好餐厅的用餐行要写的列（生成和 replan 共用）。r 是 agent 的 POI。"""
    note = f"评分{r.rating:.1f}" if r.rating is not None else "附近好评"
    return {
        "title": f"{MEAL_TITLE.get(kind or '', '用餐')}{MEAL_SEP}{r.name}",
        "poi_id": r.poi_id,
        "lat": r.lat,
        "lng": r.lng,
        "opening_hours": r.opening_hours,
        "rating": round(r.rating, 1) if r.rating is not None else None,
        "booking_url": r.deep_link,
        "notes": note + (f"，就在{near}附近" if near else ""),
    }


def meal_kind(title: str | None) -> str | None:
    """用餐行标题 → lunch / dinner。选了餐厅的标题是「午餐 · 店名」，按前缀认。"""
    for kind, t in MEAL_TITLE.items():
        if title == t or (title or "").startswith(t + MEAL_SEP):
            return kind
    return None


# PostgREST 批量插入要求每一行的 key 集合完全一致，否则整批 400。
# 所以每行都带全部列，没有的值填 None；NOT NULL 的布尔列必须显式给 False。
ITEM_DEFAULTS = {
    "poi_id": None,
    "lat": None,
    "lng": None,
    "duration_min": None,
    "needs_reservation": False,
    "needs_ticket": False,
    "opening_hours": None,
    "ticket_price_cents": None,
    "rating": None,
    "booking_url": None,
    "notes": None,
}

# agent_runs 没有 status 列，且 model / prompt_version 为 NOT NULL，
# 没法直接表示"进行中"。临时约定（不改表）：
#   开始时插入 success=false, error_code='running', model/prompt_version='pending'
#   结束时更新为真实值。
# 正式做法是 B 加 migration：agent_runs.status 列 + model 允许为空。
RUNNING_MARKER = "running"
PENDING = "pending"
# 标记为 running 但超过这个时间还没结束 → 视为失败（实例崩溃 / 被回收）
STALE_RUN_AFTER = timedelta(minutes=5)

SUPPORTED_FIXTURE_CITIES = {"成都": "chengdu"}


class PlanningError(Exception):
    def __init__(self, code: str, message: str, details: dict | None = None) -> None:
        super().__init__(message)
        self.code = code
        # 失败时写进 node_timings，比如 BUDGET_INFEASIBLE 的 min_budget_cents
        self.details = details or {}


def _hhmm(value: str | None, default: str | None) -> str | None:
    # Postgres time 列通过 PostgREST 返回 "09:00:00"
    return value[:5] if value else default


def trip_base(trip: dict, fixture_meta: dict | None = None) -> tuple[float, float] | None:
    """出发点优先级：用户选的酒店（D 的 #46 写 base_lat/lng）> 目的地坐标 > fixture 默认值。"""
    for lat_key, lng_key in (("base_lat", "base_lng"), ("dest_lat", "dest_lng")):
        if trip.get(lat_key) is not None and trip.get(lng_key) is not None:
            return float(trip[lat_key]), float(trip[lng_key])
    base = (fixture_meta or {}).get("default_base") or {}
    if base.get("lat") is not None and base.get("lng") is not None:
        return float(base["lat"]), float(base["lng"])
    return None


def trip_to_ctx(
    trip: dict,
    profile: dict | None,
    fixture_meta: dict | None = None,
    *,
    fallback_base: tuple[float, float] | None = None,
) -> TripContext:
    """trips 行 + 行程发起人的 profiles 行 → TripContext。

    fallback_base：trip 自己没有坐标时用（真实城市传候选景点的中心点）。
    """
    start = date.fromisoformat(trip["start_date"])
    end = date.fromisoformat(trip["end_date"])
    profile = profile or {}

    base = trip_base(trip, fixture_meta) or fallback_base
    if base is None:
        raise PlanningError("NO_BASE_LOCATION", "trip 没有住宿或目的地坐标")

    # migration 015 的新列都用 .get() 读：没跑 migration（列不存在）时行为和以前完全一样
    enabled = profile.get("meals_enabled")
    return TripContext(
        trip_id=trip["id"],
        city=trip["destination_city"],
        start_date=start,
        days=(end - start).days + 1,
        pace=profile.get("pace") or "balanced",
        base_lat=base[0],
        base_lng=base[1],
        interests=list(profile.get("interests") or []),
        daily_start=_hhmm(profile.get("daily_start"), "09:00"),
        daily_end=_hhmm(profile.get("daily_end"), "21:00"),
        weekday_window=(_hhmm(profile["weekday_start"], None), _hhmm(profile["weekday_end"], None)) if profile.get("weekday_start") and profile.get("weekday_end") else None,
        weekend_window=(_hhmm(profile["weekend_start"], None), _hhmm(profile["weekend_end"], None)) if profile.get("weekend_start") and profile.get("weekend_end") else None,
        arrive_at=_hhmm(trip.get("inbound_arrival_time"), None),
        leave_at=_hhmm(trip.get("outbound_departure_time"), None),
        meals=meal_windows(
            profile.get("meal_pace"), list(enabled) if isinstance(enabled, list) else None
        ),
        diet=[d for d in (profile.get("diet") or []) if isinstance(d, str) and d],
    )


def fixture_key(city: str) -> str | None:
    """有手写 fixture 的城市（Provider 挂了时的兜底），没有返回 None。"""
    return SUPPORTED_FIXTURE_CITIES.get(city)


def fixture_for_city(city: str) -> str:
    key = SUPPORTED_FIXTURE_CITIES.get(city)
    if key is None:
        raise PlanningError(
            "UNSUPPORTED_CITY",
            f"Phase 1 只支持硬编码城市 {list(SUPPORTED_FIXTURE_CITIES)}，收到 {city!r}",
        )
    return key


def _window_cards(ctx: TripContext, day_index: int) -> list[tuple[str, int, dict]]:
    """第一天的「抵达<城市>」、最后一天的「离开<城市>」卡（trips 填了到达 / 离开时间才有）。

    卡片的时间是「开始玩 / 结束玩」的时间（和 AI 对话 start_after / leave_by 插的卡一样），
    replan / 对话靠它认这一天的时间范围，不用再读 trips 的字段。
    """
    cards = []
    if day_index == 0 and ctx.arrive_at and ctx.first_day_start:
        at = ctx.first_day_start
        note = f"{ctx.arrive_at} 到达，{at} 之后再开始玩"
        cards.append((at, 0, _transit_row(f"{ARRIVE_PREFIX}{ctx.city}", at, note)))
    if day_index == ctx.days - 1 and ctx.leave_at and ctx.last_day_end:
        at = ctx.last_day_end
        note = f"{ctx.leave_at} 出发，{at} 之前结束游玩"
        cards.append((at, 2, _transit_row(f"{LEAVE_PREFIX}{ctx.city}", at, note)))
    return cards


def _transit_row(title: str, at: str, note: str) -> dict:
    return {
        "kind": "transit",
        "title": title,
        "start_time": at,
        "end_time": at,
        "duration_min": 0,
        "notes": note,
    }


SUNRISE_TAGS = {"sunrise", "sunrise_beach", "sunrise_mountain"}
NIGHT_TAGS = {"nightlife", "night_market", "bar", "night_walk", "night_photo"}


def rain_note(w: DayWeather) -> str:
    prob = f"（降水概率 {w.precip_prob}%）" if w.precip_prob is not None else ""
    return f"☔ 当天预计{w.text_zh}{prob}，记得带伞"


def item_notes(it: PlannedItem, weather: DayWeather | None) -> str:
    """itinerary_items 没有专门的"推荐理由"列，理由和提醒都放 notes，用「 · 」隔开。"""
    p = it.poi
    tags = set(p.tags)
    tips = [it.reason]
    if weather is not None and weather.rainy and is_outdoor(p):
        tips.insert(0, rain_note(weather))  # 放最前面：卡片上一眼能看到
    if tags & SUNRISE_TAGS:
        tips.append("日出时间及开放情况请提前确认")
    elif p.opening_hours is None and tags & NIGHT_TAGS:
        tips.append("营业时间请提前确认")
    return " · ".join(filter(None, tips))


def nearest_stop(dp, start: int, end: int, r) -> str | None:
    """备注「就在 XX 附近」写前后两站里离餐厅近的那个（餐厅可能是在饭后一站附近找到的）。"""
    before = [it for it in dp.items if it.end_min <= start]
    after = [it for it in dp.items if it.start_min >= end]
    stops = ([before[-1].poi] if before else []) + ([after[0].poi] if after else [])
    if not stops:
        return None
    return min(stops, key=lambda p: (p.lat - r.lat) ** 2 + (p.lng - r.lng) ** 2).name


def plan_to_item_rows(plan: Plan, itinerary_id: str) -> list[dict]:
    """Plan → itinerary_items 行。景点、用餐和首尾日的抵达 / 离开卡按开始时间合并成一条时间线。"""
    rows: list[dict] = []
    for dp in plan.days:
        # (开始分钟, 同一分钟的先后, 行)：抵达卡排在当天最前，离开卡排在最后
        entries: list[tuple[int, int, dict]] = [
            (to_min(at), rank, row) for at, rank, row in _window_cards(plan.ctx, dp.day_index)
        ]
        for it in dp.items:
            p = it.poi
            entries.append(
                (
                    it.start_min,
                    1,
                    {
                        "kind": "poi",
                        "title": p.name,
                        "poi_id": p.poi_id,
                        "lat": p.lat,
                        "lng": p.lng,
                        "start_time": it.start,
                        "end_time": it.end,
                        "duration_min": it.end_min - it.start_min,
                        "needs_reservation": p.needs_reservation,
                        "needs_ticket": p.needs_ticket,
                        "opening_hours": p.opening_hours,
                        "ticket_price_cents": p.ticket_price_cents,
                        "rating": round(p.rating, 1) if p.rating is not None else None,
                        "booking_url": p.deep_link,
                        "notes": item_notes(it, plan.ctx.weather.get(dp.day_index)),
                    },
                )
            )
        for kind, s, e in dp.meals:
            row = {
                "kind": "meal",
                "title": MEAL_TITLE.get(kind, "用餐"),
                "start_time": to_hhmm(s),
                "end_time": to_hhmm(e),
                "duration_min": e - s,
            }
            r = dp.restaurants.get(kind)
            if r is not None:  # Task 2.9：真实餐厅
                row.update(restaurant_meal_values(kind, r, nearest_stop(dp, s, e, r)))
            entries.append((s, 1, row))
        entries.sort(key=lambda x: (x[0], x[1]))
        for sort_order, (_, _, row) in enumerate(entries):
            rows.append(
                {
                    "itinerary_id": itinerary_id,
                    # 排期内部 day_index 从 0 开始（start_date + day_index）；
                    # 表里约定从 1 开始（docs/design/database/schema.md），只在写库这一处换算
                    "day_index": dp.day_index + 1,
                    "sort_order": sort_order,
                    **ITEM_DEFAULTS,
                    **row,
                }
            )
    return rows


def run_success_update(plan: Plan) -> dict:
    """生成成功后写回 agent_runs 的字段。"""
    llm = plan.meta.get("llm") or {}
    usage = llm.get("usage") or {}
    model = llm.get("model_returned") or llm.get("model_requested") or "template"
    return {
        "model": model,
        "prompt_version": plan.meta.get("prompt", PENDING),
        "latency_ms": plan.meta.get("timing_ms", {}).get("total"),
        "token_in": usage.get("prompt_tokens"),
        "token_out": usage.get("completion_tokens"),
        "success": True,
        "error_code": None,
        "node_timings": {
            "timing_ms": plan.meta.get("timing_ms"),
            "llm_tier": llm.get("tier"),
            "failed_tiers": llm.get("failed_tiers"),
            "reasons": plan.meta.get("reasons"),
            "replan_attempts": plan.meta.get("replan_attempts"),
            "violations": len(plan.violations),
            "candidates": plan.meta.get("candidates"),  # 来源 provider / fixture，排查用
            "weather": plan.meta.get("weather"),  # 生成时查到的逐日天气（超出 16 天的没有）
            # Task 3.2：缓存命中 / LLM 判断了几个
            "booking_flags": plan.meta.get("booking_flags"),
            # Task 2.9：几顿配上了真实餐厅
            "restaurants": plan.meta.get("restaurants"),
            # Task 2.10：四段估算 + 和用户预算比
            "budget": plan.meta.get("budget"),
            # Task 2.11：演示降级开关（llm / offline），正常生成是 None
            "degrade": plan.meta.get("degrade"),
            # Task 2.7：补充说明解析出的偏好（来源 llm / rules）
            "intent": plan.meta.get("intent"),
            # 排期用的出发点。replan 要用同一个点重算当天时间，否则没改的景点也会跟着变
            "base": [plan.ctx.base_lat, plan.ctx.base_lng],
        },
    }


def run_status(run: dict, now: datetime | None = None) -> str:
    """agent_runs 行 → openapi 的 status（running | succeeded | failed）。"""
    if run.get("success"):
        return "succeeded"
    if run.get("error_code") == RUNNING_MARKER:
        created = datetime.fromisoformat(run["created_at"])
        now = now or datetime.now(UTC)
        return "failed" if now - created > STALE_RUN_AFTER else "running"
    return "failed"
