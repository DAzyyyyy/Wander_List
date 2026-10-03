"""Eval 跑分：python -m evals.run --tag baseline [--llm]

每个用例跑一遍完整生成，统计：
- 成功率、硬约束通过率、景点填充率（实际/目标）
- 漏餐率：当天行程跨过饭点却没有安排吃饭
- 等待时间：到了景点但还没开门、干等的分钟数
- 推荐理由：LLM 条数 / 模板条数 / LLM 超 30 字被拒条数
- 延迟：solve / format / total 的 P50、P95
结果写到 evals/results/<tag>.json，before/after 就是比两份 json。
"""

from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import subprocess
import time
from datetime import date
from pathlib import Path

import yaml

from app.graph.models import DayPlan, Plan, TripContext, load_fixture, to_min
from app.graph.pipeline import generate
from app.llm.router import LLMRouter

EVALS_DIR = Path(__file__).resolve().parent
FIXTURE_FOR_CITY = {"成都": "chengdu"}

LUNCH = (to_min("11:30"), to_min("13:00"))
DINNER = (to_min("17:30"), to_min("19:30"))


def day_wait_min(day: DayPlan, ctx: TripContext) -> int:
    """到达后等开门的分钟数。到达时间 = 上一站结束（中间吃了饭就算饭后）+ 通勤。"""
    t = to_min(ctx.daily_start)
    wait = 0
    for it in day.items:
        for _, ms, me in day.meals:
            if t <= ms < it.start_min:
                t = max(t, me)
        arrive = t + it.travel_min_from_prev
        wait += max(0, it.start_min - arrive)
        t = it.end_min
    return wait


def day_missed_meals(day: DayPlan) -> int:
    """行程覆盖整个饭点窗口（开始早于窗口、结束晚于窗口）却没有安排这顿饭。"""
    if not day.items:
        return 0
    first, last = day.items[0].start_min, day.items[-1].end_min
    kinds = {k for k, _, _ in day.meals}
    missed = 0
    for kind, (ws, we) in (("lunch", LUNCH), ("dinner", DINNER)):
        if first < ws and last > we and kind not in kinds:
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


async def run_case(case: dict, llm: LLMRouter | None) -> dict:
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
    )
    t0 = time.perf_counter()
    try:
        plan: Plan = await generate(ctx, pois, llm)
    except Exception as e:  # noqa: BLE001 — 生成崩了也要记成失败用例，而不是中断整个跑分
        return {"id": case["id"], "success": False, "error": repr(e)}

    target = ctx.days * ctx.items_per_day
    placed = sum(len(d.items) for d in plan.days)
    reasons = plan.meta.get("reasons", {})
    llm_meta = plan.meta.get("llm") or {}
    return {
        "id": case["id"],
        "success": placed > 0,
        "hard_violations": len(plan.violations),
        "fill_rate": round(placed / target, 3) if target else 0,
        "days": len(plan.days),
        "missed_meals": sum(day_missed_meals(d) for d in plan.days),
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


async def main_async(tag: str, use_llm: bool) -> dict:
    cases = yaml.safe_load((EVALS_DIR / "cases.yaml").read_text(encoding="utf-8"))
    llm = LLMRouter() if use_llm else None
    rows = [await run_case(c, llm) for c in cases]
    return {
        "tag": tag,
        "git_sha": git_sha(),
        "llm": use_llm,
        "summary": summarize(rows),
        "cases": rows,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tag", required=True, help="结果文件名，如 baseline / after-lunch-fix")
    parser.add_argument("--llm", action="store_true", help="调用真实 LLM 生成推荐理由")
    args = parser.parse_args()

    result = asyncio.run(main_async(args.tag, args.llm))
    out = EVALS_DIR / "results" / f"{args.tag}.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"\n== {args.tag} (git {result['git_sha']}, llm={args.llm}) ==")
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
