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
  Outbox -.-> Streams
  subgraph Planned
    Streams --> Worker
    GPS --> GEO --> Worker
    Worker --> Offers
    Events[Pub/Sub] --> SSE
    Support --> Tools
  end
  MVC -.-> GPS
  MVC -.-> Support
  Orders --> PG
  Outbox --> PG
  Offers --> PG
  Tools --> PG
  GEO --> Redis
  Streams --> Redis
  Events --> Redis
```

## Phase 1

Users have a UUID, canonical unique email, role and BCrypt hash for password login. Generated accounts use bearer tokens only. Restaurants and riders share their user's primary key through a one-to-one foreign key. Restaurants store pickup coordinates. Riders store capacity, active count and optional seed coordinates. Seed points are for simulation only. Future online eligibility requires a fresh authenticated ping. Redis participates in health checks.

## Phase 2 persistence and concurrency

- orders references customer user and restaurant, snapshots delivery and pickup coordinates, stores total (INR major units, NUMERIC(14,2) and BigDecimal), status, payment state, idempotency key, request fingerprint and UTC creation/update times. Unique customer/key serializes duplicate creates. Reject changed payloads on key reuse.
- payments references orders. webhook_events deduplicates provider event IDs in the payment transaction. order_status_history records each order transition and actor. outbox_events records aggregate ID, kind, payload and publication time. Index unpublished rows and history by order/time.

### Transaction boundaries

1. Under READ COMMITTED, a native INSERT SELECT copies restaurant coordinates and uses ON CONFLICT (customer_id, idempotency_key) DO NOTHING. A concurrent insert waits for the competing transaction. If the winner commits, a separate statement sees that row with a fresh snapshot. If it rolls back, another writer can succeed. Only the inserting transaction appends initial history. Compare SHA-256 of UUID, canonical decimal coordinates and two-place INR total in fixed order. A different request conflicts.
2. Status changes and payments acquire the same PostgreSQL order row with JPA PESSIMISTIC_WRITE. Check ownership and policy under lock. History is unique per order and destination because the lifecycle has no cycles. READY writes JSONB through JdbcTemplate in the same Spring transaction and datasource. A partial unique index enforces one ORDER_READY per order. Failures roll back status, history and event together.
3. Verify timestamp and HMAC over the exact bytes before parsing. After locking, check amount and claim the provider ID with ON CONFLICT DO NOTHING. The event, its SHA-256 fingerprint, the unique successful payment per order and the payment flag commit together. A second event on a paid order rolls back its claim. Cancellation and payment commute because neither clears the other state. No raw payload is stored.
4. The REST API currently denies all rider reads and changes. The domain transition policy requires a verified assignment for pickup and delivery. Future assignment checks must use authoritative data under the lock order below.

## Planned dispatch and tracking

- dispatch_offers references order and rider with status and creation, expiry and acceptance times. Index rider/status and pending expiry. Partial uniqueness limits pending offers per order. assignments references order, rider and offer with unique order and offer, plus active rider index.
- READY and outbox commit together. Relay to Redis Streams before marking published. Recover unacknowledged work and tolerate duplicate delivery by checking durable state. Recheck heartbeat before offering and accepting. A Redis outage must suspend selection. GEO is a candidate index only.
- Lock orders, then riders, then offers, then assignments, sorting UUIDs within each group. Re-read state and database time under locks. Insert assignment and conditionally increment count below capacity in one transaction. Release exactly once under the same order. This serializes contention per rider while independent riders proceed.
- Pub/Sub may lose events. Rebuild SSE snapshots on reconnect. Scope tools and subscriptions to the authenticated owner. Never use model output as order truth.
