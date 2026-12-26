# Tomato Live

At the start of every phase read README.md, ARCHITECTURE.md and all docs/*.md. Inspect git status, existing code, tests and migrations before editing. Preserve user changes. Work only on the requested phase. No future controllers or placeholder infrastructure.

Build a Java 21 Spring Boot 3 modular monolith under com.tomatolive for 50,000 orders/day in one city. Use Maven Wrapper, Spring MVC, Security, Validation, JPA, Flyway and PostgreSQL. Redis GEO, Streams and Pub/Sub will support location, dispatch and SSE. Keep durable invariants in SQL. Follow ARCHITECTURE.md lock ordering. No Kafka, Kubernetes or separate services.

## Evaluator contract

docs/API_CONTRACT.md is normative for all payloads and headers. Preserve these exact paths without version prefixes.
- POST /api/orders with Idempotency-Key, POST /api/orders/{id}/status and GET /api/orders/{id} return id, status, total.
- POST /api/riders/{id}/location, GET /api/riders/{id}/offers returning {"offers":[{"offer_id":"...","order_id":"..."}]}, POST /api/riders/{id}/offers/{offerId}/accept.
- GET /api/orders/{id}/track via SSE and POST /api/support/ask require ownership.
- POST /api/payments/webhook signs timestamp + "." + raw body with HMAC-SHA256 and PAYMENT_WEBHOOK_SECRET. X-Signature carries t=UNIX_SECONDS,v1=HEX_SIGNATURE. Verify freshness and deduplicate event id.
- POST /api/eval/actors takes riders, restaurants, customers, near {lat,lng}, rider_capacity. Return arrays of {id,token} with capacity also on riders. Public only when explicitly enabled. GET /docs stays public.

Use constructor injection, thin controllers, validated records, services with explicit transactions, repositories, enums and DTO responses. Use UUIDs, UTC and BigDecimal for money. Append migrations and validate with Hibernate. Enforce role and ownership server-side. Never expose credentials, tokens in logs, hashes, stack traces or secrets in Git. Public registration cannot grant ADMIN.

Preserve Phase 2 invariants. Always derive the customer from JWT. Keep idempotency in PostgreSQL and read the winner in a separate READ COMMITTED statement. Lock the order first for payment, cancellation and status changes. Verify signatures before JSON parsing. Preserve payment evidence after cancellation. READY, history and its unique outbox event must commit together. Do not enable rider order access without checking a real assignment. Keep V1–V4 immutable.

Use Redis TIME for location freshness. Keep both location keys in the {riders} hash slot and update them together. Never use seed coordinates to establish presence. Apply age < timeout independently of cleanup, check live SQL capacity in batches and limit after filtering. Discovery is advisory. Revalidate on assignment. Do not expose arbitrary rider locations.

Use at-least-once stream delivery and keep unfinished dispatch durable in PostgreSQL. Lock order, rider, offer and assignment in that sequence. Business job updates are serialized by the order lock. A relay holding a job lock must never acquire business locks. Pending unexpired offers and active assignments share a rider's capacity under the rider row lock. Use database time after locks for offer deadlines and preserve historical assignment ownership after delivery.

Tracking and support must authorize the customer before exposing data or invoking a provider. Publish tracking invalidations only after commit or a successful location ping, reconcile from authoritative stores, and suppress stale and terminal rider positions. Keep SSE resources bounded and bind tool calls to the owner-checked snapshot. Render operational facts from the backend.

Run wrapper tests including Testcontainers and add tests for failure paths and races. Inspect diffs and secrets before each focused conventional commit. Preserve history. Update progress, API assumptions and AI log with evidence. Record blocked checks honestly. Never claim human review without confirmation.
