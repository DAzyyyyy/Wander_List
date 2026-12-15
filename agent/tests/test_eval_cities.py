"""Task 6.1 / 6.2：20 个城市用例的覆盖、cities 跑法（假 Provider / LLM）、报告。"""

import asyncio
import json
from collections import Counter

import pytest
import yaml

from evals import report
from evals import run as ev
from providers.models import POI as ProviderPOI

CASES = yaml.safe_load((ev.EVALS_DIR / "cases_cities.yaml").read_text(encoding="utf-8"))


def test_cases_cover_the_plan():
    """phase-6：10 国内 + 10 海外，3 种节奏 × 2–7 天 × 宽松 / 紧张预算。"""
    assert len(CASES) == 20 and len({c["id"] for c in CASES}) == 20
    domestic = [c for c in CASES if c["country"] == "CN"]
    assert len(domestic) == 10
    assert {c["city"] for c in domestic} == {
        "北京",
        "成都",
        "西安",
        "杭州",
        "厦门",
        "重庆",
        "昆明",
        "青岛",
        "长沙",
        "三亚",
    }
    assert {c["city"] for c in CASES if c["country"] != "CN"} == {
        "东京",
        "大阪",
        "巴黎",
        "罗马",
        "曼谷",
        "首尔",
        "新加坡",
        "伦敦",
        "巴塞罗那",
        "纽约",
    }
    assert set(Counter(c["pace"] for c in CASES)) == {"chill", "balanced", "packed"}
    assert min(c["days"] for c in CASES) == 2 and max(c["days"] for c in CASES) == 7
    assert any(not c.get("budget_cents") for c in CASES)  # 不设预算
    assert sum(c["id"].endswith("tight") for c in CASES) >= 4  # 紧张预算
    assert sum(bool(c.get("note")) for c in CASES) >= 3  # parse_intent


def test_every_case_passes_the_budget_gate():
    """紧张预算是「会超一点」，不是低到直接 BUDGET_INFEASIBLE（那样测不到排期）。"""
    from app.graph.budget import min_budget_cents

    for c in CASES:
        trip, _ = ev.case_trip(c)
        if trip["budget_cents"]:
            assert trip["budget_cents"] >= min_budget_cents(trip), c["id"]


class FakeCity:
    """每个关键词都能搜到一圈景点（带兴趣标签由图里加），nearby 给餐厅。"""

    def __init__(self, provider):
        self.provider = provider

    async def search(self, city, category, keyword, limit):
        return [
            ProviderPOI(
                provider=self.provider,
                poi_id=f"{city}-{keyword}-{i}",
                name=f"{city}{keyword or ''}景点{i}",
                category="attraction",
                lat=30.0 + 0.01 * (i % 5),
                lng=104.0 + 0.01 * (i // 5),
                rating=4.0 + i / 50,
                raw={"typecode": "110202"},
            )
            for i in range(min(limit, 12))
        ]

    async def nearby(self, lat, lng, radius_m, category, min_rating):
        # 每个地方几家正餐 + 两家早餐店（早饭只配像早餐的店，见 meal_rules）；店名各不相同，不是连锁
        meals = [("本地菜", "050102", "restaurant")] * 5 + [
            ("早餐包子铺", "050300", "breakfast_restaurant")
        ] * 2
        return [
            ProviderPOI(
                provider=self.provider,
                poi_id=f"food-{lat:.3f}-{i}",
                name=f"{name}{lat:.3f}-{i}",
                category="restaurant",
                lat=lat,
                lng=lng,
                rating=4.5,
                review_count=100,
                raw={"typecode": code, "primaryType": primary},
            )
            for i, (name, code, primary) in enumerate(meals)
        ]


def _run(case):
    trip, _ = ev.case_trip(case)
    provider = "amap" if trip["market"] == "domestic" else "google"
    return asyncio.run(ev.run_city_case(case, None, lambda t, r: FakeCity(provider)))


def test_city_case_runs_the_whole_graph():
    case = next(c for c in CASES if c["id"] == "cd-4d-chill-food-note")
    row = _run(case)
    assert row["success"] and row["hard_violations"] == 0
    assert row["source"] == "provider" and row["market"] == "domestic"
    assert row["intent_source"] == "rules"  # 没接 LLM：note 走规则
    assert row["meals_filled"] == row["meals"] > 0
    assert row["est_total_cents"] and row["within_budget"] is not None
    assert {"budget_gate", "parse_intent", "fetch_candidates", "estimate_budget"} <= set(
        row["node_ms"]
    )


def test_overseas_case_and_summary():
    rows = [_run(c) for c in CASES if c["id"] in ("tyo-3d-balanced-art", "rom-4d-packed-history")]
    rows.append({"id": "boom", "success": False, "error": "PROVIDER_UNAVAILABLE"})
    s = ev.summarize_cities(rows)
    assert s["cases"] == 3 and s["success_rate"] == pytest.approx(0.667, abs=0.001)
    assert s["real_poi_rate"] == 1.0 and s["restaurant_fill_rate"] == 1.0
    assert s["failures"] == {"boom": "PROVIDER_UNAVAILABLE"}
    assert s["within_budget_rate"] is not None  # 东京设了预算
    assert all(r["market"] == "overseas" for r in rows[:2])


def test_interest_coverage():
    from app.graph.models import load_fixture
    from app.graph.pipeline import chengdu_demo_ctx, plan_itinerary

    pois, _ = load_fixture("chengdu")
    plan = plan_itinerary(chengdu_demo_ctx(__import__("datetime").date(2026, 10, 6)), pois)
    plan.days[0].items[0].poi.tags = ["history"]
    assert ev.interest_coverage(plan, []) is None
    assert ev.interest_coverage(plan, ["history", "nightlife"]) == 0.5


def test_llm_for_keeps_only_one_model(monkeypatch):
    assert [t.provider for t in ev.llm_for("qwen").tiers] == ["qwen"]
    assert len(ev.llm_for(None).tiers) == 3
    with pytest.raises(SystemExit):
        ev.llm_for("gpt")


def _result(tag, model, **summary):
    base = {
        "cases": 20,
        "success_rate": 1.0,
        "hard_pass_rate": 1.0,
        "latency_p50_ms": 9_000,
        "latency_p95_ms": 18_000,
        "interest_coverage": 0.85,
        "reason_llm_share": 1.0,
        "missed_meals_per_day": 0.0,
    }
    return {
        "tag": tag,
        "model": model,
        "suite": "cities",
        "git_sha": "abc",
        "summary": {**base, **summary},
    }


def test_report_table_and_comparison(tmp_path):
    results = [
        _result("cities-hy3", "hunyuan"),
        _result("cities-qwen", "qwen", latency_p50_ms=14_000, failures={"x": "TIMEOUT"}),
        _result("cities-ds", "deepseek", interest_coverage=0.7),
    ]
    md = report.build_markdown(results, replan_p50_ms=1000)
    assert "| 生成成功率 | ≥ 95% | 100% | ✅ |" in md
    assert "| P50 端到端延迟 | < 12s | 9.0s | ✅ |" in md
    assert "| replan P50 | < 3s | 1.0s | ✅ |" in md
    assert "混元 hy3 | 千问 qwen-plus | DeepSeek" in md
    assert "| 兴趣覆盖率 | 85% | 85% | 70% |" in md
    assert "失败用例" not in md  # 只列主结果的失败

    pytest.importorskip("matplotlib")
    out = tmp_path / "r.png"
    assert report.build_chart(results, out) and out.stat().st_size > 10_000


def test_report_loads_saved_results(tmp_path, monkeypatch):
    monkeypatch.setattr(report, "RESULTS", tmp_path)
    (tmp_path / "a.json").write_text(json.dumps(_result("a", "hunyuan")), encoding="utf-8")
    assert report.load("a")["tag"] == "a"


def test_market_filter(monkeypatch):
    seen = []

    async def fake(case, llm, provider_factory=None):
        seen.append(case["country"])
        return {"id": case["id"], "success": False, "error": "skip"}

    monkeypatch.setattr(ev, "run_city_case", fake)
    out = asyncio.run(ev.main_async("t", False, "cities", market="domestic"))
    assert seen == ["CN"] * 10 and out["market"] == "domestic"
