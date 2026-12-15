"""12-15：挑餐厅按这一顿来（早饭不配烤鱼、晚饭不配豆汁）、饮食忌口、营业时间、品牌去重、距离。

一条规则一个用例；生成 / 补位 / 换一家 / 对话加一顿 共用 meal_rules，所以这里测规则本身，
再各挑一条路径测「真的用上了」。
"""

import asyncio
from datetime import date

import pytest

from app.graph.hours import parse_amap_hours
from app.graph.meal_rules import (
    MealNeeds,
    brand_key,
    diet_ok,
    eligible,
    rank_restaurants,
    suitable_kinds,
)
from app.graph.models import DayPlan, Plan, PlannedItem, load_fixture
from app.graph.persist import nearest_stop, trip_to_ctx
from app.graph.pipeline import chengdu_demo_ctx
from app.graph.replan import _meal_order, meal_open
from app.graph.restaurants import insert_restaurants
from providers.models import POI as ProviderPOI

TUE = date(2026, 10, 6)


def shop(name, typecode="050100", type_text="", hours=None, rating=4.6, lat=30.66, lng=104.06,
         provider="amap", primary=None, poi_id=None):  # fmt: skip
    raw = (
        {"typecode": typecode, "type": type_text}
        if provider == "amap"
        else {"primaryType": primary}
    )
    return ProviderPOI(
        provider=provider,
        poi_id=poi_id or name,
        name=name,
        category="attraction" if provider == "amap" else "restaurant",
        lat=lat,
        lng=lng,
        rating=rating,
        review_count=200,
        opening_hours={"text": hours} if hours else None,
        raw=raw,
    )


def needs(kind, s, e, **kw):
    return MealNeeds(kind=kind, when=(TUE, s, e), **kw)


BREAKFAST = needs("breakfast", 8 * 60, 9 * 60)
LUNCH = needs("lunch", 12 * 60, 13 * 60)
DINNER = needs("dinner", 18 * 60, 19 * 60)


# ---- 营业时间：高德的文字 ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "mon", "sat"),
    [
        ("10:00-22:00", [["10:00", "22:00"]], [["10:00", "22:00"]]),
        ("周二至周日 9:00-17:00，周一闭馆", [], [["09:00", "17:00"]]),
        ("周二至周日 09:00-17:00", [], [["09:00", "17:00"]]),  # 没写周一 = 周一不开
        ("周二至周日 09:00-17:00（16:30停止入场，17:00闭馆）", [], [["09:00", "17:00"]]),
        ("周一至周五:10:00-22:00;周六,周日:09:30-22:00", [["10:00", "22:00"]], [["09:30", "22:00"]]),
        ("10:00-14:00 17:00-21:00", [["10:00", "14:00"], ["17:00", "21:00"]], [["10:00", "14:00"], ["17:00", "21:00"]]),
        ("18:00-次日02:00", [["18:00", "24:00"]], [["18:00", "24:00"]]),
        ("24小时营业", [["00:00", "24:00"]], [["00:00", "24:00"]]),
        ("周一全天闭馆；周二至周日 08:30-17:00", [], [["08:30", "17:00"]]),
        ("周三店休 11:00-21:00", [["11:00", "21:00"]], [["11:00", "21:00"]]),
        ("周一至周五 07:00-20:00 节假日 09:00-18:00", [["07:00", "20:00"]], [["09:00", "18:00"]]),
    ],
)  # fmt: skip
def test_amap_hours_text(text, mon, sat):
    out = parse_amap_hours(text)
    assert out["mon"] == mon and out["sat"] == sat


@pytest.mark.parametrize("text", ["", "暂无", "以实际为准", "周一闭馆"])
def test_amap_hours_unreadable_is_unknown_not_closed(text):
    assert parse_amap_hours(text) is None


# ---- 合不合这一顿 --------------------------------------------------------------------------


def test_breakfast_never_gets_grilled_fish_or_hotpot():
    """12-15 泉州：早饭配了烤鱼、烧烤。"""
    for name in ("江边烤鱼", "老码头火锅", "阿强烧烤", "精酿啤酒屋"):
        assert not eligible(shop(name), BREAKFAST), name


def test_breakfast_takes_breakfast_shops_even_if_amap_calls_them_fast_food():
    assert eligible(shop("老王包子铺", typecode="050300"), BREAKFAST)
    assert eligible(shop("潮汕砂锅粥"), BREAKFAST)
    assert not eligible(shop("老王包子铺", typecode="050300"), LUNCH)  # 快餐类只给早饭用


def test_breakfast_needs_a_signal_or_known_morning_hours():
    plain = shop("家常菜馆")  # 不像早餐店，也不知道几点开
    assert not eligible(plain, BREAKFAST)
    assert eligible(shop("家常菜馆", hours="07:00-21:00"), BREAKFAST)  # 写明了早上开
    assert not eligible(shop("家常菜馆", hours="11:00-21:00"), BREAKFAST)


def test_lunch_and_dinner_skip_breakfast_only_shops():
    """「谁晚饭喝豆汁儿啊」"""
    for kind in (LUNCH, DINNER):
        assert not eligible(shop("老北京豆汁店"), kind)
        assert not eligible(shop("永和早餐"), kind)
    assert eligible(shop("点都德早茶"), LUNCH)  # 早茶 中午还开
    assert not eligible(shop("点都德早茶"), DINNER)


def test_bars_only_for_dinner():
    """12-04 厦门 Day 1 午饭配的是精酿啤酒吧。"""
    bar = shop("活啤镇精酿啤酒(斗西店)")
    assert not eligible(bar, BREAKFAST)
    assert not eligible(bar, LUNCH)
    assert eligible(bar, DINNER)


def test_google_breakfast_can_be_a_cafe_but_lunch_cannot():
    cafe = shop("Blue Bottle", provider="google", primary="cafe")
    assert eligible(cafe, BREAKFAST)
    assert not eligible(cafe, LUNCH)
    pub = shop("The Old Pub", provider="google", primary="pub")
    assert not eligible(pub, LUNCH) and eligible(pub, DINNER)


def test_suitable_kinds_for_adding_from_rankings():
    assert suitable_kinds(shop("阿强烧烤")) == ["lunch", "dinner"]
    assert suitable_kinds(shop("老王包子铺", typecode="050300")) == ["breakfast"]
    assert suitable_kinds(shop("老北京豆汁店")) == ["breakfast"]


# ---- 营业时间 ------------------------------------------------------------------------------


def test_known_hours_must_cover_the_meal():
    assert not eligible(shop("晚市", hours="17:00-22:00"), LUNCH)
    assert eligible(shop("晚市", hours="17:00-22:00"), DINNER)
    assert not eligible(shop("周二休", hours="周二店休 10:00-22:00"), LUNCH)  # 2026-10-06 是周二


def test_late_dinner_with_unknown_hours_is_allowed():
    """之前未知营业时间按 09:00-21:00 算，20:30 的晚饭永远补不上。"""
    ctx = chengdu_demo_ctx(TUE)
    unknown = shop("家常菜")
    from app.graph.candidates import to_agent_poi

    p = to_agent_poi(unknown, ["restaurant"])
    assert meal_open(p, ctx, 0, 20 * 60 + 30, 21 * 60 + 30)
    closes_9 = to_agent_poi(shop("早关门", hours="10:00-21:00"), ["restaurant"])
    assert not meal_open(closes_9, ctx, 0, 20 * 60 + 30, 21 * 60 + 30)


# ---- 饮食忌口 ------------------------------------------------------------------------------


def test_diet_rules():
    assert not diet_ok(shop("蜀大侠", type_text="餐饮服务;中餐厅;四川菜(川菜)"), ["no_spicy"])
    assert not diet_ok(shop("小龙坎火锅"), ["no_spicy"])
    assert diet_ok(shop("广州酒家"), ["no_spicy"])
    assert not diet_ok(shop("渔港海鲜酒楼"), ["no_seafood"])
    assert not diet_ok(shop("全聚德烤鸭"), ["vegetarian"])
    assert diet_ok(shop("功德林素菜馆"), ["vegetarian"])
    assert not diet_ok(shop("马子禄牛肉面"), ["halal"])  # 没写清真就不算
    assert diet_ok(shop("马子禄清真牛肉面"), ["halal"])
    assert not diet_ok(shop("花生酱拌面"), ["other:花生"])
    assert diet_ok(shop("花生酱拌面"), [])


def test_vegetarian_prefers_vegetarian_places():
    veg = shop("素心斋", rating=4.4)
    plain = shop("江南小馆", rating=4.7)
    ranked = rank_restaurants([plain, veg], needs("lunch", 720, 780, diet=("vegetarian",)))
    assert ranked[0].name == "素心斋"


def test_halal_trip_keeps_placeholders_rather_than_guessing():
    pois, _ = load_fixture("chengdu")
    ctx = chengdu_demo_ctx(TUE)
    ctx.diet = ["halal"]
    plan = _one_day_plan(ctx, pois)

    class Nearby:
        async def nearby(self, lat, lng, radius_m, category, min_rating):
            return [
                shop(f"川菜馆{lat:.4f}-{i}", lat=lat, lng=lng, poi_id=f"c{lat:.4f}{i}")
                for i in range(3)
            ]

    meta = asyncio.run(insert_restaurants(plan, Nearby()))
    assert meta["filled"] == 0  # 宁可空着，不配一家不清真的


def test_trip_to_ctx_reads_diet_from_profile():
    from tests.test_meal_pace import TRIP

    ctx = trip_to_ctx(TRIP, {"diet": ["no_spicy", "other:花生", "", None]})
    assert ctx.diet == ["no_spicy", "other:花生"]
    assert trip_to_ctx(TRIP, None).diet == []


# ---- 品牌、距离、口味 ----------------------------------------------------------------------


def test_same_brand_counts_once():
    assert brand_key("四里沙茶面(故宫店)") == brand_key("四里沙茶面（中山路店）")
    a = shop("四里沙茶面(故宫店)", poi_id="a")
    b = shop("四里沙茶面(中山路店)", poi_id="b")
    assert len(rank_restaurants([a, b], LUNCH)) == 1
    assert (
        rank_restaurants([b], needs("lunch", 720, 780, used_brands=frozenset({brand_key(a.name)})))
        == []
    )


def test_restaurant_must_be_near_the_stops_around_the_meal():
    near_stop = (30.66, 104.06)
    close = shop("近", lat=30.67, lng=104.06)  # 约 1.1 km
    far = shop("远", lat=30.70, lng=104.06)  # 约 4.4 km
    n = needs("lunch", 720, 780, near=(near_stop,))
    assert eligible(close, n) and not eligible(far, n)


def test_same_cuisine_twice_a_day_is_discouraged():
    hotpot = shop("火锅A", typecode="050117", rating=4.7)
    sichuan = shop("川菜B", typecode="050102", rating=4.6)
    n = needs("dinner", 1080, 1140, same_day_cuisines=frozenset({"050117"}))
    assert rank_restaurants([hotpot, sichuan], n)[0].name == "川菜B"


# ---- 路径上真的用上了 ----------------------------------------------------------------------


def _one_day_plan(ctx, pois):
    by = {p.name: p for p in pois}
    a, b = by["人民公园"], by["武侯祠"]
    items = [PlannedItem(a, 0, 0, 10 * 60, 11 * 60, 0), PlannedItem(b, 0, 1, 13 * 60, 14 * 60, 20)]
    meals = [("breakfast", 8 * 60, 9 * 60), ("lunch", 11 * 60 + 15, 12 * 60 + 15)]
    return Plan(ctx=ctx, days=[DayPlan(0, TUE, items, 20, meals=meals)])


def test_generation_gives_breakfast_a_breakfast_shop_and_lunch_a_real_meal():
    pois, _ = load_fixture("chengdu")
    plan = _one_day_plan(chengdu_demo_ctx(TUE), pois)

    class Nearby:
        async def nearby(self, lat, lng, radius_m, category, min_rating):
            k = f"{lat:.4f}"
            return [
                shop(f"江边烤鱼{k}", rating=4.9, lat=lat, lng=lng),  # 评分最高，但不是早饭
                shop(f"钟水饺{k}", rating=4.5, lat=lat, lng=lng),
                shop(f"老王包子铺{k}", typecode="050300", rating=4.2, lat=lat, lng=lng),
            ]

    asyncio.run(insert_restaurants(plan, Nearby()))
    got = plan.days[0].restaurants
    assert got["breakfast"].name.startswith("老王包子铺")
    assert got["lunch"].name.startswith("江边烤鱼")


def test_adding_a_bbq_from_rankings_goes_to_lunch_or_dinner_not_breakfast():
    from app.graph.candidates import to_agent_poi

    pois, _ = load_fixture("chengdu")
    items = [PlannedItem(pois[0], 0, 0, 10 * 60, 11 * 60, 0)]
    slots = {
        "breakfast": (8 * 60, 9 * 60),
        "lunch": (12 * 60, 13 * 60),
        "dinner": (18 * 60, 19 * 60),
    }
    by_kind = {"lunch": {"poi_id": "x"}, "dinner": {"poi_id": "y"}}  # 只有早饭还空着
    bbq = to_agent_poi(shop("阿强烧烤"), ["restaurant"])
    assert _meal_order(slots, by_kind, items, bbq)[0] != "breakfast"
    buns = to_agent_poi(shop("老王包子铺", typecode="050300"), ["restaurant"])
    assert _meal_order(slots, by_kind, items, buns)[0] == "breakfast"


def test_note_names_the_stop_the_restaurant_is_actually_near():
    pois, _ = load_fixture("chengdu")
    plan = _one_day_plan(chengdu_demo_ctx(TUE), pois)
    day = plan.days[0]
    b = day.items[1].poi  # 武侯祠（饭后一站）
    from app.graph.candidates import to_agent_poi

    r = to_agent_poi(shop("武侯祠旁边的店", lat=b.lat + 0.001, lng=b.lng), ["restaurant"])
    assert nearest_stop(day, 11 * 60 + 15, 12 * 60 + 15, r) == b.name
