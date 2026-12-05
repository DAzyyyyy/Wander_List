"""排期核心：纯函数，确定性，不调 LLM。

cluster_by_geo → schedule_days → validate_constraints
Phase 2 原样包成 LangGraph 节点即可，算法本身不用改。

本质是 VRPTW（带时间窗的车辆路径问题）的简化版：
- 每天一辆"车"（游客），从住宿出发
- 每个景点有时间窗（开放时间）和服务时长（游玩时长）
- 目标：在时间窗约束下最小化通勤
"""

from __future__ import annotations

import math
from datetime import timedelta
from itertools import permutations

from app.graph.indoor import is_outdoor
from app.graph.models import (
    POI,
    DayPlan,
    MealWindows,
    Plan,
    PlannedItem,
    TripContext,
    Violation,
    to_min,
)

# ---- 通勤估算 ----------------------------------------------------------------
# 不接路径规划 API，用直线距离估算，城市道路绕行系数 1.3。走路和坐车取更快的那个：
# - 走路 4.5 km/h，外加 5 分钟（出景点、找路）
# - 打车 / 地铁平均 25 km/h，外加 15 分钟（出景点、等车或进站、下车再走一段）
# 11-20 真机测试：原来一律「25 km/h + 5 分钟」，800 米只算 7 分钟，像瞬移。
# 现在 500 米约 12 分钟、1 公里约 17 分钟、3 公里约 22 分钟、10 公里约 40 分钟。
DETOUR_FACTOR = 1.3
WALK_SPEED_KMH, WALK_OVERHEAD_MIN = 4.5, 5
CITY_SPEED_KMH, RIDE_OVERHEAD_MIN = 25.0, 15

# ---- 硬约束 ------------------------------------------------------------------
MAX_DAILY_COMMUTE_MIN = 150

# ---- 用餐锚点 ----------------------------------------------------------------
# 饭点窗口在 ctx.meals（models.MealWindows），按用户的饭点偏好（profiles.meal_pace）来；
# 默认「随缘」：理想饭点 11:30–13:00 / 17:30–19:30（eval 的漏餐指标也按 ctx.meals 算），
# 下一站会把饭点整个跨过去时 11:00 就先吃；被长景点拖过 13:00 的，14:00 前补一顿。
# 晚饭是硬约束（11-20 真机测试：补位 / 长游玩时长 / 往晚移都会把最后一站拖过 19:30，晚饭就没了）：
# 这一天的时间范围覆盖晚饭时段（随缘是 17:30–20:30）时，排不进晚饭的方案一律不可行，宁可少一站。
# 例外：锁定 / 指定了时间的站正好压在晚饭时段上，那是用户自己定的，不强求
MEAL_DURATION_MIN = 60
# 出发时离饭点只差这么久、而下一站会跨过饭点（比如 10:52 出发、路上 2 小时）：等一会儿先吃
EARLY_MEAL_LEAD_MIN = 30
# 下一站会把整个可接受饭点（午饭到 14:00）都跨过去时，提前更多也先吃：
# 10:20 逛完文殊院、下一站熊猫基地 3 小时，等到 11:00 吃午饭，好过一整天没午饭（11-20）
SWALLOW_LEAD_MIN = 60
# 到了景点最多等多久开门。10-25 eval：曼谷周末市场平日 17:00 才开，12:54 到了干等 4 小时。
# 超过就当这个顺序不可行，交给 _best_order 换顺序 / _schedule_one_day 换景点（固定时间的站不受限）
MAX_WAIT_MIN = 90
# 去吃饭的路上：餐厅选在上一站 1km 内（insert_restaurants），排期时还不知道是哪家，
# 按 1 公里的路程留出来（11-20：景点 11:39 结束、午餐 11:39 开始，中间零分钟）。
# 吃完去下一站的路程照常按上一站算（餐厅就在旁边）。不计入每天的通勤上限
MEAL_TRANSFER_MIN = 15

BRUTE_FORCE_MAX_N = 6  # n ≤ 6 时全排列（6! = 720），更大才需要启发式
# 11-16 西安测试：「不想太累」= 每天 2 个景点 × 90 分钟，9 点到 12 点玩完，下午空着。
# 景点数只是下限：最后一站结束得比这个早，就从附近再补，直到排到这个时间
FILL_UNTIL = {"chill": "14:30", "balanced": "16:00", "packed": "17:30"}
FILL_RADIUS_KM = 6.0  # 补位的景点离这一天的其他景点不能太远
FILL_TRIES = 8  # 每天最多试这么多个补位候选，控制全排列的耗时


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def road_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    return haversine_km(lat1, lng1, lat2, lng2) * DETOUR_FACTOR


def _walk_ride(km: float) -> tuple[float, float]:
    return (
        km / WALK_SPEED_KMH * 60 + WALK_OVERHEAD_MIN,
        km / CITY_SPEED_KMH * 60 + RIDE_OVERHEAD_MIN,
    )


def walkable(km: float) -> bool:
    """这段路走路比坐车快（道路约 0.9 公里以内）。预算里走路的段不算车费。"""
    walk, ride = _walk_ride(km)
    return walk <= ride


def travel_min(lat1: float, lng1: float, lat2: float, lng2: float) -> int:
    return round(min(_walk_ride(road_km(lat1, lng1, lat2, lng2))))


def priority(poi: POI, interests: list[str]) -> float:
    """优先级 = 评分 × 兴趣匹配。

    兴趣匹配看两处：按兴趣搜出来时打的 tags（nature/history/...），
    以及 category（兼容 shopping 这种两套词恰好重合的情况）。
    LLM 推荐并经地图核实的景点（tag "recommended"）再加成：补位搜索里的社区公园
    评分也可能很高，不加成会把名胜挤出行程。fixture 没有 tags，不受影响。
    """
    wanted = set(interests)
    matched = bool(wanted) and (poi.category in wanted or bool(wanted & set(poi.tags)))
    boost = (1.2 if matched else 1.0) * (1.25 if "recommended" in poi.tags else 1.0)
    return poi.effective_rating * boost


# ---- 1. cluster_by_geo ---------------------------------------------------------


def cluster_by_geo(candidates: list[POI], ctx: TripContext) -> tuple[list[list[POI]], list[POI]]:
    """以住宿为中心做 sweep 聚类，把选中的景点按方位切成每天一簇。

    Sweep 算法（Gillett & Miller, 1974）是 VRP 的经典构造启发式：
    按极角排序后顺序切块，保证同一天的景点在同一个方向上，天然减少折返。
    切块起点选在最大角度空隙处，避免把一个密集区域切成两半。

    返回 (每天的景点簇, 剩余候选池)。剩余池用于排不下时补位。
    """
    k = ctx.days * ctx.items_per_day
    ranked = sorted(
        candidates,
        key=lambda p: (
            -priority(p, ctx.interests),
            p.poi_id,
        ),  # poi_id 打破平局，保证确定性
    )
    selected = ranked[:k]

    # “购物”是明确选择，不只是轻微加权：只要 Provider 返回了购物候选，就至少保留一站。
    # 否则高评分名胜仍可能把所有商场/商业街挤出最终行程。
    def is_shopping(p: POI) -> bool:
        return p.category == "shopping" or "shopping" in p.tags

    if "shopping" in ctx.interests and selected and not any(map(is_shopping, selected)):
        shopping = next((p for p in ranked[k:] if is_shopping(p)), None)
        if shopping is not None:
            victim = min(
                (p for p in selected if not is_shopping(p)),
                key=lambda p: (priority(p, ctx.interests), p.poi_id),
            )
            selected[selected.index(victim)] = shopping
    # 保留明确细分体验，避免被普通高评分景点全部挤掉。
    special = {"night_market", "bar", "night_walk", "night_photo", "sunrise_beach", "sunrise_mountain"}
    for interest in (i for i in ctx.interests if i in special):
        if not selected or any(interest in p.tags for p in selected):
            continue
        match = next((p for p in ranked if interest in p.tags and p not in selected), None)
        protected = set(ctx.interests) & special
        victim = next((p for p in reversed(selected) if not (set(p.tags) & protected)), None)
        if match is not None and victim is not None:
            selected[selected.index(victim)] = match
    selected_ids = {p.poi_id for p in selected}
    pool = [p for p in ranked if p.poi_id not in selected_ids]

    def bearing(p: POI) -> float:
        return math.atan2(p.lat - ctx.base_lat, p.lng - ctx.base_lng) % (2 * math.pi)

    by_angle = sorted(selected, key=lambda p: (bearing(p), p.poi_id))
    if len(by_angle) > 1:
        angles = [bearing(p) for p in by_angle]
        gaps = [
            (angles[(i + 1) % len(angles)] - angles[i]) % (2 * math.pi) for i in range(len(angles))
        ]
        start = (gaps.index(max(gaps)) + 1) % len(by_angle)
        by_angle = by_angle[start:] + by_angle[:start]

    per_day = ctx.items_per_day
    clusters = [by_angle[i * per_day : (i + 1) * per_day] for i in range(ctx.days)]
    return clusters, pool


# ---- 2. schedule_days ----------------------------------------------------------


def _simulate(
    order: tuple[POI, ...],
    ctx: TripContext,
    day_index: int,
    pinned: dict[str, tuple[int, int]] | None = None,
) -> tuple[list[PlannedItem], list[tuple[str, int, int]], int] | None:
    """先按「过了饭点也补一顿」排；补的那顿饭让这一天排不下时，退回不补的排法。

    补饭是锦上添花，不能把原本排得下的一天变成排不下。
    """
    return _simulate_once(order, ctx, day_index, pinned, late_meals=True) or _simulate_once(
        order, ctx, day_index, pinned, late_meals=False
    )


def _simulate_once(
    order: tuple[POI, ...],
    ctx: TripContext,
    day_index: int,
    pinned: dict[str, tuple[int, int]] | None,
    *,
    late_meals: bool,
) -> tuple[list[PlannedItem], list[tuple[str, int, int]], int] | None:
    """按给定顺序模拟一天。任何硬约束不满足返回 None。

    arrive = prev_end + travel；start = max(arrive, 开门时间)；end = start + 游玩时长。
    end 超过关门或超过当天结束时间 → 这个顺序不可行。

    pinned（replan 用）：poi_id → (start, end)，时间固定不动（用户锁定的、或被指定了
    新时间的那一站）。赶不上固定的开始时间 → 不可行。生成行程时不传，行为不变。
    """
    d = ctx.start_date + timedelta(days=day_index)
    day_start, day_end = ctx.window(day_index)  # 首尾日按到达 / 离开时间收窄
    t = day_start
    mw = ctx.meals
    lat, lng = ctx.base_lat, ctx.base_lng
    items: list[PlannedItem] = []
    meals: list[tuple[str, int, int]] = []
    # 用户关掉的那顿（profiles.meals_enabled）当作已经吃过：不排，也不算漏
    lunch_done, dinner_done = not mw.lunch, not mw.dinner
    total_travel = 0
    # 早餐仅在当天时间窗口覆盖早晨时安排；首尾日仍服从航班约束。
    sunrise_day = bool(order and any(set(p.tags) & {"sunrise", "sunrise_beach", "sunrise_mountain"} for p in order))
    if mw.breakfast and not sunrise_day and day_start <= 9 * 60 + 30:
        breakfast_start = max(day_start, 7 * 60)
        if breakfast_start + MEAL_DURATION_MIN <= min(day_end, 10 * 60 + 30):
            meals.append(("breakfast", breakfast_start, breakfast_start + MEAL_DURATION_MIN))
            t = breakfast_start + MEAL_DURATION_MIN
    late = mw.lunch_soft_end if late_meals else mw.lunch_latest

    breakfast_done = not mw.breakfast or not sunrise_day
    for idx, poi in enumerate(order):
        is_sunrise = bool(set(poi.tags) & {"sunrise", "sunrise_beach", "sunrise_mountain"})
        if not breakfast_done and not is_sunrise:
            breakfast_start = max(t, 7 * 60)
            if breakfast_start + MEAL_DURATION_MIN <= min(day_end, 10 * 60 + 30):
                meals.append(("breakfast", breakfast_start, breakfast_start + MEAL_DURATION_MIN))
                t = breakfast_start + MEAL_DURATION_MIN
            breakfast_done = True
        tm = travel_min(lat, lng, poi.lat, poi.lng)
        # 用餐：到了饭点先吃；还没到饭点、但下一站会把饭点整个跨过去，也先吃（之前漏午饭的主因）
        pin = pinned.get(poi.poi_id) if pinned else None
        # 下一站开始时间是定的（锁定 / 指定了时间），或者到了还没开门：前面有空档。
        # 能在空档里吃完就在空档里吃，尽量贴着饭点开始，吃完正好出发
        # （10-25 eval：曼谷考山路 14:00 才开，10:45 就到了，中间 3 小时却漏了午饭）
        fixed_start = pin[0] if pin is not None else _opens_after(poi, d, t + tm)
        if fixed_start is not None:
            pin_start = fixed_start
            if not lunch_done:
                lunch_done = _meal_in_gap(
                    meals,
                    "lunch",
                    t + MEAL_TRANSFER_MIN,
                    pin_start - tm,
                    mw.lunch_soft_start,
                    mw.lunch_earliest,
                    mw.lunch_latest,
                )
            if not dinner_done:
                dinner_done = _meal_in_gap(
                    meals,
                    "dinner",
                    t + MEAL_TRANSFER_MIN,
                    pin_start - tm,
                    mw.dinner_soft_start,
                    mw.dinner_earliest,
                    mw.dinner_latest,
                )
            if meals and meals[-1][2] > t:
                t = meals[-1][2]
        est_end = t + tm + poi.duration_min
        # 饭点窗口看的是「几点从上一站出发去吃」，坐下要再晚 MEAL_TRANSFER_MIN
        at_table = t + MEAL_TRANSFER_MIN
        if not lunch_done and _meal_now(
            t, est_end, mw.lunch_soft_start, mw.lunch_earliest, mw.lunch_latest, late
        ):
            start = max(at_table, mw.lunch_soft_start)  # 10:30 多出发的，等到 11:00 再吃
            meals.append(("lunch", start, start + MEAL_DURATION_MIN))
            t = start + MEAL_DURATION_MIN
            lunch_done = True
        elif not dinner_done and _meal_now(
            t,
            est_end,
            mw.dinner_soft_start,
            mw.dinner_earliest,
            mw.dinner_latest,
            mw.dinner_latest,
        ):
            start = max(at_table, mw.dinner_soft_start)
            meals.append(("dinner", start, start + MEAL_DURATION_MIN))
            t = start + MEAL_DURATION_MIN
            dinner_done = True

        arrive = t + tm
        placed = None
        if pinned and poi.poi_id in pinned:
            if arrive <= pinned[poi.poi_id][0]:
                placed = pinned[poi.poi_id]
        else:
            for open_m, close_m in poi.windows_on(d):
                if set(poi.tags) & {"sunrise", "sunrise_beach", "sunrise_mountain"}:
                    close_m = min(close_m, 8 * 60)
                if set(poi.tags) & {"nightlife", "night_market", "bar", "night_walk", "night_photo"}:
                    open_m = max(open_m, 18 * 60)
                start = max(arrive, open_m)
                end = start + poi.duration_min
                if end <= close_m and end <= day_end:
                    placed = (start, end)
                    break
            if placed is not None and placed[0] - arrive > MAX_WAIT_MIN and not (set(poi.tags) & {"nightlife", "night_market", "bar", "night_walk", "night_photo"}):
                return None  # 干等太久：换顺序或换景点
        if placed is None:
            return None

        total_travel += tm
        items.append(
            PlannedItem(
                poi=poi,
                day_index=day_index,
                order=idx,
                start_min=placed[0],
                end_min=placed[1],
                travel_min_from_prev=tm,
            )
        )
        t, lat, lng = placed[1], poi.lat, poi.lng

    if not breakfast_done:
        breakfast_start = max(t, 7 * 60)
        if breakfast_start + MEAL_DURATION_MIN <= min(day_end, 10 * 60 + 30):
            meals.append(("breakfast", breakfast_start, breakfast_start + MEAL_DURATION_MIN))
            t = breakfast_start + MEAL_DURATION_MIN
    if total_travel > MAX_DAILY_COMMUTE_MIN:
        return None
    # 最后一站之后：午饭还没吃、时间还来得及就补上；晚饭安排在 17:30 以后（中间是自由活动）。
    # 和有没有景点无关（11-20：「3 点才到，只保留晚饭」把景点删光后，晚饭也跟着没了）
    if not lunch_done:
        # 出发时间还在饭点里就去吃（11:00 前逛完的等到 11:30）；坐下要再晚 MEAL_TRANSFER_MIN
        depart = t if t >= mw.lunch_soft_start else max(t, mw.lunch_earliest - MEAL_TRANSFER_MIN)
        start = depart + MEAL_TRANSFER_MIN
        if depart <= late and start + MEAL_DURATION_MIN <= day_end:
            meals.append(("lunch", start, start + MEAL_DURATION_MIN))
            t = start + MEAL_DURATION_MIN
            lunch_done = True
    if not dinner_done and t <= mw.dinner_latest:
        start = max(t + MEAL_TRANSFER_MIN, mw.dinner_earliest)
        if start + MEAL_DURATION_MIN <= day_end:
            meals.append(("dinner", start, start + MEAL_DURATION_MIN))
            dinner_done = True
    if not dinner_done and _dinner_required(day_start, day_end, pinned, mw):
        return None
    return items, meals, total_travel


def _dinner_required(day_start: int, day_end: int, pinned: dict | None, mw: MealWindows) -> bool:
    """这一天要不要保证有晚饭：吃晚饭、时间范围覆盖晚饭时段，且晚饭时段没被固定时间的站占着。"""
    if not mw.dinner or day_start > mw.dinner_earliest or day_end < mw.dinner_required_end:
        return False
    hi = mw.dinner_latest + MEAL_DURATION_MIN
    return not any(s < hi and e > mw.dinner_earliest for s, e in (pinned or {}).values())


def _meal_in_gap(
    meals: list,
    kind: str,
    free_from: int,
    free_until: int,
    soft_start: int,
    ideal_start: int,
    ideal_end: int,
) -> bool:
    """在 [free_from, free_until] 这段空档里放一顿饭，尽量贴着理想饭点开始。放下了返回 True。

    free_from 已经含去餐厅的路程，所以最晚开饭可以比理想饭点晚 MEAL_TRANSFER_MIN。
    """
    latest_start = min(free_until - MEAL_DURATION_MIN, ideal_end + MEAL_TRANSFER_MIN)
    start = max(free_from, ideal_start)
    if start > latest_start:
        start = max(free_from, soft_start)  # 理想饭点放不下，退到可接受范围的前段
    if start > latest_start:
        return False
    meals.append((kind, start, start + MEAL_DURATION_MIN))
    return True


def _meal_now(
    t: int, est_end: int, soft_start: int, ideal_start: int, ideal_end: int, soft_end: int
) -> bool:
    """现在（下一站出发前）要不要先吃这顿饭。

    - 已经在理想饭点里 → 吃
    - 在可接受范围的前段，而下一站结束时会超过理想饭点 → 现在不吃就跨过去了，先吃
    - 被前面的长景点拖过了理想饭点，但还在可接受范围内 → 补一顿
    """
    if ideal_start <= t <= ideal_end:
        return True
    # 下一站会把饭点整个跨过去：可接受范围前段直接吃；再早半小时以内的，等到 soft_start 再吃
    if soft_start - EARLY_MEAL_LEAD_MIN <= t < ideal_start and est_end > ideal_end:
        return True
    # 下一站连可接受范围都整个跨过去：再早一点也先吃（等到 soft_start 开饭）
    if soft_start - SWALLOW_LEAD_MIN <= t < ideal_start and est_end > soft_end:
        return True
    return ideal_end < t <= soft_end


def _opens_after(poi: POI, d, arrive: int) -> int | None:
    """到了以后还没开门：返回开门时间（前面有空档）；到了就能进 / 当天不开，返回 None。"""
    for open_m, close_m in poi.windows_on(d):
        if set(poi.tags) & {"nightlife", "night_market", "bar", "night_walk", "night_photo"}:
            open_m = max(open_m, 18 * 60)
        if arrive + poi.duration_min <= close_m:
            return open_m if open_m > arrive else None
    return None


def _best_order(
    pois: list[POI], ctx: TripContext, day_index: int
) -> tuple[list[PlannedItem], list[tuple[str, int, int]], int] | None:
    """在所有可行顺序里选：先选不漏午饭的，再选总通勤最短的；平局选结束时间最早的。

    漏午饭：上午早早逛完一站、下一站是 3 小时的长景点，把整个饭点跨过去了
    （11-20 eval：文殊院 10:22 结束，接熊猫基地 11:07–14:07）。换个顺序通常就能吃上。
    不做硬约束：全天的乐园（环球影城）本来就在园里吃。
    """
    if len(pois) > BRUTE_FORCE_MAX_N:
        raise ValueError(f"per-day n={len(pois)} exceeds brute-force limit")
    best, best_key = None, None
    for order in permutations(pois):
        sim = _simulate(order, ctx, day_index)
        if sim is None:
            continue
        items, meals, travel = sim
        key = (_skips_lunch(items, meals, ctx.meals), travel, items[-1].end_min if items else 0)
        if best_key is None or key < best_key:
            best, best_key = sim, key
    return best


def _skips_lunch(items: list[PlannedItem], meals: list, mw: MealWindows) -> bool:
    """这一天从午饭前玩到午饭后，却没有午饭（和 eval 的漏餐指标同一个口径）。"""
    if not mw.lunch or not items or any(k == "lunch" for k, _, _ in meals):
        return False
    return items[0].start_min < mw.lunch_earliest and items[-1].end_min > mw.lunch_latest


def _schedule_one_day(
    cluster: list[POI], pool: list[POI], ctx: TripContext, day_index: int
) -> DayPlan:
    """排一天：排不下就砍优先级最低的，再从候选池里找附近能排进去的补位。"""
    d = ctx.start_date + timedelta(days=day_index)
    current = list(cluster)
    dropped: list[str] = []

    def best(pois: list[POI]):
        if pois:
            return _best_order(pois, ctx, day_index)
        return _simulate((), ctx, day_index) or ([], [], 0)  # 一个景点都没有也照常排饭

    result = best(current)
    while result is None and current:
        victim = min(current, key=lambda p: (priority(p, ctx.interests), p.poi_id))
        current.remove(victim)
        dropped.append(victim.poi_id)
        pool.append(victim)  # 放回池子，别的日子可能排得下（例如周一闭馆的博物馆）
        result = best(current)

    # 排得下但漏了午饭（11-20 起路程按真实估，排满的日子会这样）：
    # 去掉一站能吃上午饭就去掉，从优先级最低的试起；去掉哪站都吃不上就保持原样
    def skips(res) -> bool:
        return res is not None and _skips_lunch(res[0], res[1], ctx.meals)

    while skips(result) and len(current) > 1:
        for victim in sorted(current, key=lambda p: (priority(p, ctx.interests), p.poi_id)):
            trial = best([p for p in current if p is not victim])
            if trial is not None and not skips(trial):
                current.remove(victim)
                dropped.append(victim.poi_id)
                pool.append(victim)
                result = trial
                break
        else:
            break

    # 补位：按距这一天簇中心的距离，依次尝试。先补够景点数，再补到 FILL_UNTIL
    fill_until = to_min(FILL_UNTIL.get(ctx.pace, FILL_UNTIL["balanced"]))
    max_items = min(BRUTE_FORCE_MAX_N, ctx.items_per_day + 2)

    def ends_early(res) -> bool:
        items = res[0] if res else []
        return not items or items[-1].end_min < fill_until

    def wants_more() -> bool:
        if len(current) < ctx.items_per_day:
            return True
        return len(current) < max_items and ends_early(result)

    if wants_more() and pool:
        if current:
            c_lat = sum(p.lat for p in current) / len(current)
            c_lng = sum(p.lng for p in current) / len(current)
        else:
            c_lat, c_lng = ctx.base_lat, ctx.base_lng
        extra_tries = 0
        for cand in sorted(
            pool, key=lambda p: (haversine_km(c_lat, c_lng, p.lat, p.lng), p.poi_id)
        ):
            if not wants_more():
                break
            if len(current) >= ctx.items_per_day:  # 已经够数，只是想把下午填上
                if haversine_km(c_lat, c_lng, cand.lat, cand.lng) > FILL_RADIUS_KM:
                    break  # 按距离排过序，后面的只会更远
                extra_tries += 1
                if extra_tries > FILL_TRIES:
                    break
            trial = _best_order(current + [cand], ctx, day_index)
            if trial is not None and (skips(result) or not skips(trial)):  # 补位不能补掉午饭
                current.append(cand)
                pool.remove(cand)
                result = trial

    items, meals, travel = result
    return DayPlan(
        day_index=day_index,
        date=d,
        items=items,
        total_travel_min=travel,
        meals=meals,
        dropped=dropped,
    )


def wet_outdoor_count(days: list[DayPlan], ctx: TripContext) -> int:
    """下雨天排了几个户外景点（排期打分用，越少越好）。"""
    n = 0
    for dp in days:
        w = ctx.weather.get(dp.day_index)
        if w is not None and w.rainy:
            n += sum(1 for it in dp.items if is_outdoor(it.poi))
    return n


def schedule_days(clusters: list[list[POI]], pool: list[POI], ctx: TripContext) -> list[DayPlan]:
    """先决定"哪一簇放哪一天"，再逐天排序。

    簇分配要看日期：周一闭馆的博物馆所在的簇不能放周一。
    天数 ≤ 5 时枚举所有分配（5! = 120），选"排进去的景点最多 → 下雨天的户外景点最少 → 总通勤最短"的。
    天气只在出发前 16 天内查得到（ctx.weather），查不到时这一项都是 0，和以前一样。
    整簇换天而不是拆景点：每天的地理聚类不被打乱，效果就是「晴天的户外那天和下雨的室内那天对调」。
    """
    n = len(clusters)

    def evaluate(assignment: tuple[int, ...]) -> tuple[list[DayPlan], tuple]:
        local_pool = list(pool)
        days = [
            _schedule_one_day(clusters[ci], local_pool, ctx, day_idx)
            for day_idx, ci in enumerate(assignment)
        ]
        placed = sum(len(dp.items) for dp in days)
        travel = sum(dp.total_travel_min for dp in days)
        return days, (-placed, wet_outdoor_count(days, ctx), travel)

    candidates = permutations(range(n)) if n <= 5 else [tuple(range(n))]
    best_days, best_key = None, None
    for assignment in candidates:
        days, key = evaluate(assignment)
        if best_key is None or key < best_key:
            best_days, best_key = days, key
    return best_days or []


# ---- 3. validate_constraints ---------------------------------------------------


def validate_constraints(plan: Plan) -> list[Violation]:
    """独立于排期逻辑的硬约束复查（防御性检查，排期写错了这里会抓到）。"""
    ctx = plan.ctx
    out: list[Violation] = []

    for dp in plan.days:
        prev_end, day_end = ctx.window(dp.day_index)
        commute = 0
        for it in dp.items:
            windows = it.poi.windows_on(dp.date)
            if not windows:
                out.append(Violation("CLOSED", dp.day_index, it.poi.poi_id, "当天闭馆"))
            elif not any(o <= it.start_min and it.end_min <= c for o, c in windows):
                out.append(
                    Violation(
                        "OUTSIDE_HOURS",
                        dp.day_index,
                        it.poi.poi_id,
                        f"{it.start}-{it.end} 不在开放时间内",
                    )
                )
            if it.start_min < prev_end:
                out.append(Violation("OVERLAP", dp.day_index, it.poi.poi_id, "和上一站时间重叠"))
            if it.end_min > day_end:
                out.append(Violation("EXCEEDS_DAY_END", dp.day_index, it.poi.poi_id, it.end))
            prev_end = it.end_min
            commute += it.travel_min_from_prev
        if commute > MAX_DAILY_COMMUTE_MIN:
            out.append(Violation("COMMUTE_OVER_LIMIT", dp.day_index, None, f"{commute} min"))
    return out
