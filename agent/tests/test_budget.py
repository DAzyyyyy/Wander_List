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
    parts = est.breakdown()
    assert {"transport", "lodging", "tickets", "food"} <= set(parts)
    assert parts["lodging"] is None and parts["intercity_transport"] is None
    assert parts["complete"] is False
    assert est.total == sum(parts[key] or 0 for key in ("transport", "lodging", "tickets", "food"))
    assert est.per_person == est.total // 2


def test_lodging_is_only_counted_after_user_confirmation(plan):
    unknown = b.estimate_budget(plan, trip(party_size=3, lodging_pref="bnb"))
    confirmed = b.estimate_budget(
        plan,
        trip(party_size=3, lodging_pref="bnb", lodging_budget_cents=188_000,
             lodging_budget_source="manual"),
    )
    assert unknown.lodging is None
    assert confirmed.lodging == 188_000
    assert confirmed.lodging_source == "manual"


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
    assert cny.lodging is None and jpy.lodging is None
    assert jpy.currency == "JPY"
    assert jpy.food == round(cny.food * b.CNY_TO["JPY"])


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
    with_train = b.estimate_budget(
        plan,
        trip(intercity_transport_cents=221_200, intercity_transport_source="manual"),
    )

    assert with_train.transport == base.transport + 221_200
    assert with_train.total == base.total + 221_200
    assert with_train.intercity_transport_source == "manual"
