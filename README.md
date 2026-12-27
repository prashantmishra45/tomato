# Tomato Live

A production-oriented food delivery backend built for **AccioJob India AI Open Round 2**, designed for 50,000 orders/day in a single city.

## Problem statement

Food delivery backends must keep financial state, order transitions, rider assignments, and capacity counters strictly consistent under concurrent load while serving low-latency GPS ingestion, nearest-rider dispatch, live SSE tracking, and grounded AI support. Tomato Live solves this in a clean **modular monolith** backed by PostgreSQL 16 (durable source of truth) and Redis 7 (GEO, Streams, Pub/Sub, rate limiting).

## Architecture

```mermaid
flowchart LR
  Client --> MVC[Spring MVC + Security + Rate Limit]
  MVC --> Auth[JWT Auth & Eval Actors]
  MVC --> Orders[Orders & Idempotency]
  MVC --> Webhook[HMAC Raw-Body Webhook]
  MVC --> GPS[Rider GPS Pings]
  MVC --> SSE[SSE Tracking]
  MVC --> Support[AI Support + Scoped Tools]
  Auth --> PG[(PostgreSQL 16)]
  Orders --> PG
  Webhook --> PG
  Orders --> Outbox[(Outbox + Dispatch Jobs)]
  Outbox --> Streams[(Redis 7 Streams)]
  Streams --> Worker[Async Dispatch Workers]
  Worker --> GEO[(Redis 7 GEO + Heartbeats)]
  Worker --> PG
  GPS --> GEO
  SSE --> PubSub[(Redis 7 Pub/Sub)]
  SSE --> PG
  SSE --> GEO
  Support --> Groq[Groq Tool Calling / Fallback]
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for lock ordering, Lua scripts, and transaction boundaries, and [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md) for the 20-minute evaluation walkthrough.

## Technology stack

Java 21 · Spring Boot 3.5 · Maven Wrapper · Spring MVC / Security OAuth2 Resource Server (HS256 JWT) · BCrypt · Spring Data JPA · Flyway (`V1`–`V5`) · PostgreSQL 16 · Spring Data Redis · Redis 7 (GEO, Streams, Pub/Sub, Lua) · Server-Sent Events · Optional Groq tool calling (`openai/gpt-oss-20b`) · springdoc OpenAPI (`/docs`) · Actuator (`/actuator/health`) · Docker Compose / Caddy / Azure Linux VM · JUnit 5 & Testcontainers · GitHub Actions.

## Live production deployment (Azure Ubuntu VM)

- **Base URL**: https://tomato-live.indiasouthcentral.cloudapp.azure.com
- **Swagger UI**: https://tomato-live.indiasouthcentral.cloudapp.azure.com/docs
- **OpenAPI JSON**: https://tomato-live.indiasouthcentral.cloudapp.azure.com/v3/api-docs
- **Health check**: https://tomato-live.indiasouthcentral.cloudapp.azure.com/actuator/health
- **Verified production revision**: `9d4678b5d40a3e495c4a3b4c5c11a8a6612c5156` (includes Phase 8 React frontend PR #5 and Phase 8.1 UI hardening PR #6; 300-order Azure benchmark originally recorded at `af8ffc973d6b7d0f84222a261a8bd0f74953ef04`)
- **Final production smoke (`9d4678b`)**: PASSED — `terminal_eof=true`, `pickup_eta=293`, `moved_eta=36`, `support=RIDER_EN_ROUTE_TO_PICKUP`.
- **Host**: Azure Ubuntu 24.04 VM (`2` vCPU, `4` GiB RAM), Docker Compose ([compose.production.yml](compose.production.yml)) running Spring Boot, PostgreSQL 16, Redis 7 (`noeviction`, AOF enabled), and Caddy HTTPS ([Caddyfile](Caddyfile)). Production env file permissions verified `600 root root`.

See [docs/AZURE.md](docs/AZURE.md) for deployment and operations commands. This is a single-host deployment with a single failure domain. Evaluator provisioning (`POST /api/eval/actors`) was enabled for production verification; keep it enabled only as required for evaluation and disable it afterward. Confirm effective `AI_LOG_LEVEL=INFO` on the running container before final submission.

## Frontend (Phases 8 & 8.1 — React + TypeScript + Caddy same-origin)

The `frontend/` app (React 19, strict TypeScript, Vite, Tailwind CSS v4, React Router, Leaflet/OpenStreetMap, Recharts, Vitest) provides role-based portals and engineering showcases without adding a runtime Node process on the Azure VM. [Dockerfile.edge](Dockerfile.edge) builds the static SPA and embeds it in Caddy, while [Caddyfile](Caddyfile) preserves `/api/*`, `/docs`, `/swagger-ui/*`, `/v3/api-docs*`, and `/actuator/health` without SPA fallback interception.

- **Local frontend dev**: `cd frontend && npm ci && npm run dev` (proxies backend routes to `http://127.0.0.1:8080`).
- **Checks**: `npm run typecheck && npm run lint && npm test && npm run build` (**14/14 Vitest tests**, zero production npm vulnerabilities; 5 dev-only advisories under `vitest`/`jsdom`).
- **Pages**: Landing (`/`), Auth (`/auth` with inline validation & BCrypt UTF-8 checks), Customer Portal with live `fetch()` SSE & grounded AI support (`/customer`), Restaurant Portal (`/restaurant`), mobile-first Rider Portal (`/rider`), session-scoped Operations Command Center (`/ops` persisted per scope in `sessionStorage`, cleared on logout), Engineering Performance Dashboard (`/engineering`), Architecture Explorer (`/architecture`), and guided End-to-End Demo Flow (`/demo` with Rider #1 & Rider #2 switcher).
- **Phase 8.1 hardening (`9d4678b`)**: Resolved all 8 P1/P2 defects from the live production UI audit (responsive signed-in header at `390`–`1920px`, webhook callout prose flow, scoped `sessionStorage` persistence with logout/account isolation, Rider #2 switcher, hero CTA alignment, chart Y-axis formatting, registration validation, accurate AI support status badges). Verified on isolated Compose E2E with 0 page/console/HTTP errors.
- **Payment security**: `PAYMENT_WEBHOOK_SECRET` is never exposed to the browser; the UI provides copyable signed CLI commands (`PowerShell` and `Bash/OpenSSL`).
- **Zero CORS needed**: served same-origin behind Caddy.

## Local setup (Docker Compose)

Install Docker with Compose v2, Node.js 22+ for scripts and JDK 21 for the Maven wrapper. The local defaults use PostgreSQL and Redis containers and deterministic support. For an optional development-only provider check, set a fresh process-scoped `GROQ_API_KEY` and run `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/phase5-readiness.ps1 -LiveOnly`. This uses synthetic data and checks the provider and tool metrics inside an isolated local stack.

```powershell
function New-TomatoSecret {
    $bytes = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    [Convert]::ToBase64String($bytes)
}
if (!(Test-Path .env)) {
    (Get-Content .env.example) -replace '^DB_PASSWORD=', "DB_PASSWORD=$(New-TomatoSecret)" -replace '^JWT_SECRET=', "JWT_SECRET=$(New-TomatoSecret)" -replace '^PAYMENT_WEBHOOK_SECRET=', "PAYMENT_WEBHOOK_SECRET=$(New-TomatoSecret)" | Set-Content .env -Encoding ascii
}
docker compose up --build -d
docker compose ps
```

Open [Swagger UI](http://localhost:8080/docs), [OpenAPI JSON](http://localhost:8080/v3/api-docs), and [health](http://localhost:8080/actuator/health). See [.env.example](.env.example) for local variables and [compose.production.yml](compose.production.yml) for Azure settings.

## Authentication & evaluator instructions

- **Register / login**: `POST /api/auth/register` (`201`, public roles `CUSTOMER`, `RIDER` with `capacity`, `RESTAURANT` with `lat`/`lng`) and `POST /api/auth/login` (`200`). Pass `Authorization: Bearer <token>`.
- **Evaluator provisioning** (`EVAL_ENABLED=true`):

```bash
curl -sS "$BASE_URL/api/eval/actors" -H 'Content-Type: application/json' \
  -d '{"riders":100,"restaurants":5,"customers":20,"near":{"lat":23.3441,"lng":85.3096},"rider_capacity":2}'
```

Returns `{riders:[{id,token,capacity}],restaurants:[{id,token}],customers:[{id,token}]}`. Seed coordinates do not establish online presence — send authenticated pings to `POST /api/riders/{id}/location` every ~5 s. See [docs/API_CONTRACT.md](docs/API_CONTRACT.md) for all payloads, status codes, and webhook signing rules (`X-Signature: t=UNIX_SECONDS,v1=HMAC_SHA256(t + "." + raw_body)`).

## Reproducible verification & workload commands

```powershell
# Full unit + Testcontainers integration suite (85 tests)
.\mvnw.cmd -B -ntp clean verify

# G2 200-order & official 300-order workloads (production 30 s offer / 60 s heartbeat defaults)
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/phase6.ps1 -Orders 200
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/phase6.ps1 -Orders 300
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/phase6.ps1 -Orders 300 -Bonuses

# Dense pickup benchmark (200 riders across offline, full, pre-offered, available rings)
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/phase6-dense.ps1

# Local demonstration of batching, surge-aware assignment, and rate-limit headers
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/phase7-bonus-demo.ps1

# Same smoke client with explicit loopback HTTP allowance, in fresh Compose
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/phase7-bonus-demo.ps1 -Smoke
```

## Production & local benchmark results

### Verified Azure production results (`af8ffc9`)

Single Azure Ubuntu VM (`2` vCPU, `4` GiB RAM) over public HTTPS via Caddy, `300` orders, `100` riders, `1,700` location pings, all 3 bonuses enabled (`RATE_LIMIT_DEFAULT_MAX=600`):

| Metric | Azure production result |
|---|---:|
| Order submission / full delivery completion | `74.756 s` / `76.344 s` |
| Effective throughput | `3.93 orders/sec` |
| Errors / sampled PG lock waiters | `0` / `0` |
| `READY → offer` p50 / p95 / p99 | `599 / 1223 / 2041 ms` |
| `READY → assignment` p50 / p95 / p99 | `1374 / 2634 / 3471 ms` |
| Terminal SSE p95 | `398 ms` |
| Duplicate / capacity / reservation / expired-accept / unreleased / stranded | `0` across all checks |
| Persistence after full container recreation | PostgreSQL retained `300` released assignments; Redis AOF enabled |
| Production end-to-end smoke | Passed: Swagger `/docs` reachable, HTTPS health `UP` after restart, SSE terminal EOF confirmed, ETA `293s → 36s` on movement, AI support `RIDER_EN_ROUTE_TO_PICKUP`, live Groq tool exchange succeeded (`calls=1`) |

*Production caveats*: the production benchmark did **not** kill a worker mid-run and recorded `max_active_per_rider=1` (simultaneous 2-order batching, surge preference, and worker recovery were verified separately below). Redis AOF configuration was verified (`aof_enabled`), without claiming every individual Redis record survived recreation.

### Local benchmark results (Docker Desktop)

All local benchmarks ran on isolated loopback Docker Compose (Windows host, 8 CPUs, 7.64 GiB Docker RAM, PostgreSQL 16, Redis 7, 30 s offer / 60 s heartbeat defaults, mid-run `docker kill` of a second dispatch worker). Full tables in [docs/PHASE_6_RESULTS.md](docs/PHASE_6_RESULTS.md) and [docs/PHASE_5_1_READINESS.md](docs/PHASE_5_1_READINESS.md).

| Workload | Submit / Complete | Throughput | Errors / Sampled lock waiters | `READY → offer` p50 / p95 / p99 | `READY → assign` p50 / p95 / p99 | Invariant violations |
|---|---:|---:|---:|---:|---:|---:|
| G2: 200 orders / 100 riders | `49.79 / 51.52 s` | `3.88/s` | `0 / 0` | `610.7 / 1538.0 / 2164.0 ms` | `1544.2 / 3918.4 / 4717.0 ms` | `0` |
| 300 orders / 100 riders (defaults) | `74.77 / 76.53 s` | `3.92/s` | `0 / 0` | `611.1 / 1619.2 / 4121.4 ms` | `1403.1 / 2987.7 / 5492.5 ms` | `0` |
| 300 orders / 100 riders (all bonuses) | `74.77 / 76.81 s` | `3.91/s` | `0 / 0` | `620.1 / 1622.9 / 3068.6 ms` | `1572.9 / 3808.0 / 5554.3 ms` | `0` |

**Dense-pickup optimization (200 riders, 25 concurrent READY orders):**

| Metric | Before | After | Change |
|---|---:|---:|---:|
| Burst to all 25 offered | `10,168.97 ms` | `2,921.23 ms` | **3.48× faster** |
| `READY → offer` p50 / p95 / p99 | `4451.6 / 9042.0 / 9544.2 ms` | `1076.8 / 1383.4 / 1427.7 ms` | **4.13× / 6.54× / 6.69× faster** |
| PostgreSQL commits / Redis commands | `2,010 / 6,714` | `313 / 499` | **6.42× / 13.45× fewer** |

**Historical Phase 5.1 development measurements**: Rider ping p50/p95 `28.16 / 42.73 ms`, READY p50/p95 `35.83 / 50.19 ms`, rider movement to SSE p50/p95 `35.27 / 60.17 ms`, live Groq (`openai/gpt-oss-20b`) provider exchange `1746.81 ms` (full request `1823.63 ms`).

## Concurrency guarantees, failure recovery & AI tool calling

- **Strict lock order**: `orders` → `riders` → `dispatch_offers` → `assignments`; relays lock only one outbox/job row and never take business locks.
- **Durable idempotency & webhooks**: `READ COMMITTED` winner check on `(customer_id, idempotency_key)`; HMAC-SHA256 raw-body verification before JSON parsing; atomic `webhook_events` claim; payment & cancellation commute.
- **At-least-once recovery**: `ORDER_READY` outbox + `dispatch_jobs` commit with `READY`; Redis Streams consumer group with `XAUTOCLAIM` recovery (60 s) and periodic SQL re-enqueueing cover worker crashes and lost stream entries.
- **Bounded SSE**: `X-Accel-Buffering: no`, `Cache-Control: no-store`, Redis Pub/Sub invalidations after commit, 5 s authoritative reconciliation, connection caps (256 per instance / 4 per customer), on-demand delivery pool isolating slow clients.
- **Grounded AI support**: Owner authorization before & after provider calls; allowlisted empty-arg tools (`get_order_status`, `get_order_tracking`, `get_delivery_eta`, `get_delay_reason`); 64 KiB body cap, 4 concurrent calls, 512 tokens; deterministic template rendering and automatic `FallbackProvider` on error.

## Bonus features (all opt-in, enabled in `compose.production.yml`)

1. **Route-compatible two-order batching** (`DISPATCH_BATCHING_ENABLED`): checks pickup/drop-off/detour bounds against active assignments **and** unexpired pending reservations under locks; strict 2-order ceiling even when `capacity > 2`. Local demo confirmed `active_assignments=2`, incompatible order rejected (`0`), 3rd order blocked (`0`).
2. **Surge-aware dispatch** (`DISPATCH_SURGE_ENABLED`): computes local `WAITING` `READY` demand vs supply and scales multi-slot capacity preference by `capacityWeightKm * multiplier` (dispatch scoring only; pricing unchanged). Local demo confirmed multi-slot rider received first offer under surge (`demand=4, supply=2, ratio=2.0`).
3. **Distributed API rate limiting** (`RATE_LIMIT_ENABLED`, `RATE_LIMIT_DEFAULT_MAX=600`): atomic Redis Lua fixed-window counter with `X-RateLimit-*`, `Retry-After`, HTTP `429`; invalid/forged Bearer JWT attempts throttled under the `auth` IP quota inside the `unauthorized` entry point; health/docs/eval/webhook exempt; `FORWARD_HEADERS_STRATEGY=native` behind trusted proxies.

## Requirement-to-evidence mapping

| Area | Status | Evidence (production vs local) |
|---|---|---|
| M1 Auth, JWT, BCrypt, roles, `/docs`, gated eval actors | VERIFIED | Local: `SecurityTest`, `FoundationTest`, `EvaluationTest`. Prod: external Swagger `/docs` HTTP 200, evaluator provisioning exercised |
| M2 State machine, idempotency, cancellations | VERIFIED | Local: `OrderApiTest`, `TransitionPolicyTest`. Prod: 300-order lifecycle & end-to-end smoke |
| M3 Redis GEO, 5 s pings, 60 s offline, capacity filter | VERIFIED | Local: `LocationApiTest` (11/11 × 3), `LocationOutageTest`, `LocationSettingsTest`, monotonic `ping.lua`. Prod: 1,700 pings, 0 capacity violations |
| M4 Async dispatch, Streams, recovery, 30 s offers, locks | VERIFIED | Local: `DispatchApiTest` (G1), `scripts/phase6.ps1` (G2 & 300 orders with worker kill). Prod: 300 orders, 0 duplicates/expired/stranded |
| M5 Owner-only SSE, live location & ETA | VERIFIED | Local: `TrackingApiTest`, `EtaServiceTest`, `TrackingBackpressureTest`. Prod: SSE terminal EOF, p95 `398 ms`, ETA `293s → 36s` |
| M6 Raw-body HMAC webhook, freshness, deduplication | VERIFIED | Local: `WebhookVerifierTest`, `OrderApiTest`. Prod: signed webhooks across 300 orders & smoke |
| M7 Grounded AI support, scoped tools, Groq + fallback | VERIFIED | Local: `GroqProviderTest`, `BoundedBodySubscriberTest`, `SupportServiceTest`. Prod: `RIDER_EN_ROUTE_TO_PICKUP`, live Groq exchange (`calls=1`) |
| Engineering (migrations, tests, CI, docs) | VERIFIED | **85 tests passing**, `V1`–`V5` immutable, GitHub CI green, [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md) |
| Bonus A: Route-compatible 2-order batching | VERIFIED (local) | `BonusPolicyTest`, `DispatchBonusApiTest`, `scripts/phase7-bonus-demo.ps1` (`active=2`, far & 3rd blocked). Enabled on Azure; prod run had `max_active_per_rider=1` |
| Bonus B: Surge-aware rider assignment | VERIFIED (local) | `BonusPolicyTest`, `DispatchBonusApiTest`, `scripts/phase7-bonus-demo.ps1` (`demand=4, supply=2`, multi-slot first). Enabled on Azure |
| Bonus C: API rate limiting + invalid JWT throttling | VERIFIED | `RateLimitApiTest`, local & Azure 300-order runs with `RATE_LIMIT_DEFAULT_MAX=600`, single-IP Caddy proxy trust (`172.29.77.2`) |
| Public HTTPS deployment | VERIFIED | Azure VM `https://tomato-live.indiasouthcentral.cloudapp.azure.com` (`af8ffc9`), health `UP` after restart |

## Submission checklist

- [x] Repository accessible: `https://github.com/prashantmishra45/tomato` (default branch `main` at `9d4678b5d40a3e495c4a3b4c5c11a8a6612c5156`)
- [x] Live HTTPS frontend + backend + Swagger `/docs` verified externally (`9d4678b` smoke: `terminal_eof=true`, `pickup_eta=293`, `moved_eta=36`, `support=RIDER_EN_ROUTE_TO_PICKUP`)
- [x] Production `.env` file permissions `600 root root`; zero secrets or build artifacts tracked in Git
- [x] 85 backend tests + 14 frontend tests & GitHub Actions CI green on `9d4678b` (`52078462472`)
- [x] 300-order / 100-rider Azure workload (`af8ffc9`) and full local Compose E2E (`9d4678b`) passed with 0 invariant violations
- [x] All 8 confirmed P1/P2 UI QA defects resolved in Phase 8.1 (PR #6)
- [ ] **Manual check:** Confirm effective `AI_LOG_LEVEL=INFO` on the running Azure app container
- [ ] **Manual check:** Confirm from competition rules whether `EVAL_ENABLED=true` must remain on for the evaluation period (and disable afterward)
- [ ] **Manual check:** Rotate temporary Groq dev key if not already rotated before final submission
- [ ] **Manual check:** Submit official competition form fields (repo URL, live URL, walkthrough/demo video if required) before Dec 27, 2026 11:59 PM IST

## Known limitations

- Client-supplied mock INR totals (no authoritative menu catalog); refunds are unsupported.
- Single-host Azure VM (`2` vCPU, `4` GiB RAM) with a single failure domain.
- Production 300-order run did not kill a worker mid-run and recorded `max_active_per_rider=1`; worker crash recovery, simultaneous 2-order batching, and surge preference were verified locally.
- Redis AOF is enabled (`aof_enabled`), without claiming every individual Redis record survived container recreation.
- ETA uses Haversine distance × road multiplier (`1.3`) ÷ assumed speed (`20 km/h`) without live traffic.
- One earlier local 300-order `-Bonuses` run hit a transient `ACCEPTED` client timeout before failure diagnostics; subsequent local and Azure runs passed cleanly.
- Redis outage fails closed on location/dispatch while the rate limiter fails open with a metric counter.
- **No CORS configured**: a separate Phase 8 browser frontend must either be served same-origin behind Caddy or add explicit origin-restricted CORS.
- Effective `AI_LOG_LEVEL=INFO` on the running container still needs confirmation.

See [docs/PROGRESS.md](docs/PROGRESS.md), [docs/PHASE_6_RESULTS.md](docs/PHASE_6_RESULTS.md), [docs/PHASE_5_1_READINESS.md](docs/PHASE_5_1_READINESS.md), and [docs/AI_USAGE_LOG.md](docs/AI_USAGE_LOG.md) for complete evidence and history.
