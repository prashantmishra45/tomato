# Live Compose verification of simultaneous two-order batching, surge-aware assignment,
# and distributed rate limiting with RATE_LIMIT_DEFAULT_MAX=600.
param([switch]$Smoke)
$ErrorActionPreference='Stop'
$env:COMPOSE_PROJECT_NAME='tomato-bonus-demo-'+[guid]::NewGuid().ToString('N').Substring(0,8)
$env:DB_PASSWORD=[guid]::NewGuid().ToString('N')
$bytes=New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$env:JWT_SECRET=[Convert]::ToBase64String($bytes)
$env:PAYMENT_WEBHOOK_SECRET=[guid]::NewGuid().ToString('N')
$env:COMPOSE_DISABLE_ENV_FILE='1'
$env:AI_PROVIDER='FALLBACK'
$env:GROQ_API_KEY=''
$env:APP_BIND_ADDRESS='127.0.0.1'
$env:EVAL_ENABLED='true'
$env:DISPATCH_ENABLED='true'
$env:TRACKING_ENABLED='true'
$env:DISPATCH_BATCHING_ENABLED='true'
$env:DISPATCH_SURGE_ENABLED='true'
$env:RATE_LIMIT_ENABLED='true'
$env:RATE_LIMIT_DEFAULT_MAX='600'
$env:RATE_LIMIT_PING_MAX='60'
$env:BASE_URL='http://127.0.0.1:8080'
$env:DISPATCH_POLL_MILLIS='1000'
$env:DISPATCH_EXPIRY_CHECK_INTERVAL_SECONDS='2'
$env:SSE_MAX_CONNECTIONS='64'
$env:FORWARD_HEADERS_STRATEGY='none'
$env:DISPATCH_OFFER_TIMEOUT_SECONDS='30'
$env:RIDER_OFFLINE_TIMEOUT_SECONDS='60'
$override=New-TemporaryFile
$env:COMPOSE_FILE="docker-compose.yml;$($override.FullName)"
try {
    @"
services:
  app:
    mem_limit: 512m
    environment:
      JAVA_TOOL_OPTIONS: "-Xms64m -Xmx224m -Xss512k -XX:+UseSerialGC -XX:ActiveProcessorCount=2"
      SPRING_DATASOURCE_HIKARI_MAXIMUMPOOLSIZE: "5"
      SPRING_DATASOURCE_HIKARI_MINIMUMIDLE: "0"
      SPRING_DATASOURCE_HIKARI_IDLETIMEOUT: "60000"
      SERVER_TOMCAT_THREADS_MAX: "32"
      SERVER_TOMCAT_THREADS_MINSPARE: "2"
  redis:
    command: ["redis-server", "--save", "", "--appendonly", "no", "--maxmemory", "25mb", "--maxmemory-policy", "noeviction"]
"@ | Set-Content -LiteralPath $override.FullName -Encoding ascii
    docker compose up --build --wait --wait-timeout 180
    if ($LASTEXITCODE) { throw 'Compose startup failed' }
    if ($Smoke) {
        node scripts/phase7-prod-smoke.mjs --allow-local-http
        if ($LASTEXITCODE) { throw 'Loopback smoke failed' }
        return
    }
    node scripts/phase7-bonus-demo.mjs
    if ($LASTEXITCODE) { throw 'Bonus demo failed' }
} finally {
    docker compose down -v
    Remove-Item -LiteralPath $override.FullName
}
