"""Task 3.1 replan：只改一天，其余不动。纯函数，不碰网络，方便单测。

四种 action（契约见 openapi.yaml /api/itinerary/replan）：
- replace：同一位置换成附近一个同类景点，后面的时间顺延
- remove：删掉，后面的时间前移
- shift_time：把这一站固定到指定开始时间，其他站围绕它重排时间
- insert：把一个新 POI 插进某一天，位置选「当天总通勤增加最少」的

用餐行（A 的 #74 / 11-03 真机测试）：
- replace：换成附近另一家这个时段营业的餐厅，时间不变（餐厅在上一站 2km 内，和生成时一样）
- remove：删掉这一行；之后在这一天做别的修改，也不会把这顿饭自动加回来
- insert 一家餐厅（餐厅榜「加入行程」）：作为一顿饭排进去，不当景点。
  可以指定午餐 / 晚餐；不指定就先填「没选餐厅 / 被删掉」的那顿，都选了就换离这家店最近的那顿
- shift_time 不支持：饭点由排期决定

共同规则：
- 只动目标那一天；locked=true 的 item 时间不变（排期里当作固定时间）
- 用餐（午餐 / 晚餐）由排期重新算，和生成时同一套逻辑
- 不调 LLM：P50 要 < 3 秒；新景点的理由用模板
- 返回要写库的增删改，和受影响的 item id（前端只刷新这些卡片）
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import timedelta
from itertools import permutations

from app.graph.format_output import template_reason
from app.graph.meal_rules import brand_key, open_for, suitable_kinds
from app.graph.models import POI, PlannedItem, TripContext, to_hhmm, to_min
from app.graph.nodes import (
    BRUTE_FORCE_MAX_N,
    _best_order,
    _simulate,
    _simulate_once,
    haversine_km,
    priority,
    travel_min,
)
from app.graph.persist import (
    ARRIVE_PREFIX,
    LEAVE_PREFIX,
    MEAL_SEP,
    MEAL_TITLE,
    meal_kind,
    restaurant_meal_values,
)

REPLACE_TRIES = 10  # 最多试 10 个候选，控制在 P50 < 3s 内


class ReplanError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


Sim = tuple[list[PlannedItem], list[tuple[str, int, int]], int]


@dataclass
class Changes:
    updates: list[tuple[str, dict]] = field(default_factory=list)  # (item_id, 改动的列)
    inserts: list[dict] = field(default_factory=list)
    deletes: list[str] = field(default_factory=list)
    hidden_ids: set[str] = field(default_factory=set)  # locked 行：只改 sort_order，不进 affected
    target_row_id: str | None = None  # 返回给前端的那个 item（replace / shift_time 原地更新）
    target_poi_id: str | None = None  # insert 的新行写库后才有 id，靠 poi_id 找回
    dropped: list[dict] = field(default_factory=list)  # 为了腾位置去掉的行（已经在 deletes 里）


# ---- 行 ↔ POI ------------------------------------------------------------------


def _hhmm(v: str | None) -> str | None:
    return v[:5] if v else None


def row_to_poi(row: dict, provider: str) -> POI:
    """itinerary_items 的 poi 行 → 排期用的 POI。游玩时长用行里的实际时长。"""
    return POI.from_dict(
        {
            "provider": provider,
            "poi_id": row["poi_id"],
            "name": row["title"],
            "category": "attraction",
            "lat": row["lat"],
            "lng": row["lng"],
            "rating": float(row["rating"]) if row.get("rating") is not None else None,
            "opening_hours": row.get("opening_hours"),
            "ticket_price_cents": row.get("ticket_price_cents"),
            "needs_reservation": row.get("needs_reservation", False),
            "needs_ticket": row.get("needs_ticket", False),
            "avg_duration_min": row.get("duration_min"),
            "deep_link": row.get("booking_url"),
        }
    )


def poi_values(p: POI, reason: str | None) -> dict:
    """新景点 / 替换后的景点写进 itinerary_items 的列（和 persist.plan_to_item_rows 一致）。"""
    return {
        "kind": "poi",
        "title": p.name,
        "poi_id": p.poi_id,
        "lat": p.lat,
        "lng": p.lng,
        "needs_reservation": p.needs_reservation,
        "needs_ticket": p.needs_ticket,
        "opening_hours": p.opening_hours,
        "ticket_price_cents": p.ticket_price_cents,
        "rating": round(p.rating, 1) if p.rating is not None else None,
        "booking_url": p.deep_link,
        "notes": reason,
    }


def day_rows(rows: list[dict], day_index: int) -> list[dict]:
    return sorted((r for r in rows if r["day_index"] == day_index), key=lambda r: r["sort_order"])


def poi_rows(rows: list[dict]) -> list[dict]:
    return [r for r in rows if r["kind"] == "poi" and r.get("poi_id")]


def locked_pins(rows: list[dict]) -> dict[str, tuple[int, int]]:
    return {
        r["poi_id"]: (to_min(_hhmm(r["start_time"])), to_min(_hhmm(r["end_time"])))
        for r in poi_rows(rows)
        if r.get("locked") and r.get("start_time") and r.get("end_time")
    }


# ---- 某一天只有半天（AI 对话「第一天 3 点才到」「最后一天 4 点去机场」） --------------
# 记成这一天的一张交通卡（kind = transit），排期读它决定这一天从几点排到几点，之后再改这天也不会排回上午。
# 生成时 trips 填了到达 / 离开时间，也会写同样的卡（persist._window_cards）。ARRIVE_PREFIX / LEAVE_PREFIX 在 persist


def window_row(rows: list[dict], prefix: str) -> dict | None:
    return next(
        (r for r in rows if r["kind"] == "transit" and (r.get("title") or "").startswith(prefix)),
        None,
    )


def day_ctx(rows: list[dict], ctx: TripContext, day: int | None = None) -> TripContext:
    """这一天实际从几点排到几点。rows 是这一天的行，day 从 1 起（不传就看 rows）。

    整个行程的默认值已经在 ctx 里（day_window.apply_windows）；这里再叠上
    这一天单独收窄的时间（ctx.day_windows，不可见）和「抵达」/「离开」卡，取最窄的。

    收窄的结果同时写进 day_windows：排期用 ctx.window()，设了工作日 / 周末时间的用户
    window() 不看 daily_start，只写 daily_start 的话抵达 / 离开卡就不起作用了。
    """
    if day is None and rows:
        day = rows[0]["day_index"]
    w_start, w_end = ctx.day_windows.get(day, (None, None)) if day is not None else (None, None)
    arrive, leave = window_row(rows, ARRIVE_PREFIX), window_row(rows, LEAVE_PREFIX)
    if arrive and arrive.get("start_time"):
        w_start = max(w_start or "00:00", _hhmm(arrive["start_time"]))
    if leave and leave.get("start_time"):
        w_end = min(w_end or "23:59", _hhmm(leave["start_time"]))
    if not w_start and not w_end:
        return ctx
    start = max(ctx.daily_start, w_start) if w_start else ctx.daily_start
    end = min(ctx.daily_end, w_end) if w_end else ctx.daily_end
    per_day = dict(ctx.day_windows)
    if day is not None:
        per_day[day] = (w_start, w_end)
    return replace(ctx, daily_start=start, daily_end=end, day_windows=per_day)


def plan_reflow(
    rows: list[dict],
    ctx: TripContext,
    day0: int,
    provider: str,
    itinerary_id: str,
    day_index: int,
    *,
    extra: list[POI] | None = None,
    protect: set[str] | frozenset[str] = frozenset(),
) -> tuple[Changes, list[dict]]:
    """按（变短了的）这一天重排，尽量多留景点。

    排不下时每次去掉一站：优先去掉「去掉它剩下的就排得下」的站里优先级最低的；
    没有这样的站，才去掉整体优先级最低的再继续。没锁定的站可以换顺序。
    extra：要新加进这一天的景点（还没有行，按名字找来的），一定保留；
    protect：一定保留的行 id（从别的天挪过来的）。为了它们，可以去掉别的站（腾位置）。
    返回 (改动, 去掉的行)。只剩锁定 / 要保留的还排不下 → DAY_FULL。
    """
    extra = list(extra or [])
    keep = list(poi_rows(rows))  # 调用方传进来的顺序（当天的行按 sort_order，挪过来的排在最后）
    pins = locked_pins(rows)
    dropped: list[dict] = []

    def rank(r: dict):
        return (priority(row_to_poi(r, provider), ctx.interests), -r["sort_order"])

    def fit(rs: list[dict]) -> Sim | None:
        pois = [row_to_poi(r, provider) for r in rs]
        if not pins and len(pois) + len(extra) <= BRUTE_FORCE_MAX_N:
            if not pois and not extra:
                return _sim([], ctx, day0, pins)
            return _best_order(pois + extra, ctx, day0)
        return _fit_in_order(pois, extra, ctx, day0, pins)  # 有锁定的站：保持原顺序

    sim = fit(keep)
    while sim is None:
        movable = [r for r in keep if not r.get("locked") and r["id"] not in protect]
        if not movable:
            raise ReplanError(409, "DAY_FULL", "锁定的安排和这个时间冲突，先解锁再改")
        enough = [r for r in movable if fit([x for x in keep if x is not r]) is not None]
        victim = min(enough or movable, key=rank)
        keep.remove(victim)
        dropped.append(victim)
        sim = fit(keep)
    items, meals, travel = sim
    # 饭点超出这一天的时间（比如 13:00 要走，午饭排到 12:55–13:55）就不吃了，diff_day 会删掉那一行
    lo, hi = ctx.window(day0)
    sim = (items, [m for m in meals if m[1] >= lo and m[2] <= hi], travel)
    ch = diff_day(rows, sim, itinerary_id, day_index)
    ch.deletes.extend(r["id"] for r in dropped)
    return ch, dropped


def _fit_in_order(
    pois: list[POI], extra: list[POI], ctx: TripContext, day0: int, pins: dict
) -> Sim | None:
    """顺序不变，新加的景点逐个插到最顺路的位置。"""
    seq = list(pois)
    if not extra:
        return _sim(seq, ctx, day0, pins)
    best: tuple[list[POI], Sim] | None = None
    for p in extra:
        best = None
        for i in range(len(seq) + 1):
            trial = [*seq[:i], p, *seq[i:]]
            sim = _sim(trial, ctx, day0, pins)
            if sim is not None and (best is None or _key(sim) < _key(best[1])):
                best = (trial, sim)
        if best is None:
            return None
        seq = best[0]
    return best[1] if best else None


def _key(sim: Sim) -> tuple[int, int]:
    items, _, travel = sim
    return travel, items[-1].end_min if items else 0


# ---- 跨天：挪到另一天 / 两站互换（AI 对话 move / swap） ---------------------------------


def plan_relocate(
    rows: list[dict],
    moves: dict[str, int],
    ctx_for: Callable[[list[dict], int], TripContext],
    provider: str,
    itinerary_id: str,
) -> tuple[Changes, list[dict]]:
    """moves = {行 id: 挪到第几天}。行 id 不变（只改 day_index），涉及的每一天各自重排。

    挪过来的一定保留；目标那天排不下时，去掉那天优先级最低的其他站（plan_reflow 腾位置）。
    ctx_for(这一天的行, 第几天) → 这一天的时间范围。返回合并后的改动和被去掉的行。
    """
    by_id = {r["id"]: r for r in rows}
    days = sorted({by_id[i]["day_index"] for i in moves} | set(moves.values()))
    total = Changes()
    dropped: list[dict] = []
    for day in days:
        rs = [r for r in rows if r["day_index"] == day and r["id"] not in moves]
        incoming = [{**by_id[i], "day_index": day} for i, d in moves.items() if d == day]
        rs = sorted(rs, key=lambda r: r["sort_order"]) + incoming
        ch, gone = plan_reflow(
            rs,
            ctx_for(rs, day),
            day - 1,
            provider,
            itinerary_id,
            day,
            protect={r["id"] for r in incoming},
        )
        updated = {i for i, _ in ch.updates}
        for r in incoming:  # 时间恰好没变也要改 day_index
            if r["id"] not in updated:
                ch.updates.append((r["id"], {}))
        ch.updates = [
            (i, {**v, "day_index": day}) if moves.get(i) == day else (i, v) for i, v in ch.updates
        ]
        total.updates += ch.updates
        total.inserts += ch.inserts
        total.deletes += ch.deletes
        total.hidden_ids |= ch.hidden_ids
        dropped += gone
    return total, dropped


def insert_as_update(ch: Changes, poi_id: str, row_id: str) -> Changes:
    """腾位置换景点时，新景点是作为 insert 算出来的；改成原地更新被换掉的那一行（卡片直接翻转）。"""
    new = next((r for r in ch.inserts if r.get("poi_id") == poi_id), None)
    if new is None:
        return ch
    ch.inserts.remove(new)
    values = {k: v for k, v in new.items() if k not in ("itinerary_id", "day_index", "locked")}
    ch.updates = [(i, v) for i, v in ch.updates if i != row_id] + [(row_id, values)]
    ch.deletes = [i for i in ch.deletes if i != row_id]
    ch.target_row_id = row_id
    ch.target_poi_id = None
    return ch


def plan_add(
    rows: list[dict], ranked: list[POI], ctx: TripContext, day0: int, provider: str
) -> tuple[POI, Sim]:
    """给这一天加一站：候选按顺序试，第一个排得进去的就用（plan_insert 自己挑最顺路的位置）。"""
    for cand in ranked[:REPLACE_TRIES]:
        try:
            return cand, plan_insert(rows, cand, ctx, day0, provider)
        except ReplanError:
            continue
    raise ReplanError(409, "DAY_FULL", "这一天附近没有还能排进去的景点了")


def _sim(pois: list[POI], ctx: TripContext, day0: int, pins: dict) -> Sim | None:
    return _simulate(tuple(pois), ctx, day0, pinned=pins or None)


# ---- 四种 action -----------------------------------------------------------------


def plan_remove(rows: list[dict], target: dict, ctx: TripContext, day0: int, provider: str) -> Sim:
    pois = [row_to_poi(r, provider) for r in poi_rows(rows) if r["id"] != target["id"]]
    sim = _sim(pois, ctx, day0, locked_pins(rows))
    if sim is None:  # 删掉一站一般只会更宽松；真排不下说明锁定的站和别的站冲突
        raise ReplanError(409, "DAY_FULL", "删掉之后这一天的时间排不开了")
    return sim


def plan_replace(
    rows: list[dict],
    target: dict,
    candidates: list[POI],
    ctx: TripContext,
    day0: int,
    provider: str,
) -> tuple[POI, Sim]:
    """同一位置换成候选里第一个排得下的（候选已按优先级、距离排好序）。"""
    current = poi_rows(rows)
    idx = next(i for i, r in enumerate(current) if r["id"] == target["id"])
    base = [row_to_poi(r, provider) for r in current]
    pins = locked_pins(rows)
    for cand in candidates[:REPLACE_TRIES]:
        sim = _sim([*base[:idx], cand, *base[idx + 1 :]], ctx, day0, pins)
        if sim is not None:
            return cand, sim
    raise ReplanError(409, "NO_ALTERNATIVE", "附近没有能排进这个时段的同类景点")


def plan_insert(rows: list[dict], new_poi: POI, ctx: TripContext, day0: int, provider: str) -> Sim:
    """试每个插入位置，选当天总通勤最短的；平局选结束最早的。"""
    base = [row_to_poi(r, provider) for r in poi_rows(rows)]
    pins = locked_pins(rows)
    best, best_key = None, None
    for i in range(len(base) + 1):
        sim = _sim([*base[:i], new_poi, *base[i:]], ctx, day0, pins)
        if sim is None:
            continue
        items, _, travel = sim
        key = (travel, items[-1].end_min)
        if best_key is None or key < best_key:
            best, best_key = sim, key
    if best is None:
        raise ReplanError(409, "DAY_FULL", "这一天排不下了，换一天试试")
    return best


def plan_shift(
    rows: list[dict], target: dict, start_hhmm: str, ctx: TripContext, day0: int, provider: str
) -> Sim:
    """顺序不变，把这一站固定在新的开始时间，其他站围绕它重排。"""
    poi = row_to_poi(target, provider)
    start = to_min(start_hhmm)
    end = start + poi.duration_min
    d = ctx.start_date + timedelta(days=day0)
    if not any(o <= start and end <= c for o, c in poi.windows_on(d)):
        raise ReplanError(409, "DAY_FULL", f"{start_hhmm} 不在这个景点的开放时间内")
    lo, hi = ctx.window(day0)  # 工作日 / 周末时间、抵达 / 离开卡都算上
    if start < lo or end > hi:
        raise ReplanError(409, "DAY_FULL", f"{start_hhmm} 超出了每天的出行时间")
    pins = {**locked_pins(rows), poi.poi_id: (start, end)}
    pois = [row_to_poi(r, provider) for r in poi_rows(rows)]
    sim = _sim(pois, ctx, day0, pins)
    if sim is None:
        raise ReplanError(409, "DAY_FULL", "改到这个时间后，前后的景点赶不上了")
    return sim


def rank_replacements(
    found: list[POI], target: dict, exclude_ids: set[str], ctx: TripContext
) -> list[POI]:
    """附近搜到的候选：去掉行程里已有的，按「优先级高、离原景点近」排序。"""
    lat, lng = target["lat"], target["lng"]
    pool = [p for p in found if p.poi_id not in exclude_ids]
    return sorted(
        pool,
        key=lambda p: (
            -priority(p, ctx.interests),
            travel_min(lat, lng, p.lat, p.lng),
            p.poi_id,
        ),
    )


# ---- 用餐行 ---------------------------------------------------------------------


def meal_rows(rows: list[dict]) -> list[dict]:
    return [r for r in rows if r["kind"] == "meal"]


def open_during(p: POI, ctx: TripContext, day0: int, s: int, e: int) -> bool:
    d = ctx.start_date + timedelta(days=day0)
    return any(o <= s and e <= c for o, c in p.windows_on(d))


def meal_open(p: POI, ctx: TripContext, day0: int, s: int, e: int) -> bool:
    """餐厅这顿饭的时间开着吗。不知道营业时间就不卡（景点的默认窗口 21:00 关门，
    会让 20:30 的晚饭永远配不上店）；知道就必须覆盖这顿饭。"""
    return open_for(p, (ctx.start_date + timedelta(days=day0), s, e)) is not False


def meal_neighbors(rows: list[dict], meal_row: dict) -> tuple[tuple[float, float], ...]:
    """用餐行前后的景点坐标：换 / 补的餐厅不能离它们都太远（meal_rules.NEAR_STOP_KM）。"""
    pois = [r for r in poi_rows(rows) if r.get("lat") is not None and r.get("lng") is not None]
    before = [r for r in pois if r["sort_order"] < meal_row["sort_order"]]
    after = [r for r in pois if r["sort_order"] > meal_row["sort_order"]]
    picked = ([before[-1]] if before else []) + ([after[0]] if after else [])
    return tuple((r["lat"], r["lng"]) for r in picked)


def used_restaurants(rows: list[dict], skip_id: str | None = None) -> tuple[frozenset, frozenset]:
    """行程里已经有的店：(poi_id 集合, 品牌集合)。换一家时把被换掉的那行排除在外（skip_id）。"""
    ids, brands = set(), set()
    for r in rows:
        if r.get("id") == skip_id or not r.get("poi_id"):
            continue
        ids.add(r["poi_id"])
        title = r.get("title") or ""
        if r.get("kind") == "meal" and MEAL_SEP in title:
            brands.add(brand_key(title.split(MEAL_SEP, 1)[1]))
    return frozenset(ids), frozenset(brands)


def _stop_before(rows: list[dict], meal_row: dict) -> dict | None:
    before = [r for r in poi_rows(rows) if r["sort_order"] < meal_row["sort_order"]]
    return before[-1] if before else None


def meal_anchor(rows: list[dict], meal_row: dict, ctx: TripContext) -> tuple[float, float]:
    """换餐厅时在哪儿附近找：现在这家店；占位的话用饭前最后一站，再没有用饭后第一站、出发点。"""
    if meal_row.get("lat") is not None and meal_row.get("lng") is not None:
        return meal_row["lat"], meal_row["lng"]
    prev = _stop_before(rows, meal_row)
    after = [r for r in poi_rows(rows) if r["sort_order"] > meal_row["sort_order"]]
    ref = prev or (after[0] if after else None)
    return (ref["lat"], ref["lng"]) if ref else (ctx.base_lat, ctx.base_lng)


def plan_meal_replace(
    rows: list[dict], target: dict, candidates: list[POI], ctx: TripContext, day0: int
) -> tuple[POI, Changes]:
    """用餐行换一家：时间不变，选候选里第一家这个时段营业的（候选已按评分排好序）。"""
    s = to_min(_hhmm(target["start_time"]))
    e = to_min(_hhmm(target["end_time"]))
    prev = _stop_before(rows, target)
    for cand in candidates[:REPLACE_TRIES]:
        if meal_open(cand, ctx, day0, s, e):
            values = restaurant_meal_values(
                meal_kind(target["title"]), cand, prev["title"] if prev else None
            )
            return cand, Changes(updates=[(target["id"], values)], target_row_id=target["id"])
    raise ReplanError(409, "NO_ALTERNATIVE", "附近没有这个时段营业的餐厅")


# 用户点名要的那顿饭（对话「加午饭」、餐厅榜指定午餐）：平时的饭点窗口过了也照样排。
# 平时 14:00 后出发就不补午饭（第一天 13:30 以后才开始玩，生成时就没有午饭）；
# 用户说了「到了先吃饭」「加午饭」，15:30 前出发都算午饭。晚饭放宽到 20:30 前出发
FORCED_LUNCH_END = 15 * 60 + 30
FORCED_DINNER_END = 20 * 60 + 30


def _forced_meal_ctx(ctx: TripContext, kind: str) -> TripContext:
    """把 kind 这顿饭的窗口放宽，并且打开（用户在偏好里关掉了，这次是明确要的）。"""
    mw = ctx.meals
    if kind == "lunch":
        mw = replace(mw, lunch=True, lunch_soft_end=max(mw.lunch_soft_end, FORCED_LUNCH_END))
    elif kind == "dinner":
        mw = replace(mw, dinner=True, dinner_latest=max(mw.dinner_latest, FORCED_DINNER_END))
    return replace(ctx, meals=mw)


def _sim_with_meal(
    pois: list[POI], ctx: TripContext, day0: int, pins: dict, kind: str
) -> Sim | None:
    """排一个一定有 kind 这顿饭的方案。

    先按现在的顺序；排不出来、又没有锁定的站（≤6 站）时换顺序试，取路上时间最短的。
    """

    def has_meal(sim: Sim | None) -> bool:
        return sim is not None and any(k == kind for k, _, _ in sim[1])

    sim = _simulate_once(tuple(pois), ctx, day0, pins or None, late_meals=True)
    if has_meal(sim):
        return sim
    if pins or len(pois) > BRUTE_FORCE_MAX_N:
        return None
    best: Sim | None = None
    for order in permutations(pois):
        cand = _simulate_once(order, ctx, day0, None, late_meals=True)
        if has_meal(cand) and (best is None or cand[2] < best[2]):
            best = cand
    return best


def _make_room_for_meal(
    rows: list[dict], ctx: TripContext, day0: int, provider: str, kind: str
) -> tuple[Sim, list[dict]]:
    """排不进这顿饭：一次去掉一站（没锁定的、优先级最低的），直到排得进。返回 (排期, 去掉的行)。"""
    keep = list(poi_rows(rows))
    pins = locked_pins(rows)
    dropped: list[dict] = []

    def rank(r: dict):
        return (priority(row_to_poi(r, provider), ctx.interests), -r["sort_order"])

    def fit(rs: list[dict]) -> Sim | None:
        return _sim_with_meal([row_to_poi(r, provider) for r in rs], ctx, day0, pins, kind)

    while (sim := fit(keep)) is None:
        movable = [r for r in keep if not r.get("locked")]
        if not movable:
            raise ReplanError(409, "DAY_FULL", f"这一天排不下{MEAL_TITLE[kind]}，换一天试试")
        enough = [r for r in movable if fit([x for x in keep if x is not r]) is not None]
        victim = min(enough or movable, key=rank)
        keep.remove(victim)
        dropped.append(victim)
    return sim, dropped


def plan_meal_insert(
    rows: list[dict],
    restaurant: POI,
    ctx: TripContext,
    day0: int,
    provider: str,
    itinerary_id: str,
    meal: str | None = None,
    *,
    make_room: bool = False,
) -> Changes:
    """餐厅榜「加入行程」/ 对话加饭：作为当天的一顿饭（午餐 / 晚餐），不当景点排。

    meal 指定了是哪顿、但平时的排期里没有这顿饭（比如第一天下午才到，午饭点已经过了），
    就把这顿饭的窗口放宽再排；make_room=True（对话里用户明确要求）时还排不下，
    去掉优先级最低的一站腾出时间（去掉的在 Changes.dropped，回复里会说）。
    """
    pois = [row_to_poi(r, provider) for r in poi_rows(rows)]
    pins = locked_pins(rows)
    sim = _sim(pois, ctx, day0, pins)
    dropped: list[dict] = []
    day_start = ctx.window(day0)[0]
    if meal == "lunch" and day_start > FORCED_LUNCH_END:
        raise ReplanError(
            409, "DAY_FULL", f"这一天 {to_hhmm(day_start)} 才开始，已经过了午饭时间，可以加晚饭"
        )
    if meal is not None and (sim is None or all(k != meal for k, _, _ in sim[1])):
        forced = _forced_meal_ctx(ctx, meal)
        sim = _sim_with_meal(pois, forced, day0, pins, meal)
        if sim is None and make_room:
            sim, dropped = _make_room_for_meal(rows, forced, day0, provider, meal)
        if sim is None:
            raise ReplanError(409, "DAY_FULL", f"这一天排不下{MEAL_TITLE[meal]}，换一天试试")
        ctx = forced  # 下面查营业时间用同一个 ctx
    if sim is None:
        raise ReplanError(409, "DAY_FULL", "这一天的时间排不开了")
    items, meals, _ = sim
    slots = {k: (s, e) for k, s, e in meals}
    by_kind = {meal_kind(r["title"]): r for r in meal_rows(rows)}

    if meal is not None:
        order = [meal]
    else:
        order = _meal_order(slots, by_kind, items, restaurant)

    for kind in order:
        s, e = slots[kind]
        if not meal_open(restaurant, ctx, day0, s, e):
            continue
        prev = [it for it in items if it.end_min <= s]
        values = restaurant_meal_values(kind, restaurant, prev[-1].poi.name if prev else None)
        ch = diff_day(rows, sim, itinerary_id, day0 + 1, meal_override={kind: values})
        ch.deletes.extend(r["id"] for r in dropped)
        ch.dropped = dropped
        old = by_kind.get(kind)
        if old is not None:
            ch.target_row_id = old["id"]
        else:
            ch.target_poi_id = restaurant.poi_id
        return ch
    when = "、".join(MEAL_TITLE[k] for k in order) or "饭点"
    raise ReplanError(409, "DAY_FULL", f"这家店{when}时段不营业，换一家或换一天")


def _meal_order(slots, by_kind, items: list[PlannedItem], r: POI) -> list[str]:
    """先放这家店合适的那顿（烧烤店不进早饭，见 meal_rules.suitable_kinds）；
    同样合适的，先填还没选餐厅（或被删掉）的那顿；都选了，就换离这家店最近的那顿。"""
    kinds = suitable_kinds(r)  # 缓存里没有类型信息时是空列表：哪顿都行

    def unfit(kind: str) -> bool:
        return bool(kinds) and kind not in kinds

    def has_restaurant(kind: str) -> bool:
        row = by_kind.get(kind)
        return row is not None and bool(row.get("poi_id"))

    def distance(kind: str) -> float:
        prev = [it for it in items if it.end_min <= slots[kind][0]] or items
        if not prev:
            return 0.0
        p = prev[-1].poi
        return haversine_km(p.lat, p.lng, r.lat, r.lng)

    return sorted(slots, key=lambda k: (unfit(k), has_restaurant(k), distance(k), slots[k][0]))


# ---- 结果 → 写库的改动 ------------------------------------------------------------


def diff_day(
    rows: list[dict],
    sim: Sim,
    itinerary_id: str,
    day_index: int,
    *,
    replaced: tuple[str, POI] | None = None,
    removed_id: str | None = None,
    meal_override: dict[str, dict] | None = None,
) -> Changes:
    """对比当天的旧行和新排期，算出最少的增删改。

    replaced=(原行 id, 新 POI)：原地更新那一行（id 不变，前端卡片直接翻转）。
    排期里出现、但当天没有对应行的 POI → 新插入（insert）。
    meal_override={lunch: 列}：这顿饭写成指定的餐厅；当天没有这顿饭的行就新插一行。
    其他没有对应行的饭不自动补：多半是用户删掉的。
    """
    meal_override = meal_override or {}
    items, meals, _ = sim
    ch = Changes()
    by_poi = {r["poi_id"]: r for r in poi_rows(rows)}
    row_by_id = {r["id"]: r for r in rows}
    if replaced:
        by_poi[replaced[1].poi_id] = row_by_id[replaced[0]]
        ch.target_row_id = replaced[0]
    if removed_id:
        ch.deletes.append(removed_id)

    timeline: list[tuple[int, str, dict | None, dict]] = []  # (开始分钟, 类别, 旧行, 新值)
    for it in items:
        old = by_poi.get(it.poi.poi_id)
        values = {
            "start_time": it.start,
            "end_time": it.end,
            "duration_min": it.end_min - it.start_min,
        }
        if old is None or (replaced and old["id"] == replaced[0]):
            values.update(poi_values(it.poi, template_reason(it)))
            if old is None:
                ch.target_poi_id = it.poi.poi_id
        timeline.append((it.start_min, "poi", old, values))

    old_meals = [r for r in rows if r["kind"] == "meal"]
    for kind, s, e in meals:
        title = MEAL_TITLE.get(kind, "用餐")
        # 按 lunch / dinner 认旧行（标题可能是「午餐 · 店名」）：只改时间，选好的餐厅保留
        old = next((r for r in old_meals if meal_kind(r["title"]) == kind), None)
        if old is not None:
            old_meals.remove(old)
        elif kind not in meal_override:
            continue  # 用户删掉的这顿饭，重排时不自动加回来
        values = {"start_time": to_hhmm(s), "end_time": to_hhmm(e), "duration_min": e - s}
        if old is None:
            values.update({"kind": "meal", "title": title})
        values.update(meal_override.get(kind, {}))
        timeline.append((s, "meal", old, values))
    ch.deletes.extend(r["id"] for r in old_meals)  # 这次排期里没有这顿饭了

    # 交通 / 住宿 / 自由活动这些行排期不管，按原时间留在时间线里
    for r in rows:
        if r["kind"] not in ("poi", "meal"):
            t = to_min(_hhmm(r["start_time"])) if r.get("start_time") else 24 * 60
            timeline.append((t, "other", r, {}))

    timeline.sort(key=lambda x: (x[0], x[1] != "meal"))
    for sort_order, (_, _, old, values) in enumerate(timeline):
        values = {**values, "sort_order": sort_order}
        if old is None:
            ch.inserts.append(
                {"itinerary_id": itinerary_id, "day_index": day_index, "locked": False, **values}
            )
            continue
        changed = {k: v for k, v in values.items() if _norm(old.get(k)) != _norm(v)}
        if not changed:
            continue
        ch.updates.append((old["id"], changed))
        if old.get("locked"):
            ch.hidden_ids.add(old["id"])
    return ch


def _norm(v):
    if isinstance(v, str) and len(v) == 8 and v[2] == ":" and v[5] == ":":
        return v[:5]  # Postgres time "09:00:00" vs 我们写的 "09:00"
    if isinstance(v, float) and v.is_integer():
        return int(v)
    return v
