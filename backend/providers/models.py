from pydantic import BaseModel, Field


class POI(BaseModel):
    """归一化景点/餐厅/酒店，见 docs/design/backend/providers.md —— 高德/Google 出的数据都要转成这个形状。"""

    provider: str  # "amap" | "google"
    poi_id: str
    name: str
    name_en: str | None = None
    category: str  # attraction | restaurant | hotel | shopping
    lat: float
    lng: float
    rating: float | None = None  # 统一到 5 分制，高德 10 分制需 /2
    review_count: int | None = None
    opening_hours: dict | None = None  # {"mon": [["09:00","17:00"]], ...} 统一格式
    ticket_price_cents: int | None = None
    needs_reservation: bool = False
    needs_ticket: bool = False
    avg_duration_min: int | None = None  # 建议游玩时长，没有就按 category 默认值
    photo_url: str | None = None
    deep_link: str | None = None
    raw: dict = Field(default_factory=dict)  # 原始响应，留档不给前端


class Quote(BaseModel):
    """机票/酒店报价，见 docs/design/backend/providers.md。拿不到真实价格时 price_cents 为 None，deep_link 兜底。"""

    provider: str
    kind: str  # flight | train | hotel | bnb
    title: str
    price_cents: int | None = None
    currency: str
    detail: dict = Field(default_factory=dict)  # 航班号/时刻 或 房型/床型
    deep_link: str
    web_fallback: str


class LatLng(BaseModel):
    lat: float
    lng: float


class RouteLeg(BaseModel):
    distance_m: int
    duration_s: int


class Route(BaseModel):
    provider: str
    mode: str  # driving | walking | transit
    legs: list[RouteLeg]
    total_distance_m: int
    total_duration_s: int
