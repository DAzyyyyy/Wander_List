"""城市名 → IATA 三字码，见 phase-4-price-compare.md Task 4.1。

只覆盖比赛用得上的常见目的地（国内枢纽 + demo 里会提到的海外城市），不是完整数据库。
查不到就返回 None，调用方（Task 4.3 的 search 接口）应该原样把城市名当 IATA 码试一次，
或者提示用户换个写法——不是系统错误，不用抛异常。
"""

_DOMESTIC_CITY_TO_IATA: dict[str, str] = {
    "北京": "PEK",
    "上海": "PVG",
    "广州": "CAN",
    "深圳": "SZX",
    "成都": "CTU",
    "杭州": "HGH",
    "西安": "XIY",
    "重庆": "CKG",
    "武汉": "WUH",
    "南京": "NKG",
    "厦门": "XMN",
    "青岛": "TAO",
    "三亚": "SYX",
    "昆明": "KMG",
    "长沙": "CSX",
    "天津": "TSN",
    "郑州": "CGO",
    "济南": "TNA",
    "沈阳": "SHE",
    "大连": "DLC",
    "哈尔滨": "HRB",
    "长春": "CGQ",
    "太原": "TYN",
    "石家庄": "SJW",
    "合肥": "HFE",
    "南昌": "KHN",
    "福州": "FOC",
    "南宁": "NNG",
    "贵阳": "KWE",
    "兰州": "LHW",
    "乌鲁木齐": "URC",
    "呼和浩特": "HET",
    "银川": "INC",
    "西宁": "XNN",
    "拉萨": "LXA",
    "海口": "HAK",
    "桂林": "KWL",
    "珠海": "ZUH",
    "宁波": "NGB",
    "无锡": "WUX",
    "烟台": "YNT",
    "香港": "HKG",
    "台北": "TPE",
}

# demo 里会提到的海外城市，中英文名都收，方便前端不管传哪种都能查到
_OVERSEAS_CITY_TO_IATA: dict[str, str] = {
    "东京": "NRT",
    "大阪": "KIX",
    "首尔": "ICN",
    "巴黎": "CDG",
    "伦敦": "LHR",
    "纽约": "JFK",
    "洛杉矶": "LAX",
    "新加坡": "SIN",
    "曼谷": "BKK",
    "悉尼": "SYD",
    "Tokyo": "NRT",
    "Osaka": "KIX",
    "Seoul": "ICN",
    "Paris": "CDG",
    "London": "LHR",
    "New York": "JFK",
    "Los Angeles": "LAX",
    "Singapore": "SIN",
    "Bangkok": "BKK",
    "Sydney": "SYD",
}

_CITY_TO_IATA: dict[str, str] = {**_DOMESTIC_CITY_TO_IATA, **_OVERSEAS_CITY_TO_IATA}
_DOMESTIC_CODES: set[str] = set(_DOMESTIC_CITY_TO_IATA.values())


def city_to_iata(city: str) -> str | None:
    return _CITY_TO_IATA.get(city.strip())


def is_domestic_iata(code: str) -> bool:
    return code.upper() in _DOMESTIC_CODES
