"""parse_amap_hours：高德营业时间文本解析。一条规则一个用例，覆盖 hours.py 文档字符串里列的每一类写法。"""

from app.graph.hours import parse_amap_hours

ALL_DAYS_OPEN = {"mon", "tue", "wed", "thu", "fri", "sat", "sun"}


def test_none_or_blank_text_is_unknown():
    assert parse_amap_hours(None) is None
    assert parse_amap_hours("") is None
    assert parse_amap_hours("   ") is None


def test_unrecognizable_text_is_unknown_not_closed():
    # 认不出就当未知（返回 None，上层用默认开放窗口），不能当成全天闭馆
    assert parse_amap_hours("具体时间请致电咨询") is None


def test_plain_time_range_applies_to_every_day():
    result = parse_amap_hours("10:00-22:00")
    assert set(result.keys()) == ALL_DAYS_OPEN
    for day in ALL_DAYS_OPEN:
        assert result[day] == [["10:00", "22:00"]]


def test_fullwidth_dash_separator():
    result = parse_amap_hours("09:00～17:30")
    assert result["mon"] == [["09:00", "17:30"]]
    assert result["sun"] == [["09:00", "17:30"]]


def test_two_separate_spans_stay_distinct_when_not_overlapping():
    result = parse_amap_hours("10:00-14:00 17:00-21:00")
    assert result["mon"] == [["10:00", "14:00"], ["17:00", "21:00"]]


def test_day_range_covers_every_listed_day():
    result = parse_amap_hours("周一至周日 09:00-17:00")
    for day in ALL_DAYS_OPEN:
        assert result[day] == [["09:00", "17:00"]]


def test_days_not_mentioned_are_closed_even_without_explicit_closed_keyword():
    # 文档字符串明确的行为：「周二至周日 …」等价于「周一闭馆」，不需要显式写"闭馆"
    result = parse_amap_hours("周二至周日 9:00-17:00")
    assert result["mon"] == []
    for day in ("tue", "wed", "thu", "fri", "sat", "sun"):
        assert result[day] == [["09:00", "17:00"]]


def test_explicit_closed_day_after_day_token():
    result = parse_amap_hours("周二至周日 9:00-17:00，周一闭馆")
    assert result["mon"] == []
    assert result["tue"] == [["09:00", "17:00"]]
    assert result["sun"] == [["09:00", "17:00"]]


def test_semicolon_separated_weekday_and_weekend_hours():
    result = parse_amap_hours("周一至周五:10:00-22:00;周六,周日:09:30-22:00")
    for day in ("mon", "tue", "wed", "thu", "fri"):
        assert result[day] == [["10:00", "22:00"]]
    assert result["sat"] == [["09:30", "22:00"]]
    assert result["sun"] == [["09:30", "22:00"]]


def test_every_day_keyword_with_time():
    result = parse_amap_hours("每天 10:00-22:00")
    for day in ALL_DAYS_OPEN:
        assert result[day] == [["10:00", "22:00"]]


def test_all_day_keyword_without_explicit_time():
    result = parse_amap_hours("全天开放")
    for day in ALL_DAYS_OPEN:
        assert result[day] == [["00:00", "24:00"]]


def test_24_hour_keyword():
    result = parse_amap_hours("24小时营业")
    for day in ALL_DAYS_OPEN:
        assert result[day] == [["00:00", "24:00"]]


def test_weekend_keyword_with_time():
    result = parse_amap_hours("周末 10:00-18:00")
    assert result["sat"] == [["10:00", "18:00"]]
    assert result["sun"] == [["10:00", "18:00"]]


def test_workday_keyword_with_time():
    result = parse_amap_hours("工作日 09:00-17:00")
    for day in ("mon", "tue", "wed", "thu", "fri"):
        assert result[day] == [["09:00", "17:00"]]


def test_cross_midnight_with_explicit_marker_closes_at_24_00():
    result = parse_amap_hours("18:00-次日02:00")
    for day in ALL_DAYS_OPEN:
        assert result[day] == [["18:00", "24:00"]]


def test_cross_midnight_inferred_from_end_before_start():
    # 没写"次日"，但结束时间比开始时间早，一样当跨午夜处理，排到当天 24:00
    result = parse_amap_hours("18:00-02:00")
    for day in ALL_DAYS_OPEN:
        assert result[day] == [["18:00", "24:00"]]


def test_holiday_hours_fill_in_days_with_no_other_spans():
    result = parse_amap_hours("周一至周五 09:00-17:00 节假日 09:00-21:00")
    for day in ("mon", "tue", "wed", "thu", "fri"):
        assert result[day] == [["09:00", "17:00"]]
    assert result["sat"] == [["09:00", "21:00"]]
    assert result["sun"] == [["09:00", "21:00"]]


def test_invalid_hour_or_minute_value_is_unknown():
    assert parse_amap_hours("25:00-26:00") is None
    assert parse_amap_hours("10:70-12:00") is None
