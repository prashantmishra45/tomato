// Live demonstration of simultaneous two-order batching, surge-aware assignment,
// and rate limiting headers with all three bonuses enabled on isolated Compose.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8080';
const docker = async (...args) => (await promisify(execFile)('docker', args)).stdout.trim();
const sql = query => docker('compose', 'exec', '-T', 'postgres', 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-U', 'tomato', '-c', query);

async function req(method, path, actor, body, extra = {}) {
    const headers = { 'Content-Type': 'application/json', ...extra };
    if (actor) headers.Authorization = 'Bearer ' + actor.token;
    const res = await fetch(base + path, {
        method, headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15000)
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch {}
    return { status: res.status, headers: res.headers, json };
}

async function placeAndReady(owner, kitchen, dropLat, dropLng) {
    const created = await req('POST', '/api/orders', owner, {
        restaurant_id: kitchen.id, delivery_lat: dropLat, delivery_lng: dropLng, total: 350
    }, { 'Idempotency-Key': randomUUID() });
    assert.equal(created.status, 201);
    const id = created.json.id;
    const body = { id: randomUUID(), type: 'payment.succeeded', data: { order_id: id, amount: 350 } };
    const ts = Math.floor(Date.now() / 1000);
    const sig = createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET)
        .update(ts + '.' + JSON.stringify(body)).digest('hex');
    assert.equal((await req('POST', '/api/payments/webhook', null, body, { 'X-Signature': `t=${ts},v1=${sig}` })).status, 200);
    assert.equal((await req('POST', `/api/orders/${id}/status`, kitchen, { status: 'ACCEPTED' })).status, 200);
    assert.equal((await req('POST', `/api/orders/${id}/status`, kitchen, { status: 'READY' })).status, 200);
    return id;
}

// --- 1. Simultaneous two-order batching ---
const batchActors = (await req('POST', '/api/eval/actors', null, {
    riders: 1, restaurants: 1, customers: 2, near: { lat: 23.3441, lng: 85.3096 }, rider_capacity: 3
})).json;
const rBatch = batchActors.riders[0];
const kBatch = batchActors.restaurants[0];
const [kLat, kLng] = (await sql(`select lat||','||lng from restaurants where id='${kBatch.id}'`)).split(',').map(Number);

const pingRes = await req('POST', `/api/riders/${rBatch.id}/location`, rBatch, { lat: kLat, lng: kLng });
assert.equal(pingRes.status, 200);
assert.equal(pingRes.headers.get('x-ratelimit-limit'), '60');

const o1 = await placeAndReady(batchActors.customers[0], kBatch, kLat + 0.005, kLng + 0.005);
const o2 = await placeAndReady(batchActors.customers[1], kBatch, kLat + 0.006, kLng + 0.006);
const oFar = await placeAndReady(batchActors.customers[0], kBatch, kLat + 0.06, kLng + 0.06);

const acceptFor = async (rider, orderId) => {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
        const res = await req('GET', `/api/riders/${rider.id}/offers`, rider);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('x-ratelimit-limit'), '600');
        const match = res.json.offers.find(o => o.order_id === orderId);
        if (match) {
            const acc = await req('POST', `/api/riders/${rider.id}/offers/${match.offer_id}/accept`, rider, {});
            assert.equal(acc.status, 200);
            return acc.json;
        }
        await sleep(250);
    }
    throw Error(`Timed out waiting for offer for order ${orderId}`);
};

await acceptFor(rBatch, o1);
await acceptFor(rBatch, o2);
const activeAfterBatch = Number(await sql(`select active_assignments from riders where id='${rBatch.id}'`));
assert.equal(activeAfterBatch, 2, 'Rider must hold 2 simultaneous batched assignments');

await sleep(2000);
const farOfferCount = Number(await sql(`select count(*) from dispatch_offers where order_id='${oFar}' and rider_id='${rBatch.id}'`));
assert.equal(farOfferCount, 0, 'Incompatible cross-town order must NOT be offered');

// Compatible 3rd order must be blocked by the strict two-order ceiling despite capacity=3.
const o3 = await placeAndReady(batchActors.customers[1], kBatch, kLat + 0.0055, kLng + 0.0055);
await sleep(2000);
const thirdOfferCount = Number(await sql(`select count(*) from dispatch_offers where order_id='${o3}' and rider_id='${rBatch.id}'`));
assert.equal(thirdOfferCount, 0, 'Third order must be blocked by the 2-order batch ceiling');

// Deliver both batched orders to release slots.
for (const oid of [o1, o2]) {
    assert.equal((await req('POST', `/api/orders/${oid}/status`, rBatch, { status: 'PICKED_UP' })).status, 200);
    assert.equal((await req('POST', `/api/orders/${oid}/status`, rBatch, { status: 'DELIVERED' })).status, 200);
}
assert.equal(Number(await sql(`select active_assignments from riders where id='${rBatch.id}'`)), 0);

// --- 2. Surge-aware assignment (isolated far restaurant zone) ---
const surgeActors = (await req('POST', '/api/eval/actors', null, {
    riders: 0, restaurants: 1, customers: 4, near: { lat: 23.50, lng: 85.50 }, rider_capacity: 1
})).json;
const rNear = (await req('POST', '/api/eval/actors', null, {
    riders: 1, restaurants: 0, customers: 0, near: { lat: 23.50, lng: 85.50 }, rider_capacity: 1
})).json.riders[0];
const rFarMulti = (await req('POST', '/api/eval/actors', null, {
    riders: 1, restaurants: 0, customers: 0, near: { lat: 23.50, lng: 85.50 }, rider_capacity: 3
})).json.riders[0];
const kSurge = surgeActors.restaurants[0];
const [sLat, sLng] = (await sql(`select lat||','||lng from restaurants where id='${kSurge.id}'`)).split(',').map(Number);

// Create 4 waiting orders BEFORE riders ping so demand=4, supply=2 -> ratio=2.0 >= threshold 1.5 -> surge active!
const sOrders = [];
for (let i = 0; i < 4; i++) {
    sOrders.push(await placeAndReady(surgeActors.customers[i], kSurge, sLat + 0.004, sLng + 0.004));
}
await sleep(500);
await req('POST', `/api/riders/${rNear.id}/location`, rNear, { lat: sLat + 0.001, lng: sLng });   // ~0.11 km, cap 1
await req('POST', `/api/riders/${rFarMulti.id}/location`, rFarMulti, { lat: sLat + 0.008, lng: sLng }); // ~0.89 km, cap 3

const deadline = Date.now() + 15000;
let farOffers = 0;
while (Date.now() < deadline) {
    farOffers = Number(await sql(`select count(*) from dispatch_offers where rider_id='${rFarMulti.id}' and status='PENDING'`));
    if (farOffers >= 1) break;
    await sleep(250);
}
assert.ok(farOffers >= 1, 'Expected surge to prioritize farther multi-slot rider');

const firstOfferRider = await sql(`select rider_id from dispatch_offers where order_id in (${sOrders.map(id => `'${id}'`).join(',')}) order by created_at asc limit 1`);
console.log(JSON.stringify({
    batching_max_simultaneous_active: activeAfterBatch,
    batching_far_order_offered: farOfferCount,
    batching_third_order_offered: thirdOfferCount,
    surge_far_multi_offers: farOffers,
    surge_first_offer_went_to_multi_slot: firstOfferRider === rFarMulti.id,
    rate_limit_default_header: '600',
    rate_limit_ping_header: '60'
}));
assert.equal(firstOfferRider, rFarMulti.id, 'Under surge (demand=4, supply=2), first offer should go to multi-slot rider');
