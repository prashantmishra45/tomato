# Run against the local Compose stack with EVAL_ENABLED=true.
$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($env:PAYMENT_WEBHOOK_SECRET)) {
    throw 'Export PAYMENT_WEBHOOK_SECRET from the same environment as the app.'
}
$base = 'http://127.0.0.1:8080/api'

function Invoke-TomatoPost($path, $headers, $body, $expected) {
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Method Post -Uri "$base/$path" -Headers $headers -ContentType 'application/json' -Body $body
    } catch {
        if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq $expected) {
            Write-Host "$path returned expected $expected"
            return
        }
        throw "Unexpected failure calling $path"
    }
    if ([int]$response.StatusCode -ne $expected) { throw "Unexpected status for $path" }
    Write-Host "$path returned $expected"
    return ($response.Content | ConvertFrom-Json)
}

$actors = Invoke-TomatoPost 'eval/actors' @{} '{"riders":1,"restaurants":1,"customers":1,"near":{"lat":23.3441,"lng":85.3096},"rider_capacity":2}' 200
$customer = @{Authorization = "Bearer $($actors.customers[0].token)"}
$restaurant = @{Authorization = "Bearer $($actors.restaurants[0].token)"}
$headers = $customer.Clone()
$headers['Idempotency-Key'] = [guid]::NewGuid().ToString()
$body = @{restaurant_id=$actors.restaurants[0].id;delivery_lat=23.34;delivery_lng=85.31;total=500} | ConvertTo-Json -Compress
$order = Invoke-TomatoPost 'orders' $headers $body 201
$id = [guid]$order.id
$retry = Invoke-TomatoPost 'orders' $headers $body 200
if ($retry.id -ne $order.id -or $order.status -ne 'PLACED') { throw 'Invalid creation or retry' }
$accept = '{"status":"ACCEPTED"}'
Invoke-TomatoPost "orders/$id/status" $restaurant $accept 409

$event = @{id=[guid]::NewGuid().ToString();type='payment.succeeded';data=@{order_id=$id.ToString();amount=500}} | ConvertTo-Json -Compress
$seconds = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$utf8 = [Text.Encoding]::UTF8
$mac = [Security.Cryptography.HMACSHA256]::new($utf8.GetBytes($env:PAYMENT_WEBHOOK_SECRET))
try {
    $hex = [BitConverter]::ToString($mac.ComputeHash($utf8.GetBytes("$seconds.$event"))).Replace('-','').ToLowerInvariant()
} finally { $mac.Dispose() }
$signed = @{'X-Signature'="t=$seconds,v1=$hex"}
Invoke-TomatoPost 'payments/webhook' $signed $event 200 | Out-Null
Invoke-TomatoPost 'payments/webhook' $signed $event 409
Invoke-TomatoPost "orders/$id/status" $restaurant $accept 200 | Out-Null
Invoke-TomatoPost "orders/$id/status" $restaurant '{"status":"READY"}' 200 | Out-Null
$current = Invoke-RestMethod "$base/orders/$id" -Headers $customer
if ($current.status -ne 'READY' -or $current.payment_status -ne 'SUCCEEDED') { throw 'Invalid final state' }
$query = "SELECT count(*) FROM outbox_events WHERE aggregate_id='$id' AND event_type='ORDER_READY' AND published_at IS NULL"
$count = docker compose exec -T postgres psql -U tomato -d tomato -Atc $query
if ($LASTEXITCODE -ne 0 -or $count -ne '1') { throw 'Expected one unpublished event' }
Write-Host "Order $id READY, payment SUCCEEDED, one unpublished ORDER_READY event."
