// Public-endpoint end-to-end smoke test (zero Docker required).
// Usage:
//   BASE_URL=https://tomato-live.onrender.com PAYMENT_WEBHOOK_SECRET=... node scripts/phase7-prod-smoke.mjs
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const base = (process.env.BASE_URL ?? '').replace(/\/$/, '');
const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET ?? '';
assert.ok(base.startsWith('http://') || base.startsWith('https://'), 'Set BASE_URL');
assert.ok(webhookSecret.length > 0, 'Set PAYMENT_WEBHOOK_SECRET');

async function req(method, path, actor, body, extra = {}) {
    const headers = { 'Content-Type': 'application/json', ...extra };
    if (actor) headers.Authorization = 'Bearer ' + actor.token;
    const res = await fetch(base + path, {
        method, headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20000)
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch {}
    return { status: res.status, headers: res.headers, json, text };
}

// 1. Health & public docs
const health = await req('GET', '/actuator/health');
assert.equal(health.status, 200, 'health HTTP');
assert.equal(health.json?.status, 'UP', 'health UP');
assert.equal((await req('GET', '/docs')).status, 200, 'Swagger UI /docs');
assert.equal((await req('GET', '/v3/api-docs')).status, 200, 'OpenAPI JSON');

// 2. Invalid bearer JWT rejected with 401
const badAuth = await req('GET', '/api/auth/me', { token: 'invalid.forged.token' });
assert.equal(badAuth.status, 401, 'invalid JWT must return 401');

// 3. Provision isolated actors
const actors = (await req('POST', '/api/eval/actors', null, {
    riders: 1, restaurants: 1, customers: 2,
    near: { lat: 23.3441, lng: 85.3096 }, rider_capacity: 2
}));
assert.equal(actors.status, 200, 'eval actors');
const rider = actors.json.riders[0];
const kitchen = actors.json.restaurants[0];
const owner = actors.json.customers[0];
const stranger = actors.json.customers[1];

// 4. Rider GPS ping + rate limit header check
const ping = await req('POST', `/api/riders/${rider.id}/location`, rider, { lat: 23.3441, lng: 85.3096 });
assert.equal(ping.status, 200, 'rider ping');
assert.equal(ping.json?.online, true);
if (ping.headers.get('x-ratelimit-limit')) {
    console.log('Rate limit active (ping limit):', ping.headers.get('x-ratelimit-limit'));
}

// 5. Idempotent order creation (201 create, 200 retry, 409 mismatch)
const key = randomUUID();
const orderPayload = { restaurant_id: kitchen.id, delivery_lat: 23.35, delivery_lng: 85.32, total: 500 };
const c1 = await req('POST', '/api/orders', owner, orderPayload, { 'Idempotency-Key': key });
assert.equal(c1.status, 201, 'order create');
const c2 = await req('POST', '/api/orders', owner, orderPayload, { 'Idempotency-Key': key });
assert.equal(c2.status, 200, 'idempotent retry');
assert.equal(c2.json.id, c1.json.id);
const c3 = await req('POST', '/api/orders', owner, { ...orderPayload, total: 600 }, { 'Idempotency-Key': key });
assert.equal(c3.status, 409, 'idempotency mismatch');
const orderId = c1.json.id;

// 6. Ownership checks (stranger cannot read or track)
assert.equal((await req('GET', `/api/orders/${orderId}`, stranger)).status, 403, 'wrong owner order read');
assert.equal((await req('GET', `/api/orders/${orderId}/track`, stranger)).status, 403, 'wrong owner track');

// 7. Open SSE stream BEFORE payment to verify live proxy streaming (no buffering)
const sseCtl = new AbortController();
const sseRes = await fetch(`${base}/api/orders/${orderId}/track`, {
    headers: { Authorization: 'Bearer ' + owner.token, Accept: 'text/event-stream' },
    signal: sseCtl.signal
});
assert.equal(sseRes.status, 200, 'SSE connect');
assert.match(sseRes.headers.get('content-type') ?? '', /text\/event-stream/);
assert.equal(sseRes.headers.get('x-accel-buffering'), 'no', 'SSE X-Accel-Buffering');
assert.match(sseRes.headers.get('cache-control') ?? '', /no-store/);

let sseBuf = '';
let sawSnapshot = false;
let sawDelivered = false;
const sseTask = (async () => {
    for await (const chunk of sseRes.body) {
        sseBuf += Buffer.from(chunk).toString();
        if (sseBuf.includes('event:snapshot')) sawSnapshot = true;
        if (sseBuf.includes('event:terminal') && sseBuf.includes('DELIVERED')) {
            sawDelivered = true;
            return;
        }
        sseBuf = sseBuf.slice(-8192);
    }
})();

// 8. Unpaid acceptance blocked -> signed webhook -> replay blocked -> ACCEPTED -> READY
assert.equal((await req('POST', `/api/orders/${orderId}/status`, kitchen, { status: 'ACCEPTED' })).status, 409);
const whBody = JSON.stringify({ id: randomUUID(), type: 'payment.succeeded', data: { order_id: orderId, amount: 500 } });
const ts = Math.floor(Date.now() / 1000);
const badSig = 't=' + ts + ',v1=' + '0'.repeat(64);
assert.equal((await fetch(base + '/api/payments/webhook', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature': badSig }, body: whBody
})).status, 401, 'bad webhook signature');
const goodSig = 't=' + ts + ',v1=' + createHmac('sha256', webhookSecret).update(ts + '.' + whBody).digest('hex');
assert.equal((await fetch(base + '/api/payments/webhook', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature': goodSig }, body: whBody
})).status, 200, 'valid webhook');
assert.equal((await fetch(base + '/api/payments/webhook', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature': goodSig }, body: whBody
})).status, 409, 'webhook replay');
assert.equal((await req('POST', `/api/orders/${orderId}/status`, kitchen, { status: 'ACCEPTED' })).status, 200);
assert.equal((await req('POST', `/api/orders/${orderId}/status`, kitchen, { status: 'READY' })).status, 200);

// 9. Async dispatch offer polling + acceptance + replay
let offer = null;
const deadline = Date.now() + 25000;
while (Date.now() < deadline) {
    const offers = await req('GET', `/api/riders/${rider.id}/offers`, rider);
    assert.equal(offers.status, 200);
    offer = offers.json.offers.find(o => o.order_id === orderId);
    if (offer) break;
    await sleep(500);
}
assert.ok(offer, 'expected dispatch offer');
const acc1 = await req('POST', `/api/riders/${rider.id}/offers/${offer.offer_id}/accept`, rider, {});
assert.equal(acc1.status, 200, 'offer accept');
const acc2 = await req('POST', `/api/riders/${rider.id}/offers/${offer.offer_id}/accept`, rider, {});
assert.equal(acc2.status, 200, 'offer accept replay');
assert.equal(acc2.json.assignment_id, acc1.json.assignment_id);

// 10. Grounded support check
const support = await req('POST', '/api/support/ask', owner, {
    order_id: orderId, question: 'Where is my order and what is the ETA?'
});
assert.equal(support.status, 200, 'support ask');
assert.equal(support.json.order_id, orderId);
assert.equal(support.json.status, 'READY');
assert.equal(support.json.rider_online, true);

// 11. Pickup -> Deliver -> SSE terminal event received
assert.equal((await req('POST', `/api/orders/${orderId}/status`, rider, { status: 'PICKED_UP' })).status, 200);
assert.equal((await req('POST', `/api/orders/${orderId}/status`, rider, { status: 'DELIVERED' })).status, 200);

try {
    await Promise.race([sseTask, sleep(10000).then(() => { throw Error('SSE terminal timeout'); })]);
} finally {
    sseCtl.abort();
}
assert.ok(sawSnapshot, 'missing SSE initial snapshot');
assert.ok(sawDelivered, 'missing SSE terminal DELIVERED event');

console.log(JSON.stringify({
    status: 'PASSED',
    base_url: base,
    order_id: orderId,
    sse_snapshot: sawSnapshot,
    sse_terminal_delivered: sawDelivered,
    support_category: support.json.delay_category,
    eta_seconds: support.json.eta_seconds,
    rate_limit_ping: ping.headers.get('x-ratelimit-limit')
}));
