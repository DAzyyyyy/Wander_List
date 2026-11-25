"""Eval 跑分（Task 6.1 / 6.2）。

两套用例：
- fixture（默认，cases.yaml）：成都手写 fixture 10 个用例，不联网，几秒跑完，改排期算法后做回归
    python -m evals.run --tag after-xxx [--llm]
- cities（cases_cities.yaml）：20 个真实城市，走真实高德 / Google + LLM，跑的是线上同一张
  LangGraph 图（预算闸门 → 理解需求 → 拉候选 → 排期 → 餐厅 / 购票 / 理由 → 预算）
    python -m evals.run --suite cities --llm --model hunyuan --tag cities-hy3
  需要终端里 export 了 AMAP_WEB_KEY / GOOGLE_PLACES_KEY 和对应模型的 key。
  --model 只用一家模型（hunyuan / qwen / deepseek），三家各跑一遍就是 PPT 里的对比。

每个用例统计：成功、硬约束、景点填充率、漏餐、等待、通勤、推荐理由（LLM / 模板 / 超字数）、
延迟；cities 另外统计兴趣覆盖、预算偏差、餐厅填充、需购票标注。
结果写到 evals/results/<tag>.json；evals/report.py 把几份结果汇总成指标表和对比图。
"""

from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import subprocess
import time
from datetime import date, timedelta
from pathlib import Path

import yaml

from app.graph.candidates import build_raw_provider, provider_name_for_trip
from app.graph.models import (
    MEAL_PACE_TARGETS,
    DayPlan,
    MealWindows,
    Plan,
    TripContext,
    load_fixture,
    meal_windows,
)
from app.graph.persist import PlanningError
from app.graph.pipeline import generate
from app.graph.workflow import Deps, run_plan_graph
from app.llm.router import LLMRouter, tiers_from_env

EVALS_DIR = Path(__file__).resolve().parent
FIXTURE_FOR_CITY = {"成都": "chengdu"}


def day_wait_min(day: DayPlan, ctx: TripContext) -> int:
    """到达后等开门的分钟数。到达时间 = 上一站结束（中间吃了饭就算饭后）+ 通勤。"""
    t = ctx.window(day.day_index)[0]  # 首尾日按到达 / 离开时间
    wait = 0
    for it in day.items:
        for _, ms, me in day.meals:
            if t <= ms < it.start_min:
                t = max(t, me)
        arrive = t + it.travel_min_from_prev
        wait += max(0, it.start_min - arrive)
        t = it.end_min
    return wait


def day_missed_meals(day: DayPlan, mw: MealWindows | None = None) -> int:
    """行程覆盖整个饭点窗口（开始早于窗口、结束晚于窗口）却没有安排这顿饭。

    窗口按这次行程的饭点偏好（ctx.meals，默认随缘 11:30–13:00 / 17:30–19:30）；用户关掉的那顿不算漏。
    """
    mw = mw or MealWindows()
    if not day.items:
        return 0
    first, last = day.items[0].start_min, day.items[-1].end_min
    kinds = {k for k, _, _ in day.meals}
    missed = 0
    windows = (
        ("lunch", mw.lunch, mw.lunch_earliest, mw.lunch_latest),
        ("dinner", mw.dinner, mw.dinner_earliest, mw.dinner_latest),
    )
    for kind, wanted, ws, we in windows:
        if wanted and first < ws and last > we and kind not in kinds:
            missed += 1
    return missed


def pct(values: list[float], q: float) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    return s[min(len(s) - 1, round(q * (len(s) - 1)))]


def git_sha() -> str:
    try:
        return subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], text=True).strip()
    except (subprocess.CalledProcessError, OSError):
        return "unknown"


async def run_case(case: dict, llm: LLMRouter | None, meal_pace: str | None = None) -> dict:
    pois, meta = load_fixture(FIXTURE_FOR_CITY[case["city"]])
    base = meta["default_base"]
    ctx = TripContext(
        trip_id=case["id"],
        city=case["city"],
        start_date=date.fromisoformat(str(case["start_date"])),
        days=case["days"],
        pace=case.get("pace", "balanced"),
        base_lat=base["lat"],
        base_lng=base["lng"],
        daily_start=case.get("daily_start", "09:00"),
        daily_end=case.get("daily_end", "21:00"),
        arrive_at=case.get("arrive_at"),
        leave_at=case.get("leave_at"),
        meals=meal_windows(case.get("meal_pace", meal_pace), case.get("meals_enabled")),
    )
    t0 = time.perf_counter()
    try:
        plan: Plan = await generate(ctx, pois, llm)
    except Exception as e:  # noqa: BLE001 — 生成崩了也要记成失败用例，而不是中断整个跑分
        return {"id": case["id"], "success": False, "error": repr(e)}

    return _plan_row(case["id"], plan, ctx, t0)


def _plan_row(case_id: str, plan: Plan, ctx: TripContext, t0: float) -> dict:
    target = ctx.days * ctx.items_per_day
    placed = sum(len(d.items) for d in plan.days)
    reasons = plan.meta.get("reasons", {})
    llm_meta = plan.meta.get("llm") or {}
    return {
        "id": case_id,
        "success": placed > 0,
        "hard_violations": len(plan.violations),
        "fill_rate": round(placed / target, 3) if target else 0,
        "days": len(plan.days),
        "missed_meals": sum(day_missed_meals(d, ctx.meals) for d in plan.days),
        "wait_min": sum(day_wait_min(d, ctx) for d in plan.days),
        "commute_min": sum(d.total_travel_min for d in plan.days),
        "reasons_llm": reasons.get("llm", 0),
        "reasons_template": reasons.get("template", 0),
        "reasons_over_limit": reasons.get("llm_over_limit", 0),
        "llm_tier": llm_meta.get("tier"),
        "llm_model": llm_meta.get("model_returned"),
        "failed_tiers": llm_meta.get("failed_tiers"),
        "timing_ms": plan.meta.get("timing_ms"),
        "wall_ms": round((time.perf_counter() - t0) * 1000),
    }


def summarize(rows: list[dict]) -> dict:
    ok = [r for r in rows if r.get("success")]
    days = sum(r["days"] for r in ok) or 1
    totals = [r["timing_ms"]["total"] for r in ok if r.get("timing_ms")]
    llm_items = sum(r["reasons_llm"] + r["reasons_over_limit"] for r in ok)
    return {
        "cases": len(rows),
        "success_rate": round(len(ok) / len(rows), 3) if rows else 0,
        "hard_pass_rate": round(sum(r["hard_violations"] == 0 for r in ok) / len(rows), 3)
        if rows
        else 0,
        "avg_fill_rate": round(statistics.mean(r["fill_rate"] for r in ok), 3) if ok else 0,
        "missed_meals_per_day": round(sum(r["missed_meals"] for r in ok) / days, 3),
        "wait_min_per_day": round(sum(r["wait_min"] for r in ok) / days, 1),
        "commute_min_per_day": round(sum(r["commute_min"] for r in ok) / days, 1),
        "reason_llm_share": round(
            sum(r["reasons_llm"] for r in ok)
            / max(1, sum(r["reasons_llm"] + r["reasons_template"] for r in ok)),
            3,
        ),
        # 格式合规率：LLM 写了的理由里，没超 30 字的比例（没调 LLM 时为 None）
        "reason_format_compliance": round(sum(r["reasons_llm"] for r in ok) / llm_items, 3)
        if llm_items
        else None,
        "latency_p50_ms": pct(totals, 0.5),
        "latency_p95_ms": pct(totals, 0.95),
    }


# ---- cities：真实城市 + 同一张 LangGraph 图 ----------------------------------------------

DOMESTIC = {"CN"}


def case_trip(case: dict) -> tuple[dict, dict]:
    """用例 → (trips 行, profiles 行)，形状和数据库一致，图里的代码不用为 eval 特殊处理。"""
    start = date.fromisoformat(str(case["start_date"]))
    trip = {
        "id": case["id"],
        "destination_city": case["city"],
        "destination_country": case["country"],
        "market": "domestic" if case["country"] in DOMESTIC else "overseas",
        "start_date": start.isoformat(),
        "end_date": (start + timedelta(days=case["days"] - 1)).isoformat(),
        "party_size": case.get("party_size", 2),
        "budget_cents": case.get("budget_cents"),
        "currency": "CNY",
        "lodging_pref": case.get("lodging_pref", "any"),
        "base_lat": None,
        "base_lng": None,
        "dest_lat": None,
        "dest_lng": None,
    }
    profile = {
        "pace": case.get("pace", "balanced"),
        "interests": list(case.get("interests") or []),
        "daily_start": case.get("daily_start", "09:00"),
        "daily_end": case.get("daily_end", "21:00"),
    }
    return trip, profile


def interest_coverage(plan: Plan, interests: list[str]) -> float | None:
    """用户选的兴趣里，行程至少有一个景点对得上的比例（按搜索标签或分类）。没选兴趣为 None。"""
    if not interests:
        return None
    covered = {
        i
        for d in plan.days
        for it in d.items
        for i in interests
        if i in it.poi.tags or i == it.poi.category
    }
    return round(len(covered) / len(set(interests)), 3)


def _raw_provider_factory(trip: dict, repo) -> object:
    # eval 不读写 poi_cache：直接打真实 Provider，结果不受缓存里旧数据影响
    return build_raw_provider(provider_name_for_trip(trip))


async def run_city_case(case: dict, llm: LLMRouter | None, provider_factory=None) -> dict:
    trip, profile = case_trip(case)
    deps = Deps(llm=llm, poi_provider_factory=provider_factory or _raw_provider_factory)
    t0 = time.perf_counter()
    try:
        out = await run_plan_graph(
            {"trip": trip, "profile": profile, "note": case.get("note")}, deps
        )
    except PlanningError as e:
        return {"id": case["id"], "success": False, "error": e.code}
    except Exception as e:  # noqa: BLE001 — 一个用例崩了也要记下来，不中断整轮
        return {"id": case["id"], "success": False, "error": repr(e)[:200]}
    plan: Plan = out["plan"]
    row = _plan_row(case["id"], plan, plan.ctx, t0)
    budget = plan.meta.get("budget") or {}
    meals = plan.meta.get("restaurants") or {}
    row.update(
        {
            "city": case["city"],
            "market": trip["market"],
            "source": (plan.meta.get("candidates") or {}).get("source"),
            "interest_coverage": interest_coverage(plan, profile["interests"]),
            "budget_cents": trip["budget_cents"],
            "est_total_cents": budget.get("total"),
            "over_ratio": budget.get("over_ratio"),
            "within_budget": None
            if not trip["budget_cents"]
            else not budget.get("over_budget", False),
            "meals": meals.get("meals", 0),
            "meals_filled": meals.get("filled", 0),
            "ticket_flags": sum(
                it.poi.needs_ticket or it.poi.needs_reservation for d in plan.days for it in d.items
            ),
            "intent_source": (plan.meta.get("intent") or {}).get("source"),
            "node_ms": (plan.meta.get("timing_ms") or {}).get("nodes"),
        }
    )
    return row


def summarize_cities(rows: list[dict]) -> dict:
    ok = [r for r in rows if r.get("success")]
    cov = [r["interest_coverage"] for r in ok if r.get("interest_coverage") is not None]
    budgeted = [r for r in ok if r.get("within_budget") is not None]
    meals = sum(r["meals"] for r in ok)
    return {
        **summarize(rows),
        "interest_coverage": round(statistics.mean(cov), 3) if cov else None,
        "within_budget_rate": round(sum(r["within_budget"] for r in budgeted) / len(budgeted), 3)
        if budgeted
        else None,
        "median_over_ratio": round(statistics.median(r["over_ratio"] for r in budgeted), 3)
        if budgeted
        else None,
        "restaurant_fill_rate": round(sum(r["meals_filled"] for r in ok) / meals, 3)
        if meals
        else None,
        "real_poi_rate": round(sum(r["source"] == "provider" for r in ok) / len(ok), 3)
        if ok
        else 0,
        "failures": {r["id"]: r.get("error") for r in rows if not r.get("success")},
    }


def llm_for(model: str | None) -> LLMRouter:
    """--model 只留一家：三家各跑一遍就能对比（同一套用例、同一份代码）。"""
    tiers = tiers_from_env()
    if model:
        tiers = [t for t in tiers if t.provider == model]
        if not tiers:
            raise SystemExit(f"不认识的模型 {model!r}，可选 hunyuan / qwen / deepseek")
    return LLMRouter(tiers=tiers)


async def main_async(
    tag: str,
    use_llm: bool,
    suite: str = "fixture",
    model: str | None = None,
    market: str | None = None,
    meal_pace: str | None = None,
) -> dict:
    llm = llm_for(model) if use_llm else None
    if suite == "cities":
        cases = yaml.safe_load((EVALS_DIR / "cases_cities.yaml").read_text(encoding="utf-8"))
        if market:  # Google SearchText 每天配额 500：三个模型都跑海外会超，模型对比可以只跑国内
            cases = [c for c in cases if (c["country"] in DOMESTIC) == (market == "domestic")]
        rows = []
        for c in cases:
            rows.append(await run_city_case(c, llm))
            r = rows[-1]
            status = "ok" if r.get("success") else f"FAILED {r.get('error')}"
            print(f"  {c['id']:34s} {status}  {r.get('wall_ms', '')}ms", flush=True)
        summary = summarize_cities(rows)
    else:
        cases = yaml.safe_load((EVALS_DIR / "cases.yaml").read_text(encoding="utf-8"))
        rows = [await run_case(c, llm, meal_pace) for c in cases]
        summary = summarize(rows)
    return {
        "tag": tag,
        "git_sha": git_sha(),
        "suite": suite,
        "llm": use_llm,
        "model": model or ("router" if use_llm else None),
        "market": market,
        "meal_pace": meal_pace,
        "summary": summary,
        "cases": rows,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tag", required=True, help="结果文件名，如 baseline / after-lunch-fix")
    parser.add_argument(
        "--llm", action="store_true", help="调用真实 LLM（理由 / 推荐 / 意图 / 购票）"
    )
    parser.add_argument("--suite", choices=["fixture", "cities"], default="fixture")
    parser.add_argument("--model", choices=["hunyuan", "qwen", "deepseek"], help="只用这一家 LLM")
    parser.add_argument(
        "--market", choices=["domestic", "overseas"], help="只跑国内 / 海外用例（cities）"
    )
    parser.add_argument(
        "--meal-pace",
        choices=[*MEAL_PACE_TARGETS, "flexible"],
        help="fixture 用例都按这一档饭点偏好排（默认随缘）",
    )
    args = parser.parse_args()

    result = asyncio.run(
        main_async(args.tag, args.llm, args.suite, args.model, args.market, args.meal_pace)
    )
    out = EVALS_DIR / "results" / f"{args.tag}.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    print(
        f"\n== {args.tag} (git {result['git_sha']}, suite={args.suite}, model={result['model']}) =="
    )
    for k, v in result["summary"].items():
        print(f"  {k:26s} {v}")
    print("\n  id                              viol  fill  missed  wait  commute")
    for r in result["cases"]:
        if not r.get("success"):
            print(f"  {r['id']:32s} FAILED {r.get('error', '')}")
            continue
        print(
            f"  {r['id']:32s} {r['hard_violations']:>4}  {r['fill_rate']:>4}  "
            f"{r['missed_meals']:>6}  {r['wait_min']:>4}  {r['commute_min']:>7}"
        )
    print(f"\nsaved -> {out.relative_to(EVALS_DIR.parent)}")


if __name__ == "__main__":
    main()
