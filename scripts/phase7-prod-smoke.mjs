// Requires an isolated evaluation environment with rate limits enabled and no competing riders.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const target = URL.parse(process.env.BASE_URL ?? '');
assert.ok(target && !target.username && !target.password && target.pathname === '/' &&
    !target.search && !target.hash, 'Set BASE_URL to the service origin without credentials');
const local = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname);
assert.ok(target.protocol === 'https:' ||
    (target.protocol === 'http:' && local && process.argv.includes('--allow-local-http')),
    'HTTPS required. Only loopback may use --allow-local-http');
const base = target.origin;
const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
assert.ok(webhookSecret?.trim(), 'Set PAYMENT_WEBHOOK_SECRET');
const controller = new AbortController();
const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180000)]);

function checkQuota(response, limit) {
    assert.equal(response.headers.get('x-ratelimit-limit'), String(limit));
    assert.equal(response.headers.get('x-ratelimit-remaining'), String(limit - 1));
}

async function req(method, path, actor, body, extra = {}) {
    const headers = { 'Content-Type': 'application/json', ...extra };
    if (actor) headers.Authorization = 'Bearer ' + actor.token;
    const timeout = AbortSignal.timeout(path === '/actuator/health' ? 90000 : 20000);
    const res = await fetch(base + path, {
        method, headers, redirect: 'manual',
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.any([signal, timeout])
    });
    const text = await res.text();
    const json = text && /[/+]json\b/i.test(res.headers.get('content-type')) ? JSON.parse(text) : null;
    return { status: res.status, headers: res.headers, json };
}

// Read whole frames across arbitrary network chunks. Heartbeats are comments.
async function* events(body, orderId) {
    let buffer = '';
    for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
        buffer += chunk;
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop();
        assert.ok(buffer.length < 65536, 'Oversized SSE frame');
        for (const frame of frames) {
            const payload = frame.match(/^data: ?(.+)$/m);
            if (!payload) continue;
            const data = JSON.parse(payload[1]);
            assert.equal(data.order_id, orderId);
            yield { type: frame.match(/^event: ?(.+)$/m)?.[1], data };
        }
    }
    assert.ok(!buffer.trim(), 'Truncated SSE frame');
}

async function smoke() {
    // 1. Health & public docs
    const health = await req('GET', '/actuator/health');
    assert.equal(health.status, 200, 'health HTTP');
    assert.equal(health.json?.status, 'UP', 'health UP');
    const docs = await req('GET', '/docs');
    if (docs.status === 302 || docs.status === 301) {
        const redirect = new URL(docs.headers.get('location'), base);
        assert.ok(redirect.origin === base, 'Unexpected Swagger redirect origin');
        assert.equal((await req('GET', redirect.pathname + redirect.search)).status, 200);
    } else assert.equal(docs.status, 200);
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
    checkQuota(ping, 60);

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
    checkQuota(c1, 600);

    // 6. Ownership checks (stranger cannot read or track)
    assert.equal((await req('GET', `/api/orders/${orderId}`, stranger)).status, 403, 'wrong owner order read');
    assert.equal((await req('GET', `/api/orders/${orderId}/track`, stranger)).status, 403, 'wrong owner track');

    const question = { order_id: orderId, question: 'Where is my order?' };
    assert.equal((await req('POST', '/api/support/ask', stranger, question)).status, 403);
    assert.equal((await req('POST', '/api/support/ask', null, question)).status, 401);

    const connectTimer = setTimeout(() => controller.abort(new Error('SSE connect timeout')), 15000);
    const stream = await fetch(base + '/api/orders/' + orderId + '/track', {
        headers: { Authorization: 'Bearer ' + owner.token, Accept: 'text/event-stream' },
        redirect: 'error', signal
    }).finally(() => clearTimeout(connectTimer));
    assert.equal(stream.status, 200);
    assert.match(stream.headers.get('content-type') ?? '', /text\/event-stream/);
    assert.match(stream.headers.get('cache-control') ?? '', /no-store/);
    const reader = events(stream.body, orderId);
    async function expectEvent(type, matches) {
        const timer = setTimeout(() => controller.abort(new Error('Timed out awaiting SSE ' + type)), 15000);
        try {
            for (;;) {
                const frame = await reader.next();
                if (type === 'EOF') {
                    assert.ok(frame.done, 'Event after terminal');
                    return;
                }
                assert.ok(!frame.done, 'Premature SSE EOF');
                assert.equal(frame.value.type, type);
                if (matches(frame.value.data)) return frame.value.data;
                assert.equal(type, 'update', 'Unexpected SSE state');
            }
        } finally { clearTimeout(timer); }
    }
    await expectEvent('snapshot', data => data.status === 'PLACED' && data.payment_status === 'PENDING');

    // 8. Unpaid acceptance blocked -> signed webhook -> replay blocked -> ACCEPTED -> READY
    assert.equal((await req('POST', `/api/orders/${orderId}/status`, kitchen, { status: 'ACCEPTED' })).status, 409);
    const whBody = { id: randomUUID(), type: 'payment.succeeded', data: { order_id: orderId, amount: 500 } };
    const ts = Math.floor(Date.now() / 1000);
    const badSig = 't=' + ts + ',v1=' + '0'.repeat(64);
    const webhook = signature => req('POST', '/api/payments/webhook', null, whBody, { 'X-Signature': signature });
    assert.equal((await webhook(badSig)).status, 401, 'bad webhook signature');
    const digest = createHmac('sha256', webhookSecret).update(ts + '.' + JSON.stringify(whBody)).digest('hex');
    const goodSig = 't=' + ts + ',v1=' + digest;
    assert.equal((await webhook(goodSig)).status, 200, 'valid webhook');
    assert.equal((await webhook(goodSig)).status, 409, 'webhook replay');
    await expectEvent('update', data => data.payment_status === 'SUCCEEDED');
    assert.equal((await req('POST', `/api/orders/${orderId}/status`, kitchen, { status: 'ACCEPTED' })).status, 200);
    await expectEvent('update', data => data.status === 'ACCEPTED');
    assert.equal((await req('POST', `/api/orders/${orderId}/status`, kitchen, { status: 'READY' })).status, 200);

    await expectEvent('update', data => data.status === 'READY');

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

    const assigned = await expectEvent('update', data => data.rider_id === rider.id && data.rider_online);
    assert.ok(assigned.eta_seconds > 0);

    // 10. Grounded support check
    const support = await req('POST', '/api/support/ask', owner, {
        order_id: orderId, question: 'Where is my order and what is the ETA?'
    });
    assert.equal(support.status, 200, 'support ask');
    assert.equal(support.json.order_id, orderId);
    assert.equal(support.json.status, 'READY');
    assert.equal(support.json.rider_online, true);

    checkQuota(support, 20);
    assert.equal(support.json.eta_seconds, assigned.eta_seconds);
    const change = status => req('POST', '/api/orders/' + orderId + '/status', rider, { status });
    assert.equal((await change('PICKED_UP')).status, 200);
    const pickup = await expectEvent('update', data => data.status === 'PICKED_UP');
    const moved = { lat: 23.349, lng: 85.319 };
    const location = await req('POST', '/api/riders/' + rider.id + '/location', rider, moved);
    assert.equal(location.status, 200);
    const live = await expectEvent('update', data => data.status === 'PICKED_UP' &&
        Math.abs(data.rider_location?.lat - moved.lat) < 0.0001 &&
        Math.abs(data.rider_location?.lng - moved.lng) < 0.0001);
    assert.ok(live.eta_seconds > 0 && live.eta_seconds < pickup.eta_seconds);
    assert.ok(Date.parse(live.eta_updated_at) > Date.parse(pickup.eta_updated_at));
    assert.equal((await change('DELIVERED')).status, 200);
    const terminal = await expectEvent('terminal', data => data.status === 'DELIVERED');
    for (const field of ['rider_location', 'rider_last_seen', 'rider_online', 'eta_seconds']) {
        assert.equal(terminal[field], null, field);
    }
    await expectEvent('EOF');
    console.log(JSON.stringify({ status: 'PASSED', origin: base, terminal_eof: true,
        pickup_eta: pickup.eta_seconds, moved_eta: live.eta_seconds, support: support.json.delay_category }));
}

try {
    await smoke();
} finally {
    controller.abort();
}
