# Runs isolated local Compose (Postgres + Redis + Spring Boot + Caddy SPA edge)
# and executes scripts/phase8-e2e.mjs. Requires Chrome and PLAYWRIGHT_CORE (e.g. path to playwright-core).
param(
    [string]$PlaywrightCore = $env:PLAYWRIGHT_CORE,
    [string]$ChromePath = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
)
$ErrorActionPreference = 'Stop'
if (!$PlaywrightCore) { throw 'Pass -PlaywrightCore <path-to-playwright-core> or set PLAYWRIGHT_CORE.' }

$env:COMPOSE_PROJECT_NAME = 'tomato-p8-e2e-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
$env:DB_PASSWORD = [guid]::NewGuid().ToString('N')
$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$env:JWT_SECRET = [Convert]::ToBase64String($bytes)
$env:PAYMENT_WEBHOOK_SECRET = [guid]::NewGuid().ToString('N')
$env:COMPOSE_DISABLE_ENV_FILE = '1'
$env:PUBLIC_HOST = ':80'
$env:EVAL_ENABLED = 'true'
$env:AI_PROVIDER = 'FALLBACK'
$env:GROQ_API_KEY = ''
$env:DISPATCH_BATCHING_ENABLED = 'true'
$env:DISPATCH_SURGE_ENABLED = 'true'
$env:RATE_LIMIT_ENABLED = 'true'
$env:RATE_LIMIT_DEFAULT_MAX = '600'

$override = Join-Path ([IO.Path]::GetTempPath()) ($env:COMPOSE_PROJECT_NAME + '.yml')
@"
services:
  caddy:
    ports: !override
      - "127.0.0.1:8088:80"
"@ | Set-Content -Path $override -Encoding ascii

try {
    docker compose -f compose.production.yml -f $override up --build -d --wait --wait-timeout 240
    if ($LASTEXITCODE) { throw 'E2E Compose startup failed' }
    $env:BASE_URL = 'http://127.0.0.1:8088'
    $env:PLAYWRIGHT_CORE = $PlaywrightCore
    $env:CHROME_PATH = $ChromePath
    node scripts/phase8-e2e.mjs
    if ($LASTEXITCODE) { throw 'E2E browser test failed' }
} finally {
    docker compose -f compose.production.yml -f $override down -v
    Remove-Item -LiteralPath $override -ErrorAction SilentlyContinue
}
