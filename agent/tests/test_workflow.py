"""Task 2.6 LangGraph 图：结构、重排回路、并发节点、进度上报。"""

import asyncio
import re
import time
from datetime import date
from pathlib import Path

from app.graph import workflow as wf
from app.graph.models import Violation, load_fixture
from app.graph.pipeline import chengdu_demo_ctx, generate

IOS_PROGRESS = Path(__file__).resolve().parents[2] / "ios/src/features/generation/progress.ts"


def test_reported_nodes_match_ios_progress_page():
    """A 的生成中页面按节点名显示进度：我们上报的名字它必须都认识。"""
    known = set(
        re.findall(r"^\s+(\w+): \d,", IOS_PROGRESS.read_text(encoding="utf-8"), re.MULTILINE)
    )
    assert known, "没解析到 NODE_TO_STEP"
    assert wf.REPORTED_NODES <= known
    assert {name for name, _ in wf.NODES} >= known  # 设计文档里的节点都在图里


def test_graph_shape():
    m = wf.mermaid()
    for edge in [
        "budget_gate --> parse_intent",
        "parse_intent --> fetch_candidates",
        "fetch_candidates --> fetch_weather",
        "fetch_weather --> cluster_by_geo",
        "cluster_by_geo --> schedule_days",
        "schedule_days --> validate_constraints",
        "validate_constraints -.-> cluster_by_geo",  # 重排回路
        "insert_restaurants --> estimate_budget",
        "booking_flags --> estimate_budget",
        "format_output --> estimate_budget",
    ]:
        assert edge in m, edge


def test_eval_entry_skips_online_nodes_and_times_every_node():
    pois, _ = load_fixture("chengdu")
    plan = asyncio.run(generate(chengdu_demo_ctx(date(2026, 10, 6)), pois, None))
    nodes = plan.meta["timing_ms"]["nodes"]
    assert "budget_gate" not in nodes and "fetch_candidates" not in nodes  # 从 cluster_by_geo 开始
    assert "fetch_weather" not in nodes  # eval 不查天气（不发网络请求）
    assert {"cluster_by_geo", "schedule_days", "validate_constraints", "format_output"} <= set(
        nodes
    )
    assert plan.meta["timing_ms"]["total"] >= plan.meta["timing_ms"]["solve"]
    assert plan.meta["replan_attempts"] == 0


def test_violations_send_the_plan_back_at_most_twice(monkeypatch):
    calls = {"n": 0}
    real = wf.validate_constraints

    def always_bad(plan):
        calls["n"] += 1
        first = plan.days[0].items[0].poi.poi_id
        return [*real(plan), Violation("CLOSED", 0, first, "测试：一直不通过")]

    monkeypatch.setattr(wf, "validate_constraints", always_bad)
    pois, _ = load_fixture("chengdu")
    plan = asyncio.run(generate(chengdu_demo_ctx(date(2026, 10, 6)), pois, None))
    assert calls["n"] == 3  # 第一次 + 重排 2 次
    assert plan.meta["replan_attempts"] == 2
    assert plan.violations  # 还是不通过：交给 run_generation 报 CONSTRAINT_VIOLATION


def test_enrich_nodes_run_concurrently(monkeypatch):
    async def slow(state, deps):
        await asyncio.sleep(0.2)
        return {}

    nodes = [(n, slow if n in wf.ENRICH_NODES else f) for n, f in wf.NODES]
    monkeypatch.setattr(wf, "NODES", nodes)
    pois, _ = load_fixture("chengdu")
    t = time.perf_counter()
    asyncio.run(generate(chengdu_demo_ctx(date(2026, 10, 6)), pois, None))
    assert time.perf_counter() - t < 0.5  # 三个各 0.2s，串行要 0.6s


def test_on_node_reports_known_nodes_in_order():
    seen = []
    pois, _ = load_fixture("chengdu")
    deps = wf.Deps(on_node=seen.append)
    asyncio.run(
        wf.run_plan_graph({"ctx": chengdu_demo_ctx(date(2026, 10, 6)), "candidates": pois}, deps)
    )
    assert seen[:3] == ["cluster_by_geo", "schedule_days", "validate_constraints"]
    assert seen[-1] == "estimate_budget"
    assert "booking_flags" not in seen  # A 的页面不认识，不上报
