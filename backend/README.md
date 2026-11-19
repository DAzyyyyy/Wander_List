# backend

FastAPI 服务，B 负责。`app/` 是真实服务（Task 1.6 起接 JWT 中间件、trips/search 接口），`mock/` 是 Phase 0 交付给 A / D 的 Prism mock，两者不共享代码。

## 本地跑 hello world

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -e .
cp .env.example .env   # 填 B 发的 SUPABASE_URL / ANON_KEY，其他 key 后面再填
uvicorn app.main:app --reload --port 8000
curl http://localhost:8000/health   # {"status":"ok","version":"0.1.0"}
```

## Provider Adapter（`providers/`）

`providers/models.py` / `protocols.py` 是 Task 2.1 定的归一化模型（`POI` / `Quote` / `Route`）和三个 Protocol（见 `docs/design/backend/providers.md`），C 写 Agent 直接依赖这个。

`providers/amap.py` 是 Task 2.2 的 `AmapPOIProvider`：`search` / `nearby` / `route`，含 GCJ-02 → WGS-84 坐标转换（`providers/geo.py`）、评分统一到 5 分制（10 分制自动 /2，空值给 None）、3s 超时重试 1 次后抛 `PROVIDER_TIMEOUT`。单元测试用 `httpx.MockTransport` 造了假响应（`tests/test_amap_provider.py`），**还没拿真实 `AMAP_KEY` 联调过**——高德 `business.opentime_week` 这类字段名是按公开文档写的，真机验证时字段对不上要来改 `_parse_poi`。本地测试前先 `cp .env.example .env` 填 `AMAP_KEY`。

`providers/google.py` 是 Task 2.3 的 `GooglePlacesProvider`：Places API (New) 的 `searchText` / `searchNearby` + Routes API 的 `computeRoutes`，`X-Goog-FieldMask` 每次请求都显式声明（不声明会按最贵档计费）。Google 返回的坐标已经是 WGS-84、评分已经是 5 分制，不用像高德那样转换。`regularOpeningHours.periods` 转成统一格式时跳过了缺 `close` 的记录（比如 24 小时营业），这个简化留了注释。**`photo_url` 故意留空**：Places Photo 媒体接口要把 API key 拼进 URL 才能取图，直接把共用 key 塞进返回给 iOS 的字段有泄露风险，photo resource name 还在 `raw` 里，真要显示图片得后端代理转发。同样**没拿真实 `GOOGLE_PLACES_KEY` 联调过**，测试是 `httpx.MockTransport` 造的假响应（`tests/test_google_provider.py`）。

`providers/cache.py` 是 Task 2.4 的 `CachingPOIProvider`：包一层 `search()` 的 `poi_cache` 读写（TTL 7 天），命中 `city`+`category`（对齐 `004_indexes.sql` 的 `idx_poi_city_cat`）就直接返回、完全不打真实 Provider。**只包 `search()`**：带 `keyword` 的搜索太窄不读不写缓存，`nearby()` 是半径查询、这张表没有能当它缓存键的字段，所以透传不缓存；`route()` 同样透传。Redis 热层按设计文档跳过了，比赛规模 Postgres 够用。

`providers/factory.py` 的 `poi_provider_for(country)` 按国家切高德/Google，`tests/test_provider_contract.py` 是 Task 2.5 的双市场契约测试（`docs/design/backend/providers.md` 验收标准：同一个 `POI` model 校验两边真实响应）。**这条测试打的是真实线上接口**，本地没配 `AMAP_KEY`/`GOOGLE_PLACES_KEY` 会自动跳过，CI 里也没配这两个 secret 所以一直是跳过状态——**跳过不等于通过，答辩前必须本地填好两个真实 key 跑一次留截图**，这是"双市场"架构的唯一证明。

`providers/iata.py` + `providers/flight.py` 是 Task 4.1 的 `DeepLinkFlightProvider`：`docs/design/backend/providers.md` 里 Amadeus 自助门户 2026-07 关停之后，海外机票也拿不到真实报价 API 了，所以国内（携程 deep link，`price_cents: null`）和海外（几条手写固定假报价 + Google Flights 搜索链接）现在是同一套"不接真实报价"策略，细节和踩过的坑写在 `flight.py` 文件头注释里，包括**携程那个 `ctrip://` scheme 没有真机联调过**、**Google Flights 没有官方 App scheme，`deep_link` 实际就是网页 URL**这两点。`iata.py` 是自己维护的约 60 城中英文城市名 → IATA 三字码表，够 demo 用，不是完整数据库。

`TravelpayoutsFlightProvider` 在配置 `TRAVELPAYOUTS_API_TOKEN` 后优先调用 Aviasales Data API 的 `v3/prices_for_dates`；token 只放后端环境变量并通过 `X-Access-Token` header 发送，不会进入 iOS bundle 或 URL。该 API 返回的是 Aviasales 用户近期搜索形成的**缓存参考价**，不是实时库存；无 token、无缓存结果、超时、限流或上游错误时自动退回 `DeepLinkFlightProvider`。iOS 会把行程开始和结束日期一起传入，后端用 `one_way=false` 查询往返参考价，以获得比单程日期分组更多的候选；它仍不能代替需要单独审批的实时 Search API。

国内火车不调用或抓取未公开的 12306 接口。比价页引导用户去铁路12306官方渠道查询，再通过 `PATCH /api/trips/{trip_id}/transport` 保存每人往返价换算后的团队总额。`011_trip_intercity_transport.sql` 新增的字段会被 Agent 预算节点读取并计入 `est_breakdown.transport`；部署前需先执行该 migration。

`providers/hotel.py` 是 Task 4.2 的 `DeepLinkHotelProvider`：跟 Task 4.1 的机票一个套路，Amadeus 关停、Booking Affiliate 假设申请不下来，国内携程 deep link（`price_cents: null`）、海外几条手写固定假数据 + Booking.com 搜索链接。多返回的 `lat`/`lng`/`rating`/`distance_to_center_m`（选完酒店要回写 `trips.base_*` 当 route 起点）放在 `Quote.detail` 里，Task 4.3 的接口负责摊平。**Booking 的 App scheme 同样没有真机联调过**。

`app/api/search.py` 的 `GET /api/search/flights` / `GET /api/search/hotels` 是 Task 4.3：按 `price_cents` 升序排（没价格的兜底结果排最后，不参与排序意义），把 `Quote.detail` 摊平成 `openapi.yaml` 的 `FlightQuote`/`HotelQuote` 形状。**"标最便宜/性价比最高"这部分没做在后端**——`openapi.yaml` 的这两个 schema 本来就没有 label 字段，契约文件改动按规矩要 @ 全组，我没有单方面加字段，先按"结果已经按价格排好序"交付，"最便宜"就是第一条，"性价比最高"这种需要主观权重的标签留给 D 的 Task 4.4 UI 层决定怎么算。另外，写 `price_quotes` 表不是 `poi_cache` 那种读写对称的缓存（这两个 Provider 本来就是本地拼 deep link，没有真实付费 API 调用要省），只是给后续挑选动作留 30 分钟有效期的记录，只记有真实价格的报价（`price_cents` 是 `NOT NULL`），写失败不会拖垮搜索请求本身。

`app/api/photos.py` 的 `GET /api/photos/{provider}/{poiId}` 是 Phase 3 联调时 A 提的缺口：封面图没法显示，因为 `photo_url` 对 Google 故意留空。这个接口查 `poi_cache` 拿到当时存的 raw 响应，高德直接透传公开的 `photo_url`；Google 的话拿 `GOOGLE_PLACES_KEY` 问一次官方 media 接口要到实际图片地址（Google 默认就是 302 到一个不需要 key 的 CDN URL），把**那个地址**转发给客户端——我们自己的 key 只在服务端用一次，不会出现在任何返回内容里。**已知限制**：依赖 `poi_cache` 里有这条记录，只有走过 `CachingPOIProvider.search()` 的 POI 才会被缓存（`nearby()` 不缓存、TTL 7 天过期也不行），要补全这条链路得等 Agent 生成行程时把选中的 POI 也写一份 `poi_cache`，这不是这个接口单独能解决的。同样没拿真实 `GOOGLE_PLACES_KEY` 联调过，Google 的 photo media 接口默认返回 302 重定向这个行为是按公开文档写的，没有真机验证。

> `providers/` 现在被 `agent/providers/` 同步了一份（`scripts/sync_providers.sh`，agent 是独立部署的服务，构建时拿不到 backend 目录）。**改完 `backend/providers/` 下任何文件，必须跑一次这个脚本**，不然 `agent/tests/test_providers_in_sync.py` 会挂。这个环境没装 `rsync`，脚本本身用的是 rsync，跑不了的话手动把 `backend/providers/*.py` 复制到 `agent/providers/` 也行，效果一样。

## Mock server（Cloud Run）

**已经部署到 Cloud Run，固定公网地址，A / D 直接用这个，不用自己起本地 Prism：**
```
https://wander-mock-517387025881.us-east1.run.app
```

用 `Prefer: example=<name>` header 选中某个具名示例（比如 `chengdu` / `tokyo` / `invalid_expense`），不传则走 schema 动态生成。

`openapi.yaml` 更新后需要重新部署，在 repo 根目录执行：

```bash
cp openapi.yaml backend/mock/openapi.yaml
cd backend/mock
gcloud run deploy wander-mock --source . --project wander-list-2026 --region us-east1 --allow-unauthenticated --min-instances 0 --max-instances 2
```

> 注意：`backend/mock/Dockerfile` 里的 `-m false` 不能删。Prism 的 multiprocess 模式在镜像的 Node 版本下会启动崩溃。
> 部署需要 GCP project `wander-list-2026` 的权限，找 Jocelyn（C）开。

需要临时改 `openapi.yaml` 再本地验证一下的话，不用真的部署，照旧起本地 Prism：
```bash
bash mock/run.sh   # 读根目录 openapi.yaml，起在 localhost:4010
```

## 真实后端服务（Cloud Run）

**Task 1.7 已手动部署，Task 1.8 的 Trips CRUD 已在线上验证通过：**
```
https://wanderlist-backend-517387025881.asia-east1.run.app
```

A 接真后端时把 mock 的 base URL 换成这个即可，接口路径不变（`/api/trips` 等）。

重新部署（改了 `app/` 下代码之后，在 `backend/` 目录执行）：
```bash
cd backend
gcloud run deploy wanderlist-backend \
  --source . \
  --project wander-list-2026 \
  --region asia-east1 \
  --allow-unauthenticated \
  --min-instances 1 \
  --max-instances 4 \
  --set-secrets SUPABASE_URL=SUPABASE_URL:latest,SUPABASE_ANON_KEY=SUPABASE_ANON_KEY:latest,SUPABASE_SERVICE_ROLE_KEY=SUPABASE_SERVICE_ROLE_KEY:latest,SUPABASE_JWT_SECRET=SUPABASE_JWT_SECRET:latest,AMAP_KEY=amap-web-key:latest,GOOGLE_PLACES_KEY=google-places-key:latest,TRAVELPAYOUTS_API_TOKEN=travelpayouts-api-token:latest
```

> 一定要在 `backend/` 目录下执行，不是仓库根目录——否则 `--source .` 会把整个 monorepo（包括 `ios/node_modules`）一起打包，部署会失败。
> 原有六个 secret 已经存在 GCP Secret Manager 里，不用每次重新创建；`AMAP_KEY`/`GOOGLE_PLACES_KEY` 在 Secret Manager 里的 secret 名字是 `amap-web-key`/`google-places-key`（跟环境变量名不一样，`--set-secrets` 里要写成 `ENV_VAR=secret名字:latest`）。
> `travelpayouts-api-token` 需要先由有 GCP 项目权限的成员在 Secret Manager 创建，再挂到 Cloud Run；不要把 token 写进仓库、`app.json` 或任何 `EXPO_PUBLIC_*` 变量。
> **这两个之前漏挂了**：`deploy-backend` 的 CI 命令是 Task 1.7 写的，那会儿还没有 `GET /api/photos/{provider}/{poiId}` 这个接口，后来加这个接口时没人回来补 `--set-secrets`，导致线上 `wanderlist-backend` 一直没有 `GOOGLE_PLACES_KEY`——Amap 封面图不受影响（生成时已经把公开的 `photo_url` 存进 `poi_cache` 了，backend 只是读出来转发，不用实时查 key），但 **Google 封面图**是故意设计成在用户请求的那一刻才拿 key 问 Google 实际图片地址，backend 没这个 key 就只能报错，这就是"国外 POI 图片不显示"的根因。
> CI 已接自动部署：push 到 `main` 且 `backend/` 目录有变更时，`.github/workflows/ci.yml` 里的 `deploy-backend` job 会在 lint+test 通过后自动跑上面这条 `gcloud run deploy` 命令（用 `GCP_SA_KEY` repo secret 认证）。手动执行上面的命令依然可用，用于紧急情况或本地调试。

验证：
```bash
curl -X POST https://wanderlist-backend-517387025881.asia-east1.run.app/api/trips -H "Content-Type: application/json" -d '{}'
# {"error":{"code":"UNAUTHENTICATED","message":"缺少 Authorization: Bearer <supabase_jwt>","retriable":false}}
```
