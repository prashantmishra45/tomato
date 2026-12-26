# Wire contract

## Evaluator requirements

GET /docs opens Swagger UI publicly. POST /api/eval/actors is public when enabled and disabled by default. Example request and response with one actor per role for brevity. Counts are variable, including 100 riders, 5 restaurants and 20 customers.

```json
{"riders":1,"restaurants":1,"customers":1,"near":{"lat":23.3441,"lng":85.3096},"rider_capacity":2}
```
```json
{"riders":[{"id":"...","token":"...","capacity":2}],"restaurants":[{"id":"...","token":"..."}],"customers":[{"id":"...","token":"..."}]}
```

### Reserved for later phases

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

UUID strings identify both accounts and profiles. Use Authorization: Bearer <token>. Evaluation returns 200, disabled returns 404. Each count is 0–500 with at least one actor overall. Capacity is 1–20. Latitude is −90 to 90 and longitude −180 to 180 inclusive. Redis GEO latitude limits will require explicit handling at ingestion in Phase 3. Monetary units, cancellation policy and unspecified future payload fields need confirmation.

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
| 409 | Duplicate email |

Example error

```json
{"status":401,"error":"UNAUTHORIZED","message":"Invalid credentials"}
```
