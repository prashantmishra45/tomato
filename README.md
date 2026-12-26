# Tomato Live

A food delivery backend for AccioJob India AI Open Round 2. The design target is 50,000 orders per day in one city. Phase 5 adds customer SSE tracking, estimated arrival times and grounded support. Phase 4 adds asynchronous dispatch, rider offers, assignment and delivery. Phase 3 adds authenticated rider pings, Redis GEO, heartbeat expiry and internal nearest-rider discovery. Phase 2 adds idempotent orders, authorized transitions, signed mock payments and a durable READY outbox. Phase 1 provides accounts, actor profiles, authentication, role checks, public health and OpenAPI, and opt-in evaluator provisioning.

Java 21, Spring Boot 3.5, Maven Wrapper, MVC, Validation, Security OAuth2 resource server, BCrypt, Spring Data JPA, Flyway, PostgreSQL 16, Spring Data Redis, Redis 7, springdoc and Actuator. Tests use JUnit 5, Mockito and Testcontainers.

## Run with Docker Compose

From the repository root with Docker Desktop or Docker Engine and Compose v2 running, copy .env.example to .env. Keep this file private. Set DB_PASSWORD, JWT_SECRET and PAYMENT_WEBHOOK_SECRET to separate random values. For example, run `openssl rand -base64 32` three times. On Windows PowerShell this creates a local file only if it does not already exist.

```powershell
function New-TomatoSecret {
    $bytes = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    [Convert]::ToBase64String($bytes)
}
if (!(Test-Path .env)) {
    (Get-Content .env.example) -replace '^DB_PASSWORD=', "DB_PASSWORD=$(New-TomatoSecret)" -replace '^JWT_SECRET=', "JWT_SECRET=$(New-TomatoSecret)" -replace '^PAYMENT_WEBHOOK_SECRET=', "PAYMENT_WEBHOOK_SECRET=$(New-TomatoSecret)" | Set-Content .env -Encoding ascii
}
docker compose up --build -d
docker compose ps
```

Open [Swagger UI](http://localhost:8080/docs), [OpenAPI JSON](http://localhost:8080/v3/api-docs) and [health](http://localhost:8080/actuator/health). Health checks PostgreSQL and Redis. Use `docker compose down` to stop, keeping the database volume. Changing DB_PASSWORD after initialization requires changing the database role password too.

## Run the JVM directly

Install JDK 21 and set JAVA_HOME. For local dependencies use `docker compose up -d postgres redis`. Export configuration to the JVM process. Compose reads .env automatically, Spring Boot does not. For the simple generated file above in PowerShell use

```powershell
Get-Content .env | Where-Object { $_ -match '^[A-Z_]+=.+' } | ForEach-Object {
    $name, $value = $_ -split '=', 2
    Set-Item "Env:$name" $value
}
.\mvnw.cmd spring-boot:run
```

On Unix use `./mvnw spring-boot:run`. A hosted deployment can run the image directly with external services.

| Environment | Meaning |
|---|---|
| DB_URL, DB_USER, DB_PASSWORD | JDBC PostgreSQL URL (default jdbc:postgresql://localhost:5432/tomato), user (tomato), required password |
| RIDER_OFFLINE_TIMEOUT_SECONDS | Default 60, range 1–3600. Offline at the cutoff |
| RIDER_LOCATION_CLEANUP_INTERVAL_SECONDS | Default 15, range 1–3600. Up to 256 stale riders per run per instance |
| DISPATCH_SEARCH_RADIUS_KM | Default 5, range 0.001–100. Project assumption for internal searches |
| REDIS_URL | Defaults to redis://localhost:6379. Use rediss:// for TLS |
| PORT | HTTP port defaults to 8080. Compose maps 8080 |
| JWT_SECRET | Required Base64 of at least 32 cryptographically random bytes for HS256 |
| JWT_TTL | ISO duration, default PT2H |
| ADMIN_EMAIL, ADMIN_PASSWORD | Optional pair, applied on startup. Creates a missing admin only. Refuses to promote an existing non-admin. Does not rotate an existing password. Remove both after provisioning and restart |
| APP_BIND_ADDRESS | Compose host binding defaults to 127.0.0.1 to keep local evaluation private |
| PAYMENT_WEBHOOK_SECRET | Literal UTF-8 signing key. Missing or blank disables verification with HTTP 503. Use the provider-supplied value only in the evaluation environment |
| PAYMENT_WEBHOOK_TOLERANCE_SECONDS | Maximum clock difference in either direction, default 300 seconds |
| EVAL_MAX_ACTORS | Aggregate limit per request, default 1500 to preserve 500 per role. Lower on shared hosts |
| EVAL_ENABLED | Defaults to false. Set true only on isolated evaluation deployments |

Compose uses internal service URLs and the tomato database user. Use TLS and private service networks in production. Bearer tokens expire without refresh or immediate revocation. Rotating the signing key invalidates all outstanding tokens.

Flyway applies V1–V5 in src/main/resources/db/migration on startup. V1 defines accounts, V2 orders and history, V3 payment records and provider events, V4 the outbox and V5 dispatch jobs, offers and assignments. Hibernate validates mapped entities. Add new versioned migrations for future changes.

## Try the API

Bash examples use a local test account. Use unique credentials on any shared deployment.

```bash
base=http://localhost:8080
curl -sS "$base/api/auth/register" -H 'Content-Type: application/json' \
  -d '{"email":"demo@example.org","password":"local-example-only","role":"CUSTOMER"}'
curl -sS "$base/api/auth/login" -H 'Content-Type: application/json' \
  -d '{"email":"demo@example.org","password":"local-example-only"}'
# Set TOKEN to the returned token
curl -sS "$base/api/auth/me" -H "Authorization: Bearer $TOKEN"
```

Registration requires 10–72 characters within 72 UTF-8 bytes. Use RIDER with capacity or RESTAURANT with lat and lng for other public roles. Only admins may call GET /api/admin/me.

After enabling EVAL_ENABLED and recreating the app with `docker compose up -d app`, provision a batch without authentication.

```bash
curl -sS "$base/api/eval/actors" -H 'Content-Type: application/json' \
  -d '{"riders":100,"restaurants":5,"customers":20,"near":{"lat":23.3441,"lng":85.3096},"rider_capacity":2}'
```

**Anyone with network access can create persistent actors and obtain their tokens while enabled.** Restrict network access, use a disposable database and separate signing key, and turn the flag off after evaluation. Existing tokens remain valid until expiry or key rotation. Actors have no password login. Seed coordinates within 0.005 degrees on each axis do not make riders online. Send authenticated pings about every five seconds. Eligibility expires after 60 seconds of silence by default.

## Phase 2 local demonstration

Use the generated .env file above. If upgrading, add a separate PAYMENT_WEBHOOK_SECRET and export it to this shell. Run from the project root in PowerShell with local Docker. The script creates persistent test actors and one paid READY order. Use an isolated development database.

```powershell
Get-Content .env | Where-Object { $_ -match '^PAYMENT_WEBHOOK_SECRET=.+' } | ForEach-Object {
    $env:PAYMENT_WEBHOOK_SECRET = ($_ -split '=', 2)[1]
}
$env:EVAL_ENABLED='true'
docker compose up --build --wait --wait-timeout 180
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\phase2-smoke.ps1
$env:EVAL_ENABLED='false'
docker compose up -d app
```

The script checks creation and retry, rejection before payment, a raw signed webhook without JWT, replay rejection, restaurant acceptance, READY, an owner read and exactly one ORDER_READY row via psql. Set `$env:DISPATCH_ENABLED='false'` for the Phase 2 and 3 demonstrations because those legacy scripts assert the row is still unpublished. See [the API contract](docs/API_CONTRACT.md) for JSON, authorization and cancellation rules.

INR totals are mock client prices. Production pricing needs an authoritative menu. Successful payments on cancelled orders stay recorded. Refunds are unsupported. READY publishes asynchronously. Pickup and delivery require an accepted assignment.

## Phase 3 local demonstration

Start with the isolated Compose setup above and export PAYMENT_WEBHOOK_SECRET into the same PowerShell session used to run the script. Set EVAL_ENABLED only on this isolated stack. The script modifies only its own generated riders and runs the Phase 2 demonstration afterward. Use the default heartbeat and cleanup settings or a shorter cleanup interval.

```powershell
$env:EVAL_ENABLED='true'
$env:RIDER_LOCATION_CLEANUP_INTERVAL_SECONDS='3'
docker compose up --build --wait --wait-timeout 180
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\phase3-smoke.ps1
$env:EVAL_ENABLED='false'
Remove-Item Env:RIDER_LOCATION_CLEANUP_INTERVAL_SECONDS
docker compose up -d app
```

The script creates three riders, sends two rounds of pings, checks GEO positions and heartbeat scores, ages a test heartbeat, checks the Redis freshness rule, waits for scheduled removal and sends a return ping. LocationApiTest separately tests internal discovery before cleanup. No location read route is public.

For individual updates use the generated rider ID and its own token.

```bash
curl -sS "$base/api/riders/$RIDER_ID/location" -H "Authorization: Bearer $RIDER_TOKEN" \
  -H 'Content-Type: application/json' -d '{"lat":23.3441,"lng":85.3096}'
```

Coordinates must be JSON numbers within ±85.05112878 latitude and ±180 longitude. The service looks up the rider in PostgreSQL and writes only to Redis. See [architecture](ARCHITECTURE.md) for the two Redis keys, Lua scripts and candidate filtering. A candidate has no reservation.

## Phase 4 local demonstration

Use an isolated Compose project with the local payment secret exported. The shorter offer timeout below is for the smoke test. The service default is 30 seconds.

```powershell
$env:EVAL_ENABLED='true'
$env:DISPATCH_OFFER_TIMEOUT_SECONDS='8'
docker compose up --build --wait --wait-timeout 180
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\phase4-smoke.ps1
```

The demonstration provisions three riders and two restaurants, submits GPS pings and signed payments, and checks nearest selection, expiry, reassignment and delivery. Three paid orders subsequently enter READY concurrently. The script verifies that all five delivered orders have distinct assignments and zero occupied slots afterward.

| Dispatch setting | Default |
|---|---:|
| DISPATCH_ENABLED | true |
| DISPATCH_OFFER_TIMEOUT_SECONDS | 30 |
| DISPATCH_WORKER_CONCURRENCY | 2 |
| DISPATCH_OUTBOX_BATCH_SIZE | 16 |
| DISPATCH_POLL_MILLIS | 500 |
| DISPATCH_RETRY_BACKOFF_SECONDS | 5 |
| DISPATCH_EXPIRY_CHECK_INTERVAL_SECONDS | 1 |
| DISPATCH_PENDING_RECOVERY_SECONDS | 60 |

DISPATCH_ENABLED gates the background loops. All instances sharing the database and Redis should use compatible settings. Dispatch requires Redis 7 with Streams, Lua, XAUTOCLAIM and GEO access. Keep memory headroom and use no eviction. Poll and reclaim intervals affect recovery latency. Counters and timers under tomato.dispatch cover retries, capacity rejections, offer lifecycle, message failures and acceptance latency through the application's meter registry. Sensitive actuator endpoints remain private.

## Phase 5 local demonstration

Use an isolated Compose stack with EVAL_ENABLED=true and PAYMENT_WEBHOOK_SECRET exported. The default support mode is FALLBACK and needs no external key.

```powershell
docker compose up --build --wait --wait-timeout 180
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\phase5-smoke.ps1
```

Use the customer's bearer JWT for tracking and support. For the precise SSE and JSON contracts see [API contract](docs/API_CONTRACT.md). With curl, use `-N` for streaming and send the Authorization header. Reconnect after a stream closes with a valid token to get a fresh snapshot.

| Setting | Default and purpose |
|---|---|
| TRACKING_ENABLED | true. Enables SSE and the Pub/Sub subscriber |
| SSE_TIMEOUT_SECONDS | 900. Also bounded by JWT expiration |
| SSE_HEARTBEAT_SECONDS | 10. Keep-alive comment interval |
| SSE_MAX_CONNECTIONS / SSE_MAX_CONNECTIONS_PER_CUSTOMER | 256 / 4 per application instance. Global range is 1–512 |
| TRACKING_RECONCILE_INTERVAL_SECONDS | 5. Authoritative refresh even if notifications are missed |
| ETA_AVERAGE_SPEED_KMH | 20 |
| ETA_ROAD_DISTANCE_MULTIPLIER | 1.3 |
| ETA_PICKUP_BUFFER_SECONDS | 120 before pickup |
| SUPPORT_PREPARATION_MINUTES / SUPPORT_DISPATCH_MINUTES / SUPPORT_DELIVERY_MINUTES | 30 / 15 / 45 for overdue stage flags |
| AI_PROVIDER | FALLBACK. Set GROQ to opt in |
| GROQ_API_KEY | Blank by default. Set through private environment configuration |
| GROQ_MODEL | openai/gpt-oss-20b, configurable by account availability |
| AI_TIMEOUT_SECONDS | 6 for the entire exchange |
| AI_MAX_TOOL_CALLS / AI_MAX_RESPONSE_TOKENS | 4 / 512 |

When using Groq, the customer question and limited operational tool facts are sent to Groq. Exact rider positions and customer identifiers are omitted from backend tool outputs. Hosted support can choose which part of the grounded answer to emphasize. The default deterministic provider offers the same backend facts without an outbound call. ETA is an estimate based on geometry and configured assumptions, without traffic data.

Run `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\phase5-readiness.ps1` from the repository root with Docker and Node 22+ for the Phase 5.1 loopback benchmark. It runs the Phase 5 smoke, starts enabled and disabled writers against shared stores, exposes metrics only in the disposable stack and cleans it up. See [Phase 5.1 readiness results](docs/PHASE_5_1_READINESS.md).

## Deployment readiness

The multi-stage Dockerfile produces a non-root Java 21 image. The app and its health check use PORT. Compose is the local setup with fixed internal URLs and port 8080. For a standalone host supply external PostgreSQL JDBC and Redis URLs, database credentials and distinct secrets. Ensure the database role can apply migrations and Redis supports GEOSEARCH, ZMSCORE, TIME and Lua with the required read and write permissions. Health depends on both services. Swagger and health are public. Disable evaluation outside isolated test deployments.

Before a public launch, provision TLS, private backing services, secret rotation, PostgreSQL backups and Redis memory monitoring. Confirm clock synchronization, service connectivity, proxy behavior and peak latency on the target host. No external deployment or managed-service compatibility test has been performed.

## Verify and track scope

GitHub Actions uses Java 21, the Maven Wrapper and Docker-backed Testcontainers on pull requests and pushes to main.

Run `./mvnw clean verify` (Windows `.\mvnw.cmd clean verify`) with Docker running. Testcontainers starts disposable databases. For isolated security unit tests use `./mvnw -Dtest=SecurityTest test`.

Phase 3 clean verification passed 45 tests (32 preserved, 13 new, zero skipped). The final local 10-thread burst completed 200 pings for 100 riders in 2.461 seconds. The Compose demonstration checked movement, cleanup, return and the full Phase 2 workflow. See [verification details](docs/AI_USAGE_LOG.md).

Tracking and support are available. Hosted Groq is optional. The official concurrency scenario and production deployment remain pending. See [progress](docs/PROGRESS.md), [wire contracts](docs/API_CONTRACT.md), [architecture](ARCHITECTURE.md), [requirements](docs/REQUIREMENTS.md), [roadmap](docs/IMPLEMENTATION_PLAN.md) and [AI log](docs/AI_USAGE_LOG.md).
