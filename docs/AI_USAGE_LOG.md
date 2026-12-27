# AI assistance

## Phase 1 · 2026-12-26

Codex inspected the workspace and cloned the supplied repository, preserving its initial Java ignore rules. The user confirmed the repository-local Git identity. Codex drafted the architecture, requirements, contracts, development instructions and plan from the competition brief. Codex authored the Java implementation, migration, infrastructure, tests and runbook and created incremental local commits. No human code review is recorded.

Design choices include shared profile/user UUIDs, passwordless evaluator accounts, Spring Security JWT validation, environment-driven admin bootstrap, bounded batch counts and temporary seed coordinates. These are project decisions. No external evaluator or production deployment was used.

### Local evidence

- Java 21.0.12 and Maven Wrapper 3.9.11 on Windows. Ran `.\mvnw.cmd -v` and `.\mvnw.cmd -B -ntp compile` at milestones.
- First `.\mvnw.cmd -B -ntp test` failed to compile ambiguous Container imports. Explicit imports fixed it. Rerun passed 11 tests. Added public profile registration coverage. Duplicate-email testing revealed an email in JDBC diagnostics. Disabled PostgreSQL server error details and checked the new log. Marked test contexts dirty to close connections during container teardown.
- Final `.\mvnw.cmd -B -ntp clean verify` built the executable JAR. SecurityTest 4, EvaluationTest 2 and FoundationTest 6 passed, zero failures, errors or skips. Real PostgreSQL 16 and Redis 7 ran through Testcontainers. The evaluator test authenticated every token from the 125-actor batch.
- Ran `docker compose config --quiet`, `docker compose build app`, then `docker compose up --build --wait --wait-timeout 180` in an isolated Compose project with ephemeral credentials. `docker compose ps` showed three healthy services. Health returned UP. GET /docs and the Swagger JavaScript bundle returned HTTP 200. Removed the isolated stack and its temporary volume with `docker compose down -v`.
- Reviewed Git diffs and checked ignored secrets. No deployment or concurrency benchmark during Phase 1. The user subsequently requested publication of the Phase 1 commits and Codex pushed through 0b165a0.

## Phase 2 · 2026-12-26

The user reported reviewing and approving Phase 1. Codex inspected the reviewed foundation at 0b165a0 and ran a baseline clean verify with all 12 tests passing before edits. Codex implemented role and ownership checks, safe diagnostic logging, the configurable actor cap, V2–V4, order creation, lifecycle and history, payment verification and deduplication, the READY outbox, test suite, PowerShell demonstration and documentation. No human review of Phase 2 is asserted.

### Verification

- Maven Wrapper with -B -ntp. Focused runs passed for FoundationTest, FoundationTest with TransitionPolicyTest, WebhookVerifierTest and incremental OrderApiTest runs with 3, 5, 9 and 12 tests.
- Final Windows command `.\mvnw.cmd -B -ntp clean verify` passed 32 tests without failures, errors or skips. SecurityTest 4, EvaluationTest 2, FoundationTest 6, TransitionPolicyTest 2, OrderApiTest 16, WebhookVerifierTest 2. PostgreSQL 16 and Redis 7 ran in Testcontainers.
- Twelve simultaneous creates returned one 201 and eleven 200s with a single order and history row. Eight identical webhook sends and ten mixed sends each produced one success per order. Two orders racing on one provider ID produced one payment. Payment and cancellation left a paid cancelled order. Six READY attempts yielded one event. READY racing cancellation yielded exactly one winner. A test-only constraint rejected an outbox write, and the transaction rolled back status and history before a successful retry.
- Ran `docker compose config --quiet` and `docker compose up --build --wait --wait-timeout 180` in an isolated project with ephemeral secrets and loopback binding. Health UP, docs and Swagger bundle HTTP 200. Ran `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\phase2-smoke.ps1`. Actor provisioning 200, create 201, identical retry 200, unpaid acceptance 409, signed webhook 200, replay 409, acceptance and READY 200. Owner read confirmed READY and SUCCEEDED. SQL found one unpublished ORDER_READY. Removed only the temporary stack and volume.
- No Phase 3 work, dispatch worker, refund integration, production deployment, evaluator run or multi-instance load benchmark during Phase 2.

## Phase 3 · 2026-12-26

The user confirmed review and approval through d92817d. Codex read the project context, inspected code and ran the 32-test baseline before implementation. Codex added read-only domain access, the secured location route, Redis scripts, internal snapshots and discovery, scheduled cleanup, tests, configuration, documentation and the PowerShell demonstration. No Phase 3 human review is claimed. No migrations changed.

- Ran Maven Wrapper with -B -ntp and focused EvaluationTest, LocationSettingsTest, LocationApiTest and LocationOutageTest runs. Final clean verify passed 45 tests including all 32 previous tests. Zero failures, errors or skips. Real PostgreSQL 16 and Redis 7 ran in Testcontainers.
- Confirmed Redis key type errors fail before a position write. Stopping the disposable Redis instance after a ping produced 503 for the next update and both internal lookups. Two cleaners racing eight updates preserved the latest position and recorded time. A 260-member backlog took two bounded sweeps. A controlled millisecond test checked the strict 60-second cutoff. An isolated Redis CLI check confirmed boundary coordinates round-trip within GEO precision.
- Two rounds of 100 authenticated HTTP pings with 10 client threads took 2380 ms in the focused test and 2461 ms in the final suite. Timing excludes provisioning and result checks. Both Redis sets held 100 members and all 100 latest positions were returned in order. Sustained throughput remains unmeasured.
- Ran docker compose up --build --wait --wait-timeout 180 with ephemeral credentials, the evaluator enabled and a three-second cleanup interval on loopback. Health UP, Swagger UI and bundle HTTP 200. Ran powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\phase3-smoke.ps1. Three riders moved, one aged score was excluded, both entries were swept and a new ping restored presence. The nested Phase 2 demo verified idempotency, payment gating, webhook replay, READY and one unpublished event. Removed the isolated stack and volume.
- Reviewed standalone Docker and external configuration. No public deployment, external evaluator test, dispatch or tracking implementation during Phase 3.

## Phase 4 · 2026-12-26

The user confirmed the reviewed baseline at e67d455. Codex created a feature branch, inspected the existing lifecycle and location services, and authored V5, the Redis Streams queue, durable recovery, offer issuance and expiry, assignment and release, API changes, integration tests and the Compose demonstration. No Phase 4 human review is claimed.

- Baseline `.\mvnw.cmd -B -ntp clean verify` passed 45 tests before edits. Focused LocationApiTest, OrderApiTest and DispatchApiTest runs passed. The legacy OrderApiTest keeps the asynchronous background loops off while it checks the original outbox transaction. DispatchApiTest exercises the enabled loops on PostgreSQL and Redis.
- Concurrent delivery of duplicate stream events produced one pending offer per order. Two orders used different capacity-one riders. Eight identical accepts shared one assignment and six delivery requests released one slot once. An expired offer lost to the deadline even with concurrent acceptance and expiry. A waiting order acquired the released slot.
- Wrong-type Redis, a missing stream after recorded publication, abandoned pending messages, offline acceptance, unsupported pickup geography and an injected SQL assignment failure were exercised. The test verified replay, durable recovery, next-rider selection and transactional rollback. The pre-existing V1–V4 files have the same contents.
- The isolated Compose smoke ran with an eight-second offer window. It delivered five orders, including three parallel READY requests, with three riders and two restaurants. SQL verified five distinct assignments, all released, with no active slots remaining. The smoke script also checked that the three parallel offers went to distinct capacity-one riders. Removed only the temporary stack and volume.
- Final `.\mvnw.cmd -B -ntp clean verify` passed 51 tests including all 45 baseline tests and six dispatch tests, with zero failures, errors or skips.
- The official 300-order scenario, distributed process-crash testing, production performance and public deployment remain pending.

## Phase 4 independent review follow-up

The user reported independent conditional approval of 8e856179cc1520f959ad649a84185a24a02d20e6 and requested a narrow corrective pass on PR #1. Codex moved the final acceptance timestamp into the conditional PostgreSQL statement, preserved all migrations, added lock-coordinated regression tests, defined a Java 21 GitHub Actions check and documented Phase 6 discovery and contention measurements.

- The first expanded test pass found an invalid test fixture that set expiry before creation. The fixture now sets both timestamps to represent a valid expired offer.
- Final `.\mvnw.cmd -B -ntp clean verify` passed 54 tests including all 51 prior tests, with zero failures, errors or skips. The three new cases observed real PostgreSQL blocking and verified acceptance winning, expiry winning, and a request waiting across the deadline. They checked the persisted offer, assignment and rider counter.
- Rebuilt the image and ran `docker compose up --build --wait --wait-timeout 180` and `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\phase4-smoke.ps1` on isolated Compose with an eight-second smoke timeout. Five deliveries passed, including three parallel READY requests, with five distinct released assignments, zero pending slot violations and zero active slots remaining. Removed the temporary stack and volume.

## Phase 5 · 2026-12-26

The user reported independent approval of 84d1ece and CI run 51936970935. Codex verified the exact PR head and green run, merged PR #1 with a merge commit (dfe6637d31b9ecd041804396812a8d1866d3a672), pulled main and branched feature/phase-5-tracking-ai. The local baseline passed 54 tests before implementation.

- Codex authored the tracking, ETA, SSE, Pub/Sub, constrained tool-calling and support features, integration and mock-provider tests, the Compose smoke script and documentation. No Phase 5 human review is asserted. V1–V5 are unchanged.
- Final local `.\mvnw.cmd -B -ntp clean verify` passed 67 tests with zero failures, errors or skips. Added four TrackingApiTest integration tests, two EtaServiceTest cases, four GroqProviderTest mock HTTP cases and three SupportServiceTest cases.
- SSE integration covered both roles and ownership, initial and terminal snapshots, multi-subscriber updates, payment and dispatch, rider movement, stale heartbeat, a Redis command failure, recovery, missed notification, rolled-back status, JWT expiry and slot cleanup. Mock HTTP testing covered tool results, invalid tools and payloads, bounded calls, timeout, rate limiting and fallback. No live Groq credential was available.
- Ran isolated Compose with fallback support, temporary credentials and loopback binding via `docker compose up --build --wait --wait-timeout 180`. Health was UP and Swagger UI and assets returned 200. `.\scripts\phase5-smoke.ps1` passed the initial snapshot, paid dispatch lifecycle, rider assignment, location and ETA refresh, grounded support, terminal EOF and owner checks. Removed the temporary stack and volume.
- The existing local 100-rider, 200-ping workload completed in 2076 ms at baseline and 2299 ms in the final suite. These are single burst observations. No latency regression threshold, sustained multi-instance or slow-client saturation benchmark was established. No Phase 6 load run or production deployment.

## Phase 5.1 · 2026-12-26

Codex implemented bounded HTTP body consumption, final support fact refresh, owner-visible rider facts, bounded on-demand SSE delivery and local measurement tooling on the existing PR #2 branch. It preserved V1–V5 and the 67 existing tests. The local clean verify ran 72 tests successfully. The Compose Phase 5 smoke and the shared-store enabled/disabled comparison passed. The measured results and limits are in PHASE_5_1_READINESS.md. A live Groq smoke with the user-authorized development key completed one status tool call in 1746.81 ms of provider time. The secret was passed in memory only to the disposable runtime. No Phase 6 workload was run.

## Phase 6 · 2026-12-26 (Codex → Antigravity handover)

OpenAI Codex reached its usage limit after merging PR #2 (`ae66176`, containing approved Phase 5.1 commit `4a79617`), creating `feature/phase-6-validation`, running a 72-test baseline (`phase6-baseline.log`), authoring `scripts/phase6-audit.sql`, `scripts/phase6.mjs`, and `scripts/phase6.ps1`, and completing a passing 200-order G2 run (`phase6-200.log`).

Antigravity took over the existing workspace without resetting or duplicating completed work:

- Verified PR #2 commit `4a79617` is an ancestor of `origin/main` (`ae66176`) and `HEAD`, confirmed V1–V5 migrations are unchanged, and confirmed `.env` and `*.log` remain ignored.
- Executed the official 300-order workload (`scripts/phase6.ps1 -Orders 300`) against production-default 30 s offer / 60 s heartbeat timeouts with two dispatch containers and mid-run `docker kill` recovery: 74.78 s submission, 76.75 s completion, 0 errors, 0 invariant violations.
- Added `scripts/phase6-dense.mjs` and `scripts/phase6-dense.ps1` (committed with Codex's scripts in `e401d5d`) to benchmark 200 riders across offline, full, pre-offered, and available rings. Baseline showed 2,010 PG commits and `READY → offer` p50/p95/p99 of 4.45 / 9.04 / 9.54 s.
- Implemented batched advisory pending-offer filtering in `DispatchStore` and `DispatchProcessor` (`34a0cf5`), keeping full lock-protected revalidation in `issue()`. Re-running `scripts/phase6-dense.ps1` cut `READY → offer` p50/p95/p99 to 1.08 / 1.38 / 1.43 s, PG commits to 313, and Redis commands from 6,714 to 499 with 0 violations.
- Implemented all three opt-in, default-disabled bonus features: route-compatible two-order batching and surge-aware dispatch (`59b29af`), and Redis Lua API rate limiting (`68994cb`), with 7 new unit and Testcontainers integration tests.
- Full verification `.\mvnw.cmd -B -ntp clean verify` passed **79 tests, 0 failures, 0 errors, 0 skips** (`02:34 min`).
- Re-ran `scripts/phase6.ps1 -Orders 300` on the final build: 74.77 s submission, 76.53 s completion, 0 errors, 0 lock waiters across 76 samples, `READY → assignment` p50/p95/p99 of 1.40 / 2.99 / 5.49 s, and 0 invariant violations.
- Full numbers, reproduction commands, and limitations are recorded in `docs/PHASE_6_RESULTS.md`. No live Groq call was repeated and no human review is claimed.

## Phase 6.1 · 2026-12-26 (PR #3 review hardening)

Addressed independent review findings on `feature/phase-6-validation`:

- Hardened batching compatibility via `DispatchStore.reservedRoutes()` in `DispatchProcessor.issue()` (checks active assignments + other unexpired `PENDING` offers under locks while enforcing the 2-order ceiling); kept `AssignmentService.accept()` checking active assignments under locks.
- Wired `decision.multiplier()` into `SurgePolicy.rank()` (`capacityWeightKm * multiplier`) and recorded `tomato.dispatch.surge.multiplier` (dispatch scoring only; pricing unchanged).
- Hooked `RateLimitFilter.rejectAuthFailureIfLimited()` into `SecurityConfig`'s `unauthorized` `AuthenticationEntryPoint` so forged/invalid/missing JWT attempts are rate-limited under the `auth` IP quota (`401 → 429`) without weakening JWT validation.
- Added regression tests in `BonusPolicyTest`, `DispatchBonusApiTest`, and `RateLimitApiTest`; `.\mvnw.cmd -B -ntp clean verify` passed **81 tests, 0 failures, 0 errors, 0 skips** (`02:31 min`).
- Ran `scripts/phase6.ps1 -Orders 300 -Bonuses` (with `RATE_LIMIT_DEFAULT_MAX=600` after confirming default `120` tripped `429` on a busy polling rider): initial run saw one transient `ACCEPTED` timeout after `5m43s` without diagnostics; after adding failure log/activity dumping, the re-run passed in `76.81 s` (`74.77 s` submission), `0` errors, `0` lock waiters, `max_active_per_rider=1`, `46,471` Redis commands, and `0` invariant violations.

## Phase 7 · 2026-12-27 (deployment preparation & submission docs)

User reported independent approval of Phase 6.1 commit `88d4158` and CI run `51983220955`. Antigravity merged PR #3 into `main` (`0019c2b`, preserving genuine commit history), pushed `main`, and created `feature/phase-7-deployment`.

- Added trusted proxy header configuration (`FORWARD_HEADERS_STRATEGY`, default `none`; `native` in `render.yaml`) and `DB_HOST`/`DB_PORT`/`DB_NAME` fallback support in `application.yml` so Render Blueprint injects individual PostgreSQL properties cleanly without breaking `DB_URL`.
- Updated `.env.example` with all bonus variables (noting recommended `RATE_LIMIT_DEFAULT_MAX=600`), `FORWARD_HEADERS_STRATEGY`, and Groq key rotation reminder.
- Confirmed `TrackingController` already sets `Cache-Control: no-store` and `X-Accel-Buffering: no`.
- Added `scripts/phase7-bonus-demo.ps1` / `.mjs`. First Docker build hit a transient Maven Central download drop; retry passed cleanly: `batching_max_simultaneous_active=2`, `batching_far_order_offered=0`, `batching_third_order_offered=0`, `surge_far_multi_offers=2`, `surge_first_offer_went_to_multi_slot=true`, `rate_limit_default_header=600`, `rate_limit_ping_header=60`.
- Per user selection (**Render Starter**, initial `AI_PROVIDER=FALLBACK` until rotated Groq key is added in the dashboard), authored `render.yaml` (Singapore region, PostgreSQL 16, Redis 7 `noeviction` private network, all 3 bonuses enabled, `RATE_LIMIT_DEFAULT_MAX=600`, `FORWARD_HEADERS_STRATEGY=native`) and zero-Docker public smoke script `scripts/phase7-prod-smoke.mjs`.
- Authored `docs/WALKTHROUGH.md` and finalized `README.md` with benchmark results, reproduction commands, compliance summary, and known limitations. No live Render URL is claimed until deployed and verified.

## Phase 7 independent audit and free hosting revision · 2026-12-27

Codex verified the local and remote branch against `b4627e297e28075b7d6688f9fd7693ae37f314e3`. The user changed the budget to ₹0. This entry supersedes the earlier paid hosting proposal. The current Blueprint declares only a free web service and free private Key Value. PostgreSQL is external on Neon Free. The schema check used Render's published [JSON schema](https://render.com/schema/render.yaml.json) and Ajv 2020 locally. No hosted validation API or infrastructure was provisioned.

- Reviewed evaluator issuance, JWT, owner checks, webhook raw bytes, PostgreSQL serialization and uniqueness, recovery, ETA, support grounding and bonus policies. Reproduced a forwarded-header auth limit bypass on the unmodified configuration. The third invalid attempt returned 401 instead of 429. Removed forced Tomcat headers and prevented a missing JWT from consuming the auth bucket twice. Added two HTTP regressions and a synthetic environment test for the Neon TLS profile and Groq selection.
- The first recovery attempt retained three GEO entries under ordinary Redis persistence. The local demo now uses a disposable 25 MB Redis with persistence disabled and a 512 MB application container. The final bonus demo verified two active compatible orders, no offers for incompatible and third orders, surge preference, 600/60 quota headers and zero remaining slots for the recovered rider. A paid waiting job survived the application restart and empty Redis. A fresh ping led to exactly one released assignment.
- The first local smoke exposed a vendor JSON health media type. Fixed parsing and reran `scripts/phase7-bonus-demo.ps1 -Smoke`. The prepayment snapshot, payment, status updates, assignment, pickup, movement (293 to 36 seconds ETA), terminal redaction and actual EOF passed. Owner checks included support 401 and 403. Public HTTP and loopback without the explicit flag were rejected. The public HTTPS path, proxy chain, 0.1 CPU budget, remote TLS handshake and fresh hosted Groq key remain unverified. No deployment credential was available. The live Groq evidence above is historical.
- Preserved V1–V5, all baseline tests, wrappers, scripts and historical evidence. Removed generated local logs and build output, expanded ignores and replaced a machine-specific JDK path. No tracked source or reproducibility assets required deletion. No human review of this corrective pass is claimed.
- After cleanup, `.\mvnw.cmd -B -ntp clean verify` passed all 84 tests (81 preserved plus three new, zero failures, errors or skips, 3 min 39 s). A scan of 150 tracked files found environment references, placeholder examples and synthetic test fixtures. No live credentials were identified. The previous tracking and fallback demonstration also passed via `scripts/phase6.ps1 -Smoke`.

## Phase 7 Azure resumption & heartbeat fix · 2026-12-27

Antigravity resumed the interrupted Phase 7 Azure deployment work on `feature/phase-7-deployment` (`ac697b6`), preserving all 9 modified/untracked Azure files.

- Diagnosed `azure-verify.log` failure in `LocationApiTest.concurrentRefreshAndCleanersKeepLastCompletePing:169` (`expected: 2026-12-27T03:19:37.741Z`, `actual: 2026-12-27T03:19:37.740Z`): `src/main/resources/redis/ping.lua` wrote raw non-monotonic Redis `TIME` (`gettimeofday()`) directly via `ZADD`, so a 1 ms backward wall-clock step let a later ping overwrite a newer heartbeat score. (Float64 rounding and `cleanup.lua` were ruled out.)
- Fixed `ping.lua` to preserve monotonic heartbeats across small backward clock steps (`existing > now` and `existing - now <= 5000` ms) while allowing far-future corrupt scores to recover on the next real ping. Added `pingIsMonotonicAcrossSmallBackwardClockStepAndRecoversFromFarFutureScore` in `LocationApiTest` without weakening any existing assertions.
- Verified `LocationApiTest` passed **3/3 consecutive runs** (`11/11` each), then `.\mvnw.cmd -B -ntp clean verify` passed **85 tests, 0 failures, 0 errors, 0 skips** (`02:22 min`).
- Reviewed `Caddyfile`, `compose.production.yml` (internal-only `storage` network, fixed Caddy IP `172.29.77.2` trusted by Tomcat, Redis AOF + `noeviction`, persistent volumes), `docs/AZURE.md`, `scripts/azure-vm.ps1`, `scripts/phase6.mjs` (`--https` mode), `GroqProvider.java` (DEBUG integer tool count only), `.env.example`, `README.md`, and `docs/WALKTHROUGH.md`. No new VM provisioned, no Azure cost incurred, and no live deployment performed yet.

## Phase 7 final submission-readiness audit · 2026-12-27

User provided verified Azure production evidence for deployed revision `af8ffc973d6b7d0f84222a261a8bd0f74953ef04` at `https://tomato-live.indiasouthcentral.cloudapp.azure.com` (85 tests + GitHub CI green).

- Audited mandatory requirements (M1–M7, engineering) and bonuses (A–C) against implementation and separated production evidence from local test results.
- Audited security: zero tracked secrets; `PaymentController` verifies raw `byte[]` HMAC-SHA256 before JSON parsing with strict duplicate-key/trailing-token rejection; `EvaluationController` gated by `tomato.eval-enabled`; `RateLimitFilter` enforces `RATE_LIMIT_DEFAULT_MAX=600` plus invalid-JWT IP throttling with exact Caddy proxy trust (`172.29.77.2`); **no CORS configured** (noted as a Phase 8 frontend constraint).
- Updated `README.md`, `docs/PROGRESS.md`, `docs/WALKTHROUGH.md`, and `docs/AZURE.md` with Azure as the primary deployed path and removed the stale `render.yaml` claim from `PROGRESS.md` (kept `render.yaml` and `DeploymentConfigTest` untouched to avoid breaking tests or deleting historical artifacts).
- Recorded honest caveats: no worker kill during prod run, `max_active_per_rider=1` in prod run, Redis AOF verified without claiming every key survived recreation, effective `AI_LOG_LEVEL=INFO` still to be confirmed on the running container, and `EVAL_ENABLED` window to be confirmed against original competition instructions.
- No code changes, no Azure mutations, no frontend work started, and no PR merge performed.

## Phase 8 · 2026-12-27 (frontend implementation & same-origin edge)

PR #4 was merged into `main` (`0a010d4`, post-merge CI run `52070191010` succeeded). Antigravity implemented the complete `frontend/` SPA on `feature/phase-8-frontend` with **zero backend code or migration changes**:

- Scaffolded React 19 + strict TypeScript + Vite + Tailwind CSS v4 + React Router + Leaflet (OpenStreetMap) + Recharts + Lucide + Vitest (`frontend/package-lock.json` committed; `frontend/dist/` excluded from git).
- Built Landing, Auth, Customer Portal (demo catalog labeled mock pricing, `Idempotency-Key` reuse, lifecycle timeline, cancellation, authenticated `fetch()`/`ReadableStream` SSE with fragmented chunk parsing, reconnect backoff, terminal EOF & JWT expiry, Leaflet map, grounded AI support chat), Restaurant Portal (authorized order lookup, payment-gated accept, READY, cancel), mobile-first Rider Portal (manual/browser/simulated GPS pings, offer polling with approximate ~30s timer, accept, pickup, deliver), session-scoped Operations Command Center, Engineering Performance Dashboard (historical Azure `af8ffc9` + separate local dense-pickup evidence), Architecture Explorer, and guided 15-step Demo Flow (terminal-assisted HMAC webhook helper; never exposes `PAYMENT_WEBHOOK_SECRET` in browser code).
- Prepared same-origin static hosting via `Dockerfile.edge`, `Dockerfile.edge.dockerignore`, updated `Caddyfile` (explicit `@backend` matcher preserving `/api/*`, `/docs`, `/swagger-ui/*`, `/v3/api-docs*`, `/actuator/health` with no SPA interception), and `compose.production.yml`. Added `frontend` CI job in `.github/workflows/ci.yml`.
- Verified `typecheck`, `eslint src`, `vitest run` (`9/9`), `vite build`, `Dockerfile.edge` build, Caddy routing assertions, and real headless Chrome E2E workflow across an isolated full-stack Compose stack (`0` console/page errors, `0` horizontal overflow at `390px`/`768px`/`1440px`, wrong-role `RoleGate` block confirmed, 9 screenshots captured in `docs/screenshots/`). Fixed 3 minor visual polish issues spotted in screenshot review (distance `.toFixed(2)`, header `whitespace-nowrap`, Recharts Y-axis width).
- Not yet deployed to Azure; waiting for independent PR #5 review and approval.
