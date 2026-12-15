"""这家店适不适合这顿饭：所有挑餐厅的地方共用一份规则。

12-15 之前四个地方（生成、改完补位、对话「加一顿 / 换一家」、卡片「换一家」）各写一套，
挑店只看「附近、正餐、评分高」，完全不管是哪顿饭，于是早饭配到烤鱼、晚饭配到豆汁店。

规则按顺序：
1. 是不是一顿饭（正餐；早饭另外放行快餐类，包子铺、粥铺在高德多半归「快餐」）
2. 合不合这一顿：早饭不要烧烤 / 火锅 / 酒吧；午饭、晚饭不要早点铺；早饭、午饭不要酒吧
   早饭还要有「像早餐」的信号（店名 / 类型），或者营业时间明确写着这个点开门，否则宁可空着
3. 饮食忌口（profiles.diet）：不吃辣、不吃海鲜、素食、清真（清真必须有明确标识）、其他过敏（按店名排除）
4. 营业时间：知道的话这顿饭的时间要在营业时间内；不知道就不卡
5. 离当天的景点不能太远（前后任一站 3 km 内）
6. 同一趟不去同一个品牌（「四里沙茶面(故宫店)」「(中山路店)」算一家）

排序：评分 × ln(1+评论数)，想吃的（备注里说的「火锅」）、像早餐的、素食店加成，同一天吃过的同类打折。
"""

from __future__ import annotations

import math
import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date

from app.graph.candidates import NAME_BLOCKLIST, amap_typecode, normalize_opening_hours
from app.graph.models import WEEKDAY_KEYS, to_min
from app.graph.nodes import haversine_km

MEAL_KINDS = ("breakfast", "lunch", "dinner")

# 高德 typecode：0500 餐饮相关 / 0501 中餐厅 / 0502 外国餐厅 是正餐；
# 0503 快餐只给早饭用（包子、粥、豆浆、肠粉多半在这类）；0504 休闲餐饮、0505 咖啡、0506 茶艺、
# 0507 冷饮、0508 糕饼、0509 甜品 都不算一顿饭
AMAP_MEAL_PREFIXES = ("0500", "0501", "0502")
AMAP_BREAKFAST_EXTRA = ("0503",)
# Google primaryType：这些不算正餐（B 的 Provider 把 cafe / bakery 也归成 restaurant）
GOOGLE_NOT_A_MEAL = {
    "fast_food_restaurant",
    "cafe",
    "coffee_shop",
    "bakery",
    "dessert_shop",
    "ice_cream_shop",
    "bar",
    "tea_house",
    "juice_shop",
    "donut_shop",
    "sandwich_shop",
    "confectionery",
}
# 海外的早饭：咖啡馆、面包店、brunch 都可以
GOOGLE_BREAKFAST_OK = {
    "breakfast_restaurant",
    "brunch_restaurant",
    "cafe",
    "coffee_shop",
    "bakery",
    "diner",
    "sandwich_shop",
    "bagel_shop",
}
GOOGLE_BAR_TYPES = {
    "bar",
    "pub",
    "wine_bar",
    "night_club",
    "bar_and_grill",
    "brewery",
    "izakaya_restaurant",
}

# 名字兜底：连锁快餐 / 饮品常被归进「中餐厅」「餐饮相关」（早饭也不要这些）
RESTAURANT_BLOCKLIST = (
    *NAME_BLOCKLIST,
    "奶茶",
    "咖啡",
    "奶咖",
    "茶饮",
    "甜品",
    "便利店",
    "食堂",
    "超市",
    "麦当劳",
    "肯德基",
    "必胜客",
    "德克士",
    "汉堡王",
    "华莱士",
    "赛百味",
    "星巴克",
    "瑞幸",
    "汤圆",
    # 奶茶 / 茶饮连锁（10-25 eval：三亚晚饭选成了霸王茶姬）
    "茶姬",
    "喜茶",
    "蜜雪",
    "古茗",
    "茶百道",
    "奈雪",
    "书亦",
    "沪上阿姨",
    "CHAGEE",
    "McDonald",
    "KFC",
    "Starbucks",
    "Burger King",
    "Subway",
)

BREAKFAST_WORDS = (
    "早餐", "早点", "早茶", "包子", "豆浆", "油条", "粥", "肠粉", "面馆", "面店", "拉面", "米粉", "米线",
    "粉店", "馄饨", "云吞", "煎饼", "生煎", "汤包", "小笼", "茶餐厅", "点心", "饺子", "烧饼", "豆花",
    "锅贴", "烧麦", "烧卖", "胡辣汤", "豆腐脑", "牛肉汤", "羊肉汤", "沙茶面", "热干面", "豆汁", "焦圈",
    "breakfast", "brunch", "bakery", "bagel", "diner", "café", "cafe", "pancake",
)  # fmt: skip
# 早饭不吃的
NOT_BREAKFAST_WORDS = (
    "烧烤", "烤肉", "烤鱼", "火锅", "串串", "冒菜", "夜宵", "宵夜", "小龙虾", "大排档", "海鲜酒楼", "海鲜大排档",
    "烤鸭", "牛排", "酒楼", "酒家", "宴", "私房菜", "啤酒", "精酿", "酒吧", "酒馆", "清吧", "居酒屋", "KTV",
    "bbq", "barbecue", "steak", "hot pot", "hotpot", "izakaya", " bar", " pub", "brewery", "grill",
)  # fmt: skip
# 午饭、晚饭不吃的：早点铺
BREAKFAST_ONLY_WORDS = (
    "早餐",
    "早点",
    "豆汁",
    "豆浆",
    "油条",
    "煎饼果子",
    "胡辣汤",
    "豆腐脑",
    "焦圈",
    "breakfast",
)
DINNER_EXTRA_NOT = ("早茶", "brunch")  # 早茶 中午还开，晚上一般不开
# 早饭、午饭不去的：酒吧类（12-04 厦门 Day 1 午饭配的是精酿啤酒吧）
BAR_WORDS = (
    "酒吧",
    "酒馆",
    "精酿",
    "啤酒",
    "清吧",
    "居酒屋",
    " bar",
    " pub",
    "brewery",
    "izakaya",
    "夜宵",
    "宵夜",
)

# 饮食忌口：App 的 DIET_OPTIONS（no_spicy / no_seafood / vegetarian / halal / other:xxx）
SPICY_WORDS = ("川菜", "湘菜", "四川菜", "湖南菜", "火锅", "串串", "麻辣", "香辣", "冒菜", "钵钵鸡", "烤鱼", "辣", "重庆", "贵州", "酸汤", "sichuan", "hunan", "spicy")  # fmt: skip
SEAFOOD_WORDS = ("海鲜", "鱼", "虾", "蟹", "蚝", "贝", "螺", "鲍", "刺身", "寿司", "海胆", "seafood", "sushi", "sashimi", "fish", "oyster", "crab", "lobster", "shrimp")  # fmt: skip
MEAT_WORDS = ("烤肉", "烤鸭", "烧烤", "牛排", "牛肉", "羊肉", "猪", "鸡", "鸭", "鹅", "肉", "串", "排骨", "肥牛", "火锅", "steak", "bbq", "barbecue", "burger", "chicken", "beef", "pork", "lamb", "ramen")  # fmt: skip
VEG_WORDS = ("素", "斋", "vegetarian", "vegan")
HALAL_WORDS = ("清真", "穆斯林", "回民", "halal")
GOOGLE_SEAFOOD_TYPES = {"seafood_restaurant", "sushi_restaurant"}
GOOGLE_MEAT_TYPES = {
    "steak_house",
    "barbecue_restaurant",
    "hamburger_restaurant",
    "korean_barbecue_restaurant",
}
GOOGLE_VEG_TYPES = {"vegetarian_restaurant", "vegan_restaurant"}

DIET_OTHER_PREFIX = "other:"
NEAR_STOP_KM = 3.0  # 餐厅离前后任一站不超过这么远（排期只留了 15 分钟去吃饭的路）
DEFAULT_REVIEWS = 100  # 高德没有评论数
PREFER_BOOST = 1.3  # 用户说了想吃的（parse_intent 的 food_keywords）
BREAKFAST_BOOST = 1.5  # 早饭：真像早餐店的优先
VEG_BOOST = 1.5  # 素食：素菜馆优先
SAME_CUISINE_PENALTY = 0.75  # 同一天已经吃过同一类（两顿都是火锅）
_BRANCH = re.compile(r"[(（][^()（）]*[)）]\s*$")


@dataclass
class MealNeeds:
    """挑这一顿要知道的东西。kind=None 表示还不知道是哪顿（对话「加一顿饭」没说哪顿）。"""

    kind: str | None
    diet: tuple[str, ...] = ()
    prefer: tuple[str, ...] = ()
    when: tuple[date, int, int] | None = None  # (日期, 开始分钟, 结束分钟)
    near: tuple[tuple[float, float], ...] = ()  # 前后的景点坐标；空 = 不限距离
    same_day_cuisines: frozenset[str] = frozenset()
    used_ids: frozenset[str] = frozenset()
    used_brands: frozenset[str] = frozenset()
    min_rating: float | None = None
    extra: dict = field(default_factory=dict)


def _text(p) -> str:
    """店名 + 英文名 + 高德类型文字（「餐饮服务;中餐厅;川菜」）+ Google 类型，小写，用来查关键词。"""
    raw = getattr(p, "raw", None) or {}
    google = [raw.get("primaryType") or "", *(raw.get("types") or [])]
    parts = [p.name or "", getattr(p, "name_en", None) or "", str(raw.get("type") or ""), *google]
    return (
        " " + " ".join(parts).lower()
    )  # 前面补空格：「 bar」「 pub」只匹配词首，不误伤 barbecue、republic


def _google_types(p) -> set[str]:
    raw = getattr(p, "raw", None) or {}
    return {t for t in [raw.get("primaryType"), *(raw.get("types") or [])] if t}


def _has(text: str, words: Iterable[str]) -> bool:
    return any(w.lower() in text for w in words)


def brand_key(name: str) -> str:
    """「四里沙茶面(故宫店)」「四里沙茶面（中山路店）」→ 同一个品牌。"""
    return re.sub(r"\s+", "", _BRANCH.sub("", name or "")).lower()


def cuisine_key(p) -> str | None:
    """同一天别吃两顿同类：高德看 6 位类型码（只认具体的，050100 这种大类不算），Google 看 primaryType。"""
    if p.provider == "amap":
        code = amap_typecode(p)
        return code if len(code) == 6 and not code.endswith("00") else None
    t = ((getattr(p, "raw", None) or {}).get("primaryType")) or ""
    return t if t and t != "restaurant" else None


def is_meal_place(p, kind: str | None) -> bool:
    """是不是一顿饭的店（不看是哪顿的细节）。"""
    if any(w in (p.name or "") for w in RESTAURANT_BLOCKLIST):
        return False
    if p.provider == "amap":
        code = amap_typecode(p)
        prefixes = AMAP_MEAL_PREFIXES + (AMAP_BREAKFAST_EXTRA if kind == "breakfast" else ())
        return code.startswith(prefixes)
    types = _google_types(p)
    primary = (getattr(p, "raw", None) or {}).get("primaryType")
    if kind == "breakfast" and types & GOOGLE_BREAKFAST_OK:
        return True
    return p.category == "restaurant" and primary not in GOOGLE_NOT_A_MEAL


def breakfast_like(p) -> bool:
    return _has(_text(p), BREAKFAST_WORDS) or bool(_google_types(p) & GOOGLE_BREAKFAST_OK)


def suits_kind(p, kind: str | None) -> bool:
    """名字 / 类型上合不合这一顿（营业时间另外查）。kind=None 只排除明显不是一顿饭的。"""
    text = _text(p)
    types = _google_types(p)
    if kind == "breakfast":
        return not _has(text, NOT_BREAKFAST_WORDS) and not (types & GOOGLE_BAR_TYPES)
    if kind == "lunch":
        return (
            not _has(text, BREAKFAST_ONLY_WORDS)
            and not _has(text, BAR_WORDS)
            and not (types & GOOGLE_BAR_TYPES)
        )
    if kind == "dinner":
        return (
            not _has(text, BREAKFAST_ONLY_WORDS + DINNER_EXTRA_NOT)
            and "breakfast_restaurant" not in types
        )
    return True


def suitable_kinds(p) -> list[str]:
    """这家店适合哪几顿（从榜单「加入行程」时决定放进哪顿用）。早饭还要求看起来像早餐店。"""
    out = []
    for k in MEAL_KINDS:
        if is_meal_place(p, k) and suits_kind(p, k) and (k != "breakfast" or breakfast_like(p)):
            out.append(k)
    return out


def diet_ok(p, diet: Iterable[str]) -> bool:
    text = _text(p)
    types = _google_types(p)
    for d in diet:
        if d == "no_spicy" and _has(text, SPICY_WORDS):
            return False
        if d == "no_seafood" and (_has(text, SEAFOOD_WORDS) or types & GOOGLE_SEAFOOD_TYPES):
            return False
        if d == "vegetarian" and not (_has(text, VEG_WORDS) or types & GOOGLE_VEG_TYPES):
            meaty = _has(text, MEAT_WORDS + SEAFOOD_WORDS)
            if meaty or types & (GOOGLE_MEAT_TYPES | GOOGLE_SEAFOOD_TYPES):
                return False
        if d == "halal" and not _has(text, HALAL_WORDS):
            return False  # 清真必须有明确标识；找不到宁可空着
        if d.startswith(DIET_OTHER_PREFIX):
            word = d[len(DIET_OTHER_PREFIX) :].strip().lower()
            if word and word in text:
                return False
    return True


def hours_on(p, d: date) -> list[tuple[int, int]] | None:
    """当天营业时段；不知道营业时间返回 None。"""
    hours = normalize_opening_hours(getattr(p, "opening_hours", None))
    if hours is None:
        return None
    return [(to_min(a), to_min(b)) for a, b in hours.get(WEEKDAY_KEYS[d.weekday()]) or []]


def open_for(p, when: tuple[date, int, int] | None) -> bool | None:
    """这顿饭的时间店开着吗：True / False；不知道营业时间返回 None。"""
    if when is None:
        return None
    spans = hours_on(p, when[0])
    if spans is None:
        return None
    _, s, e = when
    return any(o <= s and e <= c for o, c in spans)


def score(p) -> float:
    if p.rating is None:
        return 0.0
    reviews = p.review_count if p.review_count is not None else DEFAULT_REVIEWS
    return p.rating * math.log1p(max(reviews, 0))


def eligible(p, needs: MealNeeds) -> bool:
    if p.poi_id in needs.used_ids or brand_key(p.name) in needs.used_brands:
        return False
    if needs.min_rating is not None and p.rating is not None and p.rating < needs.min_rating:
        return False
    if not is_meal_place(p, needs.kind) or not suits_kind(p, needs.kind):
        return False
    if not diet_ok(p, needs.diet):
        return False
    is_open = open_for(p, needs.when)
    if is_open is False:
        return False
    if needs.kind == "breakfast" and not breakfast_like(p) and is_open is not True:
        return False  # 早饭：既不像早餐店、又不知道几点开门的（12-15 泉州早饭配了烤鱼）不要
    # 离前后任一站都超过 3km 的不要（排期只留了 15 分钟去吃饭的路）
    return (
        not needs.near
        or min(haversine_km(a, b, p.lat, p.lng) for a, b in needs.near) <= NEAR_STOP_KM
    )


def weight(p, needs: MealNeeds) -> float:
    w = score(p)
    text = _text(p)
    if needs.prefer and _has(text, needs.prefer):
        w *= PREFER_BOOST
    if needs.kind == "breakfast" and breakfast_like(p):
        w *= BREAKFAST_BOOST
    if "vegetarian" in needs.diet and (
        _has(text, VEG_WORDS) or _google_types(p) & GOOGLE_VEG_TYPES
    ):
        w *= VEG_BOOST
    c = cuisine_key(p)
    if c is not None and c in needs.same_day_cuisines:
        w *= SAME_CUISINE_PENALTY
    return w


def rank_restaurants(found: Iterable, needs: MealNeeds) -> list:
    """按这一顿的规则过滤、排序（好的在前）。同一个品牌只留一家。"""
    seen: set[str] = set()
    out = []
    for p in sorted(found, key=lambda p: (-weight(p, needs), p.poi_id)):
        b = brand_key(p.name)
        if b in seen or not eligible(p, needs):
            continue
        seen.add(b)
        out.append(p)
    return out
