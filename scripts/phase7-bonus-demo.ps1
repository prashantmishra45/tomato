# Live Compose verification of simultaneous two-order batching, surge-aware assignment,
# and distributed rate limiting with RATE_LIMIT_DEFAULT_MAX=600.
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
try {
    docker compose up --build --wait --wait-timeout 180
    if ($LASTEXITCODE) { throw 'Compose startup failed' }
    node scripts/phase7-bonus-demo.mjs
    if ($LASTEXITCODE) { throw 'Bonus demo failed' }
} finally {
    docker compose down -v
}
