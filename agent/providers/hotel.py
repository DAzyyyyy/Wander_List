"""HotelProvider 实现，见 docs/design/backend/providers.md 的 Amadeus 降级说明与
docs/implementation_plans/phase-4-price-compare.md 的 Task 4.2。

跟 flight.py 一样的策略：Amadeus 自助门户已关停，Booking Affiliate 假设申请不下来
（跟携程联盟一个道理，比赛周期内走不完审核），国内和海外都不接真实报价 API：
- 国内：price_cents 返回 None，deep_link 去携程酒店搜索页
- 海外：demo 城市给几条手写固定假报价，deep_link 指向 Booking.com 搜索结果页
  ——Booking 的 App URL scheme 格式没有真机核实过，答辩前如果要演示跳转得先验证

Task 4.2 要求额外返回 lat/lng/rating/distance_to_center_m（选定酒店后要回写
trips.base_*，是行程 route 的起点），这几个字段放进 Quote.detail，跟 flight.py 的
carrier/depart 一个做法；Task 4.3 的 /api/search/hotels 端点负责摊平成
openapi.yaml 的 HotelQuote 形状。

来不及申请酒店真实 API（Tracy 2026-11 决定），**国内也补了一个演示城市（西安）的
固定假数据**，跟 flight.py 的 `_DOMESTIC_FIXED_QUOTES` 同一个道理，只是测试/演示用，
没在表里的国内城市仍然走原来的"只给携程链接"兜底。
"""

from datetime import date

from providers.models import Quote

# 和 iata.py 的国内城市表对齐，酒店搜索用的是城市名不是机场码，这里单独维护一份短的。
_DOMESTIC_CITIES: set[str] = {
    "北京", "上海", "广州", "深圳", "成都", "杭州", "西安", "重庆", "武汉", "南京",
    "厦门", "青岛", "三亚", "昆明", "长沙", "天津", "郑州", "济南", "沈阳", "大连",
    "哈尔滨", "长春", "太原", "石家庄", "合肥", "南昌", "福州", "南宁", "贵阳",
    "兰州", "乌鲁木齐", "呼和浩特", "银川", "西宁", "拉萨", "海口", "桂林",
    "珠海", "宁波", "无锡", "烟台", "香港", "台北",
}

# 回归测试用的演示城市，固定假报价。见文件头注释：来不及申请真实 API 之后的决定。
_DOMESTIC_FIXED_QUOTES: dict[str, list[dict]] = {
    "西安": [
        {
            "title": "西安钟楼饭店",
            "price_cents": 45000,
            "lat": 34.2611,
            "lng": 108.9437,
            "rating": 4.4,
            "distance_to_center_m": 300,
        },
        {
            "title": "西安大唐芙蓉园皇冠假日酒店",
            "price_cents": 68000,
            "lat": 34.2258,
            "lng": 109.0056,
            "rating": 4.6,
            "distance_to_center_m": 4500,
        },
    ],
}

# demo 用的固定假数据，只覆盖几个常见目的地。真实场景应该接 Booking Affiliate /
# Amadeus Hotel 之类的真实报价源，现在申请不下来，先硬编码占位。
_OVERSEAS_FIXED_QUOTES: dict[str, list[dict]] = {
    "New York": [
        {
            "title": "The Pod Times Square",
            "price_cents": 180000,
            "lat": 40.7590,
            "lng": -73.9845,
            "rating": 4.2,
            "distance_to_center_m": 500,
        },
        {
            "title": "Hilton Garden Inn New York/Central Park South-Midtown West",
            "price_cents": 260000,
            "lat": 40.7659,
            "lng": -73.9822,
            "rating": 4.5,
            "distance_to_center_m": 900,
        },
    ],
    "Tokyo": [
        {
            "title": "Shinjuku Granbell Hotel",
            "price_cents": 68000,
            "lat": 35.6938,
            "lng": 139.7034,
            "rating": 4.3,
            "distance_to_center_m": 800,
        },
        {
            "title": "Park Hotel Tokyo",
            "price_cents": 95000,
            "lat": 35.6657,
            "lng": 139.7580,
            "rating": 4.5,
            "distance_to_center_m": 1200,
        },
    ],
    "Paris": [
        {
            "title": "Hotel Bassano",
            "price_cents": 120000,
            "lat": 48.8698,
            "lng": 2.2975,
            "rating": 4.4,
            "distance_to_center_m": 600,
        },
    ],
}


def _ctrip_hotel_deep_link(
    city: str, checkin: date, checkout: date, pax: int, pref: str
) -> tuple[str, str]:
    # 携程联盟 API 假设拿不到（见 providers.md），这个 scheme 参数名没有真机联调过。
    query = (
        f"city={city}&checkin={checkin.isoformat()}&checkout={checkout.isoformat()}"
        f"&adult={pax}&roomType={pref}"
    )
    web_fallback = (
        f"https://hotels.ctrip.com/hotels/list?city={city}"
        f"&checkin={checkin.isoformat()}&checkout={checkout.isoformat()}"
    )
    return f"ctrip://wireless/hotel_list?{query}", web_fallback


def _booking_search_url(city: str, checkin: date, checkout: date, pax: int) -> str:
    return (
        "https://www.booking.com/searchresults.html?"
        f"ss={city}&checkin={checkin.isoformat()}&checkout={checkout.isoformat()}&group_adults={pax}"
    )


class DeepLinkHotelProvider:
    async def search(
        self, city: str, checkin: date, checkout: date, pax: int, pref: str
    ) -> list[Quote]:
        if city in _DOMESTIC_CITIES:
            deep_link, web_fallback = _ctrip_hotel_deep_link(city, checkin, checkout, pax, pref)
            fixed = _DOMESTIC_FIXED_QUOTES.get(city, [])
            if not fixed:
                return [
                    Quote(
                        provider="ctrip",
                        kind="hotel",
                        title=f"{city} 酒店，去携程查看",
                        price_cents=None,
                        currency="CNY",
                        detail={"city": city},
                        deep_link=deep_link,
                        web_fallback=web_fallback,
                    )
                ]
            return [
                Quote(
                    provider="ctrip",
                    kind="hotel",
                    title=q["title"],
                    price_cents=q["price_cents"],
                    currency="CNY",
                    detail={
                        "city": city,
                        "lat": q["lat"],
                        "lng": q["lng"],
                        "rating": q["rating"],
                        "distance_to_center_m": q["distance_to_center_m"],
                    },
                    deep_link=deep_link,
                    web_fallback=web_fallback,
                )
                for q in fixed
            ]

        search_url = _booking_search_url(city, checkin, checkout, pax)
        fixed = _OVERSEAS_FIXED_QUOTES.get(city, [])
        if not fixed:
            # 没准备这个城市的假数据，退回和国内一样的"只给搜索链接"策略
            return [
                Quote(
                    provider="booking",
                    kind="hotel",
                    title=f"{city} 酒店，去 Booking.com 查看",
                    price_cents=None,
                    currency="CNY",
                    detail={"city": city},
                    deep_link=search_url,
                    web_fallback=search_url,
                )
            ]
        return [
            Quote(
                provider="booking",
                kind="hotel",
                title=q["title"],
                price_cents=q["price_cents"],
                currency="CNY",
                detail={
                    "city": city,
                    "lat": q["lat"],
                    "lng": q["lng"],
                    "rating": q["rating"],
                    "distance_to_center_m": q["distance_to_center_m"],
                },
                deep_link=search_url,
                web_fallback=search_url,
            )
            for q in fixed
        ]
