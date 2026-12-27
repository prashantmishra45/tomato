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

Java 21 · Spring Boot 3.5 · Maven Wrapper · Spring MVC / Security OAuth2 Resource Server (HS256 JWT) · BCrypt · Spring Data JPA · Flyway (`V1`–`V5`) · PostgreSQL 16 · Spring Data Redis · Redis 7 (GEO, Streams, Pub/Sub, Lua) · Server-Sent Events · Optional Groq tool calling (`openai/gpt-oss-20b`) · springdoc OpenAPI (`/docs`) · Actuator (`/actuator/health`) · Docker / Compose / Render Blueprint · JUnit 5 & Testcontainers · GitHub Actions.

## Deploy for ₹0 on Render, Neon and Groq

**Public HTTPS verification is pending.** This is an evaluation configuration. Local test timings below use Docker Desktop. No hosted capacity or uptime has been measured.

1. After review, use the approved revision containing [render.yaml](render.yaml). In [Neon](https://console.neon.tech/) create a **Free** project with PostgreSQL **16**, preferably AWS Singapore. Expand **Postgres database** in **Services** to choose version 16. Choose **Connect**, select the primary branch, database and owner role, and turn **connection pooling off**. Copy the host alone (no scheme, port or path), database name, role and raw password separately. The `neon` Spring profile uses port 5432, PostgreSQL JDBC `verify-full` and the Java trust store. Flyway uses this direct connection and applies V1–V5 at startup. Neon uses a public TLS endpoint. Grant credentials only to the application and authorized operators. [Neon TLS](https://neon.com/docs/connect/connect-securely)
2. Create a new key in a [Groq Free organization](https://console.groq.com/keys). Use a fresh key dedicated to this deployment. The selected model is `openai/gpt-oss-20b`. Each tool exchange may consume multiple requests. Check organization limits before a demo. The published Free model limits include 10 requests per minute and 100 per day. A blank key, timeout, invalid tool call or provider refusal selects deterministic support. [Groq limits](https://console.groq.com/docs/rate-limits)
3. In a [Render](https://dashboard.render.com/) **Hobby** workspace without a payment method, confirm the single free Key Value slot is available. Choose **New → Blueprint**, connect this repository and select the reviewed branch and root `render.yaml`. Confirm exactly two Singapore resources, both **Free**, with an estimated cost of **$0**. Stop if a payment or upgrade is required. Use the supplied private Key Value URL binding. External access is blocked. The deployment uses no Render database or disk.
4. Fill the prompted environment variables using the table below. Render only prompts for `sync: false` values on initial creation. On an existing service use **Environment** to update them. Keep secrets out of commands, Git, logs and screenshots. Apply the Blueprint and wait for the deploy to become healthy. [Blueprint reference](https://render.com/docs/blueprint-spec)

| Dashboard field | Value |
|---|---|
| DB_HOST, DB_NAME, DB_USER, DB_PASSWORD | Four direct Neon connection fields from step 1. Use the literal password, without URL encoding |
| JWT_SECRET | Base64 of 32 fresh random bytes, generated locally with a password manager or the PowerShell function below |
| PAYMENT_WEBHOOK_SECRET | Exact evaluator-provided signing secret during evaluation. For private rehearsal use a separate random secret and supply the same value to the smoke client |
| GROQ_API_KEY | Fresh Groq Free key from step 2 |
| EVAL_ENABLED | Enter `false` initially. Change to `true` only for smoke and evaluation. Anyone can mint persistent actors and JWTs while enabled |

5. Open the actual service HTTPS origin followed by `/actuator/health`, `/docs` and `/v3/api-docs`. Expect UP and a working Swagger UI. Verify the service uses HTTPS links and confirm the ingress client addresses before relying on IP quotas. Render uses Tomcat native forwarding with its internal proxy defaults. Override `SERVER_TOMCAT_REMOTEIP_INTERNALPROXIES` only for verified proxy ranges. Direct access defaults to forwarding disabled.
6. Enable evaluation temporarily. On a quiet deployment with no competing nearby riders, use Node 22+ and inject the payment secret into the local process. In PowerShell 7, run the following with the actual Render URL. The smoke creates real actors and one paid delivery. Log the result and check Groq usage separately because a grounded answer can also come from fallback.

```powershell
$env:BASE_URL = 'https://YOUR-SERVICE.onrender.com'
$env:PAYMENT_WEBHOOK_SECRET = Read-Host 'Webhook signing secret' -MaskInput
try {
    node scripts/phase7-prod-smoke.mjs
    if ($LASTEXITCODE) { throw 'HTTPS smoke failed' }
} finally {
    Remove-Item Env:PAYMENT_WEBHOOK_SECRET
}
```

7. Leave evaluation enabled only through the evaluator window, then set it to `false` and redeploy. Existing bearer tokens last up to two hours. Rotate temporary credentials after evaluation. Record the exact deployed SHA, URL, date, provider result and stream closure before claiming public verification.

### Free-tier limits

- Web service memory is 512 MB with 0.1 CPU. The Blueprint caps heap at 224 MiB, uses Serial GC, 512 KiB thread stacks, 32 Tomcat workers, two dispatch workers and 64 SSE subscriptions per process. The 15-minute inbound idle cutoff pauses background work and disconnects streams. Allow for a cold start before evaluation and reconnect SSE for fresh state. A workspace shares 750 free web hours per month. Watch build minutes and outbound traffic, including traffic to Neon and Groq. Excess usage can suspend services. [Render Free](https://render.com/docs/free) · [Compute plans](https://render.com/docs/compute-plans)
- Hikari permits five direct connections with zero minimum idle and 60 s idle retirement. The relay checks outbox and due jobs every second and expiry every two seconds. This reduces idle queries but keeps Neon active while the app runs. Even at 0.25 CU, 100 CU-hours covers about 400 active hours. Avoid artificial keep-alives. Monitor the monthly 100 CU-hours and 5 GB public transfer per project and the 1 GB database storage allowance in the console. [Neon Free limits](https://neon.com/docs/introduction/plans)
- Free Key Value has 25 MB, 50 connections, no persistence and `noeviction`. A full store can reject writes. Restart clears GEO, heartbeats, stream messages, rate counters and transient notifications. PostgreSQL retains jobs, offers, payments and assignments. Workers republish due jobs and riders must ping again. SSE reconciles from SQL and Redis. [Key Value](https://render.com/docs/key-value) · [Private networking](https://render.com/docs/private-network)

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

Open [Swagger UI](http://localhost:8080/docs), [OpenAPI JSON](http://localhost:8080/v3/api-docs), and [health](http://localhost:8080/actuator/health). See [.env.example](.env.example) for local variables and [render.yaml](render.yaml) for hosted overrides.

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
# Full unit + Testcontainers integration suite (84 tests)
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

## Actual benchmark results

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
- **Bounded SSE**: `X-Accel-Buffering: no`, `Cache-Control: no-store`, Redis Pub/Sub invalidations after commit, 5 s authoritative reconciliation, connection caps (256 local or 64 hosted per instance / 4 per customer), on-demand delivery pool isolating slow clients.
- **Grounded AI support**: Owner authorization before & after provider calls; allowlisted empty-arg tools (`get_order_status`, `get_order_tracking`, `get_delivery_eta`, `get_delay_reason`); 64 KiB body cap, 4 concurrent calls, 512 tokens; deterministic template rendering and automatic `FallbackProvider` on error.

## Bonus features (all opt-in, enabled in `render.yaml`)

1. **Route-compatible two-order batching** (`DISPATCH_BATCHING_ENABLED`): checks pickup/drop-off/detour bounds against active assignments **and** unexpired pending reservations under locks; strict 2-order ceiling even when `capacity > 2`. Local demo confirmed `active_assignments=2`, incompatible order rejected (`0`), 3rd order blocked (`0`).
2. **Surge-aware dispatch** (`DISPATCH_SURGE_ENABLED`): computes local `WAITING` `READY` demand vs supply and scales multi-slot capacity preference by `capacityWeightKm * multiplier` (dispatch scoring only; pricing unchanged). Local demo confirmed multi-slot rider received first offer under surge (`demand=4, supply=2, ratio=2.0`).
3. **Distributed API rate limiting** (`RATE_LIMIT_ENABLED`, `RATE_LIMIT_DEFAULT_MAX=600`): atomic Redis Lua fixed-window counter with `X-RateLimit-*`, `Retry-After`, HTTP `429`; invalid/forged Bearer JWT attempts throttled under the `auth` IP quota inside the `unauthorized` entry point; health/docs/eval/webhook exempt; `FORWARD_HEADERS_STRATEGY=native` behind trusted proxies.

## Local requirement evidence

| Area | Status | Evidence |
|---|---|---|
| M1 Auth, JWT, BCrypt, roles, `/docs`, gated eval actors | VERIFIED | `SecurityTest`, `FoundationTest`, `EvaluationTest` |
| M2 State machine, idempotency, cancellations | VERIFIED | `OrderApiTest`, `TransitionPolicyTest` |
| M3 Redis GEO, 5 s pings, 60 s offline, capacity filter | VERIFIED | `LocationApiTest`, `LocationOutageTest`, `LocationSettingsTest` |
| M4 Async dispatch, Streams, recovery, 30 s offers, locks | VERIFIED | `DispatchApiTest` (G1), `scripts/phase6.ps1` (G2 & 300 orders) |
| M5 Owner-only SSE, live location & ETA | VERIFIED | `TrackingApiTest`, `EtaServiceTest`, `TrackingBackpressureTest`, `X-Accel-Buffering: no` |
| M6 Raw-body HMAC webhook, freshness, deduplication | VERIFIED | `WebhookVerifierTest`, `OrderApiTest` |
| M7 Grounded AI support, scoped tools, Groq + fallback | VERIFIED | `GroqProviderTest`, `BoundedBodySubscriberTest`, `SupportServiceTest`, Phase 5.1 live Groq run |
| Engineering (migrations, tests, CI, docs) | VERIFIED | 84 tests passing, `V1`–`V5` immutable, GitHub Actions, `docs/WALKTHROUGH.md` |
| Bonus A/B/C (batching, surge, rate limiting) | VERIFIED | `BonusPolicyTest`, `DispatchBonusApiTest`, `RateLimitApiTest`, `scripts/phase7-bonus-demo.ps1`, 300-order all-bonuses run |
| Public HTTPS deployment | PENDING | Run the HTTPS smoke on the deployed revision |

## Known limitations

- Client-supplied mock INR totals (no authoritative menu catalog); refunds are unsupported.
- Single-host loopback benchmarks (300 orders paced at 250 ms).
- ETA uses Haversine distance × road multiplier (`1.3`) ÷ assumed speed (`20 km/h`) without live traffic.
- One earlier 300-order `-Bonuses` run hit a transient `ACCEPTED` client timeout before failure diagnostics; the re-run passed cleanly (`76.81 s`, `0` errors).
- Redis outage fails closed on location/dispatch while the rate limiter fails open with a metric counter.
- Live public Render URL and rotated Groq key must be supplied after Blueprint deployment (never committed to Git).

See [docs/PROGRESS.md](docs/PROGRESS.md), [docs/PHASE_6_RESULTS.md](docs/PHASE_6_RESULTS.md), [docs/PHASE_5_1_READINESS.md](docs/PHASE_5_1_READINESS.md), and [docs/AI_USAGE_LOG.md](docs/AI_USAGE_LOG.md) for complete evidence and history.
