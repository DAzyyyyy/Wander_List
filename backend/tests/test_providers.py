from providers import POI, LatLng, Quote, Route, RouteLeg


def test_poi_minimal_fields():
    poi = POI(
        provider="amap",
        poi_id="B0FFH00001",
        name="宽窄巷子",
        category="attraction",
        lat=30.6704,
        lng=104.0556,
    )
    assert poi.rating is None
    assert poi.raw == {}
    assert poi.needs_reservation is False


def test_poi_full_fields():
    poi = POI(
        provider="google",
        poi_id="ChIJ123",
        name="Tokyo Tower",
        name_en="Tokyo Tower",
        category="attraction",
        lat=35.6586,
        lng=139.7454,
        rating=4.6,
        review_count=12000,
        opening_hours={"mon": [["09:00", "23:00"]]},
        ticket_price_cents=120000,
        needs_reservation=False,
        needs_ticket=True,
        avg_duration_min=90,
        photo_url="https://example.com/photo.jpg",
        deep_link="https://example.com/tokyo-tower",
        raw={"source": "places:searchText"},
    )
    assert poi.category == "attraction"
    assert poi.raw["source"] == "places:searchText"


def test_quote_without_real_price():
    # 携程/去哪儿联盟拿不到审核时的降级：price_cents 为 None，deep_link 兜底
    quote = Quote(
        provider="ctrip",
        kind="hotel",
        title="去携程查看",
        currency="CNY",
        deep_link="ctrip://search?city=成都",
        web_fallback="https://www.ctrip.com/search?city=成都",
    )
    assert quote.price_cents is None


def test_route_with_legs():
    route = Route(
        provider="amap",
        mode="walking",
        legs=[RouteLeg(distance_m=500, duration_s=420)],
        total_distance_m=500,
        total_duration_s=420,
    )
    assert route.legs[0].distance_m == 500
    LatLng(lat=30.67, lng=104.06)  # 构造不报错即可
