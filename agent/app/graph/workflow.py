"""Task 2.6：生成行程的 LangGraph 图（答辩讲的那张图）。

    budget_gate → parse_intent → fetch_candidates → fetch_weather → cluster_by_geo → schedule_days
        → validate_constraints ──(有违规且重试 < 2 次)──→ cluster_by_geo（去掉违规的景点重排）
                               └─(通过)─→ insert_restaurants ┐
                                          booking_flags      ├→ estimate_budget → END
                                          format_output      ┘   （三个并发，都完成才往下）

LLM 只出现在三个节点：parse_intent（理解需求）、fetch_candidates 里的景点推荐、
format_output（写理由）+ booking_flags（判断购票预约）。其余全是确定性代码：
「LLM 负责语义理解和兜底判断，确定性代码负责约束求解」。任何一个 LLM 节点失败都有规则 / 模板兜底。

两种入口（同一张图）：
- 线上：传 trip / profile / note，从 budget_gate 开始，拉真实候选
- eval / CLI：直接传 ctx + candidates（fixture），从 cluster_by_geo 开始（pipeline.generate）

节点名和 A 的生成中页面（ios/src/features/generation/progress.ts）一一对应：
每个节点开始时调 Deps.on_node(name)，线上写进 agent_runs，GET /agent/runs 返回 current_node。
"""

from __future__ import annotations

import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Annotated, Any, TypedDict

from langgraph.graph import END, START, StateGraph

from app.graph.booking_flags import public_meta, resolve_flags
from app.graph.budget import budget_check, estimate_budget, min_budget_cents
from app.graph.candidates import (
    candidate_center,
    fetch_candidates,
    provider_name_for_trip,
    within_radius,
)
from app.graph.format_output import format_output
from app.graph.intent import Intent, apply_to_profile, drop_avoided, parse_intent
from app.graph.models import POI, Plan, TripContext, load_fixture
from app.graph.nodes import cluster_by_geo, schedule_days, validate_constraints
from app.graph.persist import PlanningError, fixture_key, trip_to_ctx
from app.graph.restaurants import insert_restaurants
from providers import ProviderError

log = logging.getLogger(__name__)

MAX_REPLAN = 2  # validate_constraints 不通过时最多回去重排几次（agent-design.md）
ENRICH_NODES = ["insert_restaurants", "booking_flags", "format_output"]


def _merge(a: dict | None, b: dict | None) -> dict:
    return {**(a or {}), **(b or {})}


class PlanState(TypedDict, total=False):
    # 输入
    trip: dict
    profile: dict | None
    note: str | None
    # parse_intent
    intent: Intent
    intent_meta: dict
    # fetch_candidates
    ctx: TripContext
    candidates: list[POI]
    cand_meta: dict
    source: str  # provider | fixture
    # 排期：pool 是可选景点池（重排时去掉违规的），clusters / rest 是聚类结果
    pool: list[POI]
    clusters: list[list[POI]]
    rest: list[POI]
    plan: Plan
    retries: int
    # 并发的三个节点 + 预算
    flags_meta: dict
    # 每个节点耗时（毫秒）。并发节点同时写，用合并 reducer
    timings: Annotated[dict, _merge]


@dataclass
class Deps:
    """图外部的依赖。不放进 state：state 只放数据，方便调试和测试。"""

    repo: Any = None
    llm: Any = None
    poi_provider_factory: Callable | None = None
    on_node: Callable[[str], None] | None = None  # 节点开始时回调（写 current_node）
    # (start, days, lat, lng) → {第几天: DayWeather}。None 时不查天气（单测 / 离线）
    weather: Callable[..., Awaitable[dict]] | None = None


# ---- 节点 -----------------------------------------------------------------------------


async def _budget_gate(s: PlanState, d: Deps) -> dict:
    """预算连「最便宜的住宿 + 简单吃 + 不买门票」都不够，就不用排了（省掉后面所有 LLM 调用）。"""
    trip = s["trip"]
    minimum = min_budget_cents(trip)
    if trip.get("budget_cents") and trip["budget_cents"] < minimum:
        raise PlanningError(
            "BUDGET_INFEASIBLE",
            f"预算 {trip['budget_cents']} < 最低 {minimum}",
            {"min_budget_cents": minimum},
        )
    return {}


async def _parse_intent(s: PlanState, d: Deps) -> dict:
    """[LLM] 补充说明 → 偏好，叠加到 profile 上（后面拉候选、排期都读这份 profile）。"""
    intent, meta = await parse_intent(d.llm, s.get("note"))
    return {
        "intent": intent,
        "intent_meta": meta,
        "profile": apply_to_profile(s.get("profile"), intent),
    }


async def _fetch_candidates(s: PlanState, d: Deps) -> dict:
    """[LLM 推荐 + 地图核实] 拉候选；Provider 不可用时有 fixture 的城市退回 fixture。"""
    trip, profile = s["trip"], s.get("profile")
    candidates, fixture_meta, cand_meta = await _load_candidates(
        trip, profile, d.repo, d.poi_provider_factory, d.llm
    )
    source = cand_meta["source"]
    top_n = trip_to_ctx(trip, profile, fallback_base=(0.0, 0.0))
    ctx = trip_to_ctx(
        trip,
        profile,
        fixture_meta,
        fallback_base=candidate_center(candidates, top_n.days * top_n.items_per_day),
    )
    if source == "provider":
        candidates = within_radius(candidates, (ctx.base_lat, ctx.base_lng))
        cand_meta["within_radius"] = len(candidates)
    intent_meta = dict(s.get("intent_meta") or {})
    candidates, intent_meta["avoided"] = drop_avoided(
        candidates, s.get("intent") or Intent(), keep_at_least=ctx.days * ctx.items_per_day
    )
    return {
        "ctx": ctx,
        "candidates": candidates,
        "cand_meta": cand_meta,
        "source": source,
        "intent_meta": intent_meta,
    }


async def _fetch_weather(s: PlanState, d: Deps) -> dict:
    """[天气] 出发前 16 天内的日子查逐日预报，排期把户外景点往不下雨的天放。查不到就跳过。"""
    ctx = s["ctx"]
    if d.weather is None:
        return {}
    try:
        ctx.weather = await d.weather(ctx.start_date, ctx.days, ctx.base_lat, ctx.base_lng)
        log.info(
            "weather: city=%s forecast_days=%d rainy_days=%s",
            ctx.city,
            len(ctx.weather),
            [i + 1 for i, w in sorted(ctx.weather.items()) if w.rainy],
        )
    except Exception as e:  # noqa: BLE001 — 天气只是加分项，任何失败都不影响生成
        log.warning("fetch_weather_failed: %s", type(e).__name__)
        ctx.weather = {}
    return {}


async def _cluster_by_geo(s: PlanState, d: Deps) -> dict:
    """Sweep 聚类：按方位把景点切成每天一簇（确定性）。"""
    pool = s.get("pool") if s.get("pool") is not None else s["candidates"]
    clusters, rest = cluster_by_geo(pool, s["ctx"])
    return {"pool": pool, "clusters": clusters, "rest": rest}


async def _schedule_days(s: PlanState, d: Deps) -> dict:
    """VRPTW 简化版：簇 → 天的分配 + 每天的顺序和时间（开放时间、通勤、饭点）。"""
    days = schedule_days(s["clusters"], list(s["rest"]), s["ctx"])
    return {"plan": Plan(ctx=s["ctx"], days=days)}


async def _validate_constraints(s: PlanState, d: Deps) -> dict:
    """独立复查硬约束。不通过：把违规的景点移出池子，回 cluster_by_geo 重排（最多 2 次）。"""
    plan = s["plan"]
    plan.violations = validate_constraints(plan)
    retries = s.get("retries", 0)
    if plan.violations and retries < MAX_REPLAN:
        bad = {v.poi_id for v in plan.violations if v.poi_id}
        return {"pool": [p for p in s["pool"] if p.poi_id not in bad], "retries": retries + 1}
    plan.meta["replan_attempts"] = retries
    return {"retries": retries}


def _after_validate(s: PlanState) -> str | list[str]:
    plan = s["plan"]
    if plan.violations and plan.meta.get("replan_attempts") is None:
        return "cluster_by_geo"
    return ENRICH_NODES


async def _insert_restaurants(s: PlanState, d: Deps) -> dict:
    """[地图] 午餐 / 晚餐配真实餐厅。fixture 没有真实餐厅可搜，跳过。"""
    plan = s["plan"]
    if s.get("source") != "provider":
        return {}
    try:
        provider = d.poi_provider_factory(s["trip"], d.repo)
        plan.meta["restaurants"] = await insert_restaurants(
            plan, provider, prefer=(s.get("intent") or Intent()).food_keywords
        )
    except Exception as e:  # noqa: BLE001 — 配不上餐厅就保持「午餐 / 晚餐」占位
        code = e.code if isinstance(e, ProviderError) else type(e).__name__
        log.warning("insert_restaurants_failed: %s", code)
        plan.meta["restaurants"] = {"error": code}
    return {}


async def _booking_flags(s: PlanState, d: Deps) -> dict:
    """[LLM] 需购票 / 需预约（先查 poi_cache，没判断过的批量问）。fixture 自带标记，跳过。"""
    if s.get("source") != "provider":
        return {}
    plan = s["plan"]
    pois = list(
        {(it.poi.provider, it.poi.poi_id): it.poi for dp in plan.days for it in dp.items}.values()
    )
    meta = await resolve_flags(d.repo, d.llm, pois, plan.ctx.city)
    plan.meta["booking_flags"] = public_meta(meta)
    return {"flags_meta": meta}


async def _format_output(s: PlanState, d: Deps) -> dict:
    """[LLM] 每个景点一句推荐理由（≤ 30 字），LLM 不可用用模板。"""
    await format_output(s["plan"], d.llm)
    return {}


async def _estimate_budget(s: PlanState, d: Deps) -> dict:
    """四段预算 + 人均，和用户预算比。在餐厅、购票标记都定下来之后才算（三个并发节点的汇合点）。"""
    trip = s.get("trip")
    if trip is None:  # eval / CLI 没有 trip
        return {}
    plan = s["plan"]
    est = estimate_budget(plan, trip)
    plan.meta["budget"] = {
        **est.breakdown(),
        "total": est.total,
        "per_person": est.per_person,
        "currency": est.currency,
        **budget_check(est, trip),
    }
    return {}


# ---- 拉候选（fetch_candidates 节点用） ----------------------------------------------------


async def _load_candidates(
    trip: dict, profile: dict | None, repo, poi_provider_factory, llm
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


# ---- 组图 -----------------------------------------------------------------------------

NODES: list[tuple[str, Callable]] = [
    ("budget_gate", _budget_gate),
    ("parse_intent", _parse_intent),
    ("fetch_candidates", _fetch_candidates),
    ("fetch_weather", _fetch_weather),
    ("cluster_by_geo", _cluster_by_geo),
    ("schedule_days", _schedule_days),
    ("validate_constraints", _validate_constraints),
    ("insert_restaurants", _insert_restaurants),
    ("booking_flags", _booking_flags),
    ("format_output", _format_output),
    ("estimate_budget", _estimate_budget),
]
# A 的进度页认识的节点（agent-design.md 的七个 + 预算）；booking_flags / budget_gate / fetch_weather 不上报
REPORTED_NODES = {
    "parse_intent",
    "fetch_candidates",
    "cluster_by_geo",
    "schedule_days",
    "validate_constraints",
    "insert_restaurants",
    "format_output",
    "estimate_budget",
}


def _wrap(name: str, fn: Callable, deps: Deps) -> Callable:
    async def node(state: PlanState) -> dict:
        if deps.on_node is not None and name in REPORTED_NODES:
            deps.on_node(name)
        t0 = time.perf_counter()
        out = await fn(state, deps)
        ms = round((time.perf_counter() - t0) * 1000)
        prev = (state.get("timings") or {}).get(name, 0)  # 重排时同一节点跑多次，累加
        return {**out, "timings": {name: prev + ms}}

    return node


def _start(s: PlanState) -> str:
    return "cluster_by_geo" if s.get("candidates") is not None and s.get("ctx") else "budget_gate"


def build_graph(deps: Deps):
    g = StateGraph(PlanState)
    for name, fn in NODES:
        g.add_node(name, _wrap(name, fn, deps))
    g.add_conditional_edges(START, _start, ["budget_gate", "cluster_by_geo"])
    g.add_edge("budget_gate", "parse_intent")
    g.add_edge("parse_intent", "fetch_candidates")
    g.add_edge("fetch_candidates", "fetch_weather")
    g.add_edge("fetch_weather", "cluster_by_geo")
    g.add_edge("cluster_by_geo", "schedule_days")
    g.add_edge("schedule_days", "validate_constraints")
    g.add_conditional_edges(
        "validate_constraints", _after_validate, ["cluster_by_geo", *ENRICH_NODES]
    )
    g.add_edge(ENRICH_NODES, "estimate_budget")
    g.add_edge("estimate_budget", END)
    return g.compile()


async def run_plan_graph(state: PlanState, deps: Deps) -> PlanState:
    """跑一遍图，把耗时、来源等写进 plan.meta（agent_runs.node_timings 从这里取）。"""
    t0 = time.perf_counter()
    out = await build_graph(deps).ainvoke(state)
    plan: Plan = out["plan"]
    timings = dict(out.get("timings") or {})
    plan.meta["timing_ms"] = {
        # 和之前 pipeline.generate 的口径一致（eval 用 solve / format / total）
        "solve": sum(
            timings.get(n, 0) for n in ("cluster_by_geo", "schedule_days", "validate_constraints")
        ),
        "format": timings.get("format_output", 0),
        "total": round((time.perf_counter() - t0) * 1000),
        "nodes": timings,
    }
    ctx = plan.ctx
    if ctx.weather:
        plan.meta["weather"] = {str(i + 1): w.to_dict() for i, w in sorted(ctx.weather.items())}
    if "cand_meta" in out:
        plan.meta["candidates"] = out["cand_meta"]
    if "intent" in out:
        plan.meta["intent"] = {
            **(out.get("intent_meta") or {}),
            **out["intent"].model_dump(exclude_defaults=True),
        }
    return out


def mermaid() -> str:
    """图的 Mermaid 源码（答辩 PPT / README 用）：python -m app.graph.workflow"""
    return build_graph(Deps()).get_graph().draw_mermaid()


if __name__ == "__main__":
    print(mermaid())
