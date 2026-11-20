"""HotelProvider 实现，见 docs/design/backend/providers.md 的 Amadeus 降级说明与
docs/implementation_plans/phase-4-price-compare.md 的 Task 4.2。

跟 flight.py 一样：国内外没有可验证报价时都只返回第三方酒店搜索入口，
``price_cents=None``，不再返回固定演示价格。Travelpayouts/Hotellook 酒店 API 已关闭，
因此用户在第三方确认总住宿费用后手动写入预算。

Task 4.2 要求额外返回 lat/lng/rating/distance_to_center_m（选定酒店后要回写
trips.base_*，是行程 route 的起点），这几个字段放进 Quote.detail，跟 flight.py 的
carrier/depart 一个做法；Task 4.3 的 /api/search/hotels 端点负责摊平成
openapi.yaml 的 HotelQuote 形状。

没有真实酒店 API 时只返回第三方搜索入口，不展示固定演示价格。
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

        search_url = _booking_search_url(city, checkin, checkout, pax)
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
