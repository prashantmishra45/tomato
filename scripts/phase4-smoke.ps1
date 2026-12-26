# Run on an isolated local Compose stack with EVAL_ENABLED=true.
$ErrorActionPreference = 'Stop'
if (!$env:PAYMENT_WEBHOOK_SECRET) { throw 'Export the local payment secret first' }
$base = 'http://127.0.0.1:8080/api'
function Invoke-DispatchApi($route, $actor, $payload, $headers = @{}) {
    if ($actor) { $headers.Authorization = "Bearer $($actor.token)" }
    $request = @{Uri="$base/$route"; Headers=$headers; ContentType='application/json'}
    if ($null -eq $payload) { $request.Method='Get' }
    else { $request.Method='Post'; $request.Body=($payload | ConvertTo-Json -Depth 5 -Compress) }
    Invoke-RestMethod @request
}
$actors = Invoke-DispatchApi 'eval/actors' $null @{riders=3;restaurants=2;customers=1;near=@{lat=23.3;lng=85.3};rider_capacity=1}
$customer = $actors.customers[0]
$riders = $actors.riders
$point = @(23.301,23.315,23.329)
function Send-DispatchPings {
    for ($i=0; $i -lt $riders.Count; $i++) {
        Invoke-DispatchApi "riders/$($riders[$i].id)/location" $riders[$i] @{lat=$point[$i];lng=85.3} | Out-Null
    }
}
function New-PaidOrder($restaurant) {
    $order = Invoke-DispatchApi 'orders' $customer @{restaurant_id=$restaurant.id;delivery_lat=23.35;delivery_lng=85.31;total=500} @{'Idempotency-Key'=[guid]::NewGuid().ToString()}
    $event = @{id=[guid]::NewGuid().ToString();type='payment.succeeded';data=@{order_id=$order.id;amount=500}} | ConvertTo-Json -Compress -Depth 4
    $time = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    $utf8 = [Text.Encoding]::UTF8
    $mac = [Security.Cryptography.HMACSHA256]::new($utf8.GetBytes($env:PAYMENT_WEBHOOK_SECRET))
    try { $hex = [BitConverter]::ToString($mac.ComputeHash($utf8.GetBytes("$time.$event"))).Replace('-','').ToLowerInvariant() }
    finally { $mac.Dispose() }
    Invoke-RestMethod -Uri "$base/payments/webhook" -Method Post -ContentType 'application/json' -Body $event -Headers @{'X-Signature'="t=$time,v1=$hex"} | Out-Null
    Invoke-DispatchApi "orders/$($order.id)/status" $restaurant @{status='ACCEPTED'} | Out-Null
    return $order
}
function Wait-DispatchOffer($order, $allowed) {
    $until = [DateTime]::UtcNow.AddSeconds(55)
    do {
        foreach ($actor in $allowed) {
            $list = Invoke-DispatchApi "riders/$($actor.id)/offers" $actor $null
            foreach ($offer in $list.offers) {
                if ($offer.order_id -eq $order.id) { return @{offer=$offer; rider=$actor} }
            }
        }
        Start-Sleep -Milliseconds 200
    } while ([DateTime]::UtcNow -lt $until)
    throw "No offer for order $($order.id)"
}
function Complete-DispatchOffer($order, $selected) {
    $actor = $selected.rider
    $id = $selected.offer.offer_id
    $assignment = Invoke-RestMethod -Uri "$base/riders/$($actor.id)/offers/$id/accept" -Method Post -Headers @{Authorization="Bearer $($actor.token)"}
    $view = Invoke-DispatchApi "orders/$($order.id)" $actor $null
    if ($assignment.rider_id -ne $actor.id -or $view.rider_id -ne $actor.id -or $view.status -ne 'READY') { throw 'Assignment mismatch' }
    Invoke-DispatchApi "orders/$($order.id)/status" $actor @{status='PICKED_UP'} | Out-Null
    $result = Invoke-DispatchApi "orders/$($order.id)/status" $actor @{status='DELIVERED'}
    if ($result.status -ne 'DELIVERED') { throw 'Delivery failed' }
}

$restaurant = $actors.restaurants[0]
Send-DispatchPings
$order = New-PaidOrder $restaurant
Invoke-DispatchApi "orders/$($order.id)/status" $restaurant @{status='READY'} | Out-Null
$first = Wait-DispatchOffer $order $riders
if ($first.rider.id -ne $riders[0].id) { throw 'Nearest rider did not win' }
Complete-DispatchOffer $order $first
$expired = New-PaidOrder $restaurant
Invoke-DispatchApi "orders/$($expired.id)/status" $restaurant @{status='READY'} | Out-Null
$old = Wait-DispatchOffer $expired $riders
$other = Wait-DispatchOffer $expired @($riders | Where-Object { $_.id -ne $old.rider.id })
try {
    Invoke-RestMethod -Uri "$base/riders/$($old.rider.id)/offers/$($old.offer.offer_id)/accept" -Method Post -Headers @{Authorization="Bearer $($old.rider.token)"} | Out-Null
    throw 'Expired offer accepted'
} catch {
    if (!$_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 409) { throw }
}
Complete-DispatchOffer $expired $other
Write-Host 'Nearest rider, offer expiry, reassignment and delivery passed.'

Send-DispatchPings
$orders = @()
Add-Type -AssemblyName System.Net.Http
$client = [System.Net.Http.HttpClient]::new()
try {
    for ($i=0; $i -lt 3; $i++) { $orders += New-PaidOrder $actors.restaurants[$i % 2] }
    $tasks = @()
    for ($i=0; $i -lt 3; $i++) {
        $request = [System.Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::Post, "$base/orders/$($orders[$i].id)/status")
        $request.Headers.Authorization = [Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer',$actors.restaurants[$i % 2].token)
        $request.Content = [Net.Http.StringContent]::new('{"status":"READY"}',[Text.Encoding]::UTF8,'application/json')
        $tasks += $client.SendAsync($request)
    }
    foreach ($task in $tasks) { $task.GetAwaiter().GetResult().EnsureSuccessStatusCode() | Out-Null }
    $selected = @($orders | ForEach-Object { Wait-DispatchOffer $_ $riders })
    if (@($selected | ForEach-Object {$_.rider.id} | Sort-Object -Unique).Count -ne 3) { throw 'Pending capacity exceeded' }
    for ($i=0; $i -lt 3; $i++) { Complete-DispatchOffer $orders[$i] $selected[$i] }
} finally { $client.Dispose() }

$ids = @($order.id,$expired.id) + @($orders | ForEach-Object {$_.id})
$idList = ($ids | ForEach-Object {"'$([guid]$_)'"}) -join ','
$query = "select count(*)=5 and count(distinct a.order_id)=5 and bool_and(a.released_at is not null and r.active_assignments=0) from assignments a join riders r on r.id=a.rider_id where a.order_id in ($idList)"
$verified = docker compose exec -T postgres psql -U tomato -d tomato -Atc $query
if ($LASTEXITCODE -ne 0 -or $verified -ne 't') { throw 'Assignment or capacity invariant failed' }
Write-Host 'Five orders delivered, including three parallel READY requests. Zero duplicate assignments, zero pending slot violations and zero occupied slots left.'
