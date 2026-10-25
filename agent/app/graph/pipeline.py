"""Task 1.10：硬编码单城生成。

cluster_by_geo → schedule_days → validate_constraints（失败最多重排 2 次）→ format_output
不接 Provider，候选来自 fixtures/<city>.json。

本地跑：
    cd agent
    python -m app.graph.pipeline               # 纯模板，不调 LLM
    python -m app.graph.pipeline --llm         # 走 LLMRouter（需要 .env 里的 key）
"""

from __future__ import annotations

import argparse
import asyncio
import json
import time
from collections.abc import Awaitable, Callable
from datetime import date

from app.graph.format_output import format_output
from app.graph.models import POI, Plan, TripContext, load_fixture
from app.graph.nodes import cluster_by_geo, schedule_days, validate_constraints
from app.llm.router import LLMRouter

MAX_REPLAN = 2


def plan_itinerary(ctx: TripContext, candidates: list[POI]) -> Plan:
    """确定性部分：聚类 + 排期 + 校验。同样输入永远同样输出。"""
    pool = list(candidates)
    attempts = 0
    while True:
        clusters, rest = cluster_by_geo(pool, ctx)
        days = schedule_days(clusters, rest, ctx)
        plan = Plan(ctx=ctx, days=days)
        plan.violations = validate_constraints(plan)
        if not plan.violations or attempts >= MAX_REPLAN:
            break
        bad = {v.poi_id for v in plan.violations if v.poi_id}
        pool = [p for p in pool if p.poi_id not in bad]
        attempts += 1
    plan.meta["replan_attempts"] = attempts
    return plan


async def generate(
    ctx: TripContext,
    candidates: list[POI],
    llm: LLMRouter | None = None,
    on_planned: Callable[[Plan], Awaitable[None]] | None = None,
) -> Plan:
    """on_planned：排期定下来之后和 format_output 并发跑的额外步骤（线上用来判断
    需购票 / 需预约，Task 3.2）。两个都是独立的 LLM 调用，并发不增加总延迟。"""
    t0 = time.perf_counter()
    plan = plan_itinerary(ctx, candidates)
    t1 = time.perf_counter()
    if on_planned is None:
        plan = await format_output(plan, llm)
    else:
        plan, _ = await asyncio.gather(format_output(plan, llm), on_planned(plan))
    t2 = time.perf_counter()
    plan.meta["timing_ms"] = {
        "solve": round((t1 - t0) * 1000),
        "format": round((t2 - t1) * 1000),
        "total": round((t2 - t0) * 1000),
    }
    return plan


def chengdu_demo_ctx(start: date, trip_id: str | None = None) -> TripContext:
    _, meta = load_fixture("chengdu")
    base = meta["default_base"]
    return TripContext(
        trip_id=trip_id,
        city=meta["city"],
        start_date=start,
        days=3,
        pace="balanced",
        base_lat=base["lat"],
        base_lng=base["lng"],
    )


def _main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--llm", action="store_true", help="用 LLMRouter 生成推荐理由")
    parser.add_argument("--start", default="2026-10-05", help="出发日期（默认是周一）")
    args = parser.parse_args()

    pois, _ = load_fixture("chengdu")
    ctx = chengdu_demo_ctx(date.fromisoformat(args.start))
    llm = LLMRouter() if args.llm else None
    plan = asyncio.run(generate(ctx, pois, llm))
    print(json.dumps(plan.to_dict(), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    _main()
