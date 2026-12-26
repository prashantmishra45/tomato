# Wire contract

## Evaluator requirements

GET /docs opens Swagger UI publicly. POST /api/eval/actors is public when enabled and disabled by default. Example request and response with one actor per role for brevity. Counts are variable, including 100 riders, 5 restaurants and 20 customers.

```json
{"riders":1,"restaurants":1,"customers":1,"near":{"lat":23.3441,"lng":85.3096},"rider_capacity":2}
```
```json
{"riders":[{"id":"...","token":"...","capacity":2}],"restaurants":[{"id":"...","token":"..."}],"customers":[{"id":"...","token":"..."}]}
```

### Evaluator paths

Order creation, reads, status and webhook are live. Authenticated rider location ingestion is live. Offers are live. Tracking and support remain planned.

| Method and path | Required behavior |
|---|---|
| POST /api/orders | Idempotency-Key header |
| POST /api/orders/{id}/status | Legal transition |
| GET /api/orders/{id} | Order details |
| POST /api/riders/{id}/location | GPS ping |
| GET /api/riders/{id}/offers | {"offers":[{"offer_id":"...","order_id":"..."}]} |
| POST /api/riders/{id}/offers/{offerId}/accept | Accept valid offer |
| GET /api/orders/{id}/track | SSE |
| POST /api/support/ask | Customer question |
| POST /api/payments/webhook | Signed payment event |

Order responses include id, status and total. Webhook example

```json
{"id":"...","type":"payment.succeeded","data":{"order_id":"...","amount":500}}
```

X-Signature: t=UNIX_SECONDS,v1=HEX_SIGNATURE. Compute HMAC-SHA256 with PAYMENT_WEBHOOK_SECRET over timestamp + "." + raw_request_body. Verify timestamp and reject invalid signatures. Deduplicate event id.

## Project assumptions

UUID strings identify both accounts and profiles. Use Authorization: Bearer <token>. Evaluation returns 200, disabled returns 404. Each count is 0–500 with at least one actor overall. Capacity is 1–20. Latitude is −90 to 90 and longitude −180 to 180 inclusive. The narrower Redis GEO bounds below apply to rider pings and pickup searches. The project choices below apply until superseded by an official contract. EVAL_MAX_ACTORS defaults to 1500 combined.

POST /api/auth/register (201) takes email, password and role. RIDER adds capacity and RESTAURANT adds lat and lng. POST /api/auth/login (200) takes email and password. Both return id, role and token. GET /api/auth/me returns caller id and role. GET /api/admin/me adds an ADMIN check. GET /actuator/health is public. Application errors contain status, error and message.

### Authentication details

Register with an email (maximum 254 characters) and password (minimum 10 characters, maximum 72 UTF-8 bytes). Email uniqueness is case insensitive. Public roles are CUSTOMER, RIDER and RESTAURANT. Rider capacity and restaurant coordinates use the same bounds as evaluator provisioning. Login requires only email and password.

```json
{"email":"demo@example.org","password":"local-example-only","role":"RIDER","capacity":2}
```
```json
{"id":"...","role":"RIDER","token":"..."}
```

The identity endpoints derive id and role from the signed bearer token. No caller-selected subject is accepted. Token strings in JSON exclude the Bearer prefix.

| Status | Meaning |
|---|---|
| 400 | Invalid JSON, invalid profile or failed validation |
| 401 | Invalid credentials, or missing or invalid token on a protected route |
| 403 | Role denied, including public admin registration |
| 404 | Missing route for an authenticated caller, or disabled evaluator hook |
| 409 | Duplicate email, changed key payload, blocked transition or payment conflict |

Example error

```json
{"status":401,"error":"UNAUTHORIZED","message":"Invalid credentials"}
```

## Phase 2 project choices

### POST /api/orders

Customer JWT and one opaque, nonblank Idempotency-Key of up to 128 characters. Customer identity comes from the JWT and the pickup snapshot comes from the restaurant. The client supplies the mock total in major INR units. Use positive NUMERIC(14,2), up to 12 integer digits and two fractional digits. No rounding of excess precision. A real menu service must determine prices before production use.

```json
{"restaurant_id":"f43a17be-3217-4c88-b54a-a01bfc978018","delivery_lat":23.3441,"delivery_lng":85.3096,"total":500.00}
```

Example response

```json
{
  "id":"6014cc4b-bee6-47c2-bf35-46c93147199a",
  "status":"PLACED","total":500.00,"payment_status":"PENDING",
  "customer_id":"8f22c6a2-b43d-485f-9991-41ecb851326c",
  "restaurant_id":"f43a17be-3217-4c88-b54a-a01bfc978018",
  "delivery_lat":23.3441,"delivery_lng":85.3096,
  "created_at":"2026-12-26T07:00:00Z","updated_at":"2026-12-26T07:00:00Z"
}
```

201 for creation, 200 with the current order for an equivalent retry, 409 for changed semantics under the same customer and key. Field order, whitespace and decimal formatting within supported precision do not change the fingerprint. Another customer has an independent key space.

### GET /api/orders/{id} and POST /api/orders/{id}/status

Reads and successful changes return the order view above with HTTP 200. Customer owner, responsible restaurant and ADMIN can read. Wrong owners receive 403. Missing resources return 404 for permitted roles. Assigned riders can read their own orders, including after delivery. Order views include rider_id, which is null before assignment. Invalid UUIDs or unknown status values return 400.

Send a single target status, for example `{"status":"ACCEPTED"}`.

| Current | Target | Authorized caller and conditions |
|---|---|---|
| PLACED | ACCEPTED | Responsible restaurant after SUCCEEDED payment |
| ACCEPTED | READY | Responsible restaurant. Commits one ORDER_READY event and a durable dispatch job |
| PLACED | CANCELLED | Owning customer, responsible restaurant or ADMIN |
| ACCEPTED | CANCELLED | Responsible restaurant or ADMIN |
| READY | PICKED_UP | Assigned rider only |
| PICKED_UP | DELIVERED | Assigned rider only |

Role violations return 403. Blocked transitions, including repeated changes by a permitted role, return 409 without side effects. DELIVERED and CANCELLED are terminal. Cancellation is unavailable from READY onward. ADMIN cannot override payment or assignment rules. READY triggers background dispatch and stays READY until pickup.

### POST /api/payments/webhook

Send JSON using the exact event example above with a real UUID. No JWT required. Use one X-Signature header in the specified order, decimal Unix seconds and 64 hexadecimal digits. Sign the timestamp text followed by a period and the unmodified body bytes using the literal UTF-8 secret. The default window is ±300 seconds, configured by PAYMENT_WEBHOOK_TOLERANCE_SECONDS. Event IDs are nonblank, up to 128 characters without control characters. Only payment.succeeded is supported.

- 200 `{"status":"SUCCEEDED"}` records the payment without changing lifecycle status.
- 400 for malformed signed payloads, unsupported events or amount mismatch. 404 for unknown orders.
- 401 for missing, malformed, forged or stale signatures. 503 if PAYMENT_WEBHOOK_SECRET is absent or blank.
- 409 for a processed provider ID or another success on a paid order. No second payment is applied.

The payment remains recorded if cancellation happens before or after verification. A late matching payment updates payment_status only. No reactivation, automated refund or claim of refund. See scripts/phase2-smoke.ps1 for byte-exact signing and a full demonstration.

## Phase 3 rider location

### POST /api/riders/{id}/location

Use Authorization: Bearer <rider-token> and Content-Type: application/json. The evaluator path is fixed. The minimal body and successful response are project choices.

```json
{"lat":23.3441,"lng":85.3096}
```

Example HTTP 200 response

```json
{
  "rider_id":"bb0b50f6-484c-49ba-a882-78fc22a81149",
  "lat":23.3441,
  "lng":85.3096,
  "online":true,
  "last_seen":"2026-12-26T08:00:00.123Z"
}
```

Use finite JSON numbers only. Latitude must be within ±85.05112878 and longitude within ±180 inclusive. Unsupported locations are rejected without clamping. The response echoes the submitted numeric coordinates and the exact Redis heartbeat in UTC. Subsequent internal reads reflect GEO precision. Additional identity or time fields have no authority.

| Status | Meaning |
|---|---|
| 400 | Invalid JSON, UUID, missing coordinates, quoted numbers or out-of-coverage values |
| 401 | Missing, invalid or expired bearer token |
| 403 | Wrong role or different rider ID |
| 404 | Matching authenticated subject has no valid persistent rider profile |
| 503 | Redis location operation failed or timed out |

For a valid payload the role check precedes ownership and the profile lookup. Send another ping about every five seconds. An evaluator seed alone does not establish presence. At 60 seconds of silence by default a rider becomes offline whether or not cleanup has run. An authenticated ping restores presence. There is no public snapshot or rider discovery API.

## Phase 4 offers and assignment

Both routes require the RIDER role and a JWT whose subject equals the path rider ID.

`GET /api/riders/{id}/offers` returns HTTP 200 with only the caller's PENDING, unexpired offers. An empty result is `{"offers":[]}`.

```json
{"offers":[{"offer_id":"<uuid>","order_id":"<uuid>"}]}
```

`POST /api/riders/{id}/offers/{offerId}/accept` needs no body. HTTP 200 returns the assignment below. A replay of a successfully accepted offer returns the same assignment. Wrong recipient returns 403. An unknown offer returns 404. An expired, already differently assigned, unavailable, offline or full rider request returns 409. A required Redis freshness check that fails returns 503.

```json
{"order_id":"<uuid>","rider_id":"<uuid>","offer_id":"<uuid>","assignment_id":"<uuid>"}
```

Offers expire exactly 30 seconds after creation by default. The conditional acceptance update checks PENDING status and uses one database timestamp for both the deadline predicate and the recorded acceptance. At or after the deadline it rejects acceptance even before the expiry sweep. The assigned rider may submit `{"status":"PICKED_UP"}` and then `{"status":"DELIVERED"}` on the existing order status route. Delivery releases capacity once. A repeated delivery receives 409.
