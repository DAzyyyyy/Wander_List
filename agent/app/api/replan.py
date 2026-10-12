"""POST /api/itinerary/replan（Task 3.1）：一键修改单个景点，只改一天。

契约见 openapi.yaml（B 的 #50 加了 insert、provider、day_index、409 DAY_FULL）。
排期逻辑在 app/graph/replan.py；这里负责鉴权、读库、调 Provider、写库。

性能：P50 < 3 秒，不调 LLM。replace 要一次 Provider.nearby（~0.5s），其余只读写库。
"""

from __future__ import annotations

import asyncio
import logging
import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.api.itinerary import current_user, get_poi_provider_factory, get_repo_factory
from app.errors import AgentError
from app.graph.candidates import is_sight, poi_cache_rows, provider_name_for_trip, to_agent_poi
from app.graph.models import POI
from app.graph.persist import PlanningError, trip_base, trip_to_ctx
from app.graph.replan import (
    Changes,
    ReplanError,
    day_rows,
    diff_day,
    plan_insert,
    plan_remove,
    plan_replace,
    plan_shift,
    poi_rows,
    rank_replacements,
)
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


@router.post("/itinerary/replan")
async def replan(
    body: ReplanRequest,
    user_id: Annotated[str, Depends(current_user)],
    repo_factory: Annotated[object, Depends(get_repo_factory)],
    poi_provider_factory: Annotated[object, Depends(get_poi_provider_factory)],
) -> dict:
    itinerary_id = _uuid(body.itinerary_id, "itinerary_id")
    repo = repo_factory()
    try:
        itin = await repo.get_itinerary(itinerary_id)
        if not itin or not await repo.is_member(itin["trip_id"], user_id):
            raise AgentError(404, "NOT_FOUND", "行程不存在或你不是成员")
        trip = await repo.get_trip(itin["trip_id"])
        profile = await repo.get_profile(trip["owner_id"])
        rows = await repo.list_items(itinerary_id)
        run = await repo.get_run(itin["agent_run_id"]) if itin.get("agent_run_id") else None
        ctx = trip_to_ctx(trip, profile, fallback_base=_base(run, trip, rows))
        provider_name = provider_name_for_trip(trip)

        try:
            changes, new_poi = await _plan(
                body, itinerary_id, rows, ctx, provider_name, trip, repo, poi_provider_factory
            )
        except ReplanError as e:
            raise AgentError(e.status, e.code, e.message) from e

        item, affected = await _apply(repo, changes)
        if new_poi is not None:
            await _cache_poi(repo, new_poi, ctx.city)
        return {"item": item, "affected_item_ids": affected}
    except PlanningError as e:
        raise AgentError(409, e.code, str(e)) from e
    finally:
        await repo.aclose()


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


async def _plan(body, itinerary_id, rows, ctx, provider_name, trip, repo, poi_provider_factory):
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
        new_poi = to_agent_poi(ProviderPOI.model_validate(payload), [])
        day0 = body.day_index - 1
        rs = day_rows(rows, body.day_index)
        sim = plan_insert(rs, new_poi, ctx, day0, provider_name)
        return diff_day(rs, sim, itinerary_id, body.day_index), new_poi

    item_id = _uuid(body.item_id, "item_id")
    target = next((r for r in rows if r["id"] == item_id), None)
    if target is None:
        raise AgentError(404, "NOT_FOUND", "这个行程里没有这个 item")
    if target["kind"] != "poi" or not target.get("poi_id"):
        raise _bad("只能修改景点类的 item")
    if target.get("locked"):
        raise AgentError(409, "ITEM_LOCKED", "这一站已锁定，先解锁再修改")
    day_index, day0 = target["day_index"], target["day_index"] - 1
    rs = day_rows(rows, day_index)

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
    try:
        provider = poi_provider_factory(trip, repo)
        found = await provider.nearby(
            target["lat"], target["lng"], REPLACE_RADIUS_M, category, REPLACE_MIN_RATING
        )
    except ProviderError as e:
        raise AgentError(
            504, "PROVIDER_TIMEOUT", "地图服务暂时不可用，稍后再试", retriable=True
        ) from e
    pool = [to_agent_poi(p, []) for p in found if p.category == category and _usable(p)]
    exclude = {r["poi_id"] for r in rows if r.get("poi_id")}
    ranked = rank_replacements(pool, target, exclude, ctx)
    new_poi, sim = plan_replace(rs, target, ranked, ctx, day0, provider_name)
    ch = diff_day(rs, sim, itinerary_id, day_index, replaced=(item_id, new_poi))
    return ch, new_poi


def _usable(p: ProviderPOI) -> bool:
    """餐厅类替换时 is_sight 会把它挡掉，所以分类单独判断，只复用名字黑名单。"""
    return is_sight(p.model_copy(update={"category": "attraction"}))


async def _apply(repo, ch: Changes) -> tuple[dict | None, list[str]]:
    """写库：先删、再并发改、最后插入。PostgREST 没有事务，单天最多七八行，失败概率很低。"""
    for item_id in ch.deletes:
        await repo.delete_item(item_id)
    await asyncio.gather(*(repo.update_item(i, v) for i, v in ch.updates))
    inserted = [await repo.insert_item(row) for row in ch.inserts]

    affected = [i for i, _ in ch.updates if i not in ch.hidden_ids]
    affected += [r["id"] for r in inserted] + list(ch.deletes)

    item = None
    if ch.target_row_id:
        rows = await repo.list_items_by_ids([ch.target_row_id])
        item = rows[0] if rows else None
    elif ch.target_poi_id:
        item = next((r for r in inserted if r.get("poi_id") == ch.target_poi_id), None)
    return item, list(dict.fromkeys(affected))


async def _cache_poi(repo, poi: POI, city: str) -> None:
    """新景点写进 poi_cache，封面图代理才查得到（同 run_generation 里的做法）。"""
    try:
        expires_at = (datetime.now(UTC) + timedelta(days=7)).isoformat()
        await repo.cache_pois(poi_cache_rows([poi], city, expires_at))
    except Exception:
        log.exception("replan_cache_poi_failed")
