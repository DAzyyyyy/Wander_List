"""POST /api/itinerary/replan（Task 3.1）：一键修改单个景点 / 用餐，只改一天。

契约见 openapi.yaml（B 的 #50 加了 insert、provider、day_index、409 DAY_FULL）。
排期逻辑在 app/graph/replan.py；这里负责鉴权、读库、调 Provider、写库。

性能：P50 < 3 秒，不调 LLM。往返次数（Task 3.1 上线时 → 现在）：
- 读库：5 次串行 → 2 轮（itinerary + items 并发；member / trip→profile / run 并发）
- 写库：删、逐条插、改、再查一次 → 删 / 改 / 批量插 / poi_cache 一轮并发，
  目标行用 PATCH 的 return=representation 直接带回
- 连接：共享连接池（app/http_clients.py），不再每个请求重新握手
每段耗时写进响应头 Server-Timing 和一条 replan_timing 结构化日志。
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from pydantic import BaseModel

from app.api.itinerary import (
    current_user,
    get_llm,
    get_poi_provider_factory,
    get_repo_factory,
)
from app.errors import AgentError
from app.graph.booking_flags import persist_flags, resolve_flags
from app.graph.candidates import is_sight, poi_cache_rows, provider_name_for_trip, to_agent_poi
from app.graph.day_window import apply_windows
from app.graph.meal_fill import fill_meal_restaurants, needs_fill
from app.graph.meal_rules import MealNeeds, rank_restaurants
from app.graph.models import POI, to_min
from app.graph.persist import PlanningError, meal_kind, trip_base, trip_to_ctx
from app.graph.replan import (
    Changes,
    ReplanError,
    day_ctx,
    day_rows,
    diff_day,
    meal_anchor,
    meal_neighbors,
    plan_insert,
    plan_meal_insert,
    plan_meal_replace,
    plan_remove,
    plan_replace,
    plan_shift,
    poi_rows,
    rank_replacements,
    used_restaurants,
)
from app.graph.restaurants import WIDE_MIN_RATING, WIDE_RADIUS_M, is_restaurant
from providers import ProviderError
from providers.models import POI as ProviderPOI

log = logging.getLogger(__name__)
router = APIRouter()

REPLACE_RADIUS_M = 3000
REPLACE_MIN_RATING = 4.0
_HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class ReplanConstraints(BaseModel):
    keep_day: bool | None = None
    category: str | None = None


class ReplanRequest(BaseModel):
    itinerary_id: str
    action: Literal["replace", "remove", "shift_time", "insert"]
    item_id: str | None = None
    provider: str | None = None  # 仅 insert
    poi_id: str | None = None  # 仅 insert
    day_index: int | None = None  # 仅 insert，从 1 开始
    meal: Literal["lunch", "dinner"] | None = None  # 仅 insert 餐厅：排成哪顿饭，不传由服务端选
    start_time: str | None = None  # 仅 shift_time，"HH:MM"
    reason: str | None = None
    constraints: ReplanConstraints | None = None


def _bad(message: str) -> AgentError:
    return AgentError(422, "VALIDATION_ERROR", message)


def _uuid(value: str | None, name: str) -> str:
    try:
        return str(uuid.UUID(value or ""))
    except ValueError as e:
        raise _bad(f"{name} 不是合法的 uuid") from e


class _Timer:
    """按阶段记耗时（毫秒）：mark(name) 记下从上一个 mark 到现在的时间。"""

    def __init__(self) -> None:
        self.start = self._last = time.perf_counter()
        self.stages: dict[str, float] = {}

    def mark(self, name: str) -> None:
        now = time.perf_counter()
        self.stages[name] = (now - self._last) * 1000
        self._last = now

    def total(self) -> float:
        return (time.perf_counter() - self.start) * 1000


@router.post("/itinerary/replan")
async def replan(
    body: ReplanRequest,
    request: Request,
    response: Response,
    background: BackgroundTasks,
    user_id: Annotated[str, Depends(current_user)],
    repo_factory: Annotated[object, Depends(get_repo_factory)],
    poi_provider_factory: Annotated[object, Depends(get_poi_provider_factory)],
    llm: Annotated[object, Depends(get_llm)],
) -> dict:
    itinerary_id = _uuid(body.itinerary_id, "itinerary_id")
    timer = _Timer()
    auth_ms = getattr(request.state, "auth_ms", None)  # current_user 记的；测试里被替换就没有
    repo = repo_factory()
    status = "error"  # 意外异常（RepoError 等）也要在日志里看得出来
    try:
        rows, trip, ctx, provider_name = await load_itinerary(repo, itinerary_id, user_id)
        timer.mark("read")

        try:
            changes, new_poi = await _plan(
                body,
                itinerary_id,
                rows,
                ctx,
                provider_name,
                trip,
                repo,
                poi_provider_factory,
                timer,
            )
        except ReplanError as e:
            raise AgentError(e.status, e.code, e.message) from e
        timer.mark("plan")

        item, affected = await _apply(repo, changes, rows, new_poi, ctx.city)
        timer.mark("write")
        if body.action == "insert":
            day = body.day_index
        else:
            item_id = _uuid(body.item_id, "item_id")
            day = next((r["day_index"] for r in rows if r["id"] == item_id), None)
        if day is not None and needs_fill(rows, changes.inserts, changes.deletes, day):
            affected += await fill_meals(repo, poi_provider_factory, trip, ctx, itinerary_id, {day})
            timer.mark("meals")
        # 餐厅不判断购票（生成时也不判断）
        if new_poi is not None and item and "restaurant" not in new_poi.tags:
            # 需购票 / 需预约（Task 3.2）放到响应之后：replan 不能等 LLM。
            # 判断完更新这一行，A 的卡片通过 Realtime 收到角标
            background.add_task(_flag_new_poi, repo_factory, llm, item, new_poi, ctx.city)
        status = "ok"
        return {"item": item, "affected_item_ids": affected}
    except PlanningError as e:
        status = e.code
        raise AgentError(409, e.code, str(e)) from e
    except AgentError as e:
        status = e.code
        raise
    finally:
        await repo.aclose()
        _report(timer, auth_ms, body.action, status, response)


async def load_itinerary(repo, itinerary_id: str, user_id: str):
    """读行程 + 鉴权（replan 和对话共用）：返回 (items, trip, ctx, provider_name)。"""
    # 第 1 轮：两个都只需要 itinerary_id
    itin, rows = await asyncio.gather(
        repo.get_itinerary(itinerary_id), repo.list_items(itinerary_id)
    )
    if not itin:
        raise AgentError(404, "NOT_FOUND", "行程不存在或你不是成员")

    # 第 2 轮：都只需要 trip_id / agent_run_id；profile 依赖 trip.owner_id，串在 trip 后面
    async def trip_and_profile():
        trip = await repo.get_trip(itin["trip_id"])
        profile = await repo.get_profile(trip["owner_id"]) if trip else None
        return trip, profile

    run_id = itin.get("agent_run_id")
    is_member, (trip, profile), run = await asyncio.gather(
        repo.is_member(itin["trip_id"], user_id),
        trip_and_profile(),
        repo.get_run(run_id) if run_id else _none(),
    )
    # 并发读到的数据在鉴权通过前不会用到、也不会返回
    if not is_member or not trip:
        raise AgentError(404, "NOT_FOUND", "行程不存在或你不是成员")
    ctx = trip_to_ctx(trip, profile, fallback_base=_base(run, trip, rows))
    ctx = apply_windows(ctx, (run or {}).get("node_timings"))  # 生成时 / 对话里定的每天时间范围
    return rows, trip, ctx, provider_name_for_trip(trip)


async def _none() -> None:
    return None


async def _flag_new_poi(repo_factory, llm, item: dict, poi: POI, city: str) -> None:
    """后台：判断新换上 / 新插入的景点要不要购票、预约，有变化就更新那一行。"""
    repo = repo_factory()
    try:
        meta = await resolve_flags(repo, llm, [poi], city)
        flags = {"needs_ticket": poi.needs_ticket, "needs_reservation": poi.needs_reservation}
        if any(item.get(k) != v for k, v in flags.items()):
            await repo.update_item(item["id"], flags)
        expires_at = (datetime.now(UTC) + timedelta(days=7)).isoformat()
        await persist_flags(repo, meta, city, expires_at)
    except Exception as e:  # noqa: BLE001 — 后台任务失败只是少个角标
        log.warning("replan_flag_failed item=%s: %s", item.get("id"), type(e).__name__)
    finally:
        await repo.aclose()


def _report(timer: _Timer, auth_ms: float | None, action: str, status: str, response: Response):
    """Server-Timing 头（curl -D - 能看到）+ 一条 JSON 日志（Cloud Run 解析成 jsonPayload）。

    错误响应由 app/errors.py 的 handler 重新生成，拿不到这里的 response 头，只有日志。
    """
    stages = {k: round(v, 1) for k, v in timer.stages.items()}
    total = round(timer.total(), 1)
    parts = [f"{k};dur={v}" for k, v in stages.items()] + [f"app;dur={total}"]
    if auth_ms is not None:
        parts.insert(0, f"auth;dur={auth_ms:.1f}")
    response.headers["Server-Timing"] = ", ".join(parts)
    print(
        json.dumps(
            {
                "severity": "INFO",
                "message": "replan_timing",
                "action": action,
                "status": status,
                "auth_ms": round(auth_ms, 1) if auth_ms is not None else None,
                "app_ms": total,
                **{f"{k}_ms": v for k, v in stages.items()},
            },
            ensure_ascii=False,
        ),
        flush=True,
    )


def _base(run: dict | None, trip: dict, rows: list[dict]) -> tuple[float, float]:
    """生成时用的出发点存在 agent_runs.node_timings.base；老行程没有，就用行程景点的中位数。"""
    stored = ((run or {}).get("node_timings") or {}).get("base")
    if stored and len(stored) == 2:
        return float(stored[0]), float(stored[1])
    base = trip_base(trip)
    if base:
        return base
    pts = poi_rows(rows)
    if not pts:
        raise AgentError(409, "NO_BASE_LOCATION", "行程里没有景点，没法推算出发点")
    lats, lngs = sorted(r["lat"] for r in pts), sorted(r["lng"] for r in pts)
    return lats[len(lats) // 2], lngs[len(lngs) // 2]


async def _plan(
    body, itinerary_id, rows, ctx, provider_name, trip, repo, poi_provider_factory, timer
):
    if body.action == "insert":
        if not body.provider or not body.poi_id or body.day_index is None:
            raise _bad("insert 需要 provider、poi_id、day_index")
        if not 1 <= body.day_index <= ctx.days:
            raise _bad(f"day_index 要在 1 到 {ctx.days} 之间")
        if any(r.get("poi_id") == body.poi_id for r in rows):
            raise AgentError(409, "ALREADY_IN_ITINERARY", "这个景点已经在行程里了")
        payload = await repo.get_cached_poi(body.provider, body.poi_id)
        if payload is None:
            raise AgentError(404, "NOT_FOUND", "找不到这个景点，刷新榜单再试")
        found_poi = ProviderPOI.model_validate(payload)
        day0 = body.day_index - 1
        rs = day_rows(rows, body.day_index)
        ctx = day_ctx(rs, ctx, body.day_index)  # 这一天只有半天（抵达 / 离开）时只在那段时间里排
        if is_restaurant(found_poi):  # 餐厅榜「加入行程」：排成一顿饭，不当景点
            new_poi = to_agent_poi(found_poi, ["restaurant"])
            ch = plan_meal_insert(rs, new_poi, ctx, day0, provider_name, itinerary_id, body.meal)
            return ch, new_poi
        new_poi = to_agent_poi(found_poi, [])
        sim = plan_insert(rs, new_poi, ctx, day0, provider_name)
        return diff_day(rs, sim, itinerary_id, body.day_index), new_poi

    item_id = _uuid(body.item_id, "item_id")
    target = next((r for r in rows if r["id"] == item_id), None)
    if target is None:
        raise AgentError(404, "NOT_FOUND", "这个行程里没有这个 item")
    if target.get("locked"):
        raise AgentError(409, "ITEM_LOCKED", "这一站已锁定，先解锁再修改")
    day_index, day0 = target["day_index"], target["day_index"] - 1
    rs = day_rows(rows, day_index)
    ctx = day_ctx(rs, ctx, day_index)
    if target["kind"] == "meal":
        return await _plan_meal(
            body, target, rows, rs, ctx, day0, trip, repo, poi_provider_factory, timer
        )
    if target["kind"] != "poi" or not target.get("poi_id"):
        raise _bad("只能修改景点和用餐")

    if body.action == "remove":
        sim = plan_remove(rs, target, ctx, day0, provider_name)
        return diff_day(rs, sim, itinerary_id, day_index, removed_id=item_id), None

    if body.action == "shift_time":
        if not body.start_time or not _HHMM.match(body.start_time):
            raise _bad('shift_time 需要 start_time，格式 "HH:MM"')
        sim = plan_shift(rs, target, body.start_time, ctx, day0, provider_name)
        ch = diff_day(rs, sim, itinerary_id, day_index)
        ch.target_row_id = item_id
        return ch, None

    # replace
    category = (body.constraints.category if body.constraints else None) or "attraction"
    timer.mark("validate")
    try:
        provider = poi_provider_factory(trip, repo)
        found = await provider.nearby(
            target["lat"], target["lng"], REPLACE_RADIUS_M, category, REPLACE_MIN_RATING
        )
    except ProviderError as e:
        raise AgentError(
            504, "PROVIDER_TIMEOUT", "地图服务暂时不可用，稍后再试", retriable=True
        ) from e
    finally:
        timer.mark("nearby")
    pool = [to_agent_poi(p, []) for p in found if p.category == category and _usable(p)]
    exclude = {r["poi_id"] for r in rows if r.get("poi_id")}
    ranked = rank_replacements(pool, target, exclude, ctx)
    new_poi, sim = plan_replace(rs, target, ranked, ctx, day0, provider_name)
    ch = diff_day(rs, sim, itinerary_id, day_index, replaced=(item_id, new_poi))
    return ch, new_poi


async def _plan_meal(body, target, rows, rs, ctx, day0, trip, repo, poi_provider_factory, timer):
    """用餐行：remove 直接删；replace 换附近一家同时段营业的餐厅，时间不变。"""
    if body.action == "remove":
        return Changes(deletes=[target["id"]]), None
    if body.action != "replace":
        raise _bad("用餐时间由排期决定，不能单独调整")
    lat, lng = meal_anchor(rs, target, ctx)
    timer.mark("validate")
    try:
        provider = poi_provider_factory(trip, repo)
        found = await provider.nearby(lat, lng, WIDE_RADIUS_M, "restaurant", WIDE_MIN_RATING)
    except ProviderError as e:
        raise AgentError(
            504, "PROVIDER_TIMEOUT", "地图服务暂时不可用，稍后再试", retriable=True
        ) from e
    finally:
        timer.mark("nearby")
    # 行程里已经有的店和品牌不再推（被换掉的这家也不推）；挑法和生成同一套规则（meal_rules）
    used_ids, used_brands = used_restaurants(rows)
    s, e = to_min(target["start_time"][:5]), to_min(target["end_time"][:5])
    needs = MealNeeds(
        kind=meal_kind(target.get("title")),
        diet=tuple(ctx.diet),
        when=(ctx.start_date + timedelta(days=day0), s, e),
        near=meal_neighbors(rs, target),
        used_ids=used_ids,
        used_brands=used_brands,
    )
    pool = [to_agent_poi(p, ["restaurant"]) for p in rank_restaurants(found, needs)]
    new_poi, ch = plan_meal_replace(rs, target, pool, ctx, day0)
    return ch, new_poi


def _usable(p: ProviderPOI) -> bool:
    """餐厅类替换时 is_sight 会把它挡掉，所以分类单独判断，只复用名字黑名单。"""
    return is_sight(p.model_copy(update={"category": "attraction"}))


async def _apply(repo, ch: Changes, rows: list[dict], new_poi: POI | None, city: str):
    """写库：删 / 改 / 批量插 / 写 poi_cache 一轮并发。

    itinerary_items 上没有 (day_index, sort_order) 唯一约束，删改插之间没有先后依赖。
    PostgREST 没有事务，单天最多七八行，中途失败的概率很低（和之前一样）。
    返回的 item：原地更新（replace / shift_time）用 PATCH 带回的整行，insert 用插入返回的行，
    都是数据库里的真实值（含触发器更新的 updated_at），不再回读一次。
    目标行没有任何变化（比如 shift_time 到原来的时间）时不会发 PATCH，直接返回读到的旧行。
    """
    target = ch.target_row_id
    results = await asyncio.gather(
        repo.delete_items(list(ch.deletes)),
        asyncio.gather(*(repo.update_item(i, v, returning=(i == target)) for i, v in ch.updates)),
        repo.insert_items(ch.inserts),
        _cache_poi(repo, new_poi, city) if new_poi is not None else _none(),
    )
    updated, inserted = results[1], results[2]

    affected = [i for i, _ in ch.updates if i not in ch.hidden_ids]
    affected += [r["id"] for r in inserted] + list(ch.deletes)

    item = None
    if target:
        item = next((row for (i, _), row in zip(ch.updates, updated) if i == target), None)
        if item is None:
            item = next((r for r in rows if r["id"] == target), None)
    elif ch.target_poi_id:
        item = next((r for r in inserted if r.get("poi_id") == ch.target_poi_id), None)
    return item, list(dict.fromkeys(affected))


async def fill_meals(repo, poi_provider_factory, trip, ctx, itinerary_id, days: set[int]):
    """改完以后给这几天的占位饭点补餐厅（replan 和对话共用）。返回补上的行 id。"""
    rows = await repo.list_items(itinerary_id)
    try:
        provider = poi_provider_factory(trip, repo)
    except Exception:
        log.exception("meal_fill_provider_failed")
        return []
    return await fill_meal_restaurants(repo, provider, rows, days, ctx)


async def _cache_poi(repo, poi: POI, city: str) -> None:
    """新景点写进 poi_cache，封面图代理才查得到（同 run_generation 里的做法）。"""
    try:
        expires_at = (datetime.now(UTC) + timedelta(days=7)).isoformat()
        await repo.cache_pois(poi_cache_rows([poi], city, expires_at))
    except Exception:
        log.exception("replan_cache_poi_failed")
