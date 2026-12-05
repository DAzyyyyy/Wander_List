"""景点算不算「户外」：下雨天排期要避开户外景点。

高德 / Google 的 category 只有 attraction / shopping 这种粗分类，看不出室内外，
所以按名字关键词 + 兴趣标签判断。先看室内词（「植物园温室」「海洋馆」算室内），
再看户外词；两边都没命中的（「XX 故居」「XX 寺」）按不确定处理，不当户外。
"""

from __future__ import annotations

from app.graph.models import POI

INDOOR_WORDS = (
    "博物馆",
    "博物院",
    "纪念堂",
    "美术馆",
    "艺术馆",
    "展览馆",
    "纪念馆",
    "科技馆",
    "天文馆",
    "图书馆",
    "海洋馆",
    "水族馆",
    "剧院",
    "大剧院",
    "音乐厅",
    "商场",
    "购物中心",
    "广场店",
    "百货",
    "温室",
    "室内",
    "影城",
    "书店",
    "museum",
    "gallery",
    "aquarium",
    "theater",
    "theatre",
    "mall",
    "library",
    "planetarium",
    "exhibition",
    "indoor",
)
OUTDOOR_WORDS = (
    "公园",
    "森林",
    "山",
    "峰",
    "湖",
    "海滩",
    "沙滩",
    "海边",
    "岛",
    "江",
    "河",
    "溪",
    "瀑布",
    "峡谷",
    "古镇",
    "古城",
    "老街",
    "步行街",
    "巷子",
    "胡同",
    "繁育研究基地",
    "长城",
    "植物园",
    "动物园",
    "湿地",
    "草原",
    "观景台",
    "景区",
    "风景区",
    "花园",
    "园林",
    "广场",
    "码头",
    "夜市",
    "徒步",
    "park",
    "beach",
    "garden",
    "mountain",
    "lake",
    "trail",
    "zoo",
    "island",
    "waterfall",
    "promenade",
    "street",
    "market",
    "viewpoint",
)
OUTDOOR_TAGS = {
    "nature",
    "sunrise",
    "sunrise_beach",
    "sunrise_mountain",
    "night_walk",
    "night_market",
    "night_photo",
}
INDOOR_TAGS = {"art"}


def outdoor_by_name(
    name: str, category: str | None = None, tags: set[str] | frozenset = frozenset()
) -> bool:
    """只有名字也能判断（行程卡片 itinerary_items 没存 category / tags）。"""
    text = name.lower()
    if category == "shopping" or any(w in text for w in INDOOR_WORDS):
        return False
    if any(w in text for w in OUTDOOR_WORDS):
        return True
    if tags & INDOOR_TAGS:
        return False
    return bool(tags & OUTDOOR_TAGS)


def is_outdoor(poi: POI) -> bool:
    return outdoor_by_name(f"{poi.name} {poi.name_en or ''}", poi.category, set(poi.tags))
