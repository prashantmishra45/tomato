# Phase 5.1 readiness

Run from the repository root with Docker and Node 22+.

```powershell
.\mvnw.cmd -B -ntp clean verify
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\phase5-readiness.ps1
```

The final local Maven build passed 72 tests, including all 67 Phase 5 tests, with zero failures, errors or skips. The Phase 5 Docker smoke passed on the hardened build. V1–V5 remain unchanged.

## Shared-store run

Three loopback app containers shared one PostgreSQL and Redis. The receiver ran the dispatch workers and SSE. A second instance processed payment, restaurant status, offer acceptance and rider updates with tracking publishing enabled. The receiver saw the correct assignment, rider position, refreshed ETA and terminal delivery. Sending another rider ping after delivery yielded no additional SSE frame and the stream ended. A third instance persisted a rider ping with tracking disabled. The receiver recovered that missed notification via reconciliation in 4558.20 ms at a configured four-second interval plus the scheduler tick.

Twelve movements through the enabled writer reached the healthy receiver in 35.27 / 60.17 / 60.17 ms at p50 / p95 / p99 measured from request start. The server recorded 18 notification-to-SSE-write samples averaging 6.21 ms. These timer samples exclude client network and parsing time.

## Modest traffic comparison

Each writer served 64 measured rider pings at concurrency four, 12 READY requests at concurrency three and 32 fallback support requests at concurrency four. The receiver kept eight deliberately unread client streams and one healthy stream open per cohort. The two cohorts used separate nearby rider groups. Both runs shared the same test host, service versions and receiver. Values are milliseconds with nearest-rank percentiles.

| Client measurement | Enabled p50 / p95 / p99 | Disabled p50 / p95 / p99 |
|---|---:|---:|
| Rider ping | 28.16 / 42.73 / 52.34 | 26.66 / 43.48 / 48.08 |
| READY | 35.83 / 50.19 / 50.19 | 35.85 / 61.10 / 61.10 |
| Fallback support | 16.82 / 43.36 / 43.40 | 32.76 / 68.28 / 68.98 |

Tracking refresh averaged 19.37 ms across nine samples in the enabled window and 2.50 ms across 20 samples in the disabled window. The receiver still reconciles live subscriptions when the writer suppresses notifications. Sampling observed nine active subscriptions in both windows, one and nine delivery threads respectively, and zero queue depth in the delivery, publisher and listener queues. The sampler also read zero active delivery and refresh tasks at its sampling instants. Short tasks can fall between samples. After disconnect and idle retirement, active subscriptions, delivery threads and in-flight tasks all reached zero.

These are single local runs with small sample sizes, different execution order and shared background work. They show the exercised operation latencies and absence of observed queue buildup under this load. They cannot establish statistical equivalence or attribute the observed latency differences to tracking. Sustained socket saturation and the official 200/300-order scenarios remain outside this run.

## Resource and support checks

- The deterministic SSE regression holds eight stalled writes and requires a ninth client to receive its terminal event before any blocked writer is released. The loopback run exercised unread HTTP bodies, continued dispatch and healthy delivery. It did not force an operating-system socket buffer to saturation.
- The provider aborts a streamed body as soon as the 64 KiB limit would be exceeded. Chunked HTTP and body subscriber tests cover cancellation and fallback. The concurrency, shared deadline and tool budget remain enforced.
- Support returns fresh owner-authorized facts after network-backed model selection, with a fact timestamp, available rider location and heartbeat, remaining route distance and ETA. Terminal and unavailable positions are suppressed. The model receives only existing minimal tool facts.
## Live Groq

With the user-authorized development credential and model openai/gpt-oss-20b, the real support endpoint recorded one successful get_order_status tool call and returned PLACED / AWAITING_PAYMENT with null ETA for a synthetic unpaid order. The provider exchange was 1746.81 ms and the full support HTTP request was 1823.63 ms. The isolated live test used a 12-second request budget and the revised 512-token default. A single run does not establish a provider latency distribution.

Before the correction, the live adapter returned a grounded fallback in 1394.78 ms. A metadata-only probe identified Groq HTTP 400 tool_use_failed with the 128-token budget. The final adapter uses a bounded tool round and a JSON-only final round, with the backend still rendering operational facts. Mocked failure and oversized-body tests preserve fallback coverage.

The key was passed via the process environment and the disposable live container was removed. No key is in the branch. Metrics exposure is limited to the loopback test stack.
