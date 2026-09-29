from providers.amap import AmapPOIProvider
from providers.factory import poi_provider_for
from providers.google import GooglePlacesProvider


def test_cn_routes_to_amap():
    assert isinstance(poi_provider_for("CN"), AmapPOIProvider)


def test_non_cn_routes_to_google():
    assert isinstance(poi_provider_for("FR"), GooglePlacesProvider)
    assert isinstance(poi_provider_for("JP"), GooglePlacesProvider)
