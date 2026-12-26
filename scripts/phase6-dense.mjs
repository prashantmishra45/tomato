// Invoke via phase6-dense.ps1, which provisions and destroys the isolated Compose project.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

assert.match(process.env.COMPOSE_PROJECT_NAME, /^tomato-dense-[a-f0-9]{8}$/);
const docker = async (...args) => (await promisify(execFile)('docker', args)).stdout.trim();
const service = (name, ...args) => docker('compose', 'exec', '-T', name, ...args);
const sql = query => service('postgres', 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-U', 'tomato', '-c', query);
const redis = (...args) => service('redis', 'redis-cli', ...args);
const redisOps = async () => Number((await redis('info', 'stats')).match(/total_commands_processed:(\d+)/)[1]);

const base = 'http://127.0.0.1:8080';
const samples = {}, errors = {};
const record = (k, ms) => (samples[k] ??= []).push(ms);
const dist = values => {
    if (!values?.length) return [];
    const s = values.toSorted((a, b) => a - b);
    return [0.5, 0.95, 0.99].map(p => Number(s[Math.ceil(p * s.length) - 1].toFixed(2)));
};

async function request(label, path, actor, body, extra = {}) {
    const start = performance.now();
    try {
        const headers = { 'Content-Type': 'application/json', ...extra };
        if (actor) headers.Authorization = 'Bearer ' + actor.token;
        const response = await fetch(base + path, {
            method: body === undefined ? 'GET' : 'POST',
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(20000)
        });
        if (!response.ok) throw Error(`${label} HTTP ${response.status}`);
        return await response.json();
    } catch (error) {
        errors[label] = (errors[label] ?? 0) + 1;
        throw error;
    } finally {
        record(label, performance.now() - start);
    }
}

async function pool(items, width, fn) {
    let pos = 0;
    await Promise.all(Array.from({ length: width }, async () => {
        while (pos < items.length) { const i = pos++; await fn(items[i], i); }
    }));
}

async function placeAndReady(owner, kitchen) {
    const { id } = await request('create', '/api/orders', owner, {
        restaurant_id: kitchen.id, delivery_lat: 23.355, delivery_lng: 85.32, total: 250
    }, { 'Idempotency-Key': randomUUID() });
    const body = { id: randomUUID(), type: 'payment.succeeded', data: { order_id: id, amount: 250 } };
    const ts = Math.floor(Date.now() / 1000);
    const sig = createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET)
        .update(ts + '.' + JSON.stringify(body)).digest('hex');
    await request('webhook', '/api/payments/webhook', null, body, { 'X-Signature': `t=${ts},v1=${sig}` });
    await request('ACCEPTED', `/api/orders/${id}/status`, kitchen, { status: 'ACCEPTED' });
    await request('READY', `/api/orders/${id}/status`, kitchen, { status: 'READY' });
    return id;
}

const actors = await request('actors', '/api/eval/actors', null, {
    riders: 200, restaurants: 1, customers: 40,
    near: { lat: 23.3441, lng: 85.3096 }, rider_capacity: 1
});
const kitchen = actors.restaurants[0];
const [kitchenLat, kitchenLng] = (await sql(`select lat||','||lng from restaurants where id='${kitchen.id}'`)).split(',').map(Number);

// 4 concentric rings around the single restaurant:
// 0..49   offline (nearest, stale heartbeat retained in Redis before cleanup)
// 50..99  full (next nearest, active_assignments == capacity via real accepted offers)
// 100..149 already-offered (next nearest, pending unexpired offers)
// 150..199 available (farthest, eligible)
const offline = actors.riders.slice(0, 50);
const full = actors.riders.slice(50, 100);
const offered = actors.riders.slice(100, 150);
const available = actors.riders.slice(150, 200);

const pingRing = (group, offsetLat) => pool(group, 12, (r, i) =>
    request('setup_ping', `/api/riders/${r.id}/location`, r, {
        lat: kitchenLat + offsetLat + (i * 0.00001),
        lng: kitchenLng
    }));

// Bring full riders online first, create 50 orders and have them accept so they reach capacity=1.
await pingRing(full, 0.002);
const fullOrders = [];
await pool(Array.from({ length: 50 }, (_, i) => i), 10, async i => {
    fullOrders.push(await placeAndReady(actors.customers[i % 40], kitchen));
});
const acceptAll = async (group, label) => {
    let accepted = 0;
    const deadline = Date.now() + 25000;
    const seen = new Set();
    while (accepted < group.length && Date.now() < deadline) {
        await pool(group, 12, async r => {
            if (seen.has(r.id)) return;
            const res = await request(label + '_offers', `/api/riders/${r.id}/offers`, r);
            if (res.offers.length > 0) {
                await request(label + '_accept', `/api/riders/${r.id}/offers/${res.offers[0].offer_id}/accept`, r, {});
                seen.add(r.id);
                accepted++;
            }
        });
        if (accepted < group.length) await sleep(250);
    }
    assert.equal(accepted, group.length, `${label} accepted ${accepted}/${group.length}`);
};
await acceptAll(full, 'full');

// Bring already-offered riders online, create 50 orders so all 50 get pending unexpired offers.
await pingRing(offered, 0.004);
await pool(Array.from({ length: 50 }, (_, i) => i), 10, async i => {
    await placeAndReady(actors.customers[i % 40], kitchen);
});
let pendingCount = 0;
const offerDeadline = Date.now() + 25000;
while (pendingCount < 50 && Date.now() < offerDeadline) {
    pendingCount = Number(await sql("select count(*) from dispatch_offers where status='PENDING' and expires_at>clock_timestamp()"));
    if (pendingCount < 50) await sleep(250);
}
assert.equal(pendingCount, 50, `Expected 50 pending offers, got ${pendingCount}`);

// Ping offline riders nearest, then age their heartbeats past the 60s cutoff (cleanup interval is 120s so GEO keeps them).
await pingRing(offline, 0.0005);
const staleMs = Date.now() - 90_000;
await pool(offline, 12, r => redis('ZADD', 'tomato:location:{riders}:heartbeat', String(staleMs), r.id));

// Finally ping the 50 actually available riders farthest out (still well within 5km radius).
await pingRing(available, 0.008);

// Measure raw Redis GEOSEARCH latency and candidate count with 200 dense riders.
const geoLatencies = [];
let geoCandidates = 0;
for (let i = 0; i < 10; i++) {
    const t0 = performance.now();
    const out = await redis('GEOSEARCH', 'tomato:location:{riders}:geo', 'FROMLONLAT',
        String(kitchenLng), String(kitchenLat), 'BYRADIUS', '5', 'km');
    geoLatencies.push(performance.now() - t0);
    geoCandidates = out.split(/\r?\n/).filter(Boolean).length;
}
assert.equal(geoCandidates, 200, `Expected 200 GEO candidates, got ${geoCandidates}`);

// Reset measurement window and dispatch 25 concurrent READY orders to the dense restaurant.
const targetOrders = 25;
const opsBefore = await redisOps();
const txBefore = await sql("select coalesce(sum(xact_commit),0) from pg_stat_database where datname='tomato'");
const burstStart = performance.now();
const targetIds = [];
const lockSamples = [];
let sampling = true;
const sampler = (async () => {
    while (sampling) {
        lockSamples.push(Number(await sql("select count(*) from pg_stat_activity where wait_event_type='Lock'")));
        await sleep(250);
    }
})();
await pool(Array.from({ length: targetOrders }, (_, i) => i), 10, async i => {
    targetIds.push(await placeAndReady(actors.customers[i % 40], kitchen));
});

const idList = targetIds.map(id => `'${id}'`).join(',');
let offeredTargets = 0;
const targetDeadline = Date.now() + 25000;
while (offeredTargets < targetOrders && Date.now() < targetDeadline) {
    offeredTargets = Number(await sql(`select count(distinct order_id) from dispatch_offers where order_id in (${idList}) and status='PENDING'`));
    if (offeredTargets < targetOrders) await sleep(200);
}
const burstMs = performance.now() - burstStart;
sampling = false;
await sampler;
assert.equal(offeredTargets, targetOrders, `Expected ${targetOrders} target offers, got ${offeredTargets}`);

const opsDelta = (await redisOps()) - opsBefore;
const txDelta = Number(await sql("select coalesce(sum(xact_commit),0) from pg_stat_database where datname='tomato'")) - Number(txBefore);
const dockerStats = await docker('stats', '--no-stream', '--format', '{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}');
const auditRaw = await sql(`
    WITH timings AS (
        SELECT h.order_id,
               extract(epoch FROM min(f.created_at) - h.occurred_at) * 1000 AS offer_ms
        FROM order_status_history h
        JOIN dispatch_offers f ON f.order_id = h.order_id
        WHERE h.new_status = 'READY' AND h.order_id IN (${idList})
        GROUP BY h.order_id, h.occurred_at
    ),
    target_offers AS (
        SELECT f.rider_id FROM dispatch_offers f WHERE f.order_id IN (${idList})
    )
    SELECT json_build_object(
        'target_offered', (SELECT count(*) FROM timings),
        'ready_to_offer_ms', (SELECT percentile_disc(ARRAY[0.5,0.95,0.99]) WITHIN GROUP (ORDER BY offer_ms) FROM timings),
        'offers_to_offline', (SELECT count(*) FROM target_offers WHERE rider_id IN (${offline.map(r => `'${r.id}'`).join(',')})),
        'offers_to_full', (SELECT count(*) FROM target_offers WHERE rider_id IN (${full.map(r => `'${r.id}'`).join(',')})),
        'offers_to_pre_offered', (SELECT count(*) FROM target_offers WHERE rider_id IN (${offered.map(r => `'${r.id}'`).join(',')})),
        'offers_to_available', (SELECT count(*) FROM target_offers WHERE rider_id IN (${available.map(r => `'${r.id}'`).join(',')})),
        'duplicate_assignments', (SELECT count(*) - count(DISTINCT order_id) FROM assignments),
        'capacity_violations', (SELECT count(*) FROM riders WHERE active_assignments > capacity OR active_assignments < 0),
        'pending_per_rider_violations', (
            SELECT count(*) FROM (
                SELECT r.id, r.capacity, r.active_assignments, count(f.id) AS pending
                FROM riders r LEFT JOIN dispatch_offers f ON f.rider_id=r.id AND f.status='PENDING' AND f.expires_at>clock_timestamp()
                GROUP BY r.id, r.capacity, r.active_assignments
            ) s WHERE s.active_assignments + s.pending > s.capacity
        ),
        'max_tx_ms', (SELECT coalesce(round(max(extract(epoch from (clock_timestamp()-xact_start))*1000)::numeric,2),0)
                      FROM pg_stat_activity WHERE datname='tomato' AND state='active'),
        'total_dispatch_offers', (SELECT count(*) FROM dispatch_offers),
        'total_db_candidates_scanned', ${geoCandidates}
    )
`);
const audit = JSON.parse(auditRaw);

// Also check container metrics if exposed via actuator (not exposed publicly, just log stats & Redis)
const report = {
    geo_candidates: geoCandidates,
    geo_search_cli_ms: dist(geoLatencies),
    burst_orders: targetOrders,
    burst_to_all_offered_ms: Number(burstMs.toFixed(2)),
    redis_commands_delta: opsDelta,
    pg_xact_commits_delta: txDelta,
    lock_samples: lockSamples.length,
    peak_lock_waiters: Math.max(...lockSamples),
    lock_wait_samples: lockSamples.filter(Boolean).length,
    errors,
    latency: Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, { n: v.length, ms: dist(v) }])),
    docker_stats: dockerStats.split(/\r?\n/).filter(Boolean),
    audit
};
console.log(JSON.stringify(report));
assert.equal(audit.target_offered, targetOrders);
assert.equal(audit.offers_to_offline, 0, 'offered offline rider');
assert.equal(audit.offers_to_full, 0, 'offered full rider');
assert.equal(audit.offers_to_pre_offered, 0, 'offered already-offered rider');
assert.equal(audit.offers_to_available, targetOrders, 'expected all target offers to go to available ring');
assert.equal(audit.duplicate_assignments, 0, 'duplicate assignments');
assert.equal(audit.capacity_violations, 0, 'capacity violations');
assert.equal(audit.pending_per_rider_violations, 0, 'pending+active > capacity');
