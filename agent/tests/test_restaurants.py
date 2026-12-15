"""Task 2.9：用餐时间（nodes._simulate）+ 配真实餐厅（restaurants.insert_restaurants）。"""

import asyncio
from datetime import date

from app.graph import nodes
from app.graph.models import POI, WEEKDAY_KEYS, Plan, TripContext, load_fixture, to_min
from app.graph.pipeline import chengdu_demo_ctx, plan_itinerary
from app.graph.restaurants import insert_restaurants, usable
from providers import ProviderError
from providers.models import POI as ProviderPOI

# ---- 用餐时间 ------------------------------------------------------------------------


def sight(poi_id, duration, lat=30.66, lng=104.06):
    return POI.from_dict(
        {
            "provider": "amap",
            "poi_id": poi_id,
            "name": poi_id,
            "category": "attraction",
            "lat": lat,
            "lng": lng,
            "avg_duration_min": duration,
            "needs_reservation": False,
            "needs_ticket": False,
        }
    )


def ctx(**kw):
    return TripContext(
        trip_id=None,
        city="成都",
        start_date=date(2026, 10, 6),
        days=1,
        base_lat=30.66,
        base_lng=104.06,
        **kw,
    )


def meals_of(order, c=None, pinned=None):
    sim = nodes._simulate(tuple(order), c or ctx(), 0, pinned)
    assert sim is not None
    return {k: (s, e) for k, s, e in sim[1]}, sim[0]


def test_lunch_before_a_stop_that_would_swallow_the_whole_lunch_window():
    # 9:05 到 11:05，下一站 3 小时，会从 11:10 玩到 14:10：不先吃就把饭点整个跨过去了
    meals, items = meals_of([sight("a", 120), sight("b", 180)])
    # 第一站结束就去吃，路上留 15 分钟（11-20：原来景点一结束就开饭，像瞬移）
    assert meals["lunch"][0] == items[0].end_min + nodes.MEAL_TRANSFER_MIN
    assert meals["lunch"][0] < to_min("11:30") and items[1].start_min >= meals["lunch"][1]


def test_lunch_and_dinner_after_the_last_stop():
    meals, _ = meals_of([sight("a", 60), sight("b", 90)])  # 下午一早就逛完了
    assert to_min("11:00") <= meals["lunch"][0] <= to_min("14:00")
    assert meals["dinner"] == (to_min("17:30"), to_min("18:30"))  # 中间是自由活动


def test_no_dinner_when_the_day_ends_early():
    meals, _ = meals_of([sight("a", 60)], ctx(daily_end="17:00"))
    assert "dinner" not in meals


def test_late_lunch_never_makes_a_feasible_day_infeasible():
    # 第二站 14:00 关门：补午饭会让它赶不上；退回不补的排法，而不是整天排不下
    closes = sight("b", 60)
    closes.opening_hours = {k: [["09:00", "14:30"]] for k in WEEKDAY_KEYS}
    long = sight("a", 240)  # 9:05–13:05，跨过饭点
    sim = nodes._simulate((long, closes), ctx(), 0)
    assert sim is not None
    assert [it.poi.poi_id for it in sim[0]] == ["a", "b"]


def test_meal_goes_into_the_gap_before_a_pinned_stop():
    # 锁定的站 14:00 开始：中间空档里吃午饭，而不是空等到 14:00 再补
    meals, items = meals_of([sight("a", 60)], pinned={"a": (to_min("14:00"), to_min("15:00"))})
    assert meals["lunch"] == (to_min("11:30"), to_min("12:30"))
    assert items[0].start_min == to_min("14:00")


def test_fixture_days_all_get_lunch_and_dinner():
    pois, _ = load_fixture("chengdu")
    plan = plan_itinerary(chengdu_demo_ctx(date(2026, 10, 6)), pois)
    for day in plan.days:
        assert {k for k, _, _ in day.meals} == {"lunch", "dinner"}


# ---- 配餐厅 --------------------------------------------------------------------------


def rest(
    poi_id,
    rating=4.6,
    typecode="050102",
    name=None,
    provider="amap",
    category="attraction",
    hours=None,
    lat=30.661,
    lng=104.061,
):
    # B 的高德 Provider 把餐厅也标成 attraction（#63），只有 typecode 可信
    return ProviderPOI(
        provider=provider,
        poi_id=poi_id,
        name=name or poi_id,
        category=category,
        lat=lat,
        lng=lng,
        rating=rating,
        opening_hours={"text": hours} if hours else None,
        raw={"typecode": typecode},
    )


def breakfast_shops(n=6):
    """早饭只配像早餐的店（meal_rules），测试里每处都放几家包子铺。"""
    return [rest(f"b{i}", rating=4.4, typecode="050300", name=f"包子铺{i}号") for i in range(n)]


class FakeNearby:
    """返回的店都挪到搜索点上：真实的 nearby 就是搜索点附近的店（餐厅还要离前后景点 3km 内）。"""

    def __init__(self, by_radius=None, error=None):
        self.by_radius, self.error, self.calls = by_radius or {}, error, []

    async def nearby(self, lat, lng, radius_m, category, min_rating):
        self.calls.append((round(lat, 3), radius_m, category, min_rating))
        if self.error:
            raise self.error
        return [
            p.model_copy(update={"lat": lat, "lng": lng}) for p in self.by_radius.get(radius_m, [])
        ]


def _plan():
    pois, _ = load_fixture("chengdu")
    return plan_itinerary(chengdu_demo_ctx(date(2026, 10, 6)), pois)


def test_usable_keeps_proper_meals_only():
    """10-25 线上实测：麦当劳、肯德基、奶咖、汤圆被选成了午饭晚饭。"""
    assert usable(rest("zhong", typecode="050102"))  # 川菜
    assert usable(rest("waiguo", typecode="050201"))  # 外国餐厅
    assert not usable(rest("fast", typecode="050301"))  # 快餐
    assert not usable(rest("cafe", typecode="050500"))
    assert not usable(rest("dessert", typecode="050900"))
    assert not usable(rest("mcd", name="麦当劳成都成华熊猫基地二期餐厅"))  # 常被归进中餐厅
    assert not usable(rest("kfc", name="肯德基(成都大熊猫繁育研究基地店)"))
    assert not usable(rest("nk", name="奶咖虫(草堂店)"))
    g = rest("g", provider="google", category="restaurant", typecode=None)
    assert usable(g)
    for t in ("cafe", "bakery", "fast_food_restaurant"):
        assert not usable(g.model_copy(update={"raw": {"primaryType": t}}))


def test_usable_filters_by_typecode_category_and_name():
    assert usable(rest("ok"))
    assert not usable(rest("hotel", typecode="100103|050000"))  # 主分类是酒店
    assert not usable(rest("tea", name="霸王茶姬奶茶"))
    assert usable(rest("g", provider="google", category="restaurant", typecode=None))
    assert not usable(rest("g2", provider="google", category="attraction", typecode=None))


def test_every_meal_gets_a_distinct_restaurant():
    plan = _plan()
    shops = [rest(f"r{i}", rating=4.3 + i / 100) for i in range(12)] + breakfast_shops()
    provider = FakeNearby({1000: shops})
    meta = asyncio.run(insert_restaurants(plan, provider))
    picked = [r.poi_id for d in plan.days for r in d.restaurants.values()]
    n_meals = sum(len(d.meals) for d in plan.days)
    assert meta["filled"] == n_meals == len(picked) == len(set(picked))  # 一家不去两次
    first = plan.days[0].restaurants
    assert first["lunch"].poi_id == "r11"  # 评分最高的正餐先给第一顿正餐
    if "breakfast" in first:
        assert first["breakfast"].name.startswith("包子铺")  # 早饭是早餐店，不是正餐馆
    assert {c[2:] for c in provider.calls} == {("restaurant", 4.3)}


def test_widens_search_then_falls_back_to_placeholder():
    plan = _plan()
    provider = FakeNearby({2000: [rest("far", rating=4.1)]})
    meta = asyncio.run(insert_restaurants(plan, provider))
    assert meta["filled"] == meta["widened"] == 1  # 只有一家，用掉就没了
    assert sum(len(d.restaurants) for d in plan.days) == 1
    assert any((2000, "restaurant", 4.0) == c[1:] for c in provider.calls)


def test_provider_errors_keep_placeholders(monkeypatch):
    from app.graph import restaurants as rmod

    monkeypatch.setattr(rmod, "RETRY_DELAY_S", 0)
    plan = _plan()
    for err in (ProviderError("PROVIDER_TIMEOUT", "x", retriable=True), RuntimeError("boom")):
        meta = asyncio.run(insert_restaurants(plan, FakeNearby(error=err)))
        assert meta["filled"] == 0 and meta["failed_searches"] > 0
    assert all(not d.restaurants for d in plan.days)


def test_meal_rows_carry_the_restaurant():
    from app.graph.persist import meal_kind, plan_to_item_rows

    plan = _plan()
    asyncio.run(insert_restaurants(plan, FakeNearby({1000: [rest("chen", name="陈麻婆豆腐")]})))
    rows = [r for r in plan_to_item_rows(plan, "itin") if r["kind"] == "meal"]
    named = [r for r in rows if r["poi_id"] == "chen"]
    assert len(named) == 1
    row = named[0]
    assert row["title"].endswith(" · 陈麻婆豆腐") and meal_kind(row["title"]) in ("lunch", "dinner")
    assert row["lat"] and row["rating"] == 4.6 and "附近" in row["notes"]
    others = [r for r in rows if r["poi_id"] is None]
    assert all(r["title"] in ("午餐", "晚餐") for r in others)  # 没配上的保持占位
    assert len({tuple(sorted(r)) for r in plan_to_item_rows(plan, "x")}) == 1  # 批量插入 key 一致


def test_plan_dict_shows_restaurant_names():
    plan = _plan()
    asyncio.run(insert_restaurants(plan, FakeNearby({1000: [rest("chen", name="陈麻婆豆腐")]})))
    meals = [m for d in Plan.to_dict(plan)["days"] for m in d["meals"]]
    assert sum(m["restaurant"] == "陈麻婆豆腐" for m in meals) == 1


def test_food_preference_wins_when_ratings_are_close():
    plan = _plan()
    provider = FakeNearby(
        {
            1000: [
                rest("top", rating=4.8, name="精品川菜"),
                rest("hotpot", rating=4.5, name="老码头火锅"),
            ]
        }
    )
    meta = asyncio.run(insert_restaurants(plan, provider, prefer=["火锅"]))
    first_day = plan.days[0]
    assert first_day.restaurants[first_day.meals[0][0]].poi_id == "hotpot"  # 4.5×1.3 > 4.8
    assert meta["preferred"] == 1  # 只有一家火锅，用掉之后照常按评分


# ---- 10-25 eval 发现的排期问题（曼谷 / 三亚） ------------------------------------------


def hours(open_hhmm, close_hhmm):
    return {k: [[open_hhmm, close_hhmm]] for k in WEEKDAY_KEYS}


def test_never_waits_hours_for_a_place_to_open():
    """曼谷：周末市场平日 17:00 才开，12:54 就到了干等 4 小时。等太久的顺序不可行。"""
    night = sight("night-market", 90)
    night.opening_hours = hours("17:00", "22:30")
    assert nodes._simulate((sight("a", 90), night), ctx(), 0) is None
    # 固定时间的站（用户锁定 / 指定）不受这个限制
    pinned = {"night-market": (to_min("17:00"), to_min("18:30"))}
    assert nodes._simulate((sight("a", 90), night), ctx(), 0, pinned) is not None


def test_scheduler_swaps_in_another_place_instead_of_waiting():
    from app.graph.nodes import schedule_days

    night = sight("night-market", 90)
    night.opening_hours = hours("17:00", "22:30")
    c = ctx(pace="chill")  # 每天 2 个
    days = schedule_days([[sight("a", 90), night]], [sight("b", 90, lat=30.661)], c)
    assert [it.poi.poi_id for it in days[0].items] == ["a", "b"]  # 夜市换掉了
    assert "night-market" in days[0].dropped


def test_lunch_fills_the_gap_before_a_late_opening_place():
    """曼谷：考山路 14:00 才开，10:45 就到了。中间的空档该吃午饭，而不是漏掉。"""
    late = sight("late", 90)
    late.opening_hours = hours("12:45", "23:00")
    meals, items = meals_of([sight("a", 120), late])
    assert meals["lunch"] == (to_min("11:30"), to_min("12:30"))
    assert items[1].start_min == to_min("12:45")


def test_lunch_before_a_long_drive_that_would_skip_it():
    """三亚：10:52 出发、路上 2 小时，到了已经过了饭点。等到 11:00 先吃再走。"""
    far = sight("far", 90, lat=30.66 + 0.27)  # 约 30km，路上 1.6 小时
    meals, items = meals_of([sight("a", 90), far])
    assert meals["lunch"][0] == to_min("11:00")
    assert items[1].start_min > meals["lunch"][1]


def test_bubble_tea_chains_are_not_dinner():
    for name in ("CHAGEE霸王茶姬(海南三亚蜈支洲岛店)", "喜茶(太古里店)", "蜜雪冰城"):
        assert not usable(rest("x", typecode="050000", name=name)), name


def test_failed_search_is_retried_once(monkeypatch):
    """高德 QPS 限流时第一次搜索失败：重试一次拿到结果，饭点不再只剩「午餐」两个字。"""
    from app.graph import restaurants as rmod

    monkeypatch.setattr(rmod, "RETRY_DELAY_S", 0)
    plan = _plan()
    good = [rest(f"r{i}", rating=4.3 + i / 100) for i in range(12)] + breakfast_shops()

    class Flaky(FakeNearby):
        def __init__(self):
            super().__init__()
            self.seen: set = set()

        async def nearby(self, lat, lng, radius_m, category, min_rating):
            key = (round(lat, 4), round(lng, 4), radius_m)
            self.calls.append((round(lat, 3), radius_m, category, min_rating))
            if key not in self.seen:  # 每个新请求第一次都失败
                self.seen.add(key)
                raise ProviderError(
                    "PROVIDER_RATE_LIMITED", "CUQPS_HAS_EXCEEDED_THE_LIMIT", retriable=True
                )
            return (
                [p.model_copy(update={"lat": lat, "lng": lng}) for p in good]
                if radius_m == 1000
                else []
            )

    meta = asyncio.run(insert_restaurants(plan, Flaky()))
    assert meta["filled"] == sum(len(d.meals) for d in plan.days)
    assert meta["failed_searches"] == 0


def test_tries_the_next_stop_when_the_first_anchor_runs_out():
    """12-04 厦门 Day 2：高德只回最近 10 家，早饭用掉能用的那家后，午饭在同一站附近就没得选了。
    换成饭后一站附近再找，能拿到另一批餐厅。"""
    from app.graph.models import DayPlan, Plan, PlannedItem

    pois = {p.name: p for p in load_fixture("chengdu")[0]}
    a, b = pois["人民公园"], pois["武侯祠"]
    items = [
        PlannedItem(a, 0, 0, 10 * 60, 11 * 60, 0),
        PlannedItem(b, 0, 1, 13 * 60, 14 * 60, 20),
    ]
    # 早饭（没有饭前一站 → 锚人民公园）和午饭（饭前一站也是人民公园）锚在同一个地方
    day = DayPlan(
        0,
        date(2026, 10, 6),
        items,
        20,
        meals=[("breakfast", 8 * 60, 9 * 60), ("lunch", 11 * 60 + 15, 12 * 60 + 15)],
    )
    plan = Plan(ctx=chengdu_demo_ctx(date(2026, 10, 6)), days=[day])

    class OnePerPlace(FakeNearby):
        async def nearby(self, lat, lng, radius_m, category, min_rating):
            self.calls.append((round(lat, 3), radius_m, category, min_rating))
            # 不管半径多大，每个地方只有这一家（面馆：早饭、午饭都能吃）
            return [rest(f"r-{lat:.4f}", rating=4.5, name=f"面馆{lat:.4f}", lat=lat, lng=lng)]

    meta = asyncio.run(insert_restaurants(plan, OnePerPlace()))
    assert meta["filled"] == 2
    assert day.restaurants["breakfast"].poi_id == f"r-{a.lat:.4f}"
    assert day.restaurants["lunch"].poi_id == f"r-{b.lat:.4f}"  # 换到饭后一站武侯祠附近
