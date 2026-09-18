# Wander List — Provider Adapter 层

**这是答辩亮点 1，也是 B 最重的活。** 目标：Agent 和 iOS 完全不知道底层是高德还是 Google。

## 三个接口

```python
class POIProvider(Protocol):
    async def search(self, city: str, category: str, keyword: str | None,
                     limit: int) -> list[POI]: ...
    async def nearby(self, lat: float, lng: float, radius_m: int,
                     category: str, min_rating: float | None) -> list[POI]: ...
    async def route(self, stops: list[LatLng], mode: str) -> Route: ...

class FlightProvider(Protocol):
    async def search(self, origin: str, dest: str, date: date, pax: int) -> list[Quote]: ...

class HotelProvider(Protocol):
    async def search(self, city: str, checkin: date, checkout: date,
                     pax: int, pref: str) -> list[Quote]: ...
```

## 归一化模型（**所有实现必须产出完全一致的结构**）

```python
@dataclass
class POI:
    provider: str            # "amap" | "google"
    poi_id: str
    name: str
    name_en: str | None
    category: str            # attraction | restaurant | hotel | shopping
    lat: float
    lng: float
    rating: float | None     # 统一到 5 分制。大众点评/高德若为 10 分制需 /2
    review_count: int | None
    opening_hours: dict | None   # {"mon": [["09:00","17:00"]], ...} 统一格式
    ticket_price_cents: int | None
    needs_reservation: bool
    needs_ticket: bool
    avg_duration_min: int | None  # 建议游玩时长，没有就按 category 默认值
    photo_url: str | None
    deep_link: str | None
    raw: dict                # 原始响应，留档不给前端

@dataclass
class Quote:
    provider: str
    kind: str                # flight | train | hotel | bnb
    title: str
    price_cents: int
    currency: str
    detail: dict             # 航班号/时刻 或 房型/床型
    deep_link: str
    web_fallback: str
```

## 工厂：按目的地国家切换
```python
def poi_provider_for(country: str) -> POIProvider:
    return AmapPOIProvider() if country == "CN" else GooglePlacesProvider()
```
`trips.market` 字段在建 trip 时就算好，下游不再判断。

---

## 各家接入要点

### 高德 Web API（国内 POI / 路径）
- `/v5/place/text`（关键字搜索）、`/v5/place/around`（周边）、`/v3/direction/driving|walking|transit`
- 评分字段在 `biz_ext.rating`，**是字符串**，且很多 POI 为空——空值处理要有默认策略，不能让 Agent 崩
- 坐标是 **GCJ-02**，Google 是 WGS-84。**跨系统混用会偏移 300–500 米。** 统一：DB 里存 WGS-84，高德数据入库前转换一次，MapKit 展示时不用转（iOS 国内自动处理）
- 配额：个人开发者每日 5000 次，比赛够用，但 **`poi_cache` 必须先于联调上线**

### Google Places API (New)
- `places:searchText` / `places:searchNearby`，`X-Goog-FieldMask` **必须显式声明字段**，否则按最贵档计费
- 需要绑信用卡拿免费额度；**一个人先申请，key 放 Secret Manager 全组共用**，别四个人各申请
- `regularOpeningHours.periods` 转成我们的统一格式

### ~~Amadeus Self-Service~~（海外机票/酒店）—— 2026-09 起已停用，见下方降级方案
- ⚠️ **Amadeus for Developers 自助开发者门户已于 2026-07-17 关停**，developers.amadeus.com
  现在只剩 "Enterprise API Portal"，注册/登录都会导向企业销售申请流程，个人开发者/比赛
  团队拿不到免费 Test key 了。这条是文档写完之后外部环境变化，**不是配置错了**。
- 原计划的 OAuth2 client_credentials 接入方式作废，`FlightProvider` / `HotelProvider`
  对海外市场暂时没有可用的真实数据源。
- **降级方案：跟携程/去哪儿一样处理**——`AmadeusFlightProvider` / `AmadeusHotelProvider`
  换成手写的固定假数据集（东京、巴黎等常见目的地各准备几条 `FlightQuote`/`HotelQuote`，
  结构对齐 `openapi.yaml` 的 schema），`deep_link` 指向 Google Flights/Booking.com 的
  搜索页 scheme，不接真实报价 API。跟下面"携程/去哪儿"的降级思路完全一致，可以合并成
  同一套"海外比价查不到真实价格时的兜底"逻辑。
- 如果后面找到其他免费海外机票/酒店测试数据源（比如 Skyscanner、Kiwi.com 的开发者
  计划），随时可以换回真实 Provider，Provider Adapter 这层的设计就是为了这个。

### 携程 / 去哪儿联盟

### 携程 / 去哪儿联盟
- 联盟 API 需要审核，**假设拿不到**。降级方案（默认实现就按这个写）：
  `deep_link` 直接拼搜索页 scheme，价格字段返回 `null`，前端展示"去携程查看"
- 这条要在答辩里主动讲：**我们选择合规的 deep link 而非爬虫**，这是加分不是减分

## 失败与降级（每个 Provider 都要实现）
1. 超时 3s → 重试 1 次（指数退避）
2. 再失败 → 读 `poi_cache` 里过期数据，标 `stale: true` 返回
3. 仍无数据 → 抛 `PROVIDER_TIMEOUT`，Agent 节点捕获并用剩余候选继续排，**绝不整个请求失败**

## 验收标准
同一个 `search("成都","restaurant")` 和 `search("Paris","restaurant")` 返回的 JSON，用同一个 Pydantic model 校验必须都通过。B 要写这条契约测试，这是"双市场"的唯一证明。
