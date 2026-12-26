# Progress

States are NOT STARTED, IN PROGRESS, IMPLEMENTED, VERIFIED and BLOCKED. VERIFIED requires successful execution. See AI_USAGE_LOG.md for commands and evidence.

| Scope | State | Evidence or next work |
|---|---|---|
| Phase 1 build, wrapper and packaging | VERIFIED | Java 21 clean verify |
| Docker image and Compose startup | VERIFIED | Three healthy containers, UP health and HTTP 200 for docs and Swagger bundle |
| PostgreSQL, Flyway V1, profile relationships and Redis health | VERIFIED | FoundationTest and EvaluationTest |
| M1 JWT, BCrypt, four roles, registration, login, admin protection, validation and errors | VERIFIED | SecurityTest and FoundationTest |
| M1 resource ownership | IN PROGRESS | /api/auth/me uses signed subject only. Future domain resources require explicit owner checks |
| Evaluator gate, counts, location seeds, capacities, persistence and JWTs | VERIFIED | EvaluationTest uses 100/5/20 and a second batch. FoundationTest checks default absence |
| Public docs, health and limited management exposure | VERIFIED | FoundationTest |
| Phase 1 context and runbook | IMPLEMENTED | README, AGENTS, architecture and docs |
| M2 lifecycle, cancellation, payment gate and concurrent idempotency | NOT STARTED | Phase 2 |
| M6 raw signature, freshness, deduplication and payment effects | NOT STARTED | Phase 2 |
| Transactional outbox | NOT STARTED | Phase 2 |
| M3 GEO, heartbeats, offline and eligibility filters | NOT STARTED | Phase 3 |
| M4 Streams jobs, nearest rider, expiry, retries, recovery, capacity and assignment locks | NOT STARTED | Phase 4 |
| M5 owner SSE, live status, position and ETA | NOT STARTED | Phase 5 |
| M7 grounded tool calling, ownership and delay classification | NOT STARTED | Phase 5 |
| G1 race tests and G2 moving rider simulator | NOT STARTED | Phase 6 |
| Evaluator 300 orders in two minutes, 100 riders, zero invariant violations | NOT STARTED | Phase 6 |
| Bonus batching, surge and rate limits | NOT STARTED | Phase 6 if feasible |
| Production deployment, optional dashboard and final audit | NOT STARTED | Phase 7 |
