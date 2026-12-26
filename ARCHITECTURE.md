# Tomato Live architecture

One deployable application keeps order, payment and dispatch transactions local. PostgreSQL owns durable facts. Redis handles short-lived, high-frequency work. At 50,000 orders/day the mean is under one order per second. Peak demand and ping traffic need separate load tests.

```mermaid
flowchart LR
  Client --> MVC[Spring MVC and Security]
  MVC --> Auth[Authentication and evaluation]
  Auth --> PG[(PostgreSQL)]
  Health --> PG
  Health --> Redis[(Redis)]
  MVC --> Orders
  MVC --> Webhook[Verify original bytes]
  Webhook --> Payments --> PG
  Orders --> Outbox
  Outbox --> Streams
  Streams --> Worker
  Worker --> OffersLookup[Candidate check]
  Worker --> Offers
  Worker --> Jobs[(Durable dispatch jobs)]
  Events[Pub/Sub] --> SSE
  Support --> Tools
  MVC --> GPS[Authenticated rider ping]
  GPS --> PG
  GPS --> GEO[Location index and heartbeats]
  Discovery --> GEO
  Discovery --> PG
  OffersLookup -.-> Discovery
  MVC --> Support
  MVC --> SSE
  SSE --> PG
  SSE --> GEO
  Orders --> PG
  Outbox --> PG
  Offers --> PG
  Tools --> PG
  GEO --> Redis
  Streams --> Redis
  Events --> Redis
```

## Phase 1

Users have a UUID, canonical unique email, role and BCrypt hash for password login. Generated accounts use bearer tokens only. Restaurants and riders share their user's primary key through a one-to-one foreign key. Restaurants store pickup coordinates. Riders store capacity, active count and optional seed coordinates. Seed points are for simulation only. Online eligibility requires a fresh authenticated ping. Redis participates in health checks.

## Phase 2 persistence and concurrency

- orders references customer user and restaurant, snapshots delivery and pickup coordinates, stores total (INR major units, NUMERIC(14,2) and BigDecimal), status, payment state, idempotency key, request fingerprint and UTC creation/update times. Unique customer/key serializes duplicate creates. Reject changed payloads on key reuse.
- payments references orders. webhook_events deduplicates provider event IDs in the payment transaction. order_status_history records each order transition and actor. outbox_events records aggregate ID, kind, payload and publication time. Index unpublished rows and history by order/time.

### Transaction boundaries

1. Under READ COMMITTED, a native INSERT SELECT copies restaurant coordinates and uses ON CONFLICT (customer_id, idempotency_key) DO NOTHING. A concurrent insert waits for the competing transaction. If the winner commits, a separate statement sees that row with a fresh snapshot. If it rolls back, another writer can succeed. Only the inserting transaction appends initial history. Compare SHA-256 of UUID, canonical decimal coordinates and two-place INR total in fixed order. A different request conflicts.
2. Status changes and payments acquire the same PostgreSQL order row with JPA PESSIMISTIC_WRITE. Check ownership and policy under lock. History is unique per order and destination because the lifecycle has no cycles. READY writes JSONB through JdbcTemplate in the same Spring transaction and datasource. A partial unique index enforces one ORDER_READY per order. Failures roll back status, history and event together.
3. Verify timestamp and HMAC over the exact bytes before parsing. After locking, check amount and claim the provider ID with ON CONFLICT DO NOTHING. The event, its SHA-256 fingerprint, the unique successful payment per order and the payment flag commit together. A second event on a paid order rolls back its claim. Cancellation and payment commute because neither clears the other state. No raw payload is stored.
4. Order reads and the centralized transition policy use the persisted assignment to authorize rider access.

## Phase 3 rider location

Redis 7 stores two sorted sets in a common hash slot. Both use canonical rider UUID strings as members.

| Key | Value |
|---|---|
| `tomato:location:{riders}:geo` | Redis GEO position, longitude before latitude |
| `tomato:location:{riders}:heartbeat` | Redis TIME converted to integer Unix milliseconds |

The RIDER role and path ownership are mandatory. One indexed PostgreSQL read per ping checks both profile and user role. This avoids identity cache invalidation at the cost of a database round trip. No update to riders or seed coordinates occurs. Redis availability is required. The application sets a two-second Redis connection and command timeout. On failure, HTTP ingestion and internal calls fail with 503. A timeout can leave the write outcome unknown. The next valid ping replaces the previous state.

### Atomicity and expiration

- ping.lua checks both key types before writing because a runtime script error does not roll back earlier Redis commands. One script uses server TIME and runs GEOADD then ZADD without interleaving. Grant both commands together and use a dedicated Redis instance with sufficient memory and no eviction. Client timestamps are ignored. Whichever ping Redis executes last wins.
- snapshots.lua reads GEOPOS, ZMSCORE and Redis time together for up to 256 IDs. Missing pairs are absent. LocationService.getCurrentLocation(UUID) returns an Optional immutable LocationSnapshot. A retained stale snapshot has online=false. Only ages from zero inclusive to the timeout exclusive qualify. There is no exact coordinate copy, so GEOPOS has minor quantization error.
- cleanup.lua selects at most 256 scores at or below the inclusive cutoff and removes those IDs from both keys in one atomic execution. Selection doubles as the final freshness check. A ping that wins first moves the member beyond the cutoff. A later ping recreates both entries. Multiple schedulers are safe. A cleanup backlog can delay physical removal without extending eligibility. A GEO member missing its heartbeat cannot qualify and is invisible to the heartbeat sweep until another ping repairs it.

### Candidate discovery

RiderDiscovery.findEligibleRiders(lat, lng, radiusKm, maxResults) returns immutable RiderCandidate values with ID, latitude, longitude, distanceKm, lastSeen, capacity and activeAssignments. A three-argument overload uses the configured radius. Reject nonfinite inputs, unsupported pickup coordinates, radii outside 0.001–100 km and limits outside 1–500. Existing restaurant and order coordinates beyond GEO coverage need explicit operational handling. Do not silently shift them.

GEOSEARCH retrieves all members in radius. Partition into groups of 256 and query PostgreSQL once per group for valid RIDER profiles below capacity. Read matching positions with their heartbeat in bounded snapshots. Drop missing and stale pairs. Recompute spherical distance from the paired position to exclude riders who moved away after GEOSEARCH. Sort by distance then lexical UUID and only then apply the result limit.

For M radius matches and K eligible riders the application uses O(M) space, O(M + K log K) processing and at most ceil(M/256) profile queries. Redis also scans the geographic bounding region. Dense areas increase result transfer and sorting cost. This avoids losing eligible riders behind unavailable nearer ones. Individual snapshots are consistent, but the entire search across batches and PostgreSQL is not a single instant. New entrants may appear on the next query.

Discovery reserves nothing. Offer issuance and acceptance recheck live conditions under the SQL locks below.

## Phase 4 asynchronous dispatch

READY commits the status, history, outbox event and one dispatch_jobs row together. V5 backfills jobs for existing READY orders. dispatch_offers records rounds and database timestamps. A partial unique index permits one PENDING offer per order. assignments makes both order and offer IDs unique. Its composite foreign key verifies the offer's order and recipient. Released assignments remain in history.

The relay locks one outbox row at a time with SKIP LOCKED and updates published_at only after XADD. A second relay path finds due WAITING jobs and advances their publication deadline by ten seconds after re-enqueueing. It locks only the job row and never acquires business locks. This path covers lost stream entries, missing wakeups and published events lost with Redis. Redis failures leave SQL work recoverable. Both paths use bounded polling. One Redis consumer group owns this stream. The application stops adding entries at 4096 until workers drain them. ACK and deletion execute together after a durable outcome. Application-controlled retention never trims pending or unread work.

Workers use unique consumer names and bounded batch reads. XAUTOCLAIM resumes abandoned pending entries after the configured idle threshold and advances a cursor through the pending list. A process can crash after SQL commit or after XADD. At-least-once delivery is expected. Order locks, due-job state checks and database uniqueness make duplicate messages safe. Invalid messages are counted and acknowledged. Durable SQL recovery remains active independently. A corrupt key or unavailable Redis blocks live selection and acceptance.

Discovery scans ranked candidates without a small top-N cutoff. Each candidate attempt has its own transaction. Under the order and candidate rider locks, the worker checks the rider's current position and heartbeat, then counts unexpired pending offers. Active assignments plus pending opportunities must stay within capacity. The order remains READY through offering and assignment. If nobody can take an offer, the job backs off and opens another round. An expired offer advances the same round so untried riders are considered first. An unsupported pickup latitude leads to FAILED with PICKUP_OUTSIDE_GEO while the order remains READY.

Business locks are orders, riders, offers, then assignments. The order lock also serializes business changes to its job. Job writes occur after business checks and locks. The relay takes only the job lock or the outbox lock in separate transactions. DB clock_timestamp() after the required locks governs deadlines. After the Redis call, a materialized CTE in the conditional UPDATE captures one PostgreSQL timestamp. The same value determines whether the PENDING offer is still open and records accepted_at, assigned_at and acceptance latency. Expiry also rechecks under lock and schedules durable work in the same transaction. Accepting the same offer twice returns the existing assignment. Delivery releases the assignment and decrements the rider count within the order transition transaction. The existing bounded retry loop sees the freed slot.

## Phase 5 tracking and support

Tracking loads ownership, lifecycle, assignment and dispatch state in one SQL statement. It queries only the assigned rider's live Redis location for a nonterminal order. A last-seen timestamp can be retained for an offline rider. Its position and ETA are suppressed. Redis failures return SQL facts with unknown location. ETA adds rider-to-pickup and pickup-to-destination before pickup and uses rider-to-destination after pickup. It applies an assumed road multiplier, speed and, before pickup, a pickup buffer.

Order, payment and assignment mutations enqueue UUID invalidations after commit. Rider pings enqueue invalidations after the Redis write. Redis Pub/Sub uses separate order and rider channels. Bounded queues prevent publication and delivery from growing without limit. Subscriptions are indexed by order and rider. An on-demand delivery pool uses direct handoff and caps in-flight tasks at the connection limit. Idle platform threads retire after 15 seconds. The separate eight-permit refresh gate is released before a socket write. Each subscriber has at most one delivery task and one pending refresh flag. Each event carries fresh state, so rapid intermediate transitions may be coalesced. Periodic reconciliation recovers dropped notifications and unobserved dispatch changes. Keep-alive comments help detect disconnects. Connection timeouts and JWT expiry bound stream lifetime. The Tomcat connection timeout is ten seconds. The servlet timeout and completion callbacks govern admission slot release. The load test exercises unopened response bodies and the regression test blocks eight writers deliberately. Reverse proxies also need streaming-friendly timeouts.

Support reuses the owner-checked snapshot. The deterministic classifier combines lifecycle, payment, active offers, job state and rider presence. Thresholds flag overdue lifecycle stages without attributing a cause. Groq is optional and limited to four simultaneous exchanges per process. Allowlisted tools accept empty arguments and read a minimal view of the authorized snapshot. No exact coordinates, identity IDs or secret values are inserted into tool results. The model can select a focus label to order the answer. Backend templates render every factual claim. Each provider response is capped at 64 KiB during body consumption and uses a single exchange deadline. Provider failure falls back to deterministic selection. After a network-capable call the service reauthorizes and refreshes facts for the final answer. No new persistence or migration is needed.

## Phase 6 validation and opt-in bonuses

Before opening per-candidate lock transactions, `DispatchProcessor` calls `DispatchStore.pendingCounts()` in batches of 256 (using the partial `pending_rider` index and PostgreSQL `ANY(uuid[])`) to skip riders whose `active_assignments + pending >= capacity`. This filter is strictly advisory; `DispatchProcessor.issue()` still re-acquires the order and rider row locks and rechecks Redis freshness and pending counts. Under the 200-rider dense-pickup benchmark this reduced `READY → offer` p99 from 9.54 s to 1.43 s and PostgreSQL transactions from 2,010 to 313.

Three opt-in bonus extensions are disabled by default and require no schema migrations:
- **Route-compatible two-order batching** (`DISPATCH_BATCHING_ENABLED`): `RouteBatchPolicy` checks pickup gap, drop-off gap, and best two-stop detour distance and enforces a strict two-order ceiling. `DispatchProcessor.issue()` checks `DispatchStore.reservedRoutes()` (active assignments + other unexpired `PENDING` offers) under the existing lock order; `AssignmentService.accept()` revalidates against active assignments under locks so an unaccepted pending offer cannot block the first valid accept.
- **Surge-aware dispatch** (`DISPATCH_SURGE_ENABLED`): `SurgePolicy` compares nearby `WAITING` `READY` demand against available supply; above the configured ratio threshold, candidates are ranked with a distance bonus scaled by `capacityWeightKm * decision.multiplier()` (dispatch scoring only; order pricing is unaffected). Below threshold, nearest-distance ranking is unchanged.
- **API rate limiting** (`RATE_LIMIT_ENABLED`): `RateLimitFilter` executes an atomic Redis Lua fixed-window counter after JWT authentication (`user:<uuid>` or IP for unauthenticated auth routes) and throttles invalid/forged/missing Bearer JWT failures inside the `unauthorized` `AuthenticationEntryPoint` (`401 → 429` with `Retry-After`) without weakening JWT checks. Exempts health, OpenAPI docs, evaluator provisioning, and signed payment webhooks; fails open on Redis errors.
