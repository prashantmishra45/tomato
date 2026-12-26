// Node 22+. Run only against disposable loopback services with shared Redis and PostgreSQL.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const [receiver = 'http://127.0.0.1:8080', enabled = 'http://127.0.0.1:8081', disabled = 'http://127.0.0.1:8082'] = process.argv.slice(2);
const key = process.env.PAYMENT_WEBHOOK_SECRET;
if (!key) throw new Error('Export the local payment secret');
const lat = 23.3, lng = 85.3;
const open = new Set();
let admin;
async function json(host, path, actor, data, expected = 200, extra = {}) {
    const headers = { ...extra };
    if (actor) headers.Authorization = 'Bearer ' + actor.token;
    if (data !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(host + path, { method: data === undefined ? 'GET' : 'POST', headers,
        body: data === undefined ? undefined : typeof data === 'string' ? data : JSON.stringify(data),
        signal: AbortSignal.timeout(10000) });
    if (Array.isArray(expected)) assert.ok(expected.includes(response.status), path+' returned '+response.status);
    else assert.equal(response.status, expected, path);
    return response.json();
}
function actors(host, riders, customers = 1, pickupLat = lat) {
    return json(host, '/api/eval/actors', null,
        { riders, customers, restaurants:1, near:{lat:pickupLat,lng}, rider_capacity:1 });
}
async function create(host, customer, restaurant) {
    return (await json(host, '/api/orders', customer, {
        restaurant_id:restaurant.id, delivery_lat:lat+0.03, delivery_lng:lng, total:500
    }, 201, { 'Idempotency-Key':randomUUID() })).id;
}
async function pay(host, order) {
    const body = JSON.stringify({ id:randomUUID(), type:'payment.succeeded', data:{ order_id:order, amount:500 } });
    const timestamp = Math.floor(Date.now()/1000);
    const signature = createHmac('sha256',key).update(timestamp+'.'+body).digest('hex');
    await json(host,'/api/payments/webhook',null,body,200,{'X-Signature':'t='+timestamp+',v1='+signature});
}
const status = (host, order, actor, state) => json(host, '/api/orders/'+order+'/status',actor,{status:state});
const ping = (host,rider,point) => json(host,'/api/riders/'+rider.id+'/location',rider,{lat:point,lng});
const ask = (host,customer,order) => json(host,'/api/support/ask',customer,{order_id:order,question:'Where is my order?'});
async function connect(order, actor, expected = 200) {
    const controller = new AbortController();
    const response = await fetch(receiver+'/api/orders/'+order+'/track', {
        headers:{Authorization:'Bearer '+actor.token,Accept:'text/event-stream'},signal:controller.signal});
    assert.equal(response.status, expected);
    if (expected !== 200) { await response.text(); return; }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const stream = {
        close(){controller.abort();open.delete(stream);},
        async next(predicate) {
            const timeout = setTimeout(() => controller.abort(), 20000);
            try {
                while (true) {
                    const end = buffer.indexOf('\n\n');
                    if (end >= 0) {
                        const frame = buffer.slice(0,end); buffer = buffer.slice(end+2);
                        const type = frame.match(/^event: ?(.+)$/m)?.[1];
                        const payload = frame.match(/^data: ?(.+)$/m)?.[1];
                        if (payload) {
                            const event = {type, data:JSON.parse(payload)};
                            if (predicate(event)) return event;
                        }
                        continue;
                    }
                    const chunk = await reader.read();
                    if (chunk.done) return null;
                    buffer += decoder.decode(chunk.value,{stream:true});
                }
            } finally { clearTimeout(timeout); }
        }
    };
    open.add(stream);
    return stream;
}
async function until(attempt, ms = 15000) {
    const end = Date.now()+ms;
    do { const result = await attempt(); if (result) return result; await delay(120); } while(Date.now()<end);
    throw new Error('Condition did not become true before deadline');
}
const round = n => Math.round(n*100)/100;
function stats(values) {
    const sorted = [...values].sort((a,b)=>a-b);
    const rank = p => round(sorted[Math.ceil(sorted.length*p)-1]);
    return {n:sorted.length,p50_ms:rank(.5),p95_ms:rank(.95),p99_ms:rank(.99)};
}
async function timed(target, job) {
    const start = performance.now();
    const result = await job();
    target.push(performance.now()-start);
    return result;
}
async function metric(host, name) {
    return Object.fromEntries((await json(host,'/actuator/metrics/'+name,admin)).measurements.map(x=>[x.statistic,x.value]));
}
const gauges = ['connections','delivery.inflight','delivery.queue','delivery.threads','refresh.inflight','publisher.queue','signals.queue'];
async function samplePeaks(peaks) {
    const values = await Promise.all(gauges.map(name=>metric(receiver, 'tomato.tracking.'+name)));
    gauges.forEach((name,i)=>{peaks[name]=Math.max(peaks[name]??0,values[i].VALUE);});
    const publisher = await metric(enabled,'tomato.tracking.publisher.queue');
    peaks['writer.publisher.queue']=Math.max(peaks['writer.publisher.queue']??0,publisher.VALUE);
}
async function crossInstance() {
    const a = await actors(enabled,1);
    const customer=a.customers[0], rider=a.riders[0], restaurant=a.restaurants[0];
    await ping(enabled,rider,lat);
    const id = await create(enabled,customer,restaurant);
    const reader = await connect(id,customer);
    const read = test => reader.next(event=>test(event.data));
    assert.equal((await read(data=>data.status==='PLACED')).type,'snapshot');
    const phaseTimes = [];
    await timed(phaseTimes,async()=>{
        await pay(enabled,id); await read(data=>data.payment_status==='SUCCEEDED');
    });
    for (const stage of ['ACCEPTED','READY']) {
        await timed(phaseTimes,async()=>{await status(enabled,id,restaurant,stage); await read(data=>data.status===stage);});
    }
    const path='/api/riders/'+rider.id+'/offers';
    const offer=await until(async()=> (await json(enabled,path,rider)).offers.find(x=>x.order_id===id));
    await timed(phaseTimes,async()=>{
        await json(enabled,path+'/'+offer.offer_id+'/accept',rider,{});
        await read(data=>data.rider_id===rider.id);
    });
    const movement=[];
    for(let i=1;i<=12;i++){
        const point=lat+i*.0005;
        await timed(movement,async()=>{
            await ping(enabled,rider,point);
            const next=await read(data=>Math.abs(data.rider_location?.lat-point)<.0001);
            assert.ok(next.data.eta_seconds>0);
        });
    }
    // Tracking-disabled writer persists the ping but cannot publish an invalidation.
    const missed=[];
    await timed(missed,async()=>{
        await ping(disabled,rider,lat+.015);
        await read(data=>Math.abs(data.rider_location?.lat-(lat+.015))<.0001);
    });
    const answer=await ask(enabled,customer,id);
    assert.equal(answer.status,'READY');
    assert.ok(answer.rider_location && answer.remaining_distance_km>0 && answer.rider_last_seen && answer.facts_as_of);
    await status(enabled,id,rider,'PICKED_UP');
    await read(data=>data.status==='PICKED_UP');
    await status(enabled,id,rider,'DELIVERED');
    const terminal=await reader.next(e=>e.type==='terminal');
    assert.equal(terminal.data.rider_location,null);
    assert.equal(terminal.data.eta_seconds,null);
    await ping(enabled,rider,lat+.02);
    assert.equal(await reader.next(()=>true),null);
    reader.close();
    return {payment_status_and_assignment_ms:phaseTimes.map(round),movement_request_start_to_sse:stats(movement),
        missed_notification_reconciliation_ms:round(missed[0])};
}
async function workload(host, pickupLat) {
    const a=await actors(host,8,4,pickupLat);
    const restaurant=a.restaurants[0], customer=a.customers[0], riders=a.riders;
    const orders=[];
    for(let i=0;i<12;i++){
        const order=await create(host,customer,restaurant);
        await pay(host,order);
        await status(host,order,restaurant,'ACCEPTED');
        orders.push(order);
    }
    const sockets=await Promise.all(a.customers.map(async owner=>{
        const order=await create(host,owner,restaurant);
        return Promise.all([connect(order,owner),connect(order,owner)]);
    }));
    const readers=sockets.flat(); // Deliberately unread bodies during the traffic burst.
    const probe=await create(host,customer,restaurant);
    const healthy=await connect(probe,customer);
    assert.equal((await healthy.next(()=>true)).type,'snapshot');
    const peaks={};
    await samplePeaks(peaks);
    const before=await metric(receiver,'tomato.tracking.refresh').catch(()=>({COUNT:0,TOTAL_TIME:0}));
    const pingTimes=[], readyTimes=[], supportTimes=[];
    for(let i=0;i<8;i++) await ping(host,riders[i],pickupLat);
    async function pool(count, width, job){
        for(let i=0;i<count;i+=width) await Promise.all(Array.from({length:Math.min(width,count-i)},(_,j)=>job(i+j)));
    }
    const sampling=setInterval(()=>{samplePeaks(peaks).catch(()=>{});},175);
    try {
        await pool(64,4,i=>timed(pingTimes,()=>ping(host,riders[i%8],pickupLat+i*.00005)));
        await pool(12,3,i=>timed(readyTimes,()=>status(host,orders[i],restaurant,'READY')));
        await pool(32,4,i=>timed(supportTimes,()=>ask(host,customer,orders[i%12])));
        await status(host,probe,customer,'CANCELLED');
        assert.equal((await healthy.next(e=>e.type==='terminal')).data.status,'CANCELLED');
        await samplePeaks(peaks);
    } finally { clearInterval(sampling); [...readers,healthy].forEach(stream=>stream.close()); }
    await until(async()=> (await metric(receiver,'tomato.tracking.connections')).VALUE===0);
    const after=await metric(receiver,'tomato.tracking.refresh');
    const count=after.COUNT-before.COUNT;
    return {ping:stats(pingTimes),ready:stats(readyTimes),support:stats(supportTimes),peaks,
        refresh_samples:count,refresh_mean_ms:count?round((after.TOTAL_TIME-before.TOTAL_TIME)*1000/count):null,
        connections_after_disconnect:0};
}
async function liveCheck(host) {
    admin=await until(async()=>{
        const result=await json(host,'/api/auth/login',null,{email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD},[200,401]);
        return result.token ? result : null;
    });
    const a=await actors(host,0);
    const order=await create(host,a.customers[0],a.restaurants[0]);
    const start=performance.now();
    const answer=await ask(host,a.customers[0],order);
    const elapsed=performance.now()-start;
    assert.equal(answer.status,'PLACED');
    assert.equal(answer.delay_category,'AWAITING_PAYMENT');
    assert.equal(answer.eta_seconds,null);
    const outcomes=await json(host,'/actuator/metrics/tomato.ai.answer',admin);
    const modes=outcomes.availableTags.find(t=>t.tag==='provider')?.values??[];
    if(!modes.includes('GROQ')) {
        console.log(JSON.stringify({live_groq:false,observed_modes:modes,support_ms:round(elapsed),
            grounded_status:answer.status,delay_category:answer.delay_category}));
        throw new Error('Live provider did not return a verified tool-calling result');
    }
    const toolMetric=await json(host,'/actuator/metrics/tomato.ai.tool.calls',admin);
    const latency=await metric(host,'tomato.ai.provider.latency');
    console.log(JSON.stringify({live_groq:true,support_ms:round(elapsed),
        provider_ms:round(latency.TOTAL_TIME*1000/latency.COUNT),
        tools:toolMetric.availableTags.find(t=>t.tag==='tool')?.values,
        tool_calls:toolMetric.measurements.find(m=>m.statistic==='COUNT').value,
        grounded_status:answer.status,delay_category:answer.delay_category}));
}
if (process.argv[2] === '--live') {
    await liveCheck(process.argv[3]);
    process.exit(0);
}
try {
    admin=await json(receiver,'/api/auth/login',null,{email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD});
    const previousNotification=await metric(receiver,'tomato.tracking.notification.delivery').catch(()=>({COUNT:0,TOTAL_TIME:0}));
    const multi=await crossInstance();
    const notification=await metric(receiver,'tomato.tracking.notification.delivery');
    const notificationCount=notification.COUNT-previousNotification.COUNT;
    assert.ok(notificationCount >= 12, 'Expected cross-instance Pub/Sub delivery samples');
    const results={multi,notification_delivery:{count:notificationCount,mean_ms:round((notification.TOTAL_TIME-previousNotification.TOTAL_TIME)*1000/notificationCount)},
        enabled:await workload(enabled,lat-.2),disabled:await workload(disabled,lat+.2)};
    await until(async()=> (await metric(receiver,'tomato.tracking.delivery.threads')).VALUE===0,22000);
    results.idle_cleanup={connections:(await metric(receiver,'tomato.tracking.connections')).VALUE,
        workers:(await metric(receiver,'tomato.tracking.delivery.threads')).VALUE,
        in_flight:(await metric(receiver,'tomato.tracking.delivery.inflight')).VALUE};
    assert.deepEqual(results.idle_cleanup,{connections:0,workers:0,in_flight:0});
    console.log(JSON.stringify(results,null,2));
} finally {
    for(const stream of open) stream.close();
}
