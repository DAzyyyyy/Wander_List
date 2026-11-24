<p align="center">
  <img src="docs/assets/banner.svg" alt="Wander List — an AI trip agent that gets your travel rhythm" width="100%">
</p>

<p align="center">
  <a href="README.md">中文</a> · <b>English</b>
</p>

<p align="center">
  <img alt="iOS" src="https://img.shields.io/badge/iOS-Expo%20SDK%2058-5B6F80?style=flat-square&logo=apple&logoColor=white">
  <img alt="Agent" src="https://img.shields.io/badge/Agent-LangGraph-5B6F80?style=flat-square">
  <img alt="LLM" src="https://img.shields.io/badge/LLM-Hunyuan%20%C2%B7%20Qwen%20%C2%B7%20DeepSeek-5B6F80?style=flat-square">
  <img alt="Supabase" src="https://img.shields.io/badge/Data-Supabase-5E8C6A?style=flat-square&logo=supabase&logoColor=white">
  <img alt="Cloud Run" src="https://img.shields.io/badge/Deploy-Cloud%20Run-5E8C6A?style=flat-square&logo=googlecloud&logoColor=white">
  <img alt="Tests" src="https://img.shields.io/badge/tests-500%2B-5E8C6A?style=flat-square">
</p>

<!-- Add the demo video link here once uploaded: <p align="center"><a href="VIDEO_URL">🎬 Watch the 3-minute demo</a></p> -->

---

**Wander List is a travel agent that plans your trip and keeps re-planning it as you go.** Give it a destination, dates, party size and budget. It picks sights and restaurants from real Amap / Google Places data and uses a deterministic solver to build a day-by-day schedule where every minute actually works. On the road, say "move the Forbidden City to day 3" or "push everything back an hour" and it happens. Afterwards, everyone's expenses settle in the fewest possible transfers.

<table>
  <tr>
    <td align="center"><b>100%</b><br><sub>generation success<br>across 20 cities</sub></td>
    <td align="center"><b>100%</b><br><sub>hard constraints met<br>(hours · commute · meals)</sub></td>
    <td align="center"><b>100%</b><br><sub>places from real map data<br>— the LLM never invents one</sub></td>
    <td align="center"><b>1.0 s</b><br><sub>single-item edit P50<br>(production)</sub></td>
    <td align="center"><b>500+</b><br><sub>automated tests</sub></td>
  </tr>
</table>

## Why

Planning a trip with a general-purpose chatbot breaks in three ways:

1. **The plan doesn't work.** The museum is closed on Mondays, two stops sit on opposite ends of the city, lunch lands at 3 pm. LLMs write good prose; they don't solve schedules.
2. **One change means starting over.** Swap one sight and you regenerate everything, including the parts you liked.
3. **Nobody tracks the money.** Four friends travel together, and afterwards someone still has to reconcile who paid for what.

Our approach: **the LLM understands and chooses; deterministic code solves.** Places only come from map providers, the schedule is guaranteed feasible by a solver, edits touch only what they affect, and expenses settle inside the same app.

## Screenshots

<table>
  <tr>
    <td align="center"><img src="docs/assets/screenshots/new-trip.png" width="200"><br><sub>Destination, dates, budget</sub></td>
    <td align="center"><img src="docs/assets/screenshots/itinerary.png" width="200"><br><sub>Day-by-day itinerary</sub></td>
    <td align="center"><img src="docs/assets/screenshots/chat.png" width="200"><br><sub>Edit by chatting</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/assets/screenshots/map.png" width="200"><br><sub>Daily route map</sub></td>
    <td align="center"><img src="docs/assets/screenshots/compare.png" width="200"><br><sub>Flights / rail / hotels & verified budget</sub></td>
    <td align="center"><img src="docs/assets/screenshots/settlement.png" width="200"><br><sub>Split bills & spending breakdown</sub></td>
  </tr>
</table>

## Features

### Before the trip: a plan you can actually follow

- **One-shot generation** from destination, dates, party size, budget, pace (relaxed / balanced / packed), plus free text ("we like to sleep in", "travelling with grandparents")
- **Real places** from Amap (China) or Google Places (overseas), each with rating, cover photo and a one-line reason
- **A solved schedule** that respects opening hours, closed days, travel time (walking for short hops, taxi/metro for longer ones) and lunch/dinner windows
- **Book-ahead flags** on sights that need tickets or reservations
- **Budget in four parts** — tickets, food, local transport, lodging. Flight, rail and hotel prices you confirm on official channels become a "verified budget"
- **Price check**: flight reference prices (Travelpayouts), Ctrip / Google Flights, China Railway 12306, hotel search; the hotel you pick becomes the trip's home base
- **Top sights and restaurants** nearby, with one-tap "add to trip" placed where it fits best that day

### On the road: change anything, touch nothing else

- **Card ⋯ menu**: swap, remove, retime, or add from the rankings — for sights and meals. Only the affected part of that day is re-planned
- **Chat to edit** with 12 operations:
  - Time: shift the whole trip, arrive late / leave early on a day, retime one stop
  - Remove, swap, move: delete, swap for something nearby, replace with a place you name, move to another day, swap two days, clear a day (optionally keeping dinner)
  - Add: more sights nearby, a lunch or dinner, or a place you name
- **Map** of each day's route; GCJ-02 conversion when in mainland China so pins line up
- **Export to Calendar**: one calendar per trip, with reminders 2 days before ticketed sights
- **Offline cache** for generated itineraries
- **Chinese and English** across the app, including the AI chat

### After the trip: settle up once

- **Invite codes** to join a trip, with real-time sync
- **Daily expenses + group confirmation**, with an evening reminder
- **Minimum-transfer settlement**: at most n−1 transfers for n people, with a receipt and spending breakdown
- **We never touch money**: the app tells you who pays whom and how much; users transfer themselves

## How the agent works

### Principle

| | The LLM does | Deterministic code does |
|---|---|---|
| Generate | understand free text, choose from candidates, write one-line reasons, judge book-ahead | verify on the map, cluster by day, solve the schedule, find restaurants, re-check hard constraints, estimate budget |
| Edit | turn a sentence into structured operations | execute them, re-plan the affected day, fill meal slots with real restaurants |

**The LLM never creates a place and never decides a time.** Every place it picks must be verified on the map; every time comes from the solver, so opening hours, travel time and meals always hold.

### Generation pipeline (LangGraph)

```mermaid
flowchart LR
    A[budget_gate] --> B[parse_intent]:::llm
    B --> C[fetch_candidates<br>LLM pick + map verify]:::llm
    C --> D[cluster_by_geo<br>split days by direction]
    D --> E[schedule_days<br>VRPTW solver]
    E --> F{validate<br>hard constraints}
    F -- fail, retry ≤ 2 --> D
    F --> G[insert_restaurants]
    F --> H[booking_flags]:::llm
    F --> I[format_output<br>reasons]:::llm
    G & H & I --> J[estimate_budget]
    classDef llm fill:#FDE8C8,stroke:#D9A441,color:#2A2F36
```

<sub>Orange nodes call an LLM; the rest is deterministic code.</sub>

### The scheduler

Each day is a simplified **VRPTW** (vehicle routing with time windows):

- **Order**: with ≤ 6 sights per day, try every order (6! = 720) and keep the one that skips no meal, commutes least and ends earliest
- **Time windows**: follow each sight's hours for that date; wait at most 90 minutes for opening, otherwise reorder
- **Travel time**: straight-line distance × 1.3, taking the faster of walking (4.5 km/h) or taxi/metro (25 km/h + 15 min overhead); 15 minutes to reach a restaurant
- **Meals**: lunch 11:00–14:00; dinner is a hard constraint — if the day covers 17:30–20:30 there is always dinner, even if a sight has to go
- **Hard constraints**: closed, outside the day's window, or > 150 min of commuting → infeasible; drop the lowest-priority sight and re-plan

### Chat editing: plan → execute → check

```mermaid
sequenceDiagram
    participant U as User
    participant L as LLM
    participant S as Scheduler
    U->>L: "Move the Forbidden City to day 3, dinner at Siji Minfu"
    L->>S: move(D1-2 → day 3) · add_named(day 2, Siji Minfu, dinner)
    S-->>L: step 2 failed: closed at that time
    L->>S: try another way (one retry round)
    S-->>U: reply from the real result: what moved, what was dropped, what didn't work
```

- The LLM only sees refs like `D2-3`, never database ids
- Replies are written from what actually happened — never "all set" before execution
- After an edit, meal slots without a place get a real nearby restaurant

### Model routing and fallback

| Order | Model | Note |
|---|---|---|
| Primary | Tencent Hunyuan `hy3` (TokenHub) | thinking disabled, ~2.7 s per reason |
| Fallback | Qwen `qwen-plus` | on timeout or error |
| Backup | DeepSeek `deepseek-chat` | — |
| All down | rule-based parsing + templates | **itineraries still generate**, just without LLM-written reasons |

All three are OpenAI-compatible; switching is a `base_url` change.

## Evaluation

Two suites in `agent/evals/`:

- **Fixture regression** (no paid API calls), run on every scheduler change to compare before/after
- **20-city live eval**: 10 in China (Beijing, Chengdu, Xi'an, Hangzhou…) and 10 overseas (Tokyo, Paris, New York, Bangkok…), across 3 paces × 2–7 days × loose/tight budgets

**Main results** (Hunyuan hy3, 20 cases, 2026-10-25):

| Metric | Target | Result |
|---|---|---|
| Generation success | ≥ 95% | **100%** ✅ |
| Hard constraints met | 100% | **100%** ✅ |
| Interest coverage | ≥ 80% | **100%** ✅ |
| Places from real data | — | **100%** |
| Budget within ±10% | — | **100%** |
| Real restaurant fill rate | — | 93% |
| Single-item edit P50 (prod) | < 3 s | **1.0 s** ✅ |
| Generation P50 / P95 | < 12 s / < 25 s | 15.1 s / 25.4 s ❌ |

<sub>Generation latency is end-to-end, measured from New York against China-hosted model APIs. Missed meals were addressed on 11-20 by making dinner a hard constraint; the fixture regression now shows zero.</sub>

<p align="center">
  <img src="agent/evals/results/report-main.png" alt="Main evaluation" width="85%">
</p>

**Three models, same China cases**: quality is essentially identical (100% success, constraints and coverage). DeepSeek is fastest (P50 15.0 s); Qwen and DeepSeek fill slightly more real restaurants (90% vs 86%). Full report: [`report-models.md`](agent/evals/results/report-models.md).

<p align="center">
  <img src="agent/evals/results/report-models.png" alt="Model comparison" width="85%">
</p>

## Architecture

```mermaid
flowchart LR
    APP["📱 iOS app<br>Expo / React Native<br>itinerary · map · chat · prices · expenses"]
    subgraph GCP["Google Cloud Run · asia-east1"]
        AG["wander-agent<br>FastAPI + LangGraph<br>generate · edit · chat · rankings"]
        BE["wanderlist-backend<br>FastAPI<br>trips · prices · expenses · photo proxy"]
    end
    SB[("Supabase · Singapore<br>Postgres + RLS · Auth<br>Realtime · settlement Edge Function")]
    LLM["Hunyuan · Qwen · DeepSeek"]
    MAP["Amap · Google Places"]
    PRICE["Travelpayouts<br>flight reference prices"]
    APP --> AG
    APP --> BE
    APP <-- read/write · realtime · settle --> SB
    AG --> SB
    BE --> SB
    AG --> LLM
    AG --> MAP
    BE --> MAP
    BE --> PRICE
```

| Layer | Stack |
|---|---|
| Client | React Native 0.88 + Expo SDK 58, expo-router, react-native-maps, expo-calendar; EAS cloud builds |
| Agent | Python · FastAPI · LangGraph; OpenAI-compatible multi-model router |
| Backend | Python · FastAPI; Provider Adapter (Amap / Google / flights / hotels) |
| Data | Supabase: Postgres + row-level security + Auth + Realtime + Edge Functions (Deno) |
| Deploy | Google Cloud Run; secrets in Secret Manager |
| CI | GitHub Actions: ruff + pytest for backend and agent, typecheck + bundle smoke test for the app; backend auto-deploys on merge |

**Two-market Provider Adapter**: one codebase switches data sources by destination country — Amap in China, Google Places elsewhere — behind a single `POI` model.

## Compliance and safety

- **No scraping**: places from official Amap / Google APIs; flight reference prices from the official Travelpayouts data API; for rail, which has no public pricing API, users check China Railway 12306 and enter the fare themselves
- **No fake prices**: without a verifiable quote we only link to the official search page
- **No payments, no custody of funds**: settlement produces a transfer list; users pay each other directly. No payment credentials are stored
- **Data isolation**: RLS on every user-data table, scoped by trip membership
- **No keys in the client**: third-party API keys live server-side in Secret Manager; map photos are served through a backend proxy

## Run locally

Requires Node 22, Python 3.12+, and a Supabase project (or the dev project's URL and anon key from B).

```bash
git clone https://github.com/DAzyyyyy/Wander_List.git
cd Wander_List
```

**App**

```bash
cd ios
npm ci
cp .env.example .env
npx expo start --go
```

Fill `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in `.env`; it talks to the deployed backend and agent by default. Press `i` for the iOS simulator. The project includes `expo-dev-client`, so Expo Go needs `--go`; calendar export needs a development build.

**Agent**

```bash
cd agent
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
cp .env.example .env
uvicorn app.main:app --reload --port 8001
```

**Backend**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```

**Tests**

```bash
cd agent && pytest -q
cd backend && pytest -q
cd ios && ./node_modules/.bin/tsc --noEmit -p . && ./node_modules/.bin/vitest run
cd agent && python -m evals.run
```

The last one is the fixture regression and calls no paid APIs. Database migrations (`supabase/migrations/`) are owned by B; nobody else needs the Supabase CLI.

## Repository layout

```
Wander_List/
├── ios/              App (Expo / React Native): src/app routes, src/features modules
├── agent/            AI agent: app/graph solver & workflow, app/api endpoints, app/prompts versioned prompts, evals
├── backend/          Backend: trips / prices / expenses / photo proxy; providers/ two-market data sources
├── supabase/         migrations (schema, RLS, Realtime) + functions/settle-expenses
├── docs/             design/ design docs, implementation_plans/ phased task breakdown
├── openapi.yaml      App ↔ server API contract
└── .github/workflows CI
```

## Team

Four students, one module each:

| Role | Member | Owns |
|---|---|---|
| A · App lead | [@JulianaQin](https://github.com/JulianaQin) | App shell and core, design system, itinerary cards, map, rankings, calendar export, offline cache |
| B · Backend & data | [@TracyWang0904](https://github.com/TracyWang0904) | Supabase schema and RLS, FastAPI backend, two-market providers (Amap / Google / flights / hotels) |
| C · AI agent | [@jocelynyang-403](https://github.com/jocelynyang-403) | LangGraph pipeline, scheduler, edits and chat, model routing, evaluation |
| D · Expenses & pricing (captain) | [@DAzyyyyy](https://github.com/DAzyyyyy) | Expenses and minimum-transfer settlement, price check and verified budget, favorites, bilingual UI, UX polish |

## Roadmap and known limits

- **Generation latency**: P50 is 15 s, above the 12 s target. Next: parallel candidate verification, cached candidate pools for popular cities
- **Hotel prices**: the Hotellook API has shut down; we link to search and users enter the confirmed total
- **Rail fares**: 12306 has no public pricing API, so fares are entered by hand
- **Travel time** is estimated from straight-line distance, not a routing API; the ride back to a far-away hotel isn't counted
- **Overseas calendar time zones**: exported events use the phone's time zone

## Docs

| Doc | What's inside |
|---|---|
| [docs/design/README.md](docs/design/README.md) | Product scope and core architecture decisions |
| [agent-design.md](docs/design/agent/agent-design.md) | LangGraph workflow and constraint solving |
| [architecture.md](docs/design/backend/architecture.md) · [api.md](docs/design/backend/api.md) · [providers.md](docs/design/backend/providers.md) | Service topology, API contract, Provider Adapter |
| [schema.md](docs/design/database/schema.md) · [security-rules.md](docs/design/database/security-rules.md) | Schema (money in integer cents) and RLS |
| [ios-architecture.md](docs/design/client/ios-architecture.md) · [screens.md](docs/design/client/screens.md) · [design-tokens.md](docs/design/client/design-tokens.md) | App layers, screens, design tokens |
| [implementation_plans/](docs/implementation_plans/README.md) | Phases 0–6, ownership and collaboration rules |

Design docs are written in Chinese.

---

<p align="center"><sub>Built for the Alipay × Tencent AI Creativity Competition</sub></p>
