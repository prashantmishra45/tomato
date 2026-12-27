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
| M2 rider pickup and delivery HTTP access | VERIFIED | Assignment-based authorization and delivery races in DispatchApiTest |
| Phase 2 migrations and actor batch limit | VERIFIED | Flyway V1–V4 on PostgreSQL 16, aggregate limit and 125-actor batch tests |
| M6 raw signature, freshness, deduplication and payment effects | VERIFIED | WebhookVerifierTest, OrderApiTest and signed smoke test |
| READY transactional outbox | VERIFIED | Concurrency, forced failure rollback and direct SQL check. Phase 4 relays committed events |
| M3 authorized rider pings, movement and GEO indexing | VERIFIED | LocationApiTest and Compose demonstration |
| M3 heartbeat cutoff and atomic cleanup | VERIFIED | LocationSettingsTest, race with two cleaners, bounded batches and scheduled smoke check |
| M3 internal snapshots and distance-ordered discovery | VERIFIED | Missing heartbeats and profiles, stale, full, tie and limit cases in LocationApiTest |
| M3 Redis failure handling | VERIFIED | Wrong-type preflight and stopped Testcontainers Redis |
| M3 initial workload | VERIFIED | 100 real evaluator riders, two pings each, both Redis indexes and 100 candidates checked |
| Local deployment readiness review | IMPLEMENTED | README records external service requirements and remaining production checks |
| M4 Streams relay, retry and recovery | VERIFIED | Durable stream loss recovery, XAUTOCLAIM, malformed Redis key failure and duplicated delivery |
| M4 nearest offers, expiry and assignment | VERIFIED | 54-test clean verify and Compose smoke. Lock-coordinated tests cover both winners and a request blocked past its deadline |
| M4 capacity and delivery release | VERIFIED | Parallel requests, SQL invariants and forced assignment rollback |
| Phase 4 multi-instance and sustained load | VERIFIED | Two dispatch containers sharing PostgreSQL/Redis in `scripts/phase6.ps1` with mid-run `docker kill` recovery |
| M5 owner SSE, live status, position and ETA | VERIFIED | TrackingApiTest, EtaServiceTest and fallback Compose smoke. Local multi-instance and unread clients exercised. OS socket saturation remains unmeasured |
| Phase 5.1 SSE resource hardening and multi-instance readiness | VERIFIED | 72 local tests and measured shared-store run. See PHASE_5_1_READINESS.md |
| M7 grounded tool calling, ownership and delay classification | VERIFIED | Mock HTTP, scoped support tests, fallback smoke and development Groq tool-calling smoke in Phase 5.1 |
| G1 dispatch race tests | VERIFIED | DispatchApiTest uses real PostgreSQL and Redis |
| G2 moving rider simulator | VERIFIED | `scripts/phase6.ps1 -Orders 200`: 200 delivered, 100 moving riders, 0 errors, 0 violations |
| Evaluator 300 orders in two minutes, 100 riders, zero invariant violations | VERIFIED | `scripts/phase6.ps1 -Orders 300`: 74.77 s submission, 76.53 s completion, 0 violations, worker kill recovered |
| Dense pickup optimization | VERIFIED | `scripts/phase6-dense.ps1` before/after: p50 4.45 s → 1.08 s, p99 9.54 s → 1.43 s, PG commits 2,010 → 313. See PHASE_6_RESULTS.md |
| Bonus batching, surge and rate limits | VERIFIED | Opt-in in `application.yml`, enabled in `render.yaml`. Phase 6 tests + local `scripts/phase7-bonus-demo.ps1` + 300-order all-bonuses run |
| Phase 7 Azure VM stack & runbook | IMPLEMENTED | `compose.production.yml`, `Caddyfile`, `scripts/azure-vm.ps1`, `docs/AZURE.md`, `scripts/phase6.mjs --https`, and `GroqProvider` debug tool-call count. Existing Azure VM is ready; deployment awaits PR #4 review/merge |
| Phase 7 local validation | VERIFIED | `ping.lua` monotonic heartbeat fix + regression test; `LocationApiTest` passed 3/3 consecutive runs (11/11); full `clean verify` passed **85 tests, 0 failures, 0 errors, 0 skips** (`02:22 min`) |
| Public HTTPS and managed services | NOT STARTED | After PR #4 approval, deploy `compose.production.yml` on the existing Azure VM and run `scripts/phase7-prod-smoke.mjs` + optional `scripts/phase6.mjs 300 --https` |
