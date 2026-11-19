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

_DOMESTIC_CITY_EN_NAMES: dict[str, str] = {
    "北京": "Beijing", "上海": "Shanghai", "广州": "Guangzhou", "深圳": "Shenzhen",
    "成都": "Chengdu", "杭州": "Hangzhou", "西安": "Xi'an", "重庆": "Chongqing",
    "武汉": "Wuhan", "南京": "Nanjing", "厦门": "Xiamen", "青岛": "Qingdao",
    "三亚": "Sanya", "昆明": "Kunming", "长沙": "Changsha", "天津": "Tianjin",
    "郑州": "Zhengzhou", "济南": "Jinan", "沈阳": "Shenyang", "大连": "Dalian",
    "哈尔滨": "Harbin", "长春": "Changchun", "太原": "Taiyuan", "石家庄": "Shijiazhuang",
    "合肥": "Hefei", "南昌": "Nanchang", "福州": "Fuzhou", "南宁": "Nanning",
    "贵阳": "Guiyang", "兰州": "Lanzhou", "乌鲁木齐": "Urumqi", "呼和浩特": "Hohhot",
    "银川": "Yinchuan", "西宁": "Xining", "拉萨": "Lhasa", "海口": "Haikou",
    "桂林": "Guilin", "珠海": "Zhuhai", "宁波": "Ningbo", "无锡": "Wuxi",
    "烟台": "Yantai", "香港": "Hong Kong", "台北": "Taipei",
}

_CITY_TO_IATA: dict[str, str] = {
    **_DOMESTIC_CITY_TO_IATA,
    **{en: _DOMESTIC_CITY_TO_IATA[cn] for cn, en in _DOMESTIC_CITY_EN_NAMES.items()},
    **_OVERSEAS_CITY_TO_IATA,
}
_DOMESTIC_CODES: set[str] = set(_DOMESTIC_CITY_TO_IATA.values())

# 上面两个表给 city_to_iata() 用，一个城市只要一个"默认机场"。真机测试反馈：输入框不该强制
# 用户直接打三字码，要能按地名模糊搜、一个城市可能有多个机场要列出来给用户挑（纽约
# JFK/EWR/LGA 这种）。这两个表只覆盖 demo 会提到的几个大城市，不是完整数据库。
_OVERSEAS_CITY_EN_NAMES: dict[str, str] = {
    "东京": "Tokyo", "大阪": "Osaka", "首尔": "Seoul", "巴黎": "Paris", "伦敦": "London",
    "纽约": "New York", "洛杉矶": "Los Angeles", "新加坡": "Singapore", "曼谷": "Bangkok",
    "悉尼": "Sydney",
}
_CITY_EN_NAMES: dict[str, str] = {**_DOMESTIC_CITY_EN_NAMES, **_OVERSEAS_CITY_EN_NAMES}
_CN_CITY_TO_CODE: dict[str, str] = {
    **_DOMESTIC_CITY_TO_IATA,
    **{cn: _OVERSEAS_CITY_TO_IATA[cn] for cn in _OVERSEAS_CITY_EN_NAMES},
}
_EXTRA_AIRPORTS: dict[str, list[str]] = {
    "北京": ["PKX"],
    "上海": ["SHA"],
    "东京": ["HND"],
    "伦敦": ["LGW"],
    "纽约": ["EWR", "LGA"],
}
_DOMESTIC_CODES.update(
    code
    for city, codes in _EXTRA_AIRPORTS.items()
    if city in _DOMESTIC_CITY_TO_IATA
    for code in codes
)


def city_to_iata(city: str) -> str | None:
    return _CITY_TO_IATA.get(city.strip())


def is_domestic_iata(code: str) -> bool:
    return code.upper() in _DOMESTIC_CODES


def search_airports(query: str, limit: int = 8) -> list[dict]:
    """按地名（中文/英文）或机场码模糊搜索候选机场，给前端的地名输入框用。

    跟 city_to_iata() 不一样：那个是精确匹配、一个城市只给一个默认机场；这个是子串模糊
    匹配，同一个城市命中会把 _EXTRA_AIRPORTS 里的其他机场也一起返回，让用户自己挑
    （比如搜"纽约"会同时给 JFK/EWR/LGA 三个）。
    """
    q = query.strip().lower()
    if not q:
        return []

    seen: set[str] = set()
    results: list[dict] = []

    def _add(code: str, city_cn: str) -> None:
        if code in seen:
            return
        seen.add(code)
        results.append(
            {
                "code": code,
                "city": city_cn,
                "city_en": _CITY_EN_NAMES.get(city_cn),
                "domestic": code in _DOMESTIC_CODES,
            }
        )

    for city_cn, code in _CN_CITY_TO_CODE.items():
        city_en = _CITY_EN_NAMES.get(city_cn, "")
        extras = _EXTRA_AIRPORTS.get(city_cn, [])

        if q in city_cn.lower() or q in city_en.lower():
            # 按地名搜：这个城市所有机场都给，用户自己挑
            _add(code, city_cn)
            for extra_code in extras:
                _add(extra_code, city_cn)
            continue

        # 按机场码搜：只给命中的那一个，不连带同城其他机场
        if q in code.lower():
            _add(code, city_cn)
        for extra_code in extras:
            if q in extra_code.lower():
                _add(extra_code, city_cn)

    return results[:limit]
