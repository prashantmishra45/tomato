package com.tomatolive;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.*;
import org.springframework.http.*;
import org.springframework.test.context.TestPropertySource;
import java.util.*;
import java.time.Instant;
import java.security.GeneralSecurityException;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import static java.nio.charset.StandardCharsets.UTF_8;
import java.util.concurrent.*;
import java.util.function.IntFunction;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

@TestPropertySource(properties = {"tomato.eval-enabled=true", "tomato.eval-max-actors=5", "tomato.dispatch.enabled=false",
        "tomato.payment.secret=test-only-webhook"})
class OrderApiTest extends ApiTestBase {
    private static final String ORDERS = "/api/orders";
    private String customer, other, kitchen, wrongKitchen, rider, restaurantId, body;

    @BeforeEach
    void actors() {
        var actors = post("/api/eval/actors", """
                {"riders":1,"customers":2,"restaurants":2,"near":{"lat":23,"lng":85},"rider_capacity":2}
                """, 200);
        customer = actors.at("/customers/0/token").asText();
        other = actors.at("/customers/1/token").asText();
        kitchen = actors.at("/restaurants/0/token").asText();
        wrongKitchen = actors.at("/restaurants/1/token").asText();
        rider = actors.at("/riders/0/token").asText();
        restaurantId = actors.at("/restaurants/0/id").asText();
        body = """
                {"restaurant_id":"%s","delivery_lat":23.5,"delivery_lng":85,"total":500.00}
                """.formatted(restaurantId);
    }

    private ResponseEntity<JsonNode> send(String path, String token, String key, String json, String signature) {
        var headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        if (token != null) headers.setBearerAuth(token);
        if (key != null) headers.set("Idempotency-Key", key);
        if (signature != null) headers.set("X-Signature", signature);
        return http.postForEntity(path, new HttpEntity<>(json, headers), JsonNode.class);
    }

    private JsonNode create(String token, String key, String json, int status) {
        return check(send(ORDERS, token, key, json, null), status);
    }

    private String admin() {
        return post("/api/auth/login", """
                {"email":"admin@example.org","password":"test-only-password"}
                """, 200).get("token").asText();
    }

    private int count(String query, String id) {
        return sql.queryForObject("select count(*) from " + query, Integer.class, UUID.fromString(id));
    }

    private List<ResponseEntity<JsonNode>> race(int size, IntFunction<ResponseEntity<JsonNode>> action)
            throws Exception {
        var gate = new CyclicBarrier(size);
        var pool = Executors.newFixedThreadPool(size);
        try {
            var calls = IntStream.range(0, size).mapToObj(i -> pool.submit(() -> {
                gate.await(10, TimeUnit.SECONDS);
                return action.apply(i);
            })).toList();
            var results = new ArrayList<ResponseEntity<JsonNode>>();
            for (var call : calls) results.add(call.get(20, TimeUnit.SECONDS));
            return results;
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void createsAndNormalizesRetriesWithinCustomerScope() {
        var order = create(customer, "same", body, 201);
        String id = order.get("id").asText();
        assertThat(order.get("status").asText()).isEqualTo("PLACED");
        assertThat(order.get("payment_status").asText()).isEqualTo("PENDING");
        assertThat(order.get("total").decimalValue()).isEqualByComparingTo("500");
        assertThat(count("""
                orders o join restaurants r on r.id=o.restaurant_id
                where o.id=? and o.pickup_lat=r.lat and o.pickup_lng=r.lng
                """, id)).isOne();
        var retry = create(customer, "same", """
                { "total":500, "delivery_lng":85.0, "delivery_lat":23.50, "restaurant_id":"%s" }
                """.formatted(restaurantId), 200);
        assertThat(retry).isEqualTo(order);
        create(customer, "same", body.replace("500", "501"), 409);
        assertThat(create(other, "same", body, 201).get("id").asText()).isNotEqualTo(id);
    }

    @Test
    void rejectsInvalidInputAndRoles() {
        for (String key : new String[]{null, " ", "x".repeat(129)}) create(customer, key, body, 400);
        for (String total : List.of("0", "-1", "1.234", "1000000000000", "null")) {
            create(customer, "bad", body.replace("500.00", total), 400);
        }
        create(customer, "bad", body.replace("23.5", "91"), 400);
        create(customer, "bad", body.replace(":85", ":-181"), 400);
        create(customer, "bad", body.replace(restaurantId, "bad"), 400);
        create(customer, "bad", body.replace(restaurantId, UUID.randomUUID().toString()), 404);
        create(null, "bad", body, 401);
        for (String token : List.of(kitchen, rider, admin())) create(token, "bad", body, 403);
        post("/api/eval/actors", """
                {"riders":6,"customers":0,"restaurants":0,"near":{"lat":23,"lng":85},"rider_capacity":2}
                """, 400);
    }

    @Test
    void concurrentCreationHasOneWinnerAndOneHistoryEntry() throws Exception {
        String key = UUID.randomUUID().toString();
        var responses = race(12, i -> send(ORDERS, customer, key, body, null));
        assertThat(responses.stream().filter(r -> r.getStatusCode().value() == 201).count()).isOne();
        String id = responses.getFirst().getBody().get("id").asText();
        for (var result : responses) {
            assertThat(result.getStatusCode().value()).isIn(200, 201);
            assertThat(result.getBody().get("id").asText()).isEqualTo(id);
        }
        assertThat(sql.queryForObject("select count(*) from orders where idempotency_key=?", Integer.class, key)).isOne();
        assertThat(count("order_status_history where order_id=?", id)).isOne();
    }

    private String place() {
        return create(customer, UUID.randomUUID().toString(), body, 201).get("id").asText();
    }

    private ResponseEntity<JsonNode> change(String id, String token, String status) {
        return send(ORDERS + "/" + id + "/status", token, null, "{\"status\":\"" + status + "\"}", null);
    }

    @Test
    void restrictsReadsAndUpdates() {
        String id = place();
        String path = ORDERS + "/" + id;
        String admin = admin();
        for (String token : List.of(customer, kitchen, admin)) get(path, token, 200);
        for (String token : List.of(other, wrongKitchen, rider)) {
            get(path, token, 403);
            check(change(id, token, "CANCELLED"), 403);
        }
        get(ORDERS + "/" + UUID.randomUUID(), customer, 404);
        get(ORDERS + "/bad", customer, 400);
        check(change(id, wrongKitchen, "ACCEPTED"), 403);
        check(change(id, customer, "ACCEPTED"), 403);
        check(change(id, customer, "READY"), 403);
        check(change(id, admin, "ACCEPTED"), 403);
        check(change(id, kitchen, "ACCEPTED"), 409);
        check(change(id, kitchen, "READY"), 409);
        check(change(id, kitchen, "UNKNOWN"), 400);
        assertThat(count("order_status_history where order_id=?", id)).isOne();
    }

    @Test
    void cancelsPlacedAndRejectsReactivation() {
        for (String token : List.of(customer, kitchen, admin())) {
            String id = place();
            check(change(id, token, "CANCELLED"), 200);
            check(change(id, token, "CANCELLED"), 409);
            check(change(id, kitchen, "ACCEPTED"), 409);
            assertThat(count("order_status_history where order_id=?", id)).isEqualTo(2);
        }
    }

    private static final String HOOK = "/api/payments/webhook";

    private String event(String id) {
        return """
                { "id":"%s", "type":"payment.succeeded", "data":{"order_id":"%s","amount":500} }
                """.formatted(UUID.randomUUID(), id);
    }

    private String sign(String json, long offset) {
        try {
            long seconds = Instant.now().getEpochSecond() + offset;
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec("test-only-webhook".getBytes(UTF_8), "HmacSHA256"));
            byte[] digest = mac.doFinal((seconds + "." + json).getBytes(UTF_8));
            return "t=" + seconds + ",v1=" + HexFormat.of().formatHex(digest);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private ResponseEntity<JsonNode> pay(String json) {
        return send(HOOK, null, null, json, sign(json, 0));
    }

    private JsonNode read(String id) {
        return get(ORDERS + "/" + id, customer, 200);
    }

    @Test
    void verifiesRawBytesAndRejectsInvalidEventsWithoutMutation() {
        String id = place();
        String json = event(id);
        String valid = sign(json, 0);
        for (String header : new String[]{null, "bad", valid + ",t=123", sign(json, -600), sign(json, 600),
                sign(json + " ", 0), valid.replace("v1=", "v1=z")}) {
            check(send(HOOK, null, null, json, header), 401);
        }
        check(send(HOOK, null, null, json.trim(), valid), 401);
        check(pay(event(UUID.randomUUID().toString())), 404);
        for (String bad : List.of("{", "null", "{}", json + "{}", json.replace("succeeded", "failed"),
                json.replace(":500", ":501"), json.replace(":500", ":500.001"),
                json.replace("\"amount\":500", "\"amount\":500,\"amount\":500"))) {
            check(pay(bad), 400);
        }
        assertThat(read(id).get("payment_status").asText()).isEqualTo("PENDING");
        assertThat(count("webhook_events where order_id=?", id)).isZero();
        assertThat(count("payments where order_id=?", id)).isZero();
        assertThat(count("order_status_history where order_id=?", id)).isOne();
    }

    @Test
    void paymentUnlocksAcceptanceAndReplayIsRejected() {
        String id = place();
        String json = event(id);
        check(pay(json), 200);
        check(pay(json), 409);
        check(pay(event(id)), 409);
        String second = place();
        check(pay(json.replace(id, second)), 409);
        assertThat(read(second).get("payment_status").asText()).isEqualTo("PENDING");
        assertThat(read(id).get("status").asText()).isEqualTo("PLACED");
        assertThat(read(id).get("payment_status").asText()).isEqualTo("SUCCEEDED");
        assertThat(count("payments where order_id=? and amount=500", id)).isOne();
        assertThat(count("webhook_events where order_id=?", id)).isOne();
        check(change(id, kitchen, "ACCEPTED"), 200);
        check(change(id, customer, "CANCELLED"), 409);
        check(change(id, kitchen, "CANCELLED"), 200);
        assertThat(read(id).get("payment_status").asText()).isEqualTo("SUCCEEDED");
    }

    @Test
    void concurrentReplaysAndDistinctEventsProduceOnePayment() throws Exception {
        String id = place();
        String json = event(id);
        var results = race(10, i -> pay(i < 6 ? json : event(id)));
        assertThat(results.stream().filter(r -> r.getStatusCode().value() == 200).count()).isOne();
        assertThat(results.stream().filter(r -> r.getStatusCode().value() == 409).count()).isEqualTo(9);
        assertThat(count("payments where order_id=?", id)).isOne();
        assertThat(count("webhook_events where order_id=?", id)).isOne();
    }

    @Test
    void cancellationAndSuccessCommute() throws Exception {
        String id = place();
        var responses = race(2, i -> i == 0 ? pay(event(id)) : change(id, customer, "CANCELLED"));
        for (var response : responses) check(response, 200);
        assertThat(read(id).get("status").asText()).isEqualTo("CANCELLED");
        assertThat(read(id).get("payment_status").asText()).isEqualTo("SUCCEEDED");
        assertThat(count("payments where order_id=?", id)).isOne();
        String late = place();
        check(change(late, customer, "CANCELLED"), 200);
        check(pay(event(late)), 200);
        assertThat(read(late).get("status").asText()).isEqualTo("CANCELLED");
    }

    private String accepted() {
        String id = place();
        check(pay(event(id)), 200);
        check(change(id, kitchen, "ACCEPTED"), 200);
        return id;
    }

    @Test
    void readyIsRecordedOnceAndNoRiderCanBypassAssignment() throws Exception {
        String id = accepted();
        var results = race(6, i -> change(id, kitchen, "READY"));
        assertThat(results.stream().filter(r -> r.getStatusCode().value() == 200).count()).isOne();
        assertThat(results.stream().filter(r -> r.getStatusCode().value() == 409).count()).isEqualTo(5);
        check(change(id, kitchen, "READY"), 409);
        check(change(id, rider, "PICKED_UP"), 403);
        check(change(id, rider, "DELIVERED"), 403);
        check(change(id, admin(), "PICKED_UP"), 403);
        check(change(id, kitchen, "CANCELLED"), 409);
        assertThat(read(id).get("status").asText()).isEqualTo("READY");
        assertThat(count("order_status_history where order_id=?", id)).isEqualTo(3);
        assertThat(count("outbox_events where aggregate_id=?", id)).isOne();
        assertThat(count("""
                outbox_events where aggregate_id=? and event_type='ORDER_READY' and published_at is null
                and payload->>'order_id'=aggregate_id::text and payload->>'event_id'=id::text
                and payload->>'event_type'=event_type and payload->>'occurred_at' is not null
                """, id)).isOne();
    }

    @Test
    void competingReadyAndCancellationSerialize() throws Exception {
        String id = accepted();
        String admin = admin();
        var results = race(2, i -> i == 0 ? change(id, kitchen, "READY") : change(id, admin, "CANCELLED"));
        assertThat(results.stream().map(r -> r.getStatusCode().value()).toList()).containsExactlyInAnyOrder(200, 409);
        String state = read(id).get("status").asText();
        assertThat(state).isIn("READY", "CANCELLED");
        assertThat(count("order_status_history where order_id=?", id)).isEqualTo(3);
        assertThat(count("outbox_events where aggregate_id=?", id)).isEqualTo(state.equals("READY") ? 1 : 0);
    }

    @Test
    void outboxWriteFailureRollsBackOrderAndHistory() {
        String id = accepted();
        sql.execute("alter table outbox_events add constraint simulate_failure check (aggregate_id <> '"
                + UUID.fromString(id) + "')");
        try {
            check(change(id, kitchen, "READY"), 500);
        } finally {
            sql.execute("alter table outbox_events drop constraint simulate_failure");
        }
        assertThat(read(id).get("status").asText()).isEqualTo("ACCEPTED");
        assertThat(count("order_status_history where order_id=?", id)).isEqualTo(2);
        assertThat(count("outbox_events where aggregate_id=?", id)).isZero();
        check(change(id, kitchen, "READY"), 200);
        assertThat(count("outbox_events where aggregate_id=?", id)).isOne();
    }

    @Test
    void jwtOwnsTheOrderAndOnlyTheWebhookIsPublic() {
        String forged = body.replace("{", "{\"customer_id\":\"" + UUID.randomUUID() + "\",");
        var order = create(customer, "owner", forged, 201);
        assertThat(order.get("customer_id")).isEqualTo(get("/api/auth/me", customer, 200).get("id"));
        check(send("/api/payments/other", null, null, "{}", null), 401);
        get(HOOK, null, 401);
        check(send(HOOK, admin(), null, event(order.get("id").asText()), null), 401);
        assertThat(count("outbox_events where aggregate_id=?", order.get("id").asText())).isZero();
    }

    @Test
    void sameProviderIdCannotBeClaimedOnTwoOrderLocks() throws Exception {
        String first = place();
        String second = place();
        String json = event(first);
        var results = race(2, i -> pay(i == 0 ? json : json.replace(first, second)));
        assertThat(results.stream().map(r -> r.getStatusCode().value()).toList()).containsExactlyInAnyOrder(200, 409);
        assertThat(count("payments where order_id=?", first) + count("payments where order_id=?", second)).isOne();
        assertThat(List.of(read(first).get("payment_status").asText(), read(second).get("payment_status").asText()))
                .containsExactlyInAnyOrder("SUCCEEDED", "PENDING");
    }

    @Test
    void concurrentIdenticalWebhooksOnlyApplyOnce() throws Exception {
        String id = place();
        String json = event(id);
        String header = sign(json, 0);
        var results = race(8, i -> send(HOOK, null, null, json, header));
        assertThat(results.stream().filter(r -> r.getStatusCode().value() == 200).count()).isOne();
        assertThat(results.stream().filter(r -> r.getStatusCode().value() == 409).count()).isEqualTo(7);
        assertThat(count("webhook_events where order_id=?", id)).isOne();
        assertThat(count("payments where order_id=?", id)).isOne();
    }

    @Test
    void adminMayCancelAcceptedButCannotCancelReady() {
        String id = accepted();
        String admin = admin();
        check(change(id, admin, "CANCELLED"), 200);
        assertThat(count("outbox_events where aggregate_id=?", id)).isZero();
        String next = accepted();
        check(change(next, kitchen, "READY"), 200);
        check(change(next, admin, "CANCELLED"), 409);
    }
}
