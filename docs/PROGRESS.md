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
| Bonus batching, surge and rate limits | VERIFIED | Opt-in in `application.yml`, enabled in `compose.production.yml` (`RATE_LIMIT_DEFAULT_MAX=600`). Phase 6 tests + local `scripts/phase7-bonus-demo.ps1` + local & Azure 300-order runs (prod run recorded `max_active_per_rider=1`) |
| Phase 7 Azure VM stack & runbook | VERIFIED | `compose.production.yml`, `Caddyfile`, `scripts/azure-vm.ps1`, `docs/AZURE.md`, `scripts/phase6.mjs --https`, and `GroqProvider` debug tool-call count |
| Phase 7 local validation | VERIFIED | `ping.lua` monotonic heartbeat fix + regression test; `LocationApiTest` passed 3/3 consecutive runs (11/11); full `clean verify` passed **85 tests, 0 failures, 0 errors, 0 skips** (`02:22 min`); GitHub CI green on `af8ffc9` |
| Public HTTPS Azure deployment | VERIFIED | Live at `https://tomato-live.indiasouthcentral.cloudapp.azure.com` (`af8ffc9`, env `600 root root`). 300 orders / 100 riders (`74.756 s` submit, `76.344 s` complete, `3.93/s`, `0` errors/violations/lock waiters, `READY→offer` `599/1223/2041 ms`, `READY→assign` `1374/2634/3471 ms`, SSE p95 `398 ms`). 300 released assignments persisted across container recreation; Redis AOF enabled; Swagger `/docs`, SSE terminal EOF, ETA `293s→36s`, AI `RIDER_EN_ROUTE_TO_PICKUP`, live Groq (`calls=1`), health `UP` after restart. Remaining check: confirm effective `AI_LOG_LEVEL=INFO` and evaluator-mode window |
| Phase 8 React/TS frontend & same-origin Caddy edge | VERIFIED | PR #5 merged (`59d1eeb`). `frontend/` SPA (Landing, Auth, Customer w/ SSE + AI support, Restaurant, Rider, Ops, Performance, Architecture, Demo Flow), `Dockerfile.edge`, `Caddyfile` backend routing guard, GitHub CI `frontend` job |
| Phase 8.1 UI hardening & final Azure production deployment | VERIFIED | PR #6 merged (`9d4678b5d40a3e495c4a3b4c5c11a8a6612c5156`, post-merge CI `52078462472` SUCCESS). Resolved all 8 P1/P2 UI QA defects (nav overlap `390`–`1920px`, webhook callout flow, scoped `sessionStorage` persistence/isolation/logout clear, Rider #2 switcher, hero CTA alignment, chart Y-axis formatting, registration validation, accurate AI support badges). `14/14` Vitest tests, `85` backend tests, isolated Compose E2E (`0` errors, full 15-step lifecycle). Final Azure smoke PASSED: `terminal_eof=true`, `pickup_eta=293`, `moved_eta=36`, `support=RIDER_EN_ROUTE_TO_PICKUP` |
