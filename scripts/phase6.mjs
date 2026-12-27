// phase6.ps1 runs the two-worker crash test. --https runs a single VM on a fresh database.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
const count = Number(process.argv[2]), worker = process.argv[3];
const vm = worker === '--https';
assert.ok([200,300].includes(count));
if (vm) {
    assert.equal(process.env.COMPOSE_FILE, 'compose.production.yml');
    assert.match(process.env.PUBLIC_HOST ?? '', /^[a-z0-9.-]+$/i);
    assert.ok(process.env.PAYMENT_WEBHOOK_SECRET);
} else {
    assert.match(worker, /^[a-f0-9]{64}$/);
    assert.match(process.env.COMPOSE_PROJECT_NAME, /^tomato-validation-[a-f0-9]{8}$/);
}
const docker = async (...args) => (await promisify(execFile)('docker',args)).stdout.trim();
const service = (name,...args) => docker('compose','exec','-T',name,...args);
const sql = query => service('postgres','psql','-XAt','-v','ON_ERROR_STOP=1','-U','tomato','-c',query);
const redisOps = async () => Number((await service('redis','redis-cli','info','stats')).match(/total_commands_processed:(\d+)/)[1]);
const samples = {}, errors = {};
const base = vm ? 'https://' + process.env.PUBLIC_HOST : 'http://127.0.0.1:8080';
if (vm) {
    assert.equal(await sql('select count(*) from orders'), '0', 'Use a fresh evaluation database');
    assert.equal(await sql('select count(*) from riders'), '0', 'Use an isolated evaluation stack');
}
function record(key,ms) { (samples[key] ??= []).push(ms); }
function dist(values) {
    const sorted = values.toSorted((a,b)=>a-b);
    return [.5,.95,.99].map(p=>Number(sorted[Math.ceil(p*sorted.length)-1].toFixed(2)));
}
async function request(label,path,actor,body,extra={}) {
    const start=performance.now();
    try {
        const headers={'Content-Type':'application/json',...extra};
        if(actor) headers.Authorization='Bearer '+actor.token;
        const response=await fetch(base+path,{redirect:'error',method:body===undefined?'GET':'POST',headers,
            body:body===undefined?undefined:JSON.stringify(body), signal:AbortSignal.timeout(20000)});
        if (!response.ok) throw Error(label+' HTTP '+response.status);
        return await response.json();
    } catch(error) { errors[label]=(errors[label]??0)+1; console.error('REQUEST_FAILED', label, error?.name, error?.message); throw error; }
    finally { record(label,performance.now()-start); }
}
async function pool(items,width,fn) {
    let pos=0;
    await Promise.all(Array.from({length:width},async()=>{
        while(pos<items.length) { const i=pos++; await fn(items[i],i); }
    }));
}
const actors=await request('actors','/api/eval/actors',null,{riders:100,restaurants:5,customers:20,
    near:{lat:23.3441,lng:85.3096},rider_capacity:2});
const close=[], tracking=[], deliveredStart=new Map();
async function subscribe(id,owner,slow) {
    const ctl=new AbortController(); close.push(ctl);
    const response=await fetch(base+'/api/orders/'+id+'/track',{
        headers:{Authorization:'Bearer '+owner.token,Accept:'text/event-stream'},redirect:'error',signal:AbortSignal.any([ctl.signal,AbortSignal.timeout(360000)])});
    assert.equal(response.status,200);
    if(slow) return; // Leave body unread while peers consume terminal events.
    tracking.push((async()=>{
        let buffer='';
        for await(const part of response.body) {
            buffer+=Buffer.from(part).toString();
            if(buffer.includes('event:terminal') && buffer.includes('DELIVERED')) {
                record('delivery_request_to_terminal_sse',performance.now()-deliveredStart.get(id));
                return;
            }
            buffer=buffer.slice(-8192);
        }
        throw Error('Stream ended before terminal');
    })());
}
let tick=0,done=0,stop=false,submitted=0,submissionMs=0,completionTime=0,crashed=false;
async function movement() {
    tick++;
    await pool(actors.riders,12,(r,i)=>request('ping','/api/riders/'+r.id+'/location',r,{
        lat:23.3441+(Math.floor(i/10)-5)*.0004+Math.sin(tick+i)*.0001,
        lng:85.3096+(i%10-5)*.0004+Math.cos(tick+i)*.0001}));
}
await movement();
const startOps=await redisOps(), start=performance.now();
const elapsed=()=>performance.now()-start;
const state=(id,actor,status)=>request(status,'/api/orders/'+id+'/status',actor,{status});
async function submit(i) {
    await sleep(Math.max(0,i*250-elapsed()));
    const owner=actors.customers[i%20], kitchen=actors.restaurants[i%5];
    const {id}=await request('create','/api/orders',owner,{restaurant_id:kitchen.id,delivery_lat:23.35,
        delivery_lng:85.32,total:500},{'Idempotency-Key':randomUUID()});
    if(++submitted===count) submissionMs=elapsed();
    if(i<12) await subscribe(id,owner,i%3===0);
    const body={id:randomUUID(),type:'payment.succeeded',data:{order_id:id,amount:500}};
    const ts=Math.floor(Date.now()/1000);
    const sig=createHmac('sha256',process.env.PAYMENT_WEBHOOK_SECRET).update(ts+'.'+JSON.stringify(body)).digest('hex');
    await request('webhook','/api/payments/webhook',null,body,{'X-Signature':'t='+ts+',v1='+sig});
    await state(id,kitchen,'ACCEPTED'); await state(id,kitchen,'READY');
}
async function poll(r) {
    const path='/api/riders/'+r.id+'/offers';
    for(const offer of (await request('offers',path,r)).offers) {
        const accept=()=>request('accept',path+'/'+offer.offer_id+'/accept',r,{});
        if(done%20===0) await Promise.all([accept(),accept()]); else await accept();
        await state(offer.order_id,r,'PICKED_UP');
        await sleep(500);
        deliveredStart.set(offer.order_id,performance.now());
        await state(offer.order_id,r,'DELIVERED'); done++; completionTime=elapsed();
    }
}
const locks=[];
async function loop(interval,fn) {
    while(!stop && done<count) {
        if(elapsed()>360000) throw Error('Completion deadline reached, delivered '+done);
        const before=elapsed(); await fn();
        await sleep(Math.max(1,interval-(elapsed()-before)));
    }
}
try {
    await Promise.all([
        pool(Array.from({length:count},(_,i)=>i),12,submit),
        loop(5000,movement),
        loop(1200,()=>pool(actors.riders,12,poll)),
        loop(1000,async()=>{
            locks.push(Number(await sql("select count(*) from pg_stat_activity where wait_event_type='Lock'")));
            if(!vm && done>=count/2 && !crashed) {
                await docker('kill',worker); crashed=true;
            }
        })
    ]);
    await Promise.race([Promise.all(tracking),sleep(10000).then(()=>{throw Error('Terminal SSE deadline');})]);
    const audit=JSON.parse(await sql((await readFile(new URL('./phase6-audit.sql',import.meta.url),'utf8')).replace(/^\uFEFF/,'')));
    const report={count,submission_ms:submissionMs,completion_ms:completionTime,throughput:count/(completionTime/1000),
        errors,redis_commands:(await redisOps())-startOps,lock_samples:locks.length,peak_waiters:Math.max(...locks),
        samples_with_waiters:locks.filter(Boolean).length,worker_killed:crashed,movement_rounds:tick,
        latency:Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,{n:v.length,ms:dist(v)}])),audit};
    console.log(JSON.stringify(report));
    assert.ok((vm || crashed) && submissionMs<=120000 && done===count && tick>1);
    assert.equal(samples.delivery_request_to_terminal_sse.length,8);
    for(const k of ['delivered','assignments','latency_samples']) assert.equal(audit[k],count,k);
    for(const k of ['duplicates','capacity_violations','reservation_violations','negative_counts','accepted_expired','wrong_deadlines','unreleased',
        'occupied','pending','stranded']) assert.equal(audit[k],0,k);
} finally {stop=true; for(const ctl of close) ctl.abort();}
