"""Task 2.10 estimate_budget：四段金额、人数 / 偏好 / 国家 / 币种、最低预算。"""

from datetime import date

import pytest

from app.graph import budget as b
from app.graph.models import load_fixture
from app.graph.pipeline import chengdu_demo_ctx, plan_itinerary


@pytest.fixture(scope="module")
def plan():
    pois, _ = load_fixture("chengdu")
    return plan_itinerary(chengdu_demo_ctx(date(2026, 10, 6)), pois)


def trip(**kw):
    return {
        "market": "domestic",
        "party_size": 2,
        "lodging_pref": "hotel",
        "currency": "CNY",
        "start_date": "2026-10-06",
        "end_date": "2026-10-08",
        **kw,
    }


def test_four_segments_add_up_and_match_ios_keys(plan):
    est = b.estimate_budget(plan, trip())
    assert set(est.breakdown()) == {"transport", "lodging", "tickets", "food"}  # A 的 estimate.ts
    assert est.total == sum(est.breakdown().values())
    assert est.per_person == est.total // 2
    assert all(isinstance(v, int) and v > 0 for v in est.breakdown().values())


def test_lodging_is_nights_times_rooms_times_rate(plan):
    est = b.estimate_budget(plan, trip(party_size=3, lodging_pref="bnb"))
    nights, rooms = len(plan.days) - 1, 2  # 3 人 2 间
    assert est.lodging == nights * rooms * b.LODGING_ROOM_NIGHT["CN"]["bnb"]


def test_food_counts_actual_meals(plan):
    meals = sum(len(d.meals) for d in plan.days)
    est = b.estimate_budget(plan, trip(party_size=1))
    lunch, dinner = b.MEAL_PER_PERSON["CN"]["lunch"], b.MEAL_PER_PERSON["CN"]["dinner"]
    assert lunch * meals <= est.food <= dinner * meals


def test_tickets_use_provider_price_else_default(plan):
    paid = [
        it.poi
        for d in plan.days
        for it in d.items
        if it.poi.needs_ticket or it.poi.ticket_price_cents
    ]
    assert paid  # fixture 里有收费景点
    expected = sum(
        (p.ticket_price_cents or b.TICKET_PER_PERSON["CN"]) * 2
        for p in paid
        if p.ticket_price_cents or p.needs_ticket
    )
    assert b.estimate_budget(plan, trip()).tickets == expected


def test_more_people_cost_more_but_less_per_person(plan):
    two = b.estimate_budget(plan, trip(party_size=2))
    four = b.estimate_budget(plan, trip(party_size=4))
    assert four.total > two.total and four.per_person <= two.per_person  # 打车、房间可以分摊


def test_overseas_rates_and_currency_conversion(plan):
    cny = b.estimate_budget(plan, trip(market="overseas", destination_country="JP"))
    jpy = b.estimate_budget(plan, trip(market="overseas", destination_country="JP", currency="JPY"))
    assert cny.lodging == 2 * 1 * b.LODGING_ROOM_NIGHT["JP"]["hotel"]
    assert jpy.currency == "JPY" and jpy.lodging == round(cny.lodging * b.CNY_TO["JPY"])
    other = b.estimate_budget(plan, trip(market="overseas", destination_country="FR"))
    assert other.lodging == 2 * b.LODGING_ROOM_NIGHT["*"]["hotel"]  # 没有单独价位的国家用默认


def test_min_budget_is_below_any_real_estimate(plan):
    for party, pref in [(1, "hostel"), (2, "hotel"), (4, "any")]:
        t = trip(party_size=party, lodging_pref=pref)
        assert 0 < b.min_budget_cents(t) < b.estimate_budget(plan, t).total


def test_budget_check(plan):
    est = b.estimate_budget(plan, trip())
    assert b.budget_check(est, trip()) == {"budget_cents": None}
    tight = b.budget_check(est, trip(budget_cents=est.total // 2))
    assert tight["over_budget"] is True and tight["over_ratio"] == pytest.approx(2, rel=0.01)
    assert b.budget_check(est, trip(budget_cents=est.total))["over_budget"] is False


def test_user_confirmed_intercity_transport_is_added(plan):
    base = b.estimate_budget(plan, trip())
    with_train = b.estimate_budget(plan, trip(intercity_transport_cents=221_200))

    assert with_train.transport == base.transport + 221_200
    assert with_train.total == base.total + 221_200
