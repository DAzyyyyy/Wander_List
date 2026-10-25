"""行程生成接口（契约见 openapi.yaml）。

POST /api/itinerary/generate  → 202 {run_id, status: running}，后台生成
GET  /api/agent/runs/{run_id} → {run_id, status, itinerary_id}

⚠️ 部署：202 之后还要在后台算，Cloud Run 默认会在响应后给 CPU 限流，
后台任务会卡住。agent 服务部署时必须加 --no-cpu-throttling。
"""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Header, Request
from pydantic import BaseModel, Field

from app.db import AuthError, SupabaseConfig, SupabaseRepo, rest_client_kwargs, verify_user
from app.errors import AgentError
from app.graph.booking_flags import persist_flags, public_meta, resolve_flags
from app.graph.budget import budget_check, estimate_budget, min_budget_cents
from app.graph.candidates import (
    build_raw_provider,
    candidate_center,
    fetch_candidates,
    poi_cache_rows,
    provider_client_kwargs,
    provider_name_for_trip,
    within_radius,
)
from app.graph.intent import apply_to_profile, drop_avoided, parse_intent
from app.graph.models import POI, Plan, load_fixture
from app.graph.persist import (
    RUNNING_MARKER,
    PlanningError,
    fixture_key,
    plan_to_item_rows,
    run_status,
    run_success_update,
    trip_to_ctx,
)
from app.graph.pipeline import generate
from app.graph.restaurants import insert_restaurants, restaurant_pois
from app.http_clients import shared_client
from app.llm.router import LLMRouter
from providers import CachingPOIProvider, POIProvider, ProviderError

log = logging.getLogger(__name__)
router = APIRouter()


# ---- 依赖（测试里可以整体替换） -------------------------------------------------


def get_config() -> SupabaseConfig:
    return SupabaseConfig.from_env()


def get_repo_factory():
    """返回一个工厂而不是实例：后台任务在请求结束后还要用。

    所有 repo 共用一个进程级连接池（app/http_clients.py），不再每次新建连接。
    """

    def make() -> SupabaseRepo:
        cfg = SupabaseConfig.from_env()
        return SupabaseRepo(cfg, client=shared_client("supabase-rest", **rest_client_kwargs(cfg)))

    return make


def get_llm() -> LLMRouter | None:
    return LLMRouter()


def build_poi_provider(trip: dict, repo: SupabaseRepo) -> POIProvider:
    """真实 Provider，外面包一层 poi_cache 缓存。缺 key 抛 ProviderError。"""
    name = provider_name_for_trip(trip)
    raw = build_raw_provider(
        name, client=shared_client(f"poi-{name}", **provider_client_kwargs(name))
    )
    return CachingPOIProvider(raw, repo.rest)


def get_poi_provider_factory():
    """返回 (trip, repo) -> POIProvider 的工厂；测试里替换成假的。"""
    return build_poi_provider


async def current_user(
    request: Request,
    cfg: Annotated[SupabaseConfig, Depends(get_config)],
    authorization: Annotated[str | None, Header()] = None,
) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise _err(401, "UNAUTHENTICATED", "缺少 Authorization: Bearer <supabase_jwt>")
    t0 = time.perf_counter()
    try:
        return await verify_user(
            authorization.split(" ", 1)[1].strip(), cfg, client=shared_client("supabase-auth")
        )
    except AuthError as e:
        raise _err(401, "UNAUTHENTICATED", "JWT 无效或已过期") from e
    finally:
        # replan 把它放进 Server-Timing，区分「鉴权」和「接口本身」各花了多少
        request.state.auth_ms = (time.perf_counter() - t0) * 1000


def _err(status: int, code: str, message: str, *, retriable: bool = False) -> AgentError:
    # 错误体格式见 app/errors.py：{"error": {code, message, retriable}}，和 backend / openapi 一致
    return AgentError(status, code, message, retriable=retriable)


def _valid_uuid(value: str) -> None:
    try:
        uuid.UUID(value)
    except ValueError as e:
        raise _err(422, "VALIDATION_ERROR", "不是合法的 uuid") from e


# ---- 接口 -----------------------------------------------------------------------


class GenerateRequest(BaseModel):
    trip_id: str
    regenerate: bool = False
    # Task 2.11 降级演示开关：答辩现场一键演示「AI 全挂也能出行程」，不用去改 key。
    #   llm     —— 当作三家 LLM 全挂：不推荐景点、不判断购票、理由用模板
    #   offline —— 再加上地图服务也断了：退回手写 fixture（目前只有成都）
    degrade: Literal["llm", "offline"] | None = None
    # Task 2.7：建 trip 页「还有什么想说的」，parse_intent 解析成偏好。重新生成时也要带上
    note: str | None = Field(default=None, max_length=500)


@router.post("/itinerary/generate", status_code=202)
async def generate_itinerary(
    body: GenerateRequest,
    background: BackgroundTasks,
    user_id: Annotated[str, Depends(current_user)],
    repo_factory: Annotated[object, Depends(get_repo_factory)],
    llm: Annotated[LLMRouter | None, Depends(get_llm)],
    poi_provider_factory: Annotated[object, Depends(get_poi_provider_factory)],
) -> dict:
    _valid_uuid(body.trip_id)
    repo = repo_factory()
    try:
        if not await repo.is_member(body.trip_id, user_id):
            # 不区分"trip 不存在"和"不是成员"，避免泄露 trip 是否存在
            raise _err(404, "TRIP_NOT_FOUND", "trip 不存在或你不是成员")
        if not body.regenerate and await repo.get_active_itinerary(body.trip_id):
            raise _err(409, "ALREADY_GENERATED", "已有行程；要重新生成请传 regenerate=true")
        run_id = await repo.create_run(body.trip_id, "generate")
    finally:
        await repo.aclose()

    if body.degrade:
        llm = None
    if body.degrade == "offline":
        poi_provider_factory = _offline_provider
    background.add_task(
        run_generation,
        run_id,
        body.trip_id,
        repo_factory,
        llm,
        poi_provider_factory,
        degrade=body.degrade,
        note=body.note,
    )
    return {"run_id": run_id, "status": "running"}


def _offline_provider(trip: dict, repo) -> POIProvider:
    """degrade=offline 用：和真实断网时走同一条兜底路径（ProviderError → fixture）。"""
    raise ProviderError("PROVIDER_UNAVAILABLE", "演示：模拟地图服务不可用", status_code=503)


@router.get("/agent/runs/{run_id}")
async def get_run(
    run_id: str,
    user_id: Annotated[str, Depends(current_user)],
    repo_factory: Annotated[object, Depends(get_repo_factory)],
) -> dict:
    _valid_uuid(run_id)
    repo = repo_factory()
    try:
        run = await repo.get_run(run_id)
        if not run or not run.get("trip_id") or not await repo.is_member(run["trip_id"], user_id):
            raise _err(404, "RUN_NOT_FOUND", "任务不存在")
        status = run_status(run)
        itinerary_id = await repo.itinerary_for_run(run_id) if status == "succeeded" else None
    finally:
        await repo.aclose()

    error_code = None
    if status == "failed":
        # error_code 在"运行中"阶段借用 RUNNING_MARKER 当哨兵值（见 persist.py），
        # 轮询超时判定为 failed 时这个字段可能还是那个哨兵值，不能原样透出去。
        stored_code = run.get("error_code")
        error_code = stored_code if stored_code and stored_code != RUNNING_MARKER else "TIMEOUT"

    # BUDGET_INFEASIBLE 时告诉用户至少要多少钱（A 的生成中页面已经在读这个字段）
    min_budget = None
    if error_code == "BUDGET_INFEASIBLE":
        min_budget = (run.get("node_timings") or {}).get("min_budget_cents")
    return {
        "run_id": run_id,
        "status": status,
        "itinerary_id": itinerary_id,
        "error_code": error_code,
        "min_budget_cents": min_budget,
    }


# ---- 后台任务 -------------------------------------------------------------------


async def run_generation(
    run_id: str,
    trip_id: str,
    repo_factory,
    llm: LLMRouter | None,
    poi_provider_factory=build_poi_provider,
    degrade: str | None = None,
    note: str | None = None,
) -> None:
    repo = repo_factory()
    try:
        trip = await repo.get_trip(trip_id)
        if trip is None:
            raise PlanningError("TRIP_NOT_FOUND", "trip 已被删除")
        profile = await repo.get_profile(trip["owner_id"])

        # Task 2.10：预算连「最便宜的住宿 + 简单吃 + 不买门票」都不够，就不用排了（也省掉 LLM 调用）
        minimum = min_budget_cents(trip)
        if trip.get("budget_cents") and trip["budget_cents"] < minimum:
            raise PlanningError(
                "BUDGET_INFEASIBLE",
                f"预算 {trip['budget_cents']} < 最低 {minimum}",
                {"min_budget_cents": minimum},
            )

        # Task 2.7：补充说明 → 偏好，叠加到 profile 上（下面拉候选、排期都读这份 profile）
        intent, intent_meta = await parse_intent(llm, note)
        profile = apply_to_profile(profile, intent)

        candidates, fixture_meta, cand_meta = await _load_candidates(
            trip, profile, repo, poi_provider_factory, llm
        )
        source = cand_meta["source"]
        ctx = trip_to_ctx(
            trip,
            profile,
            fixture_meta,
            fallback_base=candidate_center(candidates, _top_n(trip, profile)),
        )
        if source == "provider":
            candidates = within_radius(candidates, (ctx.base_lat, ctx.base_lng))
            cand_meta["within_radius"] = len(candidates)
        candidates, intent_meta["avoided"] = drop_avoided(
            candidates, intent, keep_at_least=ctx.days * ctx.items_per_day
        )

        flags_meta: dict = {}

        async def enrich(planned: Plan) -> None:
            """排期定下来之后、和 format_output 并发：判断需购票 / 需预约（3.2）+ 配真实餐厅（2.9）。
            fixture 自带标记、也没有真实餐厅可搜，不跑。"""

            async def flags() -> None:
                flags_meta.update(await resolve_flags(repo, llm, _plan_pois(planned), ctx.city))
                planned.meta["booking_flags"] = public_meta(flags_meta)

            async def meals() -> None:
                try:
                    provider = poi_provider_factory(trip, repo)
                    planned.meta["restaurants"] = await insert_restaurants(
                        planned, provider, prefer=intent.food_keywords
                    )
                except Exception as e:  # noqa: BLE001 — 配不上餐厅就保持「午餐 / 晚餐」占位
                    code = e.code if isinstance(e, ProviderError) else type(e).__name__
                    log.warning("insert_restaurants_failed: %s", code)
                    planned.meta["restaurants"] = {"error": code}

            await asyncio.gather(flags(), meals())

        plan = await generate(
            ctx, candidates, llm, on_planned=enrich if source == "provider" else None
        )
        plan.meta["candidates"] = cand_meta
        plan.meta["degrade"] = degrade  # 演示降级跑出来的行程，agent_runs 里看得出来
        plan.meta["intent"] = {**intent_meta, **intent.model_dump(exclude_defaults=True)}
        if plan.violations:
            raise PlanningError("CONSTRAINT_VIOLATION", f"{len(plan.violations)} violations")
        if not any(dp.items for dp in plan.days):
            raise PlanningError("NO_FEASIBLE_PLAN", "没有可行的行程")

        est = estimate_budget(plan, trip)  # Task 2.10，在餐厅 / 购票标记都定下来之后算
        plan.meta["budget"] = {
            **est.breakdown(),
            "total": est.total,
            "per_person": est.per_person,
            "currency": est.currency,
            **budget_check(est, trip),
        }
        update = run_success_update(plan)
        await repo.save_itinerary(
            trip_id,
            run_id,
            generated_by=update["model"],
            item_rows_for=lambda itinerary_id: plan_to_item_rows(plan, itinerary_id),
            estimate={"est_total_cents": est.total, "est_breakdown": est.breakdown()},
        )
        await repo.update_run(run_id, update)
        if source == "provider":
            # 顺序不能反：_cache_selected_pois 是 ignore-duplicates，先插了没标记的行，标记就写不进去
            await persist_flags(repo, flags_meta, ctx.city, _cache_expiry())
            await _cache_selected_pois(repo, plan)
    except PlanningError as e:
        log.warning("generation_failed: run=%s code=%s %s", run_id, e.code, e)
        await _mark_failed(repo, run_id, e.code, e.details)
    except Exception:
        log.exception("generation_crashed: run=%s", run_id)
        await _mark_failed(repo, run_id, "INTERNAL")
    finally:
        await repo.aclose()


async def _load_candidates(
    trip: dict, profile: dict | None, repo, poi_provider_factory, llm: LLMRouter | None
) -> tuple[list[POI], dict | None, dict]:
    """返回 (候选, fixture_meta, 候选 meta)。meta["source"] 是 provider 或 fixture。

    Provider 不可用（缺 key / 超时 / 一个候选都没有）时：有 fixture 的城市（成都）
    回退 fixture，保证现场断网也能演示；其他城市失败，错误码 PROVIDER_UNAVAILABLE。
    """
    # 拉候选只用到 city / days / pace / interests，出发点这时还不知道，先放个占位
    ctx = trip_to_ctx(trip, profile, fallback_base=(0.0, 0.0))
    try:
        provider = poi_provider_factory(trip, repo)
        candidates, meta = await fetch_candidates(provider, provider_name_for_trip(trip), ctx, llm)
        if candidates:
            return candidates, None, {"source": "provider", **meta}
        reason = "no_candidates"
    except ProviderError as e:
        reason = e.code
        log.warning("provider_unavailable: city=%s code=%s %s", ctx.city, e.code, e.message)

    key = fixture_key(trip["destination_city"])
    if key is None:
        raise PlanningError("PROVIDER_UNAVAILABLE", f"拿不到 {ctx.city} 的景点数据（{reason}）")
    log.warning("candidates_fallback_to_fixture: city=%s reason=%s", ctx.city, reason)
    pois, meta = load_fixture(key)
    return list(pois), meta, {"source": "fixture", "reason": reason}


def _top_n(trip: dict, profile: dict | None) -> int:
    ctx = trip_to_ctx(trip, profile, fallback_base=(0.0, 0.0))
    return ctx.days * ctx.items_per_day


def _plan_pois(plan: Plan) -> list[POI]:
    pois = {(it.poi.provider, it.poi.poi_id): it.poi for dp in plan.days for it in dp.items}
    return list(pois.values())


def _cache_expiry() -> str:
    return (datetime.now(UTC) + timedelta(days=7)).isoformat()


async def _cache_selected_pois(repo, plan: Plan) -> None:
    """把行程选中的 POI（含餐厅）写进 poi_cache，封面图代理才查得到。失败不影响已生成的行程。"""
    pois = _plan_pois(plan) + restaurant_pois(plan)
    try:
        await repo.cache_pois(poi_cache_rows(pois, plan.ctx.city, _cache_expiry()))
    except Exception:
        log.exception("cache_selected_pois_failed")


async def _mark_failed(
    repo: SupabaseRepo, run_id: str, code: str, details: dict | None = None
) -> None:
    values = {"success": False, "error_code": code, "model": "none", "prompt_version": "none"}
    if details:
        values["node_timings"] = details  # GET /agent/runs 从这里取 min_budget_cents
    try:
        await repo.update_run(run_id, values)
    except Exception:
        log.exception("mark_failed_error: run=%s", run_id)
