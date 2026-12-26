# India AI Open Round 2 · Backend

Target one city, 50,000 orders/day. Evaluator wire names in API_CONTRACT.md take precedence over local conventions.

| Area | Points | Acceptance criteria |
|---|---:|---|
| M1 API design and authentication | 10 | Stateless JWT, BCrypt, CUSTOMER, RESTAURANT, RIDER, ADMIN, role and resource ownership checks, request validation and consistent errors. Public docs and gated persistent evaluator actors. |
| M2 State machine and idempotency | 15 | PLACED → ACCEPTED → READY → PICKED_UP → DELIVERED. Require successful payment for acceptance. Define cancellations explicitly and reject illegal transitions. Concurrent retries with Idempotency-Key create one order. |
| M3 Location store | 10 | Redis GEO nearest eligible riders, 5 second pings, latest heartbeat, offline after 60 seconds, capacity filtering. No SQL writes per ping. |
| M4 Dispatch under concurrency | 20 | Reliably queue READY work asynchronously. Never select or wait in HTTP. Offer nearest available within configurable radius for 30 seconds, expire and try next. Reject late accepts. Prevent offline assignment, double assignment and capacity overflow across duplicate jobs and worker failures. |
| M5 Real-time tracking and ETA | 15 | Owner-only SSE for status, live location and refreshed ETA. |
| M6 Payment webhook | 10 | Verify raw body signature and signed timestamp. Reject invalid requests. Deduplicate replays and apply payment once. |
| M7 AI support | 10 | Tool calls scoped to customer for location and delay questions. Ground answers in actual order data, classify delays for operations, never invent status, location, ETA or reasons. Abstract provider, prefer Groq if available, environment credentials. |
| Engineering | 10 | Modular design, migrations, tests, repeatable setup, security, operational checks and accurate documentation. |
| Bonus | up to 30 | Route-compatible two-order batches, surge-aware assignment and API rate limiting only after core correctness. |

G1 requires dispatch race integration tests. G2 simulates 200 orders and 100 moving riders. Also validate 100 riders with 300 orders in two minutes with zero duplicate assignments or capacity violations.
