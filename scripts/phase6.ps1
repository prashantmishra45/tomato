# Each run owns a fresh loopback stack and database. Run from the repository root.
param([ValidateSet(200,300)][int]$Orders=300,[switch]$Smoke,[switch]$Bonuses)
$ErrorActionPreference='Stop'
$env:COMPOSE_PROJECT_NAME='tomato-validation-'+[guid]::NewGuid().ToString('N').Substring(0,8)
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
$env:DISPATCH_OFFER_TIMEOUT_SECONDS='30'
$env:RIDER_OFFLINE_TIMEOUT_SECONDS='60'
if ($Bonuses) {
    $env:DISPATCH_BATCHING_ENABLED='true'
    $env:DISPATCH_SURGE_ENABLED='true'
    $env:RATE_LIMIT_ENABLED='true'
    # Busy nearest riders poll offers every 1.2s plus accept/pickup/deliver under 300-order burst load.
    $env:RATE_LIMIT_DEFAULT_MAX='600'
} else {
    $env:DISPATCH_BATCHING_ENABLED='false'
    $env:DISPATCH_SURGE_ENABLED='false'
    $env:RATE_LIMIT_ENABLED='false'
}
try {
    docker compose up --build --wait --wait-timeout 180
    if ($LASTEXITCODE) { throw 'Compose startup failed' }
    if ($Smoke) {
        powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/phase5-smoke.ps1
        if ($LASTEXITCODE) { throw 'Phase 5 smoke failed' }
        return
    }
    $worker=docker compose run -d --no-deps app | Select-Object -Last 1
    if ($LASTEXITCODE -or $worker -notmatch '^[0-9a-f]{64}$') { throw 'Second worker startup failed' }
    $deadline=[DateTime]::UtcNow.AddSeconds(120)
    do {
        $health=docker inspect --format '{{.State.Health.Status}}' $worker
        if ($health -eq 'healthy') { break }
        Start-Sleep -Seconds 1
    } while ([DateTime]::UtcNow -lt $deadline)
    if ($health -ne 'healthy') { throw 'Second worker unhealthy' }
    node scripts/phase6.mjs $Orders $worker
    if ($LASTEXITCODE) {
        Write-Host "--- APP LOGS (TAIL 60) ---"
        docker compose logs --tail 60 app
        Write-Host "--- PG ACTIVITY ---"
        docker compose exec -T postgres psql -U tomato -c "select state,wait_event_type,wait_event,count(*) from pg_stat_activity where datname='tomato' group by 1,2,3;"
        throw 'Workload failed'
    }
} finally {
    if ($worker -match '^[0-9a-f]{64}$') { docker container rm -f $worker | Out-Null }
    docker compose down -v
}
