"""排期的确定性核心 + eval / CLI 入口。

plan_itinerary：cluster_by_geo → schedule_days → validate_constraints（失败最多重排 2 次），
replan 和单测直接用；generate：跑 LangGraph 图（app/graph/workflow.py）的 eval 入口。
不接 Provider，候选来自 fixtures/<city>.json。

本地跑：
    cd agent
    python -m app.graph.pipeline               # 纯模板，不调 LLM
    python -m app.graph.pipeline --llm         # 走 LLMRouter（需要 .env 里的 key）
    python -m app.graph.workflow               # 打印图的 Mermaid 源码
"""

from __future__ import annotations

import argparse
import asyncio
import json
from datetime import date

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


async def generate(ctx: TripContext, candidates: list[POI], llm: LLMRouter | None = None) -> Plan:
    """eval / CLI 入口：直接给 ctx + 候选（fixture），跑同一张 LangGraph 图（从 cluster_by_geo 开始）。

    线上生成走 app/api/itinerary.run_generation → workflow.run_plan_graph，多了预算闸门、
    理解需求、拉真实候选、配餐厅、判断购票这几个节点；排期和写理由是同一套代码。
    """
    from app.graph.workflow import Deps, run_plan_graph  # 避免循环 import

    out = await run_plan_graph({"ctx": ctx, "candidates": list(candidates)}, Deps(llm=llm))
    return out["plan"]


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
