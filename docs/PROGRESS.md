# Progress

States are NOT STARTED, IN PROGRESS, IMPLEMENTED, VERIFIED and BLOCKED. VERIFIED requires successful execution. See AI_USAGE_LOG.md for commands and evidence.

| Scope | State | Evidence or next work |
|---|---|---|
| Phase 1 build, wrapper and packaging | VERIFIED | Java 21 clean verify |
| Docker image and Compose startup | VERIFIED | Three healthy containers, UP health and HTTP 200 for docs and Swagger bundle |
| PostgreSQL, Flyway V1, profile relationships and Redis health | VERIFIED | FoundationTest and EvaluationTest |
| M1 JWT, BCrypt, four roles, registration, login, admin protection, validation and errors | VERIFIED | SecurityTest and FoundationTest |
| M1 identity and order ownership | VERIFIED | FoundationTest and OrderApiTest. Future domains must add their own checks |
| Evaluator gate, counts, location seeds, capacities, persistence and JWTs | VERIFIED | EvaluationTest uses 100/5/20 and a second batch. FoundationTest checks default absence |
| Public docs, health and limited management exposure | VERIFIED | FoundationTest |
| Phase 1 context and runbook | IMPLEMENTED | README, AGENTS, architecture and docs |
| M2 creation, idempotency, cancellation and lifecycle through READY | VERIFIED | OrderApiTest, TransitionPolicyTest and local smoke test |
| M2 rider pickup and delivery HTTP access | BLOCKED | Policy tested. Requires Phase 4 assignment verification |
| Phase 2 migrations and actor batch limit | VERIFIED | Flyway V1–V4 on PostgreSQL 16, aggregate limit and 125-actor batch tests |
| M6 raw signature, freshness, deduplication and payment effects | VERIFIED | WebhookVerifierTest, OrderApiTest and signed smoke test |
| READY transactional outbox | VERIFIED | Concurrency, forced failure rollback and direct SQL check. Relay deferred to Phase 4 |
| M3 GEO, heartbeats, offline and eligibility filters | NOT STARTED | Phase 3 |
| M4 Streams jobs, nearest rider, expiry, retries, recovery, capacity and assignment locks | NOT STARTED | Phase 4 |
| M5 owner SSE, live status, position and ETA | NOT STARTED | Phase 5 |
| M7 grounded tool calling, ownership and delay classification | NOT STARTED | Phase 5 |
| G1 race tests and G2 moving rider simulator | NOT STARTED | Phase 6 |
| Evaluator 300 orders in two minutes, 100 riders, zero invariant violations | NOT STARTED | Phase 6 |
| Bonus batching, surge and rate limits | NOT STARTED | Phase 6 if feasible |
| Production deployment, optional dashboard and final audit | NOT STARTED | Phase 7 |
