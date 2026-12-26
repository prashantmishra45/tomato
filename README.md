# Tomato Live

A food delivery backend for AccioJob India AI Open Round 2. The design target is 50,000 orders per day in one city. Phase 1 provides accounts, actor profiles, authentication, role checks, public health and OpenAPI, and opt-in evaluator provisioning.

Java 21, Spring Boot 3.5, Maven Wrapper, MVC, Validation, Security OAuth2 resource server, BCrypt, Spring Data JPA, Flyway, PostgreSQL 16, Spring Data Redis, Redis 7, springdoc and Actuator. Tests use JUnit 5, Mockito and Testcontainers.

## Run with Docker Compose

From the repository root with Docker Desktop or Docker Engine and Compose v2 running, copy .env.example to .env. Keep this file private. Set DB_PASSWORD and JWT_SECRET to separate random values. For example, run `openssl rand -base64 32` twice. On Windows PowerShell this creates a local file only if it does not already exist.

```powershell
function New-TomatoSecret {
    $bytes = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    [Convert]::ToBase64String($bytes)
}
if (!(Test-Path .env)) {
    (Get-Content .env.example) -replace '^DB_PASSWORD=', "DB_PASSWORD=$(New-TomatoSecret)" -replace '^JWT_SECRET=', "JWT_SECRET=$(New-TomatoSecret)" | Set-Content .env -Encoding ascii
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
| REDIS_URL | Defaults to redis://localhost:6379. Use rediss:// for TLS |
| PORT | HTTP port defaults to 8080. Compose maps 8080 |
| JWT_SECRET | Required Base64 of at least 32 cryptographically random bytes for HS256 |
| JWT_TTL | ISO duration, default PT2H |
| ADMIN_EMAIL, ADMIN_PASSWORD | Optional pair, applied on startup. Creates a missing admin only. Refuses to promote an existing non-admin. Does not rotate an existing password. Remove both after provisioning and restart |
| EVAL_ENABLED | Defaults to false. Set true only on isolated evaluation deployments |

Compose uses internal service URLs and the tomato database user. Use TLS and private service networks in production. Bearer tokens expire without refresh or immediate revocation. Rotating the signing key invalidates all outstanding tokens.

Flyway applies src/main/resources/db/migration/V1__accounts_and_profiles.sql on startup. Hibernate validates the resulting users, restaurants and riders tables. Add new versioned migrations for future changes.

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

**Anyone with network access can create persistent actors and obtain their tokens while enabled.** Restrict network access, use a disposable database and separate signing key, and turn the flag off after evaluation. Existing tokens remain valid until expiry or key rotation. Actors have no password login. Seed coordinates within 0.005 degrees on each axis do not make riders online. Phase 3 will require authenticated location pings every five seconds and expire eligibility after 60 seconds of silence.

## Verify and track scope

Run `./mvnw clean verify` (Windows `.\mvnw.cmd clean verify`) with Docker running. Testcontainers starts disposable databases. For isolated security unit tests use `./mvnw -Dtest=SecurityTest test`.

No order, payment, GPS ingestion, dispatch, tracking or AI endpoints yet. No load testing or production deployment yet. See [progress](docs/PROGRESS.md), [wire contracts](docs/API_CONTRACT.md), [architecture](ARCHITECTURE.md), [requirements](docs/REQUIREMENTS.md), [roadmap](docs/IMPLEMENTATION_PLAN.md) and [AI log](docs/AI_USAGE_LOG.md).
