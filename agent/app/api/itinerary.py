"""行程生成接口（契约见 openapi.yaml）。

POST /api/itinerary/generate  → 202 {run_id, status: running}，后台生成
GET  /api/agent/runs/{run_id} → {run_id, status, itinerary_id}

⚠️ 部署：202 之后还要在后台算，Cloud Run 默认会在响应后给 CPU 限流，
后台任务会卡住。agent 服务部署时必须加 --no-cpu-throttling。
"""

from __future__ import annotations

import logging
import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException
from pydantic import BaseModel

from app.db import AuthError, SupabaseConfig, SupabaseRepo, verify_user
from app.graph.models import POI, load_fixture
from app.graph.persist import (
    RUNNING_MARKER,
    PlanningError,
    fixture_for_city,
    plan_to_item_rows,
    run_status,
    run_success_update,
    trip_to_ctx,
)
from app.graph.pipeline import generate
from app.llm.router import LLMRouter

log = logging.getLogger(__name__)
router = APIRouter()


# ---- 依赖（测试里可以整体替换） -------------------------------------------------


def get_config() -> SupabaseConfig:
    return SupabaseConfig.from_env()


def get_repo_factory():
    """返回一个工厂而不是实例：后台任务要在请求结束后自己建连接。"""
    return lambda: SupabaseRepo(SupabaseConfig.from_env())


def get_llm() -> LLMRouter | None:
    return LLMRouter()


async def current_user(
    cfg: Annotated[SupabaseConfig, Depends(get_config)],
    authorization: Annotated[str | None, Header()] = None,
) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise _err(401, "UNAUTHENTICATED", "缺少 Authorization: Bearer <supabase_jwt>")
    try:
        return await verify_user(authorization.split(" ", 1)[1].strip(), cfg)
    except AuthError as e:
        raise _err(401, "UNAUTHENTICATED", "JWT 无效或已过期") from e


def _err(status: int, code: str, message: str) -> HTTPException:
    # TODO(C): 和 backend/app/errors.py 的错误体格式对齐（A 的 errorCodes.ts 按 code 分支）
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def _valid_uuid(value: str) -> None:
    try:
        uuid.UUID(value)
    except ValueError as e:
        raise _err(422, "VALIDATION_ERROR", "不是合法的 uuid") from e


# ---- 接口 -----------------------------------------------------------------------


class GenerateRequest(BaseModel):
    trip_id: str
    regenerate: bool = False


@router.post("/itinerary/generate", status_code=202)
async def generate_itinerary(
    body: GenerateRequest,
    background: BackgroundTasks,
    user_id: Annotated[str, Depends(current_user)],
    repo_factory: Annotated[object, Depends(get_repo_factory)],
    llm: Annotated[LLMRouter | None, Depends(get_llm)],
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

    background.add_task(run_generation, run_id, body.trip_id, repo_factory, llm)
    return {"run_id": run_id, "status": "running"}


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

    return {
        "run_id": run_id,
        "status": status,
        "itinerary_id": itinerary_id,
        "error_code": error_code,
    }


# ---- 后台任务 -------------------------------------------------------------------


async def run_generation(run_id: str, trip_id: str, repo_factory, llm: LLMRouter | None) -> None:
    repo = repo_factory()
    try:
        trip = await repo.get_trip(trip_id)
        if trip is None:
            raise PlanningError("TRIP_NOT_FOUND", "trip 已被删除")
        pois, meta = load_fixture(fixture_for_city(trip["destination_city"]))
        profile = await repo.get_profile(trip["owner_id"])
        ctx = trip_to_ctx(trip, profile, meta)

        plan = await generate(ctx, _candidates(pois), llm)
        if plan.violations:
            raise PlanningError("CONSTRAINT_VIOLATION", f"{len(plan.violations)} violations")
        if not any(dp.items for dp in plan.days):
            raise PlanningError("NO_FEASIBLE_PLAN", "没有可行的行程")

        update = run_success_update(plan)
        await repo.save_itinerary(
            trip_id,
            run_id,
            generated_by=update["model"],
            item_rows_for=lambda itinerary_id: plan_to_item_rows(plan, itinerary_id),
        )
        await repo.update_run(run_id, update)
    except PlanningError as e:
        log.warning("generation_failed: run=%s code=%s %s", run_id, e.code, e)
        await _mark_failed(repo, run_id, e.code)
    except Exception:
        log.exception("generation_crashed: run=%s", run_id)
        await _mark_failed(repo, run_id, "INTERNAL")
    finally:
        await repo.aclose()


def _candidates(pois: list[POI]) -> list[POI]:
    # Phase 1 候选直接来自 fixture；Phase 2 换成 B 的 POIProvider
    return list(pois)


async def _mark_failed(repo: SupabaseRepo, run_id: str, code: str) -> None:
    try:
        await repo.update_run(
            run_id,
            {
                "success": False,
                "error_code": code,
                "model": "none",
                "prompt_version": "none",
            },
        )
    except Exception:
        log.exception("mark_failed_error: run=%s", run_id)
