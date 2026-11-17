from providers.iata import city_to_iata, is_domestic_iata, search_airports


def test_domestic_city_lookup():
    assert city_to_iata("成都") == "CTU"
    assert city_to_iata("北京") == "PEK"


def test_overseas_city_lookup_cn_and_en():
    assert city_to_iata("东京") == "NRT"
    assert city_to_iata("Tokyo") == "NRT"


def test_domestic_city_lookup_in_english():
    assert city_to_iata("Beijing") == "PEK"
    assert city_to_iata("Shanghai") == "PVG"


def test_unknown_city_returns_none():
    assert city_to_iata("不存在的地方") is None


def test_strips_whitespace():
    assert city_to_iata(" 成都 ") == "CTU"


def test_is_domestic_iata():
    assert is_domestic_iata("CTU") is True
    assert is_domestic_iata("ctu") is True  # 大小写不敏感
    assert is_domestic_iata("NRT") is False
    assert is_domestic_iata("XXX") is False  # 不在表里的，不当国内处理


def test_search_airports_multi_airport_city_returns_all_of_them():
    # 纽约有 3 个机场，模糊搜地名要把 3 个都给出来，不能只给默认那一个
    results = search_airports("纽约")
    codes = {r["code"] for r in results}
    assert codes == {"JFK", "EWR", "LGA"}
    assert all(r["city"] == "纽约" and r["city_en"] == "New York" for r in results)


def test_search_airports_english_substring_matches_city():
    results = search_airports("new york")
    assert {r["code"] for r in results} == {"JFK", "EWR", "LGA"}


def test_search_airports_single_airport_city():
    results = search_airports("成都")
    assert results == [{"code": "CTU", "city": "成都", "city_en": "Chengdu", "domestic": True}]


def test_search_airports_domestic_english_returns_all_city_airports():
    results = search_airports("Beijing")
    assert {r["code"] for r in results} == {"PEK", "PKX"}
    assert all(r["domestic"] is True for r in results)


def test_search_airports_matches_by_code():
    results = search_airports("jfk")
    assert len(results) == 1
    assert results[0]["code"] == "JFK"
    assert results[0]["domestic"] is False


def test_search_airports_by_sibling_code_does_not_pull_in_whole_city():
    # 直接搜某个非默认机场的码（纽瓦克不是纽约的默认机场），应该只给这一个，不是整个纽约
    results = search_airports("ewr")
    assert results == [{"code": "EWR", "city": "纽约", "city_en": "New York", "domestic": False}]


def test_search_airports_empty_query_returns_nothing():
    assert search_airports("") == []
    assert search_airports("   ") == []


def test_search_airports_unknown_query_returns_nothing():
    assert search_airports("不存在的地方") == []
