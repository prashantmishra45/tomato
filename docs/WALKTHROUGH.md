# Tomato Live — 20-Minute Evaluation Walkthrough

Concise guide to explain architecture, invariants, concurrency, failure recovery, AI grounding, performance, and trade-offs.

## 1. Architecture at a glance (2 min)

- **Modular monolith**: Single Java 21 / Spring Boot 3.5 deployable (`com.tomatolive`) with PostgreSQL 16 (durable source of truth) and Redis 7 (ephemeral high-frequency GEO, Streams, Pub/Sub, rate-limit counters). No Kafka, Kubernetes, or microservices.
- **Target scale**: 50,000 orders/day in one city (~0.6 orders/s mean; validated locally at ~3.9 orders/s burst with 100 moving riders and 300 orders).
- **Package boundaries**: `auth`, `user`, `restaurant`, `rider`, `order`, `payment`, `location`, `dispatch`, `tracking`, `support`, `ai`, `evaluation`, `common`.

## 2. Database schema & Flyway migrations (2 min)

Immutable versioned migrations `V1`–`V5` (Hibernate `ddl-auto: validate`):
- **V1**: `users` (UUID PK, canonical unique email, role, BCrypt hash), `restaurants` and `riders` sharing the user's UUID PK via 1:1 FK. Riders store `capacity`, `active_assignments`, and simulation-only seed coordinates.
- **V2**: `orders` (customer/restaurant FKs, snapshotted pickup & delivery coordinates, `NUMERIC(14,2)` INR total, `status`, `payment_status`, `idempotency_key`, `fingerprint`) + `order_status_history`. Unique `(customer_id, idempotency_key)`.
- **V3**: `payments` (unique successful payment per order) + `webhook_events` (deduplicated provider event IDs + SHA-256 fingerprint, no raw payload stored).
- **V4**: `outbox_events` with partial unique index enforcing at most one `ORDER_READY` event per order.
- **V5**: `dispatch_jobs`, `dispatch_offers` (unique partial index `pending_order` plus lookup indexes `pending_rider` and `offer_expiry`), and `assignments` (composite FK to `dispatch_offers(id, order_id, rider_id)`, historical rows retained via `released_at`).

## 3. Idempotency & payment webhook security (3 min)

- **Order creation**: Under `READ COMMITTED`, `INSERT ... SELECT ... ON CONFLICT (customer_id, idempotency_key) DO NOTHING`. A competing writer waits for the winner; if committed, a separate `SELECT` sees the winner and compares the SHA-256 request fingerprint (409 on payload mismatch, 200 on equivalent retry, 201 on create).
- **Payment webhook**: HMAC-SHA256 over `timestamp + "." + raw_body_bytes` with `PAYMENT_WEBHOOK_SECRET`, verified in constant time **before JSON parsing**, with ±300 s freshness tolerance (`PAYMENT_WEBHOOK_TOLERANCE_SECONDS`). Inside the locked order transaction, `webhook_events` claims the provider ID atomically. Payment and cancellation commute (neither erases the other's evidence).

## 4. Transactional outbox & Redis Streams recovery (3 min)

- Transitioning `ACCEPTED → READY` commits the order status, history row, `outbox_events` row (`ORDER_READY`), and `dispatch_jobs` row (`WAITING`) **in one PostgreSQL transaction**. HTTP never selects or waits for a rider.
- `DispatchRelay` polls outbox rows with `FOR UPDATE SKIP LOCKED` and publishes to Redis Stream `tomato:dispatch:jobs` (capped at 4,096 entries). A second relay path re-publishes due `WAITING` jobs (`next_publish <= statement_timestamp()`), advancing `next_publish` by 10 s — locking **only** the job row, never business locks.
- Workers consume via one Redis consumer group (`tomato-dispatch-workers`), reclaiming abandoned pending messages via `XAUTOCLAIM` after `DISPATCH_PENDING_RECOVERY_SECONDS` (60 s). `XACK` + `XDEL` execute together after a durable outcome. At-least-once delivery is made safe by order locks, due-job state checks, and SQL uniqueness.

## 5. Lock ordering, offer deadlines & capacity enforcement (3 min)

- **Strict global lock order**: `orders` → `riders` → `dispatch_offers` → `assignments`. Business changes to `dispatch_jobs` are serialized by the `orders` row lock. Relays never acquire business locks.
- **Presence & discovery**: Redis stores `tomato:location:{riders}:geo` and `tomato:location:{riders}:heartbeat` in the same `{riders}` hash slot, updated atomically with Redis server `TIME` via `ping.lua`. Offline cutoff (`age >= 60 s`) is enforced on read independent of cleanup. Seed coordinates never establish presence.
- **Advisory pending-offer filter (Phase 6)**: `DispatchStore.pendingCounts()` queries unexpired pending counts in batches of 256 before opening lock transactions — cutting dense-pickup `READY → offer` p99 from **9.54 s to 1.43 s** and PG commits from **2,010 to 313**. Every offer is still revalidated under locks.
- **Atomic acceptance**: After verifying Redis freshness, `AssignmentService.accept()` uses one PostgreSQL timestamp in the conditional offer update. It requires PENDING and an acceptance instant strictly before expiry. The same transaction inserts the assignment and increments `active_assignments` (guarded by `active_assignments < capacity`). Replays return the existing assignment; late accepts return `409`. Delivery releases the slot once inside the order transition transaction.

## 6. Real-time SSE tracking & ETA (2 min)

- `GET /api/orders/{id}/track` authorizes the owning `CUSTOMER` before opening the stream and sets `Cache-Control: no-store` and `X-Accel-Buffering: no` to discourage proxy buffering. The public smoke must observe the first frame before sending payment.
- State mutations publish UUID invalidations **after commit** (and rider pings after Redis write) via Redis Pub/Sub. Clients receive full reconciled snapshots, so dropped notifications self-heal via periodic reconciliation (default 5 s).
- Bounded per-instance (`256` on the VM) and per-customer (`4`) connection caps return `429`. An on-demand delivery pool isolates stalled clients: a separate 8-permit refresh gate is released before socket writes, and each subscriber holds at most one delivery task and one dirty flag.
- **ETA assumptions**: Haversine straight-line distance × road multiplier (`1.3`) ÷ assumed speed (`20 km/h`), plus `120 s` pickup buffer before pickup. No live traffic feed; stale/offline or terminal orders suppress position and ETA.

## 7. Grounded AI customer support (2 min)

- `POST /api/support/ask` authorizes ownership **before** invoking any provider and re-fetches fresh owner-checked facts **after** any network-capable call.
- Optional Groq integration (`AI_PROVIDER=GROQ`, model `openai/gpt-oss-20b`) runs allowlisted empty-arg tools (`get_order_status`, `get_order_tracking`, `get_delivery_eta`, `get_delay_reason`) bound to the owner-checked snapshot (omitting exact coordinates, customer IDs, and secrets).
- Responses are capped at 64 KiB during body consumption, 4 concurrent exchanges, 4 tool calls, 512 tokens, and a single exchange deadline. The model selects only an emphasis label (`STATUS`, `ETA`, `DELAY`); backend templates render every factual claim. Any provider failure falls back cleanly to `FallbackProvider`.

## 8. Bonus features (1.5 min)

All opt-in via environment variables (disabled by default in `application.yml`, enabled in the Azure stack):
- **Route-compatible two-order batching**: `RouteBatchPolicy` checks pickup gap (`≤ 1.0 km`), drop-off gap (`≤ 2.0 km`), best two-stop detour (`≤ 2.5 km`), and a strict 2-order ceiling. `DispatchProcessor.issue()` checks `reservedRoutes()` (active assignments + other unexpired `PENDING` offers) under locks; `AssignmentService.accept()` revalidates active assignments.
- **Surge-aware dispatch**: `SurgePolicy` compares nearby `WAITING` `READY` demand vs available supply; at or above `1.5`, shifts effective distance by `(freeSlots - 1) × capacityWeightKm × multiplier` (dispatch scoring only, never alters order pricing).
- **Distributed API rate limiting**: `RateLimitFilter` runs an atomic Redis Lua fixed-window counter (`X-RateLimit-*`, `Retry-After`, HTTP `429`), keys authenticated requests by JWT `sub`, keys unauthenticated and **invalid/forged Bearer JWT failures** by IP inside the `unauthorized` entry point without weakening JWT checks, exempts health/docs/eval/webhook, and uses `server.forward-headers-strategy=native` behind trusted reverse proxies.

## 9. Performance evidence & honest trade-offs (1.5 min)

- **85 automated tests pass** (0 failures, 0 errors, 0 skips; GitHub CI green on `af8ffc9`) with real PostgreSQL 16 & Redis 7 Testcontainers.
- **Live Azure production (`https://tomato-live.indiasouthcentral.cloudapp.azure.com`, 2 vCPU / 4 GiB RAM)**:
  - Latest deployed revision: `9d4678b5d40a3e495c4a3b4c5c11a8a6612c5156` (includes Phase 8 React SPA PR #5 and Phase 8.1 UI hardening PR #6; post-merge CI `52078462472` SUCCESS, `85` backend + `14` frontend tests).
  - Final Azure smoke on `9d4678b`: **PASSED** (`terminal_eof=true`, `pickup_eta=293`, `moved_eta=36`, `support=RIDER_EN_ROUTE_TO_PICKUP`).
  - Historical 300-order production benchmark (`af8ffc9`): 300 orders / 100 riders / 1,700 pings: `74.756 s` submit, `76.344 s` complete (`3.93 orders/s`), `0` errors, `0` sampled lock waiters, `0` invariant violations.
  - `READY → offer` p50/p95/p99: `599 / 1,223 / 2,041 ms`; `READY → assignment`: `1,374 / 2,634 / 3,471 ms`; terminal SSE p95: `398 ms`.
  - Earlier production smoke (`af8ffc9`): Swagger `/docs` reachable, SSE terminal EOF confirmed, ETA `293s → 36s` on movement, AI support `RIDER_EN_ROUTE_TO_PICKUP`, live Groq tool exchange (`calls=1`), health `UP` after restart.
  - Caveats: production benchmark did not kill a worker mid-run and recorded `max_active_per_rider=1`; Redis AOF enabled without claiming every Redis key survived recreation.
- **Local Docker Desktop benchmarks**:
  - 300-order / 100-rider (defaults, mid-run `docker kill`): `74.77 s` submit, `76.53 s` complete, `0` errors, `0` sampled lock waiters, `READY → offer` p50/p95/p99 `611 / 1,619 / 4,121 ms`, `READY → assignment` `1,403 / 2,988 / 5,492 ms`, `0` invariant violations.
  - 300-order all-bonuses (`RATE_LIMIT_DEFAULT_MAX=600`): `74.77 s` submit, `76.81 s` complete, `0` errors, `0` sampled lock waiters, `46,471` Redis commands (vs `20,565` without rate limiting), `0` invariant violations.
  - Dense-pickup optimization (200 riders, 25 burst orders): `READY → offer` p50 `4.45 s → 1.08 s`, p99 `9.54 s → 1.43 s`, PG commits `2,010 → 313`.
- **Known trade-offs**: client-supplied mock INR totals (no menu catalog); no refunds; single-host VM; `GEOPOS` introduces minor coordinate quantization; Haversine ETA lacks live traffic; Redis outage fails closed on location/dispatch while rate limiter fails open with metric.

## Hosting and recovery checks

Use the [Azure runbook](AZURE.md) to operate the Ubuntu VM (`compose.production.yml`, Caddy ingress, `internal: true` storage network, named volumes, restart policies, Redis AOF + `noeviction`). PostgreSQL retained all 300 released assignments after full container recreation in production. Separate local recovery demo (`scripts/phase7-bonus-demo.ps1`) verified recovery after complete cache loss. Confirm effective `AI_LOG_LEVEL=INFO` on the running container and follow the competition rules for `EVAL_ENABLED`.

## 10. Frontend demonstration sequence (3–4 min)

1. **Landing (`/`)**: Show the live `API UP` indicator (`GET /actuator/health`), role portals, and clearly labeled **historical** Azure benchmark snapshot (`af8ffc9`).
2. **End-to-End Demo Flow (`/demo`)**: Provision isolated demo actors (`1C / 1K / 2R`) via `POST /api/eval/actors` (if enabled), send a rider GPS ping, and create a ₹500 mock order with `Idempotency-Key`. Highlight that `PAYMENT_WEBHOOK_SECRET` is never exposed in browser code — execute the copyable HMAC-signed CLI command externally.
3. **Restaurant Portal (`/restaurant`)**: Refresh status to confirm `Payment: Verified`, accept the order, and mark `READY` (commits outbox + dispatch job atomically). Note that wrong-role navigation to `/rider` is blocked by `RoleGate`.
4. **Rider Portal (`/rider`)**: Switch to Rider #1, toggle **Go Online (5s Pings)**, accept the dispatched offer (noting the approximate `~30s` timer since the API omits `expires_at`), and optionally enable clearly labeled GPS simulation.
5. **Customer Portal (`/customer`)**: Show live `SSE: connected` tracking (via `fetch()` + `ReadableStream`), Leaflet map, ETA labeled as an estimate, and ask `"Where is my order right now?"` on `POST /api/support/ask` to show grounded backend facts (`RIDER_EN_ROUTE_TO_PICKUP`).
6. **Operations (`/ops`) & Engineering (`/engineering`) & Architecture (`/architecture`)**: Contrast live session-scoped order status/movement/ops log on `/ops` against historical Azure production charts on `/engineering`, then walk through the interactive architecture explorer. Finish on Rider (`Pick Up` → `Deliver`) and show Customer receiving `SSE: terminal` (`DELIVERED`).
