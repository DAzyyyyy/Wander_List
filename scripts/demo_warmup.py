"""答辩 / 录 demo 前跑一次（Task 6.3）：把线上 agent 叫醒、把 demo 城市的数据提前算好。

做三件事：
1. 叫醒实例（/health），避免第一下点击撞上冷启动
2. 每个 demo 城市拉一遍景点榜和餐厅榜：结果进进程内缓存（24 小时）和 poi_cache，
   需购票 / 需预约在后台判断好（第二次请求就带角标）
3. 传了 --trip 的话，把这些 trip 重新生成一次：排进行程的景点和餐厅都进缓存、标记都判断好，
   现场再生成会更快、角标也齐

用法（终端里先有 SUPABASE_ANON_KEY，取法见交接文档）：
    python scripts/demo_warmup.py --email userc@test.com --password test123456 \\
        --trip 0789ee4f-058b-41c8-8b91-167f0e083cb6 --trip fdc90484-f91c-4014-a0b7-be7f4fab0e81

冷启动（Cloud Run min-instances）：常驻一个实例每月约 $50，超过项目 $20 的预算告警，
所以只在 demo 当天打开，结束马上关：
    gcloud run services update wander-agent --project wander-list-2026 --region asia-east1 --min-instances 1
    gcloud run services update wander-agent --project wander-list-2026 --region asia-east1 --min-instances 0
"""

from __future__ import annotations

import argparse
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

AGENT = os.getenv("AGENT_URL", "https://wander-agent-517387025881.asia-east1.run.app")
SB = os.getenv("SB", "https://ggceckodlygzhfrzmjze.supabase.co")
DEMO_CITIES = [
    ("成都", "domestic"),
    ("北京", "domestic"),
    ("东京", "overseas"),
    ("大阪", "overseas"),
]


def call(method, url, body=None, headers=None, timeout=60):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={"Content-Type": "application/json", **(headers or {})},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--email", required=True)
    ap.add_argument("--password", required=True)
    ap.add_argument("--trip", action="append", default=[], help="要重新生成的 trip id，可传多个")
    ap.add_argument("--city", action="append", help="覆盖默认的 demo 城市，格式 成都:domestic")
    args = ap.parse_args()
    anon = os.environ["SUPABASE_ANON_KEY"]
    cities = [tuple(c.split(":")) for c in args.city] if args.city else DEMO_CITIES

    t0 = time.time()
    status, _ = call("GET", f"{AGENT}/health")
    print(f"== 叫醒实例：HTTP {status}，{time.time() - t0:.1f}s")

    _, tok = call(
        "POST",
        f"{SB}/auth/v1/token?grant_type=password",
        {"email": args.email, "password": args.password},
        {"apikey": anon},
    )
    h = {"Authorization": f"Bearer {tok['access_token']}"}

    print("\n== 榜单（景点 / 餐厅）")
    for rnd in (1, 2):  # 第二轮带上后台判断好的角标，顺便确认缓存命中变快了
        for city, market in cities:
            for typ in ("attraction", "restaurant"):
                q = urllib.parse.urlencode({"city": city, "type": typ, "market": market})
                t = time.time()
                s, b = call("GET", f"{AGENT}/api/rankings?{q}", headers=h)
                items = b.get("items", []) if s == 200 else []
                badges = sum(1 for p in items if p["needs_ticket"] or p["needs_reservation"])
                print(
                    f"  第{rnd}轮 {city:<4} {typ:<10} HTTP {s}  {len(items):>2} 个"
                    f"  带角标 {badges:>2}  {time.time() - t:.1f}s"
                )
        if rnd == 1:
            time.sleep(10)  # 等后台把购票 / 预约判断完

    for trip_id in args.trip:
        print(f"\n== 重新生成 {trip_id}")
        s, b = call(
            "POST", f"{AGENT}/api/itinerary/generate", {"trip_id": trip_id, "regenerate": True}, h
        )
        if s != 202:
            print(f"  失败 HTTP {s}: {b}")
            continue
        t = time.time()
        run = {}
        for _ in range(30):
            time.sleep(2)
            _, run = call("GET", f"{AGENT}/api/agent/runs/{b['run_id']}", headers=h)
            if run.get("status") != "running":
                break
        print(f"  {run.get('status')}  {run.get('error_code') or ''}  约 {time.time() - t:.0f}s")

    print(f"\n预热完成，共 {time.time() - t0:.0f}s。demo 结束记得把 min-instances 改回 0。")


if __name__ == "__main__":
    main()
