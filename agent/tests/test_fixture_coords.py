"""fixture 坐标是 GCJ-02，读出来必须已经转成 WGS-84（#56：不转的话地图上往东南偏约 370 米）。"""

import json

from app.graph.models import FIXTURES_DIR, load_fixture
from app.graph.nodes import haversine_km
from providers.geo import gcj02_to_wgs84


def test_fixture_pois_and_base_are_converted_to_wgs84():
    raw = json.loads((FIXTURES_DIR / "chengdu.json").read_text(encoding="utf-8"))
    assert raw["coord_system"] == "GCJ-02"
    pois, meta = load_fixture("chengdu")
    assert meta["coord_system"] == "WGS-84"

    for raw_p, p in zip(raw["pois"], pois, strict=True):
        assert (p.lat, p.lng) == gcj02_to_wgs84(raw_p["lat"], raw_p["lng"])
        shift_m = haversine_km(raw_p["lat"], raw_p["lng"], p.lat, p.lng) * 1000
        assert 200 < shift_m < 600  # 成都一带 GCJ-02 偏移几百米

    b, rb = meta["default_base"], raw["default_base"]
    assert (b["lat"], b["lng"]) == gcj02_to_wgs84(rb["lat"], rb["lng"])


def test_loading_twice_does_not_double_convert():
    a, _ = load_fixture("chengdu")
    b, _ = load_fixture("chengdu")
    assert [(p.lat, p.lng) for p in a] == [(p.lat, p.lng) for p in b]
