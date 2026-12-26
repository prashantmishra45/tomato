# Isolated dense pickup benchmark: 200 riders (50 offline, 50 full, 50 pre-offered, 50 available).
$ErrorActionPreference='Stop'
$env:COMPOSE_PROJECT_NAME='tomato-dense-'+[guid]::NewGuid().ToString('N').Substring(0,8)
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
$env:RIDER_LOCATION_CLEANUP_INTERVAL_SECONDS='120'
try {
    docker compose up --build --wait --wait-timeout 180
    if ($LASTEXITCODE) { throw 'Compose startup failed' }
    node scripts/phase6-dense.mjs
    if ($LASTEXITCODE) { throw 'Dense pickup benchmark failed' }
} finally {
    docker compose down -v
}
