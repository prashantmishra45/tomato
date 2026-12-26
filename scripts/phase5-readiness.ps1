# Disposable local benchmark. Requires Node 22+, Docker, and free ports 8080–8082, 5432 and 6379.
param([switch]$LiveOnly)
$ErrorActionPreference = 'Stop'
$readinessGroqKey = $env:GROQ_API_KEY
$env:COMPOSE_PROJECT_NAME = 'tomato-readiness-' + [guid]::NewGuid().ToString('N').Substring(0,8)
$env:DB_PASSWORD = [guid]::NewGuid().ToString('N')
$key = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($key)
$env:JWT_SECRET = [Convert]::ToBase64String($key)
$env:PAYMENT_WEBHOOK_SECRET = [guid]::NewGuid().ToString('N')
$env:ADMIN_EMAIL = 'readiness@example.org'
$env:ADMIN_PASSWORD = [guid]::NewGuid().ToString('N')
$env:APP_BIND_ADDRESS = '127.0.0.1'
$env:EVAL_ENABLED = 'true'
$env:AI_PROVIDER = 'FALLBACK'
$env:GROQ_API_KEY = ''
$env:DISPATCH_ENABLED = 'true'
$env:TRACKING_ENABLED = 'true'
$env:SSE_HEARTBEAT_SECONDS = '1'
$env:SSE_TIMEOUT_SECONDS = '90'
$env:SSE_MAX_CONNECTIONS = '32'
$env:SSE_MAX_CONNECTIONS_PER_CUSTOMER = '4'
$env:TRACKING_RECONCILE_INTERVAL_SECONDS = '4'
if ($LiveOnly) {
    if (!$readinessGroqKey) { throw 'Set the development Groq credential in the process environment first' }
    $env:AI_PROVIDER = 'GROQ'
    $env:AI_TIMEOUT_SECONDS = '12'
    $env:GROQ_API_KEY = $readinessGroqKey
}
$override = New-TemporaryFile
$containers = [System.Collections.Generic.List[string]]::new()
$compose = @('compose','-f','docker-compose.yml','-f',$override.FullName)

function Start-ReadinessWriter($port,$tracking,$provider='FALLBACK') {
    $id = docker @compose run -d --no-deps -p "127.0.0.1:${port}:8080" -e DISPATCH_ENABLED=false -e "TRACKING_ENABLED=$tracking" -e "AI_PROVIDER=$provider" -e GROQ_API_KEY app |
        Select-Object -Last 1
    if ($LASTEXITCODE -ne 0 -or $id -notmatch '^[a-f0-9]{64}$') { throw "Failed to start writer $port" }
    $containers.Add($id)
    $deadline = [DateTime]::UtcNow.AddSeconds(100)
    do {
        try {
            if ((Invoke-RestMethod "http://127.0.0.1:$port/actuator/health" -TimeoutSec 3).status -eq 'UP') { return }
        } catch {}
        Start-Sleep -Seconds 1
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Writer $port did not become healthy"
}
try {
    'services:', '  app:', '    environment:', '      MANAGEMENT_ENDPOINTS_WEB_EXPOSURE_INCLUDE: health,metrics' |
        Set-Content -LiteralPath $override.FullName -Encoding ascii
    docker @compose up --build --wait --wait-timeout 180
    if ($LASTEXITCODE -ne 0) { throw 'Readiness stack startup failed' }
    if ($LiveOnly) {
        $env:GROQ_API_KEY = ''
        node .\scripts\phase5-readiness.mjs --live http://127.0.0.1:8080
        if ($LASTEXITCODE -ne 0) { throw 'Live Groq verification failed' }
        return
    }
    powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\phase5-smoke.ps1
    if ($LASTEXITCODE -ne 0) { throw 'Phase 5 smoke failed' }
    Start-ReadinessWriter 8081 'true'
    Start-ReadinessWriter 8082 'false'
    node .\scripts\phase5-readiness.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Readiness workload failed' }
    if (!$readinessGroqKey -and (Test-Path -LiteralPath .env)) {
        $line = Get-Content -LiteralPath .env | Where-Object {$_ -match '^GROQ_API_KEY=.+$'} | Select-Object -First 1
        if ($line) { $readinessGroqKey = ($line -split '=', 2)[1].Trim().Trim('"').Trim("'") }
    }
    if ($readinessGroqKey) {
        $env:GROQ_API_KEY = $readinessGroqKey
        try {
            Start-ReadinessWriter 8083 'false' 'GROQ'
            node .\scripts\phase5-readiness.mjs --live http://127.0.0.1:8083
            if ($LASTEXITCODE -ne 0) { throw 'Live Groq verification failed' }
        } finally { $env:GROQ_API_KEY = '' }
    } else {
        Write-Host 'Live Groq verification pending. No credential configured in the runtime environment.'
    }
} finally {
    foreach ($id in $containers) { docker container rm -f $id | Out-Null }
    docker @compose down -v
    Remove-Item -LiteralPath $override.FullName
}
