# Use only on an isolated local Compose stack with evaluator provisioning enabled.
$ErrorActionPreference = 'Stop'
$api = 'http://127.0.0.1:8080/api'
$geo = 'tomato:location:{riders}:geo'
$beat = 'tomato:location:{riders}:heartbeat'
$batch = '{"riders":3,"customers":1,"restaurants":1,"near":{"lat":23.3441,"lng":85.3096},"rider_capacity":2}'
$actors = Invoke-RestMethod -Uri "$api/eval/actors" -Method Post -ContentType 'application/json' -Body $batch
if ($actors.riders.Count -ne 3) { throw 'Evaluator setup failed' }

function Invoke-TomatoRedis {
    $reply = docker compose exec -T redis redis-cli --raw @args
    if ($LASTEXITCODE -ne 0) { throw 'Redis check failed' }
    return $reply
}

function Send-TomatoLocation($actor, $lat, $lng) {
    $headers = @{Authorization="Bearer $($actor.token)"}
    $json = @{lat=$lat;lng=$lng} | ConvertTo-Json -Compress
    $result = Invoke-RestMethod -Method Post -Uri "$api/riders/$($actor.id)/location" -Headers $headers -ContentType 'application/json' -Body $json
    if (!$result.online -or $result.rider_id -ne $actor.id) { throw 'Ping failed' }
    $score = Invoke-TomatoRedis ZSCORE $beat $actor.id
    if ([long]$score -ne ([DateTimeOffset]$result.last_seen).ToUnixTimeMilliseconds()) { throw 'Heartbeat mismatch' }
    $pos = Invoke-TomatoRedis GEOPOS $geo $actor.id
    if ([math]::Abs([double]$pos[0]-$lng) -gt 0.00001 -or [math]::Abs([double]$pos[1]-$lat) -gt 0.00001) {
        throw 'Coordinate mismatch'
    }
    return [long]$score
}

$first = @{}
foreach ($actor in $actors.riders) {
    $first[$actor.id] = Send-TomatoLocation $actor 23.3441 85.3096
}
foreach ($actor in $actors.riders) {
    $second = Send-TomatoLocation $actor 23.3451 85.3106
    if ($second -le $first[$actor.id]) { throw 'Heartbeat did not advance' }
}
$hits = @(Invoke-TomatoRedis GEOSEARCH $geo FROMLONLAT 85.3106 23.3451 BYRADIUS 50 m)
foreach ($actor in $actors.riders) {
    if ($actor.id -notin $hits) { throw 'Missing GEO member' }
}
Write-Host 'Three riders moved and refreshed their indexed positions and timestamps.'

# Age only a newly generated test member. Internal discovery is separately tested in LocationApiTest.
$stale = $actors.riders[0]
Invoke-TomatoRedis ZADD $beat 1 $stale.id | Out-Null
$timeout = [int](docker compose exec -T app printenv RIDER_OFFLINE_TIMEOUT_SECONDS)
$interval = [int](docker compose exec -T app printenv RIDER_LOCATION_CLEANUP_INTERVAL_SECONDS)
$check = "local t=redis.call('TIME') local s=redis.call('ZSCORE',KEYS[1],ARGV[1]) if s and tonumber(s)>t[1]*1000+math.floor(t[2]/1000)-tonumber(ARGV[2])*1000 then return 1 end return 0"
if ((Invoke-TomatoRedis EVAL $check 1 $beat $stale.id $timeout) -ne '0') { throw 'Stale heartbeat included' }
$deadline = [DateTime]::UtcNow.AddSeconds($interval + 10)
while ((Invoke-TomatoRedis ZSCORE $geo $stale.id) -and [DateTime]::UtcNow -lt $deadline) {
    Start-Sleep -Milliseconds 500
}
if ((Invoke-TomatoRedis ZSCORE $geo $stale.id) -or (Invoke-TomatoRedis ZSCORE $beat $stale.id)) {
    throw 'Scheduled cleanup did not remove both entries'
}
Send-TomatoLocation $stale 23.3441 85.3096 | Out-Null
Write-Host 'Stale rider excluded, cleaned and restored by an authenticated ping.'
& "$PSScriptRoot\phase2-smoke.ps1"
