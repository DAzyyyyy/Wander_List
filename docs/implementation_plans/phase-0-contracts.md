# Phase 0 — 契约冻结

**目标：** 第一周结束时，四个人手上都有一份不会再变的接口约定，之后可以互相不打扰地并行开发。

**为什么这是独立一个 phase：** 四人项目最大的风险不是写不完，是 A 按一个字段名写、B 按另一个字段名返回，第四周联调时才发现。这一周的投入能省后面两周。

**Phase 0 没做完，任何人不许开始写业务代码。**

---

## Task 0.1 — 建仓库与 monorepo 骨架 `feature/p0-repo-skeleton` （A）

```bash
wanderlist/
├── ios/            # 空 Xcode 项目，能跑起来
├── agent/          # FastAPI hello world
├── backend/        # FastAPI hello world + mock/
├── supabase/migrations/
├── docs/design/    # 把这套文档放进来
├── openapi.yaml
└── .github/workflows/ci.yml
```
- `.gitignore`（Xcode + Python + `.env` + `Secrets.xcconfig`）
- README 写清楚四个目录谁负责、怎么本地跑
- 全员 collaborator 权限，`main` 开分支保护

**验收：** 四个人都 clone 下来了，都能跑起自己那个目录的 hello world。

---

## Task 0.2 — 数据库 schema 定稿并应用 `feature/p0-db-schema` （B）

**只有 B 动手跑数据库。** A/C/D 一条 `supabase` 命令都不用跑，只需要把 B 给的两个字符串填进自己的配置。先把这件事说死，能省掉「四个人各自起本地库、各自数据不一样、联调时对不上」这个四人项目最经典的坑。

### 建两个云端项目（B 在 Supabase 控制台建）

| 项目 | 用途 | 谁往里写数据 |
|---|---|---|
| `wanderlist-dev` | 四人共用的开发库，随便造脏数据、随便清 | 全员 |
| `wanderlist-demo` | 答辩演示数据（预热好的 `poi_cache`、跑通的 trip、三人分账样本） | 只有 B，**平时不动** |

同一套 migration 往两个项目都 push，**schema 永远一致，区别只在数据**。demo 项目到 Phase 6 才真正用上，但**现在就建**——答辩前一周才建一定会因为环境差异出事。

### B 做什么

1）按 `docs/design/database/schema.md` 写 migration：
```
supabase/migrations/
├── 001_extensions.sql     -- pg_trgm（模糊搜城市名）
├── 002_triggers.sql       -- set_updated_at, handle_new_user
├── 003_tables.sql         -- 按 FK 依赖顺序建表
├── 004_indexes.sql
├── 005_rls.sql            -- 含 is_trip_member() SECURITY DEFINER
└── 006_realtime.sql       -- REPLICA IDENTITY + ALTER PUBLICATION，只放这里
```

2）本地验证（只在 B 自己机器上）：
```bash
brew install supabase/tap/supabase
supabase start
supabase db reset          # 必须一次跑通，无报错
```

3）本地跑通了才推云端，两个项目都推：
```bash
supabase link --project-ref <wanderlist-dev-ref>
supabase db push
supabase link --project-ref <wanderlist-demo-ref>
supabase db push
```

4）在 dev 库给四个人各建一个测试账号，**每个账号各插一个 trip**（下面的验收要用：每人既要能读到自己的，也要读不到别人的）。然后把 dev 的 `SUPABASE_URL`、`SUPABASE_ANON_KEY`、各人的测试账号密码、以及**每个 trip 的 id** 发群里。
> `anon` key 本来就是要发到客户端的，受 RLS 保护，**可以发群**。`service_role` key **绝不发群**，只进 GCP Secret Manager（见 Task 0.5）。

### A / C / D 做什么

就一件事：把 B 给的两个值填进自己的配置。**不用装 supabase CLI，不用跑 `start` / `db reset` / `db push`。**
- A：写进 `ios/` 的 `Secrets.xcconfig`（不进 git），`SupabaseService` 从里面读
- C / D：写进各自目录的 `.env`（照 `.env.example` 抄）

### 两条纪律（破了最后一周必炸）

1. **`supabase/migrations/` 只有 B 能写。** 别人不许新增文件，更不许改已经 push 过的文件——改动已 push 的 migration 会让其他人 `db push` 报校验不一致，只能手工救。
2. **任何人不许在 Supabase Studio 网页上直接改表结构。** 网页上改的东西不在 migration 里，B 下次 `db reset` 就没了，而且没人查得出线上为什么和代码不一样。要加字段 / 改约束 / 加索引 → **提 issue 给 B**，写清要什么字段、什么类型、为什么要，B 写成新 migration 再 push。
   - Studio 里**可以**做的：看数据、手插测试数据、跑 SQL 查询。**只读和造数据可以，改结构不行。**

**验收：**
- B：`supabase db reset` 本地干净跑通
- B：`supabase db push` 对 `wanderlist-dev` 和 `wanderlist-demo` 都成功，两个项目在 Studio 里表结构一致
- B：用两个测试用户的 JWT 验一遍 RLS：B 读不到 A 的 trip（返回 0 行）
- B：建表顺序正确（`trip_members` 在 `trips` 之后）
- **A / C / D 三人各自用自己的配置连上 `wanderlist-dev`，分两步验，两步截图都发群里：**
  1. 用自己的账号读**自己的** trip → 能读到
  2. 用自己的账号读**另一个人的** trip（拿群里贴的那个 trip id）→ **必须返回 0 行，不是报错、不是 403**
- 三个人两步都过了这个 task 才算完

> 为什么非要第二步：**只验证"能连上、能读到数据"证明不了 RLS 写对了**——策略写成 `USING (true)` 一样能过第一步，而且过得特别顺。真正要证明的是"读不到别人的"，这一步才是 RLS 的反例。
> 顺带说明第二步为什么期望 **0 行**而不是报错：RLS 是**行级过滤**，不满足策略的行直接从结果集里消失，Postgres 不会抛权限错误。**看到 0 行是对的，看到报错说明你写错地方了**（比如错用了 `REVOKE` 或者查了张没开 RLS 的表）。

> ⚠️ `is_trip_member()` 忘了加 `SECURITY DEFINER` 会 RLS 无限递归，报错信息很难懂。先写对。

---

## Task 0.3 — OpenAPI spec + mock server `feature/p0-openapi-mock` （B）

- 把 `docs/design/backend/api.md` 的每个接口写成 `openapi.yaml`
- 用 Prism 起 mock：`npx @stoplight/prism-cli mock openapi.yaml -p 4010`
- 每个接口配一份 **贴近真实的示例响应**（成都 3 天 / 东京 4 天两套），不要 `"string"` 占位
- 部署一个公网可访问的 mock（Cloud Run 上跑 Prism 也行），**A 和 D 全程对着它开发**
  - ✅ 已部署，固定地址：`https://wander-mock-517387025881.us-east1.run.app`

**验收：** A 能用 mock 把行程卡片页渲染出来，D 能用 mock 把结算页渲染出来，两人都还没等到真后端。

---

## Task 0.4 — Figma 低保真 + 设计 token `feature/p0-design` （A + D）

- 15 个页面的低保真（见 `docs/design/client/screens.md`）
- 定死：主色、圆角、间距、字号四档、卡片样式
- A 据此建 `Core/DesignSystem`，**D 直接复用，不自己造组件**

**验收：** Figma 上四个人都过了一遍，`WLCard` / `WLButton` / `WLTag` / `WLAmountRow` 四个基础组件能跑起来预览（技术栈是 React Native + Expo，不是 Xcode/SwiftUI，见 `ios/src/app/design-system.tsx`，用 `npx expo start --web` 或 Expo Go 看）。

---

## Task 0.5 — API key 申请与分发 `feature/p0-secrets` （C）

**这件事最容易拖，所以指定到人、第一周就办完。**

| Key | 去哪申请 | 负责人 | 备注 |
|---|---|---|---|
| 高德 Web 服务 | lbs.amap.com | C | 个人开发者即可，当天下号 |
| Google Places (New) | GCP Console | C | 要绑卡；一个人申请全组共用 |
| ~~Amadeus Self-Service~~ | ~~developers.amadeus.com~~ | B | ⚠️ 2026-07-17 起自助门户已关停，改企业申请流程，个人/比赛团队申请不到，见 `docs/design/backend/providers.md` 的降级方案（海外机票酒店改用手写假数据 + deep link，不接真实 API） |
| 腾讯混元 | 腾讯云控制台 | C | 比赛可能有额度赠送，去问主办方 |
| 通义千问 DashScope | 阿里云 | C | 免费额度 |
| DeepSeek | platform.deepseek.com | C | 备用 |

全部进 GCP Secret Manager，`.env.example` 列出变量名但不含值。

> **分账线不需要申请任何 key。** 转账走 `alipays://` URL scheme，是系统能力，不涉及开发者账号、密钥或审核（见 `docs/design/README.md` 的 D3）。D 这一周不用等任何外部审批。

**验收：** 每个 key 都能用 curl 打通一次，截图发群里。Amadeus 除外，改成在群里同步"改用假数据降级"这个决定即可。

---

## Task 0.6 — 任务板与协作约定 `无分支` （D）

- Notion / Linear 建板，把 Phase 1–6 的 task 全部录进去，指派 owner 和 deadline
- 周一站会、周四联调写进日历，全员接受邀请
- 群里置顶：repo 链接、mock server 地址、Figma 链接、OpenAPI 地址

---

## Phase 0 出口检查（周五对着念一遍，有一条没打勾就不进 Phase 1）
- [ ] `supabase db reset` 跑通，RLS 反例测试通过
- [ ] `wanderlist-dev` / `wanderlist-demo` 两个项目都 `db push` 成功，表结构一致
- [ ] A / C / D 三人各自连上 `wanderlist-dev`：读到自己的 trip，读别人的 trip 返回 0 行
- [ ] `openapi.yaml` 合并进 `main`，mock server 公网可访问
- [ ] 四个基础 UI 组件可预览
- [ ] 6 个 API key 全部验证可用
- [ ] 任务板录完，周四联调时间定死
