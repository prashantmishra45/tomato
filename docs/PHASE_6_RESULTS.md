# Phase 6 validation results

All runs used isolated Docker Compose stacks bound to `127.0.0.1` with ephemeral credentials, PostgreSQL 16 (`postgres:16-alpine`), Redis 7 (`redis:7-alpine`), production-default `DISPATCH_OFFER_TIMEOUT_SECONDS=30`, `RIDER_OFFLINE_TIMEOUT_SECONDS=60`, and deterministic `AI_PROVIDER=FALLBACK`. V1–V5 migrations remain unchanged.

## Environment

- Host Docker Engine: `29.8.0`, `8` CPUs, `7.64 GiB` (`8207859712` bytes) memory available to Docker Desktop
- Runtime: Java `21.0.12`, Maven Wrapper `3.9.11`, Node `v24.19.0`, Windows 10/11
- Mode: Single-host loopback Compose (`app-1` handling HTTP + dispatch + SSE, plus a second dispatch worker container killed mid-run during 200/300-order workloads)

## Reproduction commands

```powershell
# Full unit and Testcontainers integration suite (G1 races + bonus suites)
# Set JAVA_HOME to your JDK 21 installation before running the wrapper.
.\mvnw.cmd -B -ntp clean verify

# G2 200-order workload (100 moving riders, worker kill mid-run, slow + healthy SSE)
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/phase6.ps1 -Orders 200

# Official 300-order workload (< 120 s submission, 100 moving riders, worker kill mid-run)
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/phase6.ps1 -Orders 300

# Official 300-order workload with all three bonuses enabled (batching, surge, rate limiting)
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/phase6.ps1 -Orders 300 -Bonuses

# Dense pickup area benchmark (200 riders: 50 offline, 50 full, 50 pre-offered, 50 available)
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/phase6-dense.ps1

# Phase 5 tracking/support smoke check on the final image
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/phase6.ps1 -Smoke
```

## Full test suite (G1 + bonus + Phase 6.1 hardening)

- Command: `.\mvnw.cmd -B -ntp clean verify`
- Result: **81 tests run, 0 failures, 0 errors, 0 skips** (`BUILD SUCCESS`, `02:31 min`)
  - 72 preserved baseline tests (including G1 dispatch races in `DispatchApiTest`, payment/idempotency in `OrderApiTest`, location/outage in `LocationApiTest` / `LocationOutageTest`, SSE/backpressure in `TrackingApiTest` / `TrackingBackpressureTest`, AI support in `SupportServiceTest` / `GroqProviderTest` / `BoundedBodySubscriberTest`)
  - 2 unit tests in `BonusPolicyTest` (including surge multiplier scaling assertion)
  - 4 Testcontainers integration tests in `DispatchBonusApiTest` (including batching compatibility and 2-order ceiling across pending reservations)
  - 3 Testcontainers integration tests in `RateLimitApiTest` (including invalid Bearer JWT `401 → 429` throttling without weakening JWT verification)

## Official workloads (G2 200-order & 300-order)

Each run submits authenticated HTTP calls for actor provisioning, GPS pings every 5 s across 100 moving riders (`capacity=2`), order creation with `Idempotency-Key`, HMAC-signed payment webhooks, restaurant `ACCEPTED` and `READY` transitions, rider offer polling, concurrent duplicate offer acceptance (`Promise.all([accept(), accept()])` every 20th completion), `PICKED_UP`, `DELIVERED`, and 12 SSE tracking streams (4 deliberately unread slow peers, 8 healthy peers asserting terminal `DELIVERED` events). A second dispatch worker container sharing PostgreSQL and Redis is forcibly terminated (`docker kill`) at `done >= count/2`.

| Metric | 200 orders (Codex) | 300 orders (pre-opt) | 300 orders (final, defaults) | 300 orders (all bonuses on) |
|---|---:|---:|---:|---:|
| Submission duration | `49,789.58 ms` | `74,784.09 ms` | `74,767.55 ms` | `74,765.01 ms` |
| Delivery completion duration | `51,524.00 ms` | `76,749.22 ms` | `76,530.29 ms` | `76,811.85 ms` |
| Effective throughput | `3.88 orders/s` | `3.91 orders/s` | `3.92 orders/s` | `3.91 orders/s` |
| HTTP errors | `0` | `0` | `0` | `0` |
| Worker killed & recovered | `true` | `true` | `true` | `true` |
| Movement rounds / pings | `12` / `1,200` | `17` / `1,700` | `17` / `1,700` | `17` / `1,700` |
| Redis commands processed | `14,382` | `20,795` | `20,565` | `46,471` |
| PG lock samples / peak waiters / waiting samples | `49` / `0` / `0` | `67` / `1` / `1` | `76` / `0` / `0` | `76` / `0` / `0` |
| `READY → offer` p50 / p95 / p99 (ms) | `610.66 / 1,538.00 / 2,163.97` | `667.57 / 1,618.10 / 3,765.89` | `611.14 / 1,619.16 / 4,121.38` | `620.09 / 1,622.87 / 3,068.58` |
| `READY → assignment` p50 / p95 / p99 (ms) | `1,544.24 / 3,918.40 / 4,717.03` | `1,585.15 / 4,916.14 / 7,108.80` | `1,403.06 / 2,987.68 / 5,492.45` | `1,572.86 / 3,807.96 / 5,554.32` |
| Terminal SSE delivery (n=8) p50 / p95 (ms) | `230.55 / 790.77` | `260.83 / 464.09` | `85.05 / 492.95` | `87.25 / 479.87` |

### HTTP latency distribution (final 300-order run, ms)

| Operation | Samples | p50 | p95 | p99 |
|---|---:|---:|---:|---:|
| `ping` | `1,700` | `44.23` | `239.56` | `436.26` |
| `offers` | `5,800` | `18.76` | `71.92` | `150.50` |
| `create` | `300` | `37.93` | `201.65` | `389.17` |
| `webhook` | `300` | `26.65` | `154.72` | `460.16` |
| `ACCEPTED` | `300` | `22.83` | `131.51` | `265.29` |
| `READY` | `300` | `23.46` | `139.71` | `274.98` |
| `accept` (includes concurrent dupes) | `331` | `38.65` | `191.32` | `294.77` |
| `PICKED_UP` | `300` | `27.03` | `113.65` | `255.59` |
| `DELIVERED` | `300` | `31.48` | `116.84` | `210.26` |
| `actors` | `1` | `815.36` | `815.36` | `815.36` |

### Database invariant audit (all 3 runs)

Checked via `scripts/phase6-audit.sql` after completion:

| Invariant | 200 orders | 300 orders (pre-opt) | 300 orders (final) |
|---|---:|---:|---:|
| Delivered orders | `200` | `300` | `300` |
| Total assignments | `200` | `300` | `300` |
| Duplicate assignments | `0` | `0` | `0` |
| Rider capacity violations (active timeline) | `0` | `0` | `0` |
| Reservation violations (pending + active timeline) | `0` | `0` | `0` |
| Negative `active_assignments` | `0` | `0` | `0` |
| Accepted expired offers (`accepted_at >= expires_at`) | `0` | `0` | `0` |
| Wrong offer deadlines (`<> 30 s`) | `0` | `0` | `0` |
| Unreleased assignments | `0` | `0` | `0` |
| Occupied riders after delivery | `0` | `0` | `0` |
| Pending offers remaining | `0` | `0` | `0` |
| Stranded dispatch jobs | `0` | `0` | `0` |

## Dense pickup optimization (before / after)

Confirmed bottleneck: `DispatchProcessor.process()` scanned every candidate returned by `RiderDiscovery.ranked()`. Because `availableAmong()` filtered only on `active_assignments < capacity`, riders whose remaining slots were already consumed by unexpired `PENDING` offers caused one wasted PostgreSQL transaction (order lock + rider lock + Redis lookup + pending count query) per rider per order.

Fix (`34a0cf5`): added `DispatchStore.pendingCounts(List<UUID>)`, querying `dispatch_offers` in batches of `256` via `rider_id = any(?)` (leveraging partial index `pending_rider`) to skip saturated candidates before opening lock transactions. Full revalidation under order and rider locks inside `DispatchProcessor.issue()` remains unchanged.

Measured with `scripts/phase6-dense.ps1` (1 restaurant, 200 riders in 4 concentric rings: 50 offline nearest with stale heartbeats retained before cleanup, 50 full next, 50 pre-offered next, 50 available farthest; 25 concurrent `READY` orders):

| Metric | Before | After | Change |
|---|---:|---:|---:|
| GEO candidates returned | `200` | `200` | — |
| Redis `GEOSEARCH` CLI p50 / p95 (ms, includes `docker exec` overhead) | `296.39 / 366.31` | `344.52 / 449.17` | noise-bound CLI |
| Burst to all 25 offered (ms) | `10,168.97` | `2,921.23` | **3.48× faster (−71.3%)** |
| `READY → offer` p50 (ms) | `4,451.64` | `1,076.78` | **4.13× faster (−75.8%)** |
| `READY → offer` p95 (ms) | `9,042.01` | `1,383.35` | **6.54× faster (−84.7%)** |
| `READY → offer` p99 (ms) | `9,544.18` | `1,427.74` | **6.69× faster (−85.0%)** |
| PostgreSQL `xact_commit` delta | `2,010` | `313` | **6.42× fewer (−84.4%)** |
| Redis commands delta | `6,714` | `499` | **13.45× fewer (−92.6%)** |
| Max active PG tx duration observed (ms) | `25.69` | `18.17` | −29.3% |
| Total dispatch offers (100 setup + 25 burst) | `136` (11 expired during slow setup) | `125` (exact) | zero wasted retries |
| Peak lock waiters | `0` | `0` | — |
| Offers to offline / full / pre-offered / available | `0 / 0 / 0 / 25` | `0 / 0 / 0 / 25` | 100% accurate |
| Duplicate / capacity / pending+active violations | `0 / 0 / 0` | `0 / 0 / 0` | preserved |
| Container CPU (app / postgres / redis) | `22.69% / 9.91% / 2.28%` | `5.45% / 0.40% / 3.57%` | significantly lower |
| Container memory (app / postgres / redis) | `410.1 / 71 / 5.15 MiB` | `416 / 71.5 / 5.79 MiB` | flat |

## Bonus features implemented (opt-in, default disabled)

All three bonus features are disabled by default to preserve existing contracts and baseline behavior.

| Bonus | Configuration | Implementation & verification |
|---|---|---|
| A. Route-compatible two-order batching | `DISPATCH_BATCHING_ENABLED=false`, `DISPATCH_BATCH_MAX_PICKUP_KM=1.0`, `DISPATCH_BATCH_MAX_DROPOFF_KM=2.0`, `DISPATCH_BATCH_MAX_DETOUR_KM=2.5` | `DispatchBonusSettings`, `RouteBatchPolicy`. `DispatchProcessor.issue()` checks `DispatchStore.reservedRoutes()` (active assignments + other unexpired `PENDING` offers) under the order + rider locks so incompatible offers or a 3rd reservation are never issued. `AssignmentService.accept()` revalidates against active assignments under locks so an unaccepted pending offer cannot block the first valid accept while enforcing the 2-order ceiling. Tested in `BonusPolicyTest` and `DispatchBonusApiTest`. |
| B. Surge-aware rider assignment | `DISPATCH_SURGE_ENABLED=false`, `DISPATCH_SURGE_RATIO_THRESHOLD=1.5`, `DISPATCH_SURGE_MAX_MULTIPLIER=2.0`, `DISPATCH_SURGE_CAPACITY_WEIGHT_KM=0.75` | `SurgePolicy` + `DispatchStore.waitingDemandNear()`. Controls **dispatch assignment scoring only** (does not alter customer order pricing). Below threshold, exact nearest-distance ranking is unchanged; above threshold, `capacityWeightKm * decision.multiplier()` scales the bonus for remaining free capacity (`tomato.dispatch.surge.multiplier` recorded). Tested in `BonusPolicyTest` and `DispatchBonusApiTest`. |
| C. Distributed API rate limiting | `RATE_LIMIT_ENABLED=false`, `RATE_LIMIT_WINDOW_SECONDS=60`, `RATE_LIMIT_DEFAULT_MAX=120`, `RATE_LIMIT_AUTH_MAX=30`, `RATE_LIMIT_SUPPORT_MAX=20`, `RATE_LIMIT_PING_MAX=60` | `RateLimitSettings`, `RateLimitFilter`, `redis/rate-limit.lua`. Registered after `BearerTokenAuthenticationFilter` so JWT `sub` keys authenticated traffic and IP keys unauthenticated auth traffic. The `unauthorized` `AuthenticationEntryPoint` also calls `rejectAuthFailureIfLimited()` so invalid/forged/missing Bearer JWT floods are throttled under the `auth` IP quota (`401 → 429` with `Retry-After`) without weakening JWT checks. Exempts `/actuator/health`, `/docs`, `/swagger-ui/**`, `/v3/api-docs/**`, `/api/payments/webhook`, and `/api/eval/actors`. Fails open with metric on Redis outage. Tested in `RateLimitApiTest`. |

### 300-order all-bonuses run notes

- With `RATE_LIMIT_ENABLED=true` and default `RATE_LIMIT_DEFAULT_MAX=120`, a busy nearest rider polling `/offers` every 1.2 s plus `accept`/`PICKED_UP`/`DELIVERED` legitimately tripped `DELIVERED HTTP 429` (confirming live enforcement). The `-Bonuses` harness sets `RATE_LIMIT_DEFAULT_MAX=600` while keeping `ping=60`, `auth=30`, and `support=20` at defaults.
- One earlier `-Bonuses` run hit a single client `TimeoutError` on `ACCEPTED` after `5m43s` (no app logs captured before teardown); after adding failure diagnostics to `scripts/phase6.ps1`, the re-run completed cleanly in `76.81 s` with `0` errors, `0` lock waiters, `max_active_per_rider=1`, and `0` invariant violations.
- Redis command count rose from `20,565` (bonuses off) to `46,471` (bonuses on), reflecting the per-request atomic Lua rate-limit check.

## Remaining limitations

- All Phase 6 runs executed on a single Windows developer machine over loopback Docker networking; results do not predict multi-region or managed-cloud network latency.
- The 300-order script paces submissions every `250 ms` (~`4 orders/s`) rather than testing a sustained `50+ orders/s` burst.
- `scripts/phase6-dense.mjs` measures `GEOSEARCH` via `docker compose exec redis redis-cli`, so its CLI latency includes container-exec overhead rather than pure in-process Lettuce RTT.
- One transient `ACCEPTED` client timeout occurred during the first `-Bonuses` run before diagnostics were enabled; the subsequent run passed cleanly, and production hosting should include latency/pool monitoring.
- `RateLimitFilter` keys unauthenticated requests and failed JWT attempts by `request.getRemoteAddr()`; behind a reverse proxy, trusted forwarded-header configuration is required before enabling in production.
- Production HTTPS deployment, managed PostgreSQL/Redis persistence, proxy SSE buffering checks, and full submission walkthrough docs remain Phase 7 work.
