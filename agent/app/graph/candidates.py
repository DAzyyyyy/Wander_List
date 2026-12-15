"""Task 2.7 fetch_candidates：拉候选景点。

「LLM 推荐、地图核实」两步走：
1. LLM 按城市 + 兴趣列出值得去的景点名（一次调用，JSON mode）
2. 每个名字交给 B 的 POIProvider 做关键词搜索，拿到真实坐标 / 评分 / 照片；
   搜不到或搜到的不是景点就丢掉——LLM 只决定「去哪些」，不提供任何事实数据
3. 核实后的景点不够排满行程时，再用 Provider 的通用 / 兴趣关键词搜索补位

为什么不直接用 Provider 搜索：真实数据跑下来，高德不带关键词的分类搜索不按热度排序，
成都搜出来是社区公园和小众展馆，没有宽窄巷子、武侯祠；Google 用中文城市名拼英文
关键词会搜到纽约的博物馆。Provider 擅长「核实一个具体地点」，不擅长「推荐」。

LLM 不可用时直接走 Provider 搜索（第 3 步），行程照样能生成。

本地试跑（需要 AMAP_WEB_KEY / GOOGLE_PLACES_KEY；加 --llm 还需要三家 LLM 的 key）：
    cd agent
    python -m app.graph.candidates --city 成都 --market domestic --interests history nature --llm
    python -m app.graph.candidates --city 东京 --market overseas --days 2 --interests art --llm
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import statistics
from datetime import UTC, datetime
from typing import NamedTuple

from app.graph.hours import parse_amap_hours
from app.graph.models import POI, WEEKDAY_KEYS, TripContext
from app.graph.nodes import haversine_km, priority
from app.llm.prompts import get_prompt
from app.llm.router import LLMRouter, LLMUnavailable
from providers import AmapPOIProvider, GooglePlacesProvider, POIProvider, ProviderError
from providers.models import POI as ProviderPOI

log = logging.getLogger(__name__)

INTEREST_VOCAB = ["nature", "history", "food", "shopping", "art", "nightlife", "sunrise",
                  "night_market", "bar", "night_walk", "night_photo", "sunrise_beach", "sunrise_mountain"]
SPECIAL_INTERESTS = {"night_market", "bar", "night_walk", "night_photo", "sunrise_beach", "sunrise_mountain"}
# 兴趣 → (高德中文关键词, Google 英文关键词)。只在补位搜索里用；shopping 直接按分类搜。
INTEREST_KEYWORDS: dict[str, tuple[str, str]] = {
    "nature": ("公园", "park"),
    "history": ("博物馆", "museum"),
    "art": ("美术馆", "art museum"),
    "nightlife": ("夜景", "night view"),
    "sunrise": ("日出观景", "sunrise viewpoint"),
    "night_market": ("夜市", "night market"),
    "bar": ("酒吧", "bar"),
    "night_walk": ("夜景步行街", "night walk promenade"),
    "night_photo": ("夜景观景台", "night photography viewpoint"),
    "sunrise_beach": ("海滩 日出", "sunrise beach"),
    "sunrise_mountain": ("山 日出观景台", "sunrise mountain viewpoint"),
    "food": ("美食街", "food street"),
}
# 购物按分类搜。高德的「购物服务」不带关键词会搜到便利店、超市（没评分按 4.0 算，还会被兴趣加权），
# 带上「购物中心」才是商场；Google 的 shopping_mall 类型本身就是商场
AMAP_SHOPPING_KEYWORD = "购物中心"
# 关键词搜索不限分类：高德的博物馆是「科教文化」(14xxxx) 不是「风景名胜」(11xxxx)，
# 按 attraction 过滤会把博物馆搜丢。B 的 Provider 遇到不认识的 category 不加类型过滤，
# 返回后再按 POI.category 筛。
ANY_CATEGORY = "any"
SIGHT_CATEGORIES = {"attraction", "shopping"}
# 名字里带这些词的不是可游玩的景点（真实数据里搜到过「成都直升机博物馆(不对外开放)」）
NAME_BLOCKLIST = (
    "不对外开放",
    "暂停开放",
    "已关闭",
    "停业",
    "停车场",
    "售票处",
    "出入口",
    "游客中心",
    "公交站",
    "地铁站",
)
# LLM 推荐的景点优先级加成：补位搜索里的社区公园评分也可能很高，不加成会把名胜挤掉
PICK_TAG = "recommended"

GENERAL_LIMIT = {"amap": 25, "google": 20}  # 两家单次搜索的上限
AMAP_HOT_KEYWORDS = ("热门景点", "5A景区")  # 高德通用搜索用的关键词，榜单也用这一组
INTEREST_LIMIT = 10
LOOKUP_LIMIT = 5
# 让 LLM 推荐 2 × 坑位数：够排期挑选和替补；再多只是拉长输出（实测 25 个名字 hy3 要 5.6s）
MAX_PICKS = 24
# LLM 给的建议游玩时长（pick_attractions v2 的 hours）：夹在这个范围内，防止离谱值把一天占满
PICK_DURATION_MIN, PICK_DURATION_MAX = 30, 240
MAX_CONCURRENT = 3
PICK_TIMEOUT_S = 10.0
# 离出发点太远的候选不要：都江堰 / 青城山这种一日游放进市内行程，单日通勤会超硬约束，
# 校验失败重排两次后整次生成都会失败。
MAX_RADIUS_KM = 40.0


# Google 用中文城市名搜不准：「tourist attraction in 东京」只返回 1 个结果，「art museum in 东京」
# 会搜到纽约。覆盖 eval 和 demo 会用到的海外城市；查不到就原样用。
_ENGLISH_CITY = {
    "东京": "Tokyo",
    "大阪": "Osaka",
    "京都": "Kyoto",
    "首尔": "Seoul",
    "釜山": "Busan",
    "曼谷": "Bangkok",
    "新加坡": "Singapore",
    "巴黎": "Paris",
    "伦敦": "London",
    "罗马": "Rome",
    "巴塞罗那": "Barcelona",
    "纽约": "New York",
    "洛杉矶": "Los Angeles",
    "悉尼": "Sydney",
}


def amap_typecode(p) -> str:
    """高德的 typecode 可能是「100103|050000」这种多值，第一个是主分类。

    B 的高德 Provider 把所有 POI 的 category 都判成 attraction（#63），分类要看这个。
    """
    return str((p.raw or {}).get("typecode") or "").split("|")[0]


def english_city(city: str) -> str:
    return _ENGLISH_CITY.get(city.strip(), city.strip())


def provider_name_for_trip(trip: dict) -> str:
    """和 A 的封面图逻辑（ios/src/features/itinerary/photo.ts）一致：domestic → 高德，overseas → Google。"""
    if trip.get("market") == "overseas":
        return "google"
    if trip.get("market") == "domestic":
        return "amap"
    return "amap" if (trip.get("destination_country") or "CN") == "CN" else "google"


# 和 providers/amap.py、providers/google.py 里的 base_url 一致（那两个是私有常量，
# 而且 providers 是 backend 的同步副本，agent 这边不改它）
_PROVIDER_BASE_URL = {"amap": "https://restapi.amap.com", "google": "https://places.googleapis.com"}


def provider_client_kwargs(provider_name: str) -> dict:
    """给共享连接池建 client 用的参数；key 是每个请求自己带的，不放进 client。"""
    return {"base_url": _PROVIDER_BASE_URL["amap" if provider_name == "amap" else "google"]}


def build_raw_provider(provider_name: str, client=None) -> POIProvider:
    """直接建高德 / Google Provider，key 从环境变量读。

    不走 providers.poi_provider_for：它在 key 为 None 时会去 import backend 的
    app.config，agent 镜像里没有这个模块，会直接崩。
    client：线上传共享连接池（app/http_clients.py）；不传就由 Provider 自己建。
    """
    env = "AMAP_WEB_KEY" if provider_name == "amap" else "GOOGLE_PLACES_KEY"
    # strip：Secret Manager 里的值带过换行，放进请求头会被 httpx 直接拒绝（2026-10-24 线上事故）
    key = (os.getenv(env) or "").strip()
    if not key:
        raise ProviderError("PROVIDER_UNAVAILABLE", f"缺少环境变量 {env}", status_code=503)
    if provider_name == "amap":
        return AmapPOIProvider(key, client=client)
    return GooglePlacesProvider(key, client=client)


def to_agent_poi(p: ProviderPOI, tags: list[str]) -> POI:
    data = p.model_dump()
    data["opening_hours"] = normalize_opening_hours(data.get("opening_hours"))
    data["tags"] = list(tags)
    return POI.from_dict(data)


def normalize_opening_hours(hours: dict | None) -> dict | None:
    """只认按星期几的结构 {"mon": [["09:00","17:00"]], ...}，其他一律当作「未知」。

    高德的 place 接口只给一段文本，B 的 Provider 原样存成 {"text": "..."}：交给 hours.parse_amap_hours
    解析成按星期几的结构（12-15 之前这里直接当未知，国内「周一闭馆」「11:00 才开门」从来没生效）。
    认不出的返回 None，让排期用默认开放窗口（models.DEFAULT_OPEN_WINDOW）。
    """
    if not hours:
        return None
    if any(k in hours for k in WEEKDAY_KEYS):
        return hours
    return parse_amap_hours(hours.get("text"))


def is_sight(p: ProviderPOI) -> bool:
    if p.category not in SIGHT_CATEGORIES or any(w in p.name for w in NAME_BLOCKLIST):
        return False
    # 「金沙博物馆站」是地铁站：高德把站点也归进景点类，名字以「站」结尾的一律不要
    return not p.name.rstrip().endswith("站")


def candidate_target(ctx: TripContext) -> int:
    return 3 * ctx.days * ctx.items_per_day


# ---- 第 1 步：LLM 推荐 ----------------------------------------------------------


async def propose_attractions(
    llm: LLMRouter, ctx: TripContext, provider_name: str, count: int
) -> tuple[str | None, list[Pick], dict]:
    """返回 (city_query, [Pick(景点名, tags, 游玩分钟)], meta)。LLM 不可用或输出不合法时返回空列表。"""
    prompt = get_prompt("pick_attractions")
    meta: dict = {"prompt": prompt.tag}
    payload = {
        "city": ctx.city,
        "language": "en" if provider_name == "google" else "zh",
        "count": count,
        "interests": [i for i in ctx.interests if i in INTEREST_VOCAB],
        "interest_vocab": INTEREST_VOCAB,
        "pace": ctx.pace,
    }
    try:
        result = await llm.complete_with_meta(
            [
                {"role": "system", "content": prompt.text},
                {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
            ],
            json_mode=True,
            max_tokens=1024,
            timeout_s=PICK_TIMEOUT_S,
        )
    except LLMUnavailable as e:
        log.warning("pick_attractions_llm_unavailable: %s", e)
        meta["error"] = "llm_unavailable"
        return None, [], meta

    meta.update(
        {
            "tier": result.tier,
            "model": result.model_returned or result.model_requested,
            "latency_ms": result.latency_ms,
            "failed_tiers": result.failed_tiers,
        }
    )
    city_query, picks = parse_picks(result.text)
    meta["proposed"] = len(picks)
    meta["with_hours"] = sum(1 for p in picks if p.minutes)
    return city_query, picks[:count], meta


class Pick(NamedTuple):
    name: str
    tags: list[str]
    minutes: int | None = None  # LLM 估的游玩时长；没给就按 category 默认（90 分钟）


def _pick_minutes(v) -> int | None:
    if isinstance(v, bool) or not isinstance(v, int | float) or v <= 0:
        return None
    return int(max(PICK_DURATION_MIN, min(PICK_DURATION_MAX, round(v * 60 / 15) * 15)))


def parse_picks(text: str) -> tuple[str | None, list[Pick]]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        cleaned = cleaned[cleaned.find("{") :]
    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError:
        log.warning("pick_attractions_bad_json")
        return None, []
    if not isinstance(data, dict):
        return None, []
    city_query = data.get("city_query") if isinstance(data.get("city_query"), str) else None
    picks: list[Pick] = []
    seen: set[str] = set()
    for item in data.get("attractions") or []:
        if not isinstance(item, dict):
            continue
        name = item.get("name")
        if not isinstance(name, str) or not name.strip() or name.strip() in seen:
            continue
        tags = [t for t in item.get("tags") or [] if t in INTEREST_VOCAB]
        seen.add(name.strip())
        picks.append(Pick(name.strip(), tags, _pick_minutes(item.get("hours"))))
    return (city_query.strip() or None) if city_query else None, picks


# ---- 第 2 步：地图核实 ----------------------------------------------------------


def best_match(name: str, results: list[ProviderPOI]) -> ProviderPOI | None:
    """名字能互相包含的景点优先（「宽窄巷子」不要匹配成「宽窄巷子停车场」，后者已被 blocklist 挡掉），
    否则取第一个景点类结果（Google 的英文名经常和 LLM 写法不完全一样）。"""
    sights = [p for p in results if is_sight(p)]
    for p in sights:
        if name in p.name or p.name in name:
            return p
    return sights[0] if sights else None


# ---- 第 3 步：Provider 补位搜索 ---------------------------------------------------


async def _gather_searches(provider: POIProvider, jobs: list) -> list:
    sem = asyncio.Semaphore(MAX_CONCURRENT)

    async def run(city, category, keyword, limit, tag):
        async with sem:
            return tag, await provider.search(city, category, keyword, limit)

    return await asyncio.gather(*(run(*j) for j in jobs), return_exceptions=True)


def _filler_jobs(ctx: TripContext, provider_name: str, city: str) -> list[tuple]:
    use_en = provider_name == "google"
    limit = GENERAL_LIMIT.get(provider_name, 20)
    if provider_name == "amap":
        # 高德不带关键词搜「风景名胜」拿到的是乡镇寺庙、小广场（10-24 实测：断掉 LLM 时成都行程
        # 全是「壮士出川雕塑」「鱼尾广场」）；带热门关键词才是大熊猫基地、锦里这些
        jobs = [(city, "attraction", kw, limit, None) for kw in AMAP_HOT_KEYWORDS]
    else:
        jobs = [(city, "attraction", None, limit, None)]  # Google 不带关键词本身就是热门景点
    for interest in dict.fromkeys(ctx.interests):  # 去重且保持顺序
        if interest == "shopping":
            jobs.append(_shopping_job(provider_name, city))
        elif interest in INTEREST_KEYWORDS and interest not in SPECIAL_INTERESTS:
            zh, en = INTEREST_KEYWORDS[interest]
            jobs.append((city, ANY_CATEGORY, en if use_en else zh, INTEREST_LIMIT, interest))
    return jobs


def _shopping_job(provider_name: str, city: str) -> tuple:
    keyword = AMAP_SHOPPING_KEYWORD if provider_name == "amap" else None
    return (city, "shopping", keyword, INTEREST_LIMIT, "shopping")


def _is_shopping(p: ProviderPOI, tags: list[str]) -> bool:
    return p.category == "shopping" or "shopping" in tags


async def fetch_candidates(
    provider: POIProvider,
    provider_name: str,
    ctx: TripContext,
    llm: LLMRouter | None = None,
) -> tuple[list[POI], dict]:
    """返回 (候选, meta)。不用 ctx 的出发点坐标。

    meta 写进 agent_runs.node_timings，排查「为什么推荐了这些景点」用。
    """
    slots = ctx.days * ctx.items_per_day
    target = candidate_target(ctx)
    meta: dict = {"provider": provider_name}
    merged: dict[tuple[str, str], tuple[ProviderPOI, list[str]]] = {}
    # Google 先用英文城市名；LLM 给了 city_query 时再用它覆盖
    search_city = english_city(ctx.city) if provider_name == "google" else ctx.city

    def add(p: ProviderPOI, tags: list[str]) -> None:
        key = (p.provider, p.poi_id)
        if key not in merged:
            merged[key] = (p, [])
        for t in tags:
            if t not in merged[key][1]:
                merged[key][1].append(t)

    # 1 + 2：LLM 推荐，地图核实
    if llm is not None:
        city_query, picks, pick_meta = await propose_attractions(
            llm, ctx, provider_name, min(2 * slots, MAX_PICKS)
        )
        if provider_name == "google" and city_query:
            # 「art museum in 东京」会搜到纽约；Google 用英文城市名
            search_city = city_query
        results = await _gather_searches(
            provider, [(search_city, ANY_CATEGORY, p.name, LOOKUP_LIMIT, p.name) for p in picks]
        )
        by_name = {p.name: p for p in picks}
        resolved = 0
        for r in results:
            if isinstance(r, BaseException):
                log.warning("pick_lookup_failed: %r", r)
                continue
            name, pois = r
            match = best_match(name, pois)
            if match is not None:
                pick = by_name.get(name)
                if pick and pick.minutes and not match.avg_duration_min:
                    match = match.model_copy(update={"avg_duration_min": pick.minutes})
                add(match, [*(pick.tags if pick else []), PICK_TAG])
                resolved += 1
        pick_meta["resolved"] = resolved
        meta["picks"] = pick_meta

    # 选了「购物」，LLM 推荐够数但里面一个商场 / 商业街都没有：单独按购物分类搜一次。
    # nodes.cluster_by_geo（#99）只在候选里有购物类时才能保证排一站，而 LLM 推荐够数时第 3 步不跑。
    # 平时 LLM 会推荐商圈，这次搜索不会发生，不多花调用
    if (
        "shopping" in ctx.interests
        and len(merged) >= slots
        and not any(_is_shopping(p, tags) for p, tags in merged.values())
    ):
        before = len(merged)
        for r in await _gather_searches(provider, [_shopping_job(provider_name, search_city)]):
            if isinstance(r, BaseException):
                log.warning("shopping_search_failed: %r", r)
                continue
            tag, pois = r
            for p in pois:
                add(p, [tag])
        meta["shopping_search"] = len(merged) - before

    # 明确选择的细分体验必须搜索，即使 LLM 已推荐足够多景点。
    special = [i for i in dict.fromkeys(ctx.interests) if i in SPECIAL_INTERESTS or i in {"nightlife", "sunrise"}]
    for r in await _gather_searches(provider, [
        (search_city, ANY_CATEGORY, INTEREST_KEYWORDS[i][provider_name == "google"], INTEREST_LIMIT, i)
        for i in special
    ]):
        if isinstance(r, BaseException):
            log.warning("special_interest_search_failed: %r", r)
            continue
        tag, pois = r
        for p in pois:
            if is_sight(p) or (tag == "bar" and p.category == "restaurant"):
                add(p, [tag])

    # 3：不够排满行程时补位（LLM 不可用时就是唯一来源）
    if len(merged) < slots:
        results = await _gather_searches(provider, _filler_jobs(ctx, provider_name, search_city))
        failures = [r for r in results if isinstance(r, BaseException)]
        for e in failures:
            log.warning("candidate_search_failed: %r", e)
        if len(failures) == len(results) and not merged:
            raise ProviderError("PROVIDER_TIMEOUT", "所有候选搜索都失败了", retriable=True)
        before = len(merged)
        for r in results:
            if isinstance(r, BaseException):
                continue
            tag, pois = r
            for p in pois:
                add(p, [tag] if tag else [])
        meta["filler"] = len(merged) - before

    candidates = [to_agent_poi(p, tags) for p, tags in merged.values()
                  if is_sight(p) or ("bar" in tags and p.category == "restaurant")]
    candidates.sort(key=lambda p: (-priority(p, ctx.interests), p.poi_id))
    chosen = candidates[:target]
    # 截断时仍保留每个已选细分兴趣的代表候选。
    for interest in special:
        if any(interest in p.tags for p in chosen):
            continue
        match = next((p for p in candidates[target:] if interest in p.tags), None)
        if match is None or not chosen:
            continue
        protected = set(special)
        victim = next((p for p in reversed(chosen) if not (set(p.tags) & protected)), None)
        if victim is not None:
            chosen[chosen.index(victim)] = match
    meta["count"] = len(chosen)
    return chosen, meta


def candidate_center(candidates: list[POI], top_n: int) -> tuple[float, float] | None:
    """没有住宿 / 目的地坐标时，用优先级最高那批候选的中位数位置当出发点。

    用中位数不用均值：一两个远郊景点（或搜错城市的结果）不会把中心拉偏。
    """
    top = candidates[:top_n] or candidates
    if not top:
        return None
    return statistics.median(p.lat for p in top), statistics.median(p.lng for p in top)


def within_radius(candidates: list[POI], base: tuple[float, float]) -> list[POI]:
    lat, lng = base
    return [p for p in candidates if haversine_km(lat, lng, p.lat, p.lng) <= MAX_RADIUS_KM]


def poi_cache_rows(pois: list[POI], city: str, expires_at: str) -> list[dict]:
    """行程选中的 POI → poi_cache 行，给 B 的封面图代理（/api/photos）用。

    category 故意写 NULL：B 的 CachingPOIProvider 按 (city, category) 读缓存，命中就返回、
    不回源补齐。如果把这几个景点按 attraction 写进去，下次通用搜索只会拿到这几条，
    候选池会越来越窄。封面图代理只按 (provider, poi_id) 查，不看 category。
    """
    rows = []
    for p in pois:
        # 存成 B 的 POI 形状（不带 agent 自己的 tags），B 那边 POI.model_validate 能直接读
        payload = {k: getattr(p, k) for k in ProviderPOI.model_fields}
        rows.append(
            {
                "provider": p.provider,
                "poi_id": p.poi_id,
                "city": city,
                "category": None,
                "payload": payload,
                "expires_at": expires_at,
            }
        )
    return rows


# ---- 本地试跑 -------------------------------------------------------------------


async def _main_async(args: argparse.Namespace) -> None:
    name = provider_name_for_trip({"market": args.market})
    provider = build_raw_provider(name)  # 本地试跑不读写 poi_cache
    ctx = TripContext(
        trip_id=None,
        city=args.city,
        start_date=datetime.now(UTC).date(),
        days=args.days,
        pace=args.pace,
        interests=args.interests,
    )
    llm = LLMRouter() if args.llm else None
    cands, meta = await fetch_candidates(provider, name, ctx, llm)
    center = candidate_center(cands, ctx.days * ctx.items_per_day)
    kept = {p.poi_id for p in within_radius(cands, center)} if center else set()
    print(json.dumps(meta, ensure_ascii=False))
    print(f"候选 {len(cands)} 个（目标 {candidate_target(ctx)}），中心 {center}")
    for p in cands:
        dist = haversine_km(center[0], center[1], p.lat, p.lng) if center else 0.0
        mark = " " if p.poi_id in kept else "✗"  # ✗ = 超出半径，真实生成时会被过滤
        tags = ",".join(t for t in p.tags if t != PICK_TAG) or "-"
        pick = "★" if PICK_TAG in p.tags else " "
        print(
            f" {mark}{pick} {p.effective_rating:.1f} {p.category:<10} {tags:<14} "
            f"{dist:7.1f}km  {p.name}  hours={'有' if p.opening_hours else '默认'}"
        )


def _main() -> None:
    logging.basicConfig(level=logging.WARNING)
    parser = argparse.ArgumentParser()
    parser.add_argument("--city", required=True)
    parser.add_argument("--market", choices=["domestic", "overseas"], default="domestic")
    parser.add_argument("--days", type=int, default=3)
    parser.add_argument("--pace", choices=["chill", "balanced", "packed"], default="balanced")
    parser.add_argument("--interests", nargs="*", default=[])
    parser.add_argument("--llm", action="store_true", help="先让 LLM 推荐、再用地图核实")
    asyncio.run(_main_async(parser.parse_args()))


if __name__ == "__main__":
    _main()
