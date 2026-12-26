# Run against an isolated local Compose project with EVAL_ENABLED=true and the payment secret exported.
$ErrorActionPreference = 'Stop'
if (!$env:PAYMENT_WEBHOOK_SECRET) { throw 'Export the local payment secret first' }
$base = 'http://127.0.0.1:8080/api'
Add-Type -AssemblyName System.Net.Http

function Invoke-TrackingSmokeApi($route, $actor, $payload, $extra = @{}) {
    if ($actor) { $extra.Authorization = "Bearer $($actor.token)" }
    $request = @{Uri="$base/$route"; Headers=$extra; ContentType='application/json'}
    if ($null -ne $payload) {
        $request.Method='Post'
        $request.Body=($payload | ConvertTo-Json -Depth 5 -Compress)
    }
    Invoke-RestMethod @request
}

function Read-SmokeEvent($reader, $match) {
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    $event = ''
    while ([DateTime]::UtcNow -lt $deadline) {
        $task = $reader.ReadLineAsync()
        if (!$task.Wait([TimeSpan]::FromSeconds(5))) { throw 'Timed out waiting for an SSE line' }
        $line = $task.Result
        if ($null -eq $line) { throw 'Stream ended before expected event' }
        if ($line.StartsWith('event:')) { $event = $line.Substring(6).Trim() }
        if ($line.StartsWith('data:')) {
            $data = $line.Substring(5) | ConvertFrom-Json
            if (& $match $event $data) { return $data }
        }
    }
    throw 'Expected tracking update missing'
}

function Assert-SmokeForbidden($route, $actor, $payload) {
    try {
        Invoke-TrackingSmokeApi $route $actor $payload | Out-Null
        throw 'Authorization check unexpectedly succeeded'
    } catch {
        if (!$_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 403) { throw }
    }
}

$actors = Invoke-TrackingSmokeApi 'eval/actors' $null @{riders=1;restaurants=1;customers=2;near=@{lat=23.3;lng=85.3};rider_capacity=1}
$customer = $actors.customers[0]
$other = $actors.customers[1]
$rider = $actors.riders[0]
$kitchen = $actors.restaurants[0]
Invoke-TrackingSmokeApi "riders/$($rider.id)/location" $rider @{lat=23.30;lng=85.30} | Out-Null
$order = Invoke-TrackingSmokeApi 'orders' $customer @{restaurant_id=$kitchen.id;delivery_lat=23.33;delivery_lng=85.30;total=500} @{'Idempotency-Key'=[guid]::NewGuid().ToString()}
$id = $order.id
$track = "orders/$id/track"

$client = [Net.Http.HttpClient]::new()
$request = [Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::Get, "$base/$track")
$request.Headers.Authorization = [Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer',$customer.token)
$request.Headers.Accept.ParseAdd('text/event-stream')
try {
    $response = $client.SendAsync($request,[Net.Http.HttpCompletionOption]::ResponseHeadersRead).GetAwaiter().GetResult().EnsureSuccessStatusCode()
    $reader = [IO.StreamReader]::new($response.Content.ReadAsStreamAsync().GetAwaiter().GetResult())
    try {
        $initial = Read-SmokeEvent $reader {param($event,$data) $event -eq 'snapshot' -and $data.status -eq 'PLACED'}
        if ($initial.order_id -ne $id -or $null -ne $initial.rider_location -or $null -ne $initial.eta_seconds) { throw 'Unexpected initial snapshot' }

        $event = @{id=[guid]::NewGuid().ToString();type='payment.succeeded';data=@{order_id=$id;amount=500}} | ConvertTo-Json -Compress -Depth 4
        $time = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        $utf8 = [Text.Encoding]::UTF8
        $mac = [Security.Cryptography.HMACSHA256]::new($utf8.GetBytes($env:PAYMENT_WEBHOOK_SECRET))
        try { $hex = [BitConverter]::ToString($mac.ComputeHash($utf8.GetBytes("$time.$event"))).Replace('-','').ToLowerInvariant() }
        finally { $mac.Dispose() }
        Invoke-RestMethod -Uri "$base/payments/webhook" -Method Post -ContentType 'application/json' -Body $event -Headers @{'X-Signature'="t=$time,v1=$hex"} | Out-Null
        Invoke-TrackingSmokeApi "orders/$id/status" $kitchen @{status='ACCEPTED'} | Out-Null
        Invoke-TrackingSmokeApi "orders/$id/status" $kitchen @{status='READY'} | Out-Null
        Read-SmokeEvent $reader {param($event,$data) $data.status -eq 'READY'} | Out-Null
        $deadline = [DateTime]::UtcNow.AddSeconds(15)
        do {
            $offer = (Invoke-TrackingSmokeApi "riders/$($rider.id)/offers" $rider $null).offers | Where-Object {$_.order_id -eq $id}
            if (!$offer) { Start-Sleep -Milliseconds 200 }
        } while (!$offer -and [DateTime]::UtcNow -lt $deadline)
        if (!$offer) { throw 'No rider offer' }
        Invoke-RestMethod -Uri "$base/riders/$($rider.id)/offers/$($offer.offer_id)/accept" -Method Post -Headers @{Authorization="Bearer $($rider.token)"} | Out-Null
        $assigned = Read-SmokeEvent $reader {param($event,$data) $data.rider_id -eq $rider.id}
        if ($assigned.eta_seconds -le 0) { throw 'Missing assignment ETA' }
        Invoke-TrackingSmokeApi "riders/$($rider.id)/location" $rider @{lat=23.32;lng=85.30} | Out-Null
        $moved = Read-SmokeEvent $reader {param($event,$data) $data.rider_location -and [math]::Abs($data.rider_location.lat - 23.32) -lt 0.0001}
        if ($moved.eta_seconds -le 0 -or $moved.eta_seconds -eq $assigned.eta_seconds) { throw 'ETA did not refresh' }
        $answer = Invoke-TrackingSmokeApi 'support/ask' $customer @{order_id=$id;question='Where is my order?'}
        if ($answer.delay_category -ne 'RIDER_EN_ROUTE_TO_PICKUP' -or $answer.eta_seconds -ne $moved.eta_seconds) { throw 'Support answer does not match tracking' }
        Invoke-TrackingSmokeApi "orders/$id/status" $rider @{status='PICKED_UP'} | Out-Null
        $picked = Read-SmokeEvent $reader {param($event,$data) $data.status -eq 'PICKED_UP'}
        $answer = Invoke-TrackingSmokeApi 'support/ask' $customer @{order_id=$id;question='When is delivery?'}
        if ($answer.delay_category -ne 'DELIVERY_IN_PROGRESS' -or $answer.eta_seconds -ne $picked.eta_seconds) { throw 'Pickup ETA mismatch' }
        Invoke-TrackingSmokeApi "orders/$id/status" $rider @{status='DELIVERED'} | Out-Null
        $terminal = Read-SmokeEvent $reader {param($event,$data) $event -eq 'terminal' -and $data.status -eq 'DELIVERED'}
        if ($terminal.rider_location -or $null -ne $terminal.eta_seconds) { throw 'Terminal event exposed tracking data' }
        $eof = $reader.ReadLineAsync()
        while ($eof.Wait([TimeSpan]::FromSeconds(5)) -and $eof.Result -eq '') { $eof = $reader.ReadLineAsync() }
        if (!$eof.IsCompleted -or $null -ne $eof.Result) { throw 'Terminal stream remained open' }
    } finally { $reader.Dispose(); $response.Dispose() }
} finally { $request.Dispose(); $client.Dispose() }

Assert-SmokeForbidden $track $other $null
Assert-SmokeForbidden 'support/ask' $other @{order_id=$id;question='Where?'}
Write-Host 'SSE snapshot, paid lifecycle, assignment, movement ETA, grounded support, terminal EOF and owner checks passed.'
