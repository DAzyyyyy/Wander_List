"""Task 6.2 跑分报告：几份 evals/results/*.json → 对照目标的指标表 + 三模型对比图（进 PPT）。

    python -m evals.report cities-hy3 cities-qwen cities-deepseek --replan-p50-ms 1000

- 第一份结果当「主结果」，对照 agent-design.md / phase-6 的目标打 ✅ / ❌
- 多份结果并排比较（同一套用例、不同模型）
- 输出 evals/results/report.md；装了 matplotlib 再出 evals/results/report.png
- replan 的 P50 eval 测不到（要线上），用线上 Server-Timing 实测的值传进来
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

RESULTS = Path(__file__).resolve().parent / "results"
MODEL_LABEL = {
    "hunyuan": "混元 hy3",
    "qwen": "千问 qwen-plus",
    "deepseek": "DeepSeek",
    "router": "三层路由",
}

# (指标 key, 名称, 目标说明, 达标判断, 显示格式)
TARGETS = [
    ("success_rate", "生成成功率", "≥ 95%", lambda v: v >= 0.95, "pct"),
    ("hard_pass_rate", "硬约束通过率", "100%", lambda v: v >= 1.0, "pct"),
    ("latency_p50_ms", "P50 端到端延迟", "< 12s", lambda v: v < 12_000, "sec"),
    ("latency_p95_ms", "P95 端到端延迟", "< 25s", lambda v: v < 25_000, "sec"),
    ("replan_p50_ms", "replan P50", "< 3s", lambda v: v < 3_000, "sec"),
    ("interest_coverage", "兴趣覆盖率", "≥ 80%", lambda v: v >= 0.8, "pct"),
    ("within_budget_rate", "预算偏差 ±10% 内", "—", None, "pct"),
    ("missed_meals_per_day", "漏餐（顿/天）", "0", lambda v: v == 0, "num"),
    ("restaurant_fill_rate", "真实餐厅填充率", "—", None, "pct"),
    ("real_poi_rate", "真实 POI 占比", "—", None, "pct"),
    ("reason_format_compliance", "推荐理由合规（≤30 字）", "—", None, "pct"),
]


def fmt(v, kind: str) -> str:
    if v is None:
        return "—"
    if kind == "pct":
        return f"{v * 100:.0f}%"
    if kind == "sec":
        return f"{v / 1000:.1f}s"
    return f"{v}"


def load(tag: str) -> dict:
    path = Path(tag) if tag.endswith(".json") else RESULTS / f"{tag}.json"
    return json.loads(path.read_text(encoding="utf-8"))


def label(result: dict) -> str:
    return MODEL_LABEL.get(result.get("model") or "", result.get("tag", "?"))


def build_markdown(results: list[dict], replan_p50_ms: float | None) -> str:
    main = results[0]
    s = {**main["summary"], "replan_p50_ms": replan_p50_ms}
    lines = [
        f"# Wander List Agent 评估报告（{main.get('suite', 'fixture')}，{main['summary']['cases']} 个用例）",
        "",
        f"主结果：`{main['tag']}`（{label(main)}，git `{main.get('git_sha')}`）",
        "",
        "| 指标 | 目标 | 结果 | |",
        "| --- | --- | --- | --- |",
    ]
    for key, name, target, ok, kind in TARGETS:
        v = s.get(key)
        mark = "" if v is None or ok is None else ("✅" if ok(v) else "❌")
        lines.append(f"| {name} | {target} | {fmt(v, kind)} | {mark} |")

    if len(results) > 1:
        lines += ["", "## 模型对比（同一套用例）", ""]
        lines.append("| 指标 | " + " | ".join(label(r) for r in results) + " |")
        lines.append("| --- |" + " --- |" * len(results))
        for key, name, _, _, kind in TARGETS:
            if key == "replan_p50_ms":
                continue
            row = [fmt(r["summary"].get(key), kind) for r in results]
            lines.append(f"| {name} | " + " | ".join(row) + " |")

    failures = main["summary"].get("failures") or {}
    if failures:
        lines += ["", "## 失败用例", ""]
        lines += [f"- `{cid}`：{err}" for cid, err in failures.items()]
    if replan_p50_ms is not None:
        lines += ["", "replan P50 是线上 Server-Timing 实测（auth + app），eval 本地测不到。"]
    return "\n".join(lines) + "\n"


def build_chart(results: list[dict], out: Path) -> bool:
    try:
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        return False
    plt.rcParams["font.sans-serif"] = [
        "PingFang SC",
        "Hiragino Sans GB",
        "Noto Sans CJK SC",
        "Noto Sans CJK TC",
        "Arial Unicode MS",
        "DejaVu Sans",
    ]
    plt.rcParams["axes.unicode_minus"] = False

    names = [label(r) for r in results]
    quality = [
        ("success_rate", "成功率"),
        ("hard_pass_rate", "硬约束通过"),
        ("interest_coverage", "兴趣覆盖"),
        ("reason_llm_share", "LLM 写理由占比"),
    ]
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(12, 4.8), gridspec_kw={"width_ratios": [3, 2]})
    width = 0.8 / len(results)
    for i, r in enumerate(results):
        vals = [(r["summary"].get(k) or 0) * 100 for k, _ in quality]
        xs = [j + i * width for j in range(len(quality))]
        bars = ax1.bar(xs, vals, width, label=names[i])
        ax1.bar_label(bars, fmt="%.0f", fontsize=8)
    ax1.set_xticks([j + width * (len(results) - 1) / 2 for j in range(len(quality))])
    ax1.set_xticklabels([n for _, n in quality])
    ax1.set_ylim(0, 115)
    ax1.set_ylabel("%")
    ax1.set_title("质量")
    ax1.legend(fontsize=9, loc="upper center", bbox_to_anchor=(0.5, -0.1), ncol=len(results))

    for i, r in enumerate(results):
        vals = [(r["summary"].get(k) or 0) / 1000 for k in ("latency_p50_ms", "latency_p95_ms")]
        xs = [j + i * width for j in range(2)]
        bars = ax2.bar(xs, vals, width, label=names[i])
        ax2.bar_label(bars, fmt="%.1f", fontsize=8)
    ax2.axhline(12, ls="--", lw=1, color="gray")
    ax2.axhline(25, ls=":", lw=1, color="gray")
    ax2.set_xticks([j + width * (len(results) - 1) / 2 for j in range(2)])
    ax2.set_xticklabels(["P50", "P95"])
    ax2.set_ylabel("秒")
    ax2.set_title("端到端延迟（虚线：目标 12s / 25s）")

    fig.tight_layout()
    fig.savefig(out, dpi=160)
    plt.close(fig)
    return True


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("tags", nargs="+", help="evals/results 下的结果名（第一个是主结果）")
    ap.add_argument("--replan-p50-ms", type=float, help="线上实测的 replan P50（毫秒）")
    ap.add_argument("--out", default="report", help="输出文件名（不含扩展名）")
    args = ap.parse_args()

    results = [load(t) for t in args.tags]
    md = build_markdown(results, args.replan_p50_ms)
    (RESULTS / f"{args.out}.md").write_text(md, encoding="utf-8")
    print(md)
    png = RESULTS / f"{args.out}.png"
    if build_chart(results, png):
        print(f"图 -> {png.relative_to(RESULTS.parent.parent)}")
    else:
        print("没装 matplotlib，只出了表：pip install matplotlib")


if __name__ == "__main__":
    main()
