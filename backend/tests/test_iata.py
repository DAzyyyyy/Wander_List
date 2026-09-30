from providers.iata import city_to_iata, is_domestic_iata


def test_domestic_city_lookup():
    assert city_to_iata("成都") == "CTU"
    assert city_to_iata("北京") == "PEK"


def test_overseas_city_lookup_cn_and_en():
    assert city_to_iata("东京") == "NRT"
    assert city_to_iata("Tokyo") == "NRT"


def test_unknown_city_returns_none():
    assert city_to_iata("不存在的地方") is None


def test_strips_whitespace():
    assert city_to_iata(" 成都 ") == "CTU"


def test_is_domestic_iata():
    assert is_domestic_iata("CTU") is True
    assert is_domestic_iata("ctu") is True  # 大小写不敏感
    assert is_domestic_iata("NRT") is False
    assert is_domestic_iata("XXX") is False  # 不在表里的，不当国内处理
